// Fall Fox: a red fox asleep in a beech wood at golden hour, in ordered dither on 4 pixel cells.
// A low sun on the left fills the wood with amber haze and long shafts of light, the far trunks stand cool and plum
// against it, a few leaves drift down at the edges, and the fox, curled with its tail over its nose, breathes slowly,
// flicks an ear now and then and stirs the tip of its tail.
//
// How it is built: the wood (haze, shafts, trunks, canopy, floor) is grey shapes and gradients; the canopy is ragged
// masses with a sunlit rim and leaf-sized specks; the fox is drawn cell by cell from a few round parts lit from the
// upper left, then cut into layers that move about their own pivots. Every grey is mapped to its ink by the shared
// dither (see dither.ts), and every motion steps on its 12 fps clock.

import { CRISP_CSS, FPS, type Lit, band, bayerPattern, cellRules, crisp, crispFilter, delayFor, ditherFilter, grey, ink, lift, num, palette, phaseOf, rnd, settle } from './dither.ts'

const VW = 1440
const VH = 900
const C = 4 // dither cell, in scene units
const T0 = 6 // the time the scene stands at with reduced motion
const TAU = Math.PI * 2

// Materials that touch sit next to each other: bark by the haze behind it, haze by the floor, the floor by the
// leaves (and the fox, who wears the leaf inks), the leaves by the fox's cream. Shadows run cool (plum), light warm.
const P = palette([
  ['bark', ['#1A1420', '#2B2230', '#45343E', '#6E4C40']],
  ['haze', ['#3A2A3A', '#5A3A44', '#844E44', '#B26A44', '#D89052', '#F0BC72', '#F8DC9E']],
  ['floor', ['#2A1C24', '#46292C', '#6A3A2E', '#93552F', '#B97A40']],
  ['leaf', ['#5A1610', '#8E2A12', '#C24A16', '#E2772A', '#F2A540', '#F8D070']],
  ['cream', ['#A08A74', '#DCC8A8', '#F6ECD8']],
])

const HORIZON = 600 // where the floor meets the wood, in scene units
const SUN = { x: VW * 0.22, y: HORIZON - 150 } // the low sun, behind the trunks on the left
const FOX_X = 1176 // the fox's cell grid origin
const FOX_Y = 792 // the ground under the fox

// ---------------------------------------------------------------------------------------------------------------
// The wood

/** The haze behind the trunks: plum under the canopy, amber towards the floor, gold round the low sun. */
function haze(): { defs: string; body: string } {
  let stops = ''
  for (let s = 0; s <= 12; s++) {
    const y = s / 12
    stops += `<stop offset="${num(y, 4)}" stop-color="${grey(P, 'haze', 0.14 + 0.38 * y ** 1.15)}"/>`
  }
  let glow = ''
  for (let s = 0; s <= 10; s++) glow += `<stop offset="${num(s / 10, 3)}" stop-color="${lift(P, 'haze', 0.26 * (1 - s / 10) ** 1.4)}"/>`
  const defs =
    `<linearGradient id="hz" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="${HORIZON}">${stops}</linearGradient>` +
    `<radialGradient id="gl" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1">${glow}</radialGradient>`
  const body =
    `<rect x="-400" y="-200" width="${VW + 800}" height="${HORIZON + 260}" fill="url(#hz)"/>` +
    `<ellipse cx="0" cy="0" rx="1" ry="1" fill="url(#gl)" transform="translate(${SUN.x} ${SUN.y}) scale(760 380)" style="mix-blend-mode:plus-lighter"/>`
  return { defs, body }
}

/** Shafts of low sun slanting down to the right from the left, breathing slowly. Drawn on the haze alone. */
const RAY_PULSE = 16
function rays(): { defs: string; css: string; body: string } {
  let profile = ''
  for (let s = 0; s <= 10; s++) {
    const dx = -1 + s / 5
    profile += `<stop offset="${num(s / 10, 3)}" stop-color="${lift(P, 'haze', 0.17 * (1 - dx * dx))}"/>`
  }
  const defs =
    `<linearGradient id="ray" x1="0" y1="0" x2="1" y2="0">${profile}</linearGradient>` +
    `<linearGradient id="rf" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="${HORIZON}"><stop offset="0" stop-color="#444"/><stop offset=".45" stop-color="#fff"/><stop offset="1" stop-color="#333"/></linearGradient>` +
    `<mask id="rm" maskUnits="userSpaceOnUse" x="-600" y="0" width="${VW + 1200}" height="${HORIZON}"><rect x="-600" y="0" width="${VW + 1200}" height="${HORIZON}" fill="url(#rf)"/></mask>`
  let pulse = ''
  for (let j = 0; j <= 12; j++) pulse += `${num((j / 12) * 100, 3)}%{opacity:${num(0.75 + 0.25 * Math.sin(TAU * (j / 12)), 3)}}`
  const css = `@keyframes rp{${pulse}}.rp{animation:rp ${RAY_PULSE}s steps(${(RAY_PULSE * FPS) / 12}) infinite}`
  let body = `<g mask="url(#rm)" style="mix-blend-mode:plus-lighter">`
  ;[0.1, 0.25, 0.42, 0.62].forEach((u, i) => {
    const wd = (0.025 + 0.02 * rnd(i + 3)) * VW
    const pd = delayFor((T0 / RAY_PULSE + i * 0.37) % 1, RAY_PULSE)
    const op = 0.75 + 0.25 * Math.sin(TAU * phaseOf(pd, RAY_PULSE))
    body +=
      `<g class="rp" style="animation-delay:${pd};mix-blend-mode:plus-lighter" opacity="${num(op, 3)}">` +
      `<rect transform="matrix(1 0 0.55 1 0 0)" x="${num(u * VW - wd - 0.2 * HORIZON, 1)}" y="0" width="${num(2 * wd, 1)}" height="${HORIZON}" fill="url(#ray)"/></g>`
  })
  return { defs, css, body: body + `</g>` }
}

