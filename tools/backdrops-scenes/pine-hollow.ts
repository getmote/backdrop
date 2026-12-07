// Pine Hollow: a snowy pine forest at blue hour, in ordered dither on 4 pixel cells. Two arctic foxes rest at the
// edges of a clearing, one curled asleep, one sitting up and watching the sky; a third pads out from the trees now
// and then, stops to sniff the snow and goes back. Snow falls softly, and a small shooting star crosses the sky
// three times in a 96 second cycle (gaps of 28, 29 and 39 seconds). The sitting fox looks up after each one.
//
// How it is built: the sky and the ground are dithered gradients; the pines are flat silhouettes, each drawn twice,
// once in snow and once in needles a few rows lower, so snow shows wherever a bough is open to the sky. The foxes
// are cell art rasterised from a few lit ellipses into flat bands, a frame per pose, and frames are swapped by
// opacity 0 or 1 only. Anything that fades (the shooting star, twinkling stars) is a star or sky ink over the sky,
// and the star inks sit just before the sky's, so its blend stays on those inks. Snow is three tiled layers, one
// moving rect each, stepping a whole cell at a time. Everything is grey first and gets its inks from the shared dither (see dither.ts).

import { CRISP_CSS, FPS, bayerPattern, cellRules, crisp, crispFilter, delayFor, ditherFilter, grey, ink, num, palette, rnd } from './dither.ts'

const VW = 1440
const VH = 900
const C = 4 // dither cell, in scene units
const TICK = 1 / FPS
const TAU = Math.PI * 2
const HORIZON = 128 // cell row where the snow meets the far trees
const HALF_TICK = `-${num(TICK / 2, 4)}s` // the delay of an animation that starts at its first frame

// Blue hour: one saturated cobalt blue (hue 218) throughout, no near blacks, from a deep zenith to a luminous
// horizon, snow lit blue by the sky, white foxes with blue shade. Materials that touch sit next to each other: stars by the sky, the sky by the far trees, needles by
// the snow, the foxes between the snow and their dark eyes. Far layers borrow the sky's blues, as atmospheric
// perspective asks.
const P = palette([
  ['star', ['#DCE9FE', '#89B3FA']],
  ['sky', ['#041F4E', '#052761', '#063079', '#083A91', '#0946AE', '#0B53D0']],
  ['far', ['#083F9E', '#0A4AB8']],
  ['pine', ['#021536', '#041F4E', '#083581']],
  ['snow', ['#063079', '#083C96', '#0A4AB8', '#0B57DA', '#2A74F4']],
  ['fox', ['#1D69ED', '#5F97F7', '#A1C2FD', '#DBE8FF']],
  ['dark', ['#020E22']],
])
// The stars sit before the sky, not between it and the far trees, so a blended edge on the horizon never lands on
// a star's ink. White comes first, so a pale star fading out passes only into the dark sky.

/** A level on a material's ramp (0 is its first ink) as the grey that names it. */
const lv = (mat: string, level: number) => grey(P, mat, level / Math.max(1, (P.size[mat] ?? 1) - 1))

// ---------------------------------------------------------------- cell art

type Cell = { x: number; y: number; g: string }

/** Cells as paths, one per grey, each run of a row as a 1 cell high rect, in cell units. */
function cellPaths(cells: Cell[]): string {
  const byGrey = new Map<string, Map<number, number[]>>()
  for (const c of cells) {
    const rows = byGrey.get(c.g) ?? new Map<number, number[]>()
    byGrey.set(c.g, rows)
    const row = rows.get(c.y) ?? []
    rows.set(c.y, row)
    row.push(c.x)
  }
  let out = ''
  for (const [g, rows] of byGrey) {
    let d = ''
    for (const [y, xs] of rows) {
      xs.sort((a, b) => a - b)
      let i = 0
      while (i < xs.length) {
        let j = i
        while (j + 1 < xs.length && xs[j + 1] === (xs[j] ?? 0) + 1) j++
        const w = j - i + 1
        d += `M${xs[i]} ${y}h${w}v1h-${w}z`
        i = j + 1
      }
    }
    out += `<path d="${d}" fill="${g}"/>`
  }
  return out
}

/** A part of a fox: a lit ellipse or a flat polygon, in cells. `grp` keeps creases between parts, not within one. */
type Part = {
  e?: [number, number, number, number, number?] // cx, cy, rx, ry, rotation in degrees
  p?: [number, number][]
  z: number
  grp: string
  mat?: 'fox' | 'dark' | 'snow'
  base: number // level on the material's ramp
  gain?: number // levels added by the light
}

// Light from the open sky: mostly from above, a little from the left.
const L = (() => {
  const v = [-0.3, -0.82, 0.48]
  const n = Math.hypot(v[0] ?? 0, v[1] ?? 0, v[2] ?? 0)
  return v.map(c => c / n) as [number, number, number]
})()

function inside(pt: Part, x: number, y: number): { ok: boolean; lit: number } {
  if (pt.e) {
    const [cx, cy, rx, ry, rot = 0] = pt.e
    const r = (rot * Math.PI) / 180
    const dx = x - cx
    const dy = y - cy
    const u = (dx * Math.cos(r) + dy * Math.sin(r)) / rx
    const v = (-dx * Math.sin(r) + dy * Math.cos(r)) / ry
    const d = u * u + v * v
    if (d > 1) return { ok: false, lit: 0 }
    const nx = u * Math.cos(r) - v * Math.sin(r)
    const ny = u * Math.sin(r) + v * Math.cos(r)
    const nz = Math.sqrt(Math.max(0, 1 - d))
    return { ok: true, lit: Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]) }
  }
  const pts = pt.p ?? []
  let inPoly = false
  let top = Infinity
  let bottom = -Infinity
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i] ?? [0, 0]
    const [xj, yj] = pts[j] ?? [0, 0]
    top = Math.min(top, yi)
    bottom = Math.max(bottom, yi)
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inPoly = !inPoly
  }
  return { ok: inPoly, lit: 0.9 - (0.5 * (y - top)) / Math.max(1, bottom - top) }
}

