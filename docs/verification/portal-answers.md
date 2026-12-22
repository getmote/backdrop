# Draft answers for the developer portal

For claude.ai/directory/manage, Submit new, Plugin bundle. Not sent. Field names follow the docs; the live portal may
word them differently, so read each question there before pasting.

## Source

- Repository: `getmote/backdrop`
- Plugin path: `plugins/backdrops`
- Branch or tag: `main` (or a release tag such as `backdrops--v0.4.0` made with `claude plugin tag --dry-run` first;
  a tag stays on its commit until moved, which gives tighter control over what the directory picks up)

## Listing details

Read from `plugin.json` and the README, so nothing is typed here. To change anything, edit those files and Validate
again. Both were prepared on `directory-prep` (0.4.0).

## Data handling

**Does the plugin read or store personal data?**
No. It stores nothing on any server. On the user's own machine, in the plugin's local store, it keeps the name of
the theme chosen for each project, under a 16-character fingerprint of the project's folder path (from 0.4.1; the
path itself is not stored), and for sessions where the user adds `session` to the command, under the session id, up
to 200. It reads the session's project folder (only to make the fingerprint) and session id, and nothing else: no
files, no conversation content, no environment, no credentials.

**Does it send data to services other than its declared connectors?**
Only when the user runs `/backdrop <code>`: the plugin downloads that background from
`https://api.backdrop.dev/v1/scenes/` (BasaltLabs, on Cloudflare). The request holds the code and no account, cookie,
project or session. While a downloaded background is kept, it also asks that address at most once a day for the list of
codes taken down. The built-in themes make no request. A download is a picture (SVG), checked for scripts, handlers and
outside links before it is kept or drawn. `claude plugin validate` lists `$.http` and no `$.fs`, `$.process` or `$.env`.

**How long does it keep data?**
A project's entry stays until the user runs `/backdrop off` in that project, which also deletes the current
session's entry. A session gets an entry only when the user adds `session` to the command (a theme, or none for that
session). Session entries are capped at the 200 most recent; older ones are deleted when a new one is written. Whether
uninstalling the plugin deletes its store is not confirmed; don't claim it.

**Is it intended for people under 18?**
No. It is a general-audience developer tool, not aimed at children.

## Compliance

- Contact email: `admin@backdrop.dev` (BasaltLabs, Proton mail). Check it receives mail before submitting.
- Four acknowledgements: their text is only shown in the portal. Read each against the Software Directory Terms and
  Policy before ticking. The Terms include an indemnity for Anthropic, a licence for Anthropic to display our name,
  logos and descriptions, and a duty to keep a channel for security reports.

## Use cases (Software Directory Policy 3.E: at least three working examples)

Backdrops is driven by one command, not by prompts to Claude, so the examples are commands with what the user sees.

1. **Set a theme for a project.** In a Claude Desktop Code tab session, run `/backdrop still-pond`, then send any
   message. Two koi circle under lily pads behind the session window, and later sessions of the same project start
   with Still Pond.
2. **Try a theme in one session only.** Run `/backdrop fall-fox session`. This session shows the fox in the beech
   wood; the project's saved theme is untouched and other sessions are unaffected.
3. **See the themes and clear one.** Run `/backdrop list` to name all seven themes and the one that is on, then
   `/backdrop off` to clear the project's theme. The window returns to its normal background.

Testing account (Policy 3.D): not applicable. There is no account, server or sample data; installing the plugin is
all a reviewer needs. Needs Claude Desktop with mods (Claude Code 2.1.286 or later in the Code tab).

## Review and submit

- How new versions reach the directory: GitHub push webhook (needs admin on the repo to set up), or Scheduled check
  only. Either way the directory also checks on a schedule.
- Auto-publish passing versions: director call. Off keeps a human click on every release; on means a passing version
  goes live by itself once the reviewer allows it.

## Organization Verified request

Now required: Validate blocks mods and code files from organizations that aren't Verified. The request text, the
steps and what we know about proving backdrop.dev are in `request-verified.md`.

## Contacts if stuck

- Plugin submissions: the plugin's menu in the portal, Get help or Contact Anthropic; or directory@anthropic.com
  (replies can be slow).
- If another organization already holds the repo and folder: directory@anthropic.com.
