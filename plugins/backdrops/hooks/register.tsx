// Backdrop themes for Claude Desktop: dithered scenes behind the session window.
// Installing changes nothing. /backdrop <name> applies a theme to this project, /backdrop <code> a background made in
// Backdrop Studio by its short code (Short codes below, the only part that goes online), /backdrop <name> session to this
// session only, /backdrop list (or /backdrop alone) names them, /backdrop off clears (add "session" for this session
// only). The choice is kept, so the next session of the project starts the way you left it.
//
// The module only draws: it sets a backdrop, draws its scene, registers one command and keeps the choice in its
// own store, under a fingerprint of the project's folder path and the session id. Scenes are SVG strings animated by
// their own CSS: they run no scripts and load nothing. No files are read.
import type { EngineInterface, Register } from 'claude-code'

// Each scene file is baked from its generator in tools/backdrops-scenes by scripts/bake-scenes.mjs: one plain SVG
// literal, so the scan can check it.
import { SCENE as BLOSSOM_DAWN } from './scenes/blossom-dawn'
import { SCENE as COASTAL } from './scenes/coastal'
import { SCENE as DUSK_CRESCENT } from './scenes/dusk-crescent'
import { SCENE as FALL_FOX } from './scenes/fall-fox'
import { SCENE as FIREFLY_MEADOW } from './scenes/firefly-meadow'
import { SCENE as PINE_HOLLOW } from './scenes/pine-hollow'
import { SCENE as STILL_POND } from './scenes/still-pond'
import { checkSvg } from './svg.mjs'

const PLUGIN = 'backdrops'
// A project's choice is kept under a fingerprint of its folder path, never the path. 0.4.0 and before kept the path
// itself under OLD_PROJECT_PREFIX; such an entry moves to the fingerprint the first time it is read.
const PROJECT_PREFIX = 'project#'
const OLD_PROJECT_PREFIX = 'project:'
const SESSION_PREFIX = 'session:'
// How many sessions' own choices the store keeps; past it, the one written longest ago goes.
const SESSIONS_KEPT = 200

type Glass = { blur: number; tint: string; opacity: number }
// `scene` is for the tools that read this list (previews, the site); ui.render draws each scene by its own name.
// glass: the frosted panels each scene is drawn for, tinted with one of its own inks.
type Theme = { id: string; title: string; blurb: string; names: string[]; scene: string; glass: Glass }

const THEMES: Theme[] = [
  {
    id: 'still-pond',
    title: 'Still Pond',
    blurb: 'two koi circling under lily pads',
    names: ['still pond', 'stillpond', 'pond', 'koi'],
    scene: STILL_POND,
    glass: { blur: 20, tint: '#03100E', opacity: 0.56 },
  },
  {
    id: 'coastal',
    title: 'Coastal',
    blurb: 'light rays, kelp and rising bubbles under the sea',
    names: ['coast'],
    scene: COASTAL,
    glass: { blur: 20, tint: '#021626', opacity: 0.52 },
  },
  {
    id: 'pine-hollow',
    title: 'Pine Hollow',
    blurb: 'arctic foxes in a snowy pine wood at blue hour, a shooting star now and then',
    names: ['pine', 'pines', 'snow', 'winter', 'arctic fox', 'snow fox'],
    scene: PINE_HOLLOW,
    glass: { blur: 20, tint: '#052761', opacity: 0.56 },
  },
  {
    id: 'dusk-crescent',
    title: 'Dusk Crescent',
    blurb: 'pink clouds in a purple sky deepening to blue, stars and a thin crescent moon',
    names: ['dusk', 'crescent', 'moon', 'night sky', 'night'],
    scene: DUSK_CRESCENT,
    glass: { blur: 20, tint: '#060919', opacity: 0.5 },
  },
  {
    id: 'fall-fox',
    title: 'Fall Fox',
    blurb: 'a red fox asleep in a beech wood at golden hour, leaves drifting down',
    names: ['fox', 'fall', 'autumn', 'foliage'],
    scene: FALL_FOX,
    glass: { blur: 20, tint: '#1A1420', opacity: 0.58 },
  },
  {
    id: 'blossom-dawn',
    title: 'Blossom Dawn',
    blurb: 'a rabbit under apple blossom at dawn, petals drifting down',
    names: ['spring', 'blossom', 'rabbit', 'bunny'],
    scene: BLOSSOM_DAWN,
    glass: { blur: 20, tint: '#1C1E2A', opacity: 0.55 },
  },
  {
    id: 'firefly-meadow',
    title: 'Firefly Meadow',
    blurb: 'fireflies over a meadow at dusk, a deer grazing',
    names: ['summer', 'fireflies', 'firefly', 'meadow', 'deer'],
    scene: FIREFLY_MEADOW,
    glass: { blur: 20, tint: '#0A1230', opacity: 0.54 },
  },
]

