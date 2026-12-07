// Summer: fireflies over a meadow at dusk, a deer grazing at the edge of it, in ordered dither on 4 pixel cells.
// The last warm light sits low behind a far tree line on the left, the sky deepens to blue overhead with the first
// faint stars, tall grass stands dark at the edges, and fireflies blink yellow green over the grass, each on its own
// slow clock, drifting a little. The deer grazes with its head down, now and then lifts it to look, flicks an ear,
// and flicks its tail before it lowers its head again.
//
// How it is built: sky, trees and meadow are grey gradients and stepped outlines; the grass is thin strokes; the deer
// is drawn cell by cell from round parts lit from behind on the left, and its poses (head down, half up, up, an ear
// back, the tail up) are whole layers swapped on and off, so every cell stays on the grid. A firefly is a cell or a
// small cross of cells switched on and off, never faded. Every grey is mapped to its ink by the shared dither (see
// dither.ts), and every motion steps on its 12 fps clock.

import { CRISP_CSS, FPS, type Lit, band, bayerPattern, cellRules, crisp, crispFilter, delayFor, ditherFilter, grey, ink, lift, num, palette, rnd, settle } from './dither.ts'

const VW = 1440
const VH = 900
const C = 4 // dither cell, in scene units
const T0 = 6 // the time the scene stands at with reduced motion
const TAU = Math.PI * 2

// Sky from deep blue to the warm band at the horizon, the land in cool blue greens, the deer in warm browns, a cream
// for its tail, and the fireflies from a dim olive to a pale yellow green.
const P = palette([
  ['sky', ['#0A1230', '#10204A', '#18305E', '#244670', '#3A6080', '#5E7E8C', '#9C9C84', '#D8B070', '#F4CC86']],
  ['land', ['#060A12', '#0A121C', '#101C28', '#182832', '#223636', '#304640', '#46583E']],
  ['deer', ['#100C12', '#241A1C', '#422A22', '#6E4428', '#A8682E', '#E0A456']],
  ['cream', ['#B8A68A', '#EEE2C8']],
  ['fly', ['#2E3A1A', '#6E8228', '#C4D84A', '#F4FAB4']],
])

type Pt = [number, number]

const HZ = 600 // the horizon, where the meadow meets the trees
const GLOW = { x: VW * 0.3, y: HZ } // where the light is going down, behind the trees
const DEER_X = 1120 // the deer's cell grid origin
const DEER_Y = 748 // the ground under the deer

/** Groups of same-grey paths, as one path each. */
function grouped(map: Map<string, string>, attr = 'fill'): string {
  return [...map].map(([g, d]) => `<path d="${d}" ${attr}="${g}"/>`).join('')
}

/** Cells as square dots: zero-length strokes, a short relative move each, in cells, one path per grey. */
function dots(cells: Map<string, [number, number][]>): string {
  let out = ''
  for (const [g, list] of cells) {
    list.sort((a, b) => a[1] - b[1] || a[0] - b[0])
    let d = ''
    let lx = 0
    let ly = 0
    list.forEach(([x, y], k) => {
      d += k === 0 ? `M${x} ${y}h0` : `m${x - lx} ${y - ly}h0`
      lx = x
      ly = y
    })
    out += `<path d="${d.replace(/ -/g, '-')}" stroke="${g}"/>`
  }
  return `<g transform="scale(${C}) translate(.5 .5)" stroke-width="1" stroke-linecap="square" fill="none">${out}</g>`
}

/** The tick of its period a stepped animation with this delay stands on at T0. */
const tickAt = (delay: string, n: number) => (Math.floor(-parseFloat(delay) * FPS) + T0 * FPS) % n

/** Where an animation of `samples` keyframes stepping every `every` ticks stands at T0, as a fraction of its period. */
function phaseAt(delay: string, period: number, every: number): number {
  const n = Math.round(period * FPS)
  return (Math.floor(tickAt(delay, n) / every) * every) / n
}

/** Opacity keyframes: on inside the tick windows, off outside, switched at whole ticks (run with step-end). */
function blink(name: string, n: number, on: [number, number][]): string {
  const marks = new Set<number>([0])
  on.forEach(([a, b]) => {
    marks.add(a)
    if (b < n) marks.add(b)
  })
  let k = ''
  ;[...marks].sort((a, b) => a - b).forEach(t => (k += `${num((t / n) * 100, 4)}%{opacity:${isOn(on, t) ? 1 : 0}}`))
  return `@keyframes ${name}{${k}100%{opacity:${isOn(on, n - 1) ? 1 : 0}}}`
}

const isOn = (on: [number, number][], t: number) => on.some(([a, b]) => t >= a && t < b)

// ---------------------------------------------------------------------------------------------------------------
// Sky, trees and meadow

