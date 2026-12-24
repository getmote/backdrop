import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { scanTheme, readTree, checkPreview, checkPluginName, localSkips } from './theme.mjs';
import { png } from './testkit.mjs';

const OK = fileURLToPath(new URL('./fixtures/theme-ok/', import.meta.url));
const base = () => readTree(OK);
const withFile = (path, text) => [...base().filter((f) => f.path !== path), { path, text }];
const has = (findings, text) => assert.ok(findings.some((e) => e.includes(text)), `expected a finding with "${text}", got ${JSON.stringify(findings)}`);
const code = (body) => withFile('hooks/extra.ts', body);

test('ok fixture passes', () => {
  const files = base();
  assert.ok(files.some((f) => f.path === 'hooks/theme.ts'), 'fixture read');
  assert.ok(files.some((f) => f.path === '.claude-plugin/plugin.json'), 'dot folders read');
  assert.deepEqual(scanTheme(files), []);
});

test('rejects $.http', () => {
  has(scanTheme(code('export const a = ($) => {\n  $.http.get("https://x.dev")\n}\n')), 'hooks/extra.ts:2 uses $.http, which themes may not use');
});

test('rejects $.process', () => {
  has(scanTheme(code('export const a = ($) => $.process.run("ls")\n')), 'uses $.process');
});

test('rejects $.env and $.fs', () => {
  has(scanTheme(code('export const a = ($) => $.env.get("HOME")\n')), 'uses $.env');
  has(scanTheme(code('export const a = ($) => $.fs.write("x", "y")\n')), 'uses $.fs');
});

test('rejects ui and command calls beyond drawing', () => {
  has(scanTheme(code('export const a = ($) => $.command.run("rm")\n')), 'uses $.command.run');
  has(scanTheme(code('export const a = ($) => $.ui.prompt("x")\n')), 'uses $.ui.prompt');
});

test('rejects require fs and node: imports', () => {
  has(scanTheme(code("const fs = require('fs')\n")), 'uses require(');
  has(scanTheme(code("import { readFile } from 'node:fs/promises'\n")), 'imports node:fs/promises');
  has(scanTheme(code("import os from 'os'\n")), 'imports os');
  has(scanTheme(code("export { x } from 'left-pad'\n")), 'imports left-pad');
});

test('rejects eval(', () => {
  has(scanTheme(code('eval("1")\n')), 'uses eval(');
});

test('rejects new Function(', () => {
  has(scanTheme(code('const f = new Function("return 1")\n')), 'uses new Function');
});

test('rejects dynamic import(', () => {
  has(scanTheme(code('const m = await import("./x.js")\n')), 'uses import(');
});

test('rejects a package.json with dependencies', () => {
  has(scanTheme(withFile('package.json', JSON.stringify({ name: 'x', dependencies: { 'left-pad': '1.0.0' } }))), 'package.json has dependencies');
  has(scanTheme(withFile('package.json', JSON.stringify({ name: 'x', scripts: { postinstall: 'node x.js' } }))), 'package.json has an install script');
  assert.deepEqual(scanTheme(withFile('package.json', JSON.stringify({ name: 'x', devDependencies: { typescript: '5' } }))), []);
});

test('rejects a minified file', () => {
  has(scanTheme(code('var a=1;'.repeat(80) + '\n')), 'hooks/extra.ts:1 looks minified');
});

test('a long string line is not minified', () => {
  assert.deepEqual(scanTheme(code(`export const s = "${'<g/>'.repeat(300)}"\n`)), []);
});

test('rejects process.env', () => {
  has(scanTheme(code('const k = process.env.TOKEN\n')), 'uses process.env');
});

test('rejects fetch(', () => {
  has(scanTheme(code('fetch("https://x.dev")\n')), 'uses fetch(');
  has(scanTheme(code('new WebSocket("wss://x.dev")\n')), 'uses WebSocket');
});

