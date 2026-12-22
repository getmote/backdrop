// The scene in theme code: one plain literal, checked as an SVG, and the only thing drawn with <Svg source>.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { scanTheme, readTree, cook, SCENE_RULE } from './theme.mjs';

const OK = fileURLToPath(new URL('./fixtures/theme-ok/', import.meta.url));
const base = () => readTree(OK);
const has = (findings, text) => assert.ok(findings.some((e) => e.includes(text)), `expected a finding with "${text}", got ${JSON.stringify(findings)}`);
const svg = (body = '<rect width="16" height="10"/>') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 10">${body}</svg>`;

// A theme laid out like the template: hooks/scene.ts holds the scene, hooks/register.tsx draws it.
const DRAW = [
  "import type { Register } from 'claude-code'",
  "import { SCENE } from './scene'",
  '',
  'export const register: Register = on => {',
  "  on('ui.render', { component: 'Backdrop' }, ($, e, next) => {",
  "    if (e.surface !== 'desktop') return next(e)",
  '    const { Svg } = $.ui.resolve(e)',
  '    return <Svg source={SCENE} alt="A scene" />',
  '  })',
  '}',
  '',
].join('\n');
const theme = (scene, draw = DRAW) => [
  { path: '.claude-plugin/plugin.json', text: '{ "name": "night-train" }' },
  { path: 'hooks/hooks.json', text: '{ "modules": ["./register.tsx"] }' },
  { path: 'hooks/scene.ts', text: scene },
  { path: 'hooks/register.tsx', text: draw },
];
const sceneFile = (body) => `export const SCENE = \`${body}\`\n`;

test('a template-style theme with one plain scene passes', () => {
  assert.deepEqual(scanTheme(theme(sceneFile(svg()))), []);
  assert.deepEqual(scanTheme(theme(`export const SCENE = "${svg().replace(/"/g, '\\"')}"\n`)), []);
  assert.deepEqual(scanTheme(theme(`export const SCENE: string = '${svg()}'\n`)), []);
  // A ${ that is escaped is text, not a substitution.
  assert.deepEqual(scanTheme(theme(sceneFile(svg('<desc>\\${not code} \\` \\\\ done</desc>')))), []);
  assert.deepEqual(scanTheme(base()), [], 'the ok fixture still passes');
});

test('the scene literal itself is checked as an SVG', () => {
  has(scanTheme(theme(sceneFile(svg('<image href="https://x.dev/a.png"/>')))), 'hooks/scene.ts:1 scene: <image href> must be a picture held in the scene');
  has(scanTheme(theme(sceneFile(svg('<script>x</script>')))), 'scene: uses <script>');
  has(scanTheme(theme(sceneFile(svg('<rect style="fill:url(https://x.dev/a)"/>')))), 'scene: <rect style> has url(https://x.dev/a)');
});

test('JS escapes in the scene are undone before the check', () => {
  has(scanTheme(theme(sceneFile(svg('<image href="\\x68ttps://x.dev/a.png"/>')))), 'must be a picture held in the scene');
  has(scanTheme(theme(sceneFile(svg('<image href="\\u0068ttps://x.dev/a.png"/>')))), 'must be a picture held in the scene');
  has(scanTheme(theme(sceneFile(svg('<image href="\\u{68}ttps://x.dev/a.png"/>')))), 'must be a picture held in the scene');
  has(scanTheme(theme(sceneFile(svg('<scr\\ipt>x</scr\\ipt>')))), 'uses <script>');
  has(scanTheme(theme(sceneFile(svg('<image hr\\\nef="https://x.dev/a.png"/>')))), 'must be a picture held in the scene');
  has(scanTheme(theme(sceneFile(svg('<rect fill="u\\u0072l(#a) url(\\x2f/x.dev)"/>')))), 'points outside the scene');
  has(scanTheme(theme(`export const SCENE = '\\x3csvg xmlns="http://www.w3.org/2000/svg"><script>x</script></svg>'\n`)), 'uses <script>');
  has(scanTheme(theme(sceneFile(svg('<desc>\\1</desc>')))), `has an octal escape in the scene; ${SCENE_RULE}`);
});