function sky(): { defs: string; body: string; stars: string } {
  let stops = ''
  for (let s = 0; s <= 16; s++) {
    const y = s / 16
    stops += `<stop offset="${num(y, 4)}" stop-color="${grey(P, 'sky', 0.02 + 0.54 * y ** 2.2)}"/>`
  }
  // The warm light: a tight band on the horizon and a broad one over it. Sky, band and broad glow added together
  // stay within the sky's own inks.
  let band = ''
  let broad = ''
  for (let s = 0; s <= 10; s++) {
    band += `<stop offset="${num(s / 10, 3)}" stop-color="${lift(P, 'sky', 0.33 * (1 - s / 10) ** 1.5)}"/>`
    broad += `<stop offset="${num(s / 10, 3)}" stop-color="${lift(P, 'sky', 0.1 * (1 - s / 10) ** 1.2)}"/>`
  }
  const defs =
    `<linearGradient id="sk" gradientUnits="userSpaceOnUse" x1="0" y1="-20" x2="0" y2="${HZ + 10}">${stops}</linearGradient>` +
    `<radialGradient id="gb" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1">${band}</radialGradient>` +
    `<radialGradient id="gw" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1">${broad}</radialGradient>`
  let body = `<rect x="-400" y="-400" width="${VW + 800}" height="${HZ + 420}" fill="url(#sk)"/>`
  body +=
    `<ellipse cx="0" cy="0" rx="1" ry="1" fill="url(#gb)" transform="translate(${GLOW.x} ${GLOW.y}) scale(760 200)" style="mix-blend-mode:plus-lighter"/>` +
    `<ellipse cx="0" cy="0" rx="1" ry="1" fill="url(#gw)" transform="translate(${GLOW.x} ${GLOW.y}) scale(1500 520)" style="mix-blend-mode:plus-lighter"/>`
  // The first faint stars, high in the blue.
  const stars = new Map<string, [number, number][]>()
  for (let i = 0; i < 18; i++) {
    const x = Math.round((rnd(i * 5 + 401) * VW) / C)
    const y = Math.round((rnd(i * 5 + 402) ** 1.3 * HZ * 0.38) / C)
    const g = ink(P, 'sky', rnd(i * 5 + 403) > 0.75 ? 4 : 3)
    stars.set(g, [...(stars.get(g) ?? []), [x, y]])
  }
  return { defs, body, stars: dots(stars) }
}

/** A tree line on the horizon: round crowns, taller at the edges, low where the light goes down. */
function treeLine(seed: number, v: number, tall: number): string {
  const crowns: [number, number, number][] = []
  let x = -80
  let i = 0
  while (x < VW + 80) {
    const edge = Math.min(1, Math.abs(x - VW / 2) / (VW / 2))
    const gap = 0.45 + 0.55 * Math.min(1, Math.abs(x - GLOW.x) / 300)
    const r = 20 + 28 * rnd(seed + i * 3)
    const h = (16 + 64 * edge ** 1.3 + 24 * rnd(seed + i * 3 + 1)) * tall * gap
    crowns.push([x, r, h])
    x += r * (0.8 + 0.6 * rnd(seed + i * 3 + 2))
    i++
  }
  const step = 2 * C
  let d = `M-40 ${HZ + 16}`
  for (let px = -40; px <= VW + 40; px += step) {
    let top = HZ - 6 * tall
    for (const [cx, r, h] of crowns) {
      const dx = px + step / 2 - cx
      if (Math.abs(dx) < r) top = Math.min(top, HZ - h + r - Math.sqrt(r * r - dx * dx))
    }
    top += C * Math.round(rnd(seed + px) * 1.4 - 0.2)
    d += `V${Math.round(top / C) * C}h${step}`
  }
  return `<path d="${d}V${HZ + 16}z" fill="${band(P, 'land', v)}"/>`
}

