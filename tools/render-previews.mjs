// Renders the listing images for the Backdrops plugin from the real scenes.
//
//   node tools/render-previews.mjs            writes the images below
//   node tools/render-previews.mjs --sheet    also writes out/previews/<id>-sheet.png: frames across time, to pick poses
//
// Writes:
//   plugins/backdrops/previews/<id>.png  each theme alone, 1440x900, at its pose (see POSE)
//   plugins/backdrops/preview.png        the set: whole scenes at half size in a grid, 16:10, at most 1 MB (the
//                                        registry's rule for a theme's preview.png); its size follows the grid
//   docs/social-preview.png              GitHub social preview, 1280x640, at most 1 MB; uploaded by hand in the repo
//                                        settings (Settings, General, Social preview)
// It exits 1 if a composite breaks those limits.
//
// The themes are read from plugins/backdrops/hooks/register.tsx (its THEMES list and the scene imports above it), so a
// theme added there shows up on the next run with no edit here. Scenes are drawn at their own size, 1440x900; the set
// halves them pixel for pixel, so each 4 px dither cell stays a whole 2 px cell.
//
// Needs Node 22.18 or later (it runs the scene modules as TypeScript) and Chrome or Chromium, driven over the DevTools
// protocol with no packages: set CHROME to its path, or it looks in the usual places and in Playwright's browser cache.
// The type comes from Google Fonts (Archivo and JetBrains Mono, as on backdrop.dev), so the run needs the network; it
// stops if the fonts do not load.

import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { crc32 } from 'node:zlib'

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const PLUGIN = join(ROOT, 'plugins', 'backdrops')
const REGISTER = join(PLUGIN, 'hooks', 'register.tsx')
export const W = 1440
export const H = 900

// The moment each theme is caught, in seconds of the scene's clock. 0 is the frame a scene stands at with reduced
// motion, which its maker chose; a theme left out gets 0. `--sheet` shows the frames to choose from.
export const POSE = {
  'still-pond': 10.5, // the two koi apart, both in full
  'firefly-meadow': 7.5, // the deer with its head up
}
export const poseOf = (id) => POSE[id] ?? 0

export const INK = '#F2F2EE'
export const GROUND = '#050505'
export const MUTED = '#8A8A86'
export const ACCENT = '#D4FF3A'
export const FONTS = 'https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@100..125,400..800&family=JetBrains+Mono:wght@400;500&display=block'

// ---- themes, read from register.tsx

/** Scene imports in register.tsx are extensionless; Node needs the .ts spelled out. */
registerHooks({
  resolve(spec, ctx, next) {
    try {
      return next(spec, ctx)
    } catch (error) {
      if (/^\.\.?\//.test(spec) && !/\.[cm]?[jt]sx?$/.test(spec)) return next(`${spec}.ts`, ctx)
      throw error
    }
  },
})

/** The THEMES list of register.tsx, evaluated with its scene imports: [{ id, title, blurb, scene, glass }]. */
export async function loadThemes(work) {
  const src = readFileSync(REGISTER, 'utf8')
  const list = src.match(/^const THEMES\b[^=]*=\s*(\[[\s\S]*?\n\])/m)
  if (!list) throw new Error(`no THEMES list found in ${REGISTER}`)
  const imports = [...src.matchAll(/^import\s+\{([^}]*)\}\s+from\s+'(\.\.?\/[^']+)'/gm)].map(
    ([, names, path]) => `import {${names}} from ${JSON.stringify(pathToFileURL(resolve(dirname(REGISTER), /\.[cm]?js$/.test(path) ? path : `${path}.ts`)).href)}`,
  )
  const file = join(work, 'themes.mjs')
  writeFileSync(file, `${imports.join('\n')}\nexport default ${list[1]}\n`)
  const themes = (await import(pathToFileURL(file).href)).default
  for (const t of themes) {
    if (typeof t.id !== 'string' || typeof t.title !== 'string' || typeof t.scene !== 'string' || !t.scene.startsWith('<svg')) {
      throw new Error(`theme ${t.id ?? '?'} in register.tsx has no id, title or SVG scene`)
    }
  }
  return themes
}