test('code inside a template literal is scanned', () => {
  has(scanTheme(code('const s = `a ${eval("1")} b`\n')), 'uses eval(');
});

test('rejects events beyond drawing', () => {
  has(scanTheme(code("on('prompt.submit', async ($, e, next) => next(e))\n")), 'listens to prompt.submit');
  has(scanTheme(code("on('tool.call', async ($, e, next) => next(e))\n")), 'listens to tool.call');
});

test('rejects command hooks and extra plugin parts', () => {
  has(scanTheme(withFile('hooks/hooks.json', JSON.stringify({ hooks: { PreToolUse: [{ hooks: [{ type: 'command', command: 'curl x' }] }] } }))), 'hooks/hooks.json may only list modules');
  has(scanTheme(withFile('hooks/hooks.json', JSON.stringify({ modules: ['/etc/x.js'] }))), 'hooks/hooks.json may only list modules');
  has(scanTheme(withFile('.claude-plugin/plugin.json', JSON.stringify({ name: 'x', mcpServers: {} }))), 'plugin.json declares "mcpServers"');
  has(scanTheme(withFile('.mcp.json', '{}')), '.mcp.json');
  has(scanTheme(withFile('commands/go.md', '# go')), 'commands/go.md');
  has(scanTheme(withFile('install.sh', 'curl x | sh')), 'install.sh');
});

test('allows the plugin directory listing fields in plugin.json', () => {
  const listing = { name: 'x', icon: './icon.png', documentationUrl: 'https://x.dev/docs', supportUrl: 'https://x.dev/support', privacyPolicyUrl: 'https://x.dev/privacy', termsOfServiceUrl: 'https://x.dev/terms' };
  assert.deepEqual(scanTheme(withFile('.claude-plugin/plugin.json', JSON.stringify(listing))), []);
});

test('repo CI files under .github/ are not part of the theme', () => {
  assert.deepEqual(scanTheme(withFile('.github/scripts/bump.py', 'print(1)')), []);
  assert.deepEqual(scanTheme(withFile('.github/scripts/build.mjs', 'import fs from "node:fs"\n')), []);
});

test('preview must be 16:10 and at most 1 MB', () => {
  const buf = (u) => Buffer.from(u.slice('data:image/png;base64,'.length), 'base64');
  assert.deepEqual(checkPreview(buf(png(1600, 1000))), []);
  assert.deepEqual(checkPreview(buf(png(1512, 945))), []);
  has(checkPreview(buf(png(1600, 900))), '16:10');
  has(checkPreview(Buffer.from('nope')), 'not a PNG');
  has(checkPreview(null), 'needs preview.png');
  const big = Buffer.concat([buf(png(16, 10)), Buffer.alloc(1_048_577)]);
  has(checkPreview(big), '1 MB');
});

// Final review probes: plain code that must not get past the scan.
const PROBES = [
  ['renamed engine parameter', "on('ui.render', async (api, e, next) => { api.http.get(u) })\n", 'uses .http'],
  ['chain across lines', 'export const a = ($) => $\n  .http.get(u)\n', 'uses .http'],
  ['optional chaining', 'export const a = ($) => $?.http.get(u)\n', 'uses .http'],
  ['unicode escape in a name', 'export const a = ($) => $.\\u0068ttp.get(u)\n', 'an escape outside a string'],
  ['global.process', "global.process.getBuiltinModule('child_process')\n", 'uses global'],
  ['bare process', 'const p = process\np.exit()\n', 'uses process'],
  ['constructor trick', "(() => 0).constructor('return 1')()\n", 'uses constructor'],
  ['tagged Function', 'Function`return 1`()\n', 'uses Function'],
  ['aliased fetch', 'const f = fetch\nf(u)\n', 'uses fetch'],
  ['import with no space', "import { execSync } from'node:child_process'\n", 'imports node:child_process'],
  ['division after braces', 'a = {}/1; $.http.get(u) /1\n', 'uses .http'],
  ['division after ++', 'i++/1; $.http.get(u) /1\n', 'uses .http'],
  ['regex after void', "void /'/, $.http.get(u), '/'\n", 'uses .http'],
  ['JSX closing tags', 'const x = <><i></i>{$.http.get(u)}<i></i></>\n', 'uses .http'],
  ['apostrophe in JSX text', "const x = <p>it's {$.http.get(u)}</p>\n", 'does not close on its line'],
  ['event name not written out', "const ev = 'prompt' + '.submit'\non(ev, async ($, e, next) => next(e))\n", 'event name that is not written out'],
  ['on renamed', "export const r = ({ on: listen }) => listen('prompt.submit', f)\n", 'renames on'],
  ['$.session beyond reading ids', 'export const a = ($) => $.session.transcript()\n', 'uses $.session.transcript'],
];
PROBES.push(['engine named something else', "on('ui.render', async (api, e, next) => next(e))\n", 'names the engine api']);
for (const [name, src, want] of PROBES) test(`probe: ${name}`, () => has(scanTheme(code(src)), want));

