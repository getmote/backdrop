# Getting Backdrops into Anthropic's plugin directory

Research notes, 2026-12-04. Nothing here has been submitted. The director approves every outward step.

## Status after the director's decisions (2026-12-04)

Decided: BasaltLabs submits from a BasaltLabs organization on claude.ai; the plugin is renamed `backdrops` (install
`/plugin install backdrops@backdrop`; the marketplace stays `backdrop` and the command stays `/backdrop <id>`); the
privacy, support and docs pages live on backdrop.dev; admin@backdrop.dev takes support and security reports.

Applied on the local branch `directory-prep` of this repo, version 0.4.0: the plugin moved to `plugins/backdrops`,
`plugin.json` carries the directory fields and the icon at `plugins/backdrops/icon.png`, the plugin README is a
self-contained listing, the marketplace has a `renames` entry from `backdrop` to `backdrops`, and `SECURITY.md` is at
the repo root. The earlier drafts for `plugin.json` and the plugin README were applied and removed. Page copy for
backdrop.dev is in `site-pages.md`; the pages are not live until the site is deployed.

The steps and gap list below are the original research; where they say `plugins/backdrop` or a pending choice, the
status above wins.

## Portal Validate, 2026-12-05 (main 5720e12)

"2 blocking issues to fix, plus 4 will be refused, 4 warnings". The CLI's `--profile directory --strict` passes and
reproduces none of them: it applies none of the directory's rules for hooks modules. What `directory-fixes` (0.4.1)
does about each:

| Portal finding | Change |
| --- | --- |
| Blocking: mods only from Verified organizations | None possible in code. Request verified: `request-verified.md`. |
| Blocking: scripts and restricted files only from Verified organizations | Same. |
| Refused: say what the mod sends and where, and what an unknown call does | README: What it sends (a short code, only when someone types one), and Calls it makes, one row per engine call. 0.4.3 dropped the unknown `$.ui.backdrop` call; 0.4.4 says the session id only names a local store entry. |
| Refused: ask for the value through `userConfig` instead of reading it from the machine | Project choices are kept under a fingerprint of the folder path, not the path; 0.4.0 entries move on first read. README says what it reads (project folder, session id) and that it asks for no value. If the portal still flags `$.session.root`, appeal: no user value fits a `userConfig`. |
| Refused: two more, text lost | Unknown. Rerun Validate and copy each finding with its file. |
| Warning: a field in `plugin.json` it doesn't know | Most likely `icon`: removed, see next row. If it persists, the per-file detail names the field. |
| Warning: move the icon to `.claude-plugin/icon.png` | Moved. The CLI's own rule finds `.claude-plugin/icon.png` without an `icon` field (square PNG or JPEG, 512 to 2048 px, under 2 MB; ours is 512 px, 26 KB). It can become the listing icon only once, at the first save or submit. |
| Warning: say what the hook does | README: Hooks, one line per event. |
| Warning: if the call comes from another plugin, name it | README: the `Backdrop` render request comes from Claude Desktop, the hook draws only for `backdrops`, no other plugin is involved. |

## Short answer

Backdrops can be listed. Anthropic's directory takes plugin bundles from any paid Claude plan through the developer
portal at claude.ai/directory/manage, and it accepts mods: "The directory lists a mod, which is code a plugin names
under `modules` in `hooks/hooks.json`, for Claude Code" (claude.com, Plugin feature support across platforms).

"Verified" is three different things, and only one can be asked for:

1. **The "Anthropic verified" line on a plugin's card** (claude.com/plugins). There is no application. The docs say:
   "There's no separate application for the Verified label or for where in the directory a listing is placed.
   Anthropic decides both during review." What the line means for plugins is not documented anywhere we found. The
   claude.com/plugins page shows it on third-party plugins too (Superpowers, Context7, GitHub, Supabase), and gives
   no definition.
2. **The Verified or Community label on MCP connectors.** Only for remote MCP servers. Not relevant to Backdrops.
3. **Verified status for the organization.** This is the one we can request: in the portal, Submissions, Help and
   appeals, Request verified. "A request needs a paid plan and a proven domain, and a person at Anthropic decides
   it." How a domain is proven is not documented; claude.ai's domain verification (a DNS TXT record under
   claude.ai/admin-settings/identity) is the likely route, which may need a Team or Enterprise plan. Unclear.

