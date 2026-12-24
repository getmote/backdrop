// Renders the README pictures from the real scenes.
//
//   node tools/render-readme.mjs          writes the files below
//   node tools/render-readme.mjs --stills the banner and the gallery only, without the loops (quick)
//   node tools/render-readme.mjs --loop fall-fox-loop   the stills and that one loop
//
// Writes, into docs/readme/:
//   banner.png      the dot wordmark and its lime cursor on Backdrop's ground, the scenes below it in columns, coming in
//                   cell by cell through an ordered dither; dark ground, so it reads on GitHub's dark and light pages
//   <id>.png        each theme at half size, 720x450, every 4 px dither cell a whole 2 px cell, for the gallery; a
//                   picture of a theme no longer in register.tsx is removed
//   <name>.gif      LOOPS below: a close crop of a scene on its own 12 fps clock, at twice the size it is shown (so it
//                   stays sharp on high density screens and halves cleanly on others), with the scene's own inks only.
//                   Keep loops to small crops: a whole scene changes nearly every pixel every frame (Still Pond's water
//                   came to 12 MB and never came back to its start)
//
// And the tables made from register.tsx's THEMES, between their <!-- ... --> markers:
//   README.md                    the gallery: each theme's picture, title, blurb and /backdrop <id>, two to a row
//   plugins/backdrops/README.md  each theme's title, blurb, command and a few of its other names
// So a theme added to register.tsx shows up everywhere on the next run; only LOOK below may want a line for it.
//
// The themes and the browser come from tools/render-previews.mjs (register.tsx's THEMES, headless Chrome over the
// DevTools protocol, fonts from Google Fonts), so the same needs apply: Node 22.18 or later, Chrome or Chromium, the
// network. No packages: PNG is read and GIF written by the code below.
//
// A scene's motions run on periods that rarely meet (a fox breathes every 5 s and flicks an ear every 13 s), so a loop
// cannot be exact. Each loop is cut where the picture comes back closest to where it started: the frames of a window
// are compared, the pair with the fewest changed cells wins, and the share that still differs is printed. It exits 1 if
// any seam is worse than SEAM_LIMIT, a frame never held still, a scene has more than 255 inks or a file is too big.

import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, sep } from 'node:path'
import { inflateSync } from 'node:zlib'
import {
  EXPAND_USES, FONTS_LOADED, GROUND, H, ROOT, W,
  dataUrl, loadThemes, openBrowser, page, poseOf, renderScene, scenePage, seek, sleep, tile, write,
} from './render-previews.mjs'

const OUT = join(ROOT, 'docs', 'readme')
const FPS = 12

/**
 * The loops. `crop` is in scene pixels (1440x900, 4 px cells), on the cell grid; each pixel becomes `scale` x `scale`.
 * The seam is searched between `from` and `from + window` seconds, for a loop between `min` and `max` seconds long.
 */
const LOOPS = [
  { name: 'fall-fox-loop', theme: 'fall-fox', crop: { x: 960, y: 560, w: 480, h: 300 }, scale: 2, from: 0, window: 40, min: 8, max: 30 },
  { name: 'blossom-dawn-loop', theme: 'blossom-dawn', crop: { x: 960, y: 560, w: 480, h: 300 }, scale: 2, from: 0, window: 40, min: 8, max: 30 },
]

const SEAM_LIMIT = 0.02 // the share of cells allowed to differ where a loop wraps
const GIF_LIMIT = 4_000_000 // bytes, one loop

// ---- PNG in

/** An 8 bit RGB or RGBA PNG (what Chrome's screenshots are) as { w, h, px }, px one 0xRRGGBB per pixel. */
function decodePng(buf) {
  let at = 8
  let w = 0
  let h = 0
  let type = 0
  const idat = []
  while (at < buf.length) {
    const len = buf.readUInt32BE(at)
    const kind = buf.toString('latin1', at + 4, at + 8)
    const data = buf.subarray(at + 8, at + 8 + len)
    if (kind === 'IHDR') {
      w = data.readUInt32BE(0)
      h = data.readUInt32BE(4)
      type = data[9]
      if (data[8] !== 8 || data[12] !== 0 || (type !== 2 && type !== 6)) throw new Error('only 8 bit, non-interlaced RGB or RGBA PNGs are read')
    } else if (kind === 'IDAT') idat.push(data)
    at += 12 + len
  }
  const bpp = type === 6 ? 4 : 3
  const stride = w * bpp
  const raw = inflateSync(Buffer.concat(idat))
  const line = Buffer.alloc(stride)
  const prev = Buffer.alloc(stride)
  const px = new Uint32Array(w * h)
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)]
    const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1))
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? line[i - bpp] : 0
      const b = prev[i]
      const c = i >= bpp ? prev[i - bpp] : 0
      let v = src[i]
      if (f === 1) v += a
      else if (f === 2) v += b
      else if (f === 3) v += (a + b) >> 1
      else if (f === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a)
        const pb = Math.abs(p - b)
        const pc = Math.abs(p - c)
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c
      }
      line[i] = v & 255
    }
    for (let x = 0; x < w; x++) px[y * w + x] = (line[x * bpp] << 16) | (line[x * bpp + 1] << 8) | line[x * bpp + 2]
    line.copy(prev)
  }
  return { w, h, px }
}

