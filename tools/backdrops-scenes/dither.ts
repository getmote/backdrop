// Shared parts of the dithered scenes.
// A scene paints grey shapes where each grey names one place on one material's ramp of inks (water, koi, sand...).
// A screen-fixed Bayer tile is added on top with plus-lighter, and one filter cuts the sum into levels and gives each
// level its ink. So every material keeps its own inks, the dither stays square to the screen whatever moves under it,
// and the cells stay about 4 CSS pixels on any window. Motion is stepped on one shared clock of FPS ticks a second, so
// the filter runs a few times a second and not on every frame.
//
// Two things make stray pixels, and every scene guards against both:
// - Edges. Chrome draws with the GPU, which ignores shape-rendering:crispEdges, so on any window but the scene's own
//   size every edge is anti-aliased. An edge pixel's grey then lies between the two shapes' greys and lands on
//   whatever inks sit between them in the table: a pale or dark line round a figure, a rim round a petal. A layer of
//   figures drawn over nothing goes through `crisp` (see crispFilter), which makes each pixel wholly in or out, so its
//   edges keep the figure's own greys.
// - Greys between levels on small things. The Bayer tile turns a grey between two levels into a pattern of the two
//   inks, which is right for a sky but breaks a speck, a petal, a blade or a band of fur into odd cells. Cell art and
//   anything a few cells across takes whole levels (`ink`, `band`), so the tile cannot change it.

export const FPS = 12
export const TICK = 1 / FPS

/** Inks of every material in one table. `start` is where a material's levels begin, `size` how many it has. */
export type Palette = { total: number; start: Record<string, number>; size: Record<string, number>; inks: string[] }

export function palette(groups: [string, string[]][]): Palette {
  const start: Record<string, number> = {}
  const size: Record<string, number> = {}
  const inks: string[] = []
  for (const [name, list] of groups) {
    start[name] = inks.length
    size[name] = list.length
    inks.push(...list)
  }
  return { total: inks.length, start, size, inks }
}

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v))
const byte = (v: number) => Math.round(clamp(v) * 255).toString(16).padStart(2, '0')
const greyOf = (level: number, total: number) => {
  const b = byte(level / total)
  return `#${b}${b}${b}`
}

/** The grey for value v (0 to 1) on a material's ramp. `span` is how many levels v spans, n - 1 by default. */
export function grey(p: Palette, mat: string, v: number, span = (p.size[mat] ?? 1) - 1): string {
  return greyOf((p.start[mat] ?? 0) + clamp(v) * span, p.total)
}

/** The grey that adds `dv` of a material's ramp on top of a shape already painted on it (no band offset). */
export function lift(p: Palette, mat: string, dv: number, span = (p.size[mat] ?? 1) - 1): string {
  return greyOf(Math.max(0, dv) * span, p.total)
}

/** The bytes the Bayer tile adds (see bayerPattern), smallest and largest, over tiles of 4 and 8. */
function tileBytes(total: number): [number, number] {
  const bytes = [4, 8].flatMap(order =>
    Array.from({ length: order * order }, (_, t) => Math.round(clamp((0.1 + 0.8 * (1 - (t + 0.5) / (order * order))) / total) * 255)),
  )
  return [Math.min(...bytes), Math.max(...bytes)]
}

/**
 * One ink of a material, flat, whatever the Bayer tile adds: a grey whose byte, plus any byte the tile adds, still
 * falls on this level. A twentieth of a level up where that holds; where rounding to bytes leaves less room than
 * that (a long table), the byte with the most room on both sides.
 */
export function ink(p: Palette, mat: string, k: number): string {
  const level = (p.start[mat] ?? 0) + k
  const [lo, hi] = tileBytes(p.total)
  const room = (b: number) => Math.min(((b + lo) * p.total) / 255 - level, level + 1 - ((b + hi) * p.total) / 255)
  let b = Math.round(clamp((level + 0.05) / p.total) * 255)
  if (room(b) <= 1e-6) {
    for (let c = Math.floor((level * 255) / p.total) - 2; c <= Math.ceil(((level + 1) * 255) / p.total) + 2; c++) if (c >= 0 && c <= 255 && room(c) > room(b)) b = c
  }
  const h = b.toString(16).padStart(2, '0')
  return `#${h}${h}${h}`
}

/** The flat ink nearest value v (0 to 1) on a material's ramp: for cell art, whose bands the tile must not break. */
export function band(p: Palette, mat: string, v: number): string {
  return ink(p, mat, Math.round(clamp(v) * ((p.size[mat] ?? 1) - 1)))
}

