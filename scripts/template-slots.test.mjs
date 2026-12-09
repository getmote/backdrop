// Slot integrity: every slot value slotProblems accepts lands only inside its own string or number in the files
// templateFiles writes, the structure of those files never changes, and matchTemplate reads the files back as
// clean. Two readers check the structure: TypeScript's own parser, when the typescript package is on this machine
// (the site repo's node_modules, next to this one, or BACKDROP_TYPESCRIPT naming its folder), and a small JS
// tokenizer below that always runs, so CI checks the structure without the site repo.
//
// Invisible, bidi and other easily confused characters are written as \u escapes in this file, never raw.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CODE_FILES, DEFAULT_GLASS, matchTemplate, slotProblems, templateFiles, unliteral } from './template.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TS_DIR = process.env.BACKDROP_TYPESCRIPT ?? join(ROOT, '..', 'backdrop', 'node_modules', 'typescript');
const ts = existsSync(join(TS_DIR, 'package.json')) ? createRequire(import.meta.url)(TS_DIR) : null;

const SCENE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 10"><rect width="16" height="10" fill="#05070A"/></svg>';
const TAIL = 'A Backdrop theme for Claude Desktop.';
const LIMITS = { title: 40, alt: 120, author: 60, blurb: 160 };
const PUNCT = [...' .,:;!?\'&()+/_-'];
const cps = (s) => [...s].length;

// Deterministic pseudo-random numbers, so a failure names a value that comes back on the next run.
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Characters inside the documented class: letters, marks and digits of many scripts, astral ones included.
const LETTERS = [
  'a', 'Z', '\u00E9', '\u00DF', '\u00F8', '\u0131', '\u03A9', '\u0416', // Latin, Greek, Cyrillic
  '\u05E9', '\u05DC', '\u0639', '\u0645', '\u0780', '\u0710', // Hebrew, Arabic, Thaana, Syriac: right-to-left letters
  '\u6F22', '\u5B57', '\u3042', '\u30AB', '\uD55C', '\u0E01', '\u0905', '\u0995', // CJK, kana, Hangul, Thai, Devanagari, Bengali
  '\u01C5', '\u02B0', '\uA4F8', // titlecase, modifier letters
  '\u{1D49C}', '\u{20000}', '\u{1E900}', // astral: math script A, CJK extension B, Adlam (right-to-left)
];
const MARKS = ['\u0301', '\u0308', '\u0327', '\u064B', '\u05B4', '\u093F', '\u20DD', '\u20E3', '\uFE0F', '\u034F', '\u0E31'];
const DIGITS = ['0', '9', '\u0663', '\u06F5', '\u00B2', '\u216B', '\u00BD', '\u{1D7D8}', '\u2460'];
const STARTS = [...LETTERS, ...MARKS, ...DIGITS];
const ANY = [...STARTS, ...PUNCT];

/** A random value the documented rules allow, of exactly n code points (n >= 1). */
function value(rand, n) {
  const pick = (a) => a[Math.floor(rand() * a.length)];
  const out = [pick(STARTS)];
  while (out.length < n) {
    const last = out[out.length - 1];
    let c = pick(ANY);
    if (c === ' ' && (last === ' ' || out.length === n - 1)) c = pick(STARTS);
    out.push(c);
  }
  return out.join('');
}

// Values chosen by hand: every punctuation character, combining marks, right-to-left text, keycap emoji (a digit,
// U+FE0F and U+20E3, all inside the class), invisible marks and letters the class holds, and lengths at the caps.
const HAND = [
  ...PUNCT.filter((p) => p !== ' ').map((p) => `a${p}`), ...PUNCT.map((p) => `a${p}b`),
  "Rock 'n' Roll: 9/10 (live)!", 'a//b', 'x/ y', 'Q&A + more_stuff - etc.', 'e\u0301\u0302\u0303\u0304\u0305', '\u0301lead mark',
  '\u05E9\u05DC\u05D5\u05DD \u05E2\u05D5\u05DC\u05DD', '\u0645\u0631\u062D\u0628\u0627 \u0628\u0627\u0644\u0639\u0627\u0644\u0645', 'abc \u05E9\u05DC\u05D5\u05DD 123 \u0645\u0631\u062D\u0628\u0627',
  '\u6F22\u5B57 \u304B\u306A \uD55C\uAE00', '\u0928\u092E\u0938\u094D\u0924\u0947', '1\uFE0F\u20E3', '9\uFE0F\u20E3 0\uFE0F\u20E3',
  'a\u034Fb', 'a\uFE0Fb', '\u3164', 'a\u3164b', '\u0663\u0664\u0665', '\u00B2\u00B3', '\u216B',
];

