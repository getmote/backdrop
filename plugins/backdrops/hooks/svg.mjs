// The scene check. A theme's scene is an SVG that Claude Desktop draws behind the session window. It may draw and
// nothing else: no script, no handlers, no HTML, and nothing loaded from outside the string, since a request from
// the scene tells whoever runs the server the user's address and when they work. This reads the SVG with a small,
// strict tokenizer and checks it against an allowlist. It never rewrites a scene: a finding means the creator
// changes it. Claude Desktop runs a check of its own and leaves out the whole scene, without a word, when one thing is
// off its list: no pictures (<image>, data: addresses), no feTile, feImage or lighting filters, only some CSS functions
// and at-rules, and limits on nesting, filters and links. Everything it refuses is a finding here (read from Claude
// Desktop 19.39161, December 2026). It is strict about form too (quoted attributes, closed tags, no raw < in values or styles), so an XML
// parser and an HTML parser cannot read the same scene two ways.

/** Claude Desktop's limit for <Svg source>, in characters (MAX_SCENE in the site's src/themeExport/build.ts). */
export const MAX_SCENE = 131_072;

const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';

// Drawing, structure, paint, gradients, patterns, clips, masks, filter primitives, text, style, and SMIL animation.
// Names are compared exactly, as SVG spells them.
export const ELEMENTS = new Set([
  'svg', 'g', 'defs', 'symbol', 'use', 'title', 'desc', 'metadata', 'style',
  'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon',
  'text', 'tspan', 'textPath',
  'linearGradient', 'radialGradient', 'stop', 'pattern', 'marker', 'clipPath', 'mask',
  'filter', 'feBlend', 'feColorMatrix', 'feComponentTransfer', 'feComposite', 'feConvolveMatrix', 'feDisplacementMap',
  'feDropShadow', 'feFlood', 'feFuncA', 'feFuncB', 'feFuncG', 'feFuncR', 'feGaussianBlur', 'feMerge', 'feMergeNode',
  'feMorphology', 'feOffset', 'feTurbulence',
  'animate', 'animateTransform', 'animateMotion', 'set', 'mpath',
]);
// SVG drawing elements Claude Desktop does not draw: one of them and it leaves out the whole scene.
const UNDRAWN = new Set(['image', 'feImage', 'feTile', 'feDiffuseLighting', 'feSpecularLighting', 'feDistantLight', 'fePointLight', 'feSpotLight', 'view', 'switch']);
const SMIL = new Set(['animate', 'animateTransform', 'animateMotion', 'set']);
// HTML integration points: inside them an HTML parser reads tags as HTML, where XML reads them as SVG.
const TEXT_ONLY = new Set(['title', 'desc', 'metadata']);
const WHY = {
  script: 'runs code',
  foreignObject: 'holds HTML',
  a: 'is a link',
  iframe: 'loads a page', object: 'loads a page', embed: 'loads a page',
  audio: 'loads sound', video: 'loads video',
};
// Prefixed attributes a scene may use. xml:base is left out on purpose: it turns #id into an outside address.
const PREFIXED = new Set(['xlink:href', 'xml:space', 'xml:lang']);
const NAMED = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const ID_REF = /^#[A-Za-z_][\w.-]*$/;
// The CSS functions and at-rules Claude Desktop draws.
const FUNCTIONS = new Set(('url alpha color color-mix contrast-color hsl hsla hwb lab lch light-dark oklab oklch rgb rgba '
  + 'abs acos asin atan atan2 calc clamp cos exp fit-content hypot log max min minmax mod pow rem repeat round sign sin sqrt tan '
  + 'env if var media selector style supports circle ellipse inset path polygon ray rect shape xywh '
  + 'conic-gradient linear-gradient radial-gradient repeating-conic-gradient repeating-linear-gradient repeating-radial-gradient '
  + 'matrix matrix3d perspective rotate rotate3d rotatex rotatey rotatez scale scale3d scalex scaley scalez skew skewx skewy '
  + 'translate translate3d translatex translatey translatez cubic-bezier linear steps '
  + 'blur brightness contrast drop-shadow grayscale hue-rotate invert opacity saturate sepia '
  + 'counter counters dir has is lang not nth-child nth-last-child nth-last-of-type nth-of-type where').split(' '));