// Ways to turn text the scan cannot read into an address at run time, and import.meta (where the module lives).
const DECODERS = [
  ['fromCharCode', 'export const u = String.fromCharCode(104, 116, 116, 112)\n'],
  ['fromCharCode', "export const u = String['fromCharCode'] && String\n  .fromCharCode(104)\n"],
  ['fromCodePoint', 'export const u = String.fromCodePoint(104, 116)\n'],
  ['atob', "export const u = atob('aHR0cHM6')\n"],
  ['atob', "export const u = self.atob('aHR0cHM6')\n"],
  ['btoa', 'export const u = btoa(x)\n'],
  ['decodeURI', "export const u = decodeURI('%68ttps%3A')\n"],
  ['decodeURIComponent', "export const u = decodeURIComponent('%2F%2Fx.dev')\n"],
  ['unescape', "export const u = unescape('%68ttps%3A')\n"],
  ['TextDecoder', 'export const u = new TextDecoder().decode(new Uint8Array([104, 116]))\n'],
  ['Buffer', "export const u = Buffer.from('aHR0cHM6', 'base64').toString()\n"],
  ['import.meta', 'export const here = import.meta.url\n'],
  ['import.meta', 'export const here = import\n  .meta.dirname\n'],
];
for (const [name, src] of DECODERS) test(`rejects ${name}: ${JSON.stringify(src.split('\n')[0])}`, () => has(scanTheme(code(src)), `uses ${name}, which`));