const textValues = (slot, seed, count) => {
  const rand = rng(seed);
  const cap = LIMITS[slot];
  const out = HAND.filter((v) => cps(v) <= cap);
  out.push(value(rand, 1), value(rand, cap), value(rand, cap - 1), '\u{1D49C}'.repeat(cap), '\u00E9'.repeat(cap));
  for (let i = 0; i < count; i++) out.push(value(rand, 1 + Math.floor(rand() * cap)));
  return out;
};

// A blurb of 160 with no final . ! or ? gets a full stop in the description, so it would read back as 161.
const fitBlurb = (b) => (cps(b) === LIMITS.blurb && !/[.!?]$/.test(b) ? `${[...b].slice(0, -1).join('')}.` : b);

/** Many accepted slot sets: each text value is used at least once, with ids, glass and versions at their bounds. */
function slotSets() {
  const titles = textValues('title', 1, 150), alts = textValues('alt', 2, 150), authors = textValues('author', 3, 150);
  const blurbs = textValues('blurb', 4, 150).map(fitBlurb);
  const rand = rng(5);
  const ids = ['ab', 'a1', '9z', 'a-', 'a--b', 'x'.repeat(40), `a${'-'.repeat(39)}`, 'night-train', 'z9-z9-z9'];
  const glasses = [DEFAULT_GLASS, { blur: 0, tint: '#000000', opacity: 0 }, { blur: 64, tint: '#FFFFFF', opacity: 1 }, { blur: 1, tint: '#0A0B0C', opacity: 0.01 }, { blur: 63, tint: '#ABCDEF', opacity: 0.99 }, { blur: 7, tint: '#123456', opacity: 0.1 }];
  const versions = [undefined, '0.0.0', '0.1.0', '9999.9999.9999', '1.20.300'];
  const n = Math.max(titles.length, alts.length, authors.length, blurbs.length);
  const out = [];
  for (let i = 0; i < n; i++) {
    const s = {
      id: ids[i % ids.length],
      title: titles[i % titles.length],
      alt: alts[i % alts.length],
      author: authors[i % authors.length],
      blurb: blurbs[i % blurbs.length],
      glass: glasses[i % glasses.length],
      scene: SCENE,
    };
    const v = versions[i % versions.length];
    if (v) s.version = v;
    if (i % 4 === 1) delete s.alt; // alt then comes from the blurb, or from the title
    if (i % 4 === 1 && cps(s.blurb) > LIMITS.alt) s.blurb = [...s.blurb].slice(0, LIMITS.alt).join('').trimEnd();
    if (i % 5 === 2) { delete s.blurb; delete s.author; }
    if (i % 7 === 3) delete s.title; // title then comes from the id
    if (i % 3 === 0 && rand() < 0.5) delete s.glass;
    out.push(s);
  }
  return out;
}

// What templateFiles fills in, as in template.mjs.
const resolved = (s) => {
  const title = s.title ?? s.id;
  const blurb = s.blurb ?? '';
  return { id: s.id, title, blurb, author: s.author ?? '', alt: s.alt ?? (blurb || `${title}, an animated backdrop`), glass: s.glass ?? DEFAULT_GLASS, version: s.version ?? '0.1.0' };
};