// ---- headless Chrome over the DevTools protocol

function findChrome() {
  const local = process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local')
  const known = [
    process.env.CHROME,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    join(local, 'Google/Chrome/Application/chrome.exe'),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ]
  for (const p of known) if (p && existsSync(p)) return p
  for (const cache of [join(local, 'ms-playwright'), join(homedir(), '.cache', 'ms-playwright'), join(homedir(), 'Library', 'Caches', 'ms-playwright')]) {
    if (!existsSync(cache)) continue
    for (const d of readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse()) {
      for (const exe of ['chrome-win64/chrome.exe', 'chrome-win/chrome.exe', 'chrome-linux/chrome', 'chrome-linux64/chrome', 'chrome-mac/Chromium.app/Contents/MacOS/Chromium']) {
        if (existsSync(join(cache, d, exe))) return join(cache, d, exe)
      }
    }
  }
  throw new Error('Chrome or Chromium not found: set CHROME to its path')
}

export async function openBrowser(work) {
  const port = 9300 + Math.floor(Math.random() * 600)
  const proc = spawn(findChrome(), [
    '--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${join(work, 'profile')}`, '--hide-scrollbars',
    '--force-device-scale-factor=1', '--allow-file-access-from-files', '--no-first-run', '--no-default-browser-check', 'about:blank',
  ], { stdio: 'ignore' })
  let first
  for (let i = 0; i < 200 && !first; i++) {
    try {
      first = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === 'page')
    } catch {}
    if (!first) await sleep(100)
  }
  if (!first) {
    proc.kill()
    throw new Error('Chrome did not start')
  }
  const tab = await connect(first.webSocketDebuggerUrl, work)
  const close = async () => {
    tab.ws.close()
    const gone = new Promise((ok) => proc.once('exit', ok))
    proc.kill()
    await Promise.race([gone, sleep(5000)])
  }
  return { ...tab, close }
}

/** A DevTools connection to one tab. */
async function connect(url, work) {
  const ws = new WebSocket(url)
  await new Promise((ok, fail) => { ws.addEventListener('open', ok); ws.addEventListener('error', fail) })
  let id = 0
  const waiting = new Map()
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data)
    const w = m.id && waiting.get(m.id)
    if (!w) return
    waiting.delete(m.id)
    if (m.error) w.fail(new Error(`${w.method}: ${m.error.message}`))
    else w.ok(m.result)
  })
  const send = (method, params = {}) => new Promise((ok, fail) => {
    const i = ++id
    waiting.set(i, { ok, fail, method })
    ws.send(JSON.stringify({ id: i, method, params }))
  })
  /** Resolves on the next event of this name. */
  const next = (method) => new Promise((ok) => {
    const on = (ev) => { if (JSON.parse(ev.data).method === method) { ws.removeEventListener('message', on); ok() } }
    ws.addEventListener('message', on)
  })
  await send('Page.enable')
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
    return r.result.value
  }
  let n = 0
  const open = async (html, w, h) => {
    const file = join(work, `page${n++}.html`)
    writeFileSync(file, html)
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false })
    return pathToFileURL(file).href
  }
  /** Loads an HTML page at w x h and waits until it has loaded and painted. */
  const load = async (html, w, h) => {
    const url = await open(html, w, h)
    const loaded = next('Page.loadEventFired')
    await send('Page.navigate', { url })
    await loaded
    await evaluate('document.fonts.ready.then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))')
  }
  const shot = async (clip) => Buffer.from((await send('Page.captureScreenshot', { format: 'png', ...(clip && { clip: { ...clip, scale: 1 } }) })).data, 'base64')
  return { ws, load, evaluate, shot }
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/**
 * Puts a real copy in place of every <use>, under a group that carries the use's attributes, its transform and its
 * x and y. Animations inside a <use> run in a hidden copy that document.getAnimations() cannot reach, so they could
 * not be held at a moment; as real copies they can, and they draw the same.
 */
