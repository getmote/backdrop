// Spring: a wild rabbit under apple blossom at dawn, in ordered dither on 4 pixel cells.
// The sun has just cleared a hawthorn hedge on the left. The sky runs from pale cool blue overhead to peach and gold
// at the sun, a few trees in blossom stand in the meadow casting long blue shadows, and blossom frames the top corners.
// A few petals drift down at the edges. The rabbit sits by a tuft of grass on the right, facing the sun: it breathes,
// twitches an ear, now and then dips to nibble the grass, and now and then washes its face with its front paws.
// A second, smaller rabbit grazes far off by the hedge.
//
// How it is built: the same way as Fall Fox. The meadow, hedge, trees and blossom are grey shapes and gradients; the
// blossom is ragged masses with a lit rim and petal-sized specks; the rabbits are drawn cell by cell from a few round
// parts lit from the sun, then cut into layers that move about their own pivots. Every grey is mapped to its ink by
// the shared dither (see dither.ts), and every motion steps on its 12 fps clock.

import { CRISP_CSS, FPS, type Lit, settle, band, bayerPattern, cellRules, crisp, crispFilter, delayFor, ditherFilter, grey, ink, lift, num, palette, phaseOf, rnd } from './dither.ts'

const VW = 1440
const VH = 900
const C = 4 // dither cell, in scene units
const T0 = 6 // the time the scene stands at with reduced motion
const TAU = Math.PI * 2

// Cool in the shade, warm in the light. The pink lives only in the blossom ramp (petals, the inside of an ear, a
// nose); the sky warms through peach to gold, never pink. The fur sits between the grass and the blossom, so where a
// turning ear or head blends its edge with the grass behind it, or the pink inside an ear with the fur round it, the
// blend lands on a neighbouring ink and never on a far one.
const P = palette([
  ['bark', ['#1C1E2A', '#33333F', '#58525A', '#8C7468']],
  ['sky', ['#56648A', '#7584A6', '#9EA6C0', '#C6C6D0', '#E6D2C0', '#F4DCB0', '#FCEFD2']],
  ['grass', ['#29344A', '#3A5250', '#56704E', '#7E9258', '#B0B472']],
  ['fur', ['#2C2934', '#4C4146', '#745E50', '#9C7C5E', '#C29C76', '#E2C69E', '#F6F0E6']],
  ['blossom', ['#80748E', '#AC9AB0', '#D0BCC6', '#EAD8D6', '#F7EAE2', '#FFFAF4']],
])

const HORIZON = 586 // where the meadow meets the hedge
const SUN = { x: 432, y: HORIZON - 34 } // just risen over the hedge
const RX = 1240 // the rabbit's cell grid origin
const RY = 800 // the ground under the rabbit
const SX = 384 // the small rabbit, far off by the hedge, facing the sun
const SY = HORIZON + 58

// ---------------------------------------------------------------------------------------------------------------
// Sky, hedge and meadow

/** The sky: pale cool blue overhead warming to peach and gold at the horizon, brightest round the sun. */
function sky(): { defs: string; body: string } {
  let stops = ''
  for (let s = 0; s <= 12; s++) {
    const y = s / 12
    stops += `<stop offset="${num(y, 4)}" stop-color="${grey(P, 'sky', 0.2 + 0.56 * y ** 1.5)}"/>`
  }
  let glow = ''
  for (let s = 0; s <= 10; s++) glow += `<stop offset="${num(s / 10, 3)}" stop-color="${lift(P, 'sky', 0.17 * (1 - s / 10) ** 1.3)}"/>`
  const defs =
    `<linearGradient id="sk" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="${HORIZON}">${stops}</linearGradient>` +
    `<radialGradient id="gl" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1">${glow}</radialGradient>`
  // Thin streaks of cloud lit from below, warmer near the sun.
  let clouds = ''
  const streaks: [number, number, number][] = [
    [560, 300, 300],
    [250, 236, 220],
    [880, 214, 260],
    [690, 400, 200],
    [1080, 330, 180],
  ]
  streaks.forEach(([x, y, w], i) => {
    const near = Math.max(0, 1 - Math.abs(x - SUN.x) / 900)
    const v = 0.2 + 0.6 * (y / HORIZON) ** 1.5 + 0.12 + 0.12 * near
    let d = ''
    for (let r = 0; r < 3; r++) {
      const ww = Math.round((w * (1 - r * 0.3) * (0.8 + 0.4 * rnd(i * 9 + r))) / C) * C
      const x0 = Math.round((x - ww / 2 + (rnd(i * 5 + r) - 0.5) * 60) / C) * C
      d += `M${x0} ${y + r * C}h${ww}v${C}h${-ww}z`
    }
    clouds += `<path d="${d}" fill="${band(P, 'sky', Math.min(1, v))}"/>`
  })
  const body =
    `<rect x="-400" y="-200" width="${VW + 800}" height="${HORIZON + 260}" fill="url(#sk)"/>` +
    clouds +
    `<ellipse cx="0" cy="0" rx="1" ry="1" fill="url(#gl)" transform="translate(${SUN.x} ${SUN.y}) scale(720 330)" style="mix-blend-mode:plus-lighter"/>` +
    `<circle cx="${SUN.x}" cy="${SUN.y}" r="30" fill="${grey(P, 'sky', 1)}"/>`
  return { defs, body }
}

/** A hawthorn hedge along the horizon, backlit and cool, flecked with its own white blossom. */
function hedge(): { body: string; flecks: string } {
  const xs = Array.from({ length: 73 }, (_, i) => (i / 72) * (VW + 200) - 100)
  const top = xs.map(x => {
    const y = HORIZON - 22 + 7 * Math.sin(x / 47 + 2) + 5 * Math.sin(x / 19) + 6 * rnd(Math.round(x))
    return `${Math.round(x / C) * C} ${Math.round(y / C) * C}`
  })
  const body = `<path d="M${top.join('L')}L${VW + 100} ${HORIZON + 20}L-100 ${HORIZON + 20}Z" fill="${grey(P, 'grass', 0.06)}"/>`
  // Flecks of blossom, two cells each in one flat ink, so none reads as a stray cell. A layer of their own, so their
  // edges never blend with the hedge.
  let d = ''
  for (let i = 0; i < 64; i++) {
    const x = Math.round((rnd(i + 700) * VW) / C)
    const y = Math.round((HORIZON - 14 + 14 * rnd(i + 800)) / C)
    d += `M${x} ${y}h1`
  }
  const flecks = `<path d="${d}" stroke="${ink(P, 'blossom', 1)}" transform="scale(${C}) translate(.5 .5)" stroke-width="1" stroke-linecap="square"/>`
  return { body, flecks }
}

