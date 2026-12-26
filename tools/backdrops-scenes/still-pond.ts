// Still Pond: two kohaku koi circling under lily pads, seen from above, in ordered dither on 4 pixel cells and lit
// like the Mote. A port of Backdrop's canvas scene (koiDither) to an SVG that animates with its own CSS.
//
// How it is built: every koi is a chain of short slices that ride the same elliptical loop, each a few ticks behind
// the one in front, so the body bends along the loop the way the canvas spine does. Each slice also sways across the
// loop, more towards the tail. A slice holds its share of the body, fins or tail as flat grey bands; the greys are
// mapped to inks by the shared dither (see dither.ts). The browser works every moving part out again for each frame, so
// three slices share one place on the loop, slices that would sway less than a unit keep still, and the shadow is cast
// by the koi (drop-shadow), not by a second pair that moves as well: a third of the cost, the same look. Lily pads
// sit on top, and slow rings open on the water under everything.

import { FPS, bayerPattern, cellRules, delayFor, ditherFilter, grey, ink, lift, num, palette, phaseOf, rnd, sineKeyframes, wave } from './dither.ts'

const VW = 1440
const VH = 900
const C = 4 // dither cell, in scene units
const GW = VW / C
const GH = VH / C
const S = Math.min(GW, GH)
const T0 = 6 // the canvas time the scene starts at

// The order matters: where two shapes meet, the browser may blend their greys at the edge, and a blend lands on
// the levels between them. So materials that touch sit next to each other: pads by the water, the pale fins between
// the water and the koi, the eye beside the red head.
const P = palette([
  ['pad', ['#0F3A1E', '#1E5C2C', '#3C8A3E', '#7DBA5A', '#B6E08A']],
  ['water', ['#03100E', '#062019', '#0B3327', '#145040', '#2C7562']],
  ['fin', ['#5C7A70', '#9DB8AC', '#D2E4DA']],
  ['white', ['#7E837C', '#B9BEB6', '#E2E5DD', '#FAFBF6']],
  ['red', ['#6A1606', '#A83010', '#E2561A', '#FF8E40', '#FFC890']],
  ['eye', ['#0C0C0C']],
])

const TAU = Math.PI * 2
const ORBIT = 24 // seconds a koi takes round its loop (the canvas: 24.2)
const SWAY = 25 / FPS // seconds of one tail beat (the canvas: 2.09)

type Fish = { f: number; dir: number; L: number; rx: number; ry: number; cx: number; cy: number; ravg: number }
const fish = (f: number): Fish => {
  const rx = GW * 0.28
  const ry = GH * (0.26 - 0.05 * f)
  return { f, dir: f ? -1 : 1, L: S * (0.36 - f * 0.05), rx, ry, cx: GW * (0.5 + 0.05 * f), cy: GH * 0.5, ravg: (rx + ry) / 2 }
}
const KOI0 = fish(0)
const KOI1 = fish(1)
const W = S * 0.055

/** Half the body's width at u (0 nose, 1 tail tip), in cells: a round head, widest a third back, then a taper. */
function wid(u: number): number {
  if (u < 0.12) return W * (0.35 + 0.5 * Math.sqrt(u / 0.12))
  if (u < 0.34) return W * (0.85 + 0.15 * Math.sin(((u - 0.12) / 0.22) * Math.PI / 2))
  return W * Math.max(0.14, 1 - (u - 0.34) / 0.52)
}

/** Where the loop puts a point at parametric angle a, and which way it is heading, in scene units and degrees. */
function onLoop(F: Fish, a: number): { x: number; y: number; deg: number } {
  const x = C * (F.cx + Math.cos(a) * F.rx)
  const y = C * (F.cy + Math.sin(a) * F.ry)
  const deg = (Math.atan2(F.dir * Math.cos(a) * F.ry, -F.dir * Math.sin(a) * F.rx) * 180) / Math.PI
  return { x, y, deg }
}