So the realistic plan: get Backdrops listed (every new listing is read by a person before it goes live), request
organization Verified for BasaltLabs with backdrop.dev as the domain, and let Anthropic decide on the card label.

Cost: none that the docs name beyond a paid Claude plan (Pro, Max, Ultra, Team or Enterprise). Free accounts can't
submit. Time: "Review time isn't fixed." No partner programme, no fee, no company or identity check is described for
plugins, apart from the GitHub push-access check and the domain proof for organization Verified.

## Steps in order

1. **Director decisions** (nothing else should start before these):
   - Which claude.ai organization submits. "The first organization to submit a given repository folder holds that
     listing, and the portal refuses a second organization's submission of the same one." On Pro, Max or Ultra it is
     the director's own account; on Team or Enterprise an Owner submits. Pick the one that should own Backdrops for
     good.
   - Which GitHub account is connected on claude.ai. It needs push (write) access to `getmote/backdrop`; admin
     access too if we want the push webhook for updates.
   - Whether to keep the plugin `name` as `backdrop`. It is permanent once listed. See the gap list on the name.
   - Where the privacy, support and docs pages live: backdrop.dev (needs the first deploy, a paid step) or files in
     the GitHub repo (free, works today).
2. **Make the pages and assets** in `assets-and-pages.md`.
3. **Change the plugin in one reviewed PR**: the `plugin.json` fields, the icon move, a self-contained README and a
   version bump. Done on `directory-prep` (0.4.0).
4. **Check locally**: `claude plugin validate plugins/backdrops --profile directory --strict`. It passes today, but it
   applies none of the directory's rules for hooks modules: "The developer portal's own validation applies those
   rules."
5. **Portal, Source step**: claude.ai/directory/manage, Submit new, Plugin bundle. Repository
   `getmote/backdrop`, plugin path `plugins/backdrops`, branch `main` (or a release tag). Validate. Fix anything
   marked Blocking, push, Re-validate. Note: opening a draft counts toward the limit of 10 submissions a day, and a
   draft may stake the listing for that organization, so only open the portal after step 1.
6. **Listing details, Data handling, Compliance**: answers drafted in `portal-answers.md`. The four acknowledgements
   are only visible in the portal; read them there.
7. **Review and submit**: keep "GitHub push webhook" (needs repo admin to set up), decide on "Auto-publish passing
   versions", then Submit for review.
8. **After submit**: Scanning, then In review (a person reads every new listing), then Approved, then Publish. Watch
   the portal's Versions tab. A failed security scan on a first submission rejects it; Appeal is available once.
9. **Organization Verified**: Help and appeals, Request verified. Text drafted in `portal-answers.md`.
10. **Later releases**: merge to the tracked branch, raise `version` every time. The directory rescans each commit.

## Gap list for `plugins/backdrop` (at commit 2f2b638, same as origin/main)