/** The meadow: dewy and sunlit at the hedge, cool blue towards the viewer, quiet under the chat. */
function meadow(shadows: string): { defs: string; body: string } {
  const at = (y: number) => 0.76 - 0.6 * y ** 0.7
  let stops = ''
  let shade = ''
  for (let s = 0; s <= 8; s++) {
    const y = s / 8
    stops += `<stop offset="${num(y, 3)}" stop-color="${grey(P, 'grass', at(y))}"/>`
    shade += `<stop offset="${num(y, 3)}" stop-color="${grey(P, 'grass', Math.max(0.02, at(y) - 0.34))}"/>`
  }
  let pool = ''
  for (let s = 0; s <= 8; s++) pool += `<stop offset="${num(s / 8, 3)}" stop-color="${lift(P, 'grass', 0.2 * (1 - s / 8) ** 1.5)}"/>`
  const span = `gradientUnits="userSpaceOnUse" x1="0" y1="${HORIZON}" x2="0" y2="${VH + 40}"`
  const defs =
    `<linearGradient id="md" ${span}>${stops}</linearGradient><linearGradient id="ms" ${span}>${shade}</linearGradient>` +
    `<radialGradient id="pool" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1">${pool}</radialGradient>`
  const xs = Array.from({ length: 37 }, (_, i) => (i / 36) * (VW + 200) - 100)
  const top = xs.map(x => `${num(x, 1)} ${num(HORIZON + 4 * Math.sin(x / 130 + 1) + 3 * Math.sin(x / 57), 1)}`)
  let body = `<path d="M${top.join('L')}L${VW + 100} ${VH + 300}L-100 ${VH + 300}Z" fill="url(#md)"/>`
  // Pools of early sun: below the sun, and round the rabbit.
  body +=
    `<g style="mix-blend-mode:plus-lighter">` +
    `<ellipse cx="0" cy="0" rx="1" ry="1" fill="url(#pool)" transform="translate(${SUN.x + 40} ${HORIZON + 40}) scale(420 70)"/>` +
    `<ellipse cx="0" cy="0" rx="1" ry="1" fill="url(#pool)" transform="translate(${RX + 40} ${RY - 20}) scale(300 80)"/></g>`
  body += `<path d="${shadows}" fill="url(#ms)"/>`
  // Grass: short blades in cells, thick at the sides, thin and soft in the middle; dew catches the light by the hedge.
  const byGrey = new Map<string, string>()
  const add = (g: string, d: string) => byGrey.set(g, (byGrey.get(g) ?? '') + d)
  for (let i = 0; i < 260; i++) {
    const u = rnd(i * 3 + 1)
    const side = Math.min(u, 1 - u)
    if (side > 0.28 && rnd(i * 3 + 2) > 0.2) continue
    const y0 = HORIZON + 10 + (VH - HORIZON) * rnd(i * 3 + 7) ** 1.3
    const x = Math.round((u * VW) / C)
    const y = Math.round(y0 / C)
    const len = 2 + Math.floor(rnd(i + 900) * 2)
    const near = 1 - (y0 - HORIZON) / (VH - HORIZON)
    const base = at(1 - near)
    // A whole level lighter or darker than the meadow there, so the tile keeps every cell of the blade.
    const g = ink(P, 'grass', Math.min(4, Math.max(0, Math.round(base * 4) + (rnd(i + 9) < 0.5 ? 1 : -1))))
    add(g, `M${x} ${y}h1v${len}h-1z`)
  }
  body += `<g transform="scale(${C})">${[...byGrey].map(([g, d]) => `<path d="${d}" fill="${g}"/>`).join('')}</g>`
  return { defs, body }
}

/**
 * Fallen petals on the grass: under the near trees, and a few in front of the rabbit. Each is a petal on purpose, two
 * cells side by side or, nearer the viewer, a slanted pair of pairs, in one flat ink; none touches the rabbit.
 */
function fallenPetals(): string {
  const byInk = new Map<string, string>()
  // The rabbit and its shadow, with two cells to spare.
  const clear = (x: number, y: number) => x < RX - 4 * C || x > RX + 42 * C || y < RY - 50 * C || y > RY + 6 * C
  let n = 0
  for (let i = 0; i < 110 && n < 54; i++) {
    const left = i % 3 === 0
    const right = i % 3 === 1
    const cx = left ? 150 : right ? 1290 : RX + 70
    const sx = left ? 190 : right ? 200 : 140
    const x = Math.round((cx + (rnd(i + 1500) - 0.5) * 2 * sx) / C)
    const y = Math.round((HORIZON + 60 + (VH - HORIZON - 40) * rnd(i + 1600) ** 0.8) / C)
    if (!clear(x * C, y * C)) continue
    n++
    const g = ink(P, 'blossom', i % 3 === 2 ? 4 : 5)
    const big = y * C > HORIZON + 200 && i % 4 === 0
    const d = big ? (i % 8 === 0 ? `M${x} ${y}h1m0 1h1` : `M${x + 1} ${y}h1m-2 1h1`) : `M${x} ${y}h1`
    byInk.set(g, (byInk.get(g) ?? '') + d)
  }
  const paths = [...byInk].map(([g, d]) => `<path d="${d}" stroke="${g}"/>`).join('')
  return `<g transform="scale(${C}) translate(.5 .5)" stroke-width="1" stroke-linecap="square">${paths}</g>`
}

// ---------------------------------------------------------------------------------------------------------------
// Trees: apple trees in blossom out in the meadow, and two near trunks whose blossom frames the top corners.

type Mass = [x: number, y: number, rx: number, ry: number, tone: number]
// tone: 0 a back mass in shade, 1 a near mass in the light, 2 a far tree's crown.

/** The ragged outline of a mass, on the cell grid. */
function outline(m: Mass, seed: number): string {
  const [cx, cy, rx, ry] = m
  const n = Math.max(24, Math.round((rx + ry) / 8))
  const pts: string[] = []
  for (let k = 0; k < n; k++) {
    const a = (TAU * k) / n
    const lobes = 1 + 0.14 * Math.sin(3 * a + seed) + 0.09 * Math.sin(5 * a + 2 * seed) + 0.05 * Math.sin(11 * a + seed)
    const jag = k % 2 ? 1 : 0.9 + 0.05 * rnd(seed + k)
    const x = cx + Math.cos(a) * rx * lobes * jag
    const y = cy + Math.sin(a) * ry * lobes * jag
    pts.push(`${Math.round(x / C) * C} ${Math.round(y / C) * C}`)
  }
  return `M${pts.join('L')}Z`
}