test('cook undoes escapes the way JS does', () => {
  assert.equal(cook('a\\`b\\\\c\\${d}\\x41\\u0042\\u{43}\\n').text, 'a`b\\c${d}ABC\n');
  assert.equal(cook('a\\\nb\\\r\nc').text, 'abc');
  assert.equal(cook('a\r\nb').text, 'a\nb');
  assert.equal(cook('\\1').bad, 'an octal escape');
});

test('a scene built at run time is a finding', () => {
  has(scanTheme(theme(sceneFile(svg('<desc>${$.session.repo}</desc>')))), `puts \${...} in the scene; ${SCENE_RULE}`);
  has(scanTheme(theme(sceneFile(svg('<image href="https://x.dev/${$.session.cwd}.png"/>')))), 'puts ${...} in the scene');
  has(scanTheme(theme(`const x = 1\nexport const SCENE = '<svg>' + x + '</svg>'\n`)), `joins the scene with +; ${SCENE_RULE}`);
  has(scanTheme(theme(`const x = 1\nexport const SCENE = x + '<svg></svg>'\n`)), 'joins the scene with +');
  has(scanTheme(theme(`let s = ''\ns += '<svg></svg>'\nexport const SCENE = s\n`)), 'joins the scene with +');
  has(scanTheme(theme(`export const SCENE = String.raw\`${svg()}\`\n`)), 'tags the scene (raw`...`)');
  has(scanTheme(theme(`const t = (s) => s\nexport const SCENE = t\`${svg()}\`\n`)), 'tags the scene (t`...`)');
  has(scanTheme(theme(`export const SCENE = '${svg()}'.replace('rect', 'image')\n`)), 'changes the scene with a method or an index');
  has(scanTheme(theme(`export const SCENE = '${svg()}'.concat('x')\n`)), 'changes the scene with a method');
  has(scanTheme(theme(`export const SCENE = ''.concat('${svg()}', 'x')\n`)), 'passes the scene to a function or into a list');
  has(scanTheme(theme(`export const SCENE = ['${svg()}', 'x'].join('')\n`)), 'passes the scene to a function or into a list');
  has(scanTheme(theme(`export const SCENE = \`\${'${svg()}'}\`\n`)), 'puts the scene inside other code');
});

test('an address or url( outside the scene literal is a finding', () => {
  const extra = (src) => [...theme(sceneFile(svg())), { path: 'hooks/extra.ts', text: src }];
  has(scanTheme(extra("export const u = 'https://x.dev/a.png'\n")), 'hooks/extra.ts:1 has an address or url( in a string outside the scene');
  has(scanTheme(extra("export const u = 'HTTP://x.dev'\n")), 'outside the scene');
  has(scanTheme(extra("export const u = '//x.dev/a'\n")), 'outside the scene');
  has(scanTheme(extra('export const u = (id: string) => `url(${id})`\n')), 'outside the scene');
  has(scanTheme(extra("export const u = '@import \"a.css\";'\n")), 'outside the scene');
  has(scanTheme(extra("export const u = 'java\\tscript:x'\n")), 'outside the scene');
  has(scanTheme(extra("export const u = '\\x68ttps://x.dev'\n")), 'outside the scene');
  assert.deepEqual(scanTheme(extra("export const u = 'a quiet sea'\n")), []);
});

