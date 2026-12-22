// The theme template as a generator, and the check that a theme is the template with only its data filled in.
//
// A theme from anyone who is not a maintainer carries no code of its own: its code files are exactly what
// templateFiles writes for its slots (id, title, alt, glass, author, blurb, version, scene), and every other file is
// one of a few that Claude Code never loads. matchTemplate reads the slots back out of a theme, writes the template
// again from them and compares byte for byte, so the guarantee rests on the generator, not on how the slots are read.
//
// templateFiles writes what the site's generator (backdrop.dev, src/themeExport/build.ts, themeFiles) writes for the
// same values. scripts/template.test.mjs keeps the two in step against scripts/fixtures/template-parity.json.
import { SLUG, RESERVED, reservedByClaudeCode } from './check.mjs';
import { checkSvg, MAX_SCENE } from './svg.mjs';

export const CODE_FILES = ['.claude-plugin/plugin.json', 'hooks/hooks.json', 'hooks/register.tsx', 'hooks/scene.ts'];
/** Files a template theme may carry besides its code. Claude Code loads none of them. .github/ is never loaded. */
export const OTHER_FILES = ['preview.png', 'README.md', 'LICENSE', '.gitignore', 'scene.svg'];

export const DEFAULT_GLASS = Object.freeze({ blur: 20, tint: '#05070A', opacity: 0.56 });
export const DEFAULT_VERSION = '0.1.0';
const TAIL = 'A Backdrop theme for Claude Desktop.';

// Text slots: letters, marks, digits, spaces and a little punctuation. Nothing that ends a line or a comment, opens
// a string, template or tag, escapes, or reorders text (bidi controls are \p{Cf}, which this leaves out).
const TEXT = /^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} .,:;!?'&()+/_-]*$/u;
const TINT = /^#[0-9A-F]{6}$/;
const VERSION = /^(?:0|[1-9]\d{0,3})\.(?:0|[1-9]\d{0,3})\.(?:0|[1-9]\d{0,3})$/;
const LIMITS = { title: 40, alt: 120, author: 60, blurb: 160 };

/** Problems with one text slot. Empty is allowed only where the slot is optional. */
function textProblems(name, value, optional) {
  if (typeof value !== 'string') return [`${name} must be text`];
  if (!value) return optional ? [] : [`${name} is empty`];
  const out = [];
  if ([...value].length > LIMITS[name]) out.push(`${name} is over ${LIMITS[name]} characters`);
  if (!TEXT.test(value) || /\s\s|\s$/.test(value)) {
    out.push(`${name} ${JSON.stringify(value.slice(0, 60))} may hold only letters, digits, single spaces and . , : ; ! ? ' & ( ) + / _ -, starting with a letter or digit and not ending in a space`);
  }
  return out;
}

/** Problems with the slots, as findings. Empty when templateFiles can write them. */
export function slotProblems(s) {
  const out = [];
  if (!s || typeof s !== 'object') return ['no slots'];
  const { id, scene } = s;
  if (typeof id !== 'string' || !SLUG.test(id)) out.push(`the theme id ${JSON.stringify(String(id).slice(0, 60))} must be 2 to 40 lowercase letters, digits or dashes, starting with a letter or digit`);
  else if (RESERVED.includes(id)) out.push(`the theme id ${id} is reserved for Backdrop's own plugin`);
  else if (reservedByClaudeCode(id)) out.push(`the theme id ${id} is a name Claude Code keeps for Anthropic's own plugins`);
  out.push(...textProblems('title', s.title ?? id, false));
  out.push(...textProblems('blurb', s.blurb ?? '', true));
  out.push(...textProblems('author', s.author ?? '', true));
  if (s.alt !== undefined) out.push(...textProblems('alt', s.alt, false));
  // What templateFiles derives must read back under the same caps: the description ends the blurb with a full stop,
  // and with no alt the blurb is the alt.
  const blurb = typeof s.blurb === 'string' ? [...s.blurb] : [];
  if (blurb.length === LIMITS.blurb && !/[.!?]$/.test(s.blurb)) out.push(`blurb is over ${LIMITS.blurb - 1} characters with no final . ! or ?; the description adds a full stop`);
  if (s.alt === undefined && blurb.length > LIMITS.alt) out.push(`alt is over ${LIMITS.alt} characters: with no alt the blurb is used, so give an alt or a shorter blurb`);
  if (s.version !== undefined && (typeof s.version !== 'string' || !VERSION.test(s.version))) out.push('version must be three numbers, for example 0.1.0');
  const g = s.glass ?? DEFAULT_GLASS;
  if (!g || typeof g !== 'object') out.push('glass must be { blur, tint, opacity }');
  else {
    if (Object.keys(g).some((k) => !['blur', 'tint', 'opacity'].includes(k))) out.push('glass holds only blur, tint and opacity');
    if (!Number.isInteger(g.blur) || g.blur < 0 || g.blur > 64) out.push('glass blur must be a whole number from 0 to 64');
    if (typeof g.tint !== 'string' || !TINT.test(g.tint)) out.push('glass tint must be a colour written #RRGGBB, in capitals');
    if (typeof g.opacity !== 'number' || !(g.opacity >= 0 && g.opacity <= 1) || Math.round(g.opacity * 100) / 100 !== g.opacity) out.push('glass opacity must be a number from 0 to 1, at most two decimals');
  }
  if (typeof scene !== 'string' || !scene.trim()) out.push('the scene is empty');
  else if (scene.length > MAX_SCENE) out.push(`the scene is ${scene.length} characters; Claude Desktop draws at most ${MAX_SCENE}`);
  return out;
}