// --- A small JS tokenizer, faithful to where JS ends a line comment, a string and a template -----------------
// Line terminators are LF, CR, U+2028 and U+2029 (ECMA-262 LineTerminator). A string ends at its own quote and may
// not hold a raw LF or CR. A template is followed through ${ ... } by a brace stack.

const LT = /[\n\r\u2028\u2029]/;
const IDENT = /[\p{ID_Start}$_][\p{ID_Continue}$\u200C\u200D]*/uy;
const NUM = /\d+(?:\.\d+)?/y;
const PUNCTS = ['===', '!==', '...', '=>', '==', '!=', '&&', '||', '??', '?.', '<=', '>='];

function tokenize(src) {
  const out = [];
  const stack = [];
  let i = 0;
  const template = (from, open) => {
    let j = from;
    for (;;) {
      if (j >= src.length) throw new Error('a template does not close');
      if (src[j] === '\\') { j += 2; continue; }
      if (src[j] === '`') { out.push({ kind: 'template', text: open + src.slice(from, j + 1) }); return j + 1; }
      if (src[j] === '$' && src[j + 1] === '{') { out.push({ kind: 'template', text: open + src.slice(from, j + 2) }); stack.push('template'); return j + 2; }
      j++;
    }
  };
  while (i < src.length) {
    const c = src[i];
    if (c === ' ' || c === '\t') { i++; continue; }
    if (LT.test(c)) { out.push({ kind: 'newline', text: c }); i++; continue; }
    if (src.startsWith('//', i)) {
      let j = i;
      while (j < src.length && !LT.test(src[j])) j++;
      out.push({ kind: 'comment', text: src.slice(i, j) });
      i = j;
      continue;
    }
    if (src.startsWith('/*', i)) {
      const j = src.indexOf('*/', i + 2);
      if (j < 0) throw new Error('a block comment does not close');
      out.push({ kind: 'comment', text: src.slice(i, j + 2) });
      i = j + 2;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (src[j] !== c) {
        if (j >= src.length || src[j] === '\n' || src[j] === '\r') throw new Error(`a string does not close at ${i}`);
        j += src[j] === '\\' ? 2 : 1;
      }
      out.push({ kind: 'string', text: src.slice(i, j + 1) });
      i = j + 1;
      continue;
    }
    if (c === '`') { i = template(i + 1, '`'); continue; }
    if (c === '}' && stack[stack.length - 1] === 'template') { stack.pop(); i = template(i + 1, '}'); continue; }
    IDENT.lastIndex = i;
    const id = IDENT.exec(src);
    if (id) { out.push({ kind: 'ident', text: id[0] }); i = IDENT.lastIndex; continue; }
    NUM.lastIndex = i;
    const num = NUM.exec(src);
    if (num) { out.push({ kind: 'number', text: num[0] }); i = NUM.lastIndex; continue; }
    const p = PUNCTS.find((q) => src.startsWith(q, i)) ?? String.fromCodePoint(src.codePointAt(i));
    if (p === '{') stack.push('brace');
    if (p === '}') stack.pop();
    out.push({ kind: 'punct', text: p });
    i += p.length;
  }
  if (stack.length) throw new Error('a brace does not close');
  return out;
}

// --- The structure of the template, from a baseline written with marker values --------------------------------

const MARK = { id: 'zqidmark', title: 'Ztitlemark', alt: 'Zaltmark', tint: '#ABCDEF', blur: 17, opacity: 0.37 };
const BASE = templateFiles({ id: MARK.id, title: MARK.title, alt: MARK.alt, glass: { blur: MARK.blur, tint: MARK.tint, opacity: MARK.opacity }, scene: SCENE });
const MARKERS = new RegExp([MARK.id, MARK.title, MARK.alt, MARK.tint].join('|'), 'g');

/** A baseline text with the marker values swapped for this theme's, in one pass. */
const fill = (text, r) => text.replace(MARKERS, (m) => ({ [MARK.id]: r.id, [MARK.title]: r.title, [MARK.alt]: r.alt, [MARK.tint]: r.glass.tint })[m]);
/** A baseline number token for this theme: only the two glass numbers change. */
const fillNum = (text, r) => (text === String(MARK.blur) ? String(r.glass.blur) : text === String(MARK.opacity) ? String(r.glass.opacity) : text);