// Each fill runs across the box of its mass: lit at the upper left, towards the sun.
const RAMPS: Record<string, [number, number]> = { L: [0.96, 0.66], F: [0.62, 0.2], B: [0.4, 0.06], E: [0.8, 0.5], D: [0.5, 0.16] }
const LIT = ['B', 'L', 'E'] // the light fill by tone
const SHADE = ['B', 'F', 'D'] // the shade fill by tone
const BASES: [number, number][] = [
  [0.4, 0.06],
  [0.62, 0.2],
  [0.5, 0.16],
]

function massDefs(): string {
  let out = ''
  for (const [id, [from, to]] of Object.entries(RAMPS)) {
    let stops = ''
    for (let s = 0; s <= 6; s++) stops += `<stop offset="${num(s / 6, 3)}" stop-color="${grey(P, 'blossom', from + (to - from) * (s / 6))}"/>`
    out += `<linearGradient id="b${id}" x1="0" y1="0" x2=".8" y2="1">${stops}</linearGradient>`
  }
  return out
}

function masses(list: Mass[], seed: number, idp: string): { defs: string; body: string; specks: string } {
  let defs = ''
  let body = ''
  // Specks are square dots, drawn as zero-length strokes with square caps: a few bytes a cell.
  const specks = new Map<string, [number, number][]>()
  const put = (g: string, c: [number, number]) => specks.set(g, [...(specks.get(g) ?? []), c])
  list.forEach((m, i) => {
    const id = `${idp}${i}`
    const [cx, cy, rx, ry, tone] = m
    defs += `<path id="${id}" d="${outline(m, seed + i * 7)}"/>`
    if (tone > 0) body += `<use href="#${id}" fill="url(#b${LIT[tone]})"/>`
    body += `<use href="#${id}" transform="translate(${C * 3} ${C * 2})" fill="url(#b${SHADE[tone]})"/>`
    const count = Math.round((rx * ry) / (tone === 1 ? 210 : 520))
    const [b0, b1] = BASES[tone] ?? [0.5, 0.2]
    for (let k = 0; k < count; k++) {
      const s = seed + i * 131 + k
      const a = TAU * rnd(s)
      const r = Math.sqrt(rnd(s + 17)) * 0.85
      const px = cx + Math.cos(a) * rx * r + C * 3
      const py = cy + Math.sin(a) * ry * r + C * 2
      const t = Math.min(1, Math.max(0, ((px - (cx - rx)) / (2 * rx)) * 0.45 + ((py - (cy - ry)) / (2 * ry)) * 0.55))
      const cell: [number, number] = [Math.round(px / C), Math.round(py / C)]
      // Every speck is two cells in a flat ink, a flower or a leaf on purpose, never a lone cell the tile breaks.
      const pair: [number, number] = [cell[0] + (rnd(s + 43) < 0.5 ? 1 : 0), cell[1] + 1]
      // Now and then a fresh leaf among the flowers.
      if (rnd(s + 53) < 0.1) {
        const g = band(P, 'grass', tone === 1 ? 0.7 - 0.4 * t : 0.4 - 0.25 * t)
        put(g, cell)
        put(g, pair)
        continue
      }
      // Petals catch the light more towards the sun, and the gaps between flowers are deep.
      const lit = rnd(s + 29) < 0.55 - 0.35 * t
      const base = b0 + (b1 - b0) * t
      const g = band(P, 'blossom', base + (lit ? 0.26 : -0.2))
      put(g, cell)
      put(g, pair)
    }
  })
  // Sorted by row, each speck is a short relative move from the last, in cells.
  let dots = ''
  for (const [g, cells] of specks) {
    cells.sort((a, b) => a[1] - b[1] || a[0] - b[0])
    let d = ''
    let lx = 0
    let ly = 0
    cells.forEach(([x, y], k) => {
      d += k === 0 ? `M${x} ${y}h0` : `m${x - lx} ${y - ly}h0`
      lx = x
      ly = y
    })
    dots += `<path d="${d.replace(/ -/g, '-')}" stroke="${g}"/>`
  }
  // The specks are a layer of their own, so their edges never blend with the blossom under them.
  const specksOut = `<g transform="scale(${C}) translate(.5 .5)" stroke-width="1" stroke-linecap="square" fill="none">${dots}</g>`
  return { defs, body, specks: specksOut }
}

// The blossom of the near trees: heavy in the top corners, thin across the top so the dawn sky shows.
const CANOPY: Mass[] = [
  [-40, 60, 230, 180, 0],
  [230, -10, 220, 100, 0],
  [520, -50, 230, 76, 0],
  [930, -50, 230, 76, 0],
  [1220, 0, 230, 120, 0],
  [1480, 90, 210, 200, 0],
  [70, 200, 150, 110, 1],
  [290, 80, 140, 66, 1],
  [530, 0, 120, 40, 1],
  [930, 0, 120, 36, 1],
  [1170, 80, 140, 70, 1],
  [1380, 200, 150, 110, 1],
  [-10, 350, 90, 70, 1],
  [180, 300, 60, 40, 1],
  [410, 140, 50, 30, 1],
  [1060, 130, 50, 30, 1],
  [1290, 300, 60, 40, 1],
  [1470, 380, 70, 70, 1],
]

// Apple trees out in the meadow: [where across, crown radius, trunk height].
const ORCHARD: [number, number, number][] = [
  [0.05, 64, 58],
  [0.17, 50, 46],
  [0.235, 34, 30],
  [0.55, 56, 50],
  [0.665, 46, 42],
  [0.78, 60, 52],
]

/** The far trees: thin trunks, a crown of two or three masses, a long shadow away from the sun. */
function orchard(): { trunks: string; crowns: Mass[]; shadows: string } {
  let trunks = ''
  let shadows = ''
  const crowns: Mass[] = []
  ORCHARD.forEach(([u, r, h], i) => {
    const x = Math.round((u * VW) / C) * C
    const w = (2 + Math.round(rnd(i + 30))) * C
    const foot = HORIZON + Math.round(3 + 4 * rnd(i + 31)) * C
    const top = HORIZON - h
    trunks += `M${x} ${top}h${w}V${foot}h${-w}z`
    crowns.push([x + w / 2, top - r * 0.35, r, r * 0.6, 2])
    crowns.push([x + w / 2 - r * 0.55, top - r * 0.1, r * 0.55, r * 0.4, 2])
    if (r > 45) crowns.push([x + w / 2 + r * 0.6, top - r * 0.15, r * 0.5, r * 0.36, 2])
    // The sun is low, so the shadows are long.
    const len = 40 + 40 * rnd(i + 70)
    const run = Math.sign(x - SUN.x) * len * 2.2 + len * 0.4
    shadows += `M${x - r * 0.6} ${foot}h${num(r * 1.6, 1)}l${num(run, 1)} ${num(len, 1)}h${num(-r * 1.6, 1)}z`
  })
  return { trunks: `<path d="${trunks}" fill="${grey(P, 'bark', 0.3)}"/>`, crowns, shadows }
}