const AT_RULES = new Set(['keyframes', '-webkit-keyframes', 'charset', 'container', 'counter-style', 'layer', 'media', 'page', 'property', 'scope', 'starting-style', 'supports', 'view-transition']);
const BAD_CHAR = /[\x00-\x08\x0B\x0C\x0E-\x1F￾￿]/;

const short = (s, n = 60) => {
  const one = String(s).replace(/\s+/g, ' ').trim();
  return one.length > n ? `${one.slice(0, n)}...` : one;
};

const xmlChar = (cp) => cp === 0x9 || cp === 0xA || cp === 0xD || (cp >= 0x20 && cp <= 0xD7FF)
  || (cp >= 0xE000 && cp <= 0xFFFD) || (cp >= 0x10000 && cp <= 0x10FFFF);

/**
 * Decodes XML character references (&#...;, &#x...;) and the five named ones. Any other named entity, or a & that
 * does not start a full reference with its ;, is a finding: HTML would read some of those where XML would not.
 */
export function decodeXml(s, add) {
  if (!s.includes('&')) return s;
  return s.replace(/&(?:#x([0-9A-Fa-f]{1,6});|#([0-9]{1,7});|([A-Za-z][A-Za-z0-9]*);)?/g, (m, hex, dec, name) => {
    if (hex || dec) {
      const cp = parseInt(hex ?? dec, hex ? 16 : 10);
      if (!xmlChar(cp)) { add(`has the character reference ${m}, which XML does not allow`); return ''; }
      return String.fromCodePoint(cp);
    }
    if (name) {
      if (Object.hasOwn(NAMED, name)) return NAMED[name];
      add(`uses the entity &${name};, which is not one of XML's five (&lt; &gt; &amp; &quot; &apos;)`);
      return '';
    }
    add('has a & that does not start a character reference; write it as &amp;');
    return '';
  });
}

/** CSS escapes decoded: a backslash and 1 to 6 hex digits (and one space after), or a backslash and any character. */
export function decodeCss(s) {
  return s.replace(/\\(?:([0-9A-Fa-f]{1,6})(?:\r\n|[ \t\n\r\f])?|(\r\n|[\n\r\f])|([\s\S])|$)/g, (m, hex, nl, ch) => {
    if (hex) {
      const cp = parseInt(hex, 16);
      return cp === 0 || cp > 0x10FFFF || (cp >= 0xD800 && cp <= 0xDFFF) ? '�' : String.fromCodePoint(cp);
    }
    if (nl) return '';
    return ch ?? '�';
  });
}

