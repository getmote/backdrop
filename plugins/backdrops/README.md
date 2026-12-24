# Backdrops

Put a living scene behind your Claude Desktop sessions. Two koi circle under lily pads, a fox sleeps while leaves drift
down, fireflies come out over a meadow. It is all animated pixel art, slow and quiet, and frosted glass keeps your text
easy to read on top.

![Still Pond: two koi circling under lily pads.](previews/still-pond.png)

## Get started

Installing changes nothing until you pick a scene. In a Code session in Claude Desktop, type:

```
/backdrop still-pond
```

Then send a message, and the scene appears. It stays with this project, so your next session here opens with it.

## The scenes

<!-- themes -->
| Scene | What you see | Command |
| --- | --- | --- |
| Still Pond | Two koi circling under lily pads. | `/backdrop still-pond`, or `pond`, `koi` |
| Coastal | Light rays, kelp and rising bubbles under the sea. | `/backdrop coastal`, or `coast` |
| Pine Hollow | Arctic foxes in a snowy pine wood at blue hour, a shooting star now and then. | `/backdrop pine-hollow`, or `pine`, `snow`, `winter` |
| Dusk Crescent | Pink clouds in a purple sky deepening to blue, stars and a thin crescent moon. | `/backdrop dusk-crescent`, or `dusk`, `crescent`, `moon` |
| Fall Fox | A red fox asleep in a beech wood at golden hour, leaves drifting down. | `/backdrop fall-fox`, or `fox`, `fall`, `autumn` |
| Blossom Dawn | A rabbit under apple blossom at dawn, petals drifting down. | `/backdrop blossom-dawn`, or `spring`, `blossom`, `rabbit` |
| Firefly Meadow | Fireflies over a meadow at dusk, a deer grazing. | `/backdrop firefly-meadow`, or `summer`, `fireflies`, `meadow` |
<!-- /themes -->

![Fall Fox: a red fox asleep in a beech wood at golden hour.](previews/fall-fox.png)

## Use one from the community

People make their own backgrounds in Backdrop Studio, free in the browser at https://backdrop.dev/studio, and share them
in the gallery at https://backdrop.dev/gallery. Each finished one has a six-character code:

```
/backdrop 7KQ2X4
```

A link to it from backdrop.dev works too. You can make and share your own the same way.

## Commands

| Command | What it does |
| --- | --- |
| `/backdrop <name>` | Uses that scene for this project, now and in later sessions. |
| `/backdrop <code>` | Uses a shared background, for this project. |
| `/backdrop <name> session` | Uses it for this session only. Works with a code too. |
| `/backdrop list` | Names every scene, the codes you have used and which one is on. |
| `/backdrop off` | Turns it off for this project. |
| `/backdrop off session` | Turns it off for this session only. |

Capital letters don't matter.

## Where it shows

In the Code tab of Claude Desktop, behind the whole session window. The terminal, claude.ai chat and Cowork don't draw
backdrops. If reduced motion is on in your system settings, the scene holds still.

## Install from our marketplace

You can also install it in Claude Code from our own marketplace:

```
/plugin marketplace add getmote/backdrop
/plugin install backdrops@backdrop
```

## What it sends

Nothing, unless you use a code. The built-in scenes come with the plugin and work offline.

When you run `/backdrop <code>`, the plugin downloads that one background from
`https://api.backdrop.dev/v1/scenes/`. That is the only host the plugin contacts. The request holds the code and nothing
about you: no account, no cookie, no project name, no session id. Like any web request, it shows our host, Cloudflare,
your IP address. The background is then kept on your computer, so using it again asks nobody.

While you keep a downloaded background, the plugin also asks that address, at most once a day when a session starts,
for the list of codes that were taken down, and drops any you hold. It asks for the whole list, so the request does not
say which codes you have.