| Requirement | Source | State | What to do |
| --- | --- | --- | --- |
| Folder has `.claude-plugin/plugin.json` | Checklist, layout | Met | |
| One plugin per submission; marketplace lists two (backdrop, deep-signal) | Checklist, layout | Met | Submit `plugins/backdrop` as its own path. Deep Signal lives in another repo anyway. |
| Repo public before going live | Submit page | Met | `getmote/backdrop` is public. |
| Repo under 50 MiB archived, under 10,000 files; each plugin file under 5 MiB | Checklist, layout | Met | Archive is about 1.9 MB, 74 tracked files. Largest plugin file is `preview.png`, 291 KB. |
| No symlinks, submodules, LFS, `.DS_Store`, `Thumbs.db` | Checklist, layout | Met | None found. |
| `.gitattributes` has no attribute that rewrites file contents | Checklist, layout | Unclear | Root `.gitattributes` has `* text=auto eol=lf`. Line ending conversion may count as rewriting. If Validate stops with "Couldn't validate that repository", remove that line first (every file is already LF). |
| `name`: lowercase, hyphens, up to 64 chars, not reserved | Checklist, manifest | Met | `backdrop` passes the pattern and the reserved list. |
| Name not generic, not a known brand, not taken | Checklist, manifest | Risk | `backdrop` is one common word, and Backdrop CMS (backdropcms.org) is an existing open source project. Possible results: "Name is taken" (blocks) or "Name matches a known brand" / "Name may be confused with an existing listing" (held for a reviewer). A hold is survivable; a block means renaming before the first listing, which breaks current installs of `backdrop@backdrop` unless the marketplace gets a `renames` entry. Director call. |
| `displayName` and `author.name` one writing system, no look-alikes | Checklist, manifest | Met | |
| `author.name` matches the publisher | Checklist, manifest ("Publisher name may be confused") | Gap | It says "Backdrop"; the marketplace owner and company is BasaltLabs. Change to "BasaltLabs" and add `author.url`. |
| `description`, `author`, `version` set | Checklist, manifest | Met | Raise `version` with every release. |
| README in the plugin folder, 40 words or more | Checklist, README | Met | About 340 words outside code. |
| README works as the listing | Build page: "the directory shows your README as the listing's description" | Gap | The banner is an HTML `<img>` at `../../docs/readme/banner.png` and the theme pictures link to `../../README.md`. Both point outside the plugin folder, which the directory does not read. Use Markdown image syntax with files inside the plugin folder (the `previews/*.png` already are). Fixed on `directory-prep`. |
| README says how to use it and what it sends | Build page; security scan prep | Partly met | It says what a short code asks for and that nothing else goes online. Add plainly what the store keeps (folder path as a key) and how to install from the directory as well as the marketplace. |
| License | Checklist, README and license | Met | `LICENSE` (MIT) and `"license": "MIT"`. |
| Every non-image file under 256 KiB; 512 files or fewer; only text and images | Checklist, files | Met | Largest scene is 43 KB; 22 files. |
| Bundled images referenced only from the README with Markdown syntax | Checklist, files | Met after README fix | Code never names the images. |
| Readable source, no minified code | Security scan prep | Met | Hooks module and scenes are readable TypeScript with comments. |
| No credentials, no launchers or package installs | Checklist, runs and connects | Met | `claude plugin validate` lists calls: `$.command.register`, `$.session.id`, `$.session.root`, `$.store.*`, `$.theme.set/clear`, `$.ui.log`, `$.ui.resolve` (0.4.4, Claude Code 2.1.334). `$.http` only for short codes, only to `api.backdrop.dev`. No `$.fs`, `$.process`, `$.env`. |
| Directory rules for hooks modules (mods) | CLI validate note | Unclear | Not published anywhere we found. Only the portal's Validate shows them. Expect a reviewer hold at minimum; a new listing gets a human review anyway. |
| `icon` field set to an image inside the plugin | Manifest reference, directory listing fields | Gap | `icon.png` (512 x 512 PNG, RGB, no alpha) exists but `plugin.json` doesn't name it, and it sits in `.claude-plugin/`, which the docs reserve for the manifest ("Put only the manifest inside `.claude-plugin/`"). Move it to `plugins/backdrop/icon.png`, set `"icon": "./icon.png"`. No size or format spec for plugin icons is published; 512 square PNG is a safe guess. Unclear. |
| `homepage`, `documentationUrl`, `supportUrl`, `privacyPolicyUrl`, `termsOfServiceUrl` (https) | Manifest reference | Gap | Only `homepage` is set, and https://backdrop.dev returns 404 today (site not deployed). Add the four URLs once the pages exist. `repository` is missing too. |
| Privacy policy link | Software Directory Policy 3.A | Not strictly required, recommended | 3.A applies to software "that collects user data or connects to a remote service". Backdrops does neither, but the Data handling step asks, and the folder path in the store is arguable. Publish a short policy anyway. |
| Verified contact and support channels | Policy 3.B | Gap | `admin@backdrop.dev` exists (Proton). Add a support page or `SUPPORT.md` and a security contact (Terms: "implement and maintain a mechanism for receiving reports of security vulnerabilities"). A `SECURITY.md` in the repo covers it. |
| Document how it works and how to troubleshoot | Policy 3.C | Partly met | README covers use. Add a short Troubleshooting part (no backdrop in the terminal, needs a sent message, reduced motion holds still). |
| Testing account with sample data | Policy 3.D | Not applicable | No account or service. Say so in the portal if asked. |
| Three working example prompts or use cases | Policy 3.E | Gap | Drafted in `portal-answers.md`. |
| Own every endpoint, domain, external resource | Policy 3.F | Met | Scenes are inline SVG; nothing fetched. |
| Unsupported use cases (AI image or video generation, ads, money, adult) | Policy 4 | Met | Hand-drawn SVG scenes, no model calls. Keep promotional copy out of the plugin (4.C: no software that exists "primarily as an advertising or promotional vehicle"). |
| No collection of conversation data, no cross-session behaviour changes | Policy 1.E, 1.G | Met | Reads only session id and project root, to key its own store. |
| Works on the surfaces the listing names | Platform support | Note | Directory lists mods for Claude Code. Backdrops draws only where the app asks for a `Backdrop` (Desktop Code tab, mobile). Terminal draws nothing. Say so in the listing so nobody expects chat or Cowork support. |
| Paid plan, right role, GitHub connected with push access | Publish page | Director | Step 1. |
| Domain proof for organization Verified | Publish page | Gap | backdrop.dev is ours (Cloudflare DNS). Proof method not documented; likely a TXT record via claude.ai identity settings. |