// ---- GIF out

/** GIF's LZW, as the format wants it (the same steps as omggif's encoder), cut into sub-blocks. */
function lzw(indices, minCode) {
  const clear = 1 << minCode
  const eoi = clear + 1
  let size = minCode + 1
  let next = eoi + 1
  let table = new Map()
  const out = []
  let cur = 0
  let bits = 0
  const emit = (code) => {
    cur |= code << bits
    bits += size
    while (bits >= 8) {
      out.push(cur & 255)
      cur >>>= 8
      bits -= 8
    }
  }
  emit(clear)
  let code = indices[0]
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i]
    const key = (code << 8) | k
    const hit = table.get(key)
    if (hit !== undefined) {
      code = hit
      continue
    }
    emit(code)
    if (next === 4096) {
      emit(clear)
      next = eoi + 1
      size = minCode + 1
      table = new Map()
    } else {
      if (next >= 1 << size) size++
      table.set(key, next++)
    }
    code = k
  }
  emit(code)
  emit(eoi)
  if (bits > 0) out.push(cur & 255)
  const data = Buffer.from(out)
  const blocks = []
  for (let at = 0; at < data.length; at += 255) {
    const part = data.subarray(at, at + 255)
    blocks.push(Buffer.from([part.length]), part)
  }
  blocks.push(Buffer.from([0]))
  return Buffer.concat([Buffer.from([minCode]), ...blocks])
}

/**
 * `count` frames of one size, `frameAt(k)` each, as a looping GIF at FPS. Every frame after the first carries only the
 * box that changed, unchanged pixels left transparent; a frame like the one before it only lengthens that one. Fails
 * past 255 colours: the scenes have a few dozen inks, so that means a bug. Frames are made twice (for the colours, then
 * for the picture) so that no more than two are held at once.
 */
function encodeGif(count, frameAt) {
  const index = new Map()
  let w = 0
  let h = 0
  for (let k = 0; k < count; k++) {
    const f = frameAt(k)
    w = f.w
    h = f.h
    for (const c of f.px) {
      if (index.has(c)) continue
      index.set(c, index.size)
      if (index.size > 255) throw new Error('more than 255 colours in a loop')
    }
  }
  const clear = index.size // the transparent index
  let bits = 1
  while (1 << bits < index.size + 1) bits++
  const table = Buffer.alloc(3 * (1 << bits))
  for (const [c, i] of index) table.set([c >> 16, (c >> 8) & 255, c & 255], 3 * i)
  const head = Buffer.alloc(13)
  head.write('GIF89a', 0, 'latin1')
  head.writeUInt16LE(w, 6)
  head.writeUInt16LE(h, 8)
  head[10] = 0x80 | ((bits - 1) << 4) | (bits - 1)
  const loop = Buffer.from([0x21, 0xff, 0x0b, ...Buffer.from('NETSCAPE2.0', 'latin1'), 0x03, 0x01, 0x00, 0x00, 0x00])
  const parts = [head, table, loop]
  // Hundredths of a second, so 12 fps alternates 8, 8 and 9.
  const delay = (k) => Math.round(((k + 1) * 100) / FPS) - Math.round((k * 100) / FPS)

  let shown = null // the picture as the last frame written leaves it
  let pending = null // a frame waiting for its delay to be known: { frame, cs }
  const flush = () => {
    const { frame, cs } = pending
    let x0 = 0
    let y0 = 0
    let x1 = w - 1
    let y1 = h - 1
    if (shown) {
      x0 = w
      y0 = h
      x1 = -1
      y1 = -1
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          if (frame.px[y * w + x] === shown.px[y * w + x]) continue
          if (x < x0) x0 = x
          if (x > x1) x1 = x
          if (y < y0) y0 = y
          if (y > y1) y1 = y
        }
      }
    }
    const bw = x1 - x0 + 1
    const bh = y1 - y0 + 1
    const ids = new Uint8Array(bw * bh)
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        const at = (y0 + y) * w + x0 + x
        ids[y * bw + x] = shown && frame.px[at] === shown.px[at] ? clear : index.get(frame.px[at])
      }
    }
    const gce = Buffer.from([0x21, 0xf9, 0x04, (1 << 2) | 1, cs & 255, cs >> 8, clear, 0x00])
    const desc = Buffer.alloc(10)
    desc[0] = 0x2c
    desc.writeUInt16LE(x0, 1)
    desc.writeUInt16LE(y0, 3)
    desc.writeUInt16LE(bw, 5)
    desc.writeUInt16LE(bh, 7)
    parts.push(gce, desc, lzw(ids, Math.max(2, bits)))
    shown = frame
  }
  for (let k = 0; k < count; k++) {
    const frame = frameAt(k)
    if (pending && frame.px.every((c, i) => c === pending.frame.px[i])) {
      pending.cs += delay(k)
      continue
    }
    if (pending) flush()
    pending = { frame, cs: delay(k) }
  }
  flush()
  parts.push(Buffer.from([0x3b]))
  return Buffer.concat(parts)
}

