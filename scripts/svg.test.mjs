import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkSvg, MAX_SCENE } from './svg.mjs';
import { png } from './testkit.mjs';

const has = (findings, text) => assert.ok(findings.some((e) => e.includes(text)), `expected a finding with "${text}", got ${JSON.stringify(findings)}`);
const wrap = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 10">${body}</svg>`;
const bad = (body) => {
  const found = checkSvg(wrap(body));
  assert.ok(found.length > 0, `expected a finding for ${body}`);
  return found;
};

// A scene that uses everything a scene may: the xml declaration, xlink, a CDATA style with url(#id) inside var(),
// @media and @keyframes, gradients, a pattern, filters, a mask, a clip, text, SMIL that moves and recolours, comments and the five entities.
const GOOD = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice">
<!-- a quiet sea -->
<title>Sea &amp; sky</title>
<desc>Waves &lt;3 &#x41;&#66;</desc>
<style><![CDATA[
.w{fill:var(--k,url(#sky));animation:w 9s steps(90) infinite}
@keyframes w{from{transform:translateX(0)}to{transform:translateX(-40px)}}
@media (prefers-reduced-motion:reduce){.w{animation:none}}
]]></style>
<style>.s > rect{filter:url( "#d" )}</style>
<defs>
<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000"/><stop offset="1" stop-color="#fff"/></linearGradient>
<radialGradient id="glow"><stop offset="0" stop-color="#9a9a9a"/></radialGradient>
<pattern id="bay" width="4" height="4" patternUnits="userSpaceOnUse"><rect width="2" height="2" fill="#111"/></pattern>
<filter id="d" color-interpolation-filters="sRGB"><feTurbulence baseFrequency="0.01" numOctaves="2"/><feComponentTransfer><feFuncR type="discrete" tableValues="0 .5 1"/></feComponentTransfer><feGaussianBlur stdDeviation="2"/></filter>
<mask id="m"><rect width="1600" height="1000" fill="url(#glow)"/></mask>
<clipPath id="c"><circle cx="800" cy="500" r="400"/></clipPath>
<symbol id="dot"><circle r="2"/></symbol>
<path id="track" d="M0 0L100 100"/>
</defs>
<g class="s" mask="url(#m)" clip-path="url(#c)" style="isolation:isolate;mix-blend-mode:plus-lighter">
<rect class="w" width="1600" height="1000" fill="url('#bay')"/>
<use href="#dot" x="10"/><use xlink:href="#dot" x="20"/>
<text x="10" y="20" xml:space="preserve">Hi<tspan dx="2">there</tspan></text>
<circle r="3"><animateMotion dur="9s" repeatCount="indefinite"><mpath href="#track"/></animateMotion></circle>
<rect width="4" height="4"><animate attributeName="fill" values="#000;#fff;url(#glow)" dur="3s" repeatCount="indefinite"/><set attributeName="opacity" to="0.5" begin="1s"/><animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="9s"/></rect>
</g>
</svg>
`;

test('a scene that only draws passes', () => {
  assert.deepEqual(checkSvg(GOOD), []);
  assert.deepEqual(checkSvg(wrap('<rect width="16" height="10" fill="#050505"/>')), []);
});

test('the size cap matches what Claude Desktop draws', () => {
  assert.equal(MAX_SCENE, 131_072);
  const pad = (n) => wrap(`<desc>${'x'.repeat(n - wrap('<desc></desc>').length)}</desc>`);
  assert.deepEqual(checkSvg(pad(MAX_SCENE)), []);
  has(checkSvg(pad(MAX_SCENE + 1)), 'draws at most 131072');
});

test('loads from outside are findings', () => {
  has(bad('<image href="https://x.dev/a.png"/>'), 'points outside the scene');
  has(bad('<image xlink:href="https://x.dev/a.png"/>'), 'points outside the scene');
  has(bad('<image href="//x.dev/a.png"/>'), 'points outside the scene');
  has(bad('<use href="https://x.dev/s.svg#a"/>'), 'points outside the scene');
  has(bad('<use xlink:href="s.svg#a"/>'), 'points outside the scene');
  has(bad('<filter id="f"><feImage href="https://x.dev/a.png"/></filter>'), 'points outside the scene');
  has(bad('<rect fill="url(https://x.dev/p.svg#g)"/>'), 'url(https://x.dev/p.svg#g)');
  has(bad('<rect style="fill:url(https://x.dev/a)"/>'), 'points outside the scene');
  has(bad('<rect filter="url(//x.dev/f.svg#f)" marker-end="url(#m)"/>'), 'points outside the scene');
  has(bad('<path marker-start="url(https://x.dev/m.svg#m)"/>'), 'points outside the scene');
  has(bad('<rect clip-path="url(x.svg#c)"/>'), 'points outside the scene');
  has(bad('<rect mask="url(x.svg#m)"/>'), 'points outside the scene');
  has(bad('<rect style="cursor:url(https://x.dev/c.png),auto"/>'), 'points outside the scene');
  has(bad('<style>.a{fill:var(--k,url(https://x.dev/a))}</style>'), 'points outside the scene');
  has(bad('<style>@import url(https://x.dev/a.css);</style>'), 'uses @import');
  has(bad('<style>@import "https://x.dev/a.css";</style>'), 'uses @import');
  has(bad('<style>@font-face{font-family:a;src:url(https://x.dev/f.woff)}</style>'), 'uses @font-face');
  has(bad('<style>@namespace h url(http://www.w3.org/1999/xhtml);</style>'), 'uses @namespace');
});

test('what Claude Desktop refuses is a finding: it leaves out the whole scene', () => {
  const out = 'leaves out a whole scene';
  has(bad(`<image href="${png(2, 2)}"/>`), out);
  has(bad('<image href="#dot"/>'), out);
  for (const el of ['feTile', 'feImage', 'feDiffuseLighting', 'feSpecularLighting', 'feDistantLight', 'fePointLight', 'feSpotLight']) has(bad(`<filter id="f"><${el}/></filter>`), `uses <${el}>, and Claude Desktop ${out}`);
  has(bad('<use href="data:image/png;base64,AAAA"/>'), 'points outside the scene');
  has(bad('<rect style="fill:url(data:image/png;base64,AAAA)"/>'), 'points outside the scene');
  has(bad('<text style="--a:data:x">a</text>'), 'holds a data: address');
  has(bad('<style>.a\\:b{fill:red}</style>'), 'has a backslash');
  has(bad('<style>.a{width:attr(x)}</style>'), 'uses attr()');
  has(bad('<style>@foo x;</style>'), 'uses @foo');
  has(bad('<style>@media (min-width:1px) and (prefers-color-scheme:no-preference){.a{fill:red}}</style>'), 'prefers-color-scheme');
  has(bad('<rect><animate attributeName="style" to="fill:red"/></rect>'), 'animates style');
  has(bad('<g xlink:title="x"/>'), 'is a prefixed attribute');
  assert.deepEqual(checkSvg(wrap('<style>@media (prefers-color-scheme:dark){.a{fill:rgb(1 2 3);transform:translateX(calc(1px + 2px))}}</style>')), []);
});

test('the limits Claude Desktop draws by', () => {
  const many = (n, x) => Array.from({ length: n }, (_, i) => (typeof x === 'string' ? x : x(i))).join('');
  const nest = (n) => many(n, '<g>') + many(n, '</g>');
  assert.deepEqual(checkSvg(wrap(nest(127))), []);
  has(bad(nest(128)), '129 elements nested in one another; Claude Desktop draws at most 128');
  assert.deepEqual(checkSvg(wrap(`<filter id="f">${many(512, '<feOffset/>')}</filter>`)), []);
  has(bad(`<filter id="f">${many(513, '<feOffset/>')}</filter>`), '513 filter primitives');
  has(bad(many(257, (i) => `<clipPath id="c${i}"/>`)), '257 patterns, masks, clips and markers');
  has(bad(`<g id="a"/>${many(130, (i) => `<use id="u${i}" href="#a"/>`)}${nest(40)}`), 'links');
  has(bad(`<g style="x:${many(129, '(')}${many(129, ')')}"/>`), '129 brackets nested');
});

test('url() with whitespace, newlines, quotes and odd case is still read', () => {
  has(bad('<rect style="fill:url( &quot;https://x.dev&quot; )"/>'), 'points outside the scene');
  has(bad('<style>.a{fill:url(\n  "https://x.dev"\n)}</style>'), 'points outside the scene');
  has(bad("<style>.a{fill:url(  'https://x.dev'  )}</style>"), 'points outside the scene');
  has(bad('<style>.a{fill:URL(HTTPS://X.DEV)}</style>'), 'points outside the scene');
  has(bad('<style>.a{fill:Url (https://x.dev)}</style>'), 'points outside the scene');
  has(bad('<STYLE>.a{}</STYLE>'), 'uses <STYLE>');
});

test('CSS escapes and comments do not hide a url()', () => {
  has(bad('<style>.a{fill:url(\\68 ttps://x.dev)}</style>'), 'points outside the scene');
  has(bad('<style>.a{fill:\\75 rl(https://x.dev)}</style>'), 'points outside the scene');
  has(bad('<style>.a{fill:\\55\\52\\4c(https://x.dev)}</style>'), 'points outside the scene');
  has(bad('<style>.a{fill:url(/**/https://x.dev)}</style>'), 'points outside the scene');
  has(bad('<style>.a{content:"/*";fill:url(https://x.dev);content:"*/"}</style>'), 'points outside the scene');
  has(bad('<style>@\\69mport "a.css";</style>'), 'uses @import');
  has(bad('<style>@im/**/port "a.css";</style>'), 'uses @import');
  has(bad('<style>.a{content:"https://x.dev"}</style>'), 'outside address');
});

test('XML character references and entities do not hide an address', () => {
  has(bad('<image href="&#104;ttps://x.dev/a.png"/>'), 'points outside the scene');
  has(bad('<use href="&#x68;ttps://x.dev/a#b"/>'), 'points outside the scene');
  has(bad('<rect fill="&#x75;rl(https://x.dev)"/>'), 'points outside the scene');
  has(bad('<style>.a{fill:&#117;rl(https://x.dev)}</style>'), 'points outside the scene');
  has(bad('<style>.a{fill:url(&#x2f;&#x2f;x.dev)}</style>'), 'points outside the scene');
  has(bad('<rect fill="&nbsp;"/>'), 'uses the entity &nbsp;');
  has(bad('<text>&x;</text>'), 'uses the entity &x;');
  has(bad('<use href="&#104ttps://x.dev"/>'), 'does not start a character reference');
  has(bad('<rect fill="&#0;"/>'), 'which XML does not allow');
});

test('DOCTYPE, entities, processing instructions and stray CDATA are findings', () => {
  has(checkSvg('<!DOCTYPE svg [<!ENTITY u "https://x.dev">]>' + wrap('<use href="&u;"/>')), 'has a DOCTYPE');
  has(bad('<!ENTITY u "https://x.dev">'), 'declares an entity');
  has(checkSvg('<?xml-stylesheet href="https://x.dev/a.css"?>' + wrap('')), 'processing instruction');
  has(bad('<?php echo 1 ?>'), 'processing instruction');
  has(bad('<text><![CDATA[x]]></text>'), 'CDATA section outside <style>');
  has(bad('<style><![CDATA[ .a{} </style><script>x</script> ]]></style>'), 'inside <style>');
  has(bad('<text>a ]]> b</text>'), ']]> outside a CDATA section');
});

test('scripts, HTML, links and players are findings', () => {
  has(bad('<script>alert(1)</script>'), 'uses <script>, which runs code');
  has(bad('<script href="https://x.dev/a.js"/>'), 'uses <script>');
  has(bad('<foreignObject><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject>'), 'holds HTML');
  has(bad('<iframe src="https://x.dev"/>'), 'uses <iframe>');
  has(bad('<object data="https://x.dev"/>'), 'uses <object>');
  has(bad('<embed src="https://x.dev"/>'), 'uses <embed>');
  has(bad('<audio src="https://x.dev/a.mp3"/>'), 'uses <audio>');
  has(bad('<video src="https://x.dev/a.mp4"/>'), 'uses <video>');
  has(bad('<a href="#x"><rect/></a>'), 'is a link');
  has(bad('<Script>x</Script>'), 'uses <Script>');
  has(bad('<font-face/>'), 'uses <font-face>');
  has(bad('<cursor href="#x"/>'), 'uses <cursor>');
  has(checkSvg('<g xmlns="http://www.w3.org/2000/svg"/>'), 'a scene is one <svg>');
});

test('handlers and javascript: addresses are findings', () => {
  has(bad('<rect onclick="x()"/>'), 'is an event handler');
  has(bad('<rect ONLOAD="x()"/>'), 'is an event handler');
  has(bad('<animate onbegin="x()" attributeName="x"/>'), 'is an event handler');
  has(bad('<use href="javascript:alert(1)"/>'), 'points outside the scene');
  has(bad('<rect style="fill:url(javascript:alert(1))"/>'), 'javascript:');
  has(bad('<set attributeName="fill" to="java&#9;script:x"/>'), 'javascript:');
});

test('SMIL may not swap an address in or point outside', () => {
  has(bad('<use href="#a"><set attributeName="href" to="https://x.dev/a#b"/></use>'), 'animates href');
  has(bad('<use href="#a"><animate attributeName="xlink:href" values="#a;https://x.dev/b#c"/></use>'), 'animates xlink:href');
  has(bad('<use href="#a"><set attributeName=" HREF " to="#b"/></use>'), 'animates');
  has(bad('<rect><set attributeName="onclick" to="x()"/></rect>'), 'animates onclick');
  has(bad('<g><set attributeName="xml:base" to="https://x.dev/"/></g>'), 'animates xml:base');
  has(bad('<rect><set attributeName="fill" to="url(https://x.dev/a#b)"/></rect>'), 'points outside the scene');
  has(bad('<rect><animate attributeName="fill" values="#000;url(//x.dev/a#b)"/></rect>'), 'points outside the scene');
  has(bad('<image><set attributeName="width" to="data:image/png;base64,AAAA"/></image>'), 'holds a data: address');
  has(bad('<rect><animate attributeName="fill" by="javascript:x"/></rect>'), 'javascript:');
  has(bad('<set href="https://x.dev/a#b" attributeName="fill" to="red"/>'), 'points outside the scene');
});

test('bases, namespaces and prefixed attributes are findings', () => {
  has(bad('<g xml:base="https://x.dev/"><use href="#a"/></g>'), 'sets a base address');
  has(bad('<g xmlns="http://www.w3.org/1999/xhtml"><rect/></g>'), 'declares the namespace');
  has(bad('<g xmlns:h="http://www.w3.org/1999/xhtml"><rect/></g>'), 'declares a namespace');
  has(checkSvg('<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="https://x.dev/"/>'), 'declares a namespace');
  has(bad('<use h:href="https://x.dev/a#b"/>'), 'points outside the scene');
  has(bad('<use XLINK:HREF="https://x.dev/a#b"/>'), 'points outside the scene');
  has(bad('<rect inkscape:label="x"/>'), 'is a prefixed attribute');
  has(bad('<svg:script>x</svg:script>'), 'uses <svg:script>');
  has(bad('<image src="https://x.dev/a.png"/>'), 'points outside the scene');
});

test('CSS that loads or runs is a finding', () => {
  has(bad('<rect style="width:expression(alert(1))"/>'), 'expression()');
  has(bad('<style>.a{-moz-binding:url(#x)}</style>'), '-moz-binding');
  has(bad('<style>.a{behavior:url(#x)}</style>'), 'behavior:');
  has(bad('<style>.a{background:image-set("a.png" 1x)}</style>'), 'image-set()');
  has(bad('<style>.a{background:-webkit-image-set("a.png" 1x)}</style>'), 'image-set()');
  has(bad('<style>.a{background:image("a.png")}</style>'), 'image()');
  has(bad('<style>.a{background:src("a.png")}</style>'), 'src()');
  has(bad('<style type="text/xsl">.a{}</style>'), 'must be CSS');
});

test('the scene is well formed, so XML and HTML read it the same way', () => {
  has(bad('<rect fill=red/>'), 'not well formed');
  has(bad('<rect fill="red" fill="blue"/>'), 'repeats fill');
  has(bad('<rect fill="red" FILL="blue"/>'), 'repeats FILL');
  has(bad('<rect fill="a<b"/>'), 'raw < in its value');
  has(bad('<style>.a{} <img src=x onerror=alert(1)> </style>'), 'inside <style>');
  has(bad('<g><rect></g>'), 'closes </g> where <rect> is open');
  has(checkSvg('<svg xmlns="http://www.w3.org/2000/svg"><g>'), 'does not close');
  has(checkSvg('<svg xmlns="http://www.w3.org/2000/svg"><style>.a{fill:url(https://x.dev)}'), 'points outside the scene');
  has(bad('<!-- a --!><script>x</script> -->'), 'comment with <, > or --');
  has(bad('<!-- x'), 'comment that does not close');
  has(bad('<text>1 < 2</text>'), 'does not open a tag');
  has(checkSvg(wrap('') + '<script>x</script>'), 'after the root <svg> closes');
  has(checkSvg('hi' + wrap('')), 'text before the root');
  has(bad('<rect fill="\u0001"/>'), 'control character');
});

test('title, desc and metadata hold text only, and <style> holds no XML comment', () => {
  has(bad('<desc><style><!-- @import "//x.dev/a.css"; --></style></desc>'), 'inside <desc>, which holds text only');
  has(bad('<desc><style><!-- @import "//x.dev/a.css"; --></style></desc>'), 'comment (<!--) inside <style>');
  has(bad('<desc><image srcset="//x.dev/a 1x"/></desc>'), 'inside <desc>');
  has(bad('<image srcset="//x.dev/a 1x"/>'), 'points outside the scene');
  has(bad('<title><rect/></title>'), 'inside <title>');
  has(bad('<metadata><g/></metadata>'), 'inside <metadata>');
  has(bad('<style><!-- .a{} --></style>'), 'comment (<!--) inside <style>');
});