/** Rasterises parts to cells: the front part wins, its light gives a whole level (flat bands, no dither inside). */
function raster(parts: Part[]): Cell[] {
  let x0 = Infinity
  let x1 = -Infinity
  let y0 = Infinity
  let y1 = -Infinity
  for (const pt of parts) {
    if (pt.e) {
      const m = Math.max(pt.e[2], pt.e[3])
      x0 = Math.min(x0, pt.e[0] - m)
      x1 = Math.max(x1, pt.e[0] + m)
      y0 = Math.min(y0, pt.e[1] - m)
      y1 = Math.max(y1, pt.e[1] + m)
    }
    for (const [px, py] of pt.p ?? []) {
      x0 = Math.min(x0, px)
      x1 = Math.max(x1, px)
      y0 = Math.min(y0, py)
      y1 = Math.max(y1, py)
    }
  }
  const sorted = [...parts].sort((a, b) => b.z - a.z)
  const hit = new Map<string, { pt: Part; lit: number }>()
  for (let y = Math.floor(y0) - 1; y <= Math.ceil(y1); y++) {
    for (let x = Math.floor(x0) - 1; x <= Math.ceil(x1); x++) {
      for (const pt of sorted) {
        const h = inside(pt, x + 0.5, y + 0.5)
        if (h.ok) {
          hit.set(`${x},${y}`, { pt, lit: h.lit })
          break
        }
      }
    }
  }
  const cells: Cell[] = []
  for (const [spot, { pt, lit }] of hit) {
    const [x, y] = spot.split(',').map(Number) as [number, number]
    const mat = pt.mat ?? 'fox'
    if (mat === 'dark') {
      cells.push({ x, y, g: ink(P, 'dark', 0) })
      continue
    }
    let level = pt.base + (pt.gain ?? 0) * lit
    // A crease where a part in front meets this one: one level darker on the part behind.
    if (mat === 'fox') {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const n = hit.get(`${x + dx},${y + dy}`)
        if (n && n.pt.grp !== pt.grp && n.pt.z > pt.z && (n.pt.mat ?? 'fox') === 'fox') {
          level -= 1
          break
        }
      }
    }
    const top = (P.size[mat] ?? 1) - 1
    // Fox inks are flat bands; a shadow on the snow keeps quarter levels, so its rim dithers softly into the snow.
    const q = mat === 'snow' ? Math.round(level * 4) / 4 : Math.round(level)
    cells.push({ x, y, g: lv(mat, Math.max(0, Math.min(top, q))) })
  }
  return cells
}

/** Parts turned about a pivot, for heads, ears and tails. */
function turn(parts: Part[], px: number, py: number, deg: number): Part[] {
  const r = (deg * Math.PI) / 180
  const rot = (x: number, y: number): [number, number] => [
    px + (x - px) * Math.cos(r) - (y - py) * Math.sin(r),
    py + (x - px) * Math.sin(r) + (y - py) * Math.cos(r),
  ]
  return parts.map(pt => {
    if (pt.e) {
      const [cx, cy, rx, ry, a = 0] = pt.e
      const [nx, ny] = rot(cx, cy)
      return { ...pt, e: [nx, ny, rx, ry, a + deg] }
    }
    return { ...pt, p: (pt.p ?? []).map(([x, y]) => rot(x, y)) }
  })
}

/** Parts scaled about the ground point 0 0. */
const grow = (parts: Part[], k: number): Part[] =>
  parts.map(pt =>
    pt.e
      ? { ...pt, e: [pt.e[0] * k, pt.e[1] * k, pt.e[2] * k, pt.e[3] * k, pt.e[4]] }
      : { ...pt, p: (pt.p ?? []).map(([x, y]): [number, number] => [x * k, y * k]) },
  )

/** A contact shadow on the snow: a deep blue core and a wider rim half way to the snow, dithered softly. */
const shadow = (cx: number, rx: number, ry: number): Part[] => [
  { e: [cx, 0.3, rx * 1.25, ry * 1.7], z: 0, grp: 'shadow', mat: 'snow', base: 1.75 },
  { e: [cx, 0.2, rx * 0.9, ry], z: 0.1, grp: 'shadow', mat: 'snow', base: 0.75 },
]

// ---------------------------------------------------------------- the foxes

/** The sitting fox, facing left, its tail wrapped round its front paws. Ground at y = 0. */
function sitter(pose: { look: number; ear: number; tail: number }): Part[] {
  const body: Part[] = [
    ...shadow(1, 11.5, 1.6),
    { e: [4.4, -6.4, 6.4, 6.4], z: 2, grp: 'body', base: 0.5, gain: 2.8 },
    { e: [1.8, -11.4, 4.8, 6.6, 16], z: 3, grp: 'body', base: 0.6, gain: 2.7 },
    { e: [-2.3, -11.6, 4, 7, -8], z: 4, grp: 'chest', base: 1.3, gain: 2.1 },
    { e: [-0.7, -3.8, 1.3, 3.8], z: 4.5, grp: 'legb', base: 0.7, gain: 1.6 },
    { e: [-3.4, -3.8, 1.4, 3.9], z: 5, grp: 'leg', base: 1.2, gain: 1.9 },
  ]
  const tail: Part[] = [
    { e: [1.4, -2.7, 7.6, 3.2, -5], z: 6, grp: 'tail', base: 0.6, gain: 2.6 },
    { e: [-5.8 - pose.tail * 0.6, -3.6 - pose.tail * 1.6, 3, 2.6, -24 - 20 * pose.tail], z: 6.5, grp: 'tail', base: 1.5, gain: 2.1 },
  ]
  const farEar: Part = { p: [[-0.2, -23.2], [1.8, -26.6], [2.8, -22.4]], z: 6.8, grp: 'farEar', base: 2 }
  const nearEar: Part[] = turn(
    [
      { p: [[-3.8, -23.6], [-2.6, -27.2], [0, -23.8]], z: 8.2, grp: 'ear', base: 2.7 },
      { p: [[-3, -23.8], [-2.5, -25.8], [-1.1, -23.8]], z: 8.3, grp: 'ear', base: 1.3 },
    ],
    -1.8,
    -23.6,
    pose.ear * -26,
  )
  const head: Part[] = [
    { e: [-2.8, -19.8, 5.1, 4.5], z: 7, grp: 'head', base: 1, gain: 2.5 },
    { e: [-1.2, -17, 3.6, 2.4], z: 7.2, grp: 'head', base: 1.4, gain: 1.9 },
    { e: [-7.6, -18.6, 3, 1.5, 7], z: 7.5, grp: 'head', base: 1.3, gain: 2.2 },
    { e: [-10.2, -18.9, 0.7, 0.7], z: 9, grp: 'nose', mat: 'dark', base: 0 },
    { e: [-5, -20.6, 0.62, 0.78], z: 9, grp: 'eye', mat: 'dark', base: 0 },
    farEar,
    ...nearEar,
  ]
  return grow([...body, ...tail, ...turn(head, -1.6, -15.6, pose.look * 30)], 1.25)
}

