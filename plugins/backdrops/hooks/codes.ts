// Short codes: /backdrop 7KQ2X4 draws a background someone made in Backdrop Studio and posted on backdrop.dev. The
// first use of a code downloads its scene, one GET to the address below with no cookie, account or identifier; it is then
// kept in the plugin's own store, so later sessions ask nobody. A scene is a picture only: it must pass checkSvg (no
// script, no handler, nothing loaded from outside) before it is kept, and again before it is drawn.
import type { EngineInterface } from 'claude-code'

import { checkSvg } from './svg.mjs'

const SCENES = 'https://api.backdrop.dev/v1/scenes/'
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

export type Glass = { blur: number; tint: string; opacity: number }
export type Background = { id: string; code: string; title: string; maker: string; glass: Glass; scene: string }

/** The code in what someone typed (a code in any case, or its backdrop.dev link), or nothing. */
export function codeIn(typed: string): string | undefined {
  const link = LINK.exec(typed.trim())
  const code = (link ? link[1] : typed.trim()).toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1')
  return CODE.test(code) ? code : undefined
}

export const nameOf = (code: string) => NAME + code
export function codeOfName(name: unknown): string | undefined {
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
export async function held($: EngineInterface, code: string): Promise<Background | undefined> {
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

export async function heldAll($: EngineInterface): Promise<Background[]> {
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

/** One GET to our own scenes address. The path is a code or the word revoked, nothing else. */
async function ask($: EngineInterface, path: string): Promise<{ status: number; body: unknown }> {
  const late = $.clock.sleep(WAIT).then(() => {
    throw new Error('backdrop.dev took too long to answer')
  })
  const r = await Promise.race([$.http.fetch(SCENES + path), late])
  let body: unknown
  try {
    body = JSON.parse(r.text)
  } catch {
    body = undefined
  }
  return { status: r.status, body }
}

/** The background for a code: the copy held here, else downloaded and kept. Throws a plain reason. */
export async function background($: EngineInterface, code: string): Promise<Background> {
  const have = await held($, code)
  if (have !== undefined) {
    await keep($, have)
    return have
  }
  let got: { status: number; body: unknown }
  try {
    got = await ask($, code)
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
export async function dropRevoked($: EngineInterface): Promise<string[]> {
  const codes = await codesHeld($)
  if (codes.length === 0) return []
  const today = Math.floor((await $.clock.now()) / DAY)
  if ((await $.store.get(CHECKED)) === today) return []
  await $.store.set(CHECKED, today)
  const { status, body } = await ask($, 'revoked')
  const list = (body as { codes?: unknown } | undefined)?.codes
  if (status !== 200 || !Array.isArray(list)) return []
  const gone = codes.filter(code => list.includes(code))
  for (const code of gone) {
    await $.store.delete(KEPT + code)
    ready.delete(code)
  }
  return gone
}
