# Contributing

This repo is where Backdrop's community work is published. You can add three kinds of file, each under your own
GitHub login:

| What | Where | How to make it |
| --- | --- | --- |
| A theme | `themes/<login>/<theme-id>.json`, a pointer to your theme's own repo at one commit | [Creating a theme](docs/creating-a-theme.md), starting from the [template](https://github.com/getmote/backdrop-theme-template) |
| A Mote | `motes/<login>/<name>.mote`, a small pixel companion, pictures only | [The Mote format](spec/mote-format.md), or make one in Backdrop's Studio |
| A line about you | `makers/<login>.json`, optional: `name`, `line`, `site` | By hand |

## How it goes

1. Fork this repo and add your file, or use Add file on GitHub, which forks for you.
2. Open a pull request. Fill in the checklist in its description.
3. CI checks it. The `gate` check starts right away and decides whether it can merge. The `tests` check may wait
   for a maintainer to approve the run.
4. Maintainers decide what merges, and may reply with what to change.
5. Merged means published. A bot then updates `index.json` and `.claude-plugin/marketplace.json`.

## Rules for every pull request

- Change only files under your own login, in `themes/`, `motes/` and `makers/`, as plain files (no links). CI
  fails a pull request that touches anything else. The checks that decide are `main`'s own, never your branch's:
  see [CI](docs/ci.md).
- One theme, one Mote or your makers file per pull request is easiest to review.
- Your own work, or work you have the right to share. Pull requests are public.
- Leave `index.json` and `.claude-plugin/marketplace.json` alone: the bot writes them.

## Check before you open it

```bash
node scripts/validate-mote.mjs path/to/my.mote
```

```bash
node scripts/check-themes.mjs --dir path/to/your-theme
```

Both need Node 22 or later and nothing else installed. The theme check also needs git and the Claude Code CLI.
`npm test` runs this repo's own tests, on Node 22.18 or later.

## Themes and safety

Themes run inside Claude Code with the permissions of whoever installs them. A Backdrop theme only draws. A theme
from the community is [the template's code](docs/creating-a-theme.md#community-themes-are-the-template) with only its
scene, name and glass filled in; the rules are in [Creating a theme](docs/creating-a-theme.md#the-rules). CI checks
every pull request against both, and maintainers decide what merges. Anyone can read a theme's source at the pinned commit before installing it.

Questions: open an issue.