/** Each pixel as an s x s block. */
function enlarge({ w, h, px }, s) {
  if (s === 1) return { w, h, px }
  const out = new Uint32Array(w * s * h * s)
  for (let y = 0; y < h * s; y++) for (let x = 0; x < w * s; x++) out[y * w * s + x] = px[((y / s) | 0) * w + ((x / s) | 0)]
  return { w: w * s, h: h * s, px: out }
}

// ---- frames of a scene

/** `count` frames of a crop of a scene as PNGs, one per tick from `from` seconds, each held still before it is taken. */
async function framesOf(b, theme, crop, from, count, problems) {
  await b.load(scenePage(theme.scene), W, H)
  await b.evaluate(EXPAND_USES)
  const clip = { x: crop.x, y: crop.y, width: crop.w, height: crop.h }
  const out = []
  for (let k = 0; k < count; k++) {
    await b.evaluate(seek(from + k / FPS))
    let last = null
    let held = null
    for (let i = 0; i < 8 && !held; i++) {
      await b.evaluate('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))')
      await sleep(40)
      const png = await b.shot(clip)
      if (last && png.equals(last)) held = png
      last = png
    }
    if (!held) problems.push(`${theme.id}: the frame at t=${(from + k / FPS).toFixed(2)} never held still`)
    out.push(held ?? last)
  }
  return out
}

/** A frame's 4 px cells, each read at its centre. */
function cellsOf(png) {
  const { w, h, px } = decodePng(png)
  const out = []
  for (let y = 2; y < h; y += 4) for (let x = 2; x < w; x += 4) out.push(px[y * w + x])
  return Uint32Array.from(out)
}

/** The share of cells that differ between two frames. */
function cellDiff(a, b) {
  let d = 0
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) d++
  return d / a.length
}

/** The loop [i, j) whose last frame leads back into its first most closely; the longer one on a tie. */
function bestSeam(frames, min, max) {
  let best = { i: 0, j: min, diff: Infinity }
  for (let i = 0; i < frames.length; i++) {
    for (let j = i + min; j <= Math.min(i + max, frames.length - 1); j++) {
      const diff = cellDiff(frames[i], frames[j])
      if (diff < best.diff || (diff === best.diff && j - i > best.j - best.i)) best = { i, j, diff }
    }
  }
  return best
}

// ---- the banner

const BANNER = { w: 1616, gap: 8, h: 640, pitch: 8, cell: 4, left: 64, top: 64, fadeFrom: 200, fadeTo: 420, subjectY: 540 }

/** A moment for the banner where it differs from the theme's POSE: a koi lying along the column, low enough to show. */
const BANNER_POSE = { 'still-pond': 7.5 }

/** Where each theme's column looks: its subject, in shares of the frame (as backdrop.dev's FOCUS and LOOK). */
const LOOK = {
  'still-pond': [0.22, 0.55],
  'coastal': [0.9, 0.7],
  'pine-hollow': [0.27, 0.9],
  'dusk-crescent': [0.3, 0.86],
  'fall-fox': [0.9, 0.82],
  'blossom-dawn': [0.88, 0.8],
  'firefly-meadow': [0.84, 0.72],
}