/** A near trunk: cool bark, warm light down its left, two limbs climbing into the blossom. x is its left side. */
function trunk(x: number, w: number, foot: number, limbs: [number, number, number, number][]): string {
  const b = (t: number) => grey(P, 'bark', t)
  let out = `<path d="M${x} -20h${w}V${foot - 30}q12 18 26 30H${x - 26}q14 -12 26 -30z" fill="${b(0.22)}"/>`
  out += `<rect x="${x}" y="-20" width="${Math.round(w * 0.22)}" height="${foot - 10}" fill="${b(0.9)}"/>`
  out += `<rect x="${x + Math.round(w * 0.22)}" y="-20" width="${Math.round(w * 0.16)}" height="${foot - 18}" fill="${b(0.55)}"/>`
  let d = ''
  for (const [x0, y0, x1, y1] of limbs) d += `M${x0} ${y0}L${x1} ${y1}`
  out += `<path d="${d}" stroke="${b(0.22)}" stroke-width="16" fill="none"/>`
  out += `<path d="${d}" transform="translate(-4 -6)" stroke="${b(0.7)}" stroke-width="4" fill="none"/>`
  let cracks = ''
  for (let i = 0; i < 12; i++) {
    const cx = x + 8 + Math.round(((w - 16) * rnd(i * 5 + x)) / C) * C
    const cy = Math.round((60 + (foot - 100) * rnd(i * 7 + x)) / C) * C
    cracks += `M${cx} ${cy}h${C}v${C * (3 + Math.floor(4 * rnd(i + x)))}h${-C}z`
  }
  return out + `<path d="${cracks}" fill="${b(0.02)}"/>`
}

// ---------------------------------------------------------------------------------------------------------------
// The rabbit, drawn facing left (towards the sun) in its own units: the ground is at y = 0, y runs down, and one unit
// is K cells. It sits in a loaf on its long hind feet, front paws down, ears up and a little back, cotton tail out.

type Hit = { nx: number; ny: number; nz: number; s?: number }
type Mat = 'fur' | 'blossom' | 'bark'
type Part = { name: string; layer: string; mat: Mat; base: number; gain: number; hit: (x: number, y: number) => Hit | null }

// From the sun: low on the left, a little above and in front.
const LIGHT = (() => {
  const l = [-0.62, -0.5, 0.6]
  const m = Math.hypot(l[0] ?? 0, l[1] ?? 0, l[2] ?? 0)
  return l.map(c => c / m)
})()

function ell(cx: number, cy: number, rx: number, ry: number) {
  return (x: number, y: number): Hit | null => {
    const dx = (x - cx) / rx
    const dy = (y - cy) / ry
    const d2 = dx * dx + dy * dy
    return d2 <= 1 ? { nx: dx, ny: dy, nz: Math.sqrt(1 - d2) } : null
  }
}

/** A tube along a polyline with a radius at each point. The hit carries how far along it lies. */
function tube(pts: [number, number][], rad: number[]) {
  const lens = pts.slice(1).map((p, i) => Math.hypot(p[0] - (pts[i]?.[0] ?? 0), p[1] - (pts[i]?.[1] ?? 0)))
  return (x: number, y: number): Hit | null => {
    let best: Hit | null = null
    let score = 1
    let s0 = 0
    for (let i = 0; i < lens.length; i++) {
      const [ax, ay] = pts[i] ?? [0, 0]
      const [bx, by] = pts[i + 1] ?? [0, 0]
      const L = lens[i] ?? 1
      const t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / (L * L)))
      const r = (rad[i] ?? 1) + ((rad[i + 1] ?? 1) - (rad[i] ?? 1)) * t
      const dx = (x - ax - t * (bx - ax)) / r
      const dy = (y - ay - t * (by - ay)) / r
      const d = Math.hypot(dx, dy)
      if (d <= score) {
        score = d
        best = { nx: dx, ny: dy, nz: Math.sqrt(1 - d * d), s: s0 + t * L }
      }
      s0 += L
    }
    return best
  }
}

const or =
  (...parts: ((x: number, y: number) => Hit | null)[]) =>
  (x: number, y: number) => {
    let best: Hit | null = null
    for (const f of parts) {
      const h = f(x, y)
      if (h && (!best || h.nz > best.nz)) best = h
    }
    return best
  }

const lengthOf = (pts: [number, number][]) => pts.slice(1).reduce((a, p, i) => a + Math.hypot(p[0] - (pts[i]?.[0] ?? 0), p[1] - (pts[i]?.[1] ?? 0)), 0)

const EAR_PTS: [number, number][] = [
  [8.2, -22.2],
  [9, -29],
  [10.2, -34.6],
  [11.1, -36.4],
]
const FAR_PTS: [number, number][] = [
  [10.4, -21.8],
  [11.8, -28.4],
  [13.6, -33.4],
  [14.6, -35],
]
const EAR_LEN = lengthOf(EAR_PTS)
const FAR_LEN = lengthOf(FAR_PTS)
const NECK = { x: 10.4, y: -15.4 } // the head dips about the neck
const EAR = { x: 8.2, y: -22.2 } // each ear turns about its base
const FAR = { x: 10.4, y: -21.8 }
const SHOULDER = { x: 10.6, y: -9 } // the front legs lift about the shoulder
const BODY_X = 19 // the body breathes about this point on the ground

// Back to front: where parts overlap, the later one owns the cell.
const PARTS: Part[] = [
  {
    name: 'body',
    layer: 'body',
    mat: 'fur',
    base: 0.14,
    gain: 0.66,
    hit: (x, y) => (y <= 0.4 ? or(ell(19.5, -8.8, 10.6, 8.9), ell(12, -10.4, 6.6, 8.4), ell(10.6, -14.6, 4.6, 4.4))(x, y) : null),
  },
  { name: 'foot', layer: 'body', mat: 'fur', base: 0.18, gain: 0.5, hit: (x, y) => (y <= 0.3 ? ell(16.4, -1.3, 7.6, 1.8)(x, y) : null) },
  { name: 'tail', layer: 'body', mat: 'fur', base: 0.72, gain: 0.34, hit: ell(29.6, -6.2, 2.7, 2.5) },
  { name: 'far ear', layer: 'far', mat: 'fur', base: 0.1, gain: 0.36, hit: tube(FAR_PTS, [1.7, 2, 1.5, 0.5]) },
  { name: 'head', layer: 'head', mat: 'fur', base: 0.2, gain: 0.66, hit: or(ell(6.4, -18.4, 5.5, 4.9), ell(2.8, -17, 3.1, 2.8)) },
  { name: 'ear', layer: 'ear', mat: 'fur', base: 0.16, gain: 0.62, hit: tube(EAR_PTS, [1.9, 2.25, 1.7, 0.6]) },
  { name: 'paw', layer: 'paw', mat: 'fur', base: 0.24, gain: 0.6, hit: tube([[10.6, -9], [9.6, -4.6], [8.4, -1.2], [7, -0.8]], [1.9, 1.4, 1.3, 1.1]) },
]