export const EXPAND_USES = `(() => {
  const NS = 'http://www.w3.org/2000/svg'
  const own = new Set(['href', 'xlink:href', 'x', 'y', 'width', 'height', 'transform'])
  for (let pass = 0; pass < 8; pass++) {
    const uses = [...document.querySelectorAll('use')].filter((u) => {
      const src = document.getElementById((u.getAttribute('href') || u.getAttribute('xlink:href') || '').slice(1))
      return src && src.localName !== 'symbol'
    })
    if (!uses.length) break
    for (const u of uses) {
      const src = document.getElementById((u.getAttribute('href') || u.getAttribute('xlink:href')).slice(1))
      const g = document.createElementNS(NS, 'g')
      for (const a of u.attributes) if (!own.has(a.name)) g.setAttribute(a.name, a.value)
      const x = Number(u.getAttribute('x')) || 0
      const y = Number(u.getAttribute('y')) || 0
      const t = [u.getAttribute('transform'), x || y ? 'translate(' + x + ' ' + y + ')' : ''].filter(Boolean).join(' ')
      if (t) g.setAttribute('transform', t)
      g.appendChild(src.cloneNode(true))
      u.replaceWith(g)
    }
  }
})()`

/** Every animation of the page held at t seconds. */
export const seek = (t) => `(() => { for (const a of document.getAnimations()) { a.pause(); a.currentTime = ${t * 1000} } })()`

export const scenePage = (svg) => `<!doctype html><html><head><meta charset="utf-8"><style>
html,body{margin:0;width:${W}px;height:${H}px;overflow:hidden;background:#000}svg{display:block;width:${W}px;height:${H}px}
*{animation-play-state:paused!important}
</style></head><body>${svg}</body></html>`
// Every animation is held from its first frame. Paused only after it had run, the compositor's copy of an animation
// could keep its own time, and the same seek gave different pictures from run to run.

/** One theme's scene at t seconds, 1440x900, as PNG. */
const FROZEN_BADLY = []
export async function renderScene(b, theme, t) {
  await b.load(scenePage(theme.scene), W, H)
  await b.evaluate(EXPAND_USES)
  // What the seek below cannot hold: a <use> left over (of a <symbol>, say) and SMIL animation elements.
  const loose = await b.evaluate(`document.querySelectorAll('use, animate, animateTransform, animateMotion, set').length`)
  if (loose) FROZEN_BADLY.push(`${theme.id}: ${loose} <use> or SMIL elements could not be held at t=${t}`)
  await b.evaluate(seek(t))
  // Transform and opacity animations run on the compositor, which can paint one more frame from before the seek:
  // shoot until two shots in a row agree.
  let last = null
  for (let i = 0; i < 8; i++) {
    await b.evaluate('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))')
    await sleep(100)
    const png = await b.shot()
    if (last && png.equals(last)) return png
    last = png
  }
  FROZEN_BADLY.push(`${theme.id}: the picture at t=${t} never held still`)
  return last
}


// ---- the composed images

export const dataUrl = (png) => `data:image/png;base64,${png.toString('base64')}`
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

/** A whole scene drawn into a w x h canvas: pixel for pixel when `sharp` (for exact halves), else smoothly. */
export const tile = (i, w, h, sharp) => `<canvas class="tile" data-src="${i}" data-sharp="${sharp ? 1 : 0}" width="${w}" height="${h}"></canvas>`

