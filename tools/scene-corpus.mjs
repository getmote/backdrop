// The scene corpus for tools/scene-render-check.py: scenes checkSvg accepts, which the browser check renders and
// expects to make no request and run no script, and controls checkSvg refuses, which the browser check must catch.
//
//   node tools/scene-corpus.mjs     prints { scenes: [{ name, svg }], controls: [{ name, svg, expect }] } as JSON
//
// Scenes: the Backdrops plugin's baked scenes, the template's scene (from ../backdrop-theme-template when it is next
// to this repo, and the parity fixture's), and generated variants that use every element checkSvg allows and a
// wide set of attributes, with benign values. scripts/scene-corpus.test.mjs keeps the corpus honest under npm test.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { checkSvg, ELEMENTS } from '../scripts/svg.mjs';
import { unliteral } from '../scripts/template.mjs';
import { png } from '../scripts/testkit.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const TEMPLATE_REPO = process.env.BACKDROP_TEMPLATE ?? join(ROOT, '..', 'backdrop-theme-template');

/** The address the browser check serves documents from. Controls point at it, so a leak is caught, never sent. */
export const ORIGIN = 'http://scene.test';

const NS = 'xmlns="http://www.w3.org/2000/svg"';
const XL = 'xmlns:xlink="http://www.w3.org/1999/xlink"';
const svg = (body, attrs = '') => `<svg ${NS} ${XL} viewBox="0 0 160 100"${attrs ? ` ${attrs}` : ''}>${body}</svg>`;

// Tiny pictures held in the scene, one per allowed type.
const PICS = {
  png: png(2, 2),
  gif: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  webp: 'data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA',
  jpeg: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=',
};

// Presentation attributes with benign values, every paint server and resource named by url(#id).
const PAINT = 'fill="url(#lg)" fill-opacity="0.8" fill-rule="evenodd" stroke="url(#rg)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="bevel" stroke-dasharray="2 1" stroke-dashoffset="1" stroke-miterlimit="4" stroke-opacity="0.5" opacity="0.9" visibility="visible" display="inline" color="#ABC" transform="translate(1 2) rotate(3) scale(1.01) skewX(1)" transform-origin="center" transform-box="fill-box" vector-effect="non-scaling-stroke" shape-rendering="crispEdges" paint-order="stroke" pathLength="100" marker-start="url(#mk)" marker-mid="url(#mk)" marker-end="url(#mk)" mix-blend-mode="screen" isolation="isolate" pointer-events="none" clip-rule="nonzero" image-rendering="pixelated" color-interpolation="sRGB" class="a b" id';

let ids = 0;
const p = () => `${PAINT}="e${ids++}"`;

const DEFS = `<defs>
<linearGradient id="lg" x1="0" y1="0" x2="1" y2="1" gradientUnits="objectBoundingBox" gradientTransform="rotate(10)" spreadMethod="reflect"><stop offset="0" stop-color="#000" stop-opacity="1"/><stop offset="1" style="stop-color:#fff"/></linearGradient>
<linearGradient id="lg2" href="#lg" x2="0.5"/>
<linearGradient id="lg3" xlink:href="#lg" y2="0.5"/>
<radialGradient id="rg" cx="0.5" cy="0.5" r="0.5" fx="0.4" fy="0.4" fr="0.1" gradientUnits="objectBoundingBox" spreadMethod="pad"><stop offset="0%" stop-color="#F2F2EE"/><stop offset="100%" stop-color="#050505"/></radialGradient>
<pattern id="pt" x="0" y="0" width="4" height="4" patternUnits="userSpaceOnUse" patternContentUnits="userSpaceOnUse" patternTransform="rotate(45)" viewBox="0 0 4 4" preserveAspectRatio="none"><rect width="2" height="2" fill="#D4FF3A"/></pattern>
<pattern id="pt2" href="#pt" width="8" height="8"/>
<marker id="mk" viewBox="0 0 4 4" refX="2" refY="2" markerWidth="4" markerHeight="4" markerUnits="strokeWidth" orient="auto-start-reverse"><circle cx="2" cy="2" r="1"/></marker>
<clipPath id="cp" clipPathUnits="userSpaceOnUse"><rect width="150" height="90" rx="4"/></clipPath>
<mask id="mm" maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse" x="0" y="0" width="160" height="100" mask-type="luminance"><rect width="160" height="100" fill="url(#rg)"/></mask>
<symbol id="sym" viewBox="0 0 10 10" preserveAspectRatio="xMidYMid meet"><circle cx="5" cy="5" r="4"/></symbol>
<path id="track" d="M10 10 C 40 0, 60 20, 90 10 S 150 0, 150 50"/>
<circle id="dot" cx="3" cy="3" r="2" fill="#D4FF3A"/>
</defs>`;