function meadow(): { defs: string; body: string } {
  const at = (y: number) => 0.6 - 0.56 * Math.min(1, Math.max(0, y)) ** 0.55
  let stops = ''
  for (let s = 0; s <= 10; s++) stops += `<stop offset="${num(s / 10, 3)}" stop-color="${grey(P, 'land', at(s / 10))}"/>`
  let pool = ''
  for (let s = 0; s <= 8; s++) pool += `<stop offset="${num(s / 8, 3)}" stop-color="${lift(P, 'land', 0.16 * (1 - s / 8) ** 1.5)}"/>`
  const defs =
    `<linearGradient id="md" gradientUnits="userSpaceOnUse" x1="0" y1="${HZ}" x2="0" y2="${VH}">${stops}</linearGradient>` +
    `<radialGradient id="mp" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1">${pool}</radialGradient>`
  const xs = Array.from({ length: 25 }, (_, i) => (i / 24) * (VW + 200) - 100)
  const top = xs.map(x => `${num(x, 1)} ${num(HZ + 3 + 3 * Math.sin(x / 170 + 2) + 2 * Math.sin(x / 67), 1)}`)
  let body = `<path d="M${top.join('L')}L${VW + 100} ${VH + 300}L-100 ${VH + 300}Z" fill="url(#md)"/>`
  // The light lying on the far meadow under the glow.
  body += `<ellipse cx="0" cy="0" rx="1" ry="1" fill="url(#mp)" transform="translate(${GLOW.x + 60} ${HZ + 26}) scale(460 60)" style="mix-blend-mode:plus-lighter"/>`
  // Tufts: short dashes lighter and darker than the meadow, thick at the sides, few under the chat.
  const tufts = new Map<string, [number, number][]>()
  for (let i = 0; i < 360; i++) {
    const u = rnd(i * 3 + 11)
    const side = Math.min(u, 1 - u)
    if (side > 0.28 && rnd(i * 3 + 12) > 0.25) continue
    const yn = rnd(i * 3 + 13) ** 1.4
    const y = HZ + 10 + (VH - HZ - 10) * yn
    const v = Math.max(0, Math.min(1, at(yn) + (rnd(i + 707) > 0.5 ? 0.17 : -0.17)))
    // Two cells in one flat ink, so the tile never breaks a tuft into odd cells.
    const g = band(P, 'land', v)
    const cx = Math.round((u * VW) / C)
    const cy = Math.round(y / C)
    const add: [number, number][] = [[cx, cy], [cx + 1, cy]]
    tufts.set(g, [...(tufts.get(g) ?? []), ...add])
  }
  body += dots(tufts)
  // A swale: the meadow dips, and a nearer rise comes up in front of it, its crest catching the last of the sky.
  let rs = ''
  ;[
    [0, 0.37],
    [0.1, 0.22],
    [1, 0.04],
  ].forEach(([o, v]) => (rs += `<stop offset="${o}" stop-color="${grey(P, 'land', v ?? 0)}"/>`))
  const crest = Array.from({ length: 27 }, (_, i) => {
    const x = (i / 26) * (VW + 120) - 60
    return `${Math.round(x)} ${Math.round(690 + 14 * Math.sin(x / 230 + 0.5) + 8 * Math.sin(x / 97))}`
  })
  body += `<path d="M${crest.join('L')}L${VW + 60} ${VH + 40}L-60 ${VH + 40}Z" fill="url(#rs)"/>`
  // Darker clumps of grass out on the meadow at the sides.
  let clumps = ''
  for (let i = 0; i < 16; i++) {
    const u = rnd(i * 5 + 901) * 0.3
    const cx = rnd(i * 5 + 902) < 0.5 ? u * VW : VW - u * VW
    const cy = 630 + 120 * rnd(i * 5 + 903)
    for (let k = 0; k < 5; k++) {
      const h = 6 + 14 * rnd(i * 31 + k) * (0.5 + (cy - 600) / 300)
      clumps += `M${Math.round(cx + (k - 2) * 5)} ${Math.round(cy)}l${Math.round((k - 2) * 2)} ${Math.round(-h)}`
    }
  }
  body += `<path d="${clumps}" fill="none" stroke-width="${C}" stroke="${ink(P, 'land', 0)}"/>`
  return { defs: defs + `<linearGradient id="rs" gradientUnits="userSpaceOnUse" x1="0" y1="676" x2="0" y2="${VH}">${rs}</linearGradient>`, body }
}

// ---------------------------------------------------------------------------------------------------------------
// Grass: thin dark blades rising from the bottom, tall at the edges and short under the chat, some with a seed head.
// The tall grass at each side sways a very little on its own slow clock.

const SWAY = [12, 15] // seconds; 12 samples each, a step every 3 ticks
const SWAY_DEG = 1.1

type Blades = { strokes: Map<string, string>; heads: string }