const URL_FN = /(?<![\w-])url\s*\(/g;
const URL_ARG = /\s*(?:"(#[a-z_][\w.-]*)"|'(#[a-z_][\w.-]*)'|(#[a-z_][\w.-]*))\s*\)/y;
const CSS_BANNED = [
  [/@import\b/, '@import'],
  [/@font-face\b/, '@font-face'],
  [/@namespace\b/, '@namespace'],
  [/(?<![\w-])expression\s*\(/, 'expression()'],
  [/-moz-binding/, '-moz-binding'],
  [/(?<![\w-])behavior\s*:/, 'behavior:'],
  [/image-set\s*\(/, 'image-set()'],
  [/(?<![\w-])image\s*\(/, 'image()'],
  [/(?<![\w-])src\s*\(/, 'src()'],
];

function cssView(view, where, add, { addresses }) {
  const t = view.toLowerCase();
  for (const m of t.matchAll(URL_FN)) {
    URL_ARG.lastIndex = m.index + m[0].length;
    if (!URL_ARG.test(t)) {
      const arg = view.slice(m.index + m[0].length).split(')')[0];
      add(`${where} has url(${short(arg, 50)}), which points outside the scene; url() may only name an element in it, like url(#glow)`);
    }
  }
  for (const [re, what] of CSS_BANNED) if (re.test(t)) add(`${where} uses ${what}, which a scene may not use`);
  for (const m of t.matchAll(/([^\s()[\]{}<>;:,.'"`=+*/!@#$%^&|~?]*)\(/g)) {
    if (m[1] && !FUNCTIONS.has(m[1]) && !CSS_BANNED.some(([re]) => re.test(`${m[1]}(`))) add(`${where} uses ${short(m[1], 30)}(), which Claude Desktop does not draw`);
  }
  for (const m of t.matchAll(/@([^\s{};("'/]*)/g)) {
    if (!AT_RULES.has(m[1]) && !['import', 'font-face', 'namespace'].includes(m[1])) add(`${where} uses @${short(m[1], 30)}, which Claude Desktop does not draw`);
  }
  if (/prefers-color-scheme/.test(t.replace(/\(\s*prefers-color-scheme(?:\s*:\s*(?:dark|light))?\s*\)/g, ''))) add(`${where} asks for prefers-color-scheme in a way Claude Desktop does not draw; write (prefers-color-scheme:dark) or (prefers-color-scheme:light)`);
  if (t.replace(/[\s\x00-\x1F]+/g, '').includes('data:')) add(`${where} holds a data: address; Claude Desktop leaves out a whole scene that has one`);
  if (t.replace(/[\s\x00-\x1F]+/g, '').includes('javascript:')) add(`${where} has a javascript: address, which a scene may not use`);
  if (addresses && t.includes('://')) add(`${where} names an outside address (://), which a scene may not use`);
}

/**
 * Checks CSS text (a <style> body, a style attribute or any attribute value). Read twice: as written and with
 * comments taken out, both after CSS escapes are decoded, so neither a comment nor an escape hides a url().
 */
export function checkCss(css, where, add) {
  if (css.includes('\\')) add(`${where} has a backslash, which Claude Desktop does not draw`);
  cssView(decodeCss(css), where, add, { addresses: false });
  cssView(decodeCss(css.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, '')), where, add, { addresses: true });
}

const NAME = /[A-Za-z_][\w.:-]*/y;
const ATTR = /\s+([A-Za-z_:][\w.:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;
const TAG_END = /\s*(\/?)>/y;
const CLOSE = /<\/([A-Za-z_][\w.:-]*)\s*>/y;

function checkAttrs(el, attrs, add) {
  for (const [raw, rawVal] of attrs) {
    const lname = raw.toLowerCase();
    const prefix = lname.includes(':') ? lname.slice(0, lname.indexOf(':')) : '';
    const local = prefix ? lname.slice(prefix.length + 1) : lname;
    const where = `<${el} ${raw}>`;
    if (rawVal.includes('<')) add(`${where} has a raw < in its value; write it as &lt;`);
    const val = decodeXml(rawVal, (f) => add(`${where} ${f}`));
    if (lname === 'xmlns') {
      if (val !== SVG_NS) add(`${where} declares the namespace ${short(val)}; a scene uses only ${SVG_NS}`);
      continue;
    }
    if (prefix === 'xmlns') {
      if (lname !== 'xmlns:xlink' || val !== XLINK_NS) add(`${where} declares a namespace; a scene uses only SVG and xlink (${XLINK_NS})`);
      continue;
    }
    if (lname === 'xml:base') { add(`${where} sets a base address, which a scene may not use`); continue; }
    if (prefix && !PREFIXED.has(lname)) add(`${where} is a prefixed attribute; a scene uses plain SVG attributes, xlink:href and xml:space`);
    if (local.startsWith('on')) add(`${where} is an event handler, which a scene may not use`);
    if (local === 'href' || local === 'src' || local === 'srcset') {
      if (local !== 'href' || !ID_REF.test(val)) add(`${where}="${short(val, 40)}" points outside the scene; it may only name an element in it, like #glow`);
      continue;
    }
    if (SMIL.has(el)) {
      if (local === 'attributename') {
        const target = val.trim().toLowerCase();
        const tlocal = target.includes(':') ? target.slice(target.indexOf(':') + 1) : target;
        if (tlocal === 'href' || tlocal === 'style' || tlocal === 'src' || tlocal === 'base' || tlocal.startsWith('on')) {
          add(`<${el}> animates ${short(val, 30)}, which a scene may not change`);
        }
      }
    }
    checkCss(val, where, add);
  }
}

const count = (s, re) => (s.match(re) ?? []).length;
/** Claude Desktop's limits. Counted on the whole text, words in comments included, as it counts them. */
function checkLimits(text, depth, add) {
  let brackets = 0, open = 0;
  // A bracket a quote or a reference hides still counts as open: more than Claude counts, never less.
  for (const m of text.matchAll(/[([{]|[)\]}]|&#0*(?:40|91|123);?|&#x0*(?:28|5b|7b);?|&l(?:par|sqb|brack|cub|brace);/gi)) {
    if (/^[)\]}]/.test(m[0])) open = Math.max(0, open - 1);
    else brackets = Math.max(brackets, ++open);
  }
  const paints = count(text, /[<:](?:pattern|mask|clipPath|marker)\b/gi);
  const links = Math.min(count(text, /\bid\s*=/gi), count(text, /[<:](?:use|feImage)\b/gi) + paints);
  const names = new Set(text.match(/--[^ \t\n\r\f:,()]*/g)).size + count(text, /\\|&#|attr\(/gi);
  for (const [what, is, most] of [
    ['elements nested in one another', depth, 128],
    ['brackets nested in one another', brackets, 128],
    ['patterns, masks, clips and markers', paints, 256],
    ['links (uses, patterns, masks, clips, markers) times the deepest nesting', links * depth, 4096],
    ['CSS variables and references times the deepest brackets', names * brackets, 2048],
    ['filter primitives', count(text, /[<:]fe/gi), 512],
  ]) if (is > most) add(`has ${is} ${what}; Claude Desktop draws at most ${most}`);
}

/** Findings for one SVG scene (plain text, after any JS escapes are undone). Empty when it only draws. */
export function checkSvg(text) {
  const out = new Set();
  const add = (f) => out.add(f);
  if (typeof text !== 'string') return ['the scene is not text'];
  if (text.length > MAX_SCENE) add(`the scene is ${text.length} characters; Claude Desktop draws at most ${MAX_SCENE}`);
  if (BAD_CHAR.test(text)) add('the scene holds a control character, which XML does not allow');
  const n = text.length;
  let i = text.charCodeAt(0) === 0xFEFF ? 1 : 0;
  const decl = /<\?xml(?:\s[^<>?]*)?\?>/y;
  decl.lastIndex = i;
  if (decl.test(text)) i = decl.lastIndex;
  const stack = [];
  let rooted = false, closed = false, style = null, depth = 0;
  const top = () => stack[stack.length - 1];
  const textRun = (chunk) => {
    if (chunk.includes(']]>')) add('has ]]> outside a CDATA section');
    if (!stack.length) {
      if (/\S/.test(chunk)) add(rooted ? 'has text after the root <svg> closes' : 'has text before the root <svg>');
      return;
    }
    const s = decodeXml(chunk, add);
    if (style !== null) style += s;
  };
  scan: while (i < n) {
    const lt = text.indexOf('<', i);
    if (lt < 0) { textRun(text.slice(i)); break; }
    if (lt > i) textRun(text.slice(i, lt));
    i = lt;
    if (text.startsWith('<!--', i)) {
      if (top() === 'style') add('has a comment (<!--) inside <style>; use /* */ in CSS');
      const end = text.indexOf('-->', i + 4);
      if (end < 0) { add('has a comment that does not close'); break; }
      const body = text.slice(i + 4, end);
      if (/--|[<>]/.test(body) || body.endsWith('-')) add('has a comment with <, > or -- in it; keep comments to plain words');
      i = end + 3;
      continue;
    }
    if (text.startsWith('<![CDATA[', i)) {
      const end = text.indexOf(']]>', i + 9);
      if (end < 0) { add('has a CDATA section that does not close'); break; }
      const body = text.slice(i + 9, end);
      if (top() !== 'style') add('has a CDATA section outside <style>');
      else if (body.includes('<')) add('has a < inside <style>; CSS never needs one');
      else style += body;
      i = end + 3;
      continue;
    }
    if (text.startsWith('<!', i)) {
      const head = text.slice(i, i + 12).toUpperCase();
      if (head.startsWith('<!DOCTYPE')) add('has a DOCTYPE, which a scene may not use');
      else if (head.startsWith('<!ENTITY')) add('declares an entity (<!ENTITY), which a scene may not use');
      else add(`has a declaration (${short(text.slice(i, i + 12), 12)}), which a scene may not use`);
      break;
    }
    if (text.startsWith('<?', i)) {
      add('has a processing instruction (<?...?>); only a leading <?xml ...?> is allowed');
      const end = text.indexOf('?>', i + 2);
      if (end < 0) break;
      i = end + 2;
      continue;
    }
    if (text.startsWith('</', i)) {
      CLOSE.lastIndex = i;
      const m = CLOSE.exec(text);
      if (!m) { add('has a closing tag that is not well formed'); break; }
      const open = stack.pop();
      if (open !== m[1]) { add(`closes </${short(m[1], 30)}> where ${open ? `<${open}>` : 'nothing'} is open`); break; }
      if (open === 'style') { checkCss(style, '<style>', add); style = null; }
      if (!stack.length) closed = true;
      i = CLOSE.lastIndex;
      continue;
    }
    NAME.lastIndex = i + 1;
    const nm = NAME.exec(text);
    if (!nm || NAME.lastIndex - nm[0].length !== i + 1) { add('has a < that does not open a tag; write it as &lt;'); i++; continue; }
    const el = nm[0];
    if (top() === 'style') add(`has markup (<${short(el, 30)}>) inside <style>`);
    // An HTML parser reads markup inside these as HTML, so they hold text only.
    if (TEXT_ONLY.has(top())) add(`has markup (<${short(el, 30)}>) inside <${top()}>, which holds text only`);
    if (closed) add('has markup after the root <svg> closes');
    if (!rooted) { rooted = true; if (el !== 'svg') add(`starts with <${short(el, 30)}>; a scene is one <svg>`); }
    if (!ELEMENTS.has(el)) add(`uses <${short(el, 30)}>${UNDRAWN.has(el) ? ', and Claude Desktop leaves out a whole scene that does' : WHY[el] ? `, which ${WHY[el]}` : ''}; a scene may only use SVG drawing elements`);
    let j = NAME.lastIndex;
    const attrs = [], seen = new Set();
    let selfClose = false;
    for (;;) {
      TAG_END.lastIndex = j;
      const end = TAG_END.exec(text);
      if (end) { selfClose = end[1] === '/'; j = TAG_END.lastIndex; break; }
      ATTR.lastIndex = j;
      const a = ATTR.exec(text);
      if (!a) { add(`has a <${short(el, 30)}> tag that is not well formed (attributes are name="value", each once)`); break scan; }
      const key = a[1].toLowerCase();
      if (seen.has(key)) add(`<${el}> repeats ${a[1]}`);
      seen.add(key);
      attrs.push([a[1], a[2] ?? a[3]]);
      j = ATTR.lastIndex;
    }
    if (el === 'style') {
      const type = attrs.find(([k]) => k.toLowerCase() === 'type');
      if (type && type[1].trim().toLowerCase() !== 'text/css') add('<style> must be CSS (type="text/css" or no type)');
    }
    checkAttrs(el, attrs, add);
    depth = Math.max(depth, stack.length + 1);
    if (!selfClose) {
      stack.push(el);
      if (el === 'style') style = '';
    } else if (!stack.length) closed = true;
    i = j;
  }
  if (style !== null) checkCss(style, '<style>', add); // a <style> left open at the end is still read
  checkLimits(text, depth, add);
  if (!rooted) add('has no <svg> root');
  else if (stack.length) add(`<${stack[stack.length - 1]}> does not close`);
  return [...out];
}
