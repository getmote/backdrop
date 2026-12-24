# Backdrops

Backdrops puts an animated background behind your chat in Claude Desktop. Choose one from an open gallery that anyone can add to, or make your own in Backdrop Studio and share it. Both are free.

It works in the Code tab of Claude Desktop. Your text sits on frosted glass, so it stays easy to read.

![The Still Pond background: two koi circling under lily pads.](previews/still-pond.png)

## Use a background

1. Find one you like at https://backdrop.dev/gallery and copy its command. It looks like `/backdrop 7KQ2X4`.
2. Paste it into a session in the Code tab of Claude Desktop.
3. Send a message. The background appears.

Claude remembers your choice for the folder you are working in. To go back to the plain background, type `/backdrop off`.

## Make your own

Open https://backdrop.dev/studio in your browser. Stack animals, places, weather and light, change the colours, and watch it move as you go. You can also start from someone else's background and change it. When you post it, it gets its own command that anyone can use.

## Every background is checked

The gallery takes no file uploads and no code. A background is made in Studio, and our server turns it into a picture. The plugin checks that picture again before it is shown: no scripts, and nothing loaded from anywhere else.

## Built in

A few backgrounds by BasaltLabs come with the plugin, so you can start without visiting the gallery. They work offline.

<!-- themes -->
| Background | What it shows | What to type | Other names that work |
| --- | --- | --- | --- |
| Still Pond | Two koi circling under lily pads. | `/backdrop still-pond` | `pond`, `koi` |
| Coastal | Light rays, kelp and rising bubbles under the sea. | `/backdrop coastal` | `coast` |
| Pine Hollow | Arctic foxes in a snowy pine wood at blue hour, a shooting star now and then. | `/backdrop pine-hollow` | `pine`, `snow`, `winter` |
| Dusk Crescent | Pink clouds in a purple sky deepening to blue, stars and a thin crescent moon. | `/backdrop dusk-crescent` | `dusk`, `crescent`, `moon` |
| Fall Fox | A red fox asleep in a beech wood at golden hour, leaves drifting down. | `/backdrop fall-fox` | `fox`, `fall`, `autumn` |
| Blossom Dawn | A rabbit under apple blossom at dawn, petals drifting down. | `/backdrop blossom-dawn` | `spring`, `blossom`, `rabbit` |
| Firefly Meadow | Fireflies over a meadow at dusk, a deer grazing. | `/backdrop firefly-meadow` | `summer`, `fireflies`, `meadow` |
<!-- /themes -->

![The Fall Fox background: a red fox asleep in the woods, leaves drifting down.](previews/fall-fox.png)

## All the commands

| Type this | What it does |
| --- | --- |
| `/backdrop <code>` | Sets a background from the gallery, for the folder you are working in. |
| `/backdrop <name>` | Sets a built-in background, for the folder you are working in. |
| `/backdrop <code> session` | Sets it for this session only. This works with a name too. |
| `/backdrop list` | Lists the backgrounds and shows which one is on. |
| `/backdrop off` | Goes back to the plain background. |
| `/backdrop off session` | Goes back to the plain background for this session only. |

## Good to know

- Backgrounds show only in the Code tab of Claude Desktop. The terminal, claude.ai and Cowork don't show them.
- Nothing changes when you install the plugin. A background appears only once you pick one.
- If reduced motion is on in your system settings, the background stays still.

## Install it from our own marketplace

You can also install Backdrops in Claude Code without Anthropic's directory:

```
/plugin marketplace add getmote/backdrop
/plugin install backdrops@backdrop
```

## What it sends

Nothing, unless you use a code. The built-in backgrounds come with the plugin and work offline.

When you run `/backdrop <code>`, the plugin downloads that one background from `https://api.backdrop.dev/v1/scenes/`. That is the only host the plugin contacts. The request holds the code and nothing about you: no account, no cookie, no project name, no session id. Like any web request, it shows our host, Cloudflare, your IP address. The background is then kept on your computer, so using it again asks nobody.

While you keep a downloaded background, the plugin also asks that address, at most once a day when a session starts, for the list of codes that were taken down, and drops any you hold. It asks for the whole list, so the request does not say which codes you have.

A downloaded background is a picture, not code. It must pass the same check as every background in our marketplace (no scripts, no handlers, nothing loaded from outside) when it arrives and again before it is drawn in a new session. If your organization blocks web requests from plugins, codes say so and the built-in backgrounds keep working.

Every other call goes to Claude Code on your own computer, and each is listed under [Calls it makes](#calls-it-makes). Each background is an SVG picture that moves by its own CSS: it runs no scripts and loads nothing.

The session id never leaves your machine. The plugin reads it with `$.session.id` only to name an entry in its own local store, `session:` followed by the id, and that entry is kept by Claude Code on your computer. The project's folder path is read the same way, and only its fingerprint is stored. No other place receives either value.

## What it reads and keeps

It reads two things from Claude Code: the session's project folder and the session's id. It asks you for no value and reads no files, settings, environment variables or credentials.

To remember your choice, it uses its own plugin store on your machine:

- for a project: the theme's name, under a 16-character fingerprint of the project's folder path. The path itself is not stored. Version 0.4.0 stored the path; such an entry is moved to the fingerprint the first time it is read.
- for a session where you add `session` to the command: the theme's name, or that the session has none, under the session's id. Up to 200 sessions, the oldest deleted first.
- for a code you used: the background itself with its title, its maker's GitHub name and its glass settings. About 3 MB at most, the oldest dropped first and those your projects use last. With it, the day of the last check for codes taken down.

`/backdrop off` deletes the project's entry and the current session's.

## Hooks

Its hooks module, `hooks/register.tsx`, answers three events and nothing else:

- `session.start`: when a session starts, registers the `/backdrop` command and, if this project or session has a saved theme, sets that backdrop. It then hands the start on unchanged: it never alters or stops a session.
- `command.run`, for the `backdrop` command only: handles `/backdrop <name>`, `list` and `off`, sets or clears the backdrop and saves the choice. It never sees, runs or changes any other command. What it downloads for a code is only ever drawn as a picture: nothing from the network is run, and the plugin runs no shell command, tool or agent.
- `ui.render`, for the `Backdrop` component only: when Claude Desktop asks this plugin for its backdrop, returns the scene's SVG. The request comes from Claude Desktop itself, not from another plugin, and the hook draws only when the request names this plugin (`backdrops`); any other request is passed on untouched. It never sees or changes any other part of the window.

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

- No background after `/backdrop <name>`: send a message in the session; a new session shows no background until then.
- Nothing in the terminal: expected, only Claude Desktop shows backgrounds.
- The background doesn't move: check whether reduced motion is on in your system settings.
- Other open sessions of the project pick up a change when they next start.

## Support

Help and bug reports: https://backdrop.dev/support, admin@backdrop.dev, or an issue at https://github.com/getmote/backdrop/issues. Report security problems privately to admin@backdrop.dev. Privacy: https://backdrop.dev/privacy.

MIT licensed. Made by BasaltLabs.
