<p align="center">
  <img src="docs/readme/banner.png" width="100%" alt="The Backdrop wordmark in white dots with a lime cursor, over a row of scenes from our themes.">
</p>

<p align="center">
  Animated themes for Claude Desktop.
  <br>
  <a href="#install">Install</a> &nbsp;·&nbsp; <a href="#the-themes">The themes</a> &nbsp;·&nbsp; <a href="#make-one">Make one</a> &nbsp;·&nbsp; <a href="https://backdrop.dev">backdrop.dev</a>
</p>

<br>

We spend long sessions in Claude Desktop, and the space behind the chat is usually a flat colour. Backdrop puts a
slow, quiet picture there instead: two koi turning under lily pads, or a red fox asleep in a beech wood while the
leaves come down. It moves just enough to notice when you look up from the work.

We are BasaltLabs, a small studio, and we draw our scenes in house. Fall Fox, below, is laid down cell by cell in
ordered dither on a 4 pixel grid and steps along on a 12 frame a second clock. Each scene in the Backdrops plugin is
a single SVG that moves by its own CSS. It runs no scripts and reads nothing from your machine.

<p align="center">
  <img src="docs/readme/fall-fox-loop.gif" width="480" alt="Fall Fox, close up: a red fox curled asleep on the leaves, breathing slowly, an ear flicking.">
  <br>
  <sub>Fall Fox, close up. The fox breathes, flicks an ear now and then and stirs the tip of its tail.</sub>
</p>

## Install

In Claude Code:

```
/plugin marketplace add getmote/backdrop
/plugin install backdrops@backdrop
/backdrop still-pond
```

Installing changes nothing until you pick a theme. The scene shows behind the session window in Claude Desktop, under
frosted glass, once a message has been sent in the session. The terminal draws no backdrop.

| Command | What it does |
| --- | --- |
| `/backdrop <name>` | Sets a theme for this project and its later sessions. |
| `/backdrop <name> session` | Sets it for this session only. |
| `/backdrop list` | Names the themes and the one that is on. |
| `/backdrop off` | Clears the theme. Add `session` for this session only. |

A name can be the id, the title or a short alias such as `koi`, `fox` or `moon`. With reduced motion on in your
system settings, the scenes hold still.

## The themes

<!-- gallery -->
<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/readme/still-pond.png" width="100%" alt="Still Pond: two koi circling under lily pads.">
      <br><b>Still Pond</b>
      <br>Two koi circling under lily pads.
      <br><code>/backdrop still-pond</code>
    </td>
    <td width="50%" valign="top">
      <img src="docs/readme/coastal.png" width="100%" alt="Coastal: light rays, kelp and rising bubbles under the sea.">
      <br><b>Coastal</b>
      <br>Light rays, kelp and rising bubbles under the sea.
      <br><code>/backdrop coastal</code>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/readme/pine-hollow.png" width="100%" alt="Pine Hollow: arctic foxes in a snowy pine wood at blue hour, a shooting star now and then.">
      <br><b>Pine Hollow</b>
      <br>Arctic foxes in a snowy pine wood at blue hour, a shooting star now and then.
      <br><code>/backdrop pine-hollow</code>
    </td>
    <td width="50%" valign="top">
      <img src="docs/readme/dusk-crescent.png" width="100%" alt="Dusk Crescent: pink clouds in a purple sky deepening to blue, stars and a thin crescent moon.">
      <br><b>Dusk Crescent</b>
      <br>Pink clouds in a purple sky deepening to blue, stars and a thin crescent moon.
      <br><code>/backdrop dusk-crescent</code>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/readme/fall-fox.png" width="100%" alt="Fall Fox: a red fox asleep in a beech wood at golden hour, leaves drifting down.">
      <br><b>Fall Fox</b>
      <br>A red fox asleep in a beech wood at golden hour, leaves drifting down.
      <br><code>/backdrop fall-fox</code>
    </td>
    <td width="50%" valign="top">
      <img src="docs/readme/blossom-dawn.png" width="100%" alt="Blossom Dawn: a rabbit under apple blossom at dawn, petals drifting down.">
      <br><b>Blossom Dawn</b>
      <br>A rabbit under apple blossom at dawn, petals drifting down.
      <br><code>/backdrop blossom-dawn</code>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/readme/firefly-meadow.png" width="100%" alt="Firefly Meadow: fireflies over a meadow at dusk, a deer grazing.">
      <br><b>Firefly Meadow</b>
      <br>Fireflies over a meadow at dusk, a deer grazing.
      <br><code>/backdrop firefly-meadow</code>
    </td>
    <td width="50%" valign="top">
      <br><b>Yours</b>
      <br>Draw a scene, ship it from your own repo and add it here with one small file.
      <br><a href="#make-one">Make one</a>
    </td>
  </tr>
