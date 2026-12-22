// Coastal: underwater by the shore in ordered dither on coarse cells, the Mote's language. Light rays and caustics
// near the surface with sparse glints, dithered dunes, kelp swaying at the edges and rings of bubbles rising.
// A port of Backdrop's canvas skin scene (coastal in src/SkinScene.tsx) to an SVG that animates with its own CSS.
//
// How it is built: the field (water, rays, caustics, sand) is drawn in the window's own proportions, as the canvas
// draws it, and stretched to the window by media rules; kelp and bubbles keep their shape and move with the edges.
// The caustics are three plane waves summed and folded by a table filter into thin bright lines. Everything is grey
// first and gets its inks from the shared dither (see dither.ts).

import {
  FPS,
  bayerPattern,
  cellRules,
  delayFor,
  ditherFilter,
  grey,
  ink,
  lift,
  num,
  palette,
  phaseOf,
  rnd,
  sineKeyframes,
  wave,
} from './dither.ts'

const VW = 1440
const VH = 900
const C = 4
const GW = VW / C
const GH = VH / C
const T0 = 6
const TAU = Math.PI * 2

// Kelp and sand sit before the water so the edges where they meet blend into their own inks.
const P = palette([
  ['kelp', ['#03201E', '#0B3B33', '#18584A']],
  ['sand', ['#06202A', '#123A42', '#2A5A5C', '#4E7E74']],
  ['water', ['#021626', '#05283F', '#083B56', '#0C536C', '#1A7186', '#5BAFBD', '#CDEFEA']],
])
// The water ramp spans its first six inks; the seventh is for glints and bubbles.
const WSPAN = 5

/** The sea floor's crest, in cells, at cell column x. */
const dune = (x: number) => GH * (0.9 + 0.03 * Math.sin((x / GW) * 5.2 + 0.8) + 0.018 * Math.sin((x / GW) * 13 + 2))

function waterBase(): { defs: string; body: string } {
  let stops = ''
  for (let s = 0; s <= 12; s++) {
    const v01 = s / 12
    stops += `<stop offset="${num(v01, 4)}" stop-color="${grey(P, 'water', 0.08 + 0.42 * (1 - v01) ** 1.5, WSPAN)}"/>`
  }
  return {
    defs: `<linearGradient id="deep" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="${VH}">${stops}</linearGradient>`,
    body: `<rect x="-200" y="0" width="${VW + 400}" height="${VH}" fill="url(#deep)"/><rect x="-200" y="-400" width="${VW + 400}" height="400" fill="${grey(P, 'water', 0.5, WSPAN)}"/>`,
  }
}

/** Five slanted rays that drift and breathe, fading with depth. */
const RAY_SWAY = 52 // seconds (the canvas: 52.4)
const RAY_PULSE = 14 // seconds (the canvas: 14)
function rays(): { defs: string; css: string; body: string } {
  let profile = ''
  for (let s = 0; s <= 10; s++) {
    const dx = -1 + s / 5
    profile += `<stop offset="${num(s / 10, 3)}" stop-color="${lift(P, 'water', 0.15 * (1 - dx * dx), WSPAN)}"/>`
  }
  const defs =
    `<linearGradient id="ray" x1="0" y1="0" x2="1" y2="0">${profile}</linearGradient>` +
    `<linearGradient id="rayFade" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="${VH}"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#1a1a1a"/></linearGradient>` +
    `<mask id="fade" maskUnits="userSpaceOnUse" x="-800" y="0" width="${VW + 1600}" height="${VH}"><rect x="-800" y="0" width="${VW + 1600}" height="${VH}" fill="url(#rayFade)"/></mask>`
  let pulse = ''
  for (let j = 0; j <= 12; j++) pulse += `${num((j / 12) * 100, 3)}%{opacity:${num((0.1 + 0.05 * Math.sin(TAU * (j / 12))) / 0.15, 3)}}`
  const css =
    sineKeyframes('rs', 'X', 12) +
    `@keyframes rp{${pulse}}` +
    `.rs{animation:rs ${RAY_SWAY}s steps(${(RAY_SWAY * FPS) / 12}) infinite}.rp{animation:rp ${RAY_PULSE}s steps(${(RAY_PULSE * FPS) / 12}) infinite}`
  let body = `<g mask="url(#fade)" style="mix-blend-mode:plus-lighter">`
  ;[0.12, 0.33, 0.55, 0.74, 0.92].forEach((u, i) => {
    const wd = (0.025 + 0.025 * rnd(i + 7)) * VW
    const sd = delayFor((T0 * (TAU / RAY_SWAY) + i * 2) / TAU, RAY_SWAY)
    const pd = delayFor((T0 * (TAU / RAY_PULSE) + i) / TAU, RAY_PULSE)
    const amp = 0.025 * VW
    const sx = amp * Math.sin(TAU * phaseOf(sd, RAY_SWAY))
    const op = (0.1 + 0.05 * Math.sin(TAU * phaseOf(pd, RAY_PULSE))) / 0.15
    body +=
      `<g class="rp" style="animation-delay:${pd};mix-blend-mode:plus-lighter" opacity="${num(op, 3)}">` +
      `<g class="rs" style="--a:${num(amp, 2)};animation-delay:${sd}" transform="translate(${num(sx, 2)} 0)">` +
      `<rect transform="matrix(1 0 ${num((0.18 * VW) / VH, 4)} 1 0 0)" x="${num(u * VW - wd, 2)}" y="0" width="${num(2 * wd, 2)}" height="${VH}" fill="url(#ray)"/></g></g>`
  })
  return { defs, css, body: body + `</g>` }
}

