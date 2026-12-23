# Pages for backdrop.dev

Copy for the three pages that `plugins/backdrops/.claude-plugin/plugin.json` links to. They must be live before the
directory submission: a reviewer opens them. Nothing here is deployed.

## Where the addresses live

| Constant | Address now | Used in |
| --- | --- | --- |
| `DOCS_URL` | https://backdrop.dev/docs | plugin.json `documentationUrl` |
| `SUPPORT_URL` | https://backdrop.dev/support | plugin.json `supportUrl`, plugins/backdrops/README.md (Support) |
| `PRIVACY_URL` | https://backdrop.dev/privacy | plugin.json `privacyPolicyUrl`, plugins/backdrops/README.md (Support) |
| `HOME_URL` | https://backdrop.dev | plugin.json `homepage` and `author.url` |
| `CONTACT` | admin@backdrop.dev | plugin.json `author.email`, plugins/backdrops/README.md, SECURITY.md |

To move the pages to hash routes (`https://backdrop.dev/#/privacy` and so on), change those two files and nothing
else:

```
sed -i 's#https://backdrop.dev/\(docs\|support\|privacy\)#https://backdrop.dev/\#/\1#g' plugins/backdrops/.claude-plugin/plugin.json plugins/backdrops/README.md
```

Then run `claude plugin validate plugins/backdrops --profile directory --strict` again. The directory's docs don't say
whether a URL with a `#` fragment is accepted for these fields; real paths are the safer choice. On a static Vercel
site, real paths need either a file per page (`docs/index.html`, ...) or a rewrite to `index.html` in `vercel.json`.

---

## /privacy

**Privacy**

Last updated 8 December 2026.

Backdrop is made by BasaltLabs. This page covers the Backdrops plugin for Claude Code, the Mote desktop app and this
website.

**The Backdrops plugin**

The plugin draws an animated scene behind the Claude Desktop session window. To remember which theme you picked, it
writes to its own store on your computer, which Claude Code keeps for each plugin:

- for each project you set a theme in: the theme's name, under a 16-character fingerprint of the project's folder
  path. The path itself is not kept. (Version 0.4.0 kept the path; the plugin moves such an entry to the fingerprint
  the first time it reads it.)
- for each session where you add `session` to the command, to set or clear a theme for that session only: the
  session's id and the theme's name, or that the session has none. It keeps up to 200 such sessions and deletes the oldest as new ones are written.
- for each short code you use: the background itself with its title, its maker's GitHub name and its glass settings,
  about 3 MB at most, and the day it last checked for codes taken down.

That is all it keeps. It reads no files and sees nothing of your conversations. The built-in themes work offline and
send nothing.

When you run `/backdrop` with a short code, the plugin downloads that background from api.backdrop.dev. The request
holds the code and nothing about you or your project. While you keep a downloaded background, the plugin also asks,
at most once a day, for the list of codes that were taken down; it doesn't say which ones you have. Cloudflare,
which runs that service, sees your IP address, as with any web request. We don't store it.

`/backdrop off` in a project deletes that project's entry and the current session's. Entries for other sessions stay
until newer ones take their place.

**This website**

The site has no analytics and no ads, and most of it works without an account. Studio, the live view and Mote keep
your drafts and choices in your browser's own storage on your device; we never see them, unless you post one. Clearing the site's
data in your browser removes them.

**Signing in**

Signing in is optional and uses GitHub. We ask GitHub for your public profile only, and we never keep your email or
your GitHub token.

What we keep about you:

- **From GitHub.** Your numeric GitHub id, your login and when your GitHub account was made, refreshed each time you
  sign in. Your name and bio start from GitHub.
- **From you.** Your name, bio and link as you set them, whether your avatar is the generated one or your GitHub
  photo, and the number behind a shuffled avatar.
- **About the account.** When you joined, the day you last signed in, and whether the account is a member or a
  maintainer, and active or banned.