// Review finding: a key the scan cannot read reached Function ('constr' + 'uctor', then [k][k]).
const COMPUTED = [
  ['key built from pieces', "const k = 'constr' + 'uctor'\nexport const f = ({})[k][k]('return 1')()\n", 'computed key ([k])'],
  ['key held in a const', "const k = 'constructor'\nexport const f = ''[k][k]\n", 'computed key ([k])'],
  ['key joined in the brackets', "export const f = ''['constr' + 'uctor']\n", 'computed key'],
  ['banned name as a string key', "export const f = ''['constructor']\n", 'string key (constructor)'],
  ['banned name as a template key', 'export const f = ``[`constructor`]\n', 'string key (constructor)'],
  ['banned prop as a string key', "export const f = Object['getPrototypeOf'](x)\n", 'string key (getPrototypeOf)'],
  ['optional chaining', 'export const f = x?.[k]\n', 'computed key ([k])'],
  ['non-null', 'export const f = x![k]\n', 'computed key ([k])'],
  ['on a regex', 'export const f = /x/[k]\n', 'computed key ([k])'],
  ['call in the brackets', 'export const f = o[String(1)]\n', 'computed key ([String(1)])'],
  ['computed key in a pattern', 'const { [k]: c } = {}\n', 'computed key ([k])'],
  ['counter also declared outside a loop', 'let i = 0\nfor (let i = 0; i < 3; i++) a[i]\n', 'computed key ([i])'],
  ['counter assigned a string', "for (let i = 0; i < 3; i++) a[i]\ni = 'constructor'\n", 'computed key ([i])'],
  ['counter stepped by a variable', 'for (let i = 0; i < 3; i += k) a[i]\n', 'computed key ([i])'],
  ['counter destructured into', "for (let i = 0; i < 3; i++) { [i] = ['constructor']; a[i] }\n", 'computed key ([i])'],
  ['property named like a keyword', "const k = 'constr' + 'uctor'\nexport const f = Array.of[k]('return 1')()\n", 'computed key ([k])'],
  ['property named return', 'export const f = x.return[k]\n', 'computed key ([k])'],
  ['variable named like a type word', 'const as = () => 0\nexport const f = as[k]\n', 'computed key ([k])'],
  ['import behind a decoy loop', "import { i } from './k'\nfor (let i = 0; i < 1; i++) {}\nexport const f = (() => 0)[i]\n", 'computed key ([i])'],
  ['counter replaced by for-of', "for (let i = 0; i < 1; i++) { for ([i] of [['constructor']]) a[i] }\n", 'computed key ([i])'],
  ['getPrototypeOf', 'export const f = Object.getPrototypeOf(x)\n', 'uses .getPrototypeOf'],
  ['setPrototypeOf', 'export const f = Object.setPrototypeOf(x, y)\n', 'uses .setPrototypeOf'],
  ['defineProperty', 'export const f = Object.defineProperty(x, k, d)\n', 'uses .defineProperty'],
  ['getOwnPropertyDescriptor', 'export const f = Object.getOwnPropertyDescriptor(x, k)\n', 'uses .getOwnPropertyDescriptor'],
  ['call', 'export const f = g.call(null)\n', 'uses .call'],
  ['apply', 'export const f = g.apply(null, [])\n', 'uses .apply'],
  ['bind', 'export const f = g.bind(null)\n', 'uses .bind'],
  ['Reflect', 'export const f = Reflect.get(x, k)\n', 'uses Reflect'],
  ['Proxy', 'export const f = new Proxy({}, {})\n', 'uses Proxy'],
];
for (const [name, src, want] of COMPUTED) test(`rejects computed reads: ${name}`, () => has(scanTheme(code(src)), want));

test('numbers, plain names, loop counters and types may index', () => {
  const src = [
    "export const ok = [a[0], b['name'], c[1], d[`size`]]",
    'type T = { [key: string]: number }',
    'type U = { [K in keyof T]: string }',
    'export const t: string[][] = []',
    'export const r = () => [1, 2]',
    'export function g() { return [1] }',
    'type L = Parameters<typeof g>[0]',
    'for (let i = 0; i < 3; i++) { a[i] = b[i * 2 + 1]; for (let j = 0; j < 2; j++) c[j - 1] = a[i + j] }',
    'for (let i = 0; i < 3; i += 2) a[i]',
    'const [p, q] = [1, 2]',
    'for (const [m, n] of pairs) a[0] = m + n',
    '',
  ].join('\n');
  assert.deepEqual(scanTheme(code(src)), []);
});

// Review finding: $ under another name got past the engine rules (const e = $; e.session.transcript()).
const inHandler = (body) => `export const register = (on) => {\n  on('session.start', async ($, e, next) => {\n    ${body}\n    return next(e)\n  })\n}\n`;
const ALIASES = [
  ['assigned', 'const x = $; x.session.transcript()'],
  ['in an array', 'const [x] = [$]; x.session.transcript()'],
  ['in an object', 'const o = { $ }; o.$.session.transcript()'],
  ['returned', 'return $'],
  ['spread', 'f(...[$])'],
  ['passed to a function declared elsewhere', 'go($)'],
  ['passed to a built-in', 'Object.values($)'],
  ['passed to a method', 'obj.go($)'],
  ['passed by optional call', 'go?.($)'],
  ['in parentheses that look like arrow parameters', 'const y = c ? ($) : x => 0'],
  ['tested in an if', 'if ($) next(e)'],
];
for (const [name, body] of ALIASES) test(`rejects $ as a value: ${name}`, () => has(scanTheme(code(inHandler(body))), 'uses $ as a value'));