/** The sleeping fox, curled facing right, its tail over its nose. `breath` lifts its back half a cell. */
function sleeper(pose: { breath: number; ear: number }): Part[] {
  const b = pose.breath * 0.55
  const ear: Part[] = [
    { p: [[5.6, -9.2], [7.8, -14], [9.8, -9.2]], z: 5.6, grp: 'ear', base: 2.7 },
    { p: [[6.8, -9.6], [7.8, -12.2], [8.8, -9.6]], z: 5.7, grp: 'ear', base: 1.2 },
  ]
  return grow(
    [
      ...shadow(0, 13, 1.8),
      { e: [-6.4, -7.2 - b * 0.5, 6, 6.6 + b], z: 2, grp: 'body', base: 0.5, gain: 2.8 },
      { e: [-1.6, -6.8 - b * 0.4, 8.6, 6.6 + b * 0.8], z: 3, grp: 'body', base: 0.6, gain: 2.7 },
      { e: [-10.6, -4.4, 2.6, 3.8, 18], z: 3.5, grp: 'tail', base: 0.8, gain: 2.4 },
      { p: [[3.2, -8.8], [4.6, -13], [6.6, -9.4]], z: 4.8, grp: 'farEar', base: 1.6 },
      { e: [6.4, -6.6, 4.2, 3.7, -12], z: 5, grp: 'head', base: 1, gain: 2.5 },
      ...turn(ear, 7.6, -9.2, pose.ear * 24),
      { e: [10, -5.6, 2.4, 1.4, 12], z: 5.2, grp: 'head', base: 1.2, gain: 2.1 },
      { e: [8, -7.2, 1.3, 0.4, -12], z: 5.4, grp: 'lid', mat: 'dark', base: 0 },
      { e: [12.2, -5.2, 0.6, 0.6], z: 5.5, grp: 'nose', mat: 'dark', base: 0 },
      { e: [-0.6, -2.4, 10.2, 2.4, -1], z: 6, grp: 'tail', base: 0.7, gain: 2.6 },
      { e: [8.4, -2.5, 3.4, 2.2, -12], z: 6.5, grp: 'tail', base: 1.6, gain: 2.1 },
    ],
    1.3,
  )
}

/** The small fox that pads out of the trees, facing right. `step` 0 to 3 is its walk; -1 stands, -2 sniffs. */
function walker(step: number): Part[] {
  const sniff = step === -2
  const legs: Part[] = []
  for (const [hx, ph, z] of [[2.4, 0, 0.6], [-2.6, Math.PI, 0.6], [3.2, Math.PI, 2.5], [-1.8, 0, 2.5]] as const) {
    const s = step >= 0 ? Math.sin((step / 4) * TAU + ph) : 0
    legs.push({ e: [hx + 0.9 * s, -1.7, 0.6, 1.8, -14 * s], z, grp: `leg${hx}`, base: z < 1 ? 0.6 : 1.2, gain: 1.4 })
  }
  const head: Part[] = [
    { e: [5.4, -6.3, 2, 1.7], z: 4, grp: 'head', base: 1, gain: 2.2 },
    { e: [7.2, -5.8, 1.3, 0.85, 8], z: 4.2, grp: 'head', base: 1.1, gain: 2 },
    { p: [[4.4, -7.3], [5, -9.4], [6.2, -7.5]], z: 4.4, grp: 'ear', base: 2.2 },
    { e: [5.9, -6.6, 0.45, 0.5], z: 5, grp: 'eye', mat: 'dark', base: 0 },
    { e: [8.4, -5.8, 0.5, 0.5], z: 5, grp: 'nose', mat: 'dark', base: 0 },
  ]
  return grow(
    [
      ...shadow(0, 6, 0.9),
      ...legs,
      { e: [-6, -5.4, 3.4, 1.5, -14], z: 1, grp: 'tail', base: 0.8, gain: 2.4 },
      { e: [0, -4.4, 4.4, 2.2], z: 2, grp: 'body', base: 0.6, gain: 2.6 },
      { e: [3, -4.7, 2, 2.2], z: 3, grp: 'chest', base: 1.1, gain: 2.2 },
      ...(sniff ? turn(head, 3.4, -5, 38) : head),
    ],
    1.15,
  )
}

const foxArt = (parts: Part[]) => cellPaths(raster(parts))

// ---------------------------------------------------------------- frames on one clock

