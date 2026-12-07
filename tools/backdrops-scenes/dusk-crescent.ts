// Dusk Crescent: a night sky in ordered dither, deep blue overhead shading to purple low down,
// soft pink clouds drifting very slowly through the purple, stars in the blue and a thin crescent moon.
//
// How it is built: the sky is one tilted gradient on a single ramp of inks that runs blue, indigo, purple, mauve,
// pink. Clouds are not shapes of their own colour: they are lifts added to the sky (plus-lighter), so a cloud walks
// the purple under it up the ramp into pink, and its edges fade into the sky through the dither. They are lit from
// below by the last of the dusk: darker tops that melt into the sky, a brighter belly and a pale rim along the base.
// Two layers of them drift sideways one cell at a time, seconds apart, in strips that wrap without a seam. A quiet
// mask softens them in the lower middle, where the chat sits. Stars and the moon are flat inks on the same line,
// placed so a star that dims passes through dimmer star inks into the deep blue. Everything is grey first and gets
// its inks from the shared dither (see dither.ts).

import { CRISP_CSS, FPS, bayerPattern, cellRules, crisp, crispFilter, delayFor, ditherFilter, grey, ink, lift, num, palette, phaseOf, rnd } from './dither.ts'

const VW = 1440
const VH = 900
const C = 4 // dither cell, in scene units
const GW = VW / C
const GH = VH / C
const T0 = 6 // the time, in seconds, the still frame shows
const TAU = Math.PI * 2

// One line of levels. Stars run bright to dim so the dimmest star sits next to the deepest blue; the sky runs into
// the clouds, so a lift on the purple lands on mauve and pink and never on a star.
const P = palette([
  ['star', ['#F7F3E6', '#C9D1F2', '#8E9AD3', '#4F5B96']],
  ['sky', ['#070A22', '#0C1540', '#15215A', '#232A70', '#3A2D78', '#552F7C']],
  ['cloud', ['#743A82', '#9C528F', '#C66F9E', '#E59BB5']],
])
/** A lift of `levels` whole levels of the line, for adding onto the sky. */
const up = (levels: number) => lift(P, 'sky', levels, 1)

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}

/** Smooth noise along one axis, about -1 to 1: a few sines with fixed random phases. */
function fbm(u: number, seed: number, octaves = 4): number {
  let s = 0
  let a = 1
  let norm = 0
  for (let o = 0; o < octaves; o++) {
    const f = (2.3 + 1.7 * rnd(seed + o * 3)) * 2 ** o
    s += a * Math.sin(u * f + TAU * rnd(seed + o * 7 + 1))
    norm += a
    a *= 0.5
  }
  return s / norm
}

// The sky: a value on the sky ramp, 0 deep blue at the top right to 1 purple at the bottom left.
const SKY_FROM: [number, number] = [VW * 0.62, -VH * 0.05]
const SKY_TO: [number, number] = [VW * 0.4, VH * 1.02]
const skyAt = (s: number) => 0.2 + 0.8 * smooth(0.1, 1, s) ** 1.1

function sky(): { defs: string; body: string } {
  let stops = ''
  for (let s = 0; s <= 16; s++) stops += `<stop offset="${num(s / 16, 4)}" stop-color="${grey(P, 'sky', skyAt(s / 16))}"/>`
  // A low glow along the bottom: the dusk still lighting the haze, added up the ramp into mauve.
  let glow = ''
  for (let s = 0; s <= 8; s++) glow += `<stop offset="${num(s / 8, 3)}" stop-color="${up(1.1 * (s / 8) ** 2.2)}"/>`
  return {
    defs:
      `<linearGradient id="sky" gradientUnits="userSpaceOnUse" x1="${SKY_FROM[0]}" y1="${SKY_FROM[1]}" x2="${SKY_TO[0]}" y2="${SKY_TO[1]}">${stops}</linearGradient>` +
      `<linearGradient id="haze" gradientUnits="userSpaceOnUse" x1="0" y1="${VH * 0.72}" x2="0" y2="${VH}">${glow}</linearGradient>`,
    body:
      `<rect x="-400" y="-400" width="${VW + 800}" height="${VH + 800}" fill="url(#sky)"/>` +
      `<rect x="-400" y="${VH * 0.72}" width="${VW + 800}" height="${VH * 0.28 + 400}" fill="url(#haze)" style="mix-blend-mode:plus-lighter"/>`,
  }
}