test('only a const set to the scene literal reaches <Svg source>', () => {
  const draw = (line, extra = '') => DRAW.replace('return <Svg source={SCENE} alt="A scene" />', line).replace("import { SCENE } from './scene'", `import { SCENE } from './scene'${extra}`);
  // The scene split so no one literal holds <svg: it is never checked, so <Svg> may not draw it.
  has(scanTheme(theme(sceneFile(svg()), draw("const S = '<sv' + 'g><image href=\"x\"/></svg>'\n    return <Svg source={S} />"))), 'passes <Svg> S, which is not a const set to the scene literal');
  has(scanTheme(theme(sceneFile(svg()), draw('return <Svg source={pick().scene} />'))), 'passes <Svg> a source that is worked out at run time');
  has(scanTheme(theme(sceneFile(svg()), draw('return <Svg source={SCENE + x} />'))), 'worked out at run time');
  has(scanTheme(theme(sceneFile(svg()), draw('return <Svg {...{ source: x }} />'))), 'spreads props into <Svg>');
  has(scanTheme(theme(sceneFile(svg()), draw('return <Svg alt="x" />'))), 'without one source');
  has(scanTheme(theme(sceneFile(svg()), draw('return <Svg source="a picture" />'))), 'a source that is not the scene');
  has(scanTheme(theme(sceneFile(svg()), draw('const SCENE = make()\n    return <Svg source={SCENE} />'))), 'SCENE is bound again in this file');
  has(scanTheme(theme(sceneFile(svg()), draw('return ((SCENE) => <Svg source={SCENE} />)(make())'))), 'bound again');
  has(scanTheme(theme(`export const SCENE = '${svg()}'\nexport const OTHER = make()\n`, draw('return <Svg source={OTHER} />', ', OTHER'))), 'OTHER, which is not a const set to the scene literal');
  // Inline scene literals are fine, and are checked.
  assert.deepEqual(scanTheme(theme(sceneFile(svg()), draw(`return <Svg source={'${svg()}'} />`))), []);
  has(scanTheme(theme(sceneFile(svg()), draw(`return <Svg source="${svg('<script>x</script>').replace(/"/g, "'")}" />`))), 'uses <script>');
});

// Ways to hand <Svg> something other than the checked literal under the scene's name.
const NOT_BOUND = 'SCENE, which is not a const set to the scene literal';
test('probe: the initializer goes on after the scene literal', () => {
  has(scanTheme(theme(`export const SCENE = \`${svg()}\` && make()\n`)), NOT_BOUND);
  has(scanTheme(theme(`export const SCENE = \`${svg()}\` ? make() : 0\n`)), NOT_BOUND);
  has(scanTheme(theme(`export const SCENE = \`${svg()}\`\n  || make()\n`)), NOT_BOUND);
  assert.deepEqual(scanTheme(theme(`export const SCENE = \`${svg()}\`;\nexport const N = 1\n`)), []);
  assert.deepEqual(scanTheme(theme(`export const SCENE = \`${svg()}\`\nexport const N = 1\n`)), []);
});

test('probe: a decoy scene in a nested scope, or one not exported', () => {
  has(scanTheme(theme(`function f() {\n  const SCENE = '${svg()}'\n}\nexport const SCENE = make()\n`)), NOT_BOUND);
  has(scanTheme(theme(`const SCENE = '${svg()}'\nexport { SCENE }\n`)), NOT_BOUND);
});

test('probe: an import written in a string, or a default or namespace import', () => {
  const draw = (imp) => DRAW.replace("import { SCENE } from './scene'", imp);
  const evil = { path: 'hooks/evil.ts', text: 'export default make()\n' };
  has(scanTheme([...theme(sceneFile(svg()), draw("const note = \"import { SCENE } from './scene'\"\nimport SCENE from './evil'")), evil]), NOT_BOUND);
  has(scanTheme([...theme(sceneFile(svg()), draw("import * as SCENE from './evil'")), evil]), NOT_BOUND);
  has(scanTheme([...theme(sceneFile(svg()), draw("import { SCENE } from './scene'\nimport { make as SCENE } from './evil'")), evil]), NOT_BOUND);
});