/**
 * Caustics: a = three sines of (u * 22, v * 14), and the light is (1 - |sin(0.9 a)|)^4, bright where a crosses zero.
 * The three waves are added as grey (a + 3) / 6; a table filter folds that into the light, with a little extra in
 * the brightest lines for the glints, then it fades out by 38% of the depth.
 */
function caustics(): { defs: string; css: string; body: string } {
  const cu = 22 / VW
  const cv = 14 / VH
  const waves = [
    { k: [0.9 * cu, 0] as [number, number], period: 18, phase: 0.35 * T0 },
    { k: [0.4 * cu, 1.3 * cv] as [number, number], period: -21, phase: -0.3 * T0 },
    { k: [0.6 * cu, 0.6 * cv] as [number, number], period: 14, phase: 0.45 * T0 },
  ]
  let defs = ''
  let css = ''
  let inner = `<rect x="0" y="0" width="${VW}" height="${VH * 0.4}" fill="#000"/>`
  waves.forEach((w, i) => {
    const part = wave({
      id: `cw${i}`,
      k: w.k,
      period: w.period,
      // Read from the scene's origin, as the canvas reads u and v.
      phase: w.phase + w.k[0] * (VW / 2) + w.k[1] * (VH / 2),
      grey: theta => {
        const b = Math.round(((1 + Math.sin(theta)) / 6) * 255).toString(16).padStart(2, '0')
        return `#${b}${b}${b}`
      },
      centre: [VW / 2, VH / 2],
      reach: 900,
    })
    defs += part.defs
    css += part.css
    inner += part.body
  })
  const table: string[] = []
  const core: string[] = []
  for (let s = 0; s <= 96; s++) {
    const a = (s / 96) * 6 - 3
    const c = (1 - Math.abs(Math.sin(a * 0.9))) ** 4
    table.push(num((0.22 * c * WSPAN) / P.total, 4))
    core.push(c > 0.7 ? '1' : '0')
  }
  // Glints: where the light is brightest, one cell in sixteen (the Bayer tile's first threshold) jumps to the pale
  // ink, as the canvas does. The waves' blue is wiped everywhere but in a dot every 4 cells (#dots), so blue says where
  // a glint may be and red carries the light. (No feTile: Claude Desktop leaves out a whole scene that has one.)
  const h = num(VH * 0.38, 1)
  const t = table.join(' ')
  defs +=
    `<filter id="fold" filterUnits="userSpaceOnUse" x="0" y="0" width="${VW}" height="${h}" color-interpolation-filters="sRGB">` +
    `<feColorMatrix in="SourceGraphic" type="matrix" values="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 0 0 0 1 0"/>` +
    `<feComponentTransfer result="light"><feFuncR type="table" tableValues="${t}"/><feFuncG type="table" tableValues="${t}"/><feFuncB type="table" tableValues="${t}"/></feComponentTransfer>` +
    `<feColorMatrix in="SourceGraphic" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0 0"/>` +
    `<feComponentTransfer result="core"><feFuncA type="discrete" tableValues="${core.join(' ')}"/></feComponentTransfer>` +
    `<feFlood flood-color="${lift(P, 'water', 0.6, WSPAN)}"/>` +
    `<feComposite in2="core" operator="in" result="glints"/>` +
    `<feComposite in="light" in2="glints" operator="arithmetic" k2="1" k3="1"/></filter>` +
    `<pattern id="dots" width="${4 * C}" height="${4 * C}" patternUnits="userSpaceOnUse"><path d="M${C} 0H${4 * C}V${4 * C}H0V${C}H${C}Z" fill="#ff0"/></pattern>` +
    `<linearGradient id="fallG" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="${num(VH * 0.38, 1)}"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#000"/></linearGradient>` +
    `<mask id="fall" maskUnits="userSpaceOnUse" x="0" y="0" width="${VW}" height="${VH}"><rect width="${VW}" height="${num(VH * 0.38, 1)}" fill="url(#fallG)"/></mask>`
  const body = `<g mask="url(#fall)" style="mix-blend-mode:plus-lighter"><g filter="url(#fold)">${inner}<rect width="${VW}" height="${h}" fill="url(#dots)" style="mix-blend-mode:multiply"/></g></g>`
  return { defs, css, body }
}