test('the baseline holds each marker where the template puts it, and nowhere else', () => {
  const toks = tokenize(BASE['hooks/register.tsx']);
  const where = (m) => toks.filter((t) => t.text.includes(m)).map((t) => t.kind);
  assert.deepEqual(where(MARK.title), ['comment', 'string']);
  assert.deepEqual(where(MARK.alt), ['string']);
  assert.deepEqual(where(MARK.tint), ['string']);
  assert.deepEqual(where(MARK.id), ['comment', 'comment', 'string', 'string']);
  assert.deepEqual(toks.filter((t) => t.kind === 'number').map((t) => t.text), [String(MARK.blur), String(MARK.opacity)]);
});

function sameTokens(files, r, label) {
  const got = tokenize(files['hooks/register.tsx']);
  const want = tokenize(BASE['hooks/register.tsx']).map((t) => ({ kind: t.kind, text: t.kind === 'number' ? fillNum(t.text, r) : fill(t.text, r) }));
  assert.equal(got.length, want.length, `${label}: register.tsx has ${got.length} tokens, the template ${want.length}`);
  for (let k = 0; k < got.length; k++) assert.deepEqual(got[k], want[k], `${label}: token ${k}`);
  // scene.ts: the head's comments, then export const SCENE = <one template literal> and a line end.
  const st = tokenize(files['hooks/scene.ts']);
  const head = tokenize(BASE['hooks/scene.ts']).slice(0, -2);
  assert.deepEqual(st.slice(0, -2), head, `${label}: scene.ts head`);
  assert.equal(st.at(-2).kind, 'template');
  assert.deepEqual(st.at(-1), { kind: 'newline', text: '\n' });
}

function sameJson(files, s, r, label) {
  const m = JSON.parse(files['.claude-plugin/plugin.json']);
  const keys = ['name', 'version', 'description', ...(r.author ? ['author'] : []), 'license'];
  assert.deepEqual(Object.keys(m), keys, `${label}: plugin.json keys`);
  assert.equal(m.name, r.id);
  assert.equal(m.version, r.version);
  assert.equal(m.description, `${r.blurb ? `${r.blurb.replace(/[.!?]?$/, '.')} ` : ''}${TAIL}`);
  if (r.author) assert.deepEqual(m.author, { name: r.author });
  assert.equal(m.license, 'MIT');
  assert.equal(files['hooks/hooks.json'], '{ "modules": ["./register.tsx"] }\n');
}

test('every accepted slot set keeps the template structure (own tokenizer) and matches as clean', () => {
  const sets = slotSets();
  assert.ok(sets.length >= 150, `only ${sets.length} slot sets`);
  for (const s of sets) {
    const label = JSON.stringify(s.title ?? s.id);
    assert.deepEqual(slotProblems(s), [], `${label}: refused`);
    const r = resolved(s);
    // No accepted text needs an escape in a JSON or JS string: the value is written as it is, between quotes.
    for (const v of [r.title, r.alt, r.author, r.blurb]) assert.equal(JSON.stringify(v), `"${v}"`, `${label}: ${JSON.stringify(v)} needs an escape`);
    const files = templateFiles(s);
    sameTokens(files, r, label);
    sameJson(files, s, r, label);
    const asFiles = Object.entries(files).map(([path, text]) => ({ path, text, bytes: Buffer.from(text, 'utf8') }));
    assert.deepEqual(matchTemplate(asFiles, { id: s.id }), [], `${label}: written by templateFiles, refused by matchTemplate`);
  }
});