function grass(): { left: string; right: string; mid: string; deer: string; css: string } {
  const make = (): Blades => ({ strokes: new Map(), heads: '' })
  const left = make()
  const right = make()
  const mid = make()
  const blade = (x: number, y: number, h: number, lean: number) =>
    `M${Math.round(x)} ${Math.round(y)}q${Math.round(lean * 0.25)} ${Math.round(-h * 0.6)} ${Math.round(lean)} ${Math.round(-h)}`
  for (let i = 0; i < 330; i++) {
    const side = rnd(i * 5 + 21) < 0.5 ? -1 : 1
    const u = rnd(i * 5 + 22) ** 0.7
    const x = VW / 2 + side * u * (VW / 2 + 30)
    const edge = Math.min(1, Math.abs(x - VW / 2) / (VW / 2))
    const y = VH + 8 - 46 * rnd(i * 5 + 23) ** 2
    const h = 14 + 34 * rnd(i * 5 + 24) + 190 * edge ** 1.7 * rnd(i * 5 + 25) ** 0.7
    const lean = (rnd(i * 5 + 26) - 0.5 + 0.25 * side) * 0.32 * h
    const g = ink(P, 'land', y < VH - 20 ? 1 : 0)
    const bunch = edge < 0.45 ? mid : side < 0 ? left : right
    bunch.strokes.set(g, (bunch.strokes.get(g) ?? '') + blade(x, y, h, lean))
    // A seed head on some of the tall ones: a thicker stroke down from the tip.
    if (h > 100 && rnd(i * 5 + 27) < 0.4) bunch.heads += `M${Math.round(x + lean)} ${Math.round(y - h)}l${Math.round(-lean * 0.06)} 16`
  }
  const pack = (s: Blades) =>
    `<g fill="none" stroke-width="${C}">${grouped(s.strokes, 'stroke')}</g>` +
    (s.heads ? `<path d="${s.heads}" fill="none" stroke-width="7" stroke="${ink(P, 'land', 0)}"/>` : '')
  // Grass round the deer's hooves, so it stands in the meadow, not on it.
  let tuft = ''
  for (let i = 0; i < 46; i++) {
    const x = DEER_X - 70 + 330 * rnd(i * 3 + 501)
    const y = DEER_Y + 6 + 10 * rnd(i * 3 + 502)
    const h = 16 + 30 * rnd(i * 3 + 503)
    tuft += blade(x, y, h, (rnd(i * 3 + 504) - 0.5) * 0.5 * h)
  }
  const deer = `<path d="${tuft}" fill="none" stroke-width="${C}" stroke="${band(P, 'land', 0.16)}"/>`
  let kf = ''
  for (let j = 0; j <= 12; j++) kf += `${num((j / 12) * 100, 3)}%{transform:skewX(${num(SWAY_DEG * Math.sin(TAU * (j / 12)), 3)}deg)}`
  let css = `@keyframes gs{${kf}}`
  const delays = SWAY.map((p, i) => delayFor(0.3 + 0.4 * i, p))
  SWAY.forEach((p, i) => (css += `.g${i}{animation:gs ${p}s steps(${(p * FPS) / 12 / 3}) ${delays[i]} infinite}`))
  // Skewed about the bottom edge, so the roots stay put; at rest each side stands where it is at T0.
  const sway = (i: number, inner: string) => {
    const p = SWAY[i] ?? 12
    const a = SWAY_DEG * Math.sin(TAU * phaseAt(delays[i] ?? '0s', p, 3))
    return `<g transform="translate(0 ${VH})"><g class="g${i}" transform="skewX(${num(a, 3)})"><g transform="translate(0 ${-VH})">${inner}</g></g></g>`
  }
  return { left: sway(0, pack(left)), right: sway(1, pack(right)), mid: pack(mid), deer, css }
}

// ---------------------------------------------------------------------------------------------------------------
// Fireflies. Each flashes on its own period (3 to 7.5 s, about as males do in flight), in one of three shapes: a
// short flash, a long slow one, or a double, so a fifth of them are lit at any moment. A near one is a dim cell, then a
// bright cell with a faint cross round it, then the dim cell again; a far one is a single cell switched on and off.
// They gather along the far tree line and in the tall grass at the sides, with a few over the open meadow and none
// low in the middle, under the chat. They drift in slow figures of eight, a few groups each on its own clock.

const FLY_PERIODS = [3, 3.5, 4.5, 5.5, 6.5, 7.5]
// Tick windows inside a period: [dim, bright].
type Win = [number, number][]
const FLASHES: [Win, Win][] = [
  [[[0, 10]], [[2, 7]]],
  [[[0, 18]], [[3, 13]]],
  [[[0, 6], [14, 21]], [[1, 5], [15, 19]]],
]
const DRIFTS = [20, 24, 28, 32] // seconds; 16 samples, a step every 3 ticks
const DRIFT_GROUPS = 8 // fireflies share a drift by group: two phases of each period

/** Where firefly i sits: along the tree line, in the side grass, or over the open meadow. */
function flyAt(i: number): Pt {
  const r = (k: number) => rnd(i * 11 + k)
  const zone = r(1)
  if (zone < 0.36) return [r(2) * VW, HZ - 34 + 54 * r(3) ** 1.3]
  if (zone < 0.84) {
    const u = r(2) ** 0.8 * 380
    return [r(4) < 0.5 ? u : VW - u, 640 + 220 * r(3)]
  }
  const u = r(2)
  return [u < 0.5 ? 60 + u * 2 * 480 : VW - 60 - (u - 0.5) * 2 * 480, HZ + 20 + 90 * r(3)]
}