- **Sessions.** One cookie for each browser you sign in on. We store only a keyed hash of it, with when it was made,
  last used and ends. Sessions renew once a day while you use the site and end 30 days after the last renewal.
- **Posts.** For each background you post: its recipe (the layers, their settings, the colours and the glass), the
  title, tags, whether it's finished or unlisted, its short code, the scene made from it, when you posted and last changed it, and its earlier recipes. Anyone can see a post, under your GitHub name, until you delete it. An unlisted post stays out of the Gallery and off your profile, but anyone with its link or code can see it. When you delete a post, its code stops working for anyone new; people who already used it keep the copy on their computer.
- **Reports.** When you report a post: which post, your account, the reason you pick, an optional note and when.
- **Daily counts.** How many posts, edits and reports you made each day, to limit spam. Deleted after two days.

Your profile page, backdrop.dev/u/ followed by your login, shows your name, login, bio, link, avatar, when you
joined and your posts, to anyone. If you choose your GitHub photo, it loads from GitHub when someone views your profile.

We don't store IP addresses. To stop abuse, Cloudflare counts requests from each network address, a minute at a time.

To sign out, use the menu under your avatar. Settings has Sign out everywhere, which ends every session on every
browser. Delete account in Settings removes your profile, posts and sessions at once; it can't be undone. If an account was
ever banned, we keep its GitHub id after deletion so the ban holds.

**Who else sees your visit**

Vercel hosts the site and keeps standard request logs (IP address, browser, the page asked for). Cloudflare runs the
sign-in service at api.backdrop.dev and the database behind it; its request logs are turned off. The typefaces come
from backdrop.dev itself. Community theme previews and GitHub photos load from GitHub, which sees your IP address
then. Links to GitHub take you to GitHub, under its own privacy policy. Before you post, Cloudflare Turnstile checks
that a person is posting; Cloudflare sees your visit to the Post panel then. The Gallery's posts and profiles load from
api.backdrop.dev.

**Mote**

Mote runs on your PC and never sends anything anywhere. It has no account, no analytics and no
network code.

What it keeps, all on your PC:

- **Session status.** When Claude Code starts a session, gets a prompt, uses a tool, waits for
  you, finishes or stops, Mote's hook writes one small file for that session in
  `%USERPROFILE%\.backdrop\sessions`. It holds three things: the state (such as busy or waiting),
  the session's id and the time. Your prompts, Claude's replies, file names, commands and
  everything else Claude Code passes to the hook are read past and thrown away. The file is
  deleted when the session ends, and any left over are deleted after a day.
- **Settings.** Your character, Mote's position, and the lock and click-through options, in
  `%USERPROFILE%\.backdrop\buddy-config.json`.
- **Connection.** When you choose Connect to Claude Code, Mote registers its plugin with Claude
  Code using Claude Code's own `claude plugin` commands, and notes that it did so. The portable
  version also puts its hook there, in `%USERPROFILE%\.backdrop`.
- **Start with Windows**, if you turn it on: a Windows startup entry for Mote.

To remove it all, uninstall Mote (or delete `Mote.exe`), then delete `%USERPROFILE%\.backdrop`.
To disconnect it from Claude Code, run `claude plugin uninstall backdrop-buddy@backdrop-buddy-local`.

**Children**

Backdrop is a tool for developers and is not aimed at children.

**Changes and contact**

If this changes, we update this page and the date at the top. Questions: admin@backdrop.dev.

---

## /support

**Support**

Something not working, or an idea? Write to admin@backdrop.dev, or open an issue at
https://github.com/getmote/backdrop/issues. We read both.

Found a security problem? Report it privately to admin@backdrop.dev rather than in a public issue.

**Common questions**

- *I ran `/backdrop still-pond` and nothing changed.* Send a message in the session. A new session shows no theme
  until a message has been sent.
- *Nothing shows in my terminal.* Expected. Backdrops draw in the Code tab of Claude Desktop only.
- *The scene doesn't move.* Reduced motion is probably on in your system settings. The scenes hold still then.
- *I changed the theme, but another open session of the same project still shows the old one.* It picks up the change
  the next time it starts.