/** The sea floor: its crest lit and fading over 8% of the depth, with fine ripples near the top. */
function sand(): { defs: string; body: string } {
  const xs = Array.from({ length: 73 }, (_, i) => (i / 72) * GW)
  const crest = (dy: number) => xs.map(x => `${num(x * C, 1)} ${num((dune(x) + dy) * C, 1)}`)
  const band = (dy: number) => {
    const top = crest(0)
    const bottom = crest(dy).reverse()
    return `M${top.join('L')}L${bottom.join('L')}Z`
  }
  // The lit crest in K bands, deepest first, each painted over by the next shallower one.
  const K = 10
  const step = (GH * 0.08) / K
  let body = `<path d="M${crest(0).join('L')}L${VW} ${VH + 400}L0 ${VH + 400}Z" fill="${grey(P, 'sand', 0.15)}"/>`
  for (let j = K - 1; j >= 0; j--) body += `<path d="${band((j + 1) * step)}" fill="${grey(P, 'sand', 0.15 + 0.6 * (1 - (j + 0.5) / K))}"/>`
  body += `<path d="${band(GH * 0.035)}" fill="url(#ripple)" style="mix-blend-mode:plus-lighter"/>`
  // Ripples: 0.12 sin(0.5 x + 0.9 y) in cells, kept to the lit top.
  const k: [number, number] = [0.5 / C, 0.9 / C]
  const lambda = TAU / Math.hypot(k[0], k[1])
  let stops = ''
  for (let s = 0; s <= 8; s++) stops += `<stop offset="${s / 8}" stop-color="${lift(P, 'sand', 0.05 * (1 + Math.sin(TAU * (s / 8))))}"/>`
  const ux = k[0] / Math.hypot(k[0], k[1])
  const uy = k[1] / Math.hypot(k[0], k[1])
  const defs = `<linearGradient id="ripple" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${num(ux * lambda, 3)}" y2="${num(uy * lambda, 3)}" spreadMethod="repeat">${stops}</linearGradient>`
  return { defs, body }
}