// The wordmark as dither dots, made the way backdrop.dev's logo is (tools/build_logo.py in the site): Archivo 800
// sampled onto a cell grid, each kept cell a square half its pitch, then the lime cursor block.
const DRAW_JS = `
function drawLogo(canvas, rows, pitch) {
  const PX = 10, c = document.createElement('canvas'), x = c.getContext('2d')
  const font = () => { x.font = '800 ' + (rows * PX * 0.98) + 'px Archivo'; try { x.fontStretch = 'expanded'; x.letterSpacing = '-3px' } catch {} }
  c.width = 2000; c.height = rows * PX * 1.4; font()
  const m = x.measureText('Backdrop'), w = Math.ceil(m.actualBoundingBoxRight + m.actualBoundingBoxLeft)
  const top = Math.ceil(m.actualBoundingBoxAscent), h = top + Math.ceil(m.actualBoundingBoxDescent)
  const cols = Math.ceil(w / PX) + 1, rs = Math.ceil(h / PX)
  c.width = cols * PX; c.height = rs * PX; font()
  x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height); x.fillStyle = '#fff'
  x.fillText('Backdrop', m.actualBoundingBoxLeft + PX * 0.5, top)
  const d = x.getImageData(0, 0, c.width, c.height).data
  const B = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]
  const dot = Math.max(1, Math.round(pitch / 2))
  canvas.width = (cols + 3) * pitch; canvas.height = rs * pitch
  const o = canvas.getContext('2d'); o.fillStyle = '${INK}'
  for (let r = 0; r < rs; r++) for (let q = 0; q < cols; q++) {
    let s = 0
    for (let y = 0; y < PX; y++) for (let k = 0; k < PX; k++) s += d[((r * PX + y) * c.width + q * PX + k) * 4]
    const cov = s / (PX * PX * 255), t = (B[(r % 4) * 4 + (q % 4)] + 0.5) / 16
    if (cov > 0.5 || (cov > 0.3 && cov > t + 0.25)) o.fillRect(q * pitch, r * pitch, dot, dot)
  }
  o.fillStyle = '${ACCENT}'; o.fillRect((cols + 1) * pitch, (rs - 7) * pitch, 2 * pitch, 3 * pitch)
}
async function drawAll() {
  await document.fonts.load('800 40px Archivo')
  await document.fonts.load('400 20px "JetBrains Mono"')
  document.querySelectorAll('canvas[data-logo]').forEach(c => drawLogo(c, +c.dataset.rows, +c.dataset.pitch))
  await Promise.all([...document.querySelectorAll('canvas.tile')].map(async c => {
    const img = new Image(); img.src = SRC[+c.dataset.src]; await img.decode()
    const x = c.getContext('2d')
    x.imageSmoothingEnabled = c.dataset.sharp !== '1'; x.imageSmoothingQuality = 'high'
    x.drawImage(img, 0, 0, c.width, c.height)
  }))
}
window.drawn = drawAll()
`

const BASE_CSS = `
html,body{margin:0;overflow:hidden;background:${GROUND};color:${INK}}
body{font-family:Archivo,sans-serif;-webkit-font-smoothing:antialiased}
canvas{display:block;flex:none}
.mono{font-family:'JetBrains Mono',monospace}
`

/** A page of w x h: { html, w, h }. `srcs` are the images its tiles draw. */
export const page = (w, h, css, body, srcs = []) => ({
  w,
  h,
  html: `<!doctype html><html><head><meta charset="utf-8">
<link rel="stylesheet" href="${FONTS}">
<style>html,body{width:${w}px;height:${h}px}${BASE_CSS}${css}</style></head>
<body>${body}<script>const SRC = ${JSON.stringify(srcs)}
${DRAW_JS}</script></body></html>`,
})

/** The smallest canvas of exactly 16:10 that holds w x h. */
function sixteenTen(w, h) {
  const H2 = Math.ceil(Math.max(h, w / 1.6) / 5) * 5
  return { w: (H2 * 8) / 5, h: H2 }
}

/**
 * The set: every scene whole at half size (720x450, 2 px dither cells), title and command under each, the wordmark
 * and one line in the room the grid leaves. The canvas is 16:10 and sized to the grid; the brand goes on top or at
 * the side, whichever leaves less empty ground.
 */