/** Opacity keyframes that show a frame during the given spans of a cycle and hide it the rest of the time. */
function showKeyframes(name: string, period: number, spans: [number, number][]): string {
  const at = (t: number) => num((Math.round(t * FPS) / FPS / period) * 100, 4)
  let frames = `0%{opacity:${spans.some(([a]) => a <= 0) ? 1 : 0}}`
  for (const [a, b] of spans) {
    if (a > 0) frames += `${at(a)}%{opacity:1}`
    if (b < period) frames += `${at(b)}%{opacity:0}`
  }
  return `@keyframes ${name}{${frames}}.${name}{animation:${name} ${period}s steps(1) ${HALF_TICK} infinite}`
}

/** The spans of a cycle not covered by any of `others`. */
function rest(period: number, others: [number, number][]): [number, number][] {
  const cuts = [...others].sort((a, b) => a[0] - b[0])
  const out: [number, number][] = []
  let t = 0
  for (const [a, b] of cuts) {
    if (a > t) out.push([t, a])
    t = Math.max(t, b)
  }
  if (t < period) out.push([t, period])
  return out
}

/** Frames as groups, the first shown when nothing animates. */
function flipbook(frames: [string, Part[], [number, number][]][], period: number): { css: string; body: string } {
  let css = ''
  let body = ''
  frames.forEach(([id, parts, spans], i) => {
    css += showKeyframes(id, period, spans)
    body += `<g class="${id}"${i ? ' opacity="0"' : ''}>${foxArt(parts)}</g>`
  })
  return { css, body }
}

// One cycle carries the shooting stars and the sitting fox's glances up.
const CYCLE = 96
const STARS_AT = [7, 35, 64] // seconds into the cycle: gaps of 28, 29 and 39 seconds
const STAR_TICKS = 11

/** The sitting fox: watching the clearing, looking up just after each shooting star, an ear flick now and then. */
function sitterFrames(): { css: string; body: string } {
  const up: [number, number][] = STARS_AT.map(t => [t + 0.6, t + 5.6])
  const ear: [number, number][] = [[20, 20.5], [48, 48.4], [81, 81.5], [83, 83.4]]
  const tailUp: [number, number][] = [[14, 17], [44, 46.5], [74, 78]]
  return flipbook(
    [
      ['sa', sitter({ look: 0, ear: 0, tail: 0 }), rest(CYCLE, [...up, ...ear, ...tailUp])],
      ['su', sitter({ look: 1, ear: 0, tail: 0 }), up],
      ['se', sitter({ look: 0, ear: 1, tail: 0 }), ear],
      ['st', sitter({ look: 0, ear: 0, tail: 1 }), tailUp],
    ],
    CYCLE,
  )
}

/** The sleeping fox: a slow breath every four seconds, an ear twitch once in sixteen. */
const BREATH = 16
function sleeperFrames(): { css: string; body: string } {
  const out: [number, number][] = []
  const inn: [number, number][] = []
  for (let t = 0; t < BREATH; t += 4) {
    out.push([t, t + 2])
    inn.push(t === 8 ? [10.5, 12] : [t + 2, t + 4])
  }
  return flipbook(
    [
      ['ba', sleeper({ breath: 0, ear: 0 }), out],
      ['bb', sleeper({ breath: 1, ear: 0 }), inn],
      ['bc', sleeper({ breath: 1, ear: 1 }), [[10, 10.5]]],
    ],
    BREATH,
  )
}

/**
 * The small fox further off, on open snow in front of the trees: it stands, pads a little way along the snow, stops
 * to sniff, turns and pads back, then stands a while. It moves a whole cell a step. While it walks, a four frame
 * walk loops every two seconds; the cycle switches between the walk and the standing frames.
 */
const ROAM = 54
const ROAM_FROM = 108 // cells, clear of the pine behind it
const ROAM_TO = 128
const WALK_S = 10 // seconds each way: two cells a second, one stride a walk loop
const WALK_LOOP = 2
const ROAM_AT = { out: 6, stop: 6 + WALK_S, back: 6 + WALK_S + 12, home: 6 + 2 * WALK_S + 12 }
function roamer(): { css: string; body: string } {
  const pct = (t: number) => num((t / ROAM) * 100, 4)
  const x = (cell: number) => `${cell * C}px`
  const steps = ROAM_TO - ROAM_FROM
  const ease = (n: number) => `animation-timing-function:steps(${n},end)`
  const k =
    `0%{transform:translateX(${x(ROAM_FROM)}) scaleX(1);${ease(1)}}` +
    `${pct(ROAM_AT.out)}%{transform:translateX(${x(ROAM_FROM)}) scaleX(1);${ease(steps)}}` +
    `${pct(ROAM_AT.stop)}%{transform:translateX(${x(ROAM_TO)}) scaleX(1);${ease(1)}}` +
    `${pct(ROAM_AT.back)}%{transform:translateX(${x(ROAM_TO)}) scaleX(-1);${ease(steps)}}` +
    `${pct(ROAM_AT.home)}%{transform:translateX(${x(ROAM_FROM)}) scaleX(-1);${ease(1)}}` +
    `100%{transform:translateX(${x(ROAM_FROM)}) scaleX(-1)}`
  let css = `@keyframes rm{${k}}.rm{animation:rm ${ROAM}s linear ${HALF_TICK} infinite}`
  const walking: [number, number][] = [
    [ROAM_AT.out, ROAM_AT.stop],
    [ROAM_AT.back, ROAM_AT.home],
  ]
  const sniffing: [number, number][] = [[ROAM_AT.stop + 3, ROAM_AT.stop + 7]]
  css += showKeyframes('rw', ROAM, walking) + showKeyframes('rs', ROAM, rest(ROAM, [...walking, ...sniffing])) + showKeyframes('rn', ROAM, sniffing)
  let walk = ''
  for (let f = 0; f < 4; f++) {
    css += showKeyframes(`w${f}`, WALK_LOOP, [[(f * WALK_LOOP) / 4, ((f + 1) * WALK_LOOP) / 4]])
    walk += `<g class="w${f}"${f ? ' opacity="0"' : ''}>${foxArt(walker(f))}</g>`
  }
  // With no motion the fox stands where it starts, facing into the clearing.
  const body =
    `<g class="rm" transform="translate(${ROAM_FROM * C} 0)"><g transform="scale(${C})">` +
    `<g class="rw" opacity="0">${walk}</g>` +
    `<g class="rs">${foxArt(walker(-1))}</g>` +
    `<g class="rn" opacity="0">${foxArt(walker(-2))}</g>` +
    `</g></g>`
  return { css, body }
}

