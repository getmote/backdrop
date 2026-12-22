// The draw-only scan for a theme repo. A theme may draw (set a backdrop, render, toast, log, keep a little state,
// register its own command) and nothing else. This is a scan over source with comments and string contents taken
// out. It is strict on purpose: names a theme never needs are findings wherever they appear in code, so renaming
// the engine object or splitting a call over lines does not get past it. A person still reviews every theme.
import { existsSync, readdirSync, lstatSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { checkSvg } from './svg.mjs';

const CODE = /\.(?:[cm]?[jt]sx?)$/i;
const TEXT = /\.(?:[cm]?[jt]sx?|json|md|txt|svg|ya?ml)$/i;
const RUNNABLE = /\.(sh|bash|zsh|fish|ps1|psm1|bat|cmd|exe|dll|so|dylib|py|rb|pl|php|node|wasm|jar|vbs|com|msi)$/i;
const PARTS_NOT_ALLOWED = ['commands/', 'agents/', 'skills/', 'bin/', 'output-styles/'];
const CONFIGS_NOT_ALLOWED = ['.mcp.json', '.lsp.json'];
// The last five are the plugin directory's listing fields: text and an image path, read by the catalog, never run.
const MANIFEST_KEYS = ['$schema', 'name', 'displayName', 'version', 'description', 'author', 'license', 'homepage', 'repository', 'keywords', 'types',
  'icon', 'documentationUrl', 'supportUrl', 'privacyPolicyUrl', 'termsOfServiceUrl'];
const DEP_KEYS = ['dependencies', 'optionalDependencies', 'peerDependencies', 'bundledDependencies', 'bundleDependencies'];
const INSTALL_SCRIPTS = ['preinstall', 'install', 'postinstall', 'prepare'];
const MAX_CODE_LINE = 500;

// What a theme may call on the engine, method by method. session only gives ids and folders, never the transcript.
const ENGINE = {
  theme: ['set', 'clear', 'get'],
  store: ['get', 'set', 'delete', 'keys', 'has'],
  clock: ['after', 'every', 'now', 'cancel'],
  session: ['id', 'cwd', 'root', 'repo'],
  ui: ['render', 'toast', 'log', 'place', 'resolve', 'backdrop'],
  command: ['register'],
};
// Events a theme may listen to. prompt.submit and session.append can change what is sent or shown, so they are out.
const EVENTS = ['ui.render', 'command.run', 'session.start'];

const CODE_RULES = [
  [/\beval\s*\(/, 'eval('],
  [/\bnew\s+Function\b|(?<![\w.$])Function\s*\(/, 'new Function'],
  [/(?<![\w.$])import\s*\(/, 'import('],
  [/(?<![\w.$])import\s*\.\s*meta(?![\w$])/, 'import.meta'],
  [/(?<![\w.$])require\s*\(/, 'require('],
  [/(?<![\w.$])process\s*\.\s*env\b/, 'process.env'],
  [/(?<![\w.$])process\s*(?:\.(?!\s*env\b)|\[)/, 'process'],
  [/(?<![\w.$])fetch\s*\(/, 'fetch('],
  [/\bXMLHttpRequest\b/, 'XMLHttpRequest'],
  [/\bWebSocket\b/, 'WebSocket'],
  [/\bEventSource\b/, 'EventSource'],
  [/\bsendBeacon\b/, 'sendBeacon'],
  [/\bglobalThis\b/, 'globalThis'],
  [/(?<![\w.$])(?:Deno|Bun)\s*\./, 'a runtime global (Deno or Bun)'],
  [/(?<![\w$])\$\s*\[/, '$[...]'],
  [/\}\s*=\s*\$(?![\w$.])/, 'destructuring of $'],
];

// Before a `/`, these mean a regex starts; after anything else it is a division. `}`, `<` and `>` count as division
// (object literals, JSX tags), so code after them is scanned, never hidden as a regex.
const REGEX_BEFORE = new Set(['', '(', ',', '=', ':', '[', '!', '&', '|', '?', '{', ';', '+', '-', '*', '%', '~', '^']);
const REGEX_KEYWORDS = new Set(['return', 'typeof', 'void', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'throw', 'yield', 'await', 'instanceof']);

/**
 * Splits source into two views with the same lines: `plain` (comments removed, strings kept) and `bare` (comments
 * and the contents of strings, template text and regex literals removed). Code inside `${...}` stays code.
 * `broken` lists lines where a string runs to the end of the line without closing. `lits` lists every string and
 * template literal: `kind` ('str' or 'tpl'), `parts` (its raw text; a template's pieces split at each `${...}`),
 * `subst` (it has `${...}`), and where it starts and ends in `bare` (`start`, `end`).
 */
export function lex(src) {
  let plain = '', bare = '', i = 0, mode = 'code', last = '', before = '', word = '';
  const tpl = [], broken = [], lits = [], open = [];
  const n = src.length;
  const lines = (s) => s.replace(/[^\n]/g, '');
  const mark = (c) => { if (!/\s/.test(c)) { before = last; last = c; word = /[\w$]/.test(c) ? (/[\w$]/.test(before) ? word + c : c) : ''; } };
  const regexHere = () => {
    if (/[\w$]/.test(last)) return REGEX_KEYWORDS.has(word);
    if ((last === '+' || last === '-') && before === last) return false;
    return REGEX_BEFORE.has(last);
  };
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (mode === 'tpl') {
      const lit = open[open.length - 1], parts = lit.parts;
      if (c === '\\') { parts[parts.length - 1] += src.slice(i, i + 2); plain += src.slice(i, i + 2); bare += lines(src.slice(i, i + 2)); i += 2; continue; }
      if (c === '`') { plain += c; bare += c; i++; mode = 'code'; mark(c); open.pop(); lit.end = bare.length; continue; }
      if (c === '$' && d === '{') { lit.subst = true; parts.push(''); plain += '${'; bare += '${'; i += 2; tpl.push(0); mode = 'code'; mark('{'); continue; }
      parts[parts.length - 1] += c; plain += c; if (c === '\n') bare += c; i++; continue;
    }
    if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') {
      const end = src.indexOf('*/', i + 2), stop = end < 0 ? n : end + 2;
      const nl = lines(src.slice(i, stop));
      plain += nl; bare += nl; i = stop; continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && src[j] !== c && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
      const shut = j < n && src[j] === c;
      if (!shut) { broken.push(plain.split('\n').length); j--; }
      const s = src.slice(i, j + 1);
      const lit = { kind: 'str', parts: [src.slice(i + 1, shut ? j : j + 1)], subst: false, start: bare.length };
      plain += s; bare += c + lines(s) + c; i = j + 1; mark(c); lit.end = bare.length; lits.push(lit); continue;
    }
    if (c === '`') {
      const lit = { kind: 'tpl', parts: [''], subst: false, start: bare.length };
      lits.push(lit); open.push(lit); plain += c; bare += c; i++; mode = 'tpl'; continue;
    }
    if (c === '/' && regexHere()) {
      let j = i + 1, cls = false;
      while (j < n && src[j] !== '\n') {
        const ch = src[j];
        if (ch === '\\') { j += 2; continue; }
        if (ch === '[') cls = true; else if (ch === ']') cls = false; else if (ch === '/' && !cls) break;
        j++;
      }
      j++;
      while (j < n && /[a-z]/i.test(src[j])) j++;
      plain += src.slice(i, j); bare += '/r/'; i = j; mark('/'); continue;
    }
    if (c === '{' && tpl.length) tpl[tpl.length - 1]++;
    if (c === '}' && tpl.length) {
      if (tpl[tpl.length - 1] === 0) { tpl.pop(); plain += c; bare += c; i++; mode = 'tpl'; continue; }
      tpl[tpl.length - 1]--;
    }
    plain += c; bare += c; mark(c); i++;
  }
  for (const lit of open) lit.end = bare.length; // a template still open at the end of the file
  return { plain, bare, broken, lits };
}

const importAllowed = (spec) => spec.startsWith('./') || spec.startsWith('../') || spec === 'claude-code' || spec.startsWith('claude-code/');

// Names a theme never needs, wherever they appear in code (strings and comments are already taken out). The second
// line decodes text at run time, which would let a theme build an address the scan never reads.
const NAMES_BANNED = [
  'process', 'global', 'globalThis', 'fetch', 'Function', 'constructor', '__proto__', 'prototype', 'Reflect', 'Proxy', 'getBuiltinModule', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'sendBeacon', 'eval', 'require', 'importScripts', 'Worker', 'SharedWorker', 'Deno', 'Bun',
  'fromCharCode', 'fromCodePoint', 'atob', 'btoa', 'decodeURI', 'decodeURIComponent', 'unescape', 'TextDecoder', 'Buffer',
];
const BANNED_NAMES = new RegExp(`(?<![\\w$])(${NAMES_BANNED.join('|')})(?![\\w$])`, 'g');
// Property names that mean more than drawing, on any receiver. Kept to names that are never plain data, so a
// scene's own `one.tool` or `re.exec(s)` is not a finding. The second line reaches the prototype chain or calls a
// function some other way.
const PROPS_BANNED = [
  'https', 'http', 'process', 'fs', 'env', 'spawn', 'shell', 'net', 'socket', 'mcp', 'permissions', 'permission', 'clipboard',
  'getPrototypeOf', 'setPrototypeOf', 'defineProperty', 'defineProperties', 'getOwnPropertyDescriptor', 'getOwnPropertyDescriptors', 'call', 'apply', 'bind',
];
const BANNED_PROPS = new RegExp(`(?:\\?\\.|\\.)\\s*(${PROPS_BANNED.join('|')})(?![\\w$])`, 'g');
// A key written as a string ('name') is read like .name, so these may not be keys either.
const KEYS_BANNED = new Set([...NAMES_BANNED, ...PROPS_BANNED]);
// A handler's first parameter is the engine, and it is called $ so every engine call can be read.
const HANDLER_PARAM = /(?:^|[^\w$.])on\s*\(\s*(['"`])[^'"`]*\1\s*,\s*(?:\{[^{}]*\}\s*,\s*)?(?:async\s+)?(?:function\s*[\w$]*\s*)?\(\s*(?!\$\s*[,):])([A-Za-z_][\w$]*)/g;
const TS_TYPES = 'number|string|boolean|any|unknown|object|never|void|bigint|symbol';
const ENGINE_CALL = /(?<![\w$])\$\s*\??\.\s*([A-Za-z_]\w*)(?:\s*\??\.\s*([A-Za-z_]\w*))?/g;

function lineStarts(s) {
  const starts = [0];
  for (let i = 0; i < s.length; i++) if (s[i] === '\n') starts.push(i + 1);
  return (idx) => { let lo = 0, hi = starts.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (starts[m] <= idx) lo = m; else hi = m - 1; } return lo + 1; };
}

function scanCode(path, text, ctx = sceneContext([{ path, text }])) {
  const out = new Set();
  const lexed = ctx.lexed.get(path) ?? lex(text);
  const { plain, bare, broken } = lexed;
  const atB = lineStarts(bare), atP = lineStarts(plain);
  const uses = (n, what) => out.add(`${path}:${n} uses ${what}, which themes may not use`);
  bare.split('\n').forEach((b, k) => {
    if (b.length > MAX_CODE_LINE) out.add(`${path}:${k + 1} looks minified (over ${MAX_CODE_LINE} characters of code on one line); themes ship readable source`);
  });
  for (const n of broken) out.add(`${path}:${n} has a string that does not close on its line; themes write strings plainly so they can be checked`);
  for (const [re, what] of CODE_RULES) for (const m of bare.matchAll(new RegExp(re.source, 'g'))) uses(atB(m.index), what);
  for (const m of bare.matchAll(BANNED_NAMES)) uses(atB(m.index), m[1]);
  for (const m of bare.matchAll(BANNED_PROPS)) uses(atB(m.index), `.${m[1]}`);
  for (const m of bare.matchAll(/\\/g)) uses(atB(m.index), 'an escape outside a string');
  const ownOn = /(?<![\w$.])(?:const|let|var|function)\s+on(?![\w$])/.test(bare); // a scene's own helper named on
  const renamed = new RegExp(`(?<![\\w$.])on\\s*:\\s*(?!(?:${TS_TYPES})(?![\\w$]))[A-Za-z_$]`, 'g');
  for (const m of bare.matchAll(renamed)) out.add(`${path}:${atB(m.index)} renames on; themes call on(...) by that name so the scan can read the event`);
  for (const m of plain.matchAll(HANDLER_PARAM)) out.add(`${path}:${atP(m.index + m[0].indexOf('on'))} names the engine ${m[2]}; themes call it $ so the scan can read every engine call`);
  for (const m of bare.matchAll(ENGINE_CALL)) {
    const [, ns, method] = m, allow = Object.hasOwn(ENGINE, ns) ? ENGINE[ns] : null, n = atB(m.index);
    if (!allow) uses(n, `$.${ns}`);
    else if (!allow.includes(method)) uses(n, method ? `$.${ns}.${method}` : `$.${ns} as a whole`);
  }
  for (const m of plain.matchAll(/(?:^|[^\w$.])on\s*\(\s*(['"`])([^'"`]*)\1/g)) {
    if (!EVENTS.includes(m[2])) out.add(`${path}:${atP(m.index + m[0].indexOf('on'))} listens to ${m[2]}, which themes may not use`);
  }
  if (!ownOn) for (const m of plain.matchAll(/(?:^|[^\w$.])on\s*\(\s*(?!['"`\s])/g)) {
    out.add(`${path}:${atP(m.index + m[0].indexOf('on'))} calls on( with an event name that is not written out; themes write it as a plain string`);
  }
  for (const m of [...plain.matchAll(/(?<![\w$])from\s*(['"])([^'"\n]+)\1/g), ...plain.matchAll(/(?<![\w$.])import\s*(['"])([^'"\n]+)\1/g)]) {
    if (!importAllowed(m[2])) out.add(`${path}:${atP(m.index)} imports ${m[2]}, which themes may not use`);
  }
  for (const f of scanComputed(path, lexed, ctx)) out.add(f);
  for (const f of scanEngineValue(path, bare)) out.add(f);
  for (const f of scanHandlers(path, bare, ctx.lits.get(path) ?? [], ownOn)) out.add(f);
  for (const f of scanScenes(path, lexed, ctx)) out.add(f);
  return [...out];
}

/** The index of the `(` that holds index k, or -1 when k sits in [ ] or { } first, or at the top. */
function enclosingParen(bare, k) {
  for (let q = k - 1, d = 0; q >= 0; q--) {
    const ch = bare[q];
    if (ch === ')' || ch === ']' || ch === '}') d++;
    else if (ch === '(' || ch === '[' || ch === '{') {
      if (d > 0) { d--; continue; }
      return ch === '(' ? q : -1;
    }
  }
  return -1;
}

/** The pieces of the list between the `(` at open and its `)`, split at top-level commas, with where each starts. */
function listParts(bare, open) {
  const close = match(bare, open, 1), parts = [];
  if (close < 0) return parts;
  let from = open + 1, d = 0;
  for (let q = open + 1; q <= close; q++) {
    const ch = bare[q];
    if ('([{'.includes(ch)) d++;
    else if (q < close && ')]}'.includes(ch)) d--;
    if ((ch === ',' && d === 0) || q === close) { parts.push({ at: from, text: bare.slice(from, q) }); from = q + 1; }
  }
  return parts;
}

/** True when the `(` at open is a parameter list: of an arrow ((...) =>) or after function. */
function paramList(bare, open) {
  const close = match(bare, open, 1);
  if (close < 0) return false;
  const before = bare.slice(Math.max(0, open - 80), open);
  if (/(?<![\w$.])function\s*[\w$]*\s*$/.test(before)) return true;
  if (!/^\s*=>/.test(bare.slice(close + 1, close + 8))) return false;
  const lead = /([\w$)\]])\s*$/.exec(before);
  return !lead || /(?<![\w$.])async\s*$/.test(before);
}

/** True when name is declared once in the file, as `function name(` at the top, and bound nowhere else. */
function ownFunction(bare, name) {
  const decls = [...bare.matchAll(new RegExp(`(?<![\\w$.])function\\s+${esc(name)}(?![\\w$])`, 'g'))];
  if (decls.length !== 1) return null;
  const at = decls[0].index;
  if (depth(bare, at) !== 0) return null; // nested: a call elsewhere may reach another binding of the name
  if (new RegExp(`(?<![\\w$.])import\\b[^;]*?(?<![\\w$.])${esc(name)}(?![\\w$])[^;]*?\\bfrom\\b`).test(bare)) return null;
  const blanked = bare.slice(0, at) + ' '.repeat(decls[0][0].length) + bare.slice(at + decls[0][0].length);
  if (rebound(blanked, name, -1)) return null;
  const open = bare.indexOf('(', at + decls[0][0].length);
  return /^\s*(?:<[^>]*>\s*)?\($/.test(bare.slice(at + decls[0][0].length, open + 1)) ? open : null;
}

/**
 * on(event, [filter,] handler) is read by name: the handler is written inline and names the engine $ (or takes
 * nothing), so every engine call in it is a $. call the rules can read. A call that names an event but is not on(...)
 * is on under another name. on itself is only ever called, never handed on, except as the parameter register is given
 * (unless the file has its own helper named on, as some scenes do).
 */
function scanHandlers(path, bare, lits, ownOn) {
  const out = [];
  const atB = lineStarts(bare);
  for (const m of bare.matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)\s*\(/g)) {
    if (RESERVED.has(m[1]) || m[1] === 'function') continue;
    const open = m.index + m[0].length - 1;
    const args = listParts(bare, open).filter((x) => x.text.trim());
    const first = args[0], at = first ? first.at + first.text.length - first.text.trimStart().length : -1;
    const lit = first && /^\s*(['"`])\1\s*$/.test(first.text) ? lits.find((x) => x.lit.start === at) : null;
    if (!lit || !/^[a-z]+(?:\.[a-z]+)+$/i.test(lit.text)) continue; // only calls that name an event
    if (m[1] !== 'on') { out.push(`${path}:${atB(m.index)} calls ${m[1]}('${lit.text}', ...); themes call on(...) by that name so the scan can read every event`); continue; }
    if (args.length < 2) continue;
    const h = args[args.length - 1].text.trim();
    if (/^(?:async\s+)?(?:function\s*[\w$]*\s*)?\(\s*(?:\$\s*[,):]|\))/.test(h)) continue;
    out.push(`${path}:${atB(m.index)} passes on(...) a handler that does not name the engine $; write it inline, as ($, e, next) => ...`);
  }
  if (ownOn) return out;
  for (const m of bare.matchAll(/(?<![\w$.])on(?![\w$])/g)) {
    const k = m.index, rest = bare.slice(k + 2, k + 40);
    if (/^\s*\(/.test(rest)) continue; // a call, read above
    if (/^\s*=>/.test(rest)) continue; // register = on => ...
    let p = k - 1;
    while (p >= 0 && /\s/.test(bare[p])) p--;
    const next = /^\s*(\S?)/.exec(rest)[1];
    if ('({,'.includes(bare[p] ?? '-') && '),}:'.includes(next || '-')) {
      const paren = enclosing(bare, k, '(');
      const brace = paren < 0 ? enclosing(bare, k, '{') : -1;
      const outer = brace >= 0 ? enclosing(bare, brace, '(') : paren;
      if (outer >= 0 && paramList(bare, outer)) continue; // (on) => or ({ on }) =>
    }
    out.push(`${path}:${atB(k)} uses on as a value; themes call on(...) by that name so the scan can read every event`);
  }
  return out;
}

/**
 * The engine is $ and is only ever used as $.ns.method: a handler's parameter, or a parameter of the theme's own
 * function, named $, and passed to such a function. $ as a value anywhere else (assigned, passed elsewhere, put in
 * an array or object, returned, spread) would let a call get past the engine rules under another name.
 */
function scanEngineValue(path, bare) {
  const out = [];
  const atB = lineStarts(bare);
  for (const m of bare.matchAll(/(?<![\w$])\$(?![\w$])/g)) {
    const k = m.index, rest = bare.slice(k + 1, k + 40);
    if (rest[0] === '{') continue; // ${ in a template
    if (/^\s*(?:\?\.|\.)\s*[A-Za-z_]/.test(rest)) continue; // $.ns.method, read by the engine rules
    if (/^\s*(?:\?\.\s*)?\[/.test(rest)) continue; // $[...] has its own finding
    let p = k - 1;
    while (p >= 0 && /\s/.test(bare[p])) p--;
    const prev = bare[p] ?? '', next = /^\s*(\S?)/.exec(rest)[1];
    if ((prev === '(' || prev === ',') && [',', ')', ':'].includes(next)) {
      const open = enclosingParen(bare, k);
      if (open >= 0 && paramList(bare, open)) continue;
      if (open >= 0 && next !== ':') {
        const callee = /(?<![\w$.?])([A-Za-z_$][\w$]*)\s*$/.exec(bare.slice(Math.max(0, open - 80), open));
        const decl = callee && !NOT_MEMBER.has(callee[1]) ? ownFunction(bare, callee[1]) : null;
        if (decl !== null) {
          const index = listParts(bare, open).findIndex((x) => k >= x.at && k < x.at + x.text.length);
          const param = listParts(bare, decl)[index]?.text.trim() ?? '';
          if (/^\$(?![\w$])\s*(?::|$)/.test(param)) continue;
        }
      }
    }
    out.push(`${path}:${atB(k)} uses $ as a value; themes call the engine as $.ns.method, and pass $ only to their own functions whose parameter is $`);
  }
  return out;
}

// Before a `[`, these words start an array or a type, not a property read. The reserved ones can never name a value;
// the others can, so they count only while the file binds no value by that name.
const RESERVED = new Set(['return', 'typeof', 'void', 'case', 'do', 'else', 'in', 'new', 'delete', 'throw', 'yield', 'await', 'instanceof', 'const', 'let', 'var', 'extends']);
const CONTEXTUAL = new Set(['of', 'keyof', 'readonly', 'as', 'satisfies', 'is', 'infer', 'unique']);
const NOT_MEMBER = new Set([...RESERVED, ...CONTEXTUAL]);
/** True when the file binds a value named word: a declaration, an import, or a parameter. */
function bindsName(bare, word) {
  const id = `(?<![\\w$.])${esc(word)}(?![\\w$])`;
  return new RegExp(`(?:const|let|var|function|class)\\s+${id}|import\\b[^;]*?${id}[^;]*?\\bfrom\\b|[(,{]\\s*${id}\\s*[,)}:=]|${id}\\s*=>`).test(bare);
}
const esc = (name) => name.replace(/\$/g, '\\$');

/** True when the `[` at k (its `]` at close) reads a property: x[k], x?.[k], x![k], or a computed key in an object. */
function isAccess(bare, k, close) {
  let p = k - 1;
  while (p >= 0 && /\s/.test(bare[p])) p--;
  const c = bare[p] ?? '';
  if (c === '{' || c === ',') return /^\s*:/.test(bare.slice(close + 1, close + 40)); // { [k]: v }, also in a pattern
  if (/[\w$]/.test(c)) {
    let w = p;
    while (w >= 0 && /[\w$]/.test(bare[w])) w--;
    const word = bare.slice(w + 1, p + 1);
    let d = w;
    while (d >= 0 && /\s/.test(bare[d])) d--;
    if (bare[d] === '.') return true; // x.return[k], x.of[k]: a property, whatever its name
    if (RESERVED.has(word)) return false;
    return !(CONTEXTUAL.has(word) && !bindsName(bare, word));
  }
  if (c === '.') return bare[p - 1] === '?';
  if (c === '!') {
    let q = p - 1;
    while (q >= 0 && /\s/.test(bare[q])) q--;
    return /[\w$)\]]/.test(bare[q] ?? '');
  }
  if (c === '>') return p === k - 1 && bare[p - 1] !== '=';
  return c !== '' && ")]}'\"`/".includes(c);
}

/**
 * Where name is a for-loop counter: every declaration is `for (let name = <whole number>;`, and it is changed only by
 * ++, --, or op= with a whole number. The loops it counts in, as [from, to] ranges, or null. Inside them name[...]
 * arithmetic with it is a number; outside them the name could be something else (an import, a global).
 */
function counterLoops(bare, name) {
  const id = `(?<![\\w$.])${esc(name)}(?![\\w$])`;
  const heads = [...bare.matchAll(new RegExp(`(?<![\\w$.])for\\s*\\(\\s*let\\s+${esc(name)}\\s*=\\s*\\d+\\s*;`, 'g'))];
  if (!heads.length) return null;
  const loops = [];
  for (const h of heads) {
    const close = match(bare, h.index + h[0].indexOf('('), 1);
    if (close < 0) return null;
    let q = close + 1;
    while (q < bare.length && /\s/.test(bare[q])) q++;
    let end = bare[q] === '{' ? match(bare, q, 1) : -1;
    if (bare[q] !== '{') {
      for (let r = q, dd = 0; r < bare.length; r++) {
        if ('([{'.includes(bare[r])) dd++;
        else if (')]}'.includes(bare[r])) { if (dd === 0) { end = r; break; } dd--; }
        else if (dd === 0 && (bare[r] === ';' || bare[r] === '\n')) { end = r; break; }
      }
    }
    loops.push([h.index, end < 0 ? bare.length : end]);
  }
  let b = bare;
  for (const h of heads) {
    const s = h.index + h[0].indexOf('let'), e = h.index + h[0].length - 1;
    b = b.slice(0, s) + ' '.repeat(e - s) + b.slice(e);
  }
  if (rebound(b, name, -1)) return null;
  for (const m of b.matchAll(new RegExp(`${id}\\s*(?:\\*\\*|<<|>>>?|&&|\\|\\||\\?\\?|[-+*/%&|^])=(?!=)\\s*([^;,)\\n]*)`, 'g'))) {
    if (!/^\d+\s*$/.test(m[1])) return null;
  }
  if (new RegExp(`${id}\\s+(?:of|in)(?![\\w$])`).test(b)) return null;
  // Inside a destructuring assignment: [name] = ..., ({ a: name } = ...), for ([name] of ...).
  for (const m of b.matchAll(new RegExp(id, 'g'))) {
    for (let q = m.index - 1, d = 0; q >= 0; q--) {
      const ch = b[q];
      if (ch === ')' || ch === ']' || ch === '}') d++;
      else if (ch === '(' || ch === '[' || ch === '{') {
        if (d > 0) { d--; continue; }
        if (ch === '(') break;
        const c = match(b, q, 1);
        if (c >= 0 && !(ch === '[' && isAccess(b, q, c)) && /^\s*(?:=(?![=>])|(?:of|in)(?![\w$]))/.test(b.slice(c + 1, c + 8))) return null;
      }
    }
  }
  return loops;
}

/**
 * Computed property reads. A key the scan cannot read could name anything ('constr' + 'uctor' reaches Function), so
 * a key must be a whole number, a plain string naming a property that is not banned, or arithmetic on for-loop
 * counters. A type's index signature or mapped key is not code and passes.
 */
function scanComputed(path, lx, ctx) {
  const out = [];
  const { bare } = lx;
  const atB = lineStarts(bare);
  const lits = ctx.lits.get(path) ?? [];
  const counters = new Map();
  const counter = (name, at) => {
    if (!counters.has(name)) counters.set(name, counterLoops(bare, name));
    return !!counters.get(name)?.some(([from, to]) => at > from && at < to);
  };
  for (let k = bare.indexOf('['); k >= 0; k = bare.indexOf('[', k + 1)) {
    const close = match(bare, k, 1);
    if (close < 0 || !isAccess(bare, k, close)) continue;
    const raw = bare.slice(k + 1, close), inner = raw.trim();
    if (inner === '' || /^\d+$/.test(inner)) continue;
    if (/^(['"`])\1$/.test(inner)) {
      const at = k + 1 + raw.length - raw.trimStart().length;
      const lit = lits.find((x) => x.lit.start === at);
      if (lit && IDENT.test(lit.text) && !KEYS_BANNED.has(lit.text)) continue;
      out.push(`${path}:${atB(k)} reads a property by a string key (${lit && IDENT.test(lit.text) ? lit.text : 'not a plain name'}), which themes may not use`);
      continue;
    }
    if (/^[A-Za-z_$][\w$]*\s*:\s*(?:string|number|symbol)$/.test(inner)) continue; // { [key: string]: T }
    if (/^[A-Za-z_$][\w$]*\s+in\s+(?:keyof\s+)?[A-Za-z_$][\w$.]*$/.test(inner)) continue; // { [K in keyof T]: ... }
    const names = inner.match(/[A-Za-z_$][\w$]*/g) ?? [];
    if (/^[\s\d+\-*/%()]*$/.test(inner.replace(/[A-Za-z_$][\w$]*/g, '')) && names.every((name) => counter(name, k))) continue;
    out.push(`${path}:${atB(k)} reads a property by a computed key ([${inner.length > 40 ? `${inner.slice(0, 40)}...` : inner}]); themes write names out (x.name) or index with a number or a for-loop counter`);
  }
  return out;
}

// The scene. Claude Desktop draws it with <Svg source>, so it is checked as an SVG (svg.mjs). That only works when
// the scene is one plain literal in the source: no ${...}, no +, no tag, no method on it, and what reaches
// <Svg source={NAME}> is a const set to that literal. A string anywhere else that names an address or url( is a
// finding too, so a theme cannot keep an address outside the checked scene.
export const SCENE_RULE = 'the scene must be one plain literal so it can be checked';
const OUTSIDE = /https?:|\/\/[a-z0-9]|url\s*\(|@import|javascript:/;
const NOT_A_TAG = new Set([...REGEX_KEYWORDS, 'default']);
// What $.ui.resolve(e) may hand a theme: the components the theme examples and the template draw with.
const RESOLVED = ['Svg', 'Shader', 'Box', 'Text', 'Button'];
const IDENT = /^[A-Za-z_$][\w$]*$/;
const JSX_MARKUP = /<\s*(svg|img|image|picture|source|iframe|frame|frameset|object|embed|portal|script|link|style|base|meta|form|video|audio|track|a|use|feImage|foreignObject)(?=[\s/>])/g;
const ESCAPES = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v' };

/**
 * A string or template literal's text as the program sees it: escapes undone the way JS does (\xNN, \uNNNN,
 * \u{...}, line continuations, \` \\ \$ and the rest), and CR or CRLF in a template read as a line feed. `bad` names
 * an escape JS would refuse, such as an octal one.
 */
export function cook(raw, tpl = true) {
  let text = '', k = 0, bad = null;
  while (k < raw.length) {
    const c = raw[k];
    if (c !== '\\') {
      if (tpl && c === '\r') { text += '\n'; k += raw[k + 1] === '\n' ? 2 : 1; continue; }
      text += c; k++; continue;
    }
    const d = raw[k + 1];
    k += 2;
    if (d === undefined) { bad = 'a backslash at the end'; break; }
    if (Object.hasOwn(ESCAPES, d)) { text += ESCAPES[d]; continue; }
    if (d === '0' && !/[0-9]/.test(raw[k] ?? '')) { text += '\0'; continue; }
    if (/[0-9]/.test(d)) { bad = 'an octal escape'; continue; }
    if (d === 'x') {
      const h = /^[0-9A-Fa-f]{2}/.exec(raw.slice(k, k + 2));
      if (!h) { bad = 'a broken \\x escape'; continue; }
      text += String.fromCharCode(parseInt(h[0], 16)); k += 2; continue;
    }
    if (d === 'u') {
      const h = raw[k] === '{' ? /^\{([0-9A-Fa-f]{1,6})\}/.exec(raw.slice(k, k + 8)) : /^()([0-9A-Fa-f]{4})/.exec(raw.slice(k, k + 4));
      const cp = h ? parseInt(h[1] || h[2], 16) : -1;
      if (!h || cp > 0x10FFFF) { bad = 'a broken \\u escape'; continue; }
      text += h[1] ? String.fromCodePoint(cp) : String.fromCharCode(cp); k += h[0].length; continue;
    }
    if (d === '\r') { if (raw[k] === '\n') k++; continue; }
    if (d === '\n' || d === ' ' || d === ' ') continue;
    text += d;
  }
  return { text, bad };
}

/** The code next to a literal in `bare`: the significant characters before and after it, and the word before it. */
function around(bare, lit) {
  let p = lit.start - 1;
  while (p >= 0 && /\s/.test(bare[p])) p--;
  let q = p - 1;
  while (q >= 0 && /\s/.test(bare[q])) q--;
  let w = p;
  while (w >= 0 && /[\w$]/.test(bare[w])) w--;
  let r = lit.end;
  while (r < bare.length && /\s/.test(bare[r])) r++;
  return { prev: bare[p] ?? '', before: bare[q] ?? '', word: bare.slice(w + 1, p + 1), next: bare[r] ?? '', after: bare[r + 1] ?? '' };
}

/** What makes a scene literal more than one plain literal, or null when it is one. */
function notPlain(lit, a) {
  if (lit.subst) return 'puts ${...} in the scene';
  if (lit.kind === 'tpl' && /[\w$)\]]/.test(a.prev) && !NOT_A_TAG.has(a.word)) return `tags the scene (${a.word || a.prev}\`...\`)`;
  if ((a.prev === '+' && a.before !== '+') || (a.prev === '=' && a.before === '+') || a.next === '+') return 'joins the scene with +';
  if (a.next === '.' || a.next === '[' || (a.next === '?' && a.after === '.')) return 'changes the scene with a method or an index';
  if (a.prev === '(' || a.prev === ',' || a.prev === '[') return 'passes the scene to a function or into a list';
  if (a.prev === '{' && a.before !== '=') return 'puts the scene inside other code';
  return null;
}

/** Per code file: the lexed source, its literals with their cooked text, and the consts set to a scene literal. */
export function sceneContext(files) {
  const lexed = new Map(), lits = new Map(), consts = new Map();
  for (const { path, text, link } of files) {
    if (link || !CODE.test(path) || path.startsWith('.github/')) continue;
    const lx = lex(text);
    lexed.set(path, lx);
    const own = new Map();
    const list = lx.lits.map((lit) => {
      const cooked = lit.parts.map((p) => cook(p, lit.kind === 'tpl'));
      const text = cooked.map((c) => c.text).join('');
      const scene = /<svg/i.test(text);
      const a = around(lx.bare, lit);
      const info = { lit, text, scene, a, bad: cooked.find((c) => c.bad)?.bad ?? null, problem: scene ? notPlain(lit, a) : null };
      // A scene const: `const NAME = <literal>` at the top of the module, the literal ending the initializer.
      const ends = ['', ';', ','].includes(a.next) || (/^[ \t]*\r?\n/.test(lx.bare.slice(lit.end)) && /[\w$]/.test(a.next));
      if (scene && ends && a.prev === '=' && !/[=!<>+\-*/%&|^?]/.test(a.before) && depth(lx.bare, lit.start) === 0) {
        const head = lx.bare.slice(Math.max(0, lit.start - 300), lit.start);
        const m = /(?:^|[^\w$.])(export\s+)?const\s+([A-Za-z_$][\w$]*)\s*(?::[^=;]*)?=\s*$/.exec(head);
        if (m) own.set(m[2], { at: lit.start, exported: !!m[1] });
      }
      return info;
    });
    lits.set(path, list);
    consts.set(path, own);
  }
  return { lexed, lits, consts };
}

const near = (from, spec) => {
  const parts = from.split('/').slice(0, -1);
  for (const s of spec.split('/')) {
    if (s === '..') parts.pop();
    else if (s !== '.' && s !== '') parts.push(s);
  }
  return parts.join('/');
};

/** How deep in brackets ({ ( [) an index of bare sits; 0 is the top of the module. */
function depth(bare, at) {
  let d = 0;
  for (let k = 0; k < at; k++) {
    const c = bare[k];
    if (c === '{' || c === '(' || c === '[') d++;
    else if (c === '}' || c === ')' || c === ']') d--;
  }
  return d;
}

/** The index of the bracket that matches the one at `at` in bare, searching forward (dir 1) or back (dir -1). */
function match(bare, at, dir) {
  const [o, c] = dir > 0 ? [bare[at], { '(': ')', '{': '}', '[': ']' }[bare[at]]] : [bare[at], { ')': '(', '}': '{', ']': '[' }[bare[at]]];
  let d = 0;
  for (let k = at; k >= 0 && k < bare.length; k += dir) {
    if (bare[k] === o) d++;
    else if (bare[k] === c && --d === 0) return k;
  }
  return -1;
}

const NOT_PARAMS = new Set(['if', 'for', 'while', 'switch', 'with', 'return', 'typeof', 'await', 'yield', 'void', 'new', 'in', 'of', 'delete']);

/**
 * True when name is bound again in the file other than at `at` (the scene const): a declaration, a destructuring,
 * an assignment or default, or a parameter of an arrow, a function, a method or a catch.
 */
function rebound(bare, name, at) {
  const id = `(?<![\\w$.])${name.replace(/\$/g, '\\$')}(?![\\w$])`;
  const named = new RegExp(id);
  for (const m of bare.matchAll(new RegExp(`(?:const|let|var|function|class)\\s+${id}`, 'g'))) {
    if (at < 0 || !bare.slice(m.index, at).match(/^(?:const|let|var)\s+\S+\s*(?::[^=;]*)?=\s*$/)) return true;
  }
  if (new RegExp(`(?:const|let|var)\\s*[{[][^;=]*${id}`).test(bare)) return true;
  for (const m of bare.matchAll(new RegExp(`${id}\\s*(?:=(?![=>])|=>)`, 'g'))) {
    if (at < 0 || m.index > at || !/^[^;\n]*$/.test(bare.slice(m.index, at))) return true;
  }
  // Parameter lists: before each =>, and after function, a method name or catch when a body follows.
  for (const m of bare.matchAll(/=>/g)) {
    let k = m.index - 1;
    while (k >= 0 && /\s/.test(bare[k])) k--;
    if (bare[k] !== ')') {
      const colon = bare.lastIndexOf(':', k), close = bare.lastIndexOf(')', k);
      if (colon < 0 || close < 0 || close > colon) continue; // a single bare parameter is caught above
      k = close;
    }
    const open = match(bare, k, -1);
    if (open >= 0 && named.test(bare.slice(open, k))) return true;
  }
  for (const m of bare.matchAll(/([\w$]+)\s*\(/g)) {
    if (NOT_PARAMS.has(m[1])) continue;
    const open = m.index + m[0].length - 1, close = match(bare, open, 1);
    if (close < 0) continue;
    const body = /^\s*(?::[^{;=]*)?\{/.test(bare.slice(close + 1, close + 200));
    const kind = m[1] === 'function' || m[1] === 'catch' || /function\s+$/.test(bare.slice(Math.max(0, m.index - 12), m.index));
    if ((body || kind) && named.test(bare.slice(open, close))) return true;
  }
  return false;
}

function scanScenes(path, lx, ctx) {
  const out = [];
  const { bare, plain } = lx;
  const atB = lineStarts(bare);
  for (const info of ctx.lits.get(path) ?? []) {
    const n = atB(info.lit.start);
    if (info.scene) {
      if (info.problem) { out.push(`${path}:${n} ${info.problem}; ${SCENE_RULE}`); continue; }
      if (info.bad) { out.push(`${path}:${n} has ${info.bad} in the scene; ${SCENE_RULE}`); continue; }
      for (const f of checkSvg(info.text)) out.push(`${path}:${n} scene: ${f}`);
    } else if (OUTSIDE.test(info.text.toLowerCase()) || info.text.replace(/[\s\x00-\x1F]+/g, '').toLowerCase().includes('javascript:')) {
      out.push(`${path}:${n} has an address or url( in a string outside the scene; a theme loads nothing, and url(#id) belongs in the scene literal`);
    }
  }

  // Markup written as JSX is code, not a string, so checkSvg never sees it. Elements that draw or load are findings.
  for (const m of bare.matchAll(JSX_MARKUP)) {
    const a = around(bare, { start: m.index, end: m.index });
    if (/[\w$)\]]/.test(a.prev) && !NOT_A_TAG.has(a.word)) continue; // a comparison, such as y < base
    out.push(`${path}:${atB(m.index)} writes <${m[1]}> as JSX; the scene is a string drawn with <Svg source={SCENE} />`);
  }
  // $.ui.resolve(e) is taken apart by name, so every component the theme draws with can be read.
  const allowSvg = [];
  for (const m of bare.matchAll(/(?<![\w$])\$\s*\??\.\s*ui\s*\??\.\s*resolve\s*\(/g)) {
    const d = /(?:const|let|var)\s*\{([^{}]*)\}\s*=\s*$/.exec(bare.slice(Math.max(0, m.index - 400), m.index));
    if (!d) { out.push(`${path}:${atB(m.index)} uses $.ui.resolve without naming its parts; write const { Svg } = $.ui.resolve(e)`); continue; }
    allowSvg.push([m.index - d[0].length, m.index]);
    for (const part of d[1].split(',').map((s) => s.trim()).filter(Boolean)) {
      if (!IDENT.test(part)) out.push(`${path}:${atB(m.index)} renames or reshapes what $.ui.resolve gives (${part}); take each part by its own name`);
      else if (!RESOLVED.includes(part)) out.push(`${path}:${atB(m.index)} takes ${part} from $.ui.resolve; themes draw with ${RESOLVED.join(', ')}`);
    }
  }
  // Svg and Shader are only ever drawn as JSX tags: <Svg source={NAME} ... /> and <Shader module="./x.ts">.
  for (const m of bare.matchAll(/(?<![\w$])(Svg|Shader)(?![\w$])/g)) {
    const lead = bare.slice(Math.max(0, m.index - 3), m.index);
    if (/<\s*$/.test(lead) || /<\/\s*$/.test(lead) || allowSvg.some(([s, e]) => m.index > s && m.index < e)) continue;
    out.push(`${path}:${atB(m.index)} uses ${m[1]} other than as a JSX tag (<Svg source={SCENE} />); draw it that way so it can be checked`);
  }
  const litAt = (v) => (ctx.lits.get(path) ?? []).find((x) => x.lit.start >= v && x.lit.start <= v + 2);
  // Imports read from code (bare), so an import written inside a string is not one. Each binding is listed, with
  // its kind, so a default or namespace import of a name is never taken for the scene.
  const imports = [];
  for (const m of bare.matchAll(/(?<![\w$.])import(?!\s*\()(\s+type\b)?([^;'"`]*?)\bfrom\s*(?=['"])/g)) {
    const lit = litAt(m.index + m[0].length);
    const spec = lit ? lit.text : '';
    const clause = m[2];
    if (m[1]) continue; // import type: no value
    const braces = /\{([^}]*)\}/.exec(clause);
    for (const part of (braces ? braces[1] : '').split(',').map((s) => s.trim()).filter(Boolean)) {
      const p = /^(?:type\s+)?([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/.exec(part);
      if (p && !/^type\s/.test(part)) imports.push({ local: p[2] ?? p[1], name: p[1], spec, kind: 'named' });
    }
    const rest = clause.replace(/\{[^}]*\}/, '');
    for (const p of rest.matchAll(/\*\s*as\s+([A-Za-z_$][\w$]*)/g)) imports.push({ local: p[1], spec, kind: 'namespace' });
    const def = /^\s*([A-Za-z_$][\w$]*)/.exec(rest);
    if (def) imports.push({ local: def[1], spec, kind: 'default' });
  }
  const filesOf = (spec) => {
    const b = near(path, spec);
    return [b, ...['.ts', '.tsx', '.js', '.jsx', '.mjs', '.mts', '.cjs', '.cts'].map((x) => b + x), ...['ts', 'tsx', 'js', 'jsx'].map((x) => `${b}/index.${x}`)]
      .filter((p) => ctx.lexed.has(p));
  };
  for (const m of bare.matchAll(/<\s*Shader(?![\w$])/g)) {
    const tag = bare.slice(m.index, bare.indexOf('>', m.index) + 1);
    const mod = /(?<![\w$-])module\s*=\s*(?=["'])/.exec(tag);
    const lit = mod && litAt(m.index + mod.index + mod[0].length);
    const spec = lit ? lit.text : '';
    const ok = /^\.\/(?!.*\.\.)[\w./-]+\.(?:[cm]?[jt]sx?)$/.test(spec) && filesOf(spec).length === 1 && !/\{\s*\.\.\./.test(tag);
    if (!ok) out.push(`${path}:${atB(m.index)} draws <Shader> without module="./..." naming one code file in the theme; write the path out`);
  }
  for (const m of bare.matchAll(/<\s*Svg(?![\w$])/g)) {
    const n = atB(m.index);
    let k = m.index + m[0].length, dd = 0;
    for (; k < bare.length; k++) {
      const ch = bare[k];
      if (ch === '{') dd++;
      else if (ch === '}') dd--;
      else if (ch === '>' && dd === 0) break;
    }
    const tag = bare.slice(m.index, k + 1);
    if (!tag.endsWith('/>')) { out.push(`${path}:${n} draws <Svg> with children; write <Svg source={SCENE} ... />`); continue; }
    if (/\{\s*\.\.\./.test(tag)) { out.push(`${path}:${n} spreads props into <Svg>; write source={SCENE} out`); continue; }
    const src = [...tag.matchAll(/(?<![\w$-])source\s*=\s*/g)];
    if (src.length !== 1) { out.push(`${path}:${n} draws <Svg> without one source; write <Svg source={SCENE} ... />`); continue; }
    const v = m.index + src[0].index + src[0][0].length;
    let name = null;
    if (bare[v] === '{') {
      const close = bare.indexOf('}', v);
      const inner = bare.slice(v + 1, close).trim();
      if (IDENT.test(inner)) name = inner;
      else if (/^(["'`])\s*\1$/.test(inner)) name = '';
    } else if (bare[v] === '"' || bare[v] === "'") name = '';
    if (name === '') {
      const lit = litAt(v);
      if (!lit || !lit.scene) out.push(`${path}:${n} passes <Svg> a source that is not the scene`);
      continue;
    }
    if (name === null) { out.push(`${path}:${n} passes <Svg> a source that is worked out at run time; ${SCENE_RULE} (source={SCENE}, with const SCENE = \`<svg ...\`)`); continue; }
    const own = ctx.consts.get(path)?.get(name);
    const imps = imports.filter((x) => x.local === name);
    let bound = false;
    if (own && !imps.length) bound = true;
    else if (!own && imps.length === 1 && imps[0].kind === 'named') {
      const there = filesOf(imps[0].spec);
      if (there.length > 1) { out.push(`${path}:${n} imports ${name} from ${imps[0].spec}, which more than one file could be (${there.join(', ')}); keep one`); continue; }
      bound = there.length === 1 && !!ctx.consts.get(there[0]).get(imps[0].name)?.exported;
    }
    if (!bound) { out.push(`${path}:${n} passes <Svg> ${name}, which is not a const set to the scene literal; ${SCENE_RULE}`); continue; }
    if (rebound(bare, name, own ? own.at : -1)) out.push(`${path}:${n} passes <Svg> ${name}, but ${name} is bound again in this file; give the scene one name`);
  }

  // What the engine is told to show. $.theme.set and $.ui.backdrop take a backdrop by name; the scene reaches the
  // engine only as <Svg source={SCENE} />, checked above. So the scene and id they are given must be a theme id the
  // scan can read, and a scene put together at run time can never be handed to them.
  const lits = ctx.lits.get(path) ?? [];
  const sceneName = (name) => {
    const own = ctx.consts.get(path)?.get(name);
    const imps = imports.filter((x) => x.local === name);
    if (own && !imps.length) return !rebound(bare, name, own.at);
    if (own || imps.length !== 1 || imps[0].kind !== 'named') return false;
    const there = filesOf(imps[0].spec);
    return there.length === 1 && !!ctx.consts.get(there[0]).get(imps[0].name)?.exported && !rebound(bare, name, -1);
  };
  const topConst = (name) => {
    const hits = [...bare.matchAll(new RegExp(`(?<![\\w$.])(?:export\\s+)?const\\s+${esc(name)}\\s*(?::[^=;]*)?=\\s*`, 'g'))]
      .filter((m) => depth(bare, m.index) === 0);
    if (hits.length !== 1) return -1;
    const at = hits[0].index + hits[0][0].length;
    return rebound(bare, name, at) ? -1 : at;
  };
  const exprEnd = (s) => {
    for (let q = s, d = 0; q < bare.length; q++) {
      const ch = bare[q];
      if ('([{'.includes(ch)) d++;
      else if (')]}'.includes(ch)) { if (d === 0) return q; d--; }
      else if (d === 0 && (ch === ',' || ch === ';')) return q;
      else if (d === 0 && ch === '\n' && q > s && !CONTINUES.test(bare.slice(q + 1, q + 40))) return q;
    }
    return bare.length;
  };
  // The theme's own function, declared once, whose every return is a plain theme id.
  const idFunction = (name) => {
    const open = ownFunction(bare, name);
    if (open === null) return false;
    const close = match(bare, open, 1);
    const head = /^\s*(?::[^{;]*)?\{/.exec(bare.slice(close + 1));
    if (!head) return false;
    const b0 = close + head[0].length, b1 = match(bare, b0, 1);
    if (b1 < 0) return false;
    const rets = [...bare.slice(b0, b1).matchAll(/(?<![\w$.])return(?![\w$])\s*/g)];
    return rets.length > 0 && rets.every((r) => {
      const lit = lits.find((x) => x.lit.start === b0 + r.index + r[0].length);
      if (!lit) return false;
      const after = bare.slice(lit.lit.end, lit.lit.end + 40);
      // The literal ends the return: ; or } next, or a line break with no operator, call or index carrying it on.
      return ID_TEXT.test(lit.text) && (/^[ \t]*(?:;|\})/.test(after) || (/^[ \t]*(?:\n|$)/.test(after) && !CONTINUES.test(after.replace(/^[ \t]*\n/, ''))));
    });
  };
  /** 'id' (a theme id the scan reads), 'scene' (a checked scene const), 'type' (a TS type) or 'unknown'. */
  const valueKind = (s, e, hops = 0) => {
    const raw = bare.slice(s, e), expr = raw.trim(), at = s + raw.length - raw.trimStart().length;
    if (/^(['"`])\1$/.test(expr)) {
      const lit = lits.find((x) => x.lit.start === at);
      if (!lit) return 'unknown';
      return ID_TEXT.test(lit.text) ? 'id' : lit.scene ? 'scene' : 'unknown';
    }
    if (IDENT.test(expr)) {
      if (sceneName(expr)) return 'scene';
      const init = hops < 4 ? topConst(expr) : -1;
      if (init >= 0) return valueKind(init, exprEnd(init), hops + 1);
      const declared = new RegExp(`(?<![\\w$.])(?:const|let|var|function|class)\\s+${esc(expr)}(?![\\w$])|[(,]\\s*${esc(expr)}\\s*[,):=]`).test(bare);
      return new RegExp(`^(?:${TS_TYPES})$`).test(expr) && !declared ? 'type' : 'unknown';
    }
    const call = /^([A-Za-z_$][\w$]*)\s*\(/.exec(expr);
    if (call && match(bare, at + call[0].length - 1, 1) === at + expr.length - 1 && idFunction(call[1])) return 'id';
    return 'unknown';
  };
  const objectConsts = new Set(); // top-level consts read as a backdrop object: checked once, so never changed
  const resolveObject = (s, e, hops = 0) => {
    const raw = bare.slice(s, e), expr = raw.trim(), at = s + raw.length - raw.trimStart().length;
    if (expr.startsWith('{')) return match(bare, at, 1) === at + expr.length - 1 ? at : -1;
    if (!IDENT.test(expr) || hops >= 4) return -1;
    const init = topConst(expr);
    if (init >= 0) objectConsts.add(expr);
    return init < 0 ? -1 : resolveObject(init, exprEnd(init), hops + 1);
  };
  const LOOK_KEYS = { top: ['backdrop', 'scene', 'id', 'glass'], backdrop: ['scene', 'id', 'glass'] };
  const checkLook = (open, level, n, sink) => {
    for (const part of listParts(bare, open)) {
      const t = part.text.trim(), at = part.at + part.text.length - part.text.trimStart().length;
      if (!t) continue;
      const kv = /^([A-Za-z_$][\w$]*)\s*(:)?/.exec(t);
      if (!kv || (!kv[2] && t !== kv[1])) { out.push(`${path}:${n} gives ${sink} something other than plain keys (${t.slice(0, 30)}); write the backdrop out`); continue; }
      const key = kv[1], vs = kv[2] ? at + kv[0].length : at, ve = part.at + part.text.length;
      if (!LOOK_KEYS[level].includes(key)) { out.push(`${path}:${n} gives ${sink} ${key}; a theme gives it backdrop: { scene, id, glass }`); continue; }
      if (key === 'backdrop') {
        const o = resolveObject(vs, ve);
        if (o < 0) out.push(`${path}:${n} gives ${sink} a backdrop the scan cannot read; write it out ({ scene: 'my-theme', glass })`);
        else checkLook(o, 'backdrop', n, sink);
      } else if (key !== 'glass' && valueKind(vs, ve) !== 'id') {
        out.push(`${path}:${n} gives ${sink} ${key === 'id' ? 'an id' : 'a scene'} that is not a theme id written out; name the backdrop (scene: 'my-theme') and draw the scene with <Svg source={SCENE} />`);
      }
    }
  };
  for (const m of bare.matchAll(/(?<![\w$])\$\s*\??\.\s*(?:theme\s*\??\.\s*set|ui\s*\??\.\s*backdrop)(?![\w$])/g)) {
    const n = atB(m.index), sink = /theme/.test(m[0]) ? '$.theme.set' : '$.ui.backdrop';
    const call = /^\s*(?:\?\.\s*)?\(/.exec(bare.slice(m.index + m[0].length));
    if (!call) { out.push(`${path}:${n} uses ${sink} without calling it; call it with the backdrop written out`); continue; }
    const args = listParts(bare, m.index + m[0].length + call[0].length - 1).filter((x) => x.text.trim());
    if (!args.length) continue;
    if (args.length > 1) { out.push(`${path}:${n} calls ${sink} with ${args.length} arguments; give it one backdrop`); continue; }
    const a = args[0], o = resolveObject(a.at, a.at + a.text.length);
    if (o >= 0) checkLook(o, 'top', n, sink);
    else if (valueKind(a.at, a.at + a.text.length) !== 'id') out.push(`${path}:${n} passes ${sink} something the scan cannot read; write the backdrop out ({ backdrop: { scene: 'my-theme', glass } })`);
  }
  // Glass reaches the engine as written: blur and opacity plain numbers (opacity 0 to 1), tint a #rrggbb colour.
  // Every glass key is checked where it is written: its value is an object written out (inline, or a top-level const
  // that is then never changed), a TypeScript type, or x.glass read from an object whose glass was checked the same
  // way. Nothing may assign to .glass afterwards, and glass is never a quoted or computed key.
  const glassSeen = new Set();
  const glassObject = (open, n) => {
    if (glassSeen.has(open)) return;
    glassSeen.add(open);
    const keys = new Set();
    for (const part of listParts(bare, open)) {
      const t = part.text.trim(), at = part.at + part.text.length - part.text.trimStart().length;
      if (!t) continue;
      const kv = /^([A-Za-z_$][\w$]*)\s*:\s*/.exec(t);
      if (!kv || !['blur', 'tint', 'opacity'].includes(kv[1]) || keys.has(kv[1])) {
        out.push(`${path}:${n} gives glass ${t.slice(0, 30)}; glass holds only blur, tint and opacity, written out`);
        continue;
      }
      keys.add(kv[1]);
      const v = t.slice(kv[0].length), vat = at + kv[0].length;
      if (kv[1] === 'tint') {
        const lit = lits.find((x) => x.lit.start === vat);
        if (!lit || lit.lit.end !== vat + v.length || lit.lit.subst || !/^#[0-9a-f]{6}$/i.test(lit.text)) out.push(`${path}:${n} gives glass a tint that is not a colour written out; write it '#rrggbb'`);
      } else if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(v) || (kv[1] === 'opacity' && Number(v) > 1)) {
        out.push(`${path}:${n} gives glass ${kv[1]} ${v.slice(0, 20)}; ${kv[1]} is a plain number${kv[1] === 'opacity' ? ' from 0 to 1' : ''}`);
      }
    }
  };
  const typeName = (name) => new RegExp(`(?<![\\w$.])(?:type|interface)\\s+${esc(name)}(?![\\w$])`).test(bare)
    && !new RegExp(`(?<![\\w$.])(?:const|let|var|function|class|enum)\\s+${esc(name)}(?![\\w$])`).test(bare);
  const glassKeys = new Set();
  for (const m of bare.matchAll(/(?<=[{,;]\s*)glass\s*(?:(\?)?\s*:|(?=[,}]))/g)) {
    glassKeys.add(m.index);
    const n = atB(m.index);
    const open = enclosing(bare, m.index, '{');
    if (open < 0) continue;
    let p = open - 1;
    while (p >= 0 && /\s/.test(bare[p])) p--;
    if (bare[p] === '$' || bare[p] === '>' || bare[p] === '}' || (bare[p] === '=' && p === open - 1 && /[\w$]/.test(bare[p - 1] ?? ''))) continue;
    const close = match(bare, open, 1);
    if (/^\s*=(?![=>])/.test(bare.slice(close + 1, close + 8))) continue; // a destructuring pattern reads, it gives nothing
    if (m[1]) continue; // glass?: is only ever a type
    const vs = m[0].endsWith(':') ? m.index + m[0].length : m.index;
    const ve = exprEnd(vs), expr = bare.slice(vs, ve).trim();
    if (/^[A-Za-z_$][\w$]*\s*(?:\?\.|\.)\s*glass$/.test(expr)) continue;
    if (IDENT.test(expr) && typeName(expr)) continue;
    const o = resolveObject(vs, ve);
    if (o < 0) out.push(`${path}:${n} gives glass something the scan cannot read; write it out (glass: { blur: 20, tint: '#05070A', opacity: 0.56 })`);
    else glassObject(o, n);
  }
  for (const m of bare.matchAll(/(?:\?\.|\.)\s*glass\s*(?:\??\.\s*[A-Za-z_$][\w$]*\s*)?(?:\*\*|<<|>>>?|&&|\|\||\?\?|[-+*/%&|^])?=(?![=>])/g)) {
    out.push(`${path}:${atB(m.index)} changes glass after it is written; glass is written out once and passed as it is`);
  }
  // glass anywhere else (a getter, a method, a class field, a variable) could hand x.glass a value never checked.
  for (const m of bare.matchAll(/(?<![\w$])glass(?![\w$])/g)) {
    if (glassKeys.has(m.index)) continue;
    let p = m.index - 1;
    while (p >= 0 && /\s/.test(bare[p])) p--;
    if (bare[p] === '.') continue; // x.glass or x?.glass: a read, and writes are findings above
    out.push(`${path}:${atB(m.index)} uses glass other than as a plain key or x.glass; glass is written out as a key`);
  }
  for (const info of lits) {
    if (info.text !== 'glass') continue;
    const rest = bare.slice(info.lit.end, info.lit.end + 20);
    if (/^\s*(?:\]\s*)?:/.test(rest)) out.push(`${path}:${atB(info.lit.start)} names glass as a quoted key; write glass as a plain key`);
  }

  // An object is checked where it is declared, so it may appear only there and where the engine is given it:
  // LOOK.backdrop.scene = built, an export, or any other use could change it after the check.
  for (const name of objectConsts) {
    for (const m of bare.matchAll(new RegExp(`(?<![\\w$.])${esc(name)}(?![\\w$])`, 'g'))) {
      const before = bare.slice(Math.max(0, m.index - 80), m.index), after = bare.slice(m.index + name.length, m.index + name.length + 12);
      if (/(?<![\w$.])const\s+$/.test(before) && !/(?<![\w$.])export\s+const\s+$/.test(before)) continue;
      if (/\$\s*\??\.\s*(?:theme\s*\??\.\s*set|ui\s*\??\.\s*backdrop)\s*(?:\?\.\s*)?\(\s*$/.test(before) && /^\s*\)/.test(after)) continue;
      if (/(?<![\w$.])(?:backdrop|glass)\s*:\s*$/.test(before) && /^\s*[,}]/.test(after)) continue;
      out.push(`${path}:${atB(m.index)} uses ${name} other than where the engine is given it; a backdrop object is only declared and passed`);
    }
  }
  // Anywhere else, source is only an <Svg> attribute, and scene names a theme or a checked scene const.
  for (const m of bare.matchAll(/(?<=[{,]\s*)(source|scene)\s*(?::|(?=[,}]))/g)) {
    const n = atB(m.index);
    const open = enclosing(bare, m.index, '{');
    if (open < 0) continue;
    let p = open - 1;
    while (p >= 0 && /\s/.test(bare[p])) p--;
    // ${...} in a template, a JSX child or attribute ({...} after > or }, or name={...}): code, not an object.
    if (bare[p] === '$' || bare[p] === '>' || bare[p] === '}' || (bare[p] === '=' && p === open - 1 && /[\w$]/.test(bare[p - 1] ?? ''))) continue;
    if (m[1] === 'source') { out.push(`${path}:${n} puts source in an object; the scene reaches the engine only as <Svg source={SCENE} />`); continue; }
    const close = match(bare, open, 1);
    if (/^\s*=(?![=>])/.test(bare.slice(close + 1, close + 8))) continue; // a destructuring pattern reads, it gives nothing
    const part = listParts(bare, open).find((x) => m.index >= x.at && m.index < x.at + x.text.length);
    if (!part) continue;
    const vs = m[0].endsWith(':') ? m.index + m[0].length : m.index;
    if (!['id', 'scene', 'type'].includes(valueKind(vs, part.at + part.text.length))) {
      out.push(`${path}:${n} sets scene to something the scan cannot read; scene is a theme id or a const set to the scene literal`);
    }
  }
  return out;
}

const ID_TEXT = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
// What at the start of the next line carries an expression on past a line break.
const CONTINUES = /^\s*[-+*/%?:.|&=<>,([`]/;

/** The index of the opener (`(` or `{`) that holds index k, or -1 when another bracket holds it first. */
function enclosing(bare, k, opener) {
  for (let q = k - 1, d = 0; q >= 0; q--) {
    const ch = bare[q];
    if (ch === ')' || ch === ']' || ch === '}') d++;
    else if (ch === '(' || ch === '[' || ch === '{') {
      if (d > 0) { d--; continue; }
      return ch === opener ? q : -1;
    }
  }
  return -1;
}

function parseJson(path, text, out) {
  try {
    const o = JSON.parse(text);
    if (o && typeof o === 'object' && !Array.isArray(o)) return o;
  } catch { /* reported below */ }
  out.push(`${path} is not a valid JSON object`);
  return null;
}

const MODULE = /^\.\/(?!.*\.\.)[\w./-]+\.(?:[cm]?[jt]sx?)$/;

/**
 * Folders tools write next to a theme: Claude Code's editor types once it has loaded the folder, and installed
 * packages. A theme leaves them out of its repo. A local check skips them while git ignores them (see localSkips);
 * when they are in the repo, scanTheme names them and still scans every file in them.
 */
export const GENERATED = ['.claude-plugin/types', 'node_modules'];

/** Findings for a theme's files ({ path, text }[], paths relative to the repo root). Empty when it only draws. */
export function scanTheme(files) {
  const out = [];
  const shipped = new Set();
  const ctx = sceneContext(files);
  for (const { path, text, link } of files) {
    if (path.startsWith('.github/')) continue; // the repo's own CI, never loaded by Claude Code
    const generated = GENERATED.find((g) => path === g || path.startsWith(`${g}/`));
    if (generated && !shipped.has(generated)) {
      shipped.add(generated);
      out.push(`${generated}/ is in the repo; it is written by tools, so leave it out (add it to .gitignore)`);
    }
    if (link) { out.push(`${path} is a symlink, which themes may not ship`); continue; }
    const name = path.split('/').pop();
    if (name === '.gitmodules') out.push(`${path} adds submodules, which themes may not ship`);
    if (RUNNABLE.test(path)) out.push(`${path} is a .${path.split('.').pop()} file, which themes may not ship`);
    if (CONFIGS_NOT_ALLOWED.includes(name.toLowerCase())) out.push(`${path} adds a server config, which themes may not ship`);
    const part = PARTS_NOT_ALLOWED.find((p) => path.toLowerCase().startsWith(p));
    if (part) out.push(`${path} is in ${part}, which themes may not ship (only hooks, scenes and pictures)`);
    if (CODE.test(path)) out.push(...scanCode(path, text, ctx));
    if (/\.svg$/i.test(path)) out.push(...checkSvg(text).map((f) => `${path}: ${f}`));
    if (name === 'package.json') {
      const o = parseJson(path, text, out);
      if (o) {
        if (DEP_KEYS.some((k) => o[k] && Object.keys(o[k]).length)) out.push(`${path} has dependencies, which themes may not use`);
        for (const s of INSTALL_SCRIPTS) if (o.scripts && o.scripts[s]) out.push(`${path} has an install script (${s}), which themes may not use`);
      }
    }
    if (path === '.claude-plugin/plugin.json') {
      const o = parseJson(path, text, out);
      if (o) for (const k of Object.keys(o)) if (!MANIFEST_KEYS.includes(k)) out.push(`.claude-plugin/plugin.json declares "${k}", which themes may not use`);
    }
    if (path === 'hooks/hooks.json') {
      const o = parseJson(path, text, out);
      const ok = o && Object.keys(o).length === 1 && Array.isArray(o.modules) && o.modules.length > 0
        && o.modules.every((m) => typeof m === 'string' && MODULE.test(m));
      if (o && !ok) out.push('hooks/hooks.json may only list modules ({ "modules": ["./theme.ts"] }), each a file in hooks/; command hooks are not allowed in themes');
    }
  }
  if (!files.some((f) => f.path === 'hooks/hooks.json')) out.push('a theme needs hooks/hooks.json listing its module');
  return out;
}

/** Findings for preview.png (a Buffer, or null when the file is missing). */
export function checkPreview(buf) {
  if (!buf) return ['needs preview.png at the root of the theme repo: 16:10, at most 1 MB'];
  if (buf.length > 1_048_576) return ['preview.png is over 1 MB'];
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (buf.length < 24 || sig.some((v, i) => buf[i] !== v) || buf.toString('ascii', 12, 16) !== 'IHDR') return ['preview.png is not a PNG'];
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  if (!h || Math.abs(w / h - 1.6) / 1.6 > 0.01) return [`preview.png is ${w}x${h}; it must be 16:10, for example 1600x1000`];
  return [];
}

/**
 * Every file under dir as { path, text, bytes? }: bytes is the raw file, for text files. Skips .git, and any folder
 * named in skip (paths relative to dir); a symlink comes back as { path, text: '', link: true }; text is '' for
 * binary files.
 */
export function readTree(dir, prefix = '', skip = []) {
  const out = [];
  for (const name of readdirSync(join(dir, prefix))) {
    if (!prefix && name === '.git') continue;
    const rel = prefix ? `${prefix}/${name}` : name;
    if (skip.includes(rel)) continue;
    const st = lstatSync(join(dir, rel));
    if (st.isSymbolicLink()) { out.push({ path: rel, text: '', link: true }); continue; }
    if (st.isDirectory()) out.push(...readTree(dir, rel, skip));
    else if (TEXT.test(name)) {
      const bytes = readFileSync(join(dir, rel));
      out.push({ path: rel, text: bytes.toString('utf8'), bytes });
    } else out.push({ path: rel, text: '' });
  }
  return out;
}

/**
 * The GENERATED folders a check of a folder on disk can skip: those present and ignored by git, or all of them when
 * the folder is not in a git repo. A folder git tracks is never skipped, so what CI would scan is scanned here too.
 */
export function localSkips(dir) {
  const present = GENERATED.filter((g) => existsSync(join(dir, g)));
  if (!present.length) return [];
  try {
    execFileSync('git', ['-C', dir, 'rev-parse', '--is-inside-work-tree'], { stdio: 'ignore' });
  } catch {
    return present;
  }
  return present.filter((g) => {
    try {
      execFileSync('git', ['-C', dir, 'check-ignore', '-q', g], { stdio: 'ignore' });
      return true;
    } catch {
      return false;
    }
  });
}

/** Findings when the theme's plugin.json does not name the plugin by its theme id (the entry's file name). */
export function checkPluginName(files, id) {
  const file = files.find((f) => f.path === '.claude-plugin/plugin.json');
  if (!file) return [`needs .claude-plugin/plugin.json with "name": "${id}"`];
  let name;
  try { name = JSON.parse(file.text).name; } catch { return []; } // scanTheme reports the broken JSON
  if (name === id) return [];
  return [`.claude-plugin/plugin.json names the plugin ${JSON.stringify(name)}; it must be "${id}", the theme id in your entry`];
}

/** True when sha is on a branch or tag of the clone in dir. A sha GitHub serves only through a fork or as a dangling
 * commit is not part of the repo the entry names, even though a partial clone can still check it out. */
export function commitReachable(dir, sha) {
  const refs = execFileSync('git', ['-C', dir, 'for-each-ref', '--contains', sha, '--format=%(refname)', 'refs/remotes/origin', 'refs/tags'], { encoding: 'utf8' });
  return refs.trim().length > 0;
}