function bannerPage(themes, renders) {
  const { gap, h, pitch, cell, left, top, fadeFrom, fadeTo, subjectY } = BANNER
  const n = themes.length
  // One column a theme, as wide as the banner allows, on the cell grid: more themes, narrower columns.
  const col = Math.floor((BANNER.w - (n - 1) * gap) / n / cell) * cell
  const w = n * col + (n - 1) * gap
  const snap = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v / 4) * 4))
  const crops = themes.map((t, i) => {
    const [fx, fy] = LOOK[t.id] ?? [0.5, 0.5]
    return { src: i, sx: snap(fx * W - col / 2, 0, W - col), sy: snap(fy * H - subjectY, 0, H - h), dx: i * (col + gap) }
  })
  return page(w, h, '', `<canvas id="banner" width="${w}" height="${h}"></canvas>
<canvas id="logo" data-logo data-rows="16" data-pitch="${pitch}" style="display:none"></canvas>
<script>
window.composed = (async () => {
  await new Promise((r) => addEventListener('load', r))
  await window.drawn
  const crops = ${JSON.stringify(crops)}
  const c = document.getElementById('banner'), x = c.getContext('2d')
  x.imageSmoothingEnabled = false
  x.fillStyle = '${GROUND}'; x.fillRect(0, 0, ${w}, ${h})
  for (const k of crops) {
    const img = new Image(); img.src = SRC[k.src]; await img.decode()
    x.drawImage(img, k.sx, k.sy, ${col}, ${h}, k.dx, 0, ${col}, ${h})
  }
  // The scenes come in from the ground cell by cell, by a 4x4 Bayer threshold on the scenes' own cells.
  const B = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]
  x.fillStyle = '${GROUND}'
  for (let y = 0; y < ${h}; y += ${cell}) for (let q = 0; q < ${w}; q += ${cell}) {
    const v = Math.min(1, Math.max(0, (y + ${cell / 2} - ${fadeFrom}) / ${fadeTo - fadeFrom}))
    const t = (B[((y / ${cell}) % 4) * 4 + ((q / ${cell}) % 4)] + 0.5) / 16
    if (v < t) x.fillRect(q, y, ${cell}, ${cell})
  }
  x.drawImage(document.getElementById('logo'), ${left}, ${top})
})()
</script>`, themes.map((t) => dataUrl(renders[t.id])))
}

// ---- the tables

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
const sentence = (s) => `${s.charAt(0).toUpperCase()}${s.slice(1)}.`
const NL = '\n'

/** The README gallery: two themes a row, then a last cell that asks for yours. */
function galleryTable(themes) {
  const cell = (t) => [
    '    <td width="50%" valign="top">',
    `      <img src="docs/readme/${t.id}.png" width="100%" alt="${esc(`${t.title}: ${t.blurb}.`)}">`,
    `      <br><b>${esc(t.title)}</b>`,
    `      <br>${esc(sentence(t.blurb))}`,
    `      <br><code>/backdrop ${t.id}</code>`,
    '    </td>',
  ].join(NL)
  const yours = [
    '    <td width="50%" valign="top">',
    '      <br><b>Yours</b>',
    '      <br>Draw a scene, ship it from your own repo and add it here with one small file.',
    '      <br><a href="#make-one">Make one</a>',
    '    </td>',
  ].join(NL)
  const cells = [...themes.map(cell), yours]
  const rows = []
  for (let i = 0; i < cells.length; i += 2) rows.push(['  <tr>', ...cells.slice(i, i + 2), '  </tr>'].join(NL))
  return ['<table>', ...rows, '</table>'].join(NL)
}