// ---------------------------------------------------------------- sky

function sky(): { defs: string; body: string } {
  let stops = ''
  for (let s = 0; s <= 16; s++) {
    const t = s / 16
    stops += `<stop offset="${num(t, 4)}" stop-color="${grey(P, 'sky', 0.06 + 0.94 * t ** 1.7)}"/>`
  }
  const h = HORIZON * C
  return {
    defs: `<linearGradient id="skyG" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="${h}">${stops}</linearGradient>`,
    body: `<rect x="-600" y="-600" width="${VW + 1200}" height="${h + 608}" fill="url(#skyG)"/>`,
  }
}

/** Stars: single cells, denser and brighter high up. A few twinkle, between their ink and the sky's. */
function stars(): { css: string; body: string } {
  const flat: Cell[] = []
  const tw: Cell[][] = [[], [], []]
  for (let i = 0; i < 120; i++) {
    const x = Math.floor(rnd(i * 3 + 1) * (VW / C + 40)) - 20
    const y = Math.floor(rnd(i * 5 + 2) ** 1.6 * 92)
    const r = rnd(i * 7 + 3)
    const level = r < 0.62 ? 0 : r < 0.9 ? 1 : 2
    const cell = { x, y, g: level ? lv('star', 2 - level) : lv('sky', 5) }
    if (level && i % 5 === 0) (tw[i % 3] ?? flat).push(cell)
    else flat.push(cell)
  }
  let css = ''
  let body = `<g transform="scale(${C})">${cellPaths(flat)}`
  ;[5.5, 7.25, 9.5].forEach((period, i) => {
    let frames = ''
    for (let j = 0; j <= 4; j++) frames += `${j * 25}%{opacity:${j === 2 ? 0.35 : j === 1 || j === 3 ? 0.7 : 1}}`
    css += `@keyframes tw${i}{${frames}}.tw${i}{animation:tw${i} ${period}s steps(1) ${delayFor(i / 3, period)} infinite}`
    body += `<g class="tw${i}">${cellPaths(tw[i] ?? [])}</g>`
  })
  return { css, body: body + `</g>` }
}

/**
 * The shooting stars: a thin streak of ten cells, crossing in under a second and fading as it goes. They keep to
 * cell columns 128 to 232, the strip a phone shaped window still shows.
 */
const STAR_PATHS: { at: [number, number]; dir: [number, number] }[] = [
  { at: [224, 16], dir: [-1, 0.36] },
  { at: [138, 9], dir: [1, 0.3] },
  { at: [150, 34], dir: [1, 0.42] },
]
function shootingStars(): { css: string; body: string } {
  let css = ''
  let body = ''
  STAR_PATHS.forEach(({ at, dir }, i) => {
    const n = Math.hypot(dir[0], dir[1])
    const ux = dir[0] / n
    const uy = dir[1] / n
    const cells: Cell[] = []
    const seen = new Set<string>()
    for (let s = 0; s < 12; s++) {
      const x = Math.round(-ux * s * 1.1)
      const y = Math.round(-uy * s * 1.1)
      if (seen.has(`${x},${y}`)) continue
      seen.add(`${x},${y}`)
      cells.push({ x, y, g: s < 2 ? lv('star', 0) : s < 5 ? lv('star', 1) : lv('sky', s < 8 ? 5 : 4) })
    }
    const speed = 6 // cells a tick
    const t0 = STARS_AT[i] ?? 0
    let frames = `0%{opacity:0;transform:translate(0px,0px)}`
    for (let j = 0; j < STAR_TICKS; j++) {
      const p = num(((t0 + j * TICK) / CYCLE) * 100, 4)
      const op = j < 6 ? 1 : num(Math.max(0, (STAR_TICKS - 1 - j) / 5), 2)
      frames += `${p}%{opacity:${op};transform:translate(${Math.round(ux * speed * j) * C}px,${Math.round(uy * speed * j) * C}px)}`
    }
    css += `@keyframes ms${i}{${frames}}.ms${i}{animation:ms${i} ${CYCLE}s steps(1) ${HALF_TICK} infinite}`
    body += `<g transform="translate(${at[0] * C} ${at[1] * C})"><g class="ms${i}" opacity="0"><g transform="scale(${C})">${cellPaths(cells)}</g></g></g>`
  })
  return { css, body }
}

// ---------------------------------------------------------------- trees

/**
 * A pine's rows, top down, as left and right reach: tiers of boughs that widen and step back in, the two sides a
 * quarter tier apart so boughs alternate, a lumpy edge where snow sits, a narrow tip.
 */
function pineRows(h: number, w: number, seed: number): [number, number][] {
  const tiers = Math.max(3, Math.round(h / 17))
  const side = (r: number, off: number, k: number) => {
    const t = (r + 1) / h
    const s = t ** 0.8 * tiers + off
    const frac = s - Math.floor(s)
    const hump = w * (0.05 + 0.95 * t) * (0.9 + 0.2 * rnd(seed * 31 + Math.floor(s) * 7 + k))
    const lump = Math.sin(r * 0.7 + seed * 3 + k) * 0.9 + (rnd(seed * 97 + r * 13 + k) - 0.5) * 1.6
    return Math.max(0, Math.round(hump * (0.34 + 0.66 * frac ** 0.6) + lump * Math.min(1, t * 5)))
  }
  const rows: [number, number][] = []
  for (let r = 0; r < h; r++) rows.push([side(r, 0, 0), side(r, 0.27, 5)])
  return rows
}

