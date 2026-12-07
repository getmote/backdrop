// Checks themes: the template match (for themes from anyone who is not a maintainer), the draw-only scan,
// `claude plugin validate`, and preview.png.
//   node scripts/check-themes.mjs [--base <ref>] themes/<handle>/<id>.json ...   clones each theme at its pinned commit
//   node scripts/check-themes.mjs --dir <folder> [--as <handle>] [--base <ref>]   checks a theme folder on disk
// A theme under a maintainer's handle gets the scan; any other must also be the template with only its slots filled
// in (scripts/template.mjs). MAINTAINERS is read from <ref> (default HEAD; CI passes the base branch), never from the
// theme. --dir checks as a community theme unless --as names a handle. Prints findings and exits 1 on any. Needs git,
// and the Claude Code CLI (`claude`) on the PATH.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { entryHandle, parseMaintainers, reviewPath, validateThemeEntry } from './check.mjs';
import { matchTemplate } from './template.mjs';
import { scanTheme, readTree, checkPreview, commitReachable, checkPluginName, localSkips } from './theme.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts });

/** `claude plugin validate` on a copy of the theme. hooks/hooks.json is left out of the copy: the scan checks it
 * (modules only), and the CLI's validator does not know the modules form yet. */
function validate(dir, skip = []) {
  const copy = mkdtempSync(join(tmpdir(), 'theme-validate-'));
  const skipped = skip.map((s) => resolve(dir, s));
  try {
    cpSync(dir, copy, { recursive: true, filter: (src) => basename(src) !== '.git' && !skipped.includes(resolve(src)) });
    rmSync(join(copy, 'hooks', 'hooks.json'), { force: true });
    run('claude', ['plugin', 'validate', copy]);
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
 */
export function checkDir(dir, { id, skip = [], path = 'template' } = {}) {
  const files = readTree(dir, '', skip);
  const findings = path === 'maintainer' ? [] : matchTemplate(files, { id });
  findings.push(...scanTheme(files));
  if (id) findings.push(...checkPluginName(files, id));
  const hooksOk = !findings.some((f) => f.startsWith('hooks/hooks.json') || f.startsWith('a theme needs hooks/hooks.json'));
  if (hooksOk) findings.push(...validate(dir, skip));
  const preview = join(dir, 'preview.png');
  findings.push(...checkPreview(existsSync(preview) ? readFileSync(preview) : null));
  return [...new Set(findings)];
}

/** MAINTAINERS at ref in this repo, or null when it cannot be read (the theme is then checked as the template). */
function maintainersAt(ref) {
  try { return parseMaintainers(run('git', ['-C', ROOT, 'show', `${ref}:MAINTAINERS`])); } catch { return null; }
}

function checkEntry(file, path) {
  const id = basename(file, '.json');
  let text;
  try { text = readFileSync(file, 'utf8'); } catch { return [`could not read ${file}`]; }
  const bad = validateThemeEntry(text, id);
  if (bad.length) return bad;
  const { repo, sha } = JSON.parse(text);
  const dir = mkdtempSync(join(tmpdir(), 'theme-'));
  try {
    const env = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
    try {
      run('git', ['clone', '--quiet', '--filter=blob:none', '--no-checkout', `https://github.com/${repo}.git`, dir], { env });
      run('git', ['-C', dir, 'checkout', '--quiet', '--detach', sha], { env });
    } catch {
      return [`could not get ${repo} at ${sha}: is the repo public, and is the commit in it?`];
    }
    if (!commitReachable(dir, sha)) return [`${sha} is not on a branch or tag of ${repo}; pin a commit that is in the repo itself, not only in a fork`];
    return checkDir(dir, { id, path });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const argv = process.argv.slice(2);
const opt = (name) => {
  const k = argv.indexOf(name);
  if (k < 0) return undefined;
  const v = argv[k + 1];
  argv.splice(k, 2);
  return v ?? '';
};
const base = opt('--base') ?? 'HEAD';
const as = opt('--as');
const dir = opt('--dir');
if ((dir === undefined && !argv.length) || dir === '' || as === '' || base === '' || (dir !== undefined && argv.length)) {
  console.error('usage: node scripts/check-themes.mjs [--base <ref>] <themes/handle/id.json>... | --dir <folder> [--as <handle>]');
  process.exit(2);
}
const maintainers = maintainersAt(base);
if (!maintainers) console.log(`note: could not read MAINTAINERS at ${base}; every theme is checked as the template`);
const jobs = dir !== undefined
  ? [[dir, reviewPath(as ?? null, maintainers), (path) => checkDir(dir, { skip: localSkips(dir), path })]]
  : argv.map((f) => [f, reviewPath(entryHandle(f), maintainers), (path) => checkEntry(f, path)]);
let failed = 0;
for (const [label, path, job] of jobs) {
  const findings = job(path);
  console.log(`${findings.length ? 'FAIL' : 'ok  '} ${label} (${path === 'maintainer' ? 'maintainer: draw-only scan' : 'community: the template, and the draw-only scan'})`);
  for (const f of findings) console.log(`  ${f}`);
  if (findings.length) failed++;
}
process.exit(failed ? 1 : 0);