</table>
<!-- /gallery -->

Themes from other makers install from the same marketplace and bring their own command:

```
/plugin install <theme-id>@backdrop
/<theme-id>
```

`/<theme-id> off` clears it.

## Make one

<p align="center">
  <img src="docs/readme/blossom-dawn-loop.gif" width="480" alt="Blossom Dawn, close up: a brown rabbit sits by a tuft of grass, breathing, twitching an ear and dipping to nibble, as petals fall.">
</p>

This repo is where Backdrop's community work is published: themes, and Motes, small pixel companions. Everything
arrives by pull request, under your own GitHub login.

- **A theme** is a Claude Code plugin in your own public repo. Start from the
  [theme template](https://github.com/getmote/backdrop-theme-template), which already passes every check, and
  follow [Creating a theme](docs/creating-a-theme.md). To publish it, add `themes/<login>/<theme-id>.json`: a
  pointer to your repo, pinned to one commit.
- **A Mote** is pictures only: square frames for each mood. Make one in Studio on [backdrop.dev](https://backdrop.dev)
  or by hand from [the format](spec/mote-format.md), then add `motes/<login>/<name>.mote`.

[CONTRIBUTING.md](CONTRIBUTING.md) has the steps and the rules for every pull request.

**What a theme may do.** Themes run inside Claude Code with the permissions of whoever installs them, so a Backdrop
theme only draws. That is checked in review: a community theme must be
[the template's code](docs/creating-a-theme.md#community-themes-are-the-template) with only its scene, name and glass
filled in, CI scans every theme against the [draw-only rules](docs/creating-a-theme.md#the-rules) and fails the pull
request on any finding, and merging is the maintainers' call. A theme's source is public and pinned to the commit that passed, so you can read it before you
install it.

<details>
<summary><b>How the repo is laid out</b></summary>
<br>

- `themes/<login>/<theme-id>.json`: a pointer to a theme in its maker's own repo, pinned to one commit.
- `motes/<login>/<name>.mote`: a Mote. See [the format](spec/mote-format.md).
- `makers/<login>.json`: optional, a line about you and your site.
- `plugins/backdrops/`: our own themes, the Backdrops plugin. Maintainers only.
- `index.json` and `.claude-plugin/marketplace.json`: written by a bot after each merge. Leave them alone.

A pull request may only change files under its author's login.

</details>

<details>
<summary><b>Check a file yourself</b></summary>
<br>

```
node scripts/validate-mote.mjs my.mote
node scripts/check-themes.mjs --dir path/to/your-theme
```

Both need Node 22 or later and nothing installed. The theme check also needs git and the Claude Code CLI. `npm test`
runs this repo's own tests, on Node 22.18 or later. The pictures in this README come from the real scenes: `node tools/render-readme.mjs`.

</details>

## Licence

This repo is MIT licensed: [LICENSE](LICENSE). So are the Backdrops plugin and its scenes:
[plugins/backdrops/LICENSE](plugins/backdrops/LICENSE). Each community theme lives in its maker's repo, under the
licence it gives there.

<br>

<p align="center"><sub>Made by BasaltLabs &nbsp;·&nbsp; <a href="https://backdrop.dev">backdrop.dev</a></sub></p>
