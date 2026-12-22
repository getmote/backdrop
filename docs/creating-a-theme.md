# Creating a theme

A Backdrop theme is an animated scene that Claude Desktop draws behind the session window, under the chat, with
frosted glass over it. It is a Claude Code plugin that lives in your own public GitHub repo. To publish it, you open
a pull request here that adds one small file pointing at your repo, pinned to one commit. Once it is merged, anyone
can install it with `/plugin`.

Start from the template: [getmote/backdrop-theme-template](https://github.com/getmote/backdrop-theme-template), or
the theme export on [backdrop.dev](https://backdrop.dev), which writes the same files around your scene. A theme
from the community uses the template's code as is and only changes the scene, the name and the glass. See
[Community themes are the template](#community-themes-are-the-template).

- [The path, start to finish](#the-path-start-to-finish)
- [Community themes are the template](#community-themes-are-the-template)
- [How a theme is built](#how-a-theme-is-built)
- [The rules](#the-rules)
- [Preview it](#preview-it)
- [Check it](#check-it)
- [Open the pull request](#open-the-pull-request)
- [What review means](#what-review-means)
- [After merge](#after-merge)
- [Update or remove a theme](#update-or-remove-a-theme)

## The path, start to finish

1. Make your theme in its own public GitHub repo, from the template.
2. Try it in Claude Desktop and render `preview.png`.
3. Run `claude plugin validate` and Backdrop's own check on it.
4. Open a pull request here that adds `themes/<your GitHub login>/<theme-id>.json`.
5. CI checks the pull request and your repo at the pinned commit. Maintainers decide what merges, and may reply
   with what to change.
6. After merge a bot adds your theme to the marketplace, and people install it with
   `/plugin install <theme-id>@backdrop`.

## Community themes are the template

A theme from anyone who is not a maintainer of this repo carries no code of its own. Its code files
(`.claude-plugin/plugin.json`, `hooks/hooks.json`, `hooks/register.tsx`, `hooks/scene.ts`) are the template's, byte
for byte, with only these values filled in:

| Value | Where | Rule |
| --- | --- | --- |
| id | `name` in `plugin.json`; `ID`, the command and the first lines of `register.tsx` | the theme id |
| title | `TITLE` and the first line of `register.tsx` | 1 to 40 characters |
| alt | `ALT` in `register.tsx` | 1 to 120 characters |
| glass | `LOOK` in `register.tsx` | `blur` a whole number 0 to 64, `tint` `#RRGGBB` in capitals, `opacity` 0 to 1 with at most two decimals |
| blurb | `description` in `plugin.json`, before `A Backdrop theme for Claude Desktop.` | up to 160 characters, or none |
| author | `author.name` in `plugin.json` | up to 60 characters, or left out |
| version | `version` in `plugin.json` | three numbers, such as `0.2.0` |
| scene | the literal in `hooks/scene.ts` | [the scene rules](#the-scene) |

Text values hold letters, digits, single spaces and `. , : ; ! ? ' & ( ) + / _ -`, start with a letter or digit, and
do not end in a space.

CI reads these values from your files, writes the template again from them and compares each code file byte for
byte. Code files use LF line ends, and a CR anywhere fails. On Windows, git may write CRs into your working copy
(`core.autocrlf`) even though it commits LF, and the local check then reports them: commit your work, run
`git config core.autocrlf false` in your theme repo, and check the files out again. Any difference fails, and so
does any other file, except `preview.png`, `README.md`, `LICENSE`, `.gitignore`, `scene.svg` and `.github/`.
The rest of this guide explains what the template's code does; code of your own is open to maintainers' themes
only. The draw-only rules below still run on every theme.

## How a theme is built

A theme repo looks like this:

```
your-theme/
  .claude-plugin/plugin.json   name, version, description, author, license
  hooks/hooks.json             { "modules": ["./register.tsx"] }
  hooks/register.tsx           the hooks module: command, on/off choice, backdrop, drawing
  hooks/scene.ts               the scene: one SVG string with its own <style>
  preview.png                  16:10, at most 1 MB
  README.md
  LICENSE
```

### The theme id

One id names everything: the plugin (`name` in `plugin.json`), the command people type (`/<theme-id>`), and your
entry file here (`themes/<login>/<theme-id>.json`). It is 2 to 40 lowercase letters, digits or dashes, and must not
be taken by someone else's entry. `backdrop` and `backdrops` are reserved. Claude Code refuses plugin names that
start with `claude-`, `anthropic-`, `anthropics-` or `cc-plugin-`, and names such as `claude` or `claude-code`, so
pick something else.

### The hooks module

`hooks/hooks.json` lists one module. The module exports `register`, which adds hooks with
`on(event, matcher?, hook)`. Every hook is `($, e, next)`: `$` is the engine, `e` is the event, and `next(e)` passes
the event on. A theme uses three events:

```tsx
import type { Register } from 'claude-code'
import { SCENE } from './scene'

const ID = 'night-train'
const LOOK = { backdrop: { scene: ID, id: ID, glass: { blur: 20, tint: '#05070A', opacity: 0.56 } } }

export const register: Register = on => {
  // 1. Register the command, and put the theme back if it was on last time.
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: ID, description: 'Turn on the Night Train backdrop. /night-train off clears it.' })
    if ((await $.store.get(ID)) === 'on') await $.theme.set(LOOK)
    return next(e)
  })

  // 2. Answer /night-train and /night-train off. The command is written out as a plain string.
  on('command.run', { command: 'night-train' }, async ($, e) => {
    if (e.args.trim().toLowerCase() === 'off') {
      await $.store.set(ID, 'off')
      await $.theme.clear()
      return { text: 'Night Train is off.' }
    }
    await $.store.set(ID, 'on')
    await $.theme.set(LOOK)
    return { text: 'Night Train is on.' }
  })

  // 3. Draw the scene when Claude Desktop asks for this theme's backdrop.
  on('ui.render', { component: 'Backdrop' }, ($, e, next) => {
    const props: { scene?: unknown; id?: unknown; plugin?: unknown } = e.props
    const name = typeof props.scene === 'string' ? props.scene : props.id
    if (e.surface !== 'desktop' || props.plugin !== ID || name !== ID) return next(e)
    const { Svg } = $.ui.resolve(e)
    return <Svg source={SCENE} alt="Lit windows sliding past a dark valley" />
  })
}
```

What each part does:

- **`$.theme.set({ backdrop })`** sets the backdrop. `scene` is a name, not the picture: the engine keeps the name
  and asks your `ui.render` hook to draw it. Older engines read the name as `id`, so the template gives both.
- **`glass`** is the frosted veil Claude Desktop puts over the scene, under the chat panels: `blur` in pixels, a
  `tint` colour, and its `opacity` from 0 to 1. Tune it so chat text stays easy to read.
- **`ui.render` on `Backdrop`** draws the scene. Check `e.surface === 'desktop'`, and that `e.props.plugin` is your
  id, so you draw only your own backdrop and leave other themes alone. Pass anything else on with `next(e)`.
- **The command.** Installing a theme changes nothing. Your theme turns on when someone runs `/<theme-id>`, and
  `/<theme-id> off` clears it. Register it in `session.start` and answer it in `command.run`. The matcher has to be
  the id as a literal string, `{ command: 'night-train' }`: the engine reads it from the source before running
  anything, and a constant there leaves the command unanswered.
- **`$.store`** keeps the on or off choice across sessions.

Catch errors in each hook and report them with `$.ui.log(..., { to: 'debug' })`, as the template does, so a
failed call leaves the session running normally.

### The scene

The scene is an SVG string, animated by the CSS in its own `<style>`. Claude Desktop draws it with `<Svg>`: it runs
no script and loads nothing from outside the string.

CI reads the scene as written, so:

- Write it as one plain literal, ``export const SCENE = `<svg ...>...</svg>` ``, and draw it with
  `<Svg source={SCENE} />`. No `${...}` in it, no `+`, no function or method that builds or changes it.
- Claude Desktop checks a scene before it draws it, and leaves out the whole scene, without a message, when one thing
  is off its list. CI finds the same things and names them.
- Nothing loads from outside: `href` names an element in the scene (`#glow`) and every `url()` is `url(#id)`. No
  `@import` or `@font-face`, no pictures (`<image>`), no `data:` address and no backslash.
- Elements: shapes, `g`, `defs`, `symbol`, `use`, text, gradients, patterns, clips, masks, markers, filters and
  their `fe*` primitives, `style`, `title`, `desc`, `metadata`, and `animate`, `animateTransform`, `animateMotion`,
  `set`, `mpath`. No `feTile`, `feImage` or lighting filters, and no `script`, `foreignObject`, `a`, `on...` handlers or `javascript:`.
- Well formed XML: quoted attributes, closed tags, no DOCTYPE or entities beyond `&lt; &gt; &amp; &quot; &apos;`,
  and `<` inside `<style>` only as a CDATA wrapper. Only the SVG and xlink namespaces.
- No string elsewhere in your code holds an address or `url(`.

- Give the root `viewBox` and `preserveAspectRatio="xMidYMid slice"` so it fills a wide window and a tall one.
  Use `@media` rules inside the `<style>` to move things for narrow or tall boxes.
- Keep it under 131,072 characters, 128 nested elements, 512 filter primitives and 256 patterns, masks, clips and
  markers. The number of links (`use` and those four) times the deepest nesting stays under 4,096.
- Keep the subject away from the middle, where chat text sits, and the bottom, where the message box sits.
- Animate in small steps (`animation: ... steps(600)`) when filters are heavy, so the picture is redrawn a few times
  a second rather than every frame.
- Add `@media (prefers-reduced-motion: reduce)` that stills it.
- Use your own art. Take the spirit of a place or an era, never someone else's logo, artwork or font.

The template's sample scene shows one way to get Backdrop's ordered dither look in plain SVG filters.
Anthropic's [theme-examples](https://github.com/anthropics/claude-plugins-official/tree/main/plugins/theme-examples)
plugin shows more scenes and techniques.

## The rules

Themes run in Claude Code with the permissions of the person who installed them. So a Backdrop theme only draws.
CI scans every theme against the rules below and fails the pull request on any finding. Maintainers decide what
merges. The scan is strict on purpose: it works on names, so it may flag something harmless. If it does, rename
the thing, or say so in the pull request.

**A theme may use these engine calls, and CI fails anything else on `$`:**

| Noun | Methods |
| --- | --- |
| `$.theme` | `set`, `clear`, `get` |
| `$.store` | `get`, `set`, `delete`, `keys`, `has` |
| `$.clock` | `after`, `every`, `now`, `cancel` |
| `$.session` | `id`, `cwd`, `root`, `repo` |
| `$.ui` | `render`, `toast`, `log`, `place`, `resolve`, `backdrop` |
| `$.command` | `register` |

**Events:** `ui.render`, `command.run` and `session.start`, written as plain strings.

**How the code is written, so the scan can read it:**

- The engine parameter is called `$`, and every call is spelled out (`$.theme.set(...)`): no `$[...]`, and no
  destructuring of `$`. `$` is never a value: not assigned, returned, put in an array or object, or passed on,
  except to your own function in the same file whose parameter there is also called `$`.
- The backdrop is given by name. What `$.theme.set` (or `$.ui.backdrop`) gets is written out, inline or as a
  top-level `const`, with only `backdrop`, `scene`, `id` and `glass`, and `scene` and `id` are your theme id: a plain
  string, a top-level `const` set to one, or a call of your own function whose every `return` is a plain id. The scene
  itself reaches the engine only as `<Svg source={SCENE} />`. `source` is never a key in an object.
- `glass` is written out wherever it appears: `{ blur, tint, opacity }` with plain numbers (opacity 0 to 1) and a
  `'#rrggbb'` tint, inline or as a top-level `const`, or read as `x.glass` from an object written that way. Nothing
  assigns to `.glass` afterwards.
- Property names are written out (`x.name`). A computed key (`x[k]`) is a whole number, a plain string naming an
  allowed property, or arithmetic on a `for (let i = 0; ...)` counter.
- `on(...)` keeps its name, each event name is a plain string, and each handler is written inline with `$` as its
  first parameter: `on('session.start', async ($, e, next) => ...)`.
- Imports are relative (`./scene`) or from `claude-code`. No other packages, no `require`, no `import(...)`.
- Readable source: no line of code over 500 characters, strings closed on the line they open, no escapes outside
  strings. Long SVG belongs inside a string or template literal, where line length does not count.
- None of these names in code: `eval`, `Function`, `process`, `global`, `globalThis`, `fetch`, `XMLHttpRequest`,
  `WebSocket`, `EventSource`, `sendBeacon`, `require`, `importScripts`, `Worker`, `SharedWorker`, `Reflect`, `Proxy`,
  `constructor`, `prototype`, `__proto__`, `getBuiltinModule`, `Deno`, `Bun`, and nothing that decodes text at run
  time: `fromCharCode`, `fromCodePoint`, `atob`, `btoa`, `decodeURI`, `decodeURIComponent`, `unescape`, `TextDecoder`,
  `Buffer`. No `import.meta`.
- None of these property names: `.http`, `.https`, `.process`, `.fs`, `.env`, `.spawn`, `.shell`, `.net`,
  `.socket`, `.mcp`, `.permission`, `.permissions`, `.clipboard`, `.getPrototypeOf`, `.setPrototypeOf`,
  `.defineProperty`, `.defineProperties`, `.getOwnPropertyDescriptor`, `.getOwnPropertyDescriptors`, `.call`,
  `.apply`, `.bind`.
- The scene follows [the scene rules](#the-scene): one plain literal, drawn as `<Svg source={SCENE} />`, with
  `const { Svg } = $.ui.resolve(e)` (parts taken by name: `Svg`, `Shader`, `Box`, `Text`, `Button`). `Svg` and
  `Shader` are written as JSX tags, and `<Shader module="./scenes/x.ts">` names one code file in your theme. Markup
  such as `<svg>` or `<img>` is never written as JSX. Any `.svg` file in the repo is checked the same way.

**Files** (a community theme carries only [the template's files](#community-themes-are-the-template), which is
stricter and wins; these rules are for every theme):

- `hooks/hooks.json` holds only `{ "modules": [...] }`, each a code file in `hooks/`. No command hooks.
- `.claude-plugin/plugin.json` uses only `name`, `displayName`, `version`, `description`, `author`, `license`,
  `homepage`, `repository`, `keywords`, `types` and `$schema`, plus the plugin directory's listing fields `icon`,
  `documentationUrl`, `supportUrl`, `privacyPolicyUrl` and `termsOfServiceUrl`.
- No `commands/`, `agents/`, `skills/`, `bin/` or `output-styles/` folders, no `.mcp.json` or `.lsp.json`.
- No scripts or binaries (`.sh`, `.ps1`, `.bat`, `.py`, `.exe`, `.wasm` and the like), no symlinks, no submodules.
- A `package.json` is fine without dependencies and without install scripts.
- `.claude-plugin/plugin.json` names the plugin by the theme id in your entry.
- No `node_modules/` or `.claude-plugin/types/` in the repo: tools write those, so ignore them in git.
- `preview.png` at the root: a real PNG, 16:10 (1600x1000 is good), at most 1 MB.

Files under `.github/` are not scanned: they are your repo's own CI and Claude Code never loads them.

## Preview it

**In the browser.** Backdrop's live view ([backdrop.dev](https://backdrop.dev), Studio, then the SVG scene tab under
the live view) redraws an SVG as you type, under a mock Claude window with glass, in a dark or a light window. Paste your scene there while you
draw it.

**In Claude Desktop.** The terminal draws no backdrop, so try the real thing in Claude Desktop. Add your folder to
`~/.claude/settings.json` (Windows: `%USERPROFILE%\.claude\settings.json`):

```json
{
  "env": {
    "CLAUDE_CODE_PLUGIN_DIRS": "/full/path/to/your-theme",
    "CLAUDE_CODE_PLUGIN_DIR_WATCH": "1"
  }
}
```

Start a new session, send a message, and run `/<theme-id>`. With the watch switch on, saving a file reloads the
theme. Try it in the dark and the light app theme, with a long reply on screen. Remove the two lines when you are
done.

**From the terminal.** `claude --plugin-dir ./your-theme` loads it for one session. Nothing is drawn there, but
`/<theme-id>` answers, which shows the module loads and the command is wired.

**preview.png.** With Node 22.18 or later and Chrome, from your theme folder:

```bash
node -e "import('./hooks/scene.ts').then(m => require('fs').writeFileSync('scene.svg', m.SCENE))"
```

```bash
chrome --headless --hide-scrollbars --window-size=1600,1000 --screenshot=preview.png scene.svg
```

(Use the full path to Chrome and to `scene.svg` on Windows and macOS. Delete `scene.svg` afterwards, or ignore it in
git.) A screenshot from Claude Desktop cropped to 16:10 works too.

## Check it

Run these from the folder that holds your theme folder, not from inside it, with your folder's name in place of
`your-theme`:

```bash
claude plugin validate ./your-theme
```

Then run the same check CI runs on your theme. Clone the registry next to your theme, not inside it:

```bash
git clone https://github.com/getmote/backdrop.git backdrop-registry
```

```bash
node backdrop-registry/scripts/check-themes.mjs --dir ./your-theme
```

It needs Node 22 or later, git, and the `claude` CLI on your PATH. It checks the folder as a community theme: `ok`
means it is the template with only its values filled in, and the draw-only scan, `claude plugin validate` and the
preview check pass. When it is not, it names the first line that differs. `--as <login>` checks it the way CI will
for an entry under that login (a maintainer's gets the draw-only scan only). Claude Code writes type files into `.claude-plugin/types/`
once it has loaded your folder; the check skips that folder and `node_modules/` while git ignores them, so keep both
in your `.gitignore` (the template does). CI also checks that `plugin.json` names the plugin by your theme id.

## Open the pull request

Push your theme to a **public** GitHub repo. A repo made with Use this template is already on GitHub: commit and
push your changes to it. Copy the full commit id you want published (`git rev-parse HEAD`). The
commit must be on a branch or tag of that repo.

Then add one file here, `themes/<your GitHub login>/<theme-id>.json`:

```json
{
  "repo": "you/night-train",
  "sha": "4f2c9a1e0b7d3c58a6e91f04d2b8c7a3e5f60192",
  "name": "Night Train",
  "command": "/night-train"
}
```

| Key | Rule |
| --- | --- |
| `repo` | `owner/name` of the public GitHub repo. |
| `sha` | The full 40-character commit id, lowercase. |
| `name` | What people see, 1 to 40 characters. |
| `command` | `/` and the theme id, matching the file name. |

The file name and the `command` must match the `name` in your `plugin.json` and the command your module answers.

**On the GitHub website:** open [themes/](https://github.com/getmote/backdrop/tree/main/themes), choose
Add file, then Create new file, and name it `<your login>/<theme-id>.json`. GitHub makes a fork for you and offers to
open a pull request.

**With git:** fork this repo, add the file on a new branch, push, and open a pull request.

Optional, in the same pull request or another: `makers/<your login>.json` with
`{ "name": "...", "line": "...", "site": "https://..." }` (all optional) to say a line about yourself. Without it,
your public GitHub profile is used.

A pull request may only add or change files under your own login, in `themes/`, `motes/` and `makers/`. Every
other file belongs to the maintainers.

## What review means

Review is two things: the rules, checked by CI on every pull request, and the maintainers' decision to merge.

**CI** runs on every pull request. It checks:

- that every changed file is under your own login, and is laid out as above;
- the entry: its keys, the id not taken by someone else and not reserved (by Backdrop or by Claude Code), the
  command matching the file name;
- your repo at the pinned commit: it is public, the commit is on a branch or tag, `plugin.json` names the plugin by
  the theme id, it is [the template](#community-themes-are-the-template) with only its values filled in, the
  draw-only scan passes, `claude plugin validate` passes, and `preview.png` is a 16:10 PNG of at
  most 1 MB.

The `gate` check starts as soon as you open the pull request and is the one that decides. It runs `main`'s own
checks, never code from your pull request ([how CI works](ci.md)). The `tests` check may wait for a maintainer to
approve the run the first time.

**Maintainers** decide what merges. They may look at the rendered preview (that it matches the theme, that chat
text reads well over it, that it fits Backdrop) and reply with what to change.

Review does not promise that someone reads every line of your code. The rules are what CI enforces. Anyone who wants
to be sure can read a theme's source before installing it: it is public and pinned to the commit that passed.

## After merge

A bot rebuilds `index.json` and `.claude-plugin/marketplace.json` on `main`. Your theme becomes a marketplace entry
pinned to your commit:

```json
{
  "name": "night-train",
  "source": { "source": "url", "url": "https://github.com/you/night-train.git", "sha": "4f2c9a1e..." },
  "description": "Night Train by you"
}
```

People install it with:

```
/plugin marketplace add getmote/backdrop
/plugin install night-train@backdrop
```

or, on Claude Code 2.1.275 or later, in one line:

```
/plugin install night-train --marketplace getmote/backdrop
```

and turn it on with `/night-train`. Claude Code installs your repo at the pinned commit. New commits in your repo
reach nobody until you update the entry.

`index.json` lists your theme with its name, your login, the install command and a link to `preview.png` at the
pinned commit, plus your public GitHub name, avatar and bio (or your `makers/` file).

## Update or remove a theme

- **Update:** push the new version to your repo, bump `version` in `plugin.json`, and open a pull request that
  changes `sha` (and `name`, if it changed) in your entry. The same checks run on the new commit. After merge, people get it
  once they update the marketplace (`/plugin marketplace update backdrop`) and then the plugin
  (`claude plugin update <theme-id>@backdrop`, or from the `/plugin` menu).
- **Rename the id:** add the new entry file and delete the old one in one pull request. People who installed the
  old id keep it until they uninstall it.
- **Remove:** open a pull request that deletes your entry file. You can also make the repo private or delete it,
  but then installs fail rather than disappear, so delete the entry first.

Questions or something unclear here: open an issue on this repo.