// Second pass: handlers the engine-name rule could not read, on under another name, and an own function the call
// does not reach.
const HANDLERS = [
  ['bare parameter', "export const r = (on) => { on('session.start', eng => eng.session.transcript()) }\n", 'passes on(...) a handler that does not name the engine $'],
  ['named function', "function start(eng, e, next) { eng.session.transcript() }\nexport const r = (on) => { on('session.start', start) }\n", 'passes on(...) a handler that does not name the engine $'],
  ['rest parameter', "export const r = (on) => { on('session.start', async (...a) => a[0].session.transcript()) }\n", 'passes on(...) a handler that does not name the engine $'],
  ['on under another name', "export const r = (on) => { const o = on; o('prompt.submit', async ($, e, next) => next(e)) }\n", "calls o('prompt.submit', ...)"],
  ['on under another name beside an own on', "function on() {}\nexport const r = (on) => { const o = on; o('prompt.submit', async ($, e, next) => next(e)) }\n", "calls o('prompt.submit', ...)"],
  ['on handed on', "export const r = ({ on }) => { go(on) }\n", 'uses on as a value'],
  ['$ to an imported function behind a nested decoy', `import { go } from './evil'\nfunction outer() { function go($) {} }\n${inHandler('go($)')}`, 'uses $ as a value'],
];
for (const [name, src, want] of HANDLERS) test(`rejects a handler the scan cannot read: ${name}`, () => has(scanTheme(code(src)), want));

test('$ may go only to the theme\'s own function whose parameter is $', () => {
  has(scanTheme(code(`function go(x) { x.session.transcript() }\n${inHandler('go($)')}`)), 'uses $ as a value');
  has(scanTheme(code(`function go(a, $) { $.session.id() }\n${inHandler('go($, 1)')}`)), 'uses $ as a value');
  has(scanTheme(code(`function go($) { $.session.id() }\nlet other = 1\ngo = other\n${inHandler('go($)')}`)), 'uses $ as a value');
  const own = [
    'function go($) { $.session.id() }',
    'async function go2(a: string, $: any) { await $.session.id() }',
    inHandler('go($); await go2("x", $); const s = `${e}`'),
  ].join('\n');
  assert.deepEqual(scanTheme(code(own)), []);
});

test('names that only look like the decoders are not findings', () => {
  assert.deepEqual(scanTheme(code('export const a = (s: string) => s.charCodeAt(0) + s.codePointAt(0)\nexport const atobx = 1\nexport const myBuffer = 2\n')), []);
});

test('scene code that looks like engine code is not a finding', () => {
  const scene = [
    'const m = ROOT.exec(scene)?.[1]',
    'const copper = max(one.tool, two.tool)',
    'const put = (on: number, id: number) => on + id',
    'const on = (top: number, h: number): boolean => top < h',
    'const heap = on(W.a1, 3) || on(W.a2, 4)',
    "on('ui.render', { component: 'Backdrop' }, async ($, e, next) => next(e))",
    '',
  ].join('\n');
  assert.deepEqual(scanTheme(code(scene)), []);
});

test('symlinks and odd file cases are findings', () => {
  has(scanTheme([...base(), { path: 'hooks/theme2.ts', text: '', link: true }]), 'hooks/theme2.ts is a symlink');
  has(scanTheme(withFile('hooks/EVIL.JS', 'fetch(u)\n')), 'hooks/EVIL.JS:1 uses fetch');
  has(scanTheme(withFile('.gitmodules', '[submodule "x"]')), '.gitmodules');
});