/** The loop as keyframes: 48 points, each 6 ticks apart, the heading unwrapped so it never spins back. */
function loopKeyframes(F: Fish): string {
  const K = 48
  let last = 0
  let frames = ''
  for (let j = 0; j <= K; j++) {
    const p = onLoop(F, 2.6 * F.f + F.dir * TAU * (j / K))
    let deg = p.deg
    if (j > 0) while (deg - last > 180) deg -= 360
    if (j > 0) while (deg - last < -180) deg += 360
    last = deg
    frames += `${num((j / K) * 100, 4)}%{transform:translate(${num(p.x, 2)}px,${num(p.y, 2)}px) rotate(${num(deg, 2)}deg)}`
  }
  return `@keyframes o${F.f}{${frames}}`
}

/** Kohaku patches: red where this is true, white elsewhere. v runs across the body, -1 to 1, as the canvas reads it. */
const isRed = (F: Fish, u: number, v: number) =>
  F.f === 0 ? Math.sin(u * 15 + 1.3) + 0.8 * Math.sin(u * 6 + v * 2.2) > 0.5 : u < 0.2 || Math.sin(u * 10 - v * 1.4 + 0.4) > 0.4

const BUCKETS = 6
const bucketOf = (u: number) => Math.min(BUCKETS - 1, Math.floor((u / 0.84) * BUCKETS))
const bucketU = (b: number) => ((b + 0.5) / BUCKETS) * 0.84

/** Light from the upper left on a rounded body: across the slice (y, -1 to 1) for the red and white inks. */
function bodyGradients(): string {
  let out = ''
  for (const mat of ['red', 'white']) {
    for (let b = 0; b < BUCKETS; b++) {
      const u = bucketU(b)
      let stops = ''
      for (let s = 0; s <= 16; s++) {
        const y = -1 + s / 8
        const v = -y
        const lit = 0.62 * Math.sqrt(Math.max(0, 1 - v * v)) - 0.3 * v + 0.2 - 0.2 * u
        stops += `<stop offset="${num(s / 16, 4)}" stop-color="${grey(P, mat, lit)}"/>`
      }
      out += `<linearGradient id="${mat[0]}${b}" gradientUnits="userSpaceOnUse" x1="0" y1="-1" x2="0" y2="1">${stops}</linearGradient>`
    }
  }
  // Tail fan: brightest along its middle, dimmer to the tip.
  for (let b = 0; b < 3; b++) {
    const m = 1 - (b / 2) * 0.4
    let stops = ''
    for (let s = 0; s <= 8; s++) {
      const y = -1 + s / 4
      stops += `<stop offset="${num(s / 8, 4)}" stop-color="${grey(P, 'fin', 0.3 + 0.5 * (1 - Math.abs(y)) * m)}"/>`
    }
    out += `<linearGradient id="t${b}" gradientUnits="userSpaceOnUse" x1="0" y1="-1" x2="0" y2="1">${stops}</linearGradient>`
  }
  return out
}

type Slice = { x: number; y: number; deg: number; delay: string; inner: string }

/** One slice of a koi at u: placed on the loop by its delay, swayed by its own, holding `inner` in its own frame. */
function slice(F: Fish, u: number, inner: string): Slice {
  const omega = TAU / ORBIT
  const lag = (u * F.L) / F.ravg / omega
  const phase = (T0 - lag) / ORBIT
  const delay = delayFor(phase, ORBIT)
  const at = onLoop(F, 2.6 * F.f + F.dir * TAU * phaseOf(delay, ORBIT))
  const sPhase = (TAU * (T0 / SWAY) + F.f - 4.5 * u) / TAU
  const sDelay = delayFor(sPhase, SWAY)
  const amp = F.dir * u * u * S * 0.04 * C
  const sNow = amp * Math.sin(TAU * phaseOf(sDelay, SWAY))
  const sways = Math.abs(amp) >= 1
  return {
    ...at,
    delay,
    inner: sways ? `<g class="sw" style="--a:${num(amp, 2)};animation-delay:${sDelay}" transform="translate(0 ${num(sNow, 2)})">${inner}</g>` : inner,
  }
}