/** The markings: a big dark eye with a pale ring and a catch light, a pink nose, a pale chin and belly, pink inside
 * the near ear, dark rims on the ear tips. */
function marking(p: Part, x: number, y: number, h: Hit): { mat: Mat; add: number } | null {
  if (p.name === 'head') {
    if (Math.hypot(x - 4.9, y + 19.7) < 0.5) return { mat: 'fur', add: 1 }
    const e = Math.hypot(x - 5.4, y + 19.2)
    if (e < 1.25) return { mat: 'fur', add: -1 }
    if (e < 1.8) return { mat: 'fur', add: 0.16 }
    if (Math.hypot(x - 0.1, y + 17.7) < 0.8) return { mat: 'blossom', add: -0.3 }
    if (y > -16.3 && x < 6) return { mat: 'fur', add: 0.14 }
  }
  if (p.name === 'ear' || p.name === 'far ear') {
    const len = p.name === 'ear' ? EAR_LEN : FAR_LEN
    if ((h.s ?? 0) > len - 1.6) return { mat: 'fur', add: -0.5 }
    if (p.name === 'ear' && h.nx < -0.05 && Math.hypot(h.nx, h.ny) < 0.66 && (h.s ?? 0) > 1.4) return { mat: 'blossom', add: -0.1 }
  }
  if (p.name === 'body' && x < 15 && y > -8 + 0.3 * (x - 10)) return { mat: 'fur', add: 0.12 }
  if (p.name === 'paw') return { mat: 'fur', add: 0.06 }
  return null
}

// `under` is the body's own grey where a part in front owns the cell, so a lifted paw or dipped head leaves no gap.
type Cell = { layer: string; g: string; under: string }
type Grid = { rows: Cell[][]; x0: number; y0: number; x1: number }

const shadeOf = (p: Part, h: Hit) => p.base + p.gain * Math.max(0, h.nx * (LIGHT[0] ?? 0) + h.ny * (LIGHT[1] ?? 0) + h.nz * (LIGHT[2] ?? 0))
/** The ink of a cell: a whole level, so its band is flat and the tile cannot break it into odd cells. */
const level = (mat: Mat, v: number) => Math.round(Math.min(1, Math.max(0, v)) * ((P.size[mat] ?? 1) - 1))

/** The rabbit as a grid of cells at K cells a unit. */
function rabbitCells(k: number): Grid {
  const x0 = Math.floor(-1.6 * k)
  const x1 = Math.ceil(32.6 * k)
  const y0 = -Math.ceil(37 * k)
  const u = (c: number) => (c + 0.5) / k
  const owner: number[][] = []
  for (let y = y0; y < 1; y++) {
    const row: number[] = []
    for (let x = x0; x < x1; x++) {
      let o = -1
      PARTS.forEach((p, i) => {
        if (p.hit(u(x), u(y))) o = i
      })
      row.push(o)
    }
    owner.push(row)
  }
  const at = (x: number, y: number) => owner[y - y0]?.[x - x0] ?? -1
  const sides: [number, number][] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]
  const body = PARTS[0] as Part
  const lit: (Lit<Mat> | null)[][] = []
  for (let y = y0; y < 1; y++) {
    const row: (Lit<Mat> | null)[] = []
    for (let x = x0; x < x1; x++) {
      const o = at(x, y)
      const p = PARTS[o]
      if (o < 0 || p === undefined) {
        row.push(null)
        continue
      }
      const h = p.hit(u(x), u(y)) as Hit
      // Fur in flat bands lit from the sun. A part in front shades the cells of the one behind that touch it by a
      // level; open sides towards the sun catch a rim a level up.
      let v = shadeOf(p, h)
      let step = 0
      for (const [dx, dy] of sides) {
        const n = at(x + dx, y + dy)
        if (n > o) step = -1
        else if (n < 0 && (dx < 0 || dy < 0) && step === 0) step = 1
      }
      let mat: Mat = p.mat
      let keep = false
      const m = marking(p, u(x), u(y), h)
      if (m) {
        mat = m.mat
        v += m.add
        keep = mat !== p.mat || Math.abs(m.add) >= 0.16
      }
      const top = (P.size[mat] ?? 1) - 1
      row.push({ o, mat, lv: Math.max(0, Math.min(top, level(mat, v) + (keep ? 0 : step))), keep })
    }
    lit.push(row)
  }
  settle(lit)
  const rows: Cell[][] = lit.map((row, j) =>
    row.map((c, i) => {
      if (c === null) return { layer: '', g: '', under: '' }
      const p = PARTS[c.o] as Part
      const bh = p.layer !== 'body' ? body.hit(u(x0 + i), u(y0 + j)) : null
      const under = bh ? band(P, 'fur', shadeOf(body, bh) - 0.08) : ''
      return { layer: p.layer, g: c.mat === 'bark' ? ink(P, 'bark', 0) : ink(P, c.mat, c.lv), under }
    }),
  )
  return { rows, x0, y0, x1 }
}

/** Some layers of a grid as paths of horizontal runs, one path per grey, in cells relative to (ox, oy). */
function layerPaths(grid: Grid, layers: string[], ox: number, oy: number): string {
  const byGrey = new Map<string, string>()
  const withUnder = layers.includes('body')
  const pick = (c: Cell | undefined) => (c === undefined ? '' : layers.includes(c.layer) ? c.g : withUnder ? c.under : '')
  grid.rows.forEach((row, j) => {
    let i = 0
    while (i < row.length) {
      const g = pick(row[i])
      if (g === '') {
        i++
        continue
      }
      let k = i + 1
      while (k < row.length && pick(row[k]) === g) k++
      byGrey.set(g, (byGrey.get(g) ?? '') + `M${grid.x0 + i - ox} ${j + grid.y0 - oy}h${k - i}v1h${i - k}z`)
      i = k
    }
  })
  return [...byGrey].map(([g, d]) => `<path d="${d}" fill="${g}"/>`).join('')
}