const SHAPES = `<g ${p()} clip-path="url(#cp)" mask="url(#mm)" filter="url(#f0)">
<path ${p()} d="M0 0 L10 10 H20 V30 Q 40 40 50 30 T 70 30 A 5 5 0 0 1 80 40 Z"/>
<rect ${p()} x="1" y="2" width="30" height="20" rx="2" ry="3"/>
<circle ${p()} cx="50" cy="50" r="10"/>
<ellipse ${p()} cx="70" cy="50" rx="10" ry="5"/>
<line ${p()} x1="0" y1="0" x2="160" y2="100"/>
<polyline ${p()} points="0,0 10,10 20,0"/>
<polygon ${p()} points="30,30 40,40 50,30"/><rect width="5" height="5" fill="url(#pt2)"/><rect width="5" height="5" fill="url(#lg2)" stroke="url(#lg3)"/>
<use href="#sym" x="100" y="10" width="20" height="20"/>
<use xlink:href="#dot" x="5" y="5"/>
</g>`;

const TEXT = `<text x="10" y="80" font-family="Archivo, sans-serif" font-size="12" font-weight="500" font-style="italic" letter-spacing="1" word-spacing="2" text-anchor="start" dominant-baseline="middle" text-decoration="underline" writing-mode="horizontal-tb" textLength="100" lengthAdjust="spacingAndGlyphs" xml:space="preserve" xml:lang="en">Sea &amp; sky &lt;3 &#x41;&#66; &quot;q&quot; &apos;a&apos;<tspan dx="2" dy="1" rotate="5" fill="#D4FF3A" baseline-shift="super">tide</tspan></text>
<text font-size="8"><textPath href="#track" startOffset="10%" method="align" spacing="auto">along the path</textPath><textPath xlink:href="#track" side="left">and back</textPath></text>`;

// Every filter primitive, each in its own filter so the chain stays legal.
const FILTERS = `<defs>
<filter id="f0" x="-10%" y="-10%" width="120%" height="120%" filterUnits="objectBoundingBox" primitiveUnits="userSpaceOnUse" color-interpolation-filters="sRGB">
<feTurbulence type="fractalNoise" baseFrequency="0.01 0.04" numOctaves="3" seed="7" stitchTiles="stitch" result="t"/>
<feColorMatrix in="t" type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 1 0" result="c"/>
<feColorMatrix in="c" type="saturate" values="0.5"/>
<feColorMatrix type="hueRotate" values="30"/>
<feColorMatrix type="luminanceToAlpha"/>
<feComponentTransfer><feFuncR type="discrete" tableValues="0 .5 1"/><feFuncG type="table" tableValues="0 1"/><feFuncB type="linear" slope="1.2" intercept="0.1"/><feFuncA type="gamma" amplitude="1" exponent="2" offset="0"/></feComponentTransfer>
<feGaussianBlur stdDeviation="2" edgeMode="duplicate" result="b"/>
<feOffset dx="1" dy="2" result="o"/>
<feBlend in="SourceGraphic" in2="o" mode="multiply" result="bl"/>
<feComposite in="bl" in2="SourceAlpha" operator="arithmetic" k1="0" k2="1" k3="0.5" k4="0" result="cm"/>
<feComposite in="cm" in2="SourceGraphic" operator="in"/>
<feMorphology operator="dilate" radius="1"/>
<feConvolveMatrix order="3" kernelMatrix="0 1 0 1 -4 1 0 1 0" divisor="1" bias="0" targetX="1" targetY="1" edgeMode="none" preserveAlpha="true"/>
<feDisplacementMap in="SourceGraphic" in2="t" scale="4" xChannelSelector="R" yChannelSelector="G"/>
<feDropShadow dx="1" dy="1" stdDeviation="1" flood-color="#000" flood-opacity="0.5"/>
<feTile/>
</filter>
<filter id="f1"><feFlood flood-color="#D4FF3A" flood-opacity="0.3" result="fl"/><feMerge><feMergeNode in="fl"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
<filter id="f2"><feDiffuseLighting surfaceScale="2" diffuseConstant="1" kernelUnitLength="1" lighting-color="#fff"><feDistantLight azimuth="45" elevation="30"/></feDiffuseLighting></filter>
<filter id="f3"><feSpecularLighting surfaceScale="2" specularConstant="1" specularExponent="20" lighting-color="#fff"><fePointLight x="10" y="10" z="20"/></feSpecularLighting></filter>
<filter id="f4"><feSpecularLighting specularExponent="10"><feSpotLight x="0" y="0" z="30" pointsAtX="80" pointsAtY="50" pointsAtZ="0" specularExponent="2" limitingConeAngle="30"/></feSpecularLighting></filter>
<filter id="f5"><feImage href="#dot" preserveAspectRatio="xMidYMid" result="im"/><feImage xlink:href="#sym"/><feTile in="im"/></filter>
</defs>
<rect width="40" height="40" filter="url(#f1)"/><rect x="40" width="40" height="40" filter="url(#f2)"/><rect x="80" width="40" height="40" filter="url(#f3)"/><rect x="120" width="40" height="40" filter="url(#f4)"/><rect y="40" width="40" height="40" filter="url(#f5)"/>`;