/** Kelp: three strands at each edge, rooted in the crest, swaying from the root in a wave that runs up them. */
const KELP_SWAY = 10.5 // seconds (the canvas: 10.47)
const STRANDS = [0.02, 0.05, 0.08, 0.9, 0.94, 0.97]
function kelp(): string {
  let left = ''
  let right = ''
  STRANDS.forEach((sx, si) => {
    const root = Math.round(sx * GW)
    const len = GH * (0.25 + 0.2 * rnd(si + 60))
    const seg = 6
    let strand = ''
    for (let q0 = 0; q0 < len; q0 += seg) {
      const h = Math.min(seg, len - q0)
      const q = q0 + h / 2
      const amp = (q / len) ** 1.4 * GW * 0.02 * C
      const delay = delayFor((T0 * (TAU / KELP_SWAY) + si * 1.7 - 0.05 * q) / TAU, KELP_SWAY)
      const now = amp * Math.sin(TAU * phaseOf(delay, KELP_SWAY))
      const xx = Math.round(Math.sin(q * 0.15 + si) * 1.2)
      const width = q0 < len * 0.75 ? 3 : 2
      let cells = ''
      for (let o = 0; o < width; o++) {
        cells += `<rect x="${(xx + o) * C}" y="${num(-(q0 + h) * C, 1)}" width="${C}" height="${num(h * C, 1)}" fill="${grey(P, 'kelp', 0.25 + 0.45 * (q / len) + 0.15 * o)}"/>`
      }
      // A leaf every nine cells, to alternate sides.
      for (let lq = Math.ceil(q0); lq < q0 + h; lq++) {
        if (lq % 9 !== 4) continue
        const lx = xx + (lq % 18 === 4 ? 2 : -2)
        cells += `<rect x="${lx * C}" y="${-(lq + 1) * C}" width="${2 * C}" height="${C}" fill="${ink(P, 'kelp', 1)}"/>`
      }
      strand += `<g class="ks" style="--a:${num(amp, 2)};animation-delay:${delay}" transform="translate(${num(now, 2)} 0)">${cells}</g>`
    }
    const g = `<g transform="translate(${root * C} ${num(Math.round(dune(root)) * C + C, 1)})">${strand}</g>`
    if (sx < 0.5) left += g
    else right += g
  })
  return `<g class="nl"><g class="kl">${left}</g></g><g class="nr"><g class="kr">${right}</g></g>`
}

/** A bubble's cells: a small plus, or a ring with a glint at its upper left. */
function bubbleCells(r: number): string {
  let d = ''
  const cell = (x: number, y: number) => {
    d += `M${x * C} ${y * C}h${C}v${C}h${-C}z`
  }
  for (let y = -r - 1; y <= r + 1; y++) {
    for (let x = -r - 1; x <= r + 1; x++) {
      const dd = Math.hypot(x, y)
      if (r === 1 ? dd < 1.2 && (x === 0 || y === 0) : Math.abs(dd - r) < 0.55) cell(x, y)
    }
  }
  if (r > 1) cell(-1, -1)
  return `<path d="${d}" fill="${ink(P, 'water', r === 1 ? 5 : 6)}"/>`
}

const WOBBLE = 5.25 // seconds (the canvas: 5.24)
const STREAMS = [
  { x: 0.88, n: 8 },
  { x: 0.93, n: 5 },
  { x: 0.06, n: 5 },
]
function bubbles(): { css: string; body: string } {
  let css = sineKeyframes('wb', 'X', 21) + `.wb{animation:wb ${WOBBLE}s steps(3) infinite}`
  let left = ''
  let right = ''
  STREAMS.forEach((st, si) => {
    for (let i = 0; i < st.n; i++) {
      const s = si * 40 + i
      const r = 1 + Math.floor(2.6 * rnd(s) ** 1.6)
      const sp = 4 + 6 * rnd(s + 7)
      const span = GH + 10
      const period = Math.max(1, Math.round((span / sp) * FPS)) / FPS
      const name = `up${si}_${i}`
      const from = (GH + 5) * C
      const to = (GH + 5 - span) * C
      css +=
        `@keyframes ${name}{from{transform:translateY(${from}px)}to{transform:translateY(${to}px)}}` +
        `.${name}{animation:${name} ${num(period, 5)}s steps(${Math.round(period * FPS)}) infinite}`
      const rise = delayFor((T0 * sp + rnd(s + 13) * span) / span, period)
      const y = from + (to - from) * phaseOf(rise, period)
      const amp = (1 + r) * C
      const wd = delayFor((T0 * (TAU / WOBBLE) + i * 1.3) / TAU, WOBBLE)
      const wx = amp * Math.sin(TAU * phaseOf(wd, WOBBLE))
      const x = Math.round(GW * st.x + (rnd(s + 21) - 0.5) * 8) * C
      const g =
        `<g class="${name}" style="animation-delay:${rise}" transform="translate(0 ${num(y, 1)})">` +
        `<g class="wb" style="--a:${amp};animation-delay:${wd}" transform="translate(${num(wx, 2)} 0)">` +
        `<g transform="translate(${x} 0)">${bubbleCells(r)}</g></g></g>`
      if (st.x < 0.5) left += g
      else right += g
    }
  })
  return { css, body: `<g class="nl"><g class="kl">${left}</g></g><g class="nr"><g class="kr">${right}</g></g>` }
}