// ---------------------------------------------------------------------------------------------------------------
// Motion. Every keyframe sits on a tick and holds till the next (steps(1)), so even the eased moves step on the clock.

const ease = (p: number) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, p)))

/** Keyframes from a pose per tick: one keyframe wherever the pose changes, sampled every `every` ticks. */
function tickFrames(name: string, period: number, pose: (tick: number) => string, every = 1): string {
  const ticks = Math.round(period * FPS)
  let out = ''
  let last = ''
  for (let t = 0; t < ticks; t += every) {
    const v = pose(t)
    if (v !== last) out += `${num((t / ticks) * 100, 4)}%{transform:${v}}`
    last = v
  }
  return `@keyframes ${name}{${out}100%{transform:${pose(0)}}}`
}

const rot = (a: number) => `rotate(${num(a, 1)}deg)`

// The big rabbit's day, 30 s: it nibbles the grass early on and washes its face later, and sits still between.
const DAY = 30
const NIB = { at: 30, down: 12, chew: 64, up: 14, bob: 3 } // in ticks
const WASH = { at: 190, up: 10, wipes: 6, wipe: 8, down: 12 }
const NIB_ANGLE = -40
const WASH_HEAD = -14
const WASH_PAW = 128

function nibble(t: number, n: typeof NIB): number {
  const s = t - n.at
  if (s < 0) return 0
  if (s < n.down) return NIB_ANGLE * ease(s / n.down)
  if (s < n.down + n.chew) return NIB_ANGLE + (Math.floor((s - n.down) / 4) % 2 ? n.bob : 0)
  if (s < n.down + n.chew + n.up) return NIB_ANGLE * (1 - ease((s - n.down - n.chew) / n.up))
  return 0
}

/** The wash: paws up to the face, a few wipes down over it with the head bowing into them, paws down. */
function wash(t: number): { head: number; paw: number } {
  const s = t - WASH.at
  const w = WASH.wipes * WASH.wipe
  if (s < 0) return { head: 0, paw: 0 }
  if (s < WASH.up) return { head: WASH_HEAD * ease(s / WASH.up), paw: WASH_PAW * ease(s / WASH.up) }
  if (s < WASH.up + w) {
    const k = Math.sin((Math.PI * ((s - WASH.up) % WASH.wipe)) / WASH.wipe)
    return { head: WASH_HEAD - 6 * k, paw: WASH_PAW - 16 * k }
  }
  const e = 1 - ease((s - WASH.up - w) / WASH.down)
  return s < WASH.up + w + WASH.down ? { head: WASH_HEAD * e, paw: WASH_PAW * e } : { head: 0, paw: 0 }
}

// Ears: a quick turn back and settle on the near ear, a smaller turn forward on the far one, on their own clocks.
const EAR1 = 9
const EAR1_AT = 70
const EAR1_ANGLES = [0, 7, 12, 9, 4, 1, 0, 0, 5, 8, 4, 1]
const EAR2 = 14
const EAR2_AT = 100
const EAR2_ANGLES = [0, -4, -7, -6, -3, -1]
const twitch = (angles: number[], at: number) => (t: number) => rot(angles[t - at] ?? 0)

// The small rabbit grazes on its own day: head down for a long while, up to look round, down again.
const DAY2 = 22
const NIB2 = { at: 20, down: 10, chew: 140, up: 12, bob: 0 }
const EAR3 = 11
// The breath lifts the top of the back by one whole cell and lets it down again, so the outline never stands between
// cells: the body is held at rest, then for a part of each breath at one cell taller (scaled about the ground).
const BREATH = 2.5
const BREATH_IN: [number, number] = [12, 26] // the ticks of each breath the body is drawn a cell taller

const breathOf = (grid: Grid) => 1 + 1 / -Math.min(...grid.rows.flatMap((row, j) => (row.some(c => c.layer === 'body') ? [j + grid.y0] : [])))
const inhaled = (tick: number) => tick >= BREATH_IN[0] && tick < BREATH_IN[1]

function rabbitCss(): string {
  const up = num(breathOf(rabbitCells(K)), 4)
  const n = BREATH * FPS
  return (
    `@keyframes br{0%{transform:scaleY(1)}${num((BREATH_IN[0] / n) * 100, 3)}%{transform:scaleY(${up})}` +
    `${num((BREATH_IN[1] / n) * 100, 3)}%{transform:scaleY(1)}}.br{animation:br ${BREATH}s step-end infinite}` +
    tickFrames('hd', DAY, t => rot(nibble(t, NIB) + wash(t).head), 2) +
    tickFrames('pw', DAY, t => rot(wash(t).paw), 2) +
    tickFrames('e1', EAR1, twitch(EAR1_ANGLES, EAR1_AT)) +
    tickFrames('e2', EAR2, twitch(EAR2_ANGLES, EAR2_AT)) +
    tickFrames('h2', DAY2, t => rot(nibble(t, NIB2)), 2) +
    tickFrames('e3', EAR3, twitch(EAR1_ANGLES, 40)) +
    `.hd{animation:hd ${DAY}s steps(1) infinite}.pw{animation:pw ${DAY}s steps(1) infinite}` +
    `.e1{animation:e1 ${EAR1}s steps(1) infinite}.e2{animation:e2 ${EAR2}s steps(1) infinite}` +
    `.h2{animation:h2 ${DAY2}s steps(1) infinite}.e3{animation:e3 ${EAR3}s steps(1) infinite}`
  )
}

const K = 1.25 // the big rabbit, cells a unit
const K2 = 0.6 // the small one
const cellOf = (v: number, k: number) => Math.round(v * k)

/** A group about a pivot (in cells) that holds a still pose: the animation's pose at time zero is rotate(0). */
const about = (x: number, y: number, inner: string) => `<g transform="translate(${x} ${y})">${inner}</g>`
const moving = (cls: string, delay: string, inner: string) => `<g class="${cls}" style="animation-delay:${delay}" transform="rotate(0)">${inner}</g>`

/** The tuft of tall grass the rabbit nibbles, in front of its nose. In the rabbit's cells. */
function tuft(): string {
  const byGrey = new Map<string, string>()
  const blades: [number, number, number][] = [
    [-4, -3, 14],
    [-2, 1, 17],
    [-1, -2, 12],
    [1, 3, 15],
    [2, 0, 11],
    [3, 5, 13],
    [-6, -5, 9],
    [5, 4, 8],
  ]
  blades.forEach(([x, lean, h], i) => {
    for (let j = 0; j < h; j++) {
      const cx = x + Math.round((lean * j) / h)
      const g = band(P, 'grass', 0.3 + (0.55 * j) / h + 0.1 * rnd(i))
      byGrey.set(g, (byGrey.get(g) ?? '') + `M${cx} ${-j - 1}h1v1h-1z`)
    }
  })
  return [...byGrey].map(([g, d]) => `<path d="${d}" fill="${g}"/>`).join('')
}

