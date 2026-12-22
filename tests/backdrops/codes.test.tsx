// Short codes: /backdrop 7KQ2X4. The network is a stand-in, so nothing here leaves the machine.
import { describe, expect, test } from 'claude-code/testing'

const ROOT = '/home/someone/work/project'
const START = { surface: 'desktop' as const, isInteractive: true, cwd: ROOT }
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000"><style>.a{animation:m 8s linear infinite}@keyframes m{to{opacity:.5}}</style><rect class="a" width="1600" height="1000" fill="#0C1030"/></svg>'
const scene = (code: string, over: Record<string, unknown> = {}) => ({
  format: 'backdrop-scene/1', code, title: 'Night train', maker: 'ada', glass: { blur: 20, tint: '#050505', opacity: 0.55 }, scene: SVG, ...over,
})
const run = (args: string) => ({ command: 'backdrop', args, origin: { kind: 'composer' as const } })
const draw = (name: string) => ({
  component: 'Backdrop' as const, surface: 'desktop' as const, requestId: 'backdrop', viewport: { columns: 160, rows: 48 },
  props: { plugin: 'backdrops', scene: name, glass: false },
})
type On = Parameters<Parameters<typeof test>[1]>[1]
type Answer = { status: number; body: unknown } | Error

function world(on: On, answers: Record<string, Answer>, kept: Record<string, unknown> = {}, day = 20000) {
  const store = new Map<string, unknown>(Object.entries(kept))
  const asked: string[] = []
  const requests: unknown[] = []
  const shown: any[] = []
  const cleared: number[] = []
  const anyOn = on as unknown as (event: string, handler: (...args: any[]) => unknown) => void
  anyOn('store.get', ($: unknown, e: { key: string }) => ({ value: store.get(e.key) }))
  anyOn('store.set', ($: unknown, e: { key: string; value: unknown }) => {
    store.delete(e.key)
    store.set(e.key, e.value)
    return { value: undefined }
  })
  anyOn('store.delete', ($: unknown, e: { key: string }) => { store.delete(e.key); return { value: undefined } })
  anyOn('store.keys', () => ({ value: [...store.keys()] }))
  anyOn('theme.set', ($: unknown, e: unknown) => { shown.push(e); return { value: { isDrawn: true } } })
  anyOn('theme.clear', () => { cleared.push(1); return { value: undefined } })
  anyOn('clock.now', () => ({ value: day * 86_400_000 }))
  anyOn('clock.sleep', () => new Promise(() => {}))
  anyOn('http.fetch', ($: unknown, e: { url: string }) => {
    requests.push(e)
    asked.push(e.url)
    const a = answers[e.url.slice('https://api.backdrop.dev/v1/scenes/'.length)] ?? { status: 404, body: { error: 'not_found' } }
    if (a instanceof Error) throw a
    return { value: { status: a.status, ok: a.status === 200, headers: {}, text: JSON.stringify(a.body) } }
  })
  on('session.start', ($, e) => ({ cwd: e.cwd }))
  on('command.register', ($, e) => ({ value: { command: e.name } }))
  on('session.id', () => ({ value: 'abc' }))
  on('session.root', () => ({ value: ROOT }))
  on('ui.render', () => ({ type: 'Text', children: ['not ours'] }))
  return { store, asked, requests, shown, cleared }
}
const said = (r: unknown) => String((r as { text?: string }).text)
/** Lets work the hook left running finish: each command is a full round through the engine. */
const settle = async ($: any) => { for (let i = 0; i < 6; i++) await $.command.run(run('list')) }