const IMAGES = Object.entries(PICS).map(([k, v], i) => `<image x="${i * 20}" y="60" width="16" height="16" preserveAspectRatio="none" image-rendering="pixelated" ${i % 2 ? 'xlink:href' : 'href'}="${v}" id="img-${k}"/>`).join('');

const SMIL = `<rect id="mover" width="10" height="10" fill="#D4FF3A">
<animate attributeName="x" attributeType="XML" from="0" to="150" dur="4s" begin="0s;mover.click" end="indefinite" repeatCount="indefinite" fill="freeze" calcMode="spline" keyTimes="0;1" keySplines="0.4 0 0.2 1" additive="sum" accumulate="none" restart="always" min="0s" max="10s"/>
<animate attributeName="fill" values="#D4FF3A;#F2F2EE;url(#lg)" dur="3s" repeatDur="indefinite"/>
<animate attributeName="opacity" by="0.1" dur="1s" begin="2s"/>
<animateTransform attributeName="transform" type="rotate" from="0 5 5" to="360 5 5" dur="6s" repeatCount="indefinite"/>
<set attributeName="visibility" to="visible" begin="1s" dur="1s"/>
<set attributeName="filter" to="url(#f1)" begin="mover.mouseover"/>
</rect>
<circle r="3" fill="#F2F2EE"><animateMotion dur="5s" repeatCount="indefinite" rotate="auto" keyPoints="0;1" keyTimes="0;1" calcMode="linear"><mpath href="#track"/></animateMotion></circle>
<circle r="2"><animateMotion path="M0 0 L50 50" dur="3s"><mpath xlink:href="#track"/></animateMotion></circle>
<animate href="#dot" attributeName="r" values="2;3;2" dur="2s" repeatCount="indefinite"/>
<animate xlink:href="#dot" attributeName="cx" values="3;6" dur="2s"/>`;

const STYLE = `<style>
:root{--k:url(#lg)}
.a{fill:var(--k,url(#rg));animation:w 9s steps(90) infinite;filter:url( "#f1" );clip-path:url('#cp');mask:url(#mm);marker:url(#mk)}
.b > rect{stroke:url(#pt);transition:opacity 1s}
@keyframes w{from{transform:translateX(0)}to{transform:translateX(-4px)}}
@media (prefers-reduced-motion:reduce){.a{animation:none}}
@supports (mix-blend-mode:plus-lighter){.b{mix-blend-mode:plus-lighter}}
@layer base{rect{shape-rendering:crispEdges}}
text::selection{fill:#D4FF3A}
</style>
<style type="text/css"><![CDATA[ .c{fill:#050505} .d{fill:url(#lg)} ]]></style>`;

// url(#id) in properties that take a picture or a resource: Chromium resolves these against the document, so this
// variant is where a request back to the document's own address would show.
const SELF_REFS = ['background-image', 'cursor', 'list-style-image', 'border-image-source', 'content', 'mask-image', 'shape-outside', 'filter', 'clip-path', 'mask', 'marker-start', 'fill', 'stroke']
  .map((prop, i) => `<rect x="${i * 10}" width="8" height="8" style="${prop}:url(#dot)${prop === 'cursor' ? ',auto' : ''}"/>`).join('');

const META = `<title>Sea &amp; sky</title><desc>Waves &lt;3 &#x41;&#66;</desc><metadata>made for a test</metadata>`;