// Clouds. Each layer is a strip wider than the scene, drawn twice side by side and slid one strip width a period,
// one cell a step, so it wraps without a seam. No cloud crosses the strip's ends.
const STRIP = 1840
/**
 * A cloud: `x` its left end and `len` its length (scene units), `y` its base (fraction of the height), `h` how tall
 * its tallest puff stands, `puffs` how many rounded puffs make its top. `top`, `belly` and `rim` are the lifts, in
 * levels, of its body (at the top; it doubles towards the base), its lit belly and the bright rim along its base.
 */
type Cloud = { x: number; y: number; len: number; h: number; puffs: number; seed: number; top: number; belly: number; rim: number }
type Layer = { id: string; step: number; clouds: Cloud[] }

const LAYERS: Layer[] = [
  {
    // Far: long thin streaks higher up, faint, slower.
    id: 'cb',
    step: 2.5,
    clouds: [
      { x: 40, y: 0.625, len: 480, h: 34, puffs: 8, seed: 11, top: 0.5, belly: 0.55, rim: 0.4 },
      { x: 660, y: 0.59, len: 360, h: 28, puffs: 6, seed: 23, top: 0.45, belly: 0.5, rim: 0.35 },
      { x: 1110, y: 0.66, len: 620, h: 40, puffs: 10, seed: 37, top: 0.5, belly: 0.6, rim: 0.4 },
    ],
  },
  {
    // Near: fuller banks low down, lit pink from below.
    id: 'cf',
    step: 1.5,
    clouds: [
      { x: 20, y: 0.88, len: 600, h: 140, puffs: 5, seed: 101, top: 0.85, belly: 1.1, rim: 0.9 },
      { x: 700, y: 0.79, len: 320, h: 70, puffs: 3, seed: 131, top: 0.75, belly: 1, rim: 0.8 },
      { x: 1100, y: 0.95, len: 680, h: 150, puffs: 6, seed: 157, top: 0.9, belly: 1.1, rim: 0.9 },
    ],
  },
]

/** The height of a cloud's top over its base at u (0 to 1 along it): the highest of its round puffs. */
function puffTop(c: Cloud, u: number): number {
  const hump = Math.sin(Math.PI * u) ** 0.6
  let top = c.h * 0.16 * hump
  for (let k = 0; k < c.puffs; k++) {
    const at = (k + 0.5 + 0.5 * (rnd(c.seed + k * 5) - 0.5)) / c.puffs
    const wd = (0.75 + 0.5 * rnd(c.seed + k * 5 + 1)) / c.puffs
    const tall = c.h * (0.45 + 0.55 * rnd(c.seed + k * 5 + 2)) * Math.sin(Math.PI * at) ** 0.5
    const q = (u - at) / wd
    if (q * q < 1) top = Math.max(top, tall * Math.sqrt(1 - q * q))
  }
  // Smaller billows on the puffs, and the ends drawn down to a point so no cloud is cut off square.
  const billow = c.h * 0.1 * Math.abs(fbm(u * 16, c.seed + 9))
  const taper = Math.min(1, u / 0.14, (1 - u) / 0.14) ** 0.8
  return (top + billow) * taper
}

/** A run of columns as a staircase path on the cell grid: tops[i] down to bottoms[i], each column `w` wide. */
function stairs(x0: number, w: number, tops: number[], bottoms: number[]): string {
  const snap = (v: number) => Math.round(v / C) * C
  let d = ''
  let open = false
  let lastBottom: number[] = []
  let startX = 0
  const flush = (endX: number) => {
    // Close the run back along its base.
    let back = ''
    for (let j = lastBottom.length - 1; j >= 0; j--) back += `V${lastBottom[j]}H${startX + j * w}`
    d += `H${endX}${back}Z`
    open = false
    lastBottom = []
  }
  for (let i = 0; i < tops.length; i++) {
    const t = snap(tops[i] ?? 0)
    const b = snap(bottoms[i] ?? 0)
    const x = x0 + i * w
    if (b - t < C) {
      if (open) flush(x)
      continue
    }
    if (!open) {
      d += `M${x} ${t}`
      startX = x
      open = true
    } else {
      d += `H${x}V${t}`
    }
    lastBottom.push(b)
  }
  if (open) flush(x0 + tops.length * w)
  return d
}