function rabbit(): { shadow: string; body: string } {
  const grid = rabbitCells(K)
  const neck = { x: cellOf(NECK.x, K), y: cellOf(NECK.y, K) }
  const ear = { x: cellOf(EAR.x, K), y: cellOf(EAR.y, K) }
  const far = { x: cellOf(FAR.x, K), y: cellOf(FAR.y, K) }
  const sh = { x: cellOf(SHOULDER.x, K), y: cellOf(SHOULDER.y, K) }
  const bx = cellOf(BODY_X, K)
  const breath = delayFor(T0 / BREATH, BREATH)
  // The day starts at its first tick, so the reduced motion pose is the rabbit sitting up, paws down.
  const day = delayFor(0, DAY)
  const head =
    about(far.x - neck.x, far.y - neck.y, moving('e2', delayFor(0, EAR2), layerPaths(grid, ['far'], far.x, far.y))) +
    layerPaths(grid, ['head'], neck.x, neck.y) +
    about(ear.x - neck.x, ear.y - neck.y, moving('e1', delayFor(0.3, EAR1), layerPaths(grid, ['ear'], ear.x, ear.y)))
  const shadow = `<ellipse cx="${num(RX + 16 * K * C, 1)}" cy="${RY + 2}" rx="${num(17 * K * C, 1)}" ry="${3 * C}" fill="${ink(P, 'grass', 1)}"/>`
  // The shadow is its own layer: drawn with the rabbit, its edge under the fur would blend the two greys.
  return {
    shadow,
    body:
    `<g transform="translate(${RX} ${RY}) scale(${C})">` +
    tuft() +
    about(bx, 0, `<g class="br" style="animation-delay:${breath}" transform="scale(1 ${inhaled(Math.round(phaseOf(breath, BREATH) * BREATH * FPS)) ? num(breathOf(grid), 4) : 1})">${layerPaths(grid, ['body'], bx, 0)}</g>`) +
    about(neck.x, neck.y, moving('hd', day, head)) +
    about(sh.x, sh.y, moving('pw', day, layerPaths(grid, ['paw'], sh.x, sh.y))) +
    `</g>`,
  }
}

/** The small rabbit, mirrored to face the sun on its right, so the sun lights its other side. */
function smallRabbit(): string {
  const grid = rabbitCells(K2)
  const neck = { x: cellOf(NECK.x, K2), y: cellOf(NECK.y, K2) }
  const ear = { x: cellOf(EAR.x, K2), y: cellOf(EAR.y, K2) }
  const head =
    layerPaths(grid, ['far', 'head'], neck.x, neck.y) +
    about(ear.x - neck.x, ear.y - neck.y, moving('e3', delayFor(0.1, EAR3), layerPaths(grid, ['ear'], ear.x, ear.y)))
  const shadow = `<ellipse cx="${num(SX - 16 * K2 * C, 1)}" cy="${SY + 1}" rx="${num(17 * K2 * C, 1)}" ry="${C * 1.5}" fill="${ink(P, 'grass', 1)}"/>`
  return (
    shadow +
    `<g transform="translate(${SX} ${SY}) scale(${-C} ${C})">` +
    layerPaths(grid, ['body', 'paw'], 0, 0) +
    about(neck.x, neck.y, moving('h2', delayFor(0.7, DAY2), head)) +
    `</g>`
  )
}

// ---------------------------------------------------------------------------------------------------------------
// Falling petals: each falls straight on its own slow clock, swings like a pendulum on another (tilting the way it
// moves and lifting a little at the ends of the swing), and some turn over on a third. They keep to the edges.

const PETALS = [
  ['011', '110'],
  ['10', '11'],
  ['110', '011'],
]
/** Petal inks as [face, edge] on the blossom ramp. */
const PETAL_INKS = [
  [5, 3],
  [4, 2],
  [5, 4],
  [3, 1],
]
const SWINGS = [6, 8, 10] // seconds; 24 samples each, so steps of 3, 4 and 5 ticks
const TUMBLE = 4
const FALLERS: { u: number; fall: number; swing: number; amp: number; at: number; shape: number; inks: number; tumble: boolean }[] = [
  { u: 0.04, fall: 40, swing: 0, amp: 30, at: 0.32, shape: 0, inks: 0, tumble: false },
  { u: 0.11, fall: 46, swing: 1, amp: 44, at: 0.71, shape: 1, inks: 2, tumble: true },
  { u: 0.19, fall: 36, swing: 2, amp: 30, at: 0.12, shape: 2, inks: 1, tumble: false },
  { u: 0.08, fall: 43, swing: 1, amp: 38, at: 0.55, shape: 0, inks: 3, tumble: true },
  { u: 0.25, fall: 48, swing: 0, amp: 26, at: 0.9, shape: 1, inks: 0, tumble: false },
  { u: 0.78, fall: 38, swing: 2, amp: 36, at: 0.45, shape: 0, inks: 2, tumble: true },
  { u: 0.86, fall: 44, swing: 0, amp: 30, at: 0.18, shape: 2, inks: 0, tumble: false },
  { u: 0.95, fall: 37, swing: 1, amp: 40, at: 0.83, shape: 1, inks: 1, tumble: false },
  { u: 0.72, fall: 49, swing: 2, amp: 26, at: 0.62, shape: 0, inks: 3, tumble: true },
  { u: 0.9, fall: 41, swing: 1, amp: 34, at: 0.04, shape: 2, inks: 2, tumble: false },
]
const FALL_FROM = -40
const FALL_TO = VH + 40
const SWING_LIFT = 0.22
const SWING_TILT = 26

function sprite(shape: string[], face: string, edge: string, cx: number, cy: number): string {
  let a = ''
  let b = ''
  shape.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (row[x] !== '1') continue
      const cell = `M${x - cx} ${y - cy}h1v1h-1z`
      if (y === shape.length - 1 && x === row.lastIndexOf('1')) b += cell
      else a += cell
    }
  })
  return `<path d="${a}" fill="${face}"/><path d="${b}" fill="${edge}"/>`
}