function fireflies(): { back: string; front: string; css: string; defs: string } {
  const used = new Set<string>()
  const back: string[] = Array.from({ length: DRIFT_GROUPS }, () => '')
  const front: string[] = Array.from({ length: DRIFT_GROUPS }, () => '')
  for (let i = 0; i < 125; i++) {
    const [x, y] = flyAt(i)
    const near = y > 690
    const pi = Math.floor(rnd(i * 7 + 4) * FLY_PERIODS.length)
    const fi = rnd(i * 7 + 5) < 0.55 ? 0 : rnd(i * 7 + 6) < 0.6 ? 1 : 2
    const period = FLY_PERIODS[pi] ?? 4.5
    const pair = `${pi}${fi}`
    used.add(pair)
    const [dim, bright] = FLASHES[fi] ?? [[], []]
    const bd = delayFor(rnd(i * 7 + 8), period)
    const t = tickAt(bd, Math.round(period * FPS))
    // Off by default (see the style); one lit at T0 says so itself, for reduced motion.
    const use = (id: string, cls: string, on: boolean) =>
      `<use href="#${id}" x="${Math.round(x / C) * C}" y="${Math.round(y / C) * C}" class="${cls}" style="animation-delay:${bd}${on ? ';opacity:1' : ''}"/>`
    const el = near ? use('fb', `b${pair}`, isOn(dim, t)) + use('fa', `a${pair}`, isOn(bright, t)) : use('ka', `b${pair}`, isOn(dim, t))
    const gi = i % DRIFT_GROUPS
    if (y < DEER_Y - 20) back[gi] += el
    else front[gi] += el
  }
  // Each group drifts in its own slow figure of eight; at rest it stands where it is at T0.
  const drift = (list: string[]) =>
    list
      .map((inner, gi) => {
        if (inner === '') return ''
        const dp = DRIFTS[gi % DRIFTS.length] ?? 20
        const dd = delayFor(0.13 + 0.37 * gi, dp)
        const ph = TAU * phaseAt(dd, dp, 3)
        const a = 8 + 2 * (gi % 3)
        const b = 4 + (gi % 4)
        return `<g class="w${gi % DRIFTS.length}" style="--a:${a};--b:${b};animation-delay:${dd}" transform="translate(${num(a * Math.sin(ph), 2)} ${num(b * Math.sin(2 * ph), 2)})">${inner}</g>`
      })
      .join('')
  let css = `.fl use{opacity:0}`
  for (const pair of used) {
    const period = FLY_PERIODS[Number(pair[0])] ?? 4.5
    const n = Math.round(period * FPS)
    const [dim, bright] = FLASHES[Number(pair[1])] ?? [[], []]
    css += blink(`b${pair}`, n, dim) + blink(`a${pair}`, n, bright)
    css += `.b${pair}{animation:b${pair} ${period}s step-end infinite}.a${pair}{animation:a${pair} ${period}s step-end infinite}`
  }
  let wd = ''
  for (let j = 0; j <= 16; j++) {
    const th = TAU * (j / 16)
    wd += `${num((j / 16) * 100, 4)}%{transform:translate(calc(var(--a) * ${num(Math.sin(th), 4)}px),calc(var(--b) * ${num(Math.sin(2 * th), 4)}px))}`
  }
  css += `@keyframes wd{${wd}}`
  DRIFTS.forEach((p, i) => (css += `.w${i}{animation:wd ${p}s steps(${(p * FPS) / 16 / 3}) infinite}`))
  const cell = 'M-2-2h4v4h-4z'
  const cross = 'M-6-2h4v4h-4zM2-2h4v4h-4zM-2-6h4v4h-4zM-2 2h4v4h-4z'
  const defs =
    `<path id="fb" d="${cell}" fill="${ink(P, 'fly', 2)}"/>` +
    `<g id="fa"><path d="${cross}" fill="${ink(P, 'fly', 0)}"/><path d="${cell}" fill="${ink(P, 'fly', 3)}"/></g>` +
    `<path id="ka" d="${cell}" fill="${ink(P, 'fly', 2)}"/>`
  return { back: `<g class="fl">${drift(back)}</g>`, front: `<g class="fl">${drift(front)}</g>`, css, defs }
}

// ---------------------------------------------------------------------------------------------------------------
// The deer, a white-tailed doe facing left towards the light, drawn in cells from a few round masses like the rabbit
// and the fox: a deep chest and shoulder, the barrel, a rounded haunch, a neck that thickens into the shoulder, a soft
// head with a muzzle and big ears, and thin legs with a knee in front and a hock angle behind. The ground is at
// y = 0, y runs down. The light is low behind it on the left, so the masses are lit from the left and their left
// edges catch a warm rim, brightest high up against the sky.

type Hit = { nx: number; ny: number; nz: number }
type HitFn = (x: number, y: number) => Hit | null
type Ear = [Pt, Pt, Pt] // base, widest point, tip
type DPart = {
  layer: string
  hit: HitFn
  far?: boolean // on the far side, a shade darker
  seam?: boolean // a mass in front: the cells of the masses behind it darken where they touch it
  dark?: (x: number, y: number) => boolean
  cream?: (x: number, y: number, h: Hit) => boolean
}

const LIGHT = (() => {
  const l = [-0.8, -0.4, 0.45]
  const m = Math.hypot(l[0] ?? 0, l[1] ?? 0, l[2] ?? 0)
  return l.map(c => c / m)
})()

function ell(cx: number, cy: number, rx: number, ry: number): HitFn {
  return (x, y) => {
    const dx = (x - cx) / rx
    const dy = (y - cy) / ry
    const d2 = dx * dx + dy * dy
    return d2 <= 1 ? { nx: dx, ny: dy, nz: Math.sqrt(1 - d2) } : null
  }
}