/** The scene as the body of a template literal: backslash, backtick and ${ escaped, LF line ends. As the site. */
export const literal = (svg) => svg.replace(/\r\n?/g, '\n').replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${');

/** The scene back from a literal body, or null when the body is not one literal() writes. */
export function unliteral(body) {
  let out = '';
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === '`' || c === '\r') return null;
    if (c === '$' && body[i + 1] === '{') return null;
    if (c === '\\') {
      const d = body[++i];
      if (d !== '\\' && d !== '`' && !(d === '$' && body[i + 1] === '{')) return null;
      out += d;
      continue;
    }
    out += c;
  }
  return out;
}

function register(id, title, alt, glass) {
  return `// ${title}, a Backdrop theme for Claude Desktop. Installing changes nothing: run /${id} to turn the backdrop on and
// /${id} off to clear it. The choice is kept, so the next session starts the way you left it.
//
// This module only draws. It registers one command, keeps one value (on or off) in its own store, sets the
// backdrop, and draws the scene from scene.ts when Claude Desktop asks for it.
import type { Register } from 'claude-code'

import { SCENE } from './scene'

const ID = '${id}'
const TITLE = ${JSON.stringify(title)}
const ALT = ${JSON.stringify(alt)}
// The backdrop is named, not carried: the engine keeps the name (as \`scene\` on newer engines, \`id\` on older ones)
// and asks this module to draw it through ui.render. Both names are given. glass is the frosted veil over the
// scene, under the chat: blur in pixels, a tint colour and its opacity from 0 to 1.
const LOOK = { backdrop: { scene: ID, id: ID, glass: { blur: ${glass.blur}, tint: '${glass.tint}', opacity: ${glass.opacity} } } }

const why = (error: unknown) => (error instanceof Error ? error.message : String(error))

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    try {
      await $.command.register({ name: ID, description: \`Turn on the \${TITLE} backdrop. /\${ID} off clears it.\` })
      if ((await $.store.get(ID)) === 'on') await $.theme.set(LOOK)
    } catch (error) {
      await $.ui.log(\`\${TITLE} could not start: \${why(error)}\`, { to: 'debug' })
    }
    return next(e)
  })

  // The command name here must be a plain string, not the ID constant: the engine reads it from the source before
  // running anything, and a constant leaves the command unanswered.
  on('command.run', { command: '${id}' }, async ($, e) => {
    try {
      if (e.args.trim().toLowerCase() === 'off') {
        await $.store.set(ID, 'off')
        await $.theme.clear()
        return { text: \`\${TITLE} is off.\` }
      }
      await $.store.set(ID, 'on')
      const set = await $.theme.set(LOOK)
      return { text: set?.isDrawn === false ? \`\${TITLE} is on. It shows in Claude Desktop.\` : \`\${TITLE} is on.\` }
    } catch (error) {
      return { text: \`\${TITLE} could not be applied: \${why(error)}\` }
    }
  })

  on('ui.render', { component: 'Backdrop' }, ($, e, next) => {
    // Draw only our own scene, and only in the desktop app.
    // Older engines pass the name as \`id\`, newer ones as \`scene\`.
    const props: { scene?: unknown; id?: unknown; plugin?: unknown } = e.props
    const name = typeof props.scene === 'string' ? props.scene : props.id
    if (e.surface !== 'desktop' || props.plugin !== ID || name !== ID) return next(e)
    const { Svg } = $.ui.resolve(e)
    return <Svg source={SCENE} alt={ALT} />
  })
}
`;
}