/** A pine's outline as a path in cells, apex at 0 0, row r spanning -left to right + 1. Ends in a short trunk. */
function pinePath(rows0: [number, number][]): string {
  const rows: [number, number][] = [...rows0, [1, 1], [1, 1], [1, 1]]
  const [l0, r0] = rows[0] ?? [0, 0]
  let d = `M${-l0} 0h${l0 + r0 + 1}`
  let x = r0 + 1
  let run = 0
  const step = (nx: number, dy: number) => {
    if (nx !== x) {
      if (run) d += `v${run}`
      run = 0
      d += `h${nx - x}`
      x = nx
    }
    run += dy
  }
  for (const [, r] of rows) step(r + 1, 1)
  if (run) d += `v${run}`
  run = 0
  const [ll, lr] = rows[rows.length - 1] ?? [0, 0]
  d += `h${-(ll + lr + 1)}`
  x = -ll
  for (let i = rows.length - 1; i >= 0; i--) step(-(rows[i]?.[0] ?? 0), -1)
  if (run) d += `v${run}`
  return d + 'z'
}

type Pine = { id: string; h: number; w: number; seed: number }
const PINES: Pine[] = [
  { id: 'pa', h: 205, w: 40, seed: 1 },
  { id: 'pb', h: 160, w: 31, seed: 2 },
  { id: 'pc', h: 92, w: 20, seed: 3 },
  { id: 'pd', h: 66, w: 15, seed: 4 },
]

/**
 * Each pine has two outlines: the snow, and the needles under it, a little narrower at the top of each bough and
 * with their own lumps, so the snow lies thicker in some places than others.
 */
function pineDefs(): string {
  const snowGrad = (id: string, a: number, b: number) =>
    `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${lv('snow', a)}"/>` +
    `<stop offset=".5" stop-color="${lv('snow', (a + b) / 2)}"/><stop offset="1" stop-color="${lv('snow', b)}"/></linearGradient>`
  return (
    PINES.map(p => {
      const snow = pineRows(p.h, p.w, p.seed)
      const needles = pineRows(p.h, p.w, p.seed + 50).map(([l, r], i): [number, number] => [
        Math.min(l, (snow[i]?.[0] ?? 0) + 1),
        Math.min(r, (snow[i]?.[1] ?? 0) + 1),
      ])
      return `<path id="${p.id}s" d="${pinePath(snow)}"/><path id="${p.id}n" d="${pinePath(needles)}"/>`
    }).join('') +
    snowGrad('snN', 3, 1.5) +
    snowGrad('snM', 2.5, 1.25)
  )
}

/** One pine: snow first, then its needles a few rows lower, so snow shows on every open bough. */
function pine(id: string, ax: number, ay: number, near: boolean, mirror = false): string {
  const drop = near ? 3 : 2
  const needles = near ? lv('pine', 0) : lv('pine', 2)
  return (
    `<g transform="translate(${ax * C} ${ay * C}) scale(${mirror ? -C : C} ${C})">` +
    `<use href="#${id}s" fill="url(#${near ? 'snN' : 'snM'})"/>` +
    `<use href="#${id}n" y="${drop}" fill="${needles}"/></g>`
  )
}

/** The far treeline along the horizon, pale and low, with a slow ridge of hills behind it in the sky's own blue. */
function farTrees(): { defs: string; body: string } {
  const x0 = -60
  const x1 = VW / C + 60
  const trees: [number, number][] = []
  for (let x = x0, i = 0; x < x1; i++) {
    const centre = Math.abs(x - VW / C / 2) / (VW / C / 2)
    trees.push([x, (4 + 9 * rnd(i * 11 + 5)) * (0.55 + 0.6 * Math.min(1, centre))])
    x += 2 + Math.floor(rnd(i * 17 + 9) * 4)
  }
  let d = `M${x0} ${HORIZON + 2}`
  let last = NaN
  for (let x = x0; x <= x1; x++) {
    let top = 1
    for (const [tx, th] of trees) top = Math.max(top, th - Math.abs(x + 0.5 - tx) * 1.9)
    const y = HORIZON - Math.round(top)
    if (y !== last) d += `V${y}`
    d += 'h1'
    last = y
  }
  d = d.replace(/(h1)+/g, m => `h${m.length / 2}`) + `V${HORIZON + 2}z`
  let hills = `M${x0} ${HORIZON + 2}`
  for (let x = x0; x <= x1; x += 3) {
    const t = 3 + 3.5 * (1 + Math.sin(x * 0.045 + 1)) + 2 * Math.sin(x * 0.13)
    hills += `V${Math.round(HORIZON - t - 6)}h3`
  }
  hills += `V${HORIZON + 2}z`
  const defs =
    `<linearGradient id="farG" gradientUnits="userSpaceOnUse" x1="0" y1="${HORIZON - 22}" x2="0" y2="${HORIZON}">` +
    `<stop offset="0" stop-color="${lv('far', 0)}"/><stop offset=".6" stop-color="${lv('far', 0.25)}"/><stop offset="1" stop-color="${lv('far', 1)}"/></linearGradient>`
  const body =
    `<g transform="scale(${C})"><path d="${hills}" fill="${grey(P, 'sky', 0.85)}"/></g>` +
    `<path transform="scale(${C})" d="${d}" fill="url(#farG)"/>`
  return { defs, body }
}

// ---------------------------------------------------------------- ground

function ground(): { defs: string; body: string } {
  const y0 = HORIZON * C
  const marks: [number, number][] = [
    [0, 1.2],
    [0.12, 1.7],
    [0.4, 2.2],
    [0.75, 2.45],
    [1, 2.6],
  ]
  const stops = marks.map(([o, l]) => `<stop offset="${o}" stop-color="${lv('snow', l)}"/>`).join('')
  return {
    defs: `<linearGradient id="snowG" gradientUnits="userSpaceOnUse" x1="0" y1="${y0}" x2="0" y2="${VH}">${stops}</linearGradient>`,
    body: `<rect x="-600" y="${y0}" width="${VW + 1200}" height="${VH - y0 + 600}" fill="url(#snowG)"/>`,
  }
}