describe('Short codes', () => {
  test('a code downloads once, applies, is kept and draws', async ($, on) => {
    const w = world(on, { '7KQ2X4': { status: 200, body: scene('7KQ2X4') } })
    expect(said(await $.command.run(run('7kq2x4')))).toBe('Night train applied to this project.')
    expect(w.asked).toEqual(['https://api.backdrop.dev/v1/scenes/7KQ2X4'])
    expect(JSON.stringify(w.shown)).toContain('code-7KQ2X4')
    expect([...w.store.values()]).toContain('code-7KQ2X4')
    const drawn = await $.ui.render(draw('code-7KQ2X4'))
    expect((drawn as { type?: string }).type).toBe('Svg')
    await $.command.run(run('7KQ2X4'))
    expect(w.asked.length, 'the copy held is used').toBe(1)
  })

  test('the request carries the address and nothing about the person', async ($, on) => {
    const w = world(on, { '7KQ2X5': { status: 200, body: scene('7KQ2X5') } })
    await $.command.run(run('7KQ2X5'))
    const sent = JSON.stringify(w.requests)
    expect(sent.includes(ROOT) || sent.includes('abc')).toBe(false)
  })

  test('a pasted link works, and only our own', async ($, on) => {
    const w = world(on, { '8KQ2X4': { status: 200, body: scene('8KQ2X4') } })
    expect(said(await $.command.run(run('https://backdrop.dev/t/8KQ2X4')))).toContain('Night train applied')
    expect(said(await $.command.run(run('https://backdrop.dev.evil.example/t/8KQ2X4')))).toContain('No theme named')
    expect(w.asked.length).toBe(1)
  })

  test('names never go online', async ($, on) => {
    const w = world(on, {})
    await $.command.run(run('koi'))
    await $.command.run(run('no-such-theme'))
    await $.command.run(run('list'))
    await $.command.run(run('off'))
    expect(w.asked).toEqual([])
  })

  test('says plainly why a code did not work, and changes nothing', async ($, on) => {
    const bad = (over: Record<string, unknown>) => ({ status: 200, body: scene('9AAAA6', over) })
    const w = world(on, {
      '9AAAA1': { status: 404, body: { error: 'not_ready' } },
      '9AAAA2': { status: 410, body: { error: 'gone' } },
      '9AAAA3': { status: 404, body: { error: 'not_found' } },
      '9AAAA4': new Error('blocked by policy'),
      '9AAAA5': { status: 500, body: null },
      '9AAAA6': bad({ scene: SVG.replace('<rect', '<script>1</script><rect') }),
      '9AAAA7': { status: 200, body: scene('9AAAA8') },
      '9AAAA9': { status: 200, body: scene('9AAAA9', { glass: { blur: 9000, tint: 'red', opacity: 2 } }) },
    })
    const want: [string, string][] = [
      ['9AAAA1', 'still being made'], ['9AAAA2', 'was taken down'], ['9AAAA3', 'No background has the code'],
      ['9AAAA4', 'could not be downloaded'], ['9AAAA5', 'Try again later'], ['9AAAA6', 'did not pass the check'],
      ['9AAAA7', 'did not pass the check'], ['9AAAA9', 'did not pass the check'],
    ]
    for (const [code, words] of want) expect(said(await $.command.run(run(code))), code).toContain(words)
    expect(w.shown).toEqual([])
    expect(w.store.size).toBe(0)
  })

  test('a scene changed in the store is not drawn', async ($, on) => {
    world(on, {}, { 'scene:3KQ2X4': scene('3KQ2X4', { scene: SVG.replace('<rect', '<rect onload="x()"') }) })
    expect(((await $.ui.render(draw('code-3KQ2X4'))) as { type?: string }).type).toBe('Text')
  })

  test('the next session shows it with no request but the daily check', async ($, on) => {
    const w = world(on, { '4KQ2X4': { status: 200, body: scene('4KQ2X4') }, revoked: { status: 200, body: { codes: [] } } })
    await $.command.run(run('4KQ2X4'))
    await $.session.start(START)
    await settle($)
    await $.session.start(START)
    await settle($)
    expect(w.asked).toEqual(['https://api.backdrop.dev/v1/scenes/4KQ2X4', 'https://api.backdrop.dev/v1/scenes/revoked'])
    expect(JSON.stringify(w.shown.at(-1))).toContain('code-4KQ2X4')
  })

  test('no check at all where no code was ever used', async ($, on) => {
    const w = world(on, {})
    await $.command.run(run('coastal'))
    await $.session.start(START)
    await settle($)
    expect(w.asked).toEqual([])
  })

  test('one taken down is dropped, and the session cleared', async ($, on) => {
    const w = world(on, { '5KQ2X4': { status: 200, body: scene('5KQ2X4') }, revoked: { status: 200, body: { codes: ['5KQ2X4'] } } })
    await $.command.run(run('5KQ2X4'))
    const before = w.cleared.length
    await $.session.start(START)
    await settle($)
    expect(w.store.has('scene:5KQ2X4')).toBe(false)
    expect(w.cleared.length).toBeGreaterThan(before)
  })

  test('a taken down session choice gives way to the project theme', async ($, on) => {
    const w = world(on, { '5KQ2X6': { status: 200, body: scene('5KQ2X6') }, revoked: { status: 200, body: { codes: ['5KQ2X6'] } } })
    await $.command.run(run('coastal'))
    await $.command.run(run('5KQ2X6 session'))
    await $.session.start(START)
    await settle($)
    expect(JSON.stringify(w.shown.at(-1))).toContain('coastal')
  })

  test('a copy another session dropped is not used from memory', async ($, on) => {
    const answers: Record<string, Answer> = { '5KQ2X7': { status: 200, body: scene('5KQ2X7') } }
    const w = world(on, answers)
    await $.command.run(run('5KQ2X7'))
    w.store.delete('scene:5KQ2X7')
    answers['5KQ2X7'] = { status: 410, body: { error: 'gone' } }
    expect(((await $.ui.render(draw('code-5KQ2X7'))) as { type?: string }).type).toBe('Text')
    expect(said(await $.command.run(run('5KQ2X7')))).toContain('was taken down')
  })

  test('list names the codes used, the last first', async ($, on) => {
    world(on, { '6KQ2X4': { status: 200, body: scene('6KQ2X4') }, '6KQ2X5': { status: 200, body: scene('6KQ2X5', { title: 'Low tide' }) } })
    await $.command.run(run('6KQ2X4'))
    await $.command.run(run('6KQ2X5'))
    const text = said(await $.command.run(run('list')))
    expect(text).toContain('6KQ2X5: Low tide by @ada  (on, this project)')
    expect(text.indexOf('6KQ2X5')).toBeLessThan(text.indexOf('6KQ2X4'))
  })

  test('the store stays under its room: the oldest goes, one a project uses stays', async ($, on) => {
    const big = SVG.replace('</svg>', `<desc>${'a'.repeat(125_000)}</desc></svg>`)
    const kept: Record<string, unknown> = { 'project#other': 'code-2AAA10' }
    for (let n = 10; n < 35; n++) kept[`scene:2AAA${n}`] = scene(`2AAA${n}`, { scene: big })
    const w = world(on, { '2AAAA5': { status: 200, body: scene('2AAAA5', { scene: big }) } }, kept)
    const text = said(await $.command.run(run('2AAAA5')))
    expect(text).toContain('applied')
    expect(w.store.has('scene:2AAA10'), 'in use by a project').toBe(true)
    expect(w.store.has('scene:2AAA11'), 'the oldest free one').toBe(false)
    expect(JSON.stringify([...w.store.values()]).length).toBeLessThan(3.1 * 1024 * 1024)
  })
})