/** Neighbouring slices, JOIN at a time, on the loop: the middle one leads and the others are set beside it as they lie now. */
const JOIN = 3
function ride(F: Fish, slices: Slice[]): string {
  let out = ''
  for (let i = 0; i < slices.length; i += JOIN) {
    const run = slices.slice(i, i + JOIN)
    const lead = run[Math.floor(run.length / 2)]!
    const rad = (lead.deg * Math.PI) / 180
    const held = run.map(s => {
      if (s === lead) return s.inner
      const dx = s.x - lead.x
      const dy = s.y - lead.y
      const along = dx * Math.cos(rad) + dy * Math.sin(rad)
      const across = dy * Math.cos(rad) - dx * Math.sin(rad)
      return `<g transform="translate(${num(along, 2)} ${num(across, 2)}) rotate(${num(s.deg - lead.deg, 2)})">${s.inner}</g>`
    }).join('')
    out += `<g class="o${F.f}" style="animation-delay:${lead.delay}" transform="translate(${num(lead.x, 2)} ${num(lead.y, 2)}) rotate(${num(lead.deg, 2)})">${held}</g>`
  }
  return out
}

/** A koi: tail and fins first, the body over them, then the eyes. */
function koi(F: Fish): string {
  const du = 0.025
  // Long enough to overlap the next slice even where the loop runs fastest and delays round two ticks apart.
  const len = du * F.L * C * 3
  const rect = (x0: number, x1: number, y0: number, y1: number, cls: string) =>
    `<rect x="${num(x0, 2)}" y="${num(y0, 3)}" width="${num(x1 - x0, 2)}" height="${num(y1 - y0, 3)}" class="${cls}"/>`
  const tail: Slice[] = []
  const fins: Slice[] = []
  const body: Slice[] = []
  for (let i = 0; i <= 40; i++) {
    const u = i * du
    // The nose is cut square at u = 0 and the tail tip at u = 1, as the canvas spine ends there.
    const x0 = i === 40 ? 0 : -len / 2
    const x1 = i === 0 ? 0 : len / 2
    if (u >= 0.8) {
      const k = (u - 0.8) / 0.2
      const fan = W * (0.16 + 0.95 * Math.sin(k * Math.PI * 0.55))
      const notch = k > 0.55 ? 0.75 * ((k - 0.55) / 0.45) : 0
      const cls = `ft t${Math.min(2, Math.floor(k * 3))}`
      const r = rect(x0, x1, -1, -notch, cls) + rect(x0, x1, notch, 1, cls)
      tail.push(slice(F, u, `<g transform="scale(1 ${num(fan * C, 3)})">${r}</g>`))
    }
    if (u > 0.2 && u < 0.38) {
      const reach = (wid(u) + W * 0.8 * Math.sin(((u - 0.2) / 0.18) * Math.PI)) * C
      fins.push(slice(F, u, rect(x0, x1, -reach, reach, 'fn')))
    }
    if (u < 0.84) {
      // Runs of red and white across the slice. y is the slice's own -1 to 1; the canvas reads v = -y.
      const steps = 48
      let runs = ''
      let from = -1
      let red = isRed(F, u, 1)
      for (let s = 1; s <= steps; s++) {
        const y = -1 + (2 * s) / steps
        const now = s === steps ? !red : isRed(F, u, -y)
        if (now !== red) {
          runs += rect(x0, x1, Math.max(-1, from - 0.02), Math.min(1, y + 0.02), `f${red ? 'r' : 'w'}${bucketOf(u)}`)
          from = y
          red = now
        }
      }
      body.push(slice(F, u, `<g transform="scale(1 ${num(wid(u) * C, 3)})">${runs}</g>`))
    }
  }
  const eyeLen = 0.035 * F.L * C
  const eyes = rect(-eyeLen / 2, eyeLen / 2, -0.75, -0.35, 'fe') + rect(-eyeLen / 2, eyeLen / 2, 0.35, 0.75, 'fe')
  const eye = slice(F, 0.0675, `<g transform="scale(1 ${num(wid(0.0675) * C, 3)})">${eyes}</g>`)
  return ride(F, tail) + ride(F, fins) + ride(F, body) + ride(F, [eye])
}