test('a blurb or a missing alt that the template would write past its cap is refused before it is written', () => {
  const base = { id: 'ab', title: 'T', scene: SCENE };
  // 160 characters with no final . ! or ?: the description adds a full stop, which reads back as 161.
  assert.ok(slotProblems({ ...base, alt: 'x', blurb: 'a'.repeat(160) }).length);
  assert.deepEqual(slotProblems({ ...base, alt: 'x', blurb: `${'a'.repeat(159)}.` }), []);
  assert.deepEqual(slotProblems({ ...base, alt: 'x', blurb: 'a'.repeat(159) }), []);
  // With no alt the blurb is the alt, which may hold 120.
  assert.ok(slotProblems({ ...base, blurb: 'a'.repeat(121) }).length);
  assert.deepEqual(slotProblems({ ...base, blurb: 'a'.repeat(120) }), []);
  assert.deepEqual(slotProblems({ ...base, blurb: 'a'.repeat(121), alt: 'x' }), []);
  // Whatever slotProblems accepts at the caps round-trips.
  for (const s of [{ ...base, alt: 'x', blurb: 'a'.repeat(159) }, { ...base, blurb: 'a'.repeat(120) }, { ...base, title: 'a'.repeat(40) }]) {
    assert.deepEqual(matchTemplate(Object.entries(templateFiles(s)).map(([path, text]) => ({ path, text }))), []);
  }
});

test('hostile scenes stay inside the one literal of scene.ts', () => {
  const scenes = ['`', '${x}', '\\', 'a\\', '\\`', '\\${', '$${', '`${`', '\\u0060', '\\x60', 'a\r\nb', 'a\rb', 'a\u2028b\u2029c', '*/ //', '</script>', '\uD800', `${SCENE}\`; fetch('x'); \``];
  for (const scene of scenes) {
    const files = templateFiles({ id: 'ab', scene });
    const st = tokenize(files['hooks/scene.ts']);
    const head = tokenize(BASE['hooks/scene.ts']).slice(0, -2);
    assert.deepEqual(st.slice(0, -2), head, JSON.stringify(scene));
    const lit = st.at(-2).text;
    assert.equal(unliteral(lit.slice(1, -1)), scene.replace(/\r\n?/g, '\n'), JSON.stringify(scene));
  }
});

// --- TypeScript's own parser ------------------------------------------------------------------------------------

/** Every node kind and leaf text, depth first, plus every comment, for a TSX or TS source. */
function shape(src, file) {
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  assert.deepEqual(sf.parseDiagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, ' ')), [], `${file} does not parse cleanly`);
  const nodes = [];
  const leaves = [];
  const walk = (n, depth) => {
    const kids = n.getChildren(sf);
    if (!kids.length) {
      const leaf = { depth, kind: n.kind, text: n.getText(sf) };
      nodes.push(leaf);
      leaves.push(n);
    } else {
      nodes.push({ depth, kind: n.kind });
      for (const k of kids) walk(k, depth + 1);
    }
  };
  walk(sf, 0);
  const seen = new Map();
  for (const n of leaves) {
    for (const r of [...(ts.getLeadingCommentRanges(src, n.pos) ?? []), ...(ts.getTrailingCommentRanges(src, n.end) ?? [])]) {
      seen.set(r.pos, { kind: r.kind, text: src.slice(r.pos, r.end) });
    }
  }
  const comments = [...seen.entries()].sort((a, b) => a[0] - b[0]).map(([, c]) => c);
  return { sf, nodes, comments };
}

/** The value of `const NAME = <literal>` at the top of a source file. */
const constText = (sf, name) => {
  for (const st of sf.statements) {
    if (!ts.isVariableStatement(st)) continue;
    for (const d of st.declarationList.declarations) if (d.name.getText(sf) === name) return d.initializer;
  }
  return undefined;
};