/** Far trunks: cool plum in the haze, lit down the side that faces the sun, standing on the line of the floor. */
const FAR = [0.13, 0.19, 0.27, 0.36, 0.47, 0.55, 0.63, 0.71, 0.79, 0.86, 0.93]
function farTrunks(): { body: string; shadows: string } {
  const byGrey = new Map<string, string>()
  const add = (g: string, d: string) => byGrey.set(g, (byGrey.get(g) ?? '') + d)
  let shadows = ''
  FAR.forEach((u, i) => {
    const w = Math.round(3 + 5 * rnd(i + 40)) * C
    const x = Math.round((u * VW) / C) * C
    const foot = HORIZON + Math.round(2 + 4 * rnd(i + 50)) * C
    const near = rnd(i + 60) > 0.45
    add(band(P, 'haze', near ? 0.06 : 0.2), `M${x} -10h${w}V${foot}h${-w}z`)
    // The side facing the sun, brighter the nearer the trunk stands to it.
    const lit = 0.3 + 0.2 * Math.max(0, 1 - Math.abs(x - SUN.x) / 700)
    add(band(P, 'haze', near ? lit - 0.08 : lit), `M${x} -10h${C}V${foot}h${-C}z`)
    // A long shadow across the floor, away from the sun.
    const len = 60 + 70 * rnd(i + 70)
    const run = Math.sign(x - SUN.x) * len * 1.6 + len * 0.6
    shadows += `M${x} ${foot}h${w}l${num(run, 1)} ${num(len, 1)}h${-w}z`
  })
  return { body: [...byGrey].map(([g, d]) => `<path d="${d}" fill="${g}"/>`).join(''), shadows }
}

/** The floor: sunlit leaf litter near the light, cool towards the viewer, quiet under the chat. */
function floor(shadows: string): { defs: string; body: string; litter: string } {
  const at = (y: number) => 0.74 - 0.56 * y ** 0.75
  let stops = ''
  let shade = ''
  for (let s = 0; s <= 8; s++) {
    const y = s / 8
    stops += `<stop offset="${num(y, 3)}" stop-color="${grey(P, 'floor', at(y))}"/>`
    shade += `<stop offset="${num(y, 3)}" stop-color="${grey(P, 'floor', Math.max(0.04, at(y) - 0.3))}"/>`
  }
  let pool = ''
  for (let s = 0; s <= 8; s++) pool += `<stop offset="${num(s / 8, 3)}" stop-color="${lift(P, 'floor', 0.22 * (1 - s / 8) ** 1.5)}"/>`
  const span = `gradientUnits="userSpaceOnUse" x1="0" y1="${HORIZON}" x2="0" y2="${VH + 40}"`
  const defs =
    `<linearGradient id="fl" ${span}>${stops}</linearGradient><linearGradient id="fs" ${span}>${shade}</linearGradient>` +
    `<radialGradient id="pool" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1">${pool}</radialGradient>`
  // The ground line rolls a little.
  const xs = Array.from({ length: 37 }, (_, i) => (i / 36) * (VW + 200) - 100)
  const top = xs.map(x => `${num(x, 1)} ${num(HORIZON + 6 * Math.sin(x / 140 + 1) + 4 * Math.sin(x / 61), 1)}`)
  let body = `<path d="M${top.join('L')}L${VW + 100} ${VH + 300}L-100 ${VH + 300}Z" fill="url(#fl)"/>`
  // Pools of late sun: one round the fox, one below the sun.
  body +=
    `<g style="mix-blend-mode:plus-lighter">` +
    `<ellipse cx="0" cy="0" rx="1" ry="1" fill="url(#pool)" transform="translate(${FOX_X + 90} ${FOX_Y - 30}) scale(330 90)"/>` +
    `<ellipse cx="0" cy="0" rx="1" ry="1" fill="url(#pool)" transform="translate(${SUN.x + 60} ${HORIZON + 50}) scale(380 70)"/></g>`
  body += `<path d="${shadows}" fill="url(#fs)"/>`
  // Litter: leaves and twigs in cells, thick by the trunks, thin and soft in the middle.
  const byGrey = new Map<string, string>()
  const add = (g: string, d: string) => byGrey.set(g, (byGrey.get(g) ?? '') + d)
  for (let i = 0; i < 300; i++) {
    const u = rnd(i * 3 + 1)
    const side = Math.min(u, 1 - u)
    if (side > 0.3 && rnd(i * 3 + 2) > 0.18) continue
    const y0 = HORIZON + 14 + (VH - HORIZON) * rnd(i * 3 + 7) ** 1.3
    const x = Math.round((u * VW) / C)
    const y = Math.round(y0 / C)
    const len = 2 + Math.floor(rnd(i + 900) * 2)
    const near = 1 - (y0 - HORIZON) / (VH - HORIZON)
    const base = at(1 - near)
    const g =
      side > 0.3
        ? band(P, 'floor', base - 0.12 + 0.1 * rnd(i + 77))
        : rnd(i + 31) > 0.5
          ? band(P, 'leaf', 0.1 + 0.35 * near * rnd(i + 5))
          : band(P, 'floor', base + (rnd(i + 9) - 0.5) * 0.4)
    add(g, `M${x} ${y}h${len}v1h${-len}z`)
  }
  // Each bit of litter is two or three cells in one flat ink, a layer of its own over the floor.
  const litter = `<g transform="scale(${C})">${[...byGrey].map(([g, d]) => `<path d="${d}" fill="${g}"/>`).join('')}</g>`
  return { defs, body, litter }
}