/** A drift: a soft swell with a lit crest and a shaded foot, in cells, between x0 and x1. */
function drift(x0: number, x1: number, y: number, amp: number, k: number, ph: number): string {
  const cells: Cell[] = []
  for (let x = x0; x < x1; x++) {
    const edge = Math.min(1, (x - x0) / 14, (x1 - x) / 14)
    const top = Math.round(y - amp * edge * (0.6 + 0.4 * Math.sin(x * k + ph)))
    const base = Math.round(y)
    for (let yy = top; yy < base + 2; yy++) {
      const level = yy === top ? 3 : yy < top + 2 ? 2.75 : yy >= base ? 1.75 : 2.5
      cells.push({ x, y: yy, g: lv('snow', level) })
    }
  }
  return cellPaths(cells)
}

/** A pool of shade under trees. */
const pool = (cx: number, cy: number, rx: number, ry: number, level: number) =>
  `<ellipse cx="${cx * C}" cy="${cy * C}" rx="${rx * C}" ry="${ry * C}" fill="${lv('snow', level)}"/>`

/** Paw prints: cells leading in from the right to where the sitting fox sits. */
function prints(): string {
  const cells: Cell[] = []
  for (let i = 0; i < 9; i++) {
    const t = i / 8
    const x = Math.round(358 - 66 * t + 2 * Math.sin(t * 5))
    const y = Math.round(224 - 16 * t * t - 1)
    cells.push({ x: x + (i % 2 ? 1 : 0), y: y + (i % 2 ? 0 : 1), g: lv('snow', 1) })
  }
  return cellPaths(cells)
}

// ---------------------------------------------------------------- snowfall

/**
 * Three layers of flakes, each a tile of single cells on one moving rect. A layer falls one cell every few ticks
 * and sways a cell or two from side to side, so flakes stay on whole cells. The brightest layer is kept out of the
 * lower middle, where the chat sits.
 */
type Fall = { tw: number; th: number; n: number; level: number; every: number; sway: number; swayS: number }
const FALLS: Fall[] = [
  { tw: 424, th: 384, n: 11, level: 3, every: 4, sway: 1, swayS: 9 },
  { tw: 520, th: 448, n: 8, level: 3, every: 3, sway: 2, swayS: 7 },
  { tw: 616, th: 512, n: 5, level: 4, every: 2, sway: 2, swayS: 6 },
]

function snowfall(): { defs: string; css: string; body: string } {
  let defs =
    `<clipPath id="side" clipPathUnits="userSpaceOnUse"><path clip-rule="evenodd" ` +
    `d="M-600 -600H${VW + 600}V${VH + 600}H-600ZM400 300V${VH + 600}H${VW - 400}V300Z"/></clipPath>`
  let css = ''
  let body = ''
  FALLS.forEach((f, i) => {
    let rects = ''
    for (let j = 0; j < f.n; j++) {
      const x = Math.floor((rnd(i * 50 + j * 3 + 31) * f.tw) / C) * C
      const y = Math.floor((rnd(i * 50 + j * 3 + 32) * f.th) / C) * C
      rects += `<rect x="${x}" y="${y}" width="${C}" height="${C}"/>`
    }
    defs += `<pattern id="fl${i}" width="${f.tw}" height="${f.th}" patternUnits="userSpaceOnUse" fill="${lv('snow', f.level)}">${rects}</pattern>`
    const steps = f.th / C
    const period = (steps * f.every) / FPS
    css +=
      `@keyframes fa${i}{from{transform:translateY(0)}to{transform:translateY(${f.th}px)}}` +
      `.fa${i}{animation:fa${i} ${num(period, 4)}s steps(${steps}) ${delayFor(0.37 * i, period)} infinite}`
    let sw = ''
    for (let j = 0; j <= 8; j++) sw += `${num((j / 8) * 100, 3)}%{transform:translateX(${Math.round(f.sway * Math.sin((j / 8) * TAU)) * C}px)}`
    css += `@keyframes sx${i}{${sw}}.sx${i}{animation:sx${i} ${f.swayS}s steps(1) ${delayFor(0.21 * i, f.swayS)} infinite}`
    const rect = `<rect class="fa${i}" x="-600" y="${-f.th - 600}" width="${VW + 1200}" height="${VH + f.th + 1200}" fill="url(#fl${i})"/>`
    const layer = `<g class="sx${i}">${rect}</g>`
    body += i === FALLS.length - 1 ? `<g clip-path="url(#side)">${layer}</g>` : layer
  })
  return { defs, css, body }
}

// ---------------------------------------------------------------- layout

// Where the two resting foxes sit, in cells: on open snow, clear of the near pines.
const SLEEP_AT: [number, number] = [96, 213]
const SIT_AT: [number, number] = [274, 206]
// The near pines at each edge, as placed in build(): id, apex column, mirrored.
const NEAR_LEFT: [string, number][] = [['pa', 12], ['pb', 42]]
const NEAR_RIGHT: [string, number][] = [['pa', 349], ['pb', 336]]

/** How far a pine reaches either side of its apex over its lowest rows, in cells. */
function reach(id: string): number {
  const p = PINES.find(q => q.id === id)
  if (!p) return 0
  return Math.max(...pineRows(p.h, p.w, p.seed).slice(-30).map(([l, r]) => Math.max(l, r) + 1))
}

/** The columns a fox's art covers, from its anchor, and its top row. */
function span(parts: Part[]): [number, number, number] {
  const cells = raster(parts)
  const xs = cells.map(c => c.x)
  return [Math.min(...xs), Math.max(...xs) + 1, Math.min(...cells.map(c => c.y))]
}