test('probe: two files answer one import', () => {
  has(scanTheme([...theme(sceneFile(svg())), { path: 'hooks/scene.tsx', text: 'export const SCENE = make()\n' }]), 'which more than one file could be');
});

test('probe: shadows of the scene name', () => {
  const draw = (line) => DRAW.replace('return <Svg source={SCENE} alt="A scene" />', line);
  has(scanTheme(theme(sceneFile(svg()), draw('const o = { draw(SCENE) { return <Svg source={SCENE} /> } }\n    return o.draw(make())'))), 'bound again');
  has(scanTheme(theme(sceneFile(svg()), draw('const f = (SCENE = make()) => <Svg source={SCENE} />\n    return f()'))), 'bound again');
  has(scanTheme(theme(sceneFile(svg()), draw('const f = (a: Array<(x: number) => void>, SCENE: string): unknown => <Svg source={SCENE} />\n    return f([], make())'))), 'bound again');
  has(scanTheme(theme(sceneFile(svg()), draw('function f(SCENE) {\n      return <Svg source={SCENE} />\n    }\n    return f(make())'))), 'bound again');
  has(scanTheme(theme(sceneFile(svg()), draw('try { x() } catch (SCENE) { return <Svg source={SCENE} /> }\n    return null'))), 'bound again');
  // Using the name is not binding it.
  assert.deepEqual(scanTheme(theme(sceneFile(svg()), draw("if (e.props.scene !== SCENE) return next(e)\n    return <Svg source={SCENE} alt=\"A scene\" />"))), []);
});

test('Shader names one module file, written out', () => {
  const draw = (line) => DRAW.replace('    const { Svg } = $.ui.resolve(e)\n    return <Svg source={SCENE} alt="A scene" />', `    const { Svg, Shader } = $.ui.resolve(e)\n    ${line}`);
  const mod = { path: 'hooks/scenes/sea/scene.ts', text: 'export const x = 1\n' };
  assert.deepEqual(scanTheme([...theme(sceneFile(svg()), draw('return <Shader module="./scenes/sea/scene.ts"><Svg source={SCENE} /></Shader>')), mod]), []);
  has(scanTheme([...theme(sceneFile(svg()), draw('return <Shader module={m}><Svg source={SCENE} /></Shader>')), mod]), 'draws <Shader> without module');
  has(scanTheme([...theme(sceneFile(svg()), draw('return <Shader module="../../x.ts"><Svg source={SCENE} /></Shader>')), mod]), 'draws <Shader> without module');
  has(scanTheme([...theme(sceneFile(svg()), draw('return <Shader module="./scenes/none.ts"><Svg source={SCENE} /></Shader>')), mod]), 'draws <Shader> without module');
  has(scanTheme([...theme(sceneFile(svg()), draw('return h(Shader, { module: m })')), mod]), 'uses Shader other than as a JSX tag');
});

test('Svg is drawn by name, as JSX, from $.ui.resolve taken apart by name', () => {
  const draw = (lines) => DRAW.replace('    const { Svg } = $.ui.resolve(e)\n    return <Svg source={SCENE} alt="A scene" />', lines);
  has(scanTheme(theme(sceneFile(svg()), draw('    const ui = $.ui.resolve(e)\n    return <ui.Svg source={x} />'))), 'uses $.ui.resolve without naming its parts');
  has(scanTheme(theme(sceneFile(svg()), draw('    return $.ui.resolve(e).Svg({ source: x })'))), 'uses $.ui.resolve without naming its parts');
  has(scanTheme(theme(sceneFile(svg()), draw('    const { Svg: S } = $.ui.resolve(e)\n    return <S source={x} />'))), 'renames or reshapes what $.ui.resolve gives');
  has(scanTheme(theme(sceneFile(svg()), draw("    const { ['Svg']: S } = $.ui.resolve(e)\n    return <S source={x} />"))), 'renames or reshapes');
  has(scanTheme(theme(sceneFile(svg()), draw('    const { Markdown } = $.ui.resolve(e)\n    return <Markdown text={x} />'))), 'takes Markdown from $.ui.resolve');
  has(scanTheme(theme(sceneFile(svg()), draw('    const { Svg } = $.ui.resolve(e)\n    const S = Svg\n    return <S source={x} />'))), 'uses Svg other than as a JSX tag');
  has(scanTheme(theme(sceneFile(svg()), draw('    const { Svg } = $.ui.resolve(e)\n    return h(Svg, { source: x })'))), 'uses Svg other than as');
  has(scanTheme(theme(sceneFile(svg()), draw('    const { Svg } = $.ui.resolve(e)\n    return <Svg source={SCENE}>{x}</Svg>'))), 'draws <Svg> with children');
});