/** A tube along a polyline with a radius at each point. */
function tube(pts: Pt[], rad: number[]): HitFn {
  return (x, y) => {
    let best: Hit | null = null
    let score = 1
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, ay] = pts[i] ?? [0, 0]
      const [bx, by] = pts[i + 1] ?? [0, 0]
      const vx = bx - ax
      const vy = by - ay
      const t = Math.min(1, Math.max(0, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy)))
      const r = (rad[i] ?? 1) + ((rad[i + 1] ?? 1) - (rad[i] ?? 1)) * t
      const dx = (x - ax - t * vx) / r
      const dy = (y - ay - t * vy) / r
      const d = Math.hypot(dx, dy)
      if (d <= score) {
        score = d
        best = { nx: dx, ny: dy, nz: Math.sqrt(1 - d * d) }
      }
    }
    return best
  }
}

const or =
  (...fns: HitFn[]): HitFn =>
  (x, y) => {
    let best: Hit | null = null
    for (const f of fns) {
      const h = f(x, y)
      if (h && (!best || h.nz > best.nz)) best = h
    }
    return best
  }

const hoof = (_x: number, y: number) => y > -1.8

// Back to front: where masses overlap, the later one owns the cell. The near front leg stands a little forward and
// the far hind leg a little under the body, so the doe stands at rest, not square like a table.
const BODY: DPart[] = [
  { layer: 'b', far: true, dark: hoof, hit: or(tube([[18, -28], [18, -16], [19, -4], [19.5, 0]], [2.8, 1.5, 1, 1.2]), ell(18, -16, 1.7, 2)) },
  {
    layer: 'b',
    far: true,
    dark: hoof,
    hit: or(tube([[46, -36], [44, -15]], [3, 1.4]), tube([[39, -29], [44, -14.5], [41.5, -4], [41, 0]], [3.6, 1.5, 1, 1.2])),
  },
  { layer: 'b', hit: or(ell(29, -37, 15, 10), ell(30, -41, 14, 7.5)) },
  { layer: 'b', seam: true, hit: ell(43, -40, 10.5, 11) },
  { layer: 'b', hit: or(ell(14, -37, 10, 11.5), ell(18, -42, 8, 7)) },
  { layer: 'b', seam: true, dark: hoof, hit: or(tube([[12, -30], [11, -16], [9.5, -4], [9, 0]], [3.4, 1.6, 1.05, 1.25]), ell(11, -16, 1.9, 2.1)) },
  {
    layer: 'b',
    seam: true,
    dark: hoof,
    hit: or(tube([[51, -36], [49.5, -15]], [3.6, 1.6]), tube([[44, -29], [49.5, -14.5], [47.5, -4], [47, 0]], [4.4, 1.7, 1.05, 1.25]), ell(50, -15, 1.6, 1.8)),
  },
]
const TAIL_DOWN: DPart = { layer: 't0', hit: tube([[52.5, -46], [54.5, -39]], [2.4, 1.9]) }
const TAIL_UP: DPart = { layer: 't1', hit: tube([[52.5, -46], [57, -52]], [2.6, 2.3]), cream: (_x, _y, h) => h.nx < 0.15 }

type Pose = { neck: Pt[]; cranium: Pt; cheek: Pt; muzzle: [Pt, Pt]; eye: Pt; farEar: Ear; nearEar: Ear }

/** The neck and head in a pose: a neck thick at the shoulder, a round cranium and cheek, a tapered muzzle with a dark
 * nose, an eye, and big ears, the near one in its own layer. */
function head(layer: string, earLayer: string, q: Pose): DPart[] {
  const [nx, ny] = q.muzzle[1]
  const dark = (x: number, y: number) => Math.hypot(x - q.eye[0], y - q.eye[1]) < 0.9 || Math.hypot(x - nx, y - ny) < 1.4
  return [
    { layer, far: true, hit: tube(q.farEar, [1.3, 2.2, 0.6]) },
    { layer, hit: tube(q.neck, [8, 5.2, 4.2]) },
    { layer, hit: or(ell(q.cranium[0], q.cranium[1], 4.6, 4.2), ell(q.cheek[0], q.cheek[1], 3.8, 3.1), tube(q.muzzle, [3.2, 2.1])), dark },
    { layer: earLayer, seam: true, hit: tube(q.nearEar, [1.6, 2.6, 0.8]) },
  ]
}

