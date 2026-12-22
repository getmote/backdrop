# Request verified: BasaltLabs

For the director, in the developer portal: claude.ai/directory/manage, Submissions, Help and appeals, Request
verified. Nothing has been sent.

## Why we need it

Validate on `getmote/backdrop` at `main` 5720e12, path `plugins/backdrops`, gave two blocking issues that no
code change fixes:

- "The directory accepts mods only from Verified organizations, and your organization isn't one."
- "The directory accepts scripts, programs, and other restricted files only from Verified organizations." This covers
  `hooks/register.tsx` and the scene files in `hooks/scenes/`.

Removing the `modules` entry would leave a plugin that does nothing, so the path is organization Verified.

## What the docs say (read 2026-12-05)

- Where: "Select Help and appeals on the Submissions page of the developer portal, then select Request verified."
- Needs: "a paid plan and a proven domain, and a person at Anthropic decides it."
- Who can submit: any paid plan (Pro, Max, Ultra, Team, Enterprise). On Team and Enterprise an Owner submits, or on
  Enterprise someone with the Directory permission.
- Time: "Review time isn't fixed." Nothing is published for Verified requests.
- What Verified unlocks is not documented. The two blocking messages above are the only sign that it allows mods and
  code files.

## Proving backdrop.dev

Not documented for the directory. What we know:

- The portal asks for "a proven domain" but no page says how. The likely route is claude.ai's own domain
  verification, which the help centre ties to SSO setup: a DNS record added at the domain's DNS host. The help
  centre gives no record type or value; the portal or the SSO setup page shows them.
- Domain verification appears on Team and Enterprise plans. Domain claiming (taking over existing accounts) is
  Enterprise only and is not needed here. On Pro, Max or Ultra there may be no domain verification at all, which
  would make Verified impossible on those plans. Unclear.
- Our side is ready: backdrop.dev's DNS is on Cloudflare (records DNS only), so a TXT record can be added in minutes.
  Mail at admin@backdrop.dev is on Proton.
- If the portal shows no way to prove the domain, ask through Get help or Contact Anthropic in the portal, or
  directory@anthropic.com, with the listing name (Backdrops), the organization (BasaltLabs) and the status shown.

Steps for the director:

1. Open Request verified and see what it asks for. If it offers a domain check, follow it and add the record in
   Cloudflare (DNS only, not proxied).
2. If it sends you to claude.ai organization settings instead, look for domain verification under the
   organization's identity or security settings and do it there.
3. If neither exists on our plan, send the text below to directory@anthropic.com and ask how a Pro or Max
   organization proves a domain.

## Text for the request

> BasaltLabs publishes Backdrops, animated backdrops for the Claude Desktop Code tab. It is a Claude Code mod: one
> hooks module that sets the backdrop, draws an SVG scene and registers one command, `/backdrop`. We own backdrop.dev
> (DNS on Cloudflare, mail at admin@backdrop.dev) and the GitHub organization getmote, which hosts the source
> at github.com/getmote/backdrop under the MIT licence, in `plugins/backdrops`.
>
> The built-in themes make no network requests. If the user enters a short code, the plugin downloads that one background
> from api.backdrop.dev, a picture it checks before use; the request carries no account, project or session. The plugin
> reads no files and asks for no credentials. It keeps the chosen theme in its own local plugin store, under a fingerprint of the project's folder path and under session ids. Its README lists
> every engine call it makes and what each does.
>
> Validate refuses the plugin because mods and code files are accepted only from Verified organizations. We are
> asking for Verified status for BasaltLabs so Backdrops can be reviewed. Security reports go to admin@backdrop.dev.

Before sending, check each claim is still true, and that the organization name in the portal is BasaltLabs.