/** One cloud: body, belly and rim, each a lift; the body's lift grows from its top to its base. */
function cloud(c: Cloud, n: number): { defs: string; body: string } {
  const w = 2 * C
  const cols = Math.round(c.len / w)
  const base = c.y * VH
  const tops: number[] = []
  const bottoms: number[] = []
  const bellyTops: number[] = []
  const rimTops: number[] = []
  for (let i = 0; i < cols; i++) {
    const u = (i + 0.5) / cols
    const hump = Math.sin(Math.PI * u) ** 0.6
    const ht = puffTop(c, u)
    // A flat base with a little give, as clouds have where the air they sit on levels them.
    const b = base + c.h * 0.06 * hump * fbm(u * 3, c.seed + 50)
    tops.push(b - ht)
    bottoms.push(b)
    bellyTops.push(b - Math.min(ht, c.h * hump * (0.2 + 0.1 * fbm(u * 7, c.seed + 90))))
    rimTops.push(fbm(u * 9, c.seed + 130) > -0.2 && hump > 0.4 ? b - C : b)
  }
  const id = `cg${n}`
  let stops = ''
  for (let s = 0; s <= 6; s++) stops += `<stop offset="${num(s / 6, 3)}" stop-color="${up(c.top * (0.65 + 1.75 * (s / 6) ** 1.5))}"/>`
  const defs = `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="${num(base - c.h, 1)}" x2="0" y2="${num(base, 1)}">${stops}</linearGradient>`
  // Body, belly and rim add up: each is plus-lighter on the ones under it.
  const add = `style="mix-blend-mode:plus-lighter"`
  let body = `<path d="${stairs(c.x, w, tops, bottoms)}" fill="url(#${id})" ${add}/>`
  body += `<path d="${stairs(c.x, w, bellyTops, bottoms)}" fill="${up(c.belly)}" ${add}/>`
  if (c.rim > 0) body += `<path d="${stairs(c.x, w, rimTops, bottoms)}" fill="${up(c.rim)}" ${add}/>`
  return { defs, body }
}

function clouds(): { defs: string; css: string; body: string } {
  let defs = ''
  let css = ''
  let layers = ''
  let n = 0
  for (const L of LAYERS) {
    let inner = ''
    for (const c of L.clouds) {
      const part = cloud(c, n++)
      defs += part.defs
      inner += part.body
    }
    const steps = STRIP / C
    const period = steps * L.step
    const delay = delayFor(T0 / period, period)
    const now = -STRIP * (Math.floor(phaseOf(delay, period) * steps) / steps)
    defs += `<g id="${L.id}">${inner}</g>`
    css += `@keyframes ${L.id}{from{transform:translateX(0)}to{transform:translateX(${-STRIP}px)}}.${L.id}{animation:${L.id} ${period}s steps(${steps}) infinite}`
    layers +=
      `<g class="${L.id}" style="animation-delay:${delay}" transform="translate(${num(now, 1)} 0)">` +
      `<use href="#${L.id}"/><use href="#${L.id}" x="${STRIP}"/></g>`
  }
  // The quiet mask: clouds keep about half their lift in the lower middle, where the chat sits.
  defs +=
    `<radialGradient id="quietG" gradientUnits="userSpaceOnUse" cx="${VW / 2}" cy="${VH * 0.86}" r="${VW * 0.3}" gradientTransform="translate(${VW / 2} ${VH * 0.86}) scale(1 0.7) translate(${-VW / 2} ${-VH * 0.86})">` +
    `<stop offset="0" stop-color="#777"/><stop offset="0.55" stop-color="#999"/><stop offset="1" stop-color="#fff"/></radialGradient>` +
    `<mask id="quiet" maskUnits="userSpaceOnUse" x="-400" y="-400" width="${VW + 800}" height="${VH + 800}"><rect x="-400" y="-400" width="${VW + 800}" height="${VH + 800}" fill="url(#quietG)"/></mask>`
  const body = `<g mask="url(#quiet)" style="mix-blend-mode:plus-lighter">${layers}</g>`
  return { defs, css, body }
}