const DOWN = head('h0', 'h0', {
  neck: [[15, -42], [9, -33], [4, -22]],
  cranium: [2, -17],
  cheek: [0.5, -15],
  muzzle: [[1, -15], [-1, -6]],
  eye: [-0.5, -18],
  farEar: [[1, -21], [0, -25], [-1.5, -27.5]],
  nearEar: [[4, -20], [7, -23], [10, -25]],
})
const MID = head('h1', 'h1', {
  neck: [[15, -42], [8, -48], [3, -50]],
  cranium: [0, -52],
  cheek: [-1, -49.5],
  muzzle: [[-2, -50.5], [-8, -45.5]],
  eye: [-2.2, -52.4],
  farEar: [[-1, -56], [-1.5, -60], [-2.5, -63]],
  nearEar: [[2, -55], [5, -59], [7, -62.5]],
})
const UP_POSE: Pose = {
  neck: [[15, -42], [10, -54], [7, -62]],
  cranium: [5, -66],
  cheek: [4, -63.5],
  muzzle: [[3, -64.5], [-4, -61]],
  eye: [2.6, -66.6],
  farEar: [[4, -70], [4, -74], [3, -77.5]],
  nearEar: [[7, -69], [10, -73], [12.5, -77]],
}
const UP = head('h2', 'e0', UP_POSE)
const UP_FLICK = head('h2', 'e1', { ...UP_POSE, nearEar: [[7, -69], [11, -71.5], [14.5, -73.5]] })

const X0 = -20
const X1 = 64
const Y0 = -86
const SIDES: Pt[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
]

/** One layer of the deer, lit and cut into runs, one path per grey, in cells from the ground under its origin. */
function deerLayer(parts: DPart[], layer: string): string {
  const w = X1 - X0
  const owner: number[] = []
  for (let y = Y0; y < 0; y++) {
    for (let x = X0; x < X1; x++) {
      let o = -1
      parts.forEach((p, i) => {
        if (p.hit(x + 0.5, y + 0.5)) o = i
      })
      owner.push(o)
    }
  }
  const at = (x: number, y: number) => (x < X0 || x >= X1 || y < Y0 || y >= 0 ? -1 : (owner[(y - Y0) * w + x - X0] ?? -1))
  const span = (P.size.deer ?? 1) - 1
  type DMat = 'deer' | 'cream' | 'dark'
  // Each cell a whole level of its ink, so the tile cannot break the coat into odd cells; then lone cells settle.
  const lit: (Lit<DMat> | null)[][] = []
  for (let y = Y0; y < 0; y++) {
    const row: (Lit<DMat> | null)[] = []
    for (let x = X0; x < X1; x++) {
      const o = at(x, y)
      const p = parts[o]
      if (p === undefined || p.layer !== layer) {
        row.push(null)
        continue
      }
      if (p.dark?.(x + 0.5, y + 0.5)) {
        row.push({ o, mat: 'dark', lv: 0, keep: true })
        continue
      }
      const h = p.hit(x + 0.5, y + 0.5) as Hit
      const lam = Math.max(0, h.nx * (LIGHT[0] ?? 0) + h.ny * (LIGHT[1] ?? 0) + h.nz * (LIGHT[2] ?? 0))
      if (p.cream?.(x + 0.5, y + 0.5, h)) {
        row.push({ o, mat: 'cream', lv: Math.round(Math.min(1, 0.3 + 0.5 * lam) * ((P.size.cream ?? 1) - 1)), keep: false })
        continue
      }
      // Each mass lit across its form.
      let v = 0.05 + 0.36 * lam ** 1.2
      // The rim faces the light and is brightest high up, against the sky; it fades down the legs.
      const high = 0.4 + 0.6 * Math.min(1, -y / 50)
      for (const [dx, dy] of SIDES) {
        const n = at(x + dx, y + dy)
        if (n > o && parts[n]?.seam) v -= 0.09
        else if (n < 0 && dx < 0) v += 0.26 * high
        else if (n < 0 && dy < 0) v += 0.08 * high
        else if (n < 0) v -= 0.05
      }
      if (p.far) v -= 0.12
      row.push({ o, mat: 'deer', lv: Math.round(Math.min(1, Math.max(0, v)) * span), keep: false })
    }
    lit.push(row)
  }
  settle(lit)
  const cellGrey = (x: number, y: number): string => {
    const c = lit[y - Y0]?.[x - X0]
    if (c == null) return ''
    return c.mat === 'dark' ? ink(P, 'deer', 0) : ink(P, c.mat, c.lv)
  }
  // Runs of one grey along a row, each a one-cell stroke reached by a short relative move from the end of the last.
  const runs = new Map<string, { d: string; x: number; y: number }>()
  for (let y = Y0; y < 0; y++) {
    let x = X0
    while (x < X1) {
      const g = cellGrey(x, y)
      if (g === '') {
        x++
        continue
      }
      let k = x + 1
      while (k < X1 && cellGrey(k, y) === g) k++
      const r = runs.get(g)
      if (r === undefined) runs.set(g, { d: `M${x} ${y}h${k - x}`, x: k, y })
      else runs.set(g, { d: `${r.d}m${x - r.x} ${y - r.y}h${k - x}`, x: k, y })
      x = k
    }
  }
  return [...runs].map(([g, r]) => `<path d="${r.d.replace(/ -/g, '-')}" stroke="${g}"/>`).join('')
}