/**
 * The filter that keeps a layer's edges whole: every pixel is either in (its alpha below a half goes) or out, and
 * keeps its colour, so an anti-aliased edge never carries a grey between the layer and what lies under it. Put it on
 * a group of figures drawn over nothing, outside any transform that moves them, and with no blend modes inside.
 * Use it through `crisp`, with CRISP_CSS in the scene's style.
 */
export function crispFilter(id = 'cr'): string {
  return (
    `<filter id="${id}" color-interpolation-filters="sRGB">` +
    `<feComponentTransfer><feFuncA type="discrete" tableValues="0 1"/></feComponentTransfer></filter>`
  )
}

/**
 * Chrome, drawing an inline SVG, applies the filter after the edges are anti-aliased once a blended or filtered layer
 * earlier in the scene overlaps the group, so the snap does nothing. A group of its own on the compositor
 * (will-change) always gets the filter on its own pixels. An SVG in an <img> is right either way. will-change is not
 * an animation, so reduced motion keeps it.
 */
export const CRISP_CSS = '.ck{will-change:transform}'

/** A layer of figures drawn over nothing, kept whole at its edges (see crispFilter). */
export const crisp = (inner: string, id = 'cr') => `<g class="ck" filter="url(#${id})">${inner}</g>`

/**
 * A cell of fur that differs from all four of its neighbours in the same part and ink takes their most common level,
 * so the shading falls in clean bands. Cells marked keep (an eye, a nose, ear tips) stay as drawn. `o` is the part.
 */
export type Lit<M> = { o: number; mat: M; lv: number; keep: boolean }
export function settle<M>(lit: (Lit<M> | null)[][]): void {
  const sides: [number, number][] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]
  for (let sweep = 0; sweep < 2; sweep++) {
    const next = lit.map(row => row.map(c => c?.lv ?? 0))
    lit.forEach((row, y) =>
      row.forEach((c, x) => {
        if (c === null || c.keep) return
        const near = sides.map(([dx, dy]) => lit[y + dy]?.[x + dx]).filter((n): n is Lit<M> => n != null && n.o === c.o && n.mat === c.mat && !n.keep)
        if (near.length < 3 || near.some(n => n.lv === c.lv)) return
        const count = new Map<number, number>()
        for (const n of near) count.set(n.lv, (count.get(n.lv) ?? 0) + 1)
        const best = [...count].sort((a, b) => b[1] - a[1] || Math.abs(a[0] - c.lv) - Math.abs(b[0] - c.lv))[0]
        if (best) (next[y] as number[])[x] = best[0]
      }),
    )
    lit.forEach((row, y) => row.forEach((c, x) => c && (c.lv = next[y]?.[x] ?? c.lv)))
  }
}

/** The filter that turns greys into inks. */
export function ditherFilter(p: Palette, id: string, w: number, h: number): string {
  const channel = (i: number) =>
    p.inks.map(c => (parseInt(c.slice(1 + i * 2, 3 + i * 2), 16) / 255).toFixed(3)).join(' ')
  return (
    `<filter id="${id}" filterUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${h}" color-interpolation-filters="sRGB">` +
    `<feComponentTransfer><feFuncR type="discrete" tableValues="${channel(0)}"/><feFuncG type="discrete" tableValues="${channel(1)}"/>` +
    `<feFuncB type="discrete" tableValues="${channel(2)}"/><feFuncA type="discrete" tableValues="1"/></feComponentTransfer></filter>`
  )
}

const B4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]
const B8 = [
  0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22,
  3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21,
]

/**
 * The Bayer tile as a pattern: a cell picks the next ink up where the value's fraction passes the cell's threshold.
 * The added grey is kept between 0.1 and 0.9 of a level, so rounding to bytes never tips a grey into the next
 * material's levels.
 */
export function bayerPattern(p: Palette, id: string, order: 4 | 8, cell: number): string {
  const table = order === 4 ? B4 : B8
  const n = order * order
  let rects = ''
  for (let i = 0; i < n; i++) {
    const b = ((table[i] ?? 0) + 0.5) / n
    rects += `<rect x="${(i % order) * cell}" y="${Math.floor(i / order) * cell}" width="${cell}" height="${cell}" fill="${greyOf(0.1 + 0.8 * (1 - b), p.total)}"/>`
  }
  return `<pattern id="${id}" width="${order * cell}" height="${order * cell}" patternUnits="userSpaceOnUse">${rects}</pattern>`
}

/**
 * CSS that keeps the dither cells near the same size in CSS pixels on any window: the scene scales with the window
 * (viewBox, slice), and `.bz` scales the tile back by the inverse. `w` and `h` are the viewBox size.
 */