// The moon: a thin crescent, its lit edge towards the lower left where the sun went down.
const MOON: [number, number] = [0.77, 0.19]
const MOON_R = 11 // cells
const MOON_TILT = -9 // degrees: the way from the moon's centre to its lit edge, turned from straight down-left
function moon(): string {
  const dir = ((135 + MOON_TILT) * Math.PI) / 180
  const lx = Math.cos(dir)
  const ly = Math.sin(dir)
  const off = 2.6 // cells the shadow disc sits back from the lit edge
  let bright = ''
  let soft = ''
  const cell = (x: number, y: number) => `M${x * C} ${y * C}h${C}v${C}h${-C}z`
  for (let y = -MOON_R - 1; y <= MOON_R; y++) {
    for (let x = -MOON_R - 1; x <= MOON_R; x++) {
      let hit = 0
      for (let sy = 0; sy < 4; sy++) {
        for (let sx = 0; sx < 4; sx++) {
          const px = x + (sx + 0.5) / 4
          const py = y + (sy + 0.5) / 4
          const inDisc = px * px + py * py < MOON_R * MOON_R
          // The shadow disc sits away from the lit edge.
          const qx = px + lx * off
          const qy = py + ly * off
          const inShadow = qx * qx + qy * qy < (MOON_R * 1.02) ** 2
          if (inDisc && !inShadow) hit++
        }
      }
      if (hit >= 8) bright += cell(x, y)
      else if (hit >= 3) soft += cell(x, y)
    }
  }
  const cx = Math.round(MOON[0] * GW) * C
  const cy = Math.round(MOON[1] * GH) * C
  return (
    `<g class="mn"><g transform="translate(${cx} ${cy})">` +
    `<path d="${soft}" fill="${ink(P, 'star', 1)}"/><path d="${bright}" fill="${ink(P, 'star', 0)}"/></g></g>`
  )
}

// Stars: flat cells in the blue, thinning out towards the purple and kept clear of the moon and the clouds.
// A third of them twinkle, in five groups on their own slow cycles; a twinkle dims a star one ink and back.
const GROUPS = [
  { period: 7, dips: [0.18, 0.61] },
  { period: 9.5, dips: [0.4] },
  { period: 6, dips: [0.72] },
  { period: 11, dips: [0.1, 0.48, 0.83] },
  { period: 8, dips: [0.3] },
]
const DIP = [0.75, 0.45, 0.25, 0.45, 0.75] // the brighter ink's opacity, a few ticks apart, through one dip
const DIP_TICKS = 3

function twinkleCss(): string {
  let css = ''
  GROUPS.forEach((g, i) => {
    const slots = Math.round((g.period * FPS) / DIP_TICKS)
    const level = Array.from({ length: slots }, () => 1)
    for (const d of g.dips) {
      const s0 = Math.round(d * slots)
      DIP.forEach((o, k) => {
        level[(s0 + k) % slots] = o
      })
    }
    let frames = ''
    level.forEach((o, s) => {
      frames += `${num((s / slots) * 100, 4)}%{opacity:${o}}`
    })
    frames += `100%{opacity:${level[0] ?? 1}}`
    css += `@keyframes tw${i}{${frames}}.tw${i}{animation:tw${i} ${g.period}s steps(1) infinite}`
  })
  return css
}