/**
 * The scene is drawn for 1440 by 900 and sliced to the window. On other shapes the two edges of the forest keep to
 * the bottom corners of what the window shows and shrink a little, so a narrow window still has both. Where the
 * window is so narrow that the edges crowd in, the two resting foxes slide along the snow to stay in the open
 * between the near pines, never in front of a trunk; where they cannot sit side by side, the sitting fox moves
 * further back up the snow, behind the sleeping one.
 */
function layoutRules(): string {
  const treeL = Math.max(...NEAR_LEFT.map(([id, x]) => x + reach(id))) * C
  const treeR = Math.min(...NEAR_RIGHT.map(([id, x]) => x - reach(id))) * C
  const [sl0, sl1, slTop] = span(sleeper({ breath: 1, ear: 1 })).map(v => v * C) as [number, number, number]
  const [si0, si1] = span(sitter({ look: 1, ear: 1, tail: 1 })).map(v => v * C) as [number, number, number]
  const gap = 3 * C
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
    const narrow = v.a < VW / VH
    const wv = narrow ? VH * v.a : VW
    const hv = narrow ? VH : VW / v.a
    const x0 = (VW - wv) / 2
    const y1 = (VH + hv) / 2
    const k = narrow ? Math.sqrt(wv / VW) : Math.sqrt(hv / VH)
    // On screen: the left group maps x to x0 + k x, the right group to x0 + wv + k (x - VW).
    const left = (x: number) => x0 + k * x
    const right = (x: number) => x0 + wv + k * (x - VW)
    let sleep = left(SLEEP_AT[0] * C)
    let sit = right(SIT_AT[0] * C)
    const lo = left(treeL) + gap * k - k * sl0
    const hi = right(treeR) - gap * k - k * si1
    sleep = Math.max(sleep, lo)
    sit = Math.min(sit, hi)
    let dy = 0
    if (sleep + k * sl1 + gap * k > sit + k * si0) {
      sleep = lo
      sit = hi
      // Still no room side by side: the sitting fox sits back, its feet above the sleeping fox's back.
      if (sleep + k * sl1 + gap * k > sit + k * si0) dy = SLEEP_AT[1] * C + slTop - gap - SIT_AT[1] * C
    }
    const dSleep = (sleep - left(SLEEP_AT[0] * C)) / k
    const dSit = (sit - right(SIT_AT[0] * C)) / k
    css +=
      `@media ${v.q}{.el{transform:translate(${num(x0, 1)}px,${num(y1, 1)}px) scale(${num(k, 3)}) translate(0px,${-VH}px)}` +
      `.er{transform:translate(${num(x0 + wv, 1)}px,${num(y1, 1)}px) scale(${num(k, 3)}) translate(${-VW}px,${-VH}px)}` +
      (Math.abs(dSleep) > 0.5 ? `.fl{transform:translateX(${num(Math.round(dSleep / C) * C, 1)}px)}` : '') +
      (Math.abs(dSit) > 0.5 || dy ? `.fr{transform:translate(${num(Math.round(dSit / C) * C, 1)}px,${dy}px)}` : '') +
      `}`
  }
  return css
}

// ---------------------------------------------------------------- the scene

function build(): string {
  const s = sky()
  const st = stars()
  const ms = shootingStars()
  const far = farTrees()
  const g = ground()
  const fall = snowfall()
  const sit = sitterFrames()
  const sleep = sleeperFrames()
  const roam = roamer()
  const cells = (inner: string) => `<g transform="scale(${C})">${inner}</g>`

  const left =
    cells(drift(0, 128, 176, 4, 0.09, 0.4) + drift(10, 70, 199, 3, 0.12, 2)) +
    pool(58, 150, 24, 3, 1) +
    pool(84, 152, 20, 2.5, 1.25) +
    pine('pd', 58, 86, false) +
    pine('pc', 84, 60, false) +
    `<g transform="translate(0 ${160 * C})">${roam.body}</g>` +
    pine('pa', 12, 26, true) +
    pine('pb', 42, 70, true) +
    `<g class="fl"><g transform="translate(${SLEEP_AT[0] * C} ${SLEEP_AT[1] * C}) scale(${C})">${sleep.body}</g></g>`
  const right =
    cells(drift(232, 360, 182, 4, 0.08, 1.2) + prints()) +
    pool(276, 156, 22, 3, 1.1) +
    pine('pd', 296, 88, false, true) +
    pine('pc', 272, 66, false, true) +
    pine('pa', 349, 22, true, true) +
    pine('pb', 336, 64, true, true) +
    `<g class="fr"><g transform="translate(${SIT_AT[0] * C} ${SIT_AT[1] * C}) scale(${C})">${sit.body}</g></g>`

  const style =
    `rect,path,ellipse,use{shape-rendering:crispEdges}` +
    CRISP_CSS +
    st.css +
    ms.css +
    fall.css +
    sit.css +
    sleep.css +
    roam.css +
    layoutRules() +
    cellRules(VW, VH, 'bz') +
    `@media (prefers-reduced-motion:reduce){*{animation:none!important}}`
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VW} ${VH}" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">` +
    `<style>${style}</style>` +
    `<defs>${ditherFilter(P, 'dither', VW, VH)}${crispFilter()}${bayerPattern(P, 'bay', 8, C)}${s.defs}${far.defs}${g.defs}${pineDefs()}${fall.defs}</defs>` +
    `<g filter="url(#dither)" style="isolation:isolate">` +
    s.body +
    crisp(st.body) +
    crisp(ms.body) +
    crisp(far.body) +
    g.body +
    crisp(`<g class="el">${left}</g><g class="er">${right}</g>`) +
    crisp(fall.body) +
    `<g class="bz" style="mix-blend-mode:plus-lighter"><rect x="-4000" y="-4000" width="12000" height="10000" fill="url(#bay)"/></g>` +
    `</g></svg>`
  )
}

export const SCENE = build()
