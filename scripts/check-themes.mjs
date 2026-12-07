// Checks themes: the template match (for themes from anyone who is not a maintainer), the draw-only scan,
// `claude plugin validate`, and preview.png.
//   node scripts/check-themes.mjs --repo <git dir> --base <ref> --head <ref> --author-id <id> [--maintainers <file>]
//       checks every theme entry the pull request adds or changes, cloning each theme at its pinned commit. The
//       entries are read from the repo at --repo as git objects (the gate passes a bare repo holding the pull
//       request), never from a working tree. With --count instead of --author-id, prints only how many there are.
//   node scripts/check-themes.mjs --dir <folder> [--as <handle>] [--base <ref>]
//       checks a theme folder on disk, as a community theme unless --as names a maintainer's login (local use only).
// A theme gets the maintainer path (the scan without the template) only when the pull request's author is a
// maintainer by numeric id and the entry sits under that maintainer's own login; any other must be the template with
// only its slots filled in (scripts/template.mjs), and the scan as well. MAINTAINERS comes from --maintainers, else
// from <base>, never from the theme or the pull request. Prints findings and exits 1 on any, 2 on bad arguments.
// Needs git, and the Claude Code CLI (`claude`) on the PATH.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { classify, parseMaintainers, reviewPath, validateThemeEntry } from './check.mjs';
import { blobAt, parseArgs, readPr } from './gitdata.mjs';
import { matchTemplate } from './template.mjs';
import { scanTheme, readTree, checkPreview, commitReachable, checkPluginName, localSkips } from './theme.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts });

/** The few variables the Claude Code CLI needs to start, and nothing else from this process. */
function validateEnv() {
  const keep = ['PATH', 'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'SystemRoot', 'SYSTEMROOT', 'TEMP', 'TMP', 'TMPDIR', 'PATHEXT', 'ComSpec'];
  const env = {};
  for (const k of keep) if (process.env[k] !== undefined) env[k] = process.env[k];
  return env;
}

/**
 * `claude plugin validate` on a copy of the theme, run from a scratch folder with a bare environment. hooks/hooks.json
 * and .github/ are left out of the copy: the scan checks hooks.json (modules only), and the CLI's validator does not
 * know the modules form yet.
 */
function validate(dir, skip = []) {
  const copy = mkdtempSync(join(tmpdir(), 'theme-validate-'));
  const skipped = [...skip, '.github'].map((s) => resolve(dir, s));
  try {
    cpSync(dir, copy, { recursive: true, filter: (src) => basename(src) !== '.git' && !skipped.includes(resolve(src)) });
    rmSync(join(copy, 'hooks', 'hooks.json'), { force: true });
    run('claude', ['plugin', 'validate', copy], { cwd: tmpdir(), env: validateEnv() });
    return [];
  } catch (e) {
    if (e.code === 'ENOENT') return ['the Claude Code CLI (claude) is not installed, so plugin validate could not run'];
    const text = `${e.stdout ?? ''}${e.stderr ?? ''}`;
    const lines = text.split(/\r?\n/).map((s) => s.trim()).filter((s) => s.startsWith('❯')).map((s) => `plugin validate: ${s.slice(1).trim()}`);
    return lines.length ? lines : [`plugin validate failed: ${text.trim() || e.message}`];
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
}

/**
 * All findings for a theme folder. id, when given, is the theme id from the entry: plugin.json must name the plugin
 * by it. skip lists folders to leave out (localSkips, for a folder on disk; never for a clone CI checks).
 * `claude plugin validate` runs only on a theme with no finding so far, so on a community theme it only ever sees the
 * template's own code.
 */
export function checkDir(dir, { id, skip = [], path = 'template' } = {}) {
  const files = readTree(dir, '', skip);
  const findings = path === 'maintainer' ? [] : matchTemplate(files, { id });
  findings.push(...scanTheme(files));
  if (id) findings.push(...checkPluginName(files, id));
  if (!findings.length) findings.push(...validate(dir, skip));
  const preview = join(dir, 'preview.png');
  findings.push(...checkPreview(existsSync(preview) ? readFileSync(preview) : null));
  return [...new Set(findings)];
}

/** Findings for one theme entry: its text, then the theme's repo cloned at the pinned commit. */
function checkEntry(text, id, path) {
  const bad = validateThemeEntry(text, id);
  if (bad.length) return bad;
  const { repo, sha } = JSON.parse(text);
  const dir = mkdtempSync(join(tmpdir(), 'theme-'));
  try {
    // The theme repo is data: no prompts and no LFS downloads (git clone does not fetch submodules unless asked), and
    // no line ends rewritten by this machine's git settings, so a check on Windows sees the bytes CI sees.
    const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_LFS_SKIP_SMUDGE: '1' };
    const cfg = ['-c', 'core.autocrlf=false', '-c', 'core.eol=lf'];
    try {
      run('git', [...cfg, 'clone', '--quiet', '--filter=blob:none', '--no-checkout', `https://github.com/${repo}.git`, dir], { env });
      run('git', [...cfg, '-C', dir, 'checkout', '--quiet', '--detach', sha], { env });
    } catch {
      return [`could not get ${repo} at ${sha}: is the repo public, and is the commit in it?`];
    }
    if (!commitReachable(dir, sha)) return [`${sha} is not on a branch or tag of ${repo}; pin a commit that is in the repo itself, not only in a fork`];
    return checkDir(dir, { id, path });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** MAINTAINERS from a file, or from ref in repo; null when it cannot be read (nobody is then a maintainer). */
function readMaintainers(file, repo, ref) {
  try {
    if (file !== undefined) return parseMaintainers(readFileSync(file, 'utf8'));
    const b = blobAt(repo, ref, 'MAINTAINERS');
    return b ? parseMaintainers(b.toString('utf8')) : null;
  } catch {
    return null;
  }
}

/** The theme entries a pull request adds, changes or renames to. */
const changedEntries = (changes) => changes.filter((c) => c.status !== 'D' && classify(c.path).kind === 'theme').map((c) => c.path);

function usage() {
  console.error('usage: node scripts/check-themes.mjs --repo <git dir> --base <ref> --head <ref> (--author-id <id> [--maintainers <file>] | --count)\n'
    + '       node scripts/check-themes.mjs --dir <folder> [--as <handle>] [--base <ref>]');
  process.exit(2);
}

const argv = process.argv.slice(2);
const count = argv.includes('--count');
const args = parseArgs(argv.filter((a) => a !== '--count'), ['repo', 'base', 'head', 'author-id', 'maintainers', 'dir', 'as']);
if (!args || Object.values(args).some((v) => v === '')) usage();

let jobs;
if (args.dir !== undefined) {
  if (args.repo !== undefined || args.head !== undefined || args['author-id'] !== undefined || args.maintainers !== undefined || count) usage();
  const base = args.base ?? 'HEAD';
  const maintainers = readMaintainers(undefined, ROOT, base);
  if (!maintainers) console.log(`note: could not read MAINTAINERS at ${base}; the theme is checked as the template`);
  // Local only: --as stands in for the author, so a maintainer can check a theme of theirs before opening a pull request.
  const asId = args.as === undefined ? undefined : maintainers?.find((m) => m.login.toLowerCase() === args.as.toLowerCase())?.id;
  const dir = args.dir;
  jobs = [[dir, reviewPath(args.as ?? null, maintainers, asId), (path) => checkDir(dir, { skip: localSkips(dir), path })]];
} else {
  if (args.as !== undefined || !args.repo || !args.base || !args.head || (count === (args['author-id'] !== undefined))) usage();
  let pr;
  try {
    pr = readPr(args.repo, args.base, args.head);
  } catch (e) {
    console.log(`could not read the pull request from git: ${String(e.stderr ?? e.message).trim()}`);
    process.exit(1);
  }
  const entries = changedEntries(pr.changes);
  if (count) {
    console.log(String(entries.length));
    process.exit(0);
  }
  const maintainers = readMaintainers(args.maintainers, args.repo, args.base);
  if (!maintainers) console.log('note: could not read MAINTAINERS; every theme is checked as the template');
  jobs = entries.map((p) => {
    const c = classify(p);
    return [p, reviewPath(c.handle, maintainers, args['author-id']), (path) => {
      let text;
      try { text = pr.readFile(p); } catch { return [`could not read ${p}`]; }
      return checkEntry(text, c.id, path);
    }];
  });
  if (!jobs.length) console.log('no theme entries changed');
}

let failed = 0;
for (const [label, path, job] of jobs) {
  const findings = job(path);
  console.log(`${findings.length ? 'FAIL' : 'ok  '} ${label} (${path === 'maintainer' ? 'maintainer: draw-only scan' : 'community: the template, and the draw-only scan'})`);
  for (const f of findings) console.log(`  ${f}`);
  if (findings.length) failed++;
}
process.exit(failed ? 1 : 0);