// One cycle of the deer, in ticks: grazing, a look up with two ear flicks, a tail flick, and down again. The tail
// also flicks twice while it grazes.
const DEER = 26
const DN = DEER * FPS
const DEER_WINDOWS: Record<string, Win> = {
  h0: [[0, 150], [234, DN]],
  h1: [[150, 154], [230, 234]],
  h2: [[154, 230]],
  e0: [[154, 178], [181, 199], [201, 230]],
  e1: [[178, 181], [199, 201]],
  t0: [[0, 62], [65, 104], [106, 224], [228, DN]],
  t1: [[62, 65], [104, 106], [224, 228]],
}
// At T0 the deer has its head up.
const DEER_DELAY = delayFor((170 - T0 * FPS) / DN, DEER)

function deer(): { shadow: string; body: string; css: string } {
  const t = tickAt(DEER_DELAY, DN)
  const layer = (name: string, parts: DPart[]) =>
    `<g class="${name}" opacity="${isOn(DEER_WINDOWS[name] ?? [], t) ? 1 : 0}">${deerLayer(parts, name)}</g>`
  const shadow = `<ellipse cx="${DEER_X + 28 * C}" cy="${DEER_Y + 2}" rx="${26 * C}" ry="${3 * C}" fill="${ink(P, 'land', 0)}"/>`
  const body =
    `<g transform="translate(${DEER_X} ${DEER_Y}) scale(${C}) translate(0 .5)" fill="none" stroke-width="1">` +
    deerLayer(BODY, 'b') +
    layer('t0', [...BODY, TAIL_DOWN]) +
    layer('t1', [...BODY, TAIL_UP]) +
    layer('h0', [...BODY, ...DOWN]) +
    layer('h1', [...BODY, ...MID]) +
    layer('h2', [...BODY, ...UP]) +
    layer('e0', [...BODY, ...UP]) +
    layer('e1', [...BODY, ...UP_FLICK]) +
    `</g>`
  let css = ''
  for (const [name, on] of Object.entries(DEER_WINDOWS)) css += blink(`d${name}`, DN, on) + `.${name}{animation:d${name} ${DEER}s step-end ${DEER_DELAY} infinite}`
  return { shadow, body, css }
}

// ---------------------------------------------------------------------------------------------------------------

/**
 * Other window shapes. The scene is sliced to the window, so on a narrow one only its middle shows: the edge groups
 * (`.el` with the left grass, `.er` with the deer and the right grass) slide in to the edges the window has. On a
 * phone the deer shrinks a little and stands above the reply box. On a wide window the bottom is cut, so the deer
 * rises with the cut.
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
    const edge = (VW - wv) / 2
    const rise = Math.min(0, VH / 2 + hv / 2 - 60 - DEER_Y)
    let rules = `.el{transform:translate(${num(edge, 1)}px,0)}.er{transform:translate(${num(-edge, 1)}px,0)}`
    if (v.a < 0.8) {
      const px = DEER_X + X1 * C
      rules += `.dx{transform:translate(${px}px,${DEER_Y - 80}px) scale(.8) translate(${-px}px,${-DEER_Y}px)}`
    } else if (rise < 0) {
      rules += `.dx{transform:translate(0,${num(rise, 1)}px)}`
    }
    css += `@media ${v.q}{${rules}}`
  }
  return css
}

function build(): string {
  const s = sky()
  const m = meadow()
  const g = grass()
  const f = fireflies()
  const d = deer()
  const style =
    `rect,path,ellipse,use{shape-rendering:crispEdges}` +
    CRISP_CSS +
    g.css +
    f.css +
    d.css +
    layoutRules() +
    cellRules(VW, VH, 'bz') +
    `@media (prefers-reduced-motion:reduce){*{animation:none!important}}`
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VW} ${VH}" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">` +
    `<style>${style}</style>` +
    `<defs>${ditherFilter(P, 'dither', VW, VH)}${crispFilter()}${bayerPattern(P, 'bay', 4, C)}${s.defs}${m.defs}${f.defs}</defs>` +
    `<g filter="url(#dither)" style="isolation:isolate">` +
    s.body +
    crisp(s.stars) +
    crisp(treeLine(3000, 0.4, 1.15)) +
    crisp(treeLine(5000, 0.1, 0.7)) +
    m.body +
    crisp(f.back) +
    crisp(`<g class="er"><g class="dx">${d.shadow}</g></g>`) +
    crisp(`<g class="er"><g class="dx">${d.body}</g></g>`) +
    crisp(`<g class="er"><g class="dx">${g.deer}</g></g>`) +
    crisp(f.front) +
    crisp(g.mid) +
    crisp(`<g class="el">${g.left}</g><g class="er">${g.right}</g>`) +
    `<g class="bz" style="mix-blend-mode:plus-lighter"><rect x="-4000" y="-4000" width="12000" height="10000" fill="url(#bay)"/></g>` +
    `</g></svg>`
  )
}

export const SCENE = build()
