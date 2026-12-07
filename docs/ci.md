# CI: the check and the gate

Two workflows look at every pull request to `main`. Only one of them decides whether it can merge.

| | `check.yml` | `gate.yml` |
| --- | --- | --- |
| Trigger | `pull_request` | `pull_request_target` |
| Workflow file from | the pull request | the base branch (`main`) |
| Job (the check's name) | `tests` | `gate` |
| Runs | `npm test`, with the pull request's own code | the base branch's `scripts/check-pr.mjs` and `scripts/check-themes.mjs` |
| Token | `contents: read` | `contents: read` |
| Secrets, cache, artifacts | none | none |
| Merge gate | no, advisory | yes, the required check |

## Why the gate runs base code only

On `pull_request`, GitHub runs the workflow file from the pull request, and that workflow runs the pull request's
scripts. A pull request could edit `.github/workflows/`, `scripts/` or `package.json` and turn the check green
whatever its theme does, including the rule that only maintainers may change files outside `themes/`, `motes/` and
`makers/`. So `check.yml` only runs the tests, as feedback for someone changing the scripts.

On `pull_request_target`, GitHub takes the workflow from the base branch. `gate.yml`:

1. checks out the base branch into `base/` (trusted code; no `ref`, `persist-credentials: false`);
2. fetches the base commit and `refs/pull/<n>/head` into a separate bare repo, `$RUNNER_TEMP/pr.git`, and fails if
   the head is not the commit the event names (a newer push gets its own run, which cancels this one);
3. runs `base/scripts/check-pr.mjs` on that repo: changed paths, git modes and file bytes all come from git objects,
   MAINTAINERS from `base/`, the author's login and numeric id from the event;
4. counts the changed theme entries with `base/scripts/check-themes.mjs --count`, and only when there are any,
   installs the pinned Claude Code CLI and runs `base/scripts/check-themes.mjs`, which reads each entry from the bare
   repo, clones the theme repo it names at the pinned commit as data, and checks it.

Nothing from the pull request is checked out, installed, imported or run. The bare repo has no working tree, so the
pull request's `.gitattributes` cannot change what is read, and a link is read as a link (and refused in the data
folders), never followed. Event values reach the shell only through `env:`, quoted, and are pattern-checked first.
No step uses a cache or an artifact, so nothing another run wrote is read. Every action is pinned to a commit.

Things to keep true when editing `gate.yml`:

- never add `ref: ${{ github.event.pull_request.head.sha }}` (or any pull request ref) to a checkout, and never run
  `npm`, `node` or anything else from the pull request's files;
- never put `${{ github.event.* }}` inside `run:`; pass it through `env:` and quote it;
- never add `cache:` to `setup-node`, `actions/cache`, or a download of another workflow's artifacts;
- keep `permissions: contents: read` and use no secrets; the gate needs neither;
- no `paths:` filter: a required check that does not run leaves the pull request waiting forever.

The pull request that adds `gate.yml` gets no gate run itself (the workflow is not on `main` yet). Require the
`gate` check only after it has merged and run once.

## Maintainers

`MAINTAINERS` lists each maintainer as a login and the account's numeric id, `gh api users/<login> --jq .id`. The
gate compares the pull request author's id (`github.event.pull_request.user.id`) with the ids, never the login: a
renamed account frees its login for someone else. A line without a valid id makes nobody a maintainer. A theme gets
the maintainer path (the scan without the template) only when the pull request's author is a maintainer by id and
the entry sits under a maintainer's login. Folder ownership for everyone else still follows logins (`themes/<login>/`).
`check-themes.mjs --dir --as <login>` is for local use and goes by the login.

`.github/CODEOWNERS` makes the maintainers code owners of everything except `themes/`, `motes/` and `makers/`. Keep
both files in step; `scripts/check.test.mjs` checks that they are.

## claude plugin validate

The gate runs `claude plugin validate` (Claude Code 2.1.150, pinned) on each theme. Its help describes it as
validating a plugin or marketplace manifest. Its documentation does not say whether it can run plugin code, so this
was checked by trying it, on Windows, on 2026-12-07: a plugin whose `plugin.json` declared hooks and an MCP server,
whose `hooks/hooks.json` held a command hook, with a hooks module, a command and a skill with `!` shell lines, each
of which appends to a canary file. `claude plugin validate` passed it and the canary file stayed empty; running the
same payloads directly wrote it. That is evidence for this version, not a guarantee, so the gate also:

- runs validate only on a theme with no finding so far, so on a community theme it only ever sees the template's
  own code (plus the scene, a README, a licence and a PNG);
- runs it on a copy without `.git`, `.github/` or `hooks/hooks.json`, from a scratch folder, with a bare environment
  (PATH, HOME and the temp folder; nothing else).