const SCENE_HEAD = `// The picture. One SVG, animated by the CSS in its own <style>. It runs no script and loads nothing.
// Made on backdrop.dev. Keep it under 131,072 characters, keep the subject away from the middle (chat text) and the
// bottom (the message box), and honour prefers-reduced-motion.

export const SCENE = \``;
const SCENE_TAIL = '`\n';

/**
 * The template's code files for these slots, by path. Throws when a slot is not allowed (see slotProblems): no slot
 * value can reach the code unless it has passed. title defaults to the id, alt to the blurb or "<title>, an animated
 * backdrop", glass to the template's, version to 0.1.0, as on the site.
 */
export function templateFiles(slots) {
  const bad = slotProblems(slots);
  if (bad.length) throw new Error(bad.join('; '));
  const { id, scene } = slots;
  const title = slots.title ?? id;
  const blurb = slots.blurb ?? '';
  const author = slots.author ?? '';
  const alt = slots.alt ?? (blurb || `${title}, an animated backdrop`);
  const glass = slots.glass ?? DEFAULT_GLASS;
  const description = `${blurb ? `${blurb.replace(/[.!?]?$/, '.')} ` : ''}${TAIL}`;
  const manifest = { name: id, version: slots.version ?? DEFAULT_VERSION, description, ...(author ? { author: { name: author } } : {}), license: 'MIT' };
  return {
    '.claude-plugin/plugin.json': JSON.stringify(manifest, null, 2) + '\n',
    'hooks/hooks.json': '{ "modules": ["./register.tsx"] }\n',
    'hooks/register.tsx': register(id, title, alt, glass),
    'hooks/scene.ts': SCENE_HEAD + literal(scene) + SCENE_TAIL,
  };
}

const parse = (s) => { try { return JSON.parse(s); } catch { return undefined; } };

