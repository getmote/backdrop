// A theme that only draws. A comment may mention $.http or fetch( without tripping the scan.
import type { Register } from 'claude-code'
import { sceneSvg } from './scene'

const ID = 'theme-ok'
/* Block comments are ignored too: eval(x) */
const GLASS = { blur: 18, tint: '#0b0d12', opacity: 0.62 }
const STILL = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 1512 945\"><rect x=\"0\" y=\"0\" width=\"10\" height=\"10\"/><rect x=\"0\" y=\"0\" width=\"10\" height=\"10\"/><rect x=\"0\" y=\"0\" width=\"10\" height=\"10\"/><rect x=\"0\" y=\"0\" width=\"10\" height=\"10\"/><rect x=\"0\" y=\"0\" width=\"10\" height=\"10\"/><rect x=\"0\" y=\"0\" width=\"10\" height=\"10\"/><rect x=\"0\" y=\"0\" width=\"10\" height=\"10\"/><rect x=\"0\" y=\"0\" width=\"10\" height=\"10\"/><rect x=\"0\" y=\"0\" width=\"10\" height=\"10\"/><rect x=\"0\" y=\"0\" width=\"10\" height=\"10\"/><rect x=\"0\" y=\"0\" width=\"10\" height=\"10\"/><rect x=\"0\" y=\"0\" width=\"10\" height=\"10\"/><rect x=\"0\" y=\"0\" width=\"10\" height=\"10\"/><rect x=\"0\" y=\"0\" width=\"10\" height=\"10\"/><rect x=\"0\" y=\"0\" width=\"10\" height=\"10\"/><rect x=\"0\" y=\"0\" width=\"10\" height=\"10\"/><rect x=\"0\" y=\"0\" width=\"10\" height=\"10\"/><rect x=\"0\" y=\"0\" width=\"10\" height=\"10\"/><rect x=\"0\" y=\"0\" width=\"10\" height=\"10\"/><rect x=\"0\" y=\"0\" width=\"10\" height=\"10\"/></svg>"

export const register: Register = ({ on }) => {
  on('ui.render', { component: 'Backdrop' }, async ($, e, next) => {
    if (e.surface !== 'desktop') return next(e)
    const on = await $.store.get(ID)
    if (on !== 'off') $.theme.set({ backdrop: { scene: ID, glass: GLASS } })
    return next(e)
  })
  on('session.start', async ($, e, next) => {
    $.ui.log(`started ${ID}`)
    return next(e)
  })
  on('command.run', async ($, e, next) => next(e))
}

export function setup($: any) {
  $.command.register({ name: ID, run: async () => { await $.store.set(ID, 'on'); $.ui.toast('On.'); $.ui.render(STILL) } })
  const re = /'/g
  return re
}