function petalsCss(): string {
  let css = `@keyframes lf{from{transform:translateY(${FALL_FROM}px)}to{transform:translateY(${FALL_TO}px)}}`
  let sw = ''
  for (let j = 0; j <= 24; j++) {
    const s = Math.sin(TAU * (j / 24))
    const c = Math.cos(TAU * (j / 24))
    sw += `${num((j / 24) * 100, 4)}%{transform:translate(calc(var(--a) * ${num(s, 4)}px),calc(var(--a) * ${num(-SWING_LIFT * s * s, 4)}px)) rotate(${num(-SWING_TILT * c, 2)}deg)}`
  }
  css += `@keyframes sw{${sw}}`
  SWINGS.forEach((p, i) => (css += `.s${i}{animation:sw ${p}s steps(${(p * FPS) / 24}) infinite}`))
  let tb = ''
  for (let j = 0; j <= 16; j++) tb += `${num((j / 16) * 100, 4)}%{transform:scaleX(${num(Math.cos(TAU * (j / 16)), 3)})}`
  css += `@keyframes tb{${tb}}.tb{animation:tb ${TUMBLE}s steps(${(TUMBLE * FPS) / 16}) infinite}`
  FALLERS.forEach((f, i) => (css += `.f${i}{animation:lf ${f.fall}s steps(${f.fall * FPS}) infinite}`))
  return css
}

function petals(): { left: string; right: string } {
  let left = ''
  let right = ''
  FALLERS.forEach((f, i) => {
    const fd = delayFor(f.at + T0 / f.fall, f.fall)
    const y = FALL_FROM + (FALL_TO - FALL_FROM) * phaseOf(fd, f.fall)
    const period = SWINGS[f.swing] ?? 8
    const sd = delayFor(rnd(i + 200) + T0 / period, period)
    const ph = TAU * phaseOf(sd, period)
    const sx = f.amp * Math.sin(ph)
    const sy = -SWING_LIFT * f.amp * Math.sin(ph) ** 2
    const tilt = -SWING_TILT * Math.cos(ph)
    const td = delayFor(rnd(i + 300) + T0 / TUMBLE, TUMBLE)
    const flip = Math.cos(TAU * phaseOf(td, TUMBLE))
    const [face, edge] = PETAL_INKS[f.inks] ?? [5, 3]
    const shape = PETALS[f.shape] ?? []
    let inner = `<g transform="scale(${C})">${sprite(shape, ink(P, 'blossom', face ?? 5), ink(P, 'blossom', edge ?? 3), (shape[0]?.length ?? 2) / 2, shape.length / 2)}</g>`
    if (f.tumble) inner = `<g class="tb" style="animation-delay:${td}" transform="scale(${num(flip, 3)} 1)">${inner}</g>`
    const g =
      `<g class="f${i}" style="animation-delay:${fd}" transform="translate(0 ${num(y, 1)})">` +
      `<g transform="translate(${Math.round((f.u * VW) / C) * C} 0)">` +
      `<g class="s${f.swing}" style="--a:${f.amp};animation-delay:${sd}" transform="translate(${num(sx, 2)} ${num(sy, 2)}) rotate(${num(tilt, 2)})">${inner}</g></g></g>`
    if (f.u < 0.5) left += g
    else right += g
  })
  return { left, right }
}

// ---------------------------------------------------------------------------------------------------------------

/**
 * Other window shapes. The scene is sliced to the window, so on a narrow one only its middle shows: the edge groups
 * (`.el` with the left trunk and petals, `.er` with the right trunk, the rabbit and its petals) slide in to the edges
 * the window has. On a phone the rabbit shrinks a little and sits above the reply box, and the near trunk on the left
 * stands half out of the frame. On a wide window the bottom is cut, so the rabbit rises with the cut.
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
    const rise = Math.min(0, VH / 2 + hv / 2 - 60 - RY)
    let rules = `.el{transform:translate(${num(edge, 1)}px,0)}.er{transform:translate(${num(-edge, 1)}px,0)}`
    if (v.a < 0.8) {
      const k = 0.8
      const px = RX + Math.ceil(32.6 * K) * C
      rules += `.rb{transform:translate(${px}px,${RY - 40}px) scale(${k}) translate(${-px}px,${-RY}px)}.tl{transform:translate(-64px,0)}`
    } else if (rise < 0) {
      rules += `.rb{transform:translate(0,${num(rise, 1)}px)}`
    }
    css += `@media ${v.q}{${rules}}`
  }
  return css
}

function build(): string {
  const s = sky()
  const o = orchard()
  const m = meadow(o.shadows)
  const far = masses(o.crowns, 2000, 'o')
  // Each half of the blossom goes with its trunk, so a narrow window still has blossom over both.
  const topL = masses(CANOPY.filter(c => c[0] < VW / 2), 1000, 'm')
  const topR = masses(CANOPY.filter(c => c[0] >= VW / 2), 3000, 'n')
  const pt = petals()
  const rb = rabbit()
  const hg = hedge()
  const style =
    `rect,path,ellipse,circle,use{shape-rendering:crispEdges}` +
    CRISP_CSS +
    rabbitCss() +
    petalsCss() +
    layoutRules() +
    cellRules(VW, VH, 'bz') +
    `@media (prefers-reduced-motion:reduce){*{animation:none!important}}`
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VW} ${VH}" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">` +
    `<style>${style}</style>` +
    `<defs>${ditherFilter(P, 'dither', VW, VH)}${crispFilter('cr')}${bayerPattern(P, 'bay', 4, C)}${s.defs}${m.defs}${massDefs()}${far.defs}${topL.defs}${topR.defs}</defs>` +
    `<g filter="url(#dither)" style="isolation:isolate">` +
    s.body +
    crisp(hg.body) +
    crisp(hg.flecks) +
    m.body +
    crisp(o.trunks) +
    crisp(far.body) +
    crisp(far.specks) +
    crisp(smallRabbit()) +
    crisp(fallenPetals()) +
    crisp(
      `<g class="el"><g class="tl">${trunk(52, 84, HORIZON + 130, [[110, 330, 196, 226], [100, 220, 200, 70]])}</g></g>` +
        `<g class="er">${trunk(1424, 96, HORIZON + 160, [[1436, 320, 1250, 150], [1440, 210, 1330, 40]])}</g>`,
    ) +
    crisp(`<g class="er"><g class="rb">${rb.shadow}</g></g>`) +
    crisp(`<g class="er"><g class="rb">${rb.body}</g></g>`) +
    crisp(`<g class="el">${topL.body}</g><g class="er">${topR.body}</g>`) +
    crisp(`<g class="el">${topL.specks}</g><g class="er">${topR.specks}</g>`) +
    crisp(`<g class="el">${pt.left}</g><g class="er">${pt.right}</g>`) +
    `<g class="bz" style="mix-blend-mode:plus-lighter"><rect x="-4000" y="-4000" width="12000" height="10000" fill="url(#bay)"/></g>` +
    `</g></svg>`
  )
}

export const SCENE = build()