function stars(): { css: string; body: string } {
  // Where the moon can be, in cells, with how much room it keeps: its own place, then where narrow windows move it.
  const moons: [number, number, number][] = [[MOON[0] * GW, MOON[1] * GH, MOON_R * 2.6]]
  for (const v of VIEWS) {
    if (v.a >= 1) continue
    const [dx, dy] = moonShift(v.a)
    moons.push([MOON[0] * GW + dx / C, MOON[1] * GH + dy / C, MOON_R * 1.8])
  }
  const taken = new Set<string>()
  // By ink (1 bright, 2 mid, 3 dim), for the steady ones and for each twinkle group.
  const steady: string[] = ['', '', '', '']
  const tw: string[][] = GROUPS.map(() => ['', '', '', ''])
  const cell = (x: number, y: number) => `M${x * C} ${y * C}h${C}v${C}h${-C}z`
  let k = 0
  for (let i = 0; i < 2600 && k < 230; i++) {
    const x = Math.floor(rnd(i * 3 + 1) * GW)
    const y = Math.floor(rnd(i * 3 + 2) * GH * 0.52)
    const fy = y / (GH * 0.52)
    // Fewer stars lower down, and none in the moon's light.
    if (rnd(i * 3 + 3) > (1 - fy) ** 1.6) continue
    if (moons.some(([mx, my, room]) => Math.hypot(x - mx, y - my) < room)) continue
    const spot = `${x >> 1},${y >> 1}`
    if (taken.has(spot)) continue
    taken.add(spot)
    const r = rnd(i * 5 + 17)
    const tier = r < 0.06 ? 1 : r < 0.3 ? 2 : 3
    const g = rnd(i * 7 + 29) < 0.36 ? Math.floor(rnd(i * 11 + 31) * GROUPS.length) : -1
    const at = cell(x, y)
    if (g < 0) steady[tier] += at
    else {
      // A twinkling star is its dimmer ink with its brighter one over it, and the twinkle fades only the brighter
      // one: the blend stays between two star inks and never reaches the sky's (a star dimmed over the sky would
      // dip to the deepest blue on the way and show as a dark cell).
      const dim = Math.min(3, tier + 1)
      steady[dim] += at
      const list = tw[g]
      if (list) list[dim - 1] += at
    }
    // The brightest few get a faint cross, one cell each way, that never twinkles.
    if (tier === 1 && r < 0.025) steady[3] += cell(x - 1, y) + cell(x + 1, y) + cell(x, y - 1) + cell(x, y + 1)
    k++
  }
  const paths = (list: string[]) => list.map((d, ix) => (d ? `<path d="${d}" fill="${ink(P, 'star', ix)}"/>` : '')).join('')
  let body = paths(steady)
  GROUPS.forEach((g, i) => {
    const delay = delayFor(rnd(i + 70) + T0 / g.period, g.period)
    body += `<g class="tw${i}" style="animation-delay:${delay}">${paths(tw[i] ?? [])}</g>`
  })
  return { css: twinkleCss(), body }
}

/**
 * Other window shapes: the scene is cut to the window (slice), so the moon moves to stay in the part shown, keeping
 * its place relative to the window's own edges.
 */
const VIEWS = [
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

/** How far, in scene units, the moon moves on a window of aspect a, to keep its place in the part shown. */
function moonShift(a: number): [number, number] {
  const wv = a < VW / VH ? VH * a : VW
  const hv = a < VW / VH ? VH : VW / a
  // On a narrow window the moon sits a little further in from the edge.
  const fx = a < 1 ? 0.7 : MOON[0]
  const x1 = VW / 2 + (fx - 0.5) * wv
  const y1 = VH / 2 + (MOON[1] - 0.5) * hv
  return [Math.round((x1 - MOON[0] * VW) / C) * C, Math.round((y1 - MOON[1] * VH) / C) * C]
}

function layoutRules(): string {
  let css = ''
  for (const v of VIEWS) {
    const [dx, dy] = moonShift(v.a)
    css += `@media ${v.q}{.mn{transform:translate(${dx}px,${dy}px)}}`
  }
  return css
}

function build(): string {
  const s = sky()
  const c = clouds()
  const st = stars()
  const style =
    `rect,path{shape-rendering:crispEdges}` +
    CRISP_CSS +
    c.css +
    st.css +
    layoutRules() +
    cellRules(VW, VH, 'bz') +
    `@media (prefers-reduced-motion:reduce){*{animation:none!important}}`
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VW} ${VH}" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">` +
    `<style>${style}</style>` +
    `<defs>${ditherFilter(P, 'dither', VW, VH)}${crispFilter()}${bayerPattern(P, 'bay', 8, C)}${s.defs}${c.defs}</defs>` +
    `<g filter="url(#dither)" style="isolation:isolate">` +
    s.body +
    crisp(st.body) +
    crisp(moon()) +
    c.body +
    `<g class="bz" style="mix-blend-mode:plus-lighter"><rect x="-4000" y="-4000" width="12000" height="10000" fill="url(#bay)"/></g>` +
    `</g></svg>`
  )
}

export const SCENE = build()