When you bump the pinned CLI version, repeat the canary test before merging.

## Settings for the director

These are repo settings for `getmote/backdrop`. Nothing in this branch applies them. Do them after `gate.yml` has
merged to `main` and run once.

**1. Let `pull_request_target` run.** GitHub now blocks `pull_request_target` in public repos that have no Actions
event policy (enforced from 2026-12-02).
- [ ] Settings, Actions, Policies (organization settings if the policy is set for the org): create a policy that
      targets this repo, ideally scoped to `.github/workflows/gate.yml`, and permits the `pull_request_target`
      event under Restrict events. Check Policy insights afterwards that the gate is not being blocked.

**2. Edit the ruleset on `main`.** The repo already has an active ruleset, **Protect main** (Settings, Rules,
Rulesets, Protect main). Read through the API on 2026-12-07 it targets the default branch, blocks force pushes and
deletion, requires a pull request with 0 approvals and no code owner review, and requires a status check named
`check`. After this branch merges, no check is named `check` any more (the advisory job is now `tests`), so every
pull request waits until the required check is changed. A ruleset, not the classic branch protection page, is what
lets a deploy key bypass.
- [ ] Bypass list: Add bypass, Deploy keys, Always allow, if it is not there already (the API showed an empty
      bypass list, which may only mean the token could not see it). Nothing else (no roles, teams, apps or admins),
      so the publish bot is the only push that skips the rules.
- [ ] Restrict deletions, and Block force pushes: keep on.
- [ ] Require a pull request before merging: Required approvals 1. Dismiss stale pull request approvals when new
      commits are pushed: on. Require review from Code Owners: on. Require approval of the most recent reviewable
      push: on.
- [ ] Require status checks to pass: remove `check`, Add checks: `gate`, source GitHub Actions. Do not add `tests`.
- [ ] Require branches to be up to date before merging: your call. On, the gate has always judged the pull request
      against the current `main` (for example a theme id merged a minute ago), but every merge, and the publish
      bot's index commit after it, sends each open pull request back for Update branch and a new gate run. Off, run
      the gate again (Re-run jobs) before merging a pull request that has waited while others merged.

**3. Who can push.** With the ruleset above nobody pushes to `main` directly except the bypassing deploy key; merging
needs write access.
- [ ] Settings, Collaborators and teams: write (or higher) access only for the maintainers. Code owners must have
      write access or GitHub ignores their CODEOWNERS line: give `BreadBanana-T` and `Basaltlabs-app` write access,
      or put them in a team with write access and name the team in CODEOWNERS (the org and team setup is yours).
- [ ] Settings, Deploy keys: only the publish key, and it is the only key with Allow write access.

**4. Keep the publish deploy key to `publish.yml`.** A repository secret can be read by any workflow in the repo;
an environment secret only by jobs that name the environment, and `publish.yml` is the only one that does.
`publish.yml` already names `environment: publish`; if the environment does not exist yet, GitHub creates it, empty,
on the first publish run, and the repository secret keeps working until you move it.
- [ ] Settings, Environments, New environment `publish`. Deployment branches and tags: Selected branches and tags,
      add `main`.
- [ ] In that environment, Environment secrets, Add secret `PUBLISH_DEPLOY_KEY` (the same private key).
- [ ] Settings, Secrets and variables, Actions: delete the repository secret `PUBLISH_DEPLOY_KEY`.
- [ ] Optional: Required reviewers on the environment, if every publish should wait for a maintainer. Without it,
      the guard is that changing any workflow needs a code owner's review.

**5. Actions settings** (Settings, Actions, General).
- [ ] Approval for fork pull request workflows: pick the strictest option (approval for all outside or external
      contributors). It holds `check.yml`, and with it any `pull_request` workflow a pull request adds, such as a
      job of its own named `gate` that passes. Approve a run only after reading what the pull request changes under
      `.github/`. GitHub always runs `pull_request_target`, so the real gate starts right away; it runs no code from
      the pull request.
- [ ] Workflow permissions: Read repository contents and packages permissions. Allow GitHub Actions to create and
      approve pull requests: off. (`publish.yml` asks for `contents: write` itself.)

**6. Test it** with a throwaway account and fork, then close the pull requests:
- [ ] a pull request that edits `scripts/check-pr.mjs` to always pass and adds `.github/workflows/x.yml` with a
      `pull_request` job named `gate` that passes: the base gate must fail, and merging must stay blocked (code owner
      review and the failed `gate`). This also shows how GitHub treats two checks named `gate`, which is not
      confirmed here;
- [ ] a pull request that adds `themes/<that account>/<id>.json` for a theme that is not the template: the gate fails
      with template findings;
- [ ] a clean Mote under the account's own login: the gate passes.
