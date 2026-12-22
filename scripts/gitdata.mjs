// A pull request read as data: git objects in a repo that is never checked out. The gate (.github/workflows/gate.yml)
// fetches the pull request into a bare repo and the base branch's scripts read it through these helpers, so nothing
// in the pull request is run, imported or installed, its own .gitattributes changes nothing, and a link is never
// followed: a file is the bytes git holds for it.
import { execFileSync } from 'node:child_process';
import { parseNameStatus } from './check.mjs';

/** --name value pairs for the CLIs. Every option takes a value, once; anything else is null (a usage error). */
export function parseArgs(argv, names) {
  const out = {};
  for (let i = 0; i < argv.length; i += 2) {
    const k = argv[i];
    const name = k.startsWith('--') ? k.slice(2) : '';
    if (!names.includes(name) || i + 1 >= argv.length || Object.hasOwn(out, name)) return null;
    out[name] = argv[i + 1];
  }
  return out;
}

/** Paths can hold any byte but NUL, so every listing here is read with -z. */
const GIT_ENV = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1', GIT_ATTR_NOSYSTEM: '1' };

/** git in repo, with output as a Buffer or text. Refs are passed after --end-of-options where git takes them. */
function git(repo, args, { buffer = false } = {}) {
  return execFileSync('git', ['-C', repo, ...args], {
    env: GIT_ENV,
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
    ...(buffer ? {} : { encoding: 'utf8' }),
  });
}

/** A ref or commit id as given on the command line: no option lookalikes, no ranges, nothing a shell would read. */
const REF = /^(?!-)[A-Za-z0-9._/@^~-]{1,200}$/;
function ref(r) {
  if (typeof r !== 'string' || !REF.test(r) || r.includes('..')) throw new Error(`not a ref: ${JSON.stringify(r)}`);
  return r;
}

/** The commit id a ref names in repo. */
export const commitOf = (repo, r) => git(repo, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref(r)}^{commit}`]).trim();

/** Every file in a commit, as { path, mode } (mode as git writes it: 100644, 100755, 120000 for a link, 160000). */
export function treeOf(repo, r) {
  const out = git(repo, ['ls-tree', '-r', '-z', '--full-tree', '--end-of-options', ref(r)]);
  const files = [];
  for (const rec of out.split('\0')) {
    if (!rec) continue;
    const tab = rec.indexOf('\t');
    const [mode] = rec.slice(0, tab).split(' ');
    files.push({ path: rec.slice(tab + 1), mode });
  }
  return files;
}

/** What the pull request changes: `git diff --name-status -M base...head`, from their merge base. */
export const changesOf = (repo, base, head) =>
  parseNameStatus(git(repo, ['diff', '--no-ext-diff', '--no-textconv', '--name-status', '-z', '-M', `${ref(base)}...${ref(head)}`]));

/** A file's bytes at a commit, exactly as git holds them, or null when there is no such file. */
export function blobAt(repo, r, path) {
  try {
    return git(repo, ['cat-file', 'blob', `${commitOf(repo, r)}:${path}`], { buffer: true });
  } catch {
    return null;
  }
}

/**
 * Everything the checks need from a pull request in repo between base and head: the changes, the head's files and
 * modes, the files a theme id could clash with (the base branch's, less what the pull request removes, and the
 * pull request's own), and a reader for the head's files as UTF-8 text (it throws for a missing file).
 */
export function readPr(repo, base, head) {
  const changes = changesOf(repo, base, head);
  const headTree = treeOf(repo, head);
  const modes = new Map(headTree.map((f) => [f.path, f.mode]));
  const gone = new Set(changes.flatMap((c) => (c.status === 'D' ? [c.path] : c.status === 'R' ? [c.from] : [])));
  const tree = [...new Set([...treeOf(repo, base).map((f) => f.path).filter((p) => !gone.has(p)), ...modes.keys()])];
  const headId = commitOf(repo, head);
  const readFile = (path) => {
    const b = git(repo, ['cat-file', 'blob', `${headId}:${path}`], { buffer: true });
    return b.toString('utf8');
  };
  return { changes, modes, tree, readFile, modeOf: (p) => modes.get(p) };
}