A downloaded background is a picture, not code. It must pass the same check as every theme in this marketplace (no
scripts, no handlers, nothing loaded from outside) when it arrives and again before it is drawn in a new session. If
your organization blocks web requests from plugins, codes say so and the built-in scenes keep working.

Every other call goes to Claude Code on your own computer, and each is listed under
[Calls it makes](#calls-it-makes). Each scene is an SVG that moves by its own CSS: it runs no scripts and loads nothing.

The session id never leaves your machine. The plugin reads it with `$.session.id` only to name an entry in its own local
store, `session:` followed by the id, and that entry is kept by Claude Code on your computer. The project's folder path
is read the same way, and only its fingerprint is stored. No other place receives either value.

## What it reads and keeps

It reads two things from Claude Code: the session's project folder and the session's id. It asks you for no value
and reads no files, settings, environment variables or credentials.

To remember your choice, it uses its own plugin store on your machine:

- for a project: the theme's name, under a 16-character fingerprint of the project's folder path. The path itself is
  not stored. Version 0.4.0 stored the path; such an entry is moved to the fingerprint the first time it is read.
- for a session where you add `session` to the command: the theme's name, or that the session has none, under the
  session's id. Up to 200 sessions, the oldest deleted first.
- for a code you used: the background itself with its title, its maker's GitHub name and its glass settings. About 3 MB
  at most, the oldest dropped first and those your projects use last. With it, the day of the last check for codes
  taken down.

`/backdrop off` deletes the project's entry and the current session's.

## Hooks

Its hooks module, `hooks/register.tsx`, answers three events and nothing else:

- `session.start`: when a session starts, registers the `/backdrop` command and, if this project or session has a
  saved theme, sets that backdrop. It then hands the start on unchanged: it never alters or stops a session.
- `command.run`, for the `backdrop` command only: handles `/backdrop <name>`, `list` and `off`, sets or clears the
  backdrop and saves the choice. It never sees, runs or changes any other command.
  What it downloads for a code is only ever drawn as a picture: nothing from the network is run, and the plugin runs no
  shell command, tool or agent.
- `ui.render`, for the `Backdrop` component only: when Claude Desktop asks this plugin for its backdrop, returns the
  scene's SVG. The request comes from Claude Desktop itself, not from another plugin, and the hook draws only when
  the request names this plugin (`backdrops`); any other request is passed on untouched. It never sees or changes
  any other part of the window.

## Calls it makes

| Call | What it does |
| --- | --- |
| `$.command.register` | Adds the `/backdrop` command. |
| `$.theme.set`, `$.theme.clear` | Set or clear this session's backdrop: the scene's name and its frosted-glass settings. |
| `$.ui.resolve` | Gets the `Svg` element Claude Desktop draws the scene with. |
| `$.session.root` | The session's project folder, used only to make the project's fingerprint. |
| `$.session.id` | The session's id, which a session-only choice is kept under. |
| `$.store.get`, `set`, `delete`, `keys` | The plugin's own local store, described above. |
| `$.http.fetch` | Downloads a background by its code, or the list of codes taken down. Only from `https://api.backdrop.dev/v1/scenes/`. |
| `$.clock.now`, `$.clock.sleep` | The day, so the check runs at most once a day; and an 8 second limit on a download. |
| `$.ui.log` | Writes to Claude Code's debug log if the command can't be registered or a theme can't be set at start. |

No other plugin is involved, and it calls none.

## Troubleshooting

- No backdrop after `/backdrop <name>`: send a message in the session; a new session shows no scene until then.
- Nothing in the terminal: expected, only Claude Desktop draws backdrops.
- The scene doesn't move: check whether reduced motion is on in your system settings.
- Other open sessions of the project pick up a change when they next start.

## Support

Help and bug reports: https://backdrop.dev/support, admin@backdrop.dev, or an issue at
https://github.com/getmote/backdrop/issues. Report security problems privately to admin@backdrop.dev.
Privacy: https://backdrop.dev/privacy.

MIT licensed. Made by BasaltLabs.