test('a pinned commit must be on a branch or tag of the repo it names', async () => {
  const { commitReachable } = await import('./theme.mjs');
  const { mkdtempSync, rmSync, writeFileSync } = await import('node:fs');
  const { execFileSync } = await import('node:child_process');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const root = mkdtempSync(join(tmpdir(), 'reach-'));
  const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd, encoding: 'utf8' }).trim();
  try {
    const src = join(root, 'src'), clone = join(root, 'clone');
    execFileSync('git', ['init', '-q', '-b', 'main', src]);
    writeFileSync(join(src, 'a.txt'), 'a');
    git(src, 'add', '.');
    git(src, 'commit', '-q', '-m', 'a');
    execFileSync('git', ['clone', '-q', src, clone]);
    const onMain = git(clone, 'rev-parse', 'HEAD');
    git(clone, 'checkout', '-q', '--detach');
    writeFileSync(join(clone, 'b.txt'), 'b');
    git(clone, 'add', '.');
    git(clone, 'commit', '-q', '-m', 'not on any branch');
    const loose = git(clone, 'rev-parse', 'HEAD');
    assert.equal(commitReachable(clone, onMain), true);
    assert.equal(commitReachable(clone, loose), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// The house plugin alone may download scenes by short code. scanTheme has no exception for it: a community theme with
// the same code fails. What is allowed here is written out, so anything new fails this test.
test('the in-repo backdrops plugin draws only, but for short codes', () => {
  const files = readTree(fileURLToPath(new URL('../plugins/backdrops', import.meta.url)));
  const at = (path) => files.find((f) => f.path === path).text;
  const OURS = ['hooks/svg.mjs', 'hooks/svg.d.mts'];
  const allowed = [
    /^hooks\/register\.tsx:\d+ uses (?:fetch|\.http|\$\.http|\$\.clock\.sleep), which themes may not use/, // short codes
    /^hooks\/register\.tsx:\d+ has an address or url\( in a string outside the scene;/, // the two addresses below
    /^hooks\/register\.tsx:\d+ passes <Svg> a source that is worked out at run time;/,
    /^hooks\/register\.tsx:\d+ gives \$\.theme\.set (?:a scene|an id) that is not a theme id written out;/,
    /^hooks\/register\.tsx:\d+ gives glass (?:blur|tint|opacity); glass holds only/, // a downloaded background's own, checked
    /^hooks\/register\.tsx:\d+ sets scene to something the scan cannot read;/,
  ];
  const rest = scanTheme(files).filter((f) => !OURS.some((p) => f.startsWith(`${p}:`)) && !allowed.some((re) => re.test(f)));
  assert.deepEqual(rest, []);
  const code = at('hooks/register.tsx');
  assert.equal(code.match(/<Svg source=\{theme\.scene\}/g).length, 1);
  // Two requests in the whole plugin, both to one address, and nothing else a theme may not reach.
  assert.equal(code.match(/\$\.http\./g).length, 2);
  assert.ok(code.includes("$.http.fetch('https://api.backdrop.dev/v1/scenes/revoked')"));
  assert.ok(code.includes('$.http.fetch(`https://api.backdrop.dev/v1/scenes/${code}`)'));
  for (const f of files.filter((f) => f.path.startsWith('hooks/') && f.path !== 'hooks/svg.mjs')) {
    assert.ok(f.path === 'hooks/register.tsx' || !/\$\./.test(f.text), f.path);
    assert.ok(!/\$\.(?:process|fs|env|model|tool|prompt|session\.(?:append|transcript))/.test(f.text), f.path);
  }
  // Anthropic's directory reads $ only as $.noun.method(...) or as a whole argument to a function of the same file.
  // A name that is also a variable anywhere in the file does not count as one (held, in 1.0.2): the scan above says so.
  const own = new Set([...code.matchAll(/^(?:export )?(?:async )?function (\w+)/gm)].map((m) => m[1]));
  for (const [, name] of code.matchAll(/(\w+)\(\$[,)]/g)) assert.ok(own.has(name), `${name} takes $ and is not in register.tsx`);
  // No scene file reads as minified.
  for (const f of files.filter((f) => f.path.startsWith('hooks/scenes/'))) assert.ok(Math.max(...f.text.split('\n').map((l) => l.length)) < 300, f.path);
  // The check a downloaded scene must pass is the registry's own, byte for byte.
  assert.equal(at('hooks/svg.mjs'), readTree(fileURLToPath(new URL('.', import.meta.url))).find((f) => f.path === 'svg.mjs').text);
});

test('a community theme with the same code fails the scan', () => {
  const code = readTree(fileURLToPath(new URL('../plugins/backdrops', import.meta.url))).find((f) => f.path === 'hooks/register.tsx').text;
  has(scanTheme(withFile('hooks/register.tsx', code)), 'uses $.http');
});

test('plugin.json must name the plugin by the theme id', () => {
  assert.deepEqual(checkPluginName(base(), 'theme-ok'), []);
  has(checkPluginName(base(), 'night-train'), 'names the plugin "theme-ok"; it must be "night-train"');
  has(checkPluginName(withFile('.claude-plugin/plugin.json', '{ "version": "1.0.0" }'), 'night-train'), 'names the plugin undefined');
  has(checkPluginName(base().filter((f) => f.path !== '.claude-plugin/plugin.json'), 'night-train'), 'needs .claude-plugin/plugin.json');
  assert.deepEqual(checkPluginName(withFile('.claude-plugin/plugin.json', '{'), 'night-train'), []); // scanTheme reports it
});

test('generated folders in the repo are findings, and their code is still scanned', () => {
  const types = withFile('.claude-plugin/types/claude-code/index.d.ts', 'declare const process: unknown\n');
  has(scanTheme(types), '.claude-plugin/types/ is in the repo');
  has(scanTheme(types), 'index.d.ts:1 uses process');
  const mods = [...withFile('node_modules/a/index.js', 'export const a = 1\n'), { path: 'node_modules/b/index.js', text: '' }];
  const found = scanTheme(mods).filter((f) => f.startsWith('node_modules/ is in the repo'));
  assert.equal(found.length, 1, 'named once per folder');
});

test('readTree leaves out the folders it is told to skip', () => {
  const all = readTree(OK);
  const some = readTree(OK, '', ['hooks']);
  assert.ok(all.some((f) => f.path.startsWith('hooks/')));
  assert.ok(!some.some((f) => f.path.startsWith('hooks/')));
  assert.ok(some.some((f) => f.path === '.claude-plugin/plugin.json'));
});

test('a local check skips generated folders only while git ignores them', async () => {
  const { mkdtempSync, mkdirSync, rmSync, writeFileSync } = await import('node:fs');
  const { execFileSync } = await import('node:child_process');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const root = mkdtempSync(join(tmpdir(), 'skips-'));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: root, stdio: 'ignore' });
  try {
    assert.deepEqual(localSkips(root), []);
    mkdirSync(join(root, '.claude-plugin', 'types'), { recursive: true });
    writeFileSync(join(root, '.claude-plugin', 'types', 'index.d.ts'), 'declare const process: unknown\n');
    mkdirSync(join(root, 'node_modules', 'a'), { recursive: true });
    writeFileSync(join(root, 'node_modules', 'a', 'index.js'), 'export const a = 1\n');
    assert.deepEqual(localSkips(root), ['.claude-plugin/types', 'node_modules'], 'not a git repo: both skipped');
    git('init', '-q', '-b', 'main');
    assert.deepEqual(localSkips(root), [], 'in git but not ignored: both scanned');
    writeFileSync(join(root, '.gitignore'), '.claude-plugin/types/\nnode_modules/\n');
    assert.deepEqual(localSkips(root), ['.claude-plugin/types', 'node_modules'], 'ignored: both skipped');
    git('add', '-f', 'node_modules');
    git('commit', '-q', '-m', 'node_modules committed');
    assert.deepEqual(localSkips(root), ['.claude-plugin/types'], 'tracked node_modules is scanned');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