/** The slots read back from a theme's files, or { problems } when they cannot be read. */
export function readSlots(byPath) {
  const problems = [];
  const reg = byPath.get('hooks/register.tsx');
  const sceneTs = byPath.get('hooks/scene.ts');
  const manifest = parse(byPath.get('.claude-plugin/plugin.json') ?? '');
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) problems.push('.claude-plugin/plugin.json is not a JSON object');
  const one = (re, what) => {
    const m = reg === undefined ? null : [...reg.matchAll(re)];
    if (!m || m.length !== 1) { problems.push(`hooks/register.tsx does not have the template's ${what} line`); return null; }
    return m[0];
  };
  const id = one(/^const ID = '([^'\n]*)'$/gm, 'ID')?.[1];
  const titleLine = one(/^const TITLE = (.*)$/gm, 'TITLE');
  const altLine = one(/^const ALT = (.*)$/gm, 'ALT');
  const look = one(/^const LOOK = \{ backdrop: \{ scene: ID, id: ID, glass: \{ blur: ([^,\n]*), tint: '([^'\n]*)', opacity: ([^ \n]*) \} \} \}$/gm, 'LOOK');
  const title = titleLine ? parse(titleLine[1]) : undefined;
  const alt = altLine ? parse(altLine[1]) : undefined;
  if (titleLine && typeof title !== 'string') problems.push('hooks/register.tsx: TITLE is not one plain string');
  if (altLine && typeof alt !== 'string') problems.push('hooks/register.tsx: ALT is not one plain string');
  const num = (s) => (/^\d+(?:\.\d+)?$/.test(s) ? Number(s) : NaN);
  const glass = look ? { blur: num(look[1]), tint: look[2], opacity: num(look[3]) } : undefined;

  let scene;
  if (sceneTs !== undefined) {
    if (!sceneTs.startsWith(SCENE_HEAD) || !sceneTs.endsWith(SCENE_TAIL) || sceneTs.length < SCENE_HEAD.length + SCENE_TAIL.length) {
      problems.push("hooks/scene.ts is not the template's: its comment, then export const SCENE = `<the scene>` and nothing else");
    } else {
      scene = unliteral(sceneTs.slice(SCENE_HEAD.length, -SCENE_TAIL.length));
      if (scene === null) problems.push('hooks/scene.ts: the scene is not one plain literal (only \\\\, \\` and \\${ may be escaped, and nothing may be put in with ${...})');
    }
  }

  let blurb, author, version;
  if (manifest && typeof manifest === 'object') {
    const d = manifest.description;
    if (d === TAIL) blurb = '';
    else if (typeof d === 'string' && d.endsWith(` ${TAIL}`)) blurb = d.slice(0, -TAIL.length - 1);
    else problems.push(`.claude-plugin/plugin.json: description must be your blurb, then "${TAIL}"`);
    if (manifest.author !== undefined) author = typeof manifest.author?.name === 'string' ? manifest.author.name : null;
    version = manifest.version;
  }
  if (problems.length) return { problems };
  return { slots: { id, title, alt, glass, blurb, ...(author !== undefined ? { author } : {}), version, scene } };
}

/** Where a file first differs from what the template writes, as a finding. */
function differs(path, got, want) {
  const a = got.split('\n'), b = want.split('\n');
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const show = (s) => (s === undefined ? '(end of file)' : JSON.stringify(s.length > 100 ? `${s.slice(0, 100)}...` : s));
  return `${path} is not the template's: line ${i + 1} is ${show(a[i])}, the template has ${show(b[i])}`;
}

/**
 * Findings for a theme that must be the template: files as { path, text, bytes?, link? }[] (readTree). id, when
 * given, is the theme id from the registry entry. Empty when every code file is exactly, byte for byte, what
 * templateFiles writes for the slots read from it, every other file is one the template allows, and the scene passes
 * checkSvg. Nothing is normalised first: a carriage return anywhere in a code file is a finding.
 */
export function matchTemplate(files, { id } = {}) {
  const out = [];
  const byPath = new Map();
  const bytesOf = new Map();
  for (const f of files) {
    if (f.path.startsWith('.github/') && !f.link) continue; // the repo's own CI, never loaded by Claude Code
    if (f.link) { out.push(`${f.path} is a symlink, which a theme may not ship`); continue; }
    if (CODE_FILES.includes(f.path)) {
      // Read as UTF-8, where bytes that are not UTF-8 all become U+FFFD: refusing it keeps the compare byte for byte.
      if (f.text.includes('\uFFFD')) out.push(`${f.path} holds bytes that are not UTF-8, or U+FFFD`);
      // The template writes LF only. A CR (a Windows line end, or a lone CR, which JavaScript also reads as a line
      // end) is refused outright rather than rewritten before the compare.
      if (f.text.includes('\r')) out.push(`${f.path} has a carriage return (CR); a theme's code files use LF line ends only (on Windows, git's core.autocrlf may have added them)`);
      byPath.set(f.path, f.text);
      if (f.bytes) bytesOf.set(f.path, f.bytes);
    } else if (!OTHER_FILES.includes(f.path)) {
      out.push(`${f.path} is not part of the template; a community theme carries only ${[...CODE_FILES, ...OTHER_FILES].join(', ')} (and .github/)`);
    }
  }
  const missing = CODE_FILES.filter((p) => !byPath.has(p));
  for (const p of missing) out.push(`${p} is missing; a community theme is the template with its slots filled in`);
  const svg = files.find((f) => f.path === 'scene.svg' && !f.link);
  if (svg) out.push(...checkSvg(svg.text).map((f) => `scene.svg: ${f}`));
  if (missing.length) return out;

  const read = readSlots(byPath);
  if (read.problems) return [...out, ...read.problems];
  const { slots } = read;
  if (id !== undefined && slots.id !== id) out.push(`hooks/register.tsx has the id ${JSON.stringify(slots.id)}; it must be "${id}", the theme id in your entry`);
  const bad = slotProblems(slots);
  if (bad.length) return [...out, ...bad];
  const want = templateFiles(slots);
  for (const p of CODE_FILES) {
    // The raw file when readTree gave it, else the text (callers that build files in memory).
    const got = bytesOf.get(p);
    const equal = got ? Buffer.compare(got, Buffer.from(want[p], 'utf8')) === 0 : byPath.get(p) === want[p];
    if (!equal) out.push(differs(p, byPath.get(p), want[p]));
  }
  out.push(...checkSvg(slots.scene).map((f) => `hooks/scene.ts scene: ${f}`));
  return out;
}