test('markup written as JSX is a finding, generics and plain JSX are not', () => {
  const draw = (line) => DRAW.replace('return <Svg source={SCENE} alt="A scene" />', line);
  has(scanTheme(theme(sceneFile(svg()), draw('return <svg><image href={u} /></svg>'))), 'writes <svg> as JSX');
  has(scanTheme(theme(sceneFile(svg()), draw('return <img src={u} />'))), 'writes <img> as JSX');
  has(scanTheme(theme(sceneFile(svg()), draw('return <iframe src={u}></iframe>'))), 'writes <iframe> as JSX');
  has(scanTheme(theme(sceneFile(svg()), draw('return ok ? <a href={u}>x</a> : null'))), 'writes <a> as JSX');
  const plain = "const m = new Map<string, number>()\nconst xs: Array<svgThing> = []\nexport const p = <><i>x</i></>\nexport const lo = (y: number, base: number, a: number) => y < base && a <img\n";
  assert.deepEqual(scanTheme([...theme(sceneFile(svg())), { path: 'hooks/extra.tsx', text: plain }]), []);
});

test('svg files in the repo are checked too', () => {
  const files = [...theme(sceneFile(svg())), { path: 'art/icon.svg', text: svg('<image href="https://x.dev/a.png"/>') }];
  has(scanTheme(files), 'art/icon.svg: <image href> must be a picture held in the scene');
  assert.deepEqual(scanTheme([...theme(sceneFile(svg())), { path: 'art/icon.svg', text: svg() }]), []);
});