/** Leaf sprites as rows of cells: a maple-ish leaf and a beech leaf. 1 is the leaf, 2 its vein. */
const LEAF_SHAPES = [
  ['01010', '11211', '01210', '00200'],
  ['0110', '1121', '1211', '0110'],
]
function sprite(shape: string[], face: string, vein: string, cx: number, cy: number): string {
  let a = ''
  let b = ''
  shape.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const cell = `M${x - cx} ${y - cy}h1v1h-1z`
      if (row[x] === '1') a += cell
      else if (row[x] === '2') b += cell
    }
  })
  return `<path d="${a}" fill="${face}"/><path d="${b}" fill="${vein}"/>`
}

/** Leaf inks, as [face, vein] steps on the leaf ramp: gold, orange, pale gold, red. */
const LEAF_INKS = [
  [4, 3],
  [3, 2],
  [5, 4],
  [2, 1],
]

/** Fallen leaves lying in the light. */
function fallen(): string {
  const spots: [number, number, number][] = [
    [1130, 810, 0],
    [1418, 830, 2],
    [1080, 760, 1],
    [168, 690, 0],
    [256, 742, 3],
    [96, 800, 2],
    [1310, 860, 3],
    [344, 668, 1],
  ]
  return spots
    .map(([x, y, k], i) => {
      const [f, v] = LEAF_INKS[k] ?? [4, 3]
      const at = `translate(${Math.round(x / C) * C} ${Math.round(y / C) * C}) scale(${C})`
      return `<g transform="${at}">${sprite(LEAF_SHAPES[i % 2] ?? [], ink(P, 'leaf', f ?? 4), ink(P, 'leaf', v ?? 3), 0, 0)}</g>`
    })
    .join('')
}

/** A near trunk: cool bark, warm light down its left, a flare of roots, a few cracks. x is its left side. */
function trunk(x: number, w: number, foot: number): string {
  const b = (t: number) => grey(P, 'bark', t)
  let out = `<path d="M${x} -20h${w}V${foot - 30}q12 18 26 30H${x - 26}q14 -12 26 -30z" fill="${b(0.22)}"/>`
  out += `<rect x="${x}" y="-20" width="${Math.round(w * 0.22)}" height="${foot - 10}" fill="${b(0.9)}"/>`
  out += `<rect x="${x + Math.round(w * 0.22)}" y="-20" width="${Math.round(w * 0.16)}" height="${foot - 18}" fill="${b(0.55)}"/>`
  let cracks = ''
  for (let i = 0; i < 14; i++) {
    const cx = x + 8 + Math.round(((w - 16) * rnd(i * 5 + x)) / C) * C
    const cy = Math.round((40 + (foot - 80) * rnd(i * 7 + x)) / C) * C
    cracks += `M${cx} ${cy}h${C}v${C * (3 + Math.floor(4 * rnd(i + x)))}h${-C}z`
  }
  return out + `<path d="${cracks}" fill="${ink(P, 'bark', 0)}"/>`
}

// ---------------------------------------------------------------------------------------------------------------
// The canopy: ragged masses of leaves. Each mass is one outline, lobed at large scale and jagged at the scale of a
// leaf, drawn twice: once in the light, then again offset down and right in its shade, so a sunlit rim is left on
// the side facing the sun. Leaf-sized specks lighter and darker than the mass give it texture.