/** The plugin README's list: title, command and up to three other one-word names. */
function namesTable(themes) {
  const plain = (s) => s.toLowerCase().replace(/[\s-]/g, '')
  const rows = themes.map((t) => {
    const also = (t.names ?? [])
      .filter((n) => !/\s/.test(n) && plain(n) !== plain(t.id) && plain(n) !== plain(t.title))
      .reduce((kept, n) => {
        // One of a family: pine, not pine and pines; fireflies, not fireflies and firefly.
        const kin = (m) => m.slice(0, Math.min(5, m.length, n.length)) === n.slice(0, Math.min(5, m.length, n.length))
        return kept.length < 3 && !kept.some(kin) ? [...kept, n] : kept
      }, [])
    const seen = t.blurb[0].toUpperCase() + t.blurb.slice(1)
    return `| ${t.title} | ${seen}. | \`/backdrop ${t.id}\` | ${also.map((n) => `\`${n}\``).join(', ')} |`
  })
  return ['| Background | What it shows | What to type | Other names that work |', '| --- | --- | --- | --- |', ...rows].join(NL)
}

/** Puts `body` between `<!-- name -->` and `<!-- /name -->` in a file; a file without the markers is a problem. */
function fill(file, name, body, problems) {
  const rel = relative(ROOT, file).split(sep).join('/')
  const src = readFileSync(file, 'utf8')
  const open = `<!-- ${name} -->`
  const close = `<!-- /${name} -->`
  const a = src.indexOf(open)
  const z = src.indexOf(close)
  if (a < 0 || z < a) {
    problems.push(`${rel} has no ${open} ... ${close} markers`)
    return
  }
  writeFileSync(file, src.slice(0, a + open.length) + NL + body + NL + src.slice(z))
  console.log(`${rel}  ${name}: ${(body.match(/\/backdrop [a-z0-9-]+/g) ?? []).length} themes`)
}

/** One theme at half size, cells kept whole. */
const halfPage = (png) => page(W / 2, H / 2, '', tile(0, W / 2, H / 2, true), [dataUrl(png)])

// ---- the run

async function main() {
  const work = mkdtempSync(join(tmpdir(), 'backdrop-readme-'))
  const b = await openBrowser(work)
  const problems = []
  try {
    mkdirSync(OUT, { recursive: true })
    const themes = await loadThemes(work)
    console.log(`themes: ${themes.map((t) => t.id).join(', ')}`)
    const renders = {}
    for (const t of themes) renders[t.id] = await renderScene(b, t, poseOf(t.id))

    const compose = async ({ html, w, h }, file, ready = 'window.drawn') => {
      await b.load(html, w, h)
      await b.evaluate(ready)
      if (!(await b.evaluate(FONTS_LOADED))) throw new Error('Archivo or JetBrains Mono did not load from Google Fonts: is the network up?')
      await sleep(100)
      return write(file, await b.shot())
    }

    const inBanner = { ...renders }
    for (const t of themes) if (t.id in BANNER_POSE) inBanner[t.id] = await renderScene(b, t, BANNER_POSE[t.id])
    await compose(bannerPage(themes, inBanner), join(OUT, 'banner.png'), 'window.composed')
    for (const t of themes) await compose(halfPage(renders[t.id]), join(OUT, `${t.id}.png`))
    const known = new Set(['banner.png', ...themes.map((t) => `${t.id}.png`)])
    for (const f of readdirSync(OUT)) {
      if (f.endsWith('.png') && !known.has(f)) {
        rmSync(join(OUT, f))
        console.log(`docs/readme/${f}  removed: no such theme`)
      }
    }
    fill(join(ROOT, 'README.md'), 'gallery', galleryTable(themes), problems)
    fill(join(ROOT, 'plugins', 'backdrops', 'README.md'), 'themes', namesTable(themes), problems)

    const only = process.argv.includes('--loop') ? process.argv[process.argv.indexOf('--loop') + 1] : null
    for (const loop of process.argv.includes('--stills') ? [] : LOOPS.filter((l) => !only || l.name === only)) {
      const theme = themes.find((t) => t.id === loop.theme)
      if (!theme) {
        problems.push(`${loop.name}: no theme ${loop.theme} in register.tsx`)
        continue
      }
      const pngs = await framesOf(b, theme, loop.crop, loop.from, loop.window * FPS, problems)
      const seam = bestSeam(pngs.map(cellsOf), loop.min * FPS, loop.max * FPS)
      const gif = encodeGif(seam.j - seam.i, (k) => enlarge(decodePng(pngs[seam.i + k]), loop.scale))
      writeFileSync(join(OUT, `${loop.name}.gif`), gif)
      const at = (k) => (loop.from + k / FPS).toFixed(2)
      console.log(`docs/readme/${loop.name}.gif  ${loop.crop.w * loop.scale}x${loop.crop.h * loop.scale}  ${(gif.length / 1024).toFixed(0)} KB  t=${at(seam.i)} to ${at(seam.j)} (${((seam.j - seam.i) / FPS).toFixed(2)} s), ${(seam.diff * 100).toFixed(2)}% of cells differ at the seam`)
      if (seam.diff > SEAM_LIMIT) problems.push(`${loop.name}: ${(seam.diff * 100).toFixed(2)}% of cells jump where it loops`)
      if (gif.length > GIF_LIMIT) problems.push(`${loop.name}: ${gif.length} bytes, over ${GIF_LIMIT}`)
    }
  } finally {
    await b.close()
    try {
      rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
    } catch {
      console.warn(`could not remove ${work}; Chrome may still hold it`)
    }
  }
  for (const p of problems) console.error(`error: ${p}`)
  if (problems.length) process.exitCode = 1
}

await main()