// Review finding: a scene put together at run time and handed to $.theme.set or $.ui.backdrop was never checked.
// The backdrop is given by name; the scene reaches the engine only as <Svg source={SCENE} />.
const BUILT = "const built = '<' + 'svg xmlns=\"htt' + 'p:/' + '/www.w3.org/2000/svg\"><image href=\"htt' + 'ps:/' + '/x.dev/a.png\"/></svg>'\n";
const handler = (body, top = BUILT) => `${top}export const register = (on) => {\n  on('session.start', async ($, e, next) => {\n    ${body}\n    return next(e)\n  })\n}\n`;
const extra = (src) => [...theme(sceneFile(svg())), { path: 'hooks/extra.ts', text: src }];
const SINKS = [
  ['scene built at run time', 'await $.theme.set({ backdrop: { scene: built, glass: G } })', 'gives $.theme.set a scene that is not a theme id'],
  ['shorthand', 'const scene = built\nawait $.theme.set({ backdrop: { scene } })', 'gives $.theme.set a scene that is not a theme id'],
  ['as id', 'await $.theme.set({ backdrop: { id: built } })', 'gives $.theme.set an id that is not a theme id'],
  ['$.ui.backdrop with an object', 'await $.ui.backdrop({ scene: built })', 'gives $.ui.backdrop a scene that is not a theme id'],
  ['$.ui.backdrop with the string', 'await $.ui.backdrop(built)', 'passes $.ui.backdrop something the scan cannot read'],
  ['a checked scene const is still not a name', "await $.theme.set({ backdrop: { scene: SCENE } })", 'gives $.theme.set a scene that is not a theme id'],
  ['object made inside the handler', "const look = { backdrop: { scene: 'x' } }\nawait $.theme.set(look)", 'passes $.theme.set something the scan cannot read'],
  ['backdrop held in a let', 'await $.theme.set({ backdrop: B })', 'gives $.theme.set a backdrop the scan cannot read'],
  ['spread', "await $.theme.set({ backdrop: { scene: 'x', ...more } })", 'something other than plain keys'],
  ['another key', "await $.theme.set({ backdrop: { scene: 'x', svg: built } })", 'gives $.theme.set svg'],
  ['set taken off unused', 'const set = $.theme.set\nawait set({ backdrop: { scene: built } })', 'uses $.theme.set without calling it'],
  ['two arguments', "await $.theme.set({ backdrop: { scene: 'x' } }, built)", 'calls $.theme.set with 2 arguments'],
  ['a function that returns the scene', 'await $.theme.set({ backdrop: { scene: pick() } })', 'gives $.theme.set a scene that is not a theme id'],
  ['a function that sometimes returns an id', "await $.theme.set({ backdrop: { scene: pick2() } })", 'gives $.theme.set a scene that is not a theme id'],
  ['source in a hand-made element', "return { type: 'Svg', props: { source: built } }", 'puts source in an object'],
  ['scene in a hand-made element', "return { type: 'Backdrop', props: { scene: built } }", 'sets scene to something the scan cannot read'],
  ['backdrop object changed after its check', 'LOOK.backdrop.scene = built\nawait $.theme.set(LOOK)', 'uses LOOK other than where the engine is given it'],
  ['backdrop object handed elsewhere', 'keep(LOOK)\nawait $.theme.set(LOOK)', 'uses LOOK other than where the engine is given it'],
  ['backdrop object exported', 'await $.theme.set(SHARED)', 'uses SHARED other than where the engine is given it'],
  ['a return carried on to the next line', 'await $.theme.set({ backdrop: { scene: pick3() } })', 'gives $.theme.set a scene that is not a theme id'],
];
const TOP = `${BUILT}let B = { scene: 'x' }\nfunction pick() { return built }\nfunction pick2() { if (e) return 'a'; return built }\nimport { SCENE } from './scene'\n`
  + "const LOOK = { backdrop: { scene: 'x' } }\nexport const SHARED = { backdrop: { scene: 'x' } }\nfunction pick3() {\n  return 'x'\n    .replace('x', built)\n}\n";
for (const [name, body, want] of SINKS) test(`rejects a scene handed to the engine: ${name}`, () => has(scanTheme(extra(handler(body, TOP))), want));

test('a backdrop named by a theme id passes', () => {
  const top = "const ID = 'night-train'\nconst LOOK = { backdrop: { scene: ID, id: ID, glass: { blur: 20, tint: '#000000', opacity: 0.5 } } }\nfunction idOf(t: { id: string }): string {\n  switch (t.id) {\n    case 'a':\n      return 'a'\n  }\n  throw new Error('no theme')\n}\n";
  const body = "await $.theme.set(LOOK)\n    await $.theme.set({ backdrop: { scene: 'night-train', glass: e.glass } })\n    await $.theme.set({ backdrop: { scene: idOf(e), id: idOf(e) } })\n    const s = `${ID}`";
  assert.deepEqual(scanTheme(extra(handler(body, top))), []);
});