const PADS: [number, number, number, number][] = [
  [0.16, 0.2, 0.1, 0.3],
  [0.82, 0.74, 0.12, 2.1],
  [0.64, 0.15, 0.07, 4],
  [0.27, 0.82, 0.085, 1.2],
  [0.9, 0.28, 0.06, 5.3],
]
const NOTCH = Math.acos(0.95)
const BOB_X = 63 // seconds (the canvas: 62.8)
const BOB_Y = 78 // seconds (the canvas: 78.5)

/** A lily pad of radius 1 with its notch towards `rot`. */
function padPath(rot: number): string {
  const a = rot + NOTCH
  const b = rot - NOTCH
  return `M0 0L${num(Math.cos(a), 4)} ${num(Math.sin(a), 4)}A1 1 0 1 1 ${num(Math.cos(b), 4)} ${num(Math.sin(b), 4)}Z`
}

/** Veins: a ripple round the pad, 8 samples a period, as wedges of 4.5 degrees grouped by their grey. */
function veins(): string {
  const byGrey = new Map<string, string>()
  for (let j = 0; j < 80; j++) {
    const a0 = (-180 + j * 4.5) * (Math.PI / 180)
    const a1 = a0 + 4.5 * (Math.PI / 180)
    const mid = (a0 + a1) / 2
    if (Math.cos(mid) > 0.95) continue
    const g = lift(P, 'pad', 0.07 + 0.07 * Math.sin(mid * 10))
    const d = `M0 0L${num(Math.cos(a0), 4)} ${num(Math.sin(a0), 4)}A1 1 0 0 1 ${num(Math.cos(a1), 4)} ${num(Math.sin(a1), 4)}Z`
    byGrey.set(g, (byGrey.get(g) ?? '') + d)
  }
  return [...byGrey].map(([g, d]) => `<path d="${d}" fill="${g}"/>`).join('')
}

function padDefs(): string {
  let radial = ''
  for (let s = 0; s <= 8; s++) {
    const o = s / 8
    radial += `<stop offset="${o}" stop-color="${grey(P, 'pad', 0.3 + 0.45 * (1 - o) - 0.156 - 0.07)}"/>`
  }
  return (
    `<radialGradient id="padA" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="1">${radial}</radialGradient>` +
    `<linearGradient id="padB" gradientUnits="userSpaceOnUse" x1="-0.7071" y1="-0.7071" x2="0.7071" y2="0.7071">` +
    `<stop offset="0" stop-color="${lift(P, 'pad', 0.311)}"/><stop offset="1" stop-color="#000"/></linearGradient>` +
    `<g id="veins">${veins()}</g>`
  )
}

function pads(): string {
  return PADS.map(([pu, pv, pr, rot], i) => {
    const R = S * pr * C
    const qx = (T0 * (TAU / BOB_X) + rot) / TAU
    const qy = (T0 * (TAU / BOB_Y) + rot + Math.PI / 2) / TAU
    const dx = delayFor(qx, BOB_X)
    const dy = delayFor(qy, BOB_Y)
    const sx = 2 * C * Math.sin(TAU * phaseOf(dx, BOB_X))
    const sy = 2 * C * Math.sin(TAU * phaseOf(dy, BOB_Y))
    const d = padPath(rot)
    return (
      `<g class="pl${i}" style="--a:${2 * C}"><g class="bx" style="animation-delay:${dx}" transform="translate(${num(sx, 2)} 0)">` +
      `<g class="by" style="animation-delay:${dy}" transform="translate(0 ${num(sy, 2)})">` +
      `<g transform="translate(${num(pu * GW * C, 2)} ${num(pv * GH * C, 2)}) scale(${num(R, 2)})" style="isolation:isolate">` +
      `<path d="${d}" fill="url(#padA)"/><path d="${d}" fill="url(#padB)" style="mix-blend-mode:plus-lighter"/>` +
      `<g transform="rotate(${num((rot * 180) / Math.PI, 2)})" style="mix-blend-mode:plus-lighter"><use href="#veins"/></g>` +
      `</g></g></g></g>`
    )
  }).join('')
}