test('every accepted slot set keeps the template structure (TypeScript parser)', { skip: !ts && 'typescript is not on this machine (set BACKDROP_TYPESCRIPT)' }, () => {
  const base = shape(BASE['hooks/register.tsx'], 'register.tsx');
  const baseScene = shape(BASE['hooks/scene.ts'], 'scene.ts');
  const sets = slotSets();
  for (const s of sets) {
    const label = JSON.stringify(s.title ?? s.id);
    const r = resolved(s);
    const files = templateFiles(s);
    const got = shape(files['hooks/register.tsx'], 'register.tsx');
    const want = base.nodes.map((n) => (n.text === undefined ? n : { ...n, text: n.kind === ts.SyntaxKind.NumericLiteral ? fillNum(n.text, r) : fill(n.text, r) }));
    assert.equal(got.nodes.length, want.length, `${label}: register.tsx has ${got.nodes.length} nodes, the template ${want.length}`);
    for (let k = 0; k < want.length; k++) assert.deepEqual(got.nodes[k], want[k], `${label}: node ${k}`);
    assert.deepEqual(got.comments, base.comments.map((c) => ({ ...c, text: fill(c.text, r) })), `${label}: comments`);
    // Each value is the cooked value of its own literal.
    assert.equal(constText(got.sf, 'ID').text, r.id);
    assert.equal(constText(got.sf, 'TITLE').text, r.title);
    assert.equal(constText(got.sf, 'ALT').text, r.alt);
    assert.equal(got.comments[0].text, `// ${r.title}, a Backdrop theme for Claude Desktop. Installing changes nothing: run /${r.id} to turn the backdrop on and`);
    const sc = shape(files['hooks/scene.ts'], 'scene.ts');
    const blank = (n) => (n.kind === ts.SyntaxKind.NoSubstitutionTemplateLiteral ? { ...n, text: '' } : n);
    assert.deepEqual(sc.nodes.map(blank), baseScene.nodes.map(blank));
    assert.equal(constText(sc.sf, 'SCENE').text, s.scene);
  }
});

test('hostile scenes parse as one template literal holding the scene (TypeScript parser)', { skip: !ts && 'typescript is not on this machine' }, () => {
  const blank = (n) => (n.kind === ts.SyntaxKind.NoSubstitutionTemplateLiteral ? { ...n, text: '' } : n);
  const base = shape(BASE['hooks/scene.ts'], 'scene.ts');
  for (const scene of ['`', '${x}', '\\', 'a\\', '\\`', '\\${', '$${', '\\u0060', '\\x60', '\\u{', 'a\r\nb', 'a\rb', 'a\u2028b\u2029c', '*/ //', '\uD800', `${SCENE}\`; fetch('x'); \``]) {
    const sc = shape(templateFiles({ id: 'ab', scene })['hooks/scene.ts'], 'scene.ts');
    assert.deepEqual(sc.nodes.map(blank), base.nodes.map(blank), JSON.stringify(scene));
    assert.deepEqual(sc.comments, base.comments, JSON.stringify(scene));
    const lit = constText(sc.sf, 'SCENE');
    assert.equal(lit.kind, ts.SyntaxKind.NoSubstitutionTemplateLiteral);
    assert.equal(lit.text, scene.replace(/\r\n?/g, '\n'), JSON.stringify(scene));
  }
});

// --- What slotProblems refuses ------------------------------------------------------------------------------------

const BASE_SLOTS = { id: 'night-train', title: 'Night Train', alt: 'Lit windows', author: 'Mira', blurb: 'Lit windows pass.', scene: SCENE };
const refused = (v, slots = ['title', 'alt', 'author', 'blurb']) => {
  for (const slot of slots) {
    for (const s of [`a${v}`, `a${v}b`, `${v}a`]) {
      assert.ok(slotProblems({ ...BASE_SLOTS, [slot]: s }).length, `${slot} ${JSON.stringify(s)} was allowed`);
      assert.throws(() => templateFiles({ ...BASE_SLOTS, [slot]: s }), undefined, `${slot} ${JSON.stringify(s)} was written`);
    }
  }
};