type Mass = [x: number, y: number, rx: number, ry: number, tone: number]
// tone: 0 a back mass in shade, 1 a front mass in the light.
const MASSES: Mass[] = [
  [-40, 50, 220, 170, 0],
  [210, 20, 210, 120, 0],
  [470, -10, 230, 90, 0],
  [760, -20, 250, 85, 0],
  [1030, -10, 220, 95, 0],
  [1260, 30, 220, 140, 0],
  [1480, 80, 200, 200, 0],
  [60, 210, 160, 115, 1],
  [270, 110, 150, 80, 1],
  [500, 40, 130, 55, 1],
  [790, 30, 150, 50, 1],
  [1050, 50, 130, 60, 1],
  [1230, 125, 150, 90, 1],
  [1410, 230, 140, 125, 1],
  [-20, 350, 90, 75, 1],
  [150, 315, 62, 44, 1],
  [345, 196, 60, 36, 1],
  [1120, 175, 62, 40, 1],
  [1300, 330, 60, 44, 1],
  [1460, 400, 70, 70, 1],
]

/** The ragged outline of a mass, on the cell grid. */
function outline(m: Mass, seed: number): string {
  const [cx, cy, rx, ry] = m
  const n = Math.max(28, Math.round((rx + ry) / 6))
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

/** Three fills by the box of each mass: the light, a front mass in its shade, a back mass in deep shade. */
function massDefs(): string {
  const ramp = (id: string, from: number, to: number) => {
    let stops = ''
    for (let s = 0; s <= 6; s++) stops += `<stop offset="${num(s / 6, 3)}" stop-color="${grey(P, 'leaf', from + (to - from) * (s / 6))}"/>`
    return `<linearGradient id="${id}" x1="0" y1="0" x2=".8" y2="1">${stops}</linearGradient>`
  }
  return ramp('mL', 0.8, 0.5) + ramp('mF', 0.62, 0.14) + ramp('mB', 0.34, 0.04)
}

function masses(list: Mass[], seed: number, idp: string): { defs: string; body: string; specks: string } {
  let defs = ''
  let body = ''
  // Specks are square dots, a cell each, drawn as zero-length strokes with square caps: a few bytes a speck.
  const specks = new Map<string, [number, number][]>()
  list.forEach((m, i) => {
    const id = `${idp}${i}`
    const [cx, cy, rx, ry, tone] = m
    defs += `<path id="${id}" d="${outline(m, seed + i * 7)}"/>`
    if (tone > 0) body += `<use href="#${id}" fill="url(#mL)"/>`
    body += `<use href="#${id}" transform="translate(${C * 2} ${C * 3})" fill="url(#m${tone > 0 ? 'F' : 'B'})"/>`
    const count = Math.round((rx * ry) / (tone > 0 ? 130 : 340))
    for (let k = 0; k < count; k++) {
      const s = seed + i * 131 + k
      const a = TAU * rnd(s)
      const r = Math.sqrt(rnd(s + 17)) * 0.85
      const px = cx + Math.cos(a) * rx * r + C * 2
      const py = cy + Math.sin(a) * ry * r + C * 3
      // The value the mass has there, by its box, then a leaf lighter or darker than it.
      const t = Math.min(1, Math.max(0, ((px - (cx - rx)) / (2 * rx)) * 0.45 + ((py - (cy - ry)) / (2 * ry)) * 0.55))
      const base = tone > 0 ? 0.62 + (0.14 - 0.62) * t : 0.34 + (0.04 - 0.34) * t
      // Leaves catch the light more towards the sun, and the gaps between them are deep.
      const lit = rnd(s + 29) < 0.55 - 0.35 * t
      // Every leaf is two cells in one flat ink, so the tile never breaks it into odd cells.
      const g = band(P, 'leaf', base + (lit ? 0.24 : -0.2))
      const cell = [Math.round(px / C), Math.round(py / C)] as [number, number]
      specks.set(g, [...(specks.get(g) ?? []), cell, [cell[0] + (rnd(s + 43) < 0.5 ? 1 : 0), cell[1] + 1]])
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
  // The specks are a layer of their own, so their edges never blend with the leaves under them.
  return { defs, body, specks: `<g transform="scale(${C}) translate(.5 .5)" stroke-width="1" stroke-linecap="square" fill="none">${dots}</g>` }
}

// ---------------------------------------------------------------------------------------------------------------
// The fox, drawn facing left in its own units and mirrored when it is cut into paths, so it faces right in the scene
// and keeps its head out from behind the chat. The light comes from the upper left of the scene, so in the fox's
// units it comes from the upper right. One fox unit is K cells; the ground is at y = 0, y runs down.
//
// It lies curled in a ball: a round body with the rump a little high, the head resting at the front, and the tail
// wrapped round the front along the ground and up over the nose, its cream tip lying on the muzzle under the eye.

type Hit = { nx: number; ny: number; nz: number; s?: number }
type Mat = 'leaf' | 'cream' | 'bark'
type Part = { name: string; layer: string; mat: Mat; base: number; gain: number; hit: (x: number, y: number) => Hit | null }

// From the upper right of the fox's own units, which is the upper left once it is mirrored into the scene.
const LIGHT = (() => {
  const l = [0.55, -0.72, 0.42]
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

function tri(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, n: Hit) {
  return (x: number, y: number): Hit | null => {
    const s = (px: number, py: number, qx: number, qy: number) => (x - qx) * (py - qy) - (px - qx) * (y - qy)
    const d1 = s(ax, ay, bx, by)
    const d2 = s(bx, by, cx, cy)
    const d3 = s(cx, cy, ax, ay)
    const neg = d1 < 0 || d2 < 0 || d3 < 0
    const pos = d1 > 0 || d2 > 0 || d3 > 0
    return neg && pos ? null : n
  }
}

/** A tube along a polyline with a radius at each point, tufted along its length. The hit carries how far along. */
function tube(pts: [number, number][], rad: number[], tuft: number) {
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
      const s = s0 + t * L
      const r = (rad[i] ?? 1) + ((rad[i + 1] ?? 1) - (rad[i] ?? 1)) * t + tuft * Math.sin(s * 1.5)
      const dx = (x - ax - t * (bx - ax)) / r
      const dy = (y - ay - t * (by - ay)) / r
      const d = Math.hypot(dx, dy)
      if (d <= score) {
        score = d
        best = { nx: dx, ny: dy, nz: Math.sqrt(1 - d * d), s }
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

/** Distance from (x, y) to the segment from a to b. */
function toSegment(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax
  const vy = by - ay
  const t = Math.min(1, Math.max(0, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy)))
  return Math.hypot(x - ax - t * vx, y - ay - t * vy)
}

const K = 1.3
const TAIL_PTS: [number, number][] = [
  [37, -4.5],
  [27, -2.8],
  [16, -2.9],
  [7, -4.4],
  [2.6, -8.4],
  [4.2, -12.3],
  [7.4, -13],
]
const TAIL_RAD = [3.2, 4.4, 4.6, 4.3, 3.9, 3.2, 2.2]
const TAIL = tube(TAIL_PTS, TAIL_RAD, 0.35)
const TAIL_LEN = TAIL_PTS.slice(1).reduce((a, p, i) => a + Math.hypot(p[0] - (TAIL_PTS[i]?.[0] ?? 0), p[1] - (TAIL_PTS[i]?.[1] ?? 0)), 0)
const TIP_FROM = TAIL_LEN - 11 // the tip layer, which stirs, starts here along the tail
const CREAM_FROM = TAIL_LEN - 5 // and the cream here
const TIP_PIVOT = TAIL_PTS[4] ?? [0, 0] // where the tail turns up in front of the nose
const EAR = { x: 11.5, y: -19.7 } // the near ear pivots about its base
const BODY_X = 25 // the body breathes about this point on the ground

// Back to front: where parts overlap, the later one owns the cell.
const FOX_PARTS: Part[] = [
  {
    name: 'body',
    layer: 'body',
    mat: 'leaf',
    base: 0.14,
    gain: 0.62,
    hit: (x, y) => (y <= 0.4 ? or(ell(24, -11.5, 17, 13.5), ell(31, -13, 10.5, 11))(x, y) : null),
  },
  { name: 'far ear', layer: 'head', mat: 'leaf', base: 0.18, gain: 0.34, hit: tri(14, -19.6, 19.6, -18.2, 20.6, -27.2, { nx: 0.3, ny: -0.5, nz: 0.8 }) },
  {
    name: 'head',
    layer: 'head',
    mat: 'leaf',
    base: 0.24,
    gain: 0.6,
    hit: or(ell(12, -14, 7, 6.6), tube([[10, -12.6], [4.6, -11]], [3.6, 1.8], 0)),
  },
  { name: 'tail', layer: 'tail', mat: 'leaf', base: 0.24, gain: 0.62, hit: (x, y) => (y <= 0.4 ? sOf(TAIL(x, y), 0, TIP_FROM) : null) },
  { name: 'tip', layer: 'tip', mat: 'leaf', base: 0.24, gain: 0.66, hit: (x, y) => sOf(TAIL(x, y), TIP_FROM, Infinity) },
  { name: 'ear', layer: 'ear', mat: 'leaf', base: 0.22, gain: 0.56, hit: tri(8.3, -19.2, 14.8, -20.2, 12.8, -29, { nx: 0.35, ny: -0.45, nz: 0.82 }) },
]

/** A tail hit only where it lies between s0 and s1 along the tail. */
function sOf(h: Hit | null, s0: number, s1: number): Hit | null {
  return h && (h.s ?? 0) >= s0 && (h.s ?? 0) < s1 ? h : null
}

const IN_EAR = tri(10.2, -20, 13.6, -20.4, 12.9, -25.4, { nx: 0, ny: 0, nz: 1 })

/** The markings: a closed eye, a nose, a cream jaw and inner ear, dark ear tips and backs, the cream tail tip. */
function marking(part: Part, x: number, y: number, h: Hit): { mat: Mat; add: number } | null {
  if (part.name === 'head') {
    // The eye: a short lid line, its outer end turned up.
    if (Math.min(toSegment(x, y, 8.4, -15.6, 11.2, -15.6), toSegment(x, y, 11.2, -15.6, 12.2, -16.5)) < 0.42) return { mat: 'bark', add: 0 }
    if (Math.hypot(x - 4.6, y + 11.4) < 1.1) return { mat: 'bark', add: 0 }
    if (y > -12.8 + 0.28 * (x - 4.6)) return { mat: 'cream', add: 0.12 }
  }
  if (part.name === 'tip' && (h.s ?? 0) > CREAM_FROM + 0.9 * Math.sin(y * 2.1 + x)) return { mat: 'cream', add: 0.02 }
  if (part.name === 'ear' && y < -26) return { mat: 'bark', add: 0 }
  if (part.name === 'ear' && toSegment(x, y, 12.8, -29, 14.8, -20.2) < 0.7) return { mat: 'leaf', add: -1 }
  if (part.name === 'ear' && IN_EAR(x, y)) return { mat: 'cream', add: -0.45 }
  if (part.name === 'far ear' && y < -24.6) return { mat: 'bark', add: 0 }
  return null
}

// `under` is the body's own grey where a part in front owns the cell, so the breathing body never shows a gap.
type Cell = { layer: string; g: string; under: string }
const FX0 = -3
const FX1 = Math.ceil(43.5 * K)
const FY0 = -Math.ceil(29.6 * K)

const shadeOf = (p: Part, h: Hit) => p.base + p.gain * Math.max(0, h.nx * (LIGHT[0] ?? 0) + h.ny * (LIGHT[1] ?? 0) + h.nz * (LIGHT[2] ?? 0))

function foxCells(): Cell[][] {
  // A cell's centre in the fox's own units.
  const u = (c: number) => (c + 0.5) / K
  const owner: number[][] = []
  for (let y = FY0; y < 1; y++) {
    const row: number[] = []
    for (let x = FX0; x < FX1; x++) {
      let o = -1
      FOX_PARTS.forEach((p, i) => {
        if (p.hit(u(x), u(y))) o = i
      })
      row.push(o)
    }
    owner.push(row)
  }
  const at = (x: number, y: number) => owner[y - FY0]?.[x - FX0] ?? -1
  const sides: [number, number][] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]
  const lit: (Lit<Mat> | null)[][] = []
  for (let y = FY0; y < 1; y++) {
    const row: (Lit<Mat> | null)[] = []
    for (let x = FX0; x < FX1; x++) {
      const o = at(x, y)
      const p = FOX_PARTS[o]
      if (o < 0 || p === undefined) {
        row.push(null)
        continue
      }
      const h = p.hit(u(x), u(y)) as Hit
      // Fur in flat bands lit from the upper left. A part in front shades the cells of the one behind that touch it
      // by a level; open sides towards the light catch a rim a level up.
      let v = shadeOf(p, h)
      let step = 0
      for (const [dx, dy] of sides) {
        const n = at(x + dx, y + dy)
        if (n > o) step = -1
        else if (n < 0 && (dx > 0 || dy < 0) && step === 0) step = 1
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
      row.push({ o, mat, lv: Math.max(0, Math.min(top, Math.round(Math.min(1, Math.max(0, v)) * top) + (keep ? 0 : step))), keep })
    }
    lit.push(row)
  }
  settle(lit)
  const body = FOX_PARTS[0] as Part
  const grid: Cell[][] = lit.map((row, j) =>
    row.map((c, i) => {
      if (c === null) return { layer: '', g: '', under: '' }
      const p = FOX_PARTS[c.o] as Part
      const bh = c.o > 0 ? body.hit(u(FX0 + i), u(FY0 + j)) : null
      const under = bh ? band(P, 'leaf', shadeOf(body, bh) - 0.08) : ''
      return { layer: p.layer, g: c.mat === 'bark' ? ink(P, 'bark', 0) : ink(P, c.mat, c.lv), under }
    }),
  )
  return grid
}

/**
 * One layer of the fox as paths of horizontal runs, one path per grey, mirrored left to right, in cells relative to
 * (ox, oy), a point given on the grid before mirroring. A grid point p lands on FX0 + FX1 - p.
 */
function layerPaths(grid: Cell[][], layer: string, ox: number, oy: number): string {
  const byGrey = new Map<string, string>()
  // The body layer also lays its flat under-grey beneath the parts in front of it.
  const pick = (c: Cell | undefined) => (c === undefined ? '' : c.layer === layer ? c.g : layer === 'body' ? c.under : '')
  grid.forEach((row, j) => {
    let i = 0
    while (i < row.length) {
      const g = pick(row[i])
      if (g === '') {
        i++
        continue
      }
      let k = i + 1
      while (k < row.length && pick(row[k]) === g) k++
      const d = `M${ox - k - FX0} ${j + FY0 - oy}h${k - i}v1h${i - k}z`
      byGrey.set(g, (byGrey.get(g) ?? '') + d)
      i = k
    }
  })
  return [...byGrey].map(([g, d]) => `<path d="${d}" fill="${g}"/>`).join('')
}

// Slow breath, an ear flick now and then, the tail tip stirring: periods that seldom line up.
const BREATH = 5
// The breath in whole cells: for these ticks of each breath the body is drawn a cell taller, so no row of fur ever
// lands between cells and blends with the next.
const BREATH_IN: [number, number] = [22, 48]
const FLICK = 13
const FLICK_ANGLES = [0, -10, -17, -12, -4, -3, -8, -11, -7, -3, -1, 0]
const STIR = 18

const breathOf = (grid: Cell[][]) => 1 + 1 / -Math.min(...grid.flatMap((row, j) => (row.some(c => c.layer === 'body') ? [j + FY0] : [])))
const inhaled = (tick: number) => tick >= BREATH_IN[0] && tick < BREATH_IN[1]

function foxCss(): string {
  const up = num(breathOf(foxCells()), 4)
  const n = BREATH * FPS
  // The flick, one keyframe a tick so it steps on the shared clock: back, a rebound, a smaller second flick, still.
  const ticks = FLICK * FPS
  const at0 = Math.round(ticks * 0.86)
  let ef = `0%{transform:rotate(0)}`
  FLICK_ANGLES.forEach((a, j) => (ef += `${num(((at0 + j) / ticks) * 100, 4)}%{transform:rotate(${a}deg)}`))
  const flick = `@keyframes ef{${ef}100%{transform:rotate(0)}}`
  // The tail tip lifts off the muzzle a little and settles again.
  let st = ''
  for (let j = 0; j <= 24; j++) {
    const p = j / 24
    const a = p < 0.55 ? 0 : 9 * Math.sin(Math.PI * Math.min(1, (p - 0.55) / 0.4)) ** 2
    st += `${num(p * 100, 3)}%{transform:rotate(${num(a, 2)}deg)}`
  }
  return (
    `@keyframes br{0%{transform:scaleY(1)}${num((BREATH_IN[0] / n) * 100, 3)}%{transform:scaleY(${up})}` +
    `${num((BREATH_IN[1] / n) * 100, 3)}%{transform:scaleY(1)}}.br{animation:br ${BREATH}s step-end infinite}` +
    `${flick}.ef{animation:ef ${FLICK}s steps(1) infinite}` +
    `@keyframes ts{${st}}.ts{animation:ts ${STIR}s steps(${(STIR * FPS) / 24}) infinite}`
  )
}

function fox(): { shadow: string; body: string } {
  const grid = foxCells()
  const breath = delayFor(T0 / BREATH, BREATH)
  const flick = delayFor(T0 / FLICK + 0.3, FLICK)
  const stir = delayFor(T0 / STIR, STIR)
  // Pivots in whole cells, before mirroring: every path then lands on the cell grid, moving or not.
  const tip = { x: Math.round(TIP_PIVOT[0] * K), y: Math.round(TIP_PIVOT[1] * K) }
  const ear = { x: Math.round(EAR.x * K), y: Math.round(EAR.y * K) }
  const body = Math.round(BODY_X * K)
  const at = (px: number, py: number, inner: string) => `<g transform="translate(${FX0 + FX1 - px} ${py})">${inner}</g>`
  // A contact shadow on the floor first, then body, head, tail, tip and ear, back to front.
  const shadow = `<ellipse cx="${num(FOX_X + (FX0 + FX1 - 22 * K) * C, 1)}" cy="${FOX_Y + 2}" rx="${num(23 * K * C, 1)}" ry="${3.4 * C}" fill="${ink(P, 'floor', 0)}"/>`
  // The shadow is its own layer: drawn with the fox, its edge under the fur would blend the two greys.
  return {
    shadow,
    body:
    `<g transform="translate(${FOX_X} ${FOX_Y}) scale(${C})">` +
    at(body, 0, `<g class="br" style="animation-delay:${breath}" transform="scale(1 ${inhaled(Math.round(phaseOf(breath, BREATH) * BREATH * FPS)) ? num(breathOf(grid), 4) : 1})">${layerPaths(grid, 'body', body, 0)}</g>`) +
    at(0, 0, layerPaths(grid, 'head', 0, 0)) +
    at(0, 0, layerPaths(grid, 'tail', 0, 0)) +
    at(tip.x, tip.y, `<g class="ts" style="animation-delay:${stir}" transform="rotate(0)">${layerPaths(grid, 'tip', tip.x, tip.y)}</g>`) +
    at(ear.x, ear.y, `<g class="ef" style="animation-delay:${flick}" transform="rotate(0)">${layerPaths(grid, 'ear', ear.x, ear.y)}</g>`) +
    `</g>`,
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Falling leaves: each falls straight on its own slow clock, swings like a pendulum on another (tilting the way it
// moves and lifting a little at the ends of the swing), and some tumble over on a third. They keep to the edges.

const SWINGS = [6, 8, 10] // seconds; 24 samples each, so steps of 3, 4 and 5 ticks
const TUMBLE = 4
const FALLERS: { u: number; fall: number; swing: number; amp: number; at: number; shape: number; inks: number; tumble: boolean }[] = [
  { u: 0.05, fall: 38, swing: 0, amp: 34, at: 0.32, shape: 0, inks: 0, tumble: false },
  { u: 0.13, fall: 44, swing: 1, amp: 46, at: 0.71, shape: 1, inks: 2, tumble: true },
  { u: 0.2, fall: 33, swing: 2, amp: 30, at: 0.12, shape: 0, inks: 1, tumble: false },
  { u: 0.09, fall: 41, swing: 1, amp: 40, at: 0.55, shape: 1, inks: 3, tumble: false },
  { u: 0.8, fall: 36, swing: 2, amp: 38, at: 0.45, shape: 0, inks: 2, tumble: true },
  { u: 0.88, fall: 42, swing: 0, amp: 30, at: 0.18, shape: 1, inks: 0, tumble: false },
  { u: 0.95, fall: 35, swing: 1, amp: 42, at: 0.83, shape: 0, inks: 1, tumble: false },
  { u: 0.74, fall: 47, swing: 2, amp: 26, at: 0.62, shape: 1, inks: 3, tumble: true },
]
const FALL_FROM = -40
const FALL_TO = VH + 40
const SWING_LIFT = 0.22
const SWING_TILT = 26

function leavesCss(): string {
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

function leaves(): { left: string; right: string } {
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
    const rot = -SWING_TILT * Math.cos(ph)
    const td = delayFor(rnd(i + 300) + T0 / TUMBLE, TUMBLE)
    const flip = Math.cos(TAU * phaseOf(td, TUMBLE))
    const [face, vein] = LEAF_INKS[f.inks] ?? [4, 3]
    const shape = LEAF_SHAPES[f.shape] ?? []
    let inner = `<g transform="scale(${C})">${sprite(shape, ink(P, 'leaf', face ?? 4), ink(P, 'leaf', vein ?? 3), (shape[0]?.length ?? 4) / 2, shape.length / 2)}</g>`
    if (f.tumble) inner = `<g class="tb" style="animation-delay:${td}" transform="scale(${num(flip, 3)} 1)">${inner}</g>`
    const g =
      `<g class="f${i}" style="animation-delay:${fd}" transform="translate(0 ${num(y, 1)})">` +
      `<g transform="translate(${Math.round((f.u * VW) / C) * C} 0)">` +
      `<g class="s${f.swing}" style="--a:${f.amp};animation-delay:${sd}" transform="translate(${num(sx, 2)} ${num(sy, 2)}) rotate(${num(rot, 2)})">${inner}</g></g></g>`
    if (f.u < 0.5) left += g
    else right += g
  })
  return { left, right }
}

// ---------------------------------------------------------------------------------------------------------------

/**
 * Other window shapes. The scene is sliced to the window, so on a narrow one only its middle shows: the edge groups
 * (`.el` with the left trunk and leaves, `.er` with the right trunk, the fox and its leaves) slide in to the edges the
 * window has. On a phone the fox shrinks a little and sits above the reply box, and the near trunk on the left stands
 * half out of the frame. On a wide window the bottom is cut, so the fox rises with the cut.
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
    const rise = Math.min(0, VH / 2 + hv / 2 - 60 - FOX_Y)
    let rules = `.el{transform:translate(${num(edge, 1)}px,0)}.er{transform:translate(${num(-edge, 1)}px,0)}`
    if (v.a < 0.8) {
      const k = 0.8
      const px = FOX_X + FX1 * C
      rules += `.fx{transform:translate(${px}px,${FOX_Y - 70}px) scale(${k}) translate(${-px}px,${-FOX_Y}px)}.tl{transform:translate(-64px,0)}`
    } else if (rise < 0) {
      rules += `.fx{transform:translate(0,${num(rise, 1)}px)}`
    }
    css += `@media ${v.q}{${rules}}`
  }
  return css
}

function build(): string {
  const h = haze()
  const r = rays()
  const far = farTrunks()
  const f = floor(far.shadows)
  const top = masses(MASSES, 1000, 'm')
  const lv = leaves()
  const fx = fox()
  const style =
    `rect,path,ellipse,use{shape-rendering:crispEdges}` +
    CRISP_CSS +
    r.css +
    foxCss() +
    leavesCss() +
    layoutRules() +
    cellRules(VW, VH, 'bz') +
    `@media (prefers-reduced-motion:reduce){*{animation:none!important}}`
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VW} ${VH}" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">` +
    `<style>${style}</style>` +
    `<defs>${ditherFilter(P, 'dither', VW, VH)}${crispFilter()}${bayerPattern(P, 'bay', 4, C)}${h.defs}${r.defs}${f.defs}${massDefs()}${top.defs}</defs>` +
    `<g filter="url(#dither)" style="isolation:isolate">` +
    h.body +
    r.body +
    crisp(far.body) +
    f.body +
    crisp(f.litter) +
    crisp(fallen()) +
    crisp(`<g class="el"><g class="tl">${trunk(52, 84, HORIZON + 120)}</g></g><g class="er">${trunk(1424, 96, HORIZON + 150)}</g>`) +
    crisp(`<g class="er"><g class="fx">${fx.shadow}</g></g>`) +
    crisp(`<g class="er"><g class="fx">${fx.body}</g></g>`) +
    crisp(top.body) +
    crisp(top.specks) +
    crisp(`<g class="el">${lv.left}</g><g class="er">${lv.right}</g>`) +
    `<g class="bz" style="mix-blend-mode:plus-lighter"><rect x="-4000" y="-4000" width="12000" height="10000" fill="url(#bay)"/></g>` +
    `</g></svg>`
  )
}

export const SCENE = build()