/** The water: a base and three slow waves, added (the canvas: 0.3 + 0.1 sin sin + 0.06 sin, as three plane waves). */
const WAVES: { k: [number, number]; period: number; amp: number; phase: number }[] = [
  { k: [0.05, -0.07], period: 9, amp: 0.05, phase: 0 },
  { k: [0.05, 0.07], period: 63, amp: 0.05, phase: Math.PI },
  { k: [0.11, 0.11], period: 9, amp: 0.06, phase: -Math.PI / 2 },
]

function water(): { defs: string; css: string; body: string } {
  const out = { defs: '', css: '', body: `<rect x="-2000" y="-2000" width="5440" height="4900" fill="${grey(P, 'water', 0.14)}"/>` }
  WAVES.forEach((w, i) => {
    // k is per cell; the field is read from the scene's centre.
    const centre = (w.k[0] * VW) / 2 / C + (w.k[1] * VH) / 2 / C
    const part = wave({
      id: `wv${i}`,
      k: [w.k[0] / C, w.k[1] / C],
      period: w.period,
      phase: centre + w.phase + (TAU / w.period) * T0,
      grey: theta => lift(P, 'water', w.amp * (1 + Math.cos(theta))),
      centre: [VW / 2, VH / 2],
      reach: 1000,
    })
    out.defs += part.defs
    out.css += part.css
    out.body += part.body
  })
  return out
}

/** Rings opening on the water, three at a time, each at a new place every time it opens. */
const RING_PERIOD = 4.5 // seconds (the canvas: 4.55)
function rings(): { css: string; body: string } {
  let css = ''
  let body = ''
  const rMax = S * 0.35 * C
  for (let i = 0; i < 3; i++) {
    let frames = ''
    const spots: [number, number][] = []
    for (let c = 0; c < 4; c++) {
      const n = c + 4 * i
      const x = Math.round(GW * (0.3 + 0.4 * rnd(n * 7 + i))) * C
      const y = Math.round(GH * (0.3 + 0.4 * rnd(n * 13 + i))) * C
      spots.push([x, y])
      const at = `transform:translate(${x}px,${y}px)`
      frames += `${c * 25}%{${at};r:0px;stroke-opacity:.4}${num((c + 1) * 25 - 0.01, 2)}%{${at};r:${num(rMax, 1)}px;stroke-opacity:0}`
    }
    css += `@keyframes rg${i}{${frames}}.rg${i}{animation:rg${i} ${RING_PERIOD * 4}s steps(${RING_PERIOD * FPS}) infinite}`
    const q = (T0 / RING_PERIOD + i / 3) % 4
    const delay = delayFor(q / 4, RING_PERIOD * 4)
    const now = (phaseOf(delay, RING_PERIOD * 4) * 4) % 4
    const c = Math.floor(now)
    const p = now - c
    const spot = spots[c] ?? [0, 0]
    body +=
      `<circle class="rg${i}" style="animation-delay:${delay}" cx="0" cy="0" r="${num(p * rMax, 1)}" fill="none" stroke="${ink(P, 'water', 4)}"` +
      ` stroke-width="${2.4 * C}" stroke-opacity="${num(0.4 * (1 - p), 3)}" transform="translate(${spot[0]} ${spot[1]})"/>`
  }
  return { css, body }
}

/**
 * Narrow and wide windows. On a narrow one the canvas makes the loop tall and the koi smaller (both follow the short
 * side): here the loop turns upright and shrinks by the same amount. The pads move to where the canvas puts them.
 */