- *Windows says "Windows protected your PC" when I open Mote.* Mote isn't code-signed yet, so Windows warns on first
  run. Click More info, then Run anyway. For anything else with Mote, write to admin@backdrop.dev and tell us your
  Windows version.
- *How do I remove it?* `/backdrop off` clears the theme for the project. To remove the plugin, run
  `/plugin uninstall backdrops@backdrop`.
- *Do I need an account?* No. The plugin, Studio and Mote work without one. Sign in with GitHub only if you want a
  profile on backdrop.dev.
- *How do I sign out of every browser?* In Settings, choose Sign out everywhere. It ends every session on every
  browser you used.
- *How do I delete my account?* In Settings, under Delete account, type your login and confirm. Your profile, posts
  and sessions are gone at once. It can't be undone.

When you write, tell us your operating system, your Claude Desktop version and the theme you picked.

---

## /docs

**Backdrops**

Animated themes for Claude Desktop, by BasaltLabs. Each theme is a quiet animated scene that moves slowly
behind the session window while you work.

**Install**

From Anthropic's plugin directory, once listed, or from our marketplace in Claude Code:

```
/plugin marketplace add getmote/backdrop
/plugin install backdrops@backdrop
```

Installing changes nothing until you pick a theme.

**Use it**

| Command | What it does |
| --- | --- |
| `/backdrop <name>` | Applies a theme to this project. Later sessions of the project start with it. |
| `/backdrop <name> session` | Applies it to this session only. |
| `/backdrop <code>` | Applies a background shared on backdrop.dev, by its six-character code or its link. It downloads once, then works offline. |
| `/backdrop list` | Names the themes, the codes you have used and the one that is on. `/backdrop` alone does the same. |
| `/backdrop off` | Clears the project's theme. `/backdrop off session` clears it for this session only. |

Names and codes ignore case.

**Themes**

| Theme | Command | Also answers to |
| --- | --- | --- |
| Still Pond | `/backdrop still-pond` | `pond`, `koi` |
| Coastal | `/backdrop coastal` | `coast` |
| Pine Hollow | `/backdrop pine-hollow` | `pine`, `snow`, `winter` |
| Dusk Crescent | `/backdrop dusk-crescent` | `dusk`, `crescent`, `moon` |
| Fall Fox | `/backdrop fall-fox` | `fox`, `fall`, `autumn` |
| Blossom Dawn | `/backdrop blossom-dawn` | `spring`, `blossom`, `rabbit` |
| Firefly Meadow | `/backdrop firefly-meadow` | `summer`, `fireflies`, `meadow` |

**Make your own**

Make a background in Studio, sign in with GitHub and press Post. A finished post goes in the Gallery and gets a short
code, like `/backdrop 7KQ2X4`, that works for anyone with the plugin. Choose Unlisted to get a code without
showing it in the Gallery or on your profile.

The code works within seconds of posting. Other people see it on your post after a quick check, usually within a
couple of hours. If you change the picture later, the post gets a new code and the old one keeps working.

**Where it shows**

Backdrops is a Claude Code mod. The scene draws behind the session window in the Code tab of Claude Desktop, under
frosted glass, once a message has been sent in the session. The terminal, claude.ai chat and Cowork draw no backdrop.
With reduced motion on, the scenes hold still.

**What it does**

It registers one command, `/backdrop`, sets the backdrop and draws the scene you chose. Each scene is an SVG that moves
by its own CSS: it runs no scripts, loads nothing and reads no files. The plugin goes online only for short codes. What it keeps is on the
[privacy page](https://backdrop.dev/privacy).

**Your account**

The plugin needs no account. Signing in to backdrop.dev with GitHub is optional: it gives you a profile and lets you post.
What that keeps is on the [privacy page](https://backdrop.dev/privacy).

**Source**

MIT licensed, at https://github.com/getmote/backdrop in `plugins/backdrops`. Help:
[support](https://backdrop.dev/support).