## What we could not see

- The portal itself (needs the director's sign-in). Its four Compliance acknowledgements, the exact Data handling
  wording, and the Listing details fields are known only from the docs' descriptions.
- Any published size or format for the plugin icon.
- The hooks-module rules the portal applies.
- What the "Anthropic verified" card line requires for a plugin.

## Older routes, not to use

- The `anthropics/claude-plugins-official` README: "Pull requests to this repository are not monitored", and
  third-party entries in its `marketplace.json` are being phased out.
- The `anthropics/claude-plugins-community` README still links `clau.de/plugin-directory-submission`. The current
  docs point to the portal, and the earlier Console form "is no longer supported". Use the portal.
- Approved community plugins are mirrored nightly into `anthropics/claude-plugins-community` (marketplace
  `claude-community`) and shown on claude.com/plugins.

## Sources

- Publish to the directory: https://claude.com/docs/directory/publish
- Submit your plugin: https://claude.com/docs/plugins/submit
- Plugin pre-submission checklist: https://claude.com/docs/plugins/pre-submission-checklist
- Track your directory submission: https://claude.com/docs/directory/submission-status
- Plugin structure and testing: https://claude.com/docs/plugins/build
- Plugin feature support across platforms: https://claude.com/docs/plugins/platform-support
- Plugins (user side): https://claude.com/docs/plugins/overview
- Connector verification (Verified and Community labels): https://claude.com/docs/connectors/verification
- Submit a connector (for comparison, icon and screenshot specs): https://claude.com/docs/connectors/building/submission
- Anthropic Software Directory Policy (2026-10-27): https://support.claude.com/en/articles/13145358-anthropic-software-directory-policy
- Anthropic Software Directory Terms (2026-03-16): https://support.claude.com/en/articles/13145338-anthropic-software-directory-terms
- Claude Code, Publish and distribute a plugin: https://code.claude.com/docs/en/plugins/publish
- Claude Code, Plugin manifest reference (icon and listing URL fields): https://code.claude.com/docs/en/plugins/manifest-reference
- Claude Code, Anthropic's marketplaces: https://code.claude.com/docs/en/plugins/anthropic-marketplaces
- Claude Code, Mods overview: https://code.claude.com/docs/en/plugins/mods/overview
- Claude Code, Manage mods for your organization: https://code.claude.com/docs/en/plugins/mods/admin
- Claude Code, Mods reference (limits, Backdrop render site): https://code.claude.com/docs/en/plugins/mods/reference
- anthropics/claude-plugins-official README: https://github.com/anthropics/claude-plugins-official
- anthropics/claude-plugins-community README: https://github.com/anthropics/claude-plugins-community
- Claude Marketplace, plugins page (shows "Anthropic verified" on cards): https://claude.com/plugins
- Claude help, domain verification (likely domain proof route): https://support.claude.com/en/articles/14625619-claim-and-migrate-accounts-on-your-domain
- CLI: `claude plugin validate --help` and `claude plugin validate plugins/backdrops --profile directory --strict --json`
  (Claude Code 2.1.325). No submit or publish subcommand exists.