/**
 * Other window shapes. The canvas draws the field in the window's own proportions: here `.fit` stretches it to the
 * part of the scene the window shows. Kelp and bubbles keep their size and stay by their edge (`.kl`, `.kr`).
 */
function layoutRules(): string {
  const views = [
    { q: '(max-aspect-ratio:7/5)', a: 1.3 },
    { q: '(max-aspect-ratio:6/5)', a: 1.1 },
    { q: '(max-aspect-ratio:1/1)', a: 0.9 },
    { q: '(max-aspect-ratio:4/5)', a: 0.72 },
    { q: '(max-aspect-ratio:3/5)', a: 0.54 },
    { q: '(max-aspect-ratio:1/2)', a: 0.46 },
    { q: '(min-aspect-ratio:17/10)', a: 1.75 },
    { q: '(min-aspect-ratio:19/10)', a: 2 },
    { q: '(min-aspect-ratio:11/5)', a: 2.4 },
  ]
  let css = ''
  for (const v of views) {
    const wv = v.a < VW / VH ? VH * v.a : VW
    const hv = v.a < VW / VH ? VH : VW / v.a
    const sx = wv / VW
    const sy = hv / VH
    const edge = (VW - wv) / 2
    const floor = (0.9 * VH - VH / 2) * (sy - 1)
    css +=
      `@media ${v.q}{.fit{transform:translate(${VW / 2}px,${VH / 2}px) scale(${num(sx, 4)},${num(sy, 4)}) translate(${-VW / 2}px,${-VH / 2}px)}` +
      `.kl{transform:translate(${num(edge, 1)}px,${num(floor, 1)}px)}.kr{transform:translate(${num(-edge, 1)}px,${num(floor, 1)}px)}}`
  }
  return css
}

function build(): string {
  const base = waterBase()
  const r = rays()
  const c = caustics()
  const s = sand()
  const b = bubbles()
  const style =
    `rect,path{shape-rendering:crispEdges}` +
    r.css +
    c.css +
    sineKeyframes('ks', 'X', 21) +
    `.ks{animation:ks ${KELP_SWAY}s steps(6) infinite}` +
    b.css +
    layoutRules() +
    cellRules(VW, VH, 'bz') +
    // The canvas uses 3 pixel cells on a window under 700 pixels wide: kelp and bubbles shrink to match, each side
    // about its own edge (taken where a 600 by 900 window has it).
    `@media (max-width:699px){${cellRules(VW, VH, 'bz', 0.75)}` +
    `.nl{transform:translate(420px,810px) scale(.75) translate(-420px,-810px)}.nr{transform:translate(1020px,810px) scale(.75) translate(-1020px,-810px)}}` +
    `@media (prefers-reduced-motion:reduce){*{animation:none!important}}`
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VW} ${VH}" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">` +
    `<style>${style}</style>` +
    `<defs>${ditherFilter(P, 'dither', VW, VH)}${bayerPattern(P, 'bay', 8, C)}${base.defs}${r.defs}${c.defs}${s.defs}</defs>` +
    `<g filter="url(#dither)" style="isolation:isolate">` +
    `<g class="fit">${base.body}${r.body}${c.body}${s.body}</g>` +
    kelp() +
    b.body +
    `<g class="bz" style="mix-blend-mode:plus-lighter"><rect x="-4000" y="-4000" width="12000" height="10000" fill="url(#bay)"/></g>` +
    `</g></svg>`
  )
}

export const SCENE = build()