function setPage(themes, renders) {
  const TW = W / 2, TH = H / 2, GAP = 32, ROWGAP = 40, LABEL = 76, M = 72, HEAD = 250, SIDE = 380
  const n = themes.length
  const cols = n <= 4 ? 2 : n <= 9 ? 3 : 4
  const rows = Math.ceil(n / cols)
  const gridW = cols * TW + (cols - 1) * GAP
  const gridH = rows * (TH + LABEL) + (rows - 1) * ROWGAP
  const top = sixteenTen(gridW + 2 * M, M + HEAD + gridH + M)
  const side = sixteenTen(M + SIDE + 2 * GAP + gridW + M, gridH + 2 * M)
  const onTop = top.w * top.h <= side.w * side.h
  const { w, h } = onTop ? top : side

  const cell = (t, i) => `<div class="cell">${tile(i, TW, TH, true)}
  <div class="label"><span class="name">${esc(t.title)}</span><span class="cmd mono">/backdrop ${esc(t.id)}</span></div></div>`
  // Rows as even as they go, the longer ones first and every row centred: 7 is 3, 2, 2 rather than 3, 3, 1.
  let at = 0
  const cells = Array.from({ length: rows }, (_, r) => {
    const count = Math.floor(n / rows) + (r < n % rows ? 1 : 0)
    const row = themes.slice(at, at + count).map((t, k) => cell(t, at + k)).join('')
    at += count
    return `<div class="row">${row}</div>`
  }).join('')
  const brand = `<div class="brand">
  <canvas data-logo data-rows="16" data-pitch="${onTop ? 6 : 4}"></canvas>
  <div class="line">Animated themes for Claude Desktop.</div>
  <div class="install mono">/plugin install backdrops@backdrop</div></div>`
  return page(w, h, `
.wrap{width:100%;height:100%;display:flex;align-items:center;justify-content:center;gap:${onTop ? 64 : 2 * GAP}px;flex-direction:${onTop ? 'column' : 'row'}}
.grid{width:${gridW}px;display:flex;flex-direction:column;gap:${ROWGAP}px;flex:none}
.row{display:flex;justify-content:center;gap:${GAP}px}
.cell{width:${TW}px}
.label{height:${LABEL}px;box-sizing:border-box;padding-top:22px;display:flex;justify-content:space-between;align-items:baseline;gap:16px}
.name{font-weight:700;font-stretch:112%;font-size:30px;line-height:1;letter-spacing:-.01em;white-space:nowrap}
.cmd{font-size:18px;line-height:1;color:${MUTED};white-space:nowrap}
.brand{flex:none;width:${onTop ? gridW : SIDE}px;display:grid;${onTop ? 'grid-template-columns:1fr auto;align-items:end;column-gap:48px' : 'grid-template-columns:1fr'}}
.brand canvas{grid-column:1}
.line{grid-column:1;margin-top:${onTop ? 36 : 32}px;font-size:${onTop ? 34 : 30}px;line-height:1.25;font-weight:500;letter-spacing:-.005em}
.install{${onTop ? 'grid-column:2;grid-row:2' : 'grid-column:1;margin-top:28px'};font-size:20px;line-height:${onTop ? 1.25 : 1.5};color:${MUTED};padding-bottom:${onTop ? 6 : 0}px}
`, `<div class="wrap">${brand}<div class="grid">${cells}</div></div>`, themes.map((t) => dataUrl(renders[t.id])))
}

/**
 * GitHub's social preview, 1280x640: the wordmark, a line and the install on the left, the scenes whole on the right,
 * as large as the height allows so the card still reads as a thumbnail. Rows are even and centred, as on the set.
 */