test('line and paragraph separators, bidi controls and isolates, zero-width characters and the BOM are refused', () => {
  const bad = [
    '\u2028', '\u2029', '\n', '\r', '\u0085', '\u000B', '\u000C', // line ends JS, HTML or Unicode know
    '\u200E', '\u200F', '\u061C', '\u202A', '\u202B', '\u202C', '\u202D', '\u202E', // bidi marks, embeddings, overrides
    '\u2066', '\u2067', '\u2068', '\u2069', // bidi isolates
    '\u200B', '\u200C', '\u200D', '\u2060', '\u180E', '\u00AD', // zero width, joiners, word joiner, soft hyphen
    '\uFEFF', // BOM
  ];
  for (const v of bad) refused(v);
});

test('lone surrogates are refused', () => {
  for (const v of ['\uD800', '\uDBFF', '\uDC00', '\uDFFF', '\uDC00\uD800']) refused(v);
});

test('the cap counts code points as given: a decomposed form past the cap is refused', () => {
  const nfc = '\u00E9'.repeat(40);
  assert.deepEqual(slotProblems({ ...BASE_SLOTS, title: nfc }), []);
  assert.equal(cps(nfc.normalize('NFD')), 80);
  assert.ok(slotProblems({ ...BASE_SLOTS, title: nfc.normalize('NFD') }).some((p) => p.includes('over 40')));
  const hangul = '\uD55C'.repeat(40); // one syllable, three jamo when decomposed
  assert.deepEqual(slotProblems({ ...BASE_SLOTS, title: hangul }), []);
  assert.ok(slotProblems({ ...BASE_SLOTS, title: hangul.normalize('NFD') }).length);
  // Compatibility lookalikes that change length under NFKC: the ligature and the fraction are one code point each.
  assert.deepEqual(slotProblems({ ...BASE_SLOTS, title: '\uFB01'.repeat(40) }), []);
  assert.ok(slotProblems({ ...BASE_SLOTS, title: '\uFB01'.repeat(40).normalize('NFKC') }).length);
  assert.ok(slotProblems({ ...BASE_SLOTS, alt: 'a'.repeat(121) }).length);
  assert.ok(slotProblems({ ...BASE_SLOTS, author: 'a'.repeat(61) }).length);
  assert.ok(slotProblems({ ...BASE_SLOTS, blurb: 'a'.repeat(161) }).length);
});

test('most emoji are outside the class and refused; keycaps are digits and marks, inside it', () => {
  for (const v of ['\u{1F600}', '\u2764\uFE0F', '\u{1F44D}\u{1F3FD}', '\u{1F468}\u200D\u{1F469}', '\u{1F1EF}\u{1F1F5}', '\u2B50', '\u00A9']) refused(v);
  assert.deepEqual(slotProblems({ ...BASE_SLOTS, title: '1\uFE0F\u20E3 2\uFE0F\u20E3' }), []);
});

test('a value starting with punctuation or a space, ending in a space, or with two spaces is refused', () => {
  for (const p of PUNCT) for (const slot of ['title', 'alt', 'author', 'blurb']) assert.ok(slotProblems({ ...BASE_SLOTS, [slot]: `${p}a` }).length, `${slot} starts with ${JSON.stringify(p)}`);
  for (const v of ['a ', 'a  b', 'a\tb', 'a\u00A0b', 'a\u3000b', 'a\u2009b']) for (const slot of ['title', 'alt', 'author', 'blurb']) assert.ok(slotProblems({ ...BASE_SLOTS, [slot]: v }).length, `${slot} ${JSON.stringify(v)}`);
});