export function variants() {
  ids = 0;
  const v = [];
  const add = (name, text) => v.push({ name: `variant/${name}`, svg: text });
  add('root-attributes', `<svg ${NS} ${XL} viewBox="0 0 160 100" width="100%" height="100%" preserveAspectRatio="xMidYMid slice" version="1.1" id="root" class="r" style="background:#050505" x="0" y="0" xml:space="default" xml:lang="en"><rect width="160" height="100" fill="#050505"/></svg>`);
  add('plain', svg('<rect width="160" height="100" fill="#05070A"/>'));
  add('shapes', svg(DEFS + FILTERS + SHAPES));
  add('text', svg(DEFS + TEXT));
  add('filters', svg(DEFS + FILTERS));
  add('images', svg(IMAGES));
  add('smil', svg(DEFS + FILTERS + SMIL));
  add('style', svg(DEFS + FILTERS + STYLE + '<rect class="a" width="50" height="50"/><g class="b"><rect class="c d" width="10" height="10"/></g>'));
  add('metadata', svg(META + '<rect width="1" height="1"/>'));
  add('self-references', svg(DEFS + FILTERS + SELF_REFS + '<image href="#dot" width="10" height="10"/><use href="#dot"/>'));
  add('xml-declaration', `<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n${svg('<rect width="1" height="1"/>')}`);
  add('bom', `${String.fromCharCode(0xFEFF)}${svg('<rect width="1" height="1"/>')}`);
  add('comments-and-whitespace', `\n<!-- a quiet sea -->\n${svg('\n  <!-- layer one -->\n  <g >\n    <rect\n      width = "1"\n      height=\'1\'\n    />\n  </g >\n', 'width="160"')}\n<!-- end -->\n`);
  add('character-references', svg('<rect width="&#49;&#x30;" height="10" fill="&#35;D4FF3A" style="fill:&#x23;050505"/><text>&#x1F30A; &#8594; &#xE9;</text>'));
  add('open-close-forms', svg('<g></g><defs></defs><rect width="1" height="1"></rect><circle r="1" ></circle><style></style>'));
  add('kitchen-sink', `<?xml version="1.0"?>\n${svg(META + STYLE + DEFS + FILTERS + SHAPES + TEXT + IMAGES + SMIL, 'width="100%" height="100%" preserveAspectRatio="xMidYMid slice"')}`);
  return v;
}

/** Scenes checkSvg refuses and the browser check must catch when they are opened as a document. */
export function controls() {
  const ran = "document.documentElement.setAttribute('data-ran','1')";
  return [
    { name: 'control/script', expect: 'script', svg: svg(`<script>${ran}</script><rect width="1" height="1"/>`) },
    { name: 'control/onload', expect: 'script', svg: svg('<rect width="1" height="1"/>', `onload="${ran}"`) },
    { name: 'control/animate-onbegin', expect: 'script', svg: svg(`<rect width="1" height="1"><animate attributeName="x" to="5" dur="1s" onbegin="${ran}"/></rect>`) },
    { name: 'control/remote-image', expect: 'request', svg: svg(`<image href="${ORIGIN}/leak/image.png" width="10" height="10"/>`) },
    { name: 'control/import', expect: 'request', svg: svg(`<style>@import url(${ORIGIN}/leak/style.css);</style><rect width="1" height="1"/>`) },
    { name: 'control/remote-fill', expect: 'request', svg: svg(`<rect width="10" height="10" fill="url(${ORIGIN}/leak/paint.svg#p)"/>`) },
    { name: 'control/remote-use', expect: 'request', svg: svg(`<use href="${ORIGIN}/leak/sprite.svg#s"/>`) },
  ];
}

/** The Backdrops plugin's baked scenes, by id. */
export async function houseScenes() {
  const dir = join(ROOT, 'plugins', 'backdrops', 'hooks', 'scenes');
  const out = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.ts')).sort()) {
    const { SCENE } = await import(pathToFileURL(join(dir, f)).href);
    out.push({ name: `house/${f.slice(0, -3)}`, svg: SCENE });
  }
  return out;
}

/** The template's scene: the template repo's, when it is here, and those in the parity fixture. */
export async function templateScenes() {
  const out = [];
  const file = join(TEMPLATE_REPO, 'hooks', 'scene.ts');
  if (existsSync(file)) {
    // Read, not imported: that repo has no package.json. Line ends as JS reads a template literal (a checkout may
    // have CRLF).
    const body = /export const SCENE = `([\s\S]*)`\s*$/.exec(readFileSync(file, 'utf8').replace(/\r\n?/g, '\n'));
    const scene = body && unliteral(body[1]);
    if (typeof scene !== 'string') throw new Error(`${file} does not hold one plain SCENE literal`);
    out.push({ name: 'template/backdrop-theme-template', svg: scene });
  }
  const parity = JSON.parse(readFileSync(join(ROOT, 'scripts', 'fixtures', 'template-parity.json'), 'utf8'));
  const seen = new Set();
  for (const c of parity.cases) {
    if (seen.has(c.input.scene)) continue;
    seen.add(c.input.scene);
    out.push({ name: `template/parity-${c.input.id}`, svg: c.input.scene });
  }
  return out;
}

export async function corpus() {
  return { scenes: [...(await houseScenes()), ...(await templateScenes()), ...variants()], controls: controls(), elements: [...ELEMENTS] };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const c = await corpus();
  const wrong = [
    ...c.scenes.filter((s) => checkSvg(s.svg).length).map((s) => `${s.name} is refused by checkSvg: ${checkSvg(s.svg).join('; ')}`),
    ...c.controls.filter((s) => !checkSvg(s.svg).length).map((s) => `${s.name} is accepted by checkSvg`),
  ];
  if (wrong.length) { for (const w of wrong) console.error(w); process.exit(1); }
  process.stdout.write(JSON.stringify(c));
}