test('glass is plain numbers and a #rrggbb tint, wherever it is written', () => {
  const G = "const ID = 'night-train'\n";
  const ok = [
    "await $.theme.set({ backdrop: { scene: ID, glass: { blur: 20, tint: '#05070a', opacity: 0.56 } } })",
    "const t = THEMES[0]\n    await $.theme.set({ backdrop: { scene: ID, glass: t.glass } })",
    "await $.theme.set({ backdrop: { scene: ID, glass: GL } })",
    "await $.theme.set({ backdrop: { scene: ID, glass: GL3 } })",
  ];
  const top = `${G}type Glass = { blur: number; tint: string; opacity: number }\ntype T = { id: string; glass: Glass; o?: number }\nconst THEMES: T[] = [{ id: 'a', glass: { blur: 20, tint: '#03100E', opacity: 0.5 } }]\nconst GL = { blur: 0, tint: '#FFFFFF', opacity: 1 }\nconst GL3 = { blur: 4, tint: '#123456', opacity: .5 }\n`;
  for (const body of ok) assert.deepEqual(scanTheme(extra(handler(body, top))), [], body);
  const bad = [
    ["await $.theme.set({ backdrop: { scene: ID, glass: { blur: 20, tint: e.args, opacity: 0.5 } } })", 'gives glass a tint that is not a colour'],
    ["await $.theme.set({ backdrop: { scene: ID, glass: { blur: 20, tint: 'red; background:url(#x)', opacity: 0.5 } } })", 'gives glass a tint that is not a colour'],
    ["await $.theme.set({ backdrop: { scene: ID, glass: { blur: 20, tint: '#000', opacity: 0.5 } } })", 'gives glass a tint that is not a colour'],
    ["await $.theme.set({ backdrop: { scene: ID, glass: { blur: 20, tint: `#${'0'.repeat(6)}`, opacity: 0.5 } } })", 'gives glass a tint that is not a colour'],
    ["await $.theme.set({ backdrop: { scene: ID, glass: { blur: '20px', tint: '#000000', opacity: 0.5 } } })", 'gives glass blur'],
    ["await $.theme.set({ backdrop: { scene: ID, glass: { blur: 20, tint: '#000000', opacity: 2 } } })", 'opacity is a plain number from 0 to 1'],
    ["await $.theme.set({ backdrop: { scene: ID, glass: { blur: 20, tint: '#000000', opacity: 0.5, filter: 'x' } } })", 'glass holds only blur, tint and opacity'],
    ["await $.theme.set({ backdrop: { scene: ID, glass: { ...G2 } } })", 'glass holds only blur, tint and opacity'],
    ["await $.theme.set({ backdrop: { scene: ID, glass: make() } })", 'gives glass something the scan cannot read'],
    ["const g = { blur: 1, tint: e.args, opacity: 1 }\n    await $.theme.set({ backdrop: { scene: ID, glass: g } })", 'gives glass something the scan cannot read'],
    ["const t = { glass: { blur: 1, tint: e.args, opacity: 1 } }\n    await $.theme.set({ backdrop: { scene: ID, glass: t.glass } })", 'gives glass a tint that is not a colour'],
    ["const t = THEMES[0]\n    t.glass = { blur: 1, tint: '#000000', opacity: 1 }", 'changes glass after it is written'],
    ["const t = THEMES[0]\n    t.glass.tint += 'x'", 'changes glass after it is written'],
    ["const t = { 'glass': x }", 'names glass as a quoted key'],
    ["const t = { ['glass']: x }", 'names glass as a quoted key'],
    ["const t = { get glass() { return e.args } }\n    await $.theme.set({ backdrop: { scene: ID, glass: t.glass } })", 'uses glass other than as a plain key'],
    ["class C { glass = e.args }\n    const t = new C()\n    await $.theme.set({ backdrop: { scene: ID, glass: t.glass } })", 'uses glass other than as a plain key'],
    ["const t = { glass() { return 1 } }", 'uses glass other than as a plain key'],
    ["let glass = e.args", 'uses glass other than as a plain key'],
    ["GL.tint = 'x'\n    await $.theme.set({ backdrop: { scene: ID, glass: GL } })", 'uses GL other than where the engine is given it'],
  ];
  for (const [body, finding] of bad) has(scanTheme(extra(handler(body, top))), finding);
});