function layoutRules(): string {
  const views: { q: string; a: number; turn?: number }[] = [
    { q: '(max-aspect-ratio:7/5)', a: 1.25 },
    { q: '(max-aspect-ratio:11/10)', a: 0.92, turn: 0.92 },
    { q: '(max-aspect-ratio:3/4)', a: 0.66, turn: 0.66 },
    { q: '(max-aspect-ratio:3/5)', a: 0.54, turn: 0.54 },
    { q: '(max-aspect-ratio:1/2)', a: 0.46, turn: 0.46 },
  ]
  const wide: { q: string; a: number; turn?: number }[] = [
    { q: '(min-aspect-ratio:17/10)', a: 1.78 },
    { q: '(min-aspect-ratio:2/1)', a: 2.2 },
  ]
  let css = ''
  for (const v of [...views, ...wide]) {
    const wv = v.a < VW / VH ? VH * v.a : VW
    const hv = v.a < VW / VH ? VH : VW / v.a
    const k = Math.min(wv, hv) / VH
    let rules = ''
    PADS.forEach(([pu, pv], i) => {
      const x0 = pu * VW
      const y0 = pv * VH
      const x1 = VW / 2 + (pu - 0.5) * wv
      const y1 = VH / 2 + (pv - 0.5) * hv
      rules += `.pl${i}{transform:translate(${num(x1, 1)}px,${num(y1, 1)}px) scale(${num(k, 3)}) translate(${num(-x0, 1)}px,${num(-y0, 1)}px)}`
    })
    if (v.turn !== undefined) {
      rules += `.lay{transform:translate(${VW / 2}px,${VH / 2}px) rotate(90deg) scale(${v.turn}) translate(-756px,-450px)}`
    } else if (v.a > VW / VH) {
      // A wide window: the canvas sizes the koi by the shorter side, so they shrink with it.
      rules += `.lay{transform:translate(${VW / 2}px,${VH / 2}px) scale(${num(k, 3)}) translate(${-VW / 2}px,${-VH / 2}px)}`
    }
    css += `@media ${v.q}{${rules}}`
  }
  return css
}

function build(): string {
  const w = water()
  const r = rings()
  // The canvas darkens 60% of the cells under a koi to the deepest water: water at 0.1 dithers the same way.
  const shadowGrey = grey(P, 'water', 0.1)
  const fills =
    ['r', 'w'].map(m => Array.from({ length: BUCKETS }, (_, b) => `.f${m}${b}{fill:url(#${m}${b})}`).join('')).join('') +
    [0, 1, 2].map(b => `.t${b}{fill:url(#t${b})}`).join('') +
    `.fn{fill:${grey(P, 'fin', 0.3)}}.fe{fill:${ink(P, 'eye', 0)}}`
  const style =
    `rect,path,circle{shape-rendering:crispEdges}` +
    fills +
    loopKeyframes(KOI0) +
    loopKeyframes(KOI1) +
    sineKeyframes('sw', 'Y', Math.round(SWAY * FPS)) +
    `.o0{animation:o0 ${ORBIT}s steps(6) infinite}.o1{animation:o1 ${ORBIT}s steps(6) infinite}` +
    `.sw{animation:sw ${num(SWAY, 6)}s steps(1) infinite}` +
    sineKeyframes('bx', 'X', 12) +
    sineKeyframes('by', 'Y', 12) +
    `.bx{animation:bx ${BOB_X}s steps(${(BOB_X * FPS) / 12}) infinite}.by{animation:by ${BOB_Y}s steps(${(BOB_Y * FPS) / 12}) infinite}` +
    w.css +
    r.css +
    layoutRules() +
    cellRules(VW, VH, 'bz') +
    `@media (prefers-reduced-motion:reduce){*{animation:none!important}}`
  const dx = S * 0.025 * C
  const dy = S * 0.035 * C
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${VW} ${VH}" width="100%" height="100%" preserveAspectRatio="xMidYMid slice">` +
    `<style>${style}</style>` +
    `<defs>${ditherFilter(P, 'dither', VW, VH)}${bayerPattern(P, 'bay', 4, C)}${bodyGradients()}${padDefs()}${w.defs}</defs>` +
    `<g filter="url(#dither)" style="isolation:isolate">` +
    w.body +
    r.body +
    `<g style="filter:drop-shadow(${num(dx, 2)}px ${num(dy, 2)}px 0 ${shadowGrey})"><g class="lay">${koi(KOI0)}${koi(KOI1)}</g></g>` +
    pads() +
    `<g class="bz" style="mix-blend-mode:plus-lighter"><rect x="-4000" y="-4000" width="12000" height="10000" fill="url(#bay)"/></g>` +
    `</g></svg>`
  )
}

export const SCENE = build()