export function cellRules(w: number, h: number, cls: string, extra = 1): string {
  const ups = [1.12, 1.25, 1.4, 1.6, 1.8, 2, 2.3, 2.7, 3.2]
  const downs = [0.9, 0.8, 0.7, 0.6, 0.5, 0.42, 0.35]
  let css = `.${cls}{transform:scale(${num(extra)})}`
  ups.forEach((s, i) => {
    const next = ups[i + 1] ?? s * 1.15
    css += `@media (min-width:${Math.round(w * s)}px),(min-height:${Math.round(h * s)}px){.${cls}{transform:scale(${num(extra / Math.sqrt(s * next))})}}`
  })
  // Below the scene's own size: both sides strictly under, so a window of exactly that size keeps scale 1.
  let hi = 1
  for (const s of downs) {
    css += `@media (max-width:${num(w * hi - 0.02, 2)}px) and (max-height:${num(h * hi - 0.02, 2)}px){.${cls}{transform:scale(${num(extra / Math.sqrt(hi * s))})}}`
    hi = s
  }
  return css
}

/** A number for SVG and CSS: three decimals at most, no trailing zeros. */
export function num(v: number, places = 3): string {
  const s = v.toFixed(places)
  return s.includes('.') ? s.replace(/0+$/, '').replace(/[.]$/, '') : s
}

/**
 * A delay that puts an animation of `period` seconds at `phase` (0 to 1) at time zero, on the tick grid. Every delay
 * sits half a tick past its tick, so a stepped animation never lands on a step's edge and flips with rounding; every
 * stepped animation carries one, so all of them still step together.
 */
export function delayFor(phase: number, period: number): string {
  const ticks = Math.round((((phase % 1) + 1) % 1) * period * FPS) % Math.round(period * FPS)
  return `-${num((ticks + 0.5) / FPS, 4)}s`
}

/** The tick a delay from delayFor stands on, as a fraction of the period. */
export function phaseOf(delay: string, period: number): number {
  return (Math.floor(-parseFloat(delay) * FPS) / FPS) / period
}

/** The delay of a stepped animation that starts at its first frame. */
export const START = delayFor(0, 1)

/** Fixed pseudo random numbers, the same as the canvas scenes use. */
export const rnd = (i: number) => {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

/**
 * A plane wave: a field f(k . (x - centre) + phase + 2 pi t / period) as a repeating gradient on a large rect,
 * turned along k and slid one wavelength a period. `k` is in radians per scene unit; a negative period runs it
 * backwards. `grey(theta)` gives the grey at phase angle theta. The result is added with plus-lighter.
 */
export type Wave = {
  id: string
  k: [number, number]
  period: number
  phase: number
  grey: (theta: number) => string
  centre: [number, number]
  reach: number
}

export function wave(w: Wave): { defs: string; css: string; body: string } {
  const kl = Math.hypot(w.k[0], w.k[1])
  const lambda = (Math.PI * 2) / kl
  const deg = (Math.atan2(w.k[1], w.k[0]) * 180) / Math.PI
  const period = Math.abs(w.period)
  const shift = w.period > 0 ? -lambda : lambda
  let stops = ''
  for (let s = 0; s <= 16; s++) stops += `<stop offset="${num(s / 16, 4)}" stop-color="${w.grey(Math.PI * 2 * (s / 16) + w.phase)}"/>`
  const defs = `<linearGradient id="${w.id}" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${num(lambda, 3)}" y2="0" spreadMethod="repeat">${stops}</linearGradient>`
  const css =
    `@keyframes ${w.id}{from{transform:translateX(0)}to{transform:translateX(${num(shift, 3)}px)}}` +
    `.${w.id}{animation:${w.id} ${period}s steps(${Math.round(period * FPS)}) ${START} infinite}`
  const r = w.reach
  const body =
    `<g transform="translate(${num(w.centre[0], 2)} ${num(w.centre[1], 2)}) rotate(${num(deg, 3)})" style="mix-blend-mode:plus-lighter">` +
    `<rect class="${w.id}" x="${num(-r - lambda, 1)}" y="${-r}" width="${num(2 * r + 2 * lambda, 1)}" height="${2 * r}" fill="url(#${w.id})"/></g>`
  return { defs, css, body }
}

/** Keyframes for one sine over a period, sampled `n` times, scaled per element by --a (scene units). */
export function sineKeyframes(name: string, axis: 'X' | 'Y', n: number): string {
  let frames = ''
  for (let j = 0; j <= n; j++) frames += `${num((j / n) * 100, 4)}%{transform:translate${axis}(calc(var(--a) * ${num(Math.sin(Math.PI * 2 * (j / n)), 4)}px))}`
  return `@keyframes ${name}{${frames}}`
}