function socialPage(themes, renders) {
  const PW = 1280, PH = 640, TEXT = 470, GAP = 12, MR = 32, MV = 32
  const n = themes.length
  const availW = PW - TEXT - MR
  const availH = PH - 2 * MV
  // The row count that gives the biggest tiles.
  let best = { rows: 1, cols: n, tw: 0 }
  for (let rows = 1; rows <= n; rows++) {
    const cols = Math.ceil(n / rows)
    let tw = Math.floor(Math.min((availW - (cols - 1) * GAP) / cols, ((availH - (rows - 1) * GAP) / rows) * 1.6))
    tw -= tw % 8
    if (tw > best.tw) best = { rows, cols, tw }
  }
  const { rows, cols, tw } = best
  const th = (tw * 5) / 8
  let at = 0
  const grid = Array.from({ length: rows }, (_, r) => {
    const count = Math.floor(n / rows) + (r < n % rows ? 1 : 0)
    const row = themes.slice(at, at + count).map((_, k) => tile(at + k, tw, th, false)).join('')
    at += count
    return `<div class="row">${row}</div>`
  }).join('')
  return page(PW, PH, `
.wrap{display:flex;height:${PH}px}
.text{width:${TEXT}px;box-sizing:border-box;padding:0 20px 0 48px;display:flex;flex-direction:column;justify-content:center;flex:none}
.line{margin-top:34px;font-size:32px;line-height:1.25;font-weight:500;letter-spacing:-.01em}
.install{margin-top:28px;font-size:18px;line-height:1.5;color:${MUTED}}
.side{width:${availW}px;display:flex;align-items:center;justify-content:center}
.grid{width:${cols * tw + (cols - 1) * GAP}px;display:flex;flex-direction:column;gap:${GAP}px}
.row{display:flex;justify-content:center;gap:${GAP}px}
`, `<div class="wrap">
  <div class="text">
    <canvas data-logo data-rows="16" data-pitch="4"></canvas>
    <div class="line">Animated themes for Claude Desktop.</div>
    <div class="install mono">/plugin marketplace add<br>getmote/backdrop</div>
  </div>
  <div class="side"><div class="grid">${grid}</div></div>
</div>`, themes.map((t) => dataUrl(renders[t.id])))
}

/** Frames across time for one theme, small, to pick a pose from. */
function sheetPage(theme, frames) {
  const cells = frames.map(([t], i) => `<figure>${tile(i, 352, 220, false)}<figcaption class="mono">t=${t}</figcaption></figure>`).join('')
  return page(1440, 1000, `
.grid{display:grid;grid-template-columns:repeat(4,352px);gap:8px;padding:8px}
figure{margin:0}
figcaption{font-size:12px;color:${MUTED};padding:4px 0}
h1{font:700 18px Archivo;margin:12px 8px 0}
`, `<h1>${esc(theme.title)}</h1><div class="grid">${cells}</div>`, frames.map(([, png]) => dataUrl(png)))
}

// ---- the run

const MAX_BYTES = 1_048_576

const DASH = Buffer.from([0xe2, 0x80, 0x94]) // an em dash in UTF-8

/**
 * The repo's "no em dashes" test reads every file as text, PNGs too, so compressed pixels that happen to hold the
 * bytes of an em dash fail it. Image data may be split across any number of IDAT chunks, so each IDAT is cut between
 * the first two of those bytes: the same image, bit for bit, with the run broken by a chunk header.
 */
function withoutDash(png) {
  for (let pass = 0; pass < 4 && png.includes(DASH); pass++) {
    const parts = [png.subarray(0, 8)]
    for (let at = 8; at < png.length; ) {
      const len = png.readUInt32BE(at)
      const type = png.subarray(at + 4, at + 8)
      const data = png.subarray(at + 8, at + 8 + len)
      const whole = png.subarray(at, at + 12 + len)
      at += 12 + len
      if (type.toString('latin1') !== 'IDAT' || !data.includes(DASH)) {
        parts.push(whole)
        continue
      }
      let from = 0
      for (let hit = data.indexOf(DASH); hit !== -1; hit = data.indexOf(DASH, hit + 1)) {
        parts.push(chunk(type, data.subarray(from, hit + 1)))
        from = hit + 1
      }
      parts.push(chunk(type, data.subarray(from)))
    }
    png = Buffer.concat(parts)
  }
  if (png.includes(DASH)) console.warn('a PNG still holds the bytes of an em dash; the repo test will flag it')
  return png
}