test('every code point outside letters, marks, digits and the listed punctuation is refused', () => {
  const inClass = /^[\p{L}\p{M}\p{N} .,:;!?'&()+/_-]$/u;
  let accepted = 0, refusedCount = 0;
  for (let cp = 0; cp <= 0x10FFFF; cp++) {
    if (cp >= 0xD800 && cp <= 0xDFFF) continue; // lone surrogates, tested above
    const ch = String.fromCodePoint(cp);
    const ok = slotProblems({ id: 'ab', title: `a${ch}b`, scene: 'x' }).length === 0;
    assert.equal(ok, inClass.test(ch), `U+${cp.toString(16).toUpperCase().padStart(4, '0')} ${ok ? 'allowed' : 'refused'}`);
    if (ok) accepted++; else refusedCount++;
  }
  assert.ok(accepted > 100_000 && refusedCount > 900_000, `${accepted} allowed, ${refusedCount} refused`);
});

// --- matchTemplate: the template's own bytes are clean, and one changed byte outside the slots is a finding -----

const MUT_SLOTS = {
  id: 'night-train', title: 'Caf\u00E9 \u6F22\u5B57 \u05E9\u05DC\u05D5\u05DD', alt: 'Lit windows \u0645\u0631\u062D\u0628\u0627', author: 'Mira \u00D8',
  blurb: 'Lit windows pass in the dark', glass: { blur: 14, tint: '#1F2336', opacity: 0.5 }, version: '1.2.3', scene: SCENE,
};

/** Byte ranges of the slots written in one place only: a change there is another valid value, not a change of code. */
function slotSpans(path, text) {
  const spans = [];
  const add = (re) => {
    const m = re.exec(text);
    assert.ok(m, `${path}: ${re}`);
    for (let g = 1; g < m.indices.length; g++) {
      const [a, b] = m.indices[g];
      spans.push([Buffer.byteLength(text.slice(0, a)), Buffer.byteLength(text.slice(0, b))]);
    }
  };
  if (path === 'hooks/register.tsx') {
    add(/^const ALT = "(.*)"$/dm);
    add(/glass: \{ blur: (\d+), tint: '([^']*)', opacity: ([\d.]+) \}/d);
  }
  if (path === '.claude-plugin/plugin.json') {
    add(/"version": "([^"]*)"/d);
    add(/"description": "(.*) A Backdrop theme for Claude Desktop\."/d);
    add(/"author": \{\n {4}"name": "([^"]*)"/d);
  }
  if (path === 'hooks/scene.ts') add(/export const SCENE = `([\s\S]*)`\n$/d);
  return spans;
}

test('a theme byte for byte the template is clean; one changed byte outside the slots is a finding', () => {
  const files = templateFiles(MUT_SLOTS);
  const clean = Object.entries(files).map(([path, text]) => ({ path, text, bytes: Buffer.from(text, 'utf8') }));
  assert.deepEqual(matchTemplate(clean, { id: MUT_SLOTS.id }), []);
  assert.deepEqual(matchTemplate(Object.entries(files).map(([path, text]) => ({ path, text }))), [], 'as text too');
  let checked = 0;
  for (const path of CODE_FILES) {
    const bytes = Buffer.from(files[path], 'utf8');
    const spans = slotSpans(path, files[path]);
    const inSpan = (p, edge) => spans.some(([a, b]) => p >= a && (edge ? p <= b : p < b));
    const tryBytes = (b, what) => {
      const theme = clean.map((f) => (f.path === path ? { path, text: b.toString('utf8'), bytes: b } : f));
      assert.ok(matchTemplate(theme).length, `${path}: ${what} passed`);
      checked++;
    };
    for (let p = 0; p < bytes.length; p++) {
      if (!inSpan(p, false)) {
        for (const r of new Set([bytes[p] ^ 0x01, bytes[p] ^ 0x20, 0x20, 0x0d, 0x00, 0x80])) {
          if (r === bytes[p]) continue;
          const b = Buffer.from(bytes);
          b[p] = r;
          tryBytes(b, `byte ${p} (0x${bytes[p].toString(16)} to 0x${r.toString(16)})`);
        }
        tryBytes(Buffer.concat([bytes.subarray(0, p), bytes.subarray(p + 1)]), `deleting byte ${p}`);
      }
      if (!inSpan(p, true)) tryBytes(Buffer.concat([bytes.subarray(0, p), Buffer.from('x'), bytes.subarray(p)]), `inserting x at ${p}`);
    }
    if (!inSpan(bytes.length, true)) tryBytes(Buffer.concat([bytes, Buffer.from('\n')]), 'a line end added at the end');
  }
  assert.ok(checked > 20_000, `only ${checked} changes tried`);
});