/** A theme by id, title or alias, any case, spaces or dashes. */
function themeNamed(name: string): Theme | undefined {
  const wanted = name.trim().toLowerCase().replace(/\s+/g, ' ')
  const dashed = wanted.replace(/ /g, '-')
  return THEMES.find(t => t.id === dashed || t.title.toLowerCase() === wanted || t.names.includes(wanted))
}

const themeOf = (id: unknown): Theme | undefined => (typeof id === 'string' ? THEMES.find(t => t.id === id) : undefined)

// ---------- short codes ----------
// /backdrop 7KQ2X4 draws a background someone made in Backdrop Studio and posted on backdrop.dev. The first use of a
// code downloads its scene, one GET with no cookie, account or identifier; it is then kept in the plugin's own store, so
// later sessions ask nobody. A scene is a picture only: it must pass checkSvg (no script, no handler, nothing loaded from
// outside) before it is kept, and again before it is drawn.

const CODE = /^(?=.*\d)[0-9A-HJKMNP-TV-Z]{6}$/
const LINK = /^(?:https:\/\/)?(?:www\.)?backdrop\.dev\/t\/([^/?#]+)\/?$/i
/** What a code's scene is called when the backdrop is set, and what a project's choice is kept as. */
const NAME = 'code-'
const KEPT = 'scene:'
const CHECKED = 'scenes-checked'
/** The store holds 4 MiB in all. */
const ROOM = 3 * 1024 * 1024
const WAIT = 8000
/** How many of the latest sessions' own choices count as in use. */
const SESSIONS = 5
const DAY = 86_400_000

type Background = { id: string; code: string; title: string; maker: string; glass: Glass; scene: string }

/** The code in what someone typed (a code in any case, or its backdrop.dev link), or nothing. */
function codeIn(typed: string): string | undefined {
  const link = LINK.exec(typed.trim())
  const code = (link?.[1] ?? typed.trim()).toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1')
  return CODE.test(code) ? code : undefined
}

const nameOf = (code: string) => NAME + code
function codeOfName(name: unknown): string | undefined {
  if (typeof name !== 'string' || !name.startsWith(NAME)) return undefined
  const code = name.slice(NAME.length)
  return CODE.test(code) ? code : undefined
}

const between = (n: unknown, low: number, high: number): n is number => typeof n === 'number' && n >= low && n <= high
const HIDDEN_TEXT = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/

/** A background from the network or the store, checked whole; nothing when any part of it is off. */
function read(raw: unknown, code: string): Background | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined
  const r = raw as { format?: unknown; code?: unknown; title?: unknown; maker?: unknown; glass?: unknown; scene?: unknown }
  if (r.format !== 'backdrop-scene/1' || r.code !== code || typeof r.scene !== 'string') return undefined
  if (typeof r.glass !== 'object' || r.glass === null) return undefined
  const { blur, tint, opacity } = r.glass as { blur?: unknown; tint?: unknown; opacity?: unknown }
  if (!between(blur, 0, 60) || !between(opacity, 0, 1) || typeof tint !== 'string' || !/^#[0-9A-Fa-f]{6}$/.test(tint)) return undefined
  if (checkSvg(r.scene).length > 0) return undefined
  const title = typeof r.title === 'string' && r.title.length > 0 && r.title.length <= 40 && !HIDDEN_TEXT.test(r.title) ? r.title : code
  const maker = typeof r.maker === 'string' && /^[A-Za-z0-9-]{1,39}$/.test(r.maker) ? r.maker : ''
  return { id: nameOf(code), code, title, maker, glass: { blur, tint, opacity }, scene: r.scene }
}

const stored = (b: Background) => ({ format: 'backdrop-scene/1', code: b.code, title: b.title, maker: b.maker, glass: b.glass, scene: b.scene })

// Backgrounds checked in this session, by code, so drawing one again costs nothing.
const ready = new Map<string, Background>()

/** A background this machine already holds. Never asks the network. */
async function held($: EngineInterface, code: string): Promise<Background | undefined> {
  // The store is asked every time: another session may have dropped it since, because it was taken down.
  const raw = await $.store.get(KEPT + code)
  const known = ready.get(code)
  if (known !== undefined && (raw as { scene?: unknown } | undefined)?.scene === known.scene) return known
  ready.delete(code)
  const b = read(raw, code)
  if (b !== undefined) ready.set(code, b)
  return b
}

/** Every code held, the one kept last first. */
async function codesHeld($: EngineInterface): Promise<string[]> {
  return (await $.store.keys()).filter(k => k.startsWith(KEPT)).map(k => k.slice(KEPT.length)).reverse()
}

async function heldAll($: EngineInterface): Promise<Background[]> {
  const out: Background[] = []
  for (const code of await codesHeld($)) {
    const b = await held($, code)
    if (b !== undefined) out.push(b)
  }
  return out
}

/** The codes projects and the latest sessions are set to. */
async function inUse($: EngineInterface): Promise<Set<string>> {
  const keys = await $.store.keys()
  const used = new Set<string>()
  for (const k of [...keys.filter(k => k.startsWith('project')), ...keys.filter(k => k.startsWith('session:')).slice(-SESSIONS)]) {
    const v = await $.store.get(k)
    const code = codeOfName(typeof v === 'object' && v !== null ? (v as { theme?: unknown }).theme : v)
    if (code !== undefined) used.add(code)
  }
  return used
}

/** Keeps this one as the newest. Makes room first: the oldest go, and those in use only when nothing else is left. */
async function keep($: EngineInterface, b: Background): Promise<void> {
  const used = await inUse($)
  const others = (await codesHeld($)).filter(code => code !== b.code)
  let left = ROOM - JSON.stringify(stored(b)).length
  for (const code of [...others.filter(c => used.has(c)), ...others.filter(c => !used.has(c))]) {
    left -= JSON.stringify((await $.store.get(KEPT + code)) ?? null).length
    if (left >= 0) continue
    await $.store.delete(KEPT + code)
    ready.delete(code)
  }
  await $.store.delete(KEPT + b.code)
  await $.store.set(KEPT + b.code, stored(b))
  ready.set(b.code, b)
}

/** What our server answered, or a plain error when it takes too long. */
async function answer($: EngineInterface, asked: Promise<{ status: number; text: string }>): Promise<{ status: number; body: unknown }> {
  const late = $.clock.sleep(WAIT).then(() => {
    throw new Error('backdrop.dev took too long to answer')
  })
  const r = await Promise.race([asked, late])
  let body: unknown
  try {
    body = JSON.parse(r.text)
  } catch {
    body = undefined
  }
  return { status: r.status, body }
}

/** The background for a code: the copy held here, else downloaded and kept. Throws a plain reason. */
async function background($: EngineInterface, code: string): Promise<Background> {
  const have = await held($, code)
  if (have !== undefined) {
    await keep($, have)
    return have
  }
  let got: { status: number; body: unknown }
  try {
    // `code` is six letters and digits, checked by codeIn.
    got = await answer($, $.http.fetch(`https://api.backdrop.dev/v1/scenes/${code}`))
  } catch (error) {
    throw new Error(`${code} could not be downloaded (${error instanceof Error ? error.message : String(error)}). The built-in themes work offline: /backdrop list.`)
  }
  if (got.status === 410) throw new Error(`${code} was taken down.`)
  if (got.status === 403) throw new Error(`${code} could not be downloaded: web requests may be turned off where you work. The built-in themes work offline: /backdrop list.`)
  if (got.status === 404) {
    const kind = (got.body as { error?: unknown } | undefined)?.error
    if (kind === 'not_ready') throw new Error(`${code} is still being made. Try again in a few minutes.`)
    if (kind === 'failed') throw new Error(`${code} could not be made into a scene for Claude.`)
    throw new Error(`No background has the code ${code}.`)
  }
  if (got.status !== 200) throw new Error(`${code} could not be downloaded just now. Try again later.`)
  const b = read(got.body, code)
  if (b === undefined) throw new Error(`${code} did not pass the check, so it was not used.`)
  await keep($, b)
  return b
}

/**
 * Drops backgrounds that were taken down. Asks at most once a day, and never where no downloaded background is held.
 * Gives the codes it dropped.
 */
async function dropRevoked($: EngineInterface): Promise<string[]> {
  const codes = await codesHeld($)
  if (codes.length === 0) return []
  const today = Math.floor((await $.clock.now()) / DAY)
  if ((await $.store.get(CHECKED)) === today) return []
  await $.store.set(CHECKED, today)
  const { status, body } = await answer($, $.http.fetch('https://api.backdrop.dev/v1/scenes/revoked'))
  const list = (body as { codes?: unknown } | undefined)?.codes
  if (status !== 200 || !Array.isArray(list)) return []
  const gone = codes.filter(code => list.includes(code))
  for (const code of gone) {
    await $.store.delete(KEPT + code)
    ready.delete(code)
  }
  return gone
}

// ---------- what is behind a session ----------

/** What can be behind a session: one of our themes, or a downloaded background. */
type Pick = Theme | Background
/** A theme or a held background by the name it is kept under. Never asks the network. */
async function pickOf($: EngineInterface, id: unknown): Promise<Pick | undefined> {
  const code = codeOfName(id)
  return code === undefined ? themeOf(id) : held($, code)
}
const why = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** The engine as this mod uses it: `$.theme` sets and clears the backdrop. Typed here in case the declarations lag. */
type AnyEngine = {
  theme?: { set(args: unknown): Promise<{ isDrawn: boolean }>; clear(): Promise<unknown> }
  ui: { log: EngineInterface['ui']['log'] }
}

/** True where the engine refuses the shape as one it does not know: then the next shape is tried. */
function notThisWay(error: unknown): boolean {
  return error instanceof TypeError || (error instanceof Error && /does not know|unknown attribute/i.test(error.message))
}

/**
 * A theme's id, each one written out. The backdrop is set by name, and the draw-only scan reads that every name
 * given to $.theme.set is one of these, never a scene.
 */
function idOf(t: Pick): string {
  if ('code' in t) return nameOf(t.code)
  switch (t.id) {
    case 'still-pond':
      return 'still-pond'
    case 'coastal':
      return 'coastal'
    case 'pine-hollow':
      return 'pine-hollow'
    case 'dusk-crescent':
      return 'dusk-crescent'
    case 'fall-fox':
      return 'fall-fox'
    case 'blossom-dawn':
      return 'blossom-dawn'
    case 'firefly-meadow':
      return 'firefly-meadow'
  }
  throw new Error(`No theme ${t.id}`)
}

/**
 * Sets a theme's backdrop. The newest engines read the scene's name as `scene`, the ones before them as `id`; both
 * are given first, as Anthropic's theme-examples does, then each alone. Each call is written out plainly in its own try.
 */
async function setBackdrop($: AnyEngine, t: Pick): Promise<{ isDrawn: boolean }> {
  try {
    // @ts-expect-error An engine may lack this call: see AnyEngine.
    return await $.theme.set({ backdrop: { scene: idOf(t), id: idOf(t), glass: t.glass } })
  } catch (error) {
    if (!notThisWay(error)) throw error
  }
  try {
    // @ts-expect-error An engine may lack this call: see AnyEngine.
    return await $.theme.set({ backdrop: { scene: idOf(t), glass: t.glass } })
  } catch (error) {
    if (!notThisWay(error)) throw error
  }
  // @ts-expect-error An engine may lack this call: see AnyEngine.
  return await $.theme.set({ backdrop: { id: idOf(t), glass: t.glass } })
}

/** Clears the backdrop. */
async function clearBackdrop($: AnyEngine): Promise<void> {
  // @ts-expect-error An engine may lack this call: see AnyEngine.
  await $.theme.clear()
}

/** The slot this session's own choice is kept under, or nothing where the engine gives no session id. */
async function sessionSlot($: EngineInterface): Promise<string | undefined> {
  try {
    const id = await $.session.id()
    return id ? SESSION_PREFIX + id : undefined
  } catch {
    return undefined
  }
}

/**
 * 16 hex digits from a string, one way: cyrb53's mixing (bryc, public domain) carried to 64 bits. It only keeps
 * projects apart in the store; it is not meant to hide a path from someone who already guesses it.
 */
function fingerprint(text: string): string {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 2654435761)
    h2 = Math.imul(h2 ^ c, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0')
}

/** This project's slot, and the slot 0.4.0 and before kept it under. */
async function projectSlots($: EngineInterface): Promise<{ slot: string; old: string }> {
  const root = await $.session.root()
  return { slot: PROJECT_PREFIX + fingerprint(root), old: OLD_PROJECT_PREFIX + root }
}

/** The project's theme, moving a choice kept the old way to its fingerprint slot on the way. */
async function projectTheme($: EngineInterface): Promise<Pick | undefined> {
  const { slot, old } = await projectSlots($)
  const t = await pickOf($, await $.store.get(slot))
  if (t !== undefined) return t
  const kept = await $.store.get(old)
  if (kept === undefined) return undefined
  const moved = themeOf(kept)
  if (moved !== undefined) await $.store.set(slot, moved.id)
  await $.store.delete(old)
  return moved
}

/** What this session should show: its own choice where it made one (a theme or none), else its project's. */
async function chosen($: EngineInterface): Promise<{ theme: Pick | undefined; scope: 'session' | 'project' | 'none' }> {
  const own = await sessionSlot($)
  if (own !== undefined) {
    const kept = await $.store.get(own)
    if (typeof kept === 'object' && kept !== null && 'theme' in kept) {
      const id = (kept as { theme: unknown }).theme
      if (id === null) return { theme: undefined, scope: 'session' }
      const t = await pickOf($, id)
      if (t !== undefined) return { theme: t, scope: 'session' }
    }
  }
  const t = await projectTheme($)
  return t === undefined ? { theme: undefined, scope: 'none' } : { theme: t, scope: 'project' }
}

/** Keeps this session's own choice; the slot is written last so the store's order is the order of choosing. */
async function keepForSession($: EngineInterface, id: string | null): Promise<boolean> {
  const own = await sessionSlot($)
  if (own === undefined) return false
  await $.store.delete(own)
  await $.store.set(own, { theme: id })
  try {
    const sessions = (await $.store.keys()).filter(k => k.startsWith(SESSION_PREFIX))
    for (const old of sessions.slice(0, Math.max(0, sessions.length - SESSIONS_KEPT))) await $.store.delete(old)
  } catch {
    // Housekeeping only: the next choice tries again.
  }
  return true
}

async function listText($: EngineInterface): Promise<string> {
  let now: Awaited<ReturnType<typeof chosen>> = { theme: undefined, scope: 'none' }
  try {
    now = await chosen($)
  } catch {
    // Listing still works where the store cannot be read.
  }
  const lines = THEMES.map(t => {
    const mark = now.theme?.id === t.id ? (now.scope === 'session' ? '  (on, this session)' : '  (on, this project)') : ''
    const aka = t.names.filter(n => !n.includes(' ') && n !== t.id).join(', ')
    return `  ${t.id}: ${t.title}, ${t.blurb}${aka ? ` (also: ${aka})` : ''}${mark}`
  })
  let codes: string[] = []
  try {
    codes = (await heldAll($)).map(b => {
      const mark = now.theme?.id === b.id ? (now.scope === 'session' ? '  (on, this session)' : '  (on, this project)') : ''
      return `  ${b.code}: ${b.title}${b.maker ? ` by @${b.maker}` : ''}${mark}`
    })
  } catch {
    // The themes are listed all the same.
  }
  return [
    'Backdrop themes:',
    ...lines,
    ...(codes.length > 0 ? ['Codes you have used:', ...codes] : []),
    '/backdrop <code> applies a background from backdrop.dev/gallery by its six-character code.',
    '/backdrop <name> applies one to this project. Add "session" for this session only.',
    '/backdrop off clears it ("off session" for this session only). Themes show in Claude Desktop.',
  ].join('\n')
}

const UNSHOWN = 'It shows in Claude Desktop, in a session where a message has been sent.'

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    try {
      await $.command.register({
        name: 'backdrop',
        description: 'Animated Backdrop themes. /backdrop <name or code> [session], /backdrop list, /backdrop off [session].',
      })
    } catch (error) {
      $.ui.log(`Backdrop: /backdrop is not available (${why(error)})`, { to: 'debug' })
    }
    // Never clears here: a start that clears would wipe another plugin's theme.
    try {
      const now = await chosen($)
      if (now.theme !== undefined) await setBackdrop($, now.theme)
    } catch (error) {
      $.ui.log(`Backdrop could not start: ${why(error)}`, { to: 'debug' })
    }
    // Not waited for: a slow answer never holds up a session.
    void dropRevoked($)
      .then(async gone => {
        const now = gone.length > 0 ? await chosen($) : undefined
        if (now === undefined) return
        if (now.theme === undefined) await clearBackdrop($)
        else await setBackdrop($, now.theme)
      })
      .catch(error => $.ui.log(`Backdrop could not check for backgrounds taken down: ${why(error)}`, { to: 'debug' }))
    return next(e)
  })

  // The command must be a literal string: the engine reads it from the source before running anything.
  on('command.run', { command: 'backdrop' }, async ($, e) => {
    const words = e.args.trim().split(/\s+/).filter(w => w !== '')
    const last = words.at(-1)?.toLowerCase()
    const scoped = words.length > 1 && (last === 'session' || last === 'project')
    const forSession = scoped && last === 'session'
    const name = (scoped ? words.slice(0, -1) : words).join(' ').toLowerCase()

    if (name === '' || name === 'list') return { text: await listText($) }

    if (name === 'off') {
      try {
        if (forSession) {
          await clearBackdrop($)
          const kept = await keepForSession($, null)
          return { text: kept ? 'Backdrop cleared for this session. The project keeps its theme.' : 'Backdrop cleared for now.' }
        }
        await clearBackdrop($)
        const { slot, old } = await projectSlots($)
        await $.store.delete(slot)
        await $.store.delete(old)
        const own = await sessionSlot($)
        if (own !== undefined) await $.store.delete(own)
        return { text: 'Backdrop cleared for this project.' }
      } catch (error) {
        return { text: `The backdrop could not be cleared: ${why(error)}` }
      }
    }

    // Our own names first: a code always has a digit in it, and no name does.
    let theme: Pick | undefined = themeNamed(name)
    if (theme === undefined) {
      const code = codeIn(name)
      if (code === undefined) {
        return { text: `No theme named "${name}". Themes: ${THEMES.map(t => t.id).join(', ')} (koi works for still-pond). Codes are six letters and digits, from backdrop.dev/gallery.` }
      }
      try {
        theme = await background($, code)
      } catch (error) {
        return { text: why(error) }
      }
    }

    try {
      const shown = await setBackdrop($, theme)
      if (forSession) {
        const kept = await keepForSession($, theme.id)
        const said = kept ? `${theme.title} applied to this session only.` : `${theme.title} applied for now; this session has no id to keep it under.`
        return { text: shown.isDrawn === false ? `${said} ${UNSHOWN}` : said }
      }
      const { slot, old } = await projectSlots($)
      await $.store.set(slot, theme.id)
      await $.store.delete(old)
      const own = await sessionSlot($)
      if (own !== undefined) await $.store.delete(own)
      const said = `${theme.title} applied to this project.`
      return { text: shown.isDrawn === false ? `${said} ${UNSHOWN}` : said }
    } catch (error) {
      return { text: `${theme.title} could not be applied: ${why(error)}` }
    }
  })

  on('ui.render', { component: 'Backdrop' }, async ($, e, next) => {
    // Only the desktop app has room behind the chat, and only our own scenes are drawn here.
    if (e.surface !== 'desktop' || e.props.plugin !== PLUGIN) return next(e)
    const props = e.props as { scene?: unknown; id?: unknown }
    const theme = await pickOf($, typeof props.scene === 'string' ? props.scene : props.id)
    if (theme === undefined) return next(e)
    const { Svg } = $.ui.resolve(e)
    // Checked by read() when it came in, whether from the network or the store.
    if ('code' in theme) return <Svg source={theme.scene} alt={`${theme.title}, a background from Backdrop Studio`} />
    const alt = `${theme.title}: ${theme.blurb}, in dither`
    // One branch per theme, each drawing its scene by the name it was imported under, so the scan can tie every
    // <Svg> to the scene literal it checked.
    switch (theme.id) {
      case 'still-pond':
        return <Svg source={STILL_POND} alt={alt} />
      case 'coastal':
        return <Svg source={COASTAL} alt={alt} />
      case 'pine-hollow':
        return <Svg source={PINE_HOLLOW} alt={alt} />
      case 'dusk-crescent':
        return <Svg source={DUSK_CRESCENT} alt={alt} />
      case 'fall-fox':
        return <Svg source={FALL_FOX} alt={alt} />
      case 'blossom-dawn':
        return <Svg source={BLOSSOM_DAWN} alt={alt} />
      case 'firefly-meadow':
        return <Svg source={FIREFLY_MEADOW} alt={alt} />
    }
    return next(e)
  })
}