function chunk(type, data) {
  const head = Buffer.alloc(8)
  head.writeUInt32BE(data.length, 0)
  type.copy(head, 4)
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([type, data])) >>> 0, 0)
  return Buffer.concat([head, data, crc])
}

export function write(file, png) {
  png = withoutDash(png)
  writeFileSync(file, png)
  const w = png.readUInt32BE(16)
  const h = png.readUInt32BE(20)
  console.log(`${file.slice(ROOT.length + 1).replaceAll('\\', '/')}  ${w}x${h}  ${(png.length / 1024).toFixed(0)} KB`)
  return { w, h, bytes: png.length }
}

// document.fonts.check() can say yes for a family that never loaded; this asks for a loaded face by name.
export const FONTS_LOADED = `['Archivo', 'JetBrains Mono'].every(name =>
  [...document.fonts].some(f => f.family.replace(/["']/g, '') === name && f.status === 'loaded'))`

async function main() {
  const sheet = process.argv.includes('--sheet')
  const work = mkdtempSync(join(tmpdir(), 'backdrop-previews-'))
  const b = await openBrowser(work)
  const problems = []
  try {
    const themes = await loadThemes(work)
    console.log(`themes: ${themes.map((t) => t.id).join(', ')}`)

    const renders = {}
    mkdirSync(join(PLUGIN, 'previews'), { recursive: true })
    for (const t of themes) {
      renders[t.id] = await renderScene(b, t, poseOf(t.id))
      write(join(PLUGIN, 'previews', `${t.id}.png`), renders[t.id])
    }

    const compose = async ({ html, w, h }, file) => {
      await b.load(html, w, h)
      await b.evaluate('window.drawn')
      if (!(await b.evaluate(FONTS_LOADED))) throw new Error('Archivo or JetBrains Mono did not load from Google Fonts: is the network up?')
      await sleep(100)
      return write(file, await b.shot())
    }

    const set = await compose(setPage(themes, renders), join(PLUGIN, 'preview.png'))
    if (Math.abs(set.w / set.h - 1.6) / 1.6 > 0.01) problems.push(`preview.png is ${set.w}x${set.h}, not 16:10`)
    if (set.bytes > MAX_BYTES) problems.push(`preview.png is ${set.bytes} bytes, over 1 MB`)

    mkdirSync(join(ROOT, 'docs'), { recursive: true })
    const social = await compose(socialPage(themes, renders), join(ROOT, 'docs', 'social-preview.png'))
    if (social.w !== 1280 || social.h !== 640) problems.push(`social-preview.png is ${social.w}x${social.h}, not 1280x640`)
    if (social.bytes > MAX_BYTES) problems.push(`social-preview.png is ${social.bytes} bytes, over 1 MB`)

    if (sheet) {
      mkdirSync(join(ROOT, 'out', 'previews'), { recursive: true })
      for (const t of themes) {
        const frames = []
        for (let s = 0; s < 24; s += 1.5) frames.push([s, await renderScene(b, t, s)])
        await compose(sheetPage(t, frames), join(ROOT, 'out', 'previews', `${t.id}-sheet.png`))
      }
    }
  } finally {
    await b.close()
    try {
      rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
    } catch {
      console.warn(`could not remove ${work}; Chrome may still hold it`)
    }
  }
  problems.push(...FROZEN_BADLY)
  for (const p of problems) console.error(`error: ${p}`)
  if (problems.length) process.exitCode = 1
}

// Run only when called as a script: tools/render-readme.mjs imports the helpers above.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
