// Checks a pull request's changes: paths, ownership and file contents.
//   node scripts/check-pr.mjs --base <ref> --author <login> --author-id <id> [--repo <git dir>] [--head <ref>]
//                             [--maintainers <file>]
// The pull request is read from the repo at --repo (default: the current folder) as git objects between --base and
// --head (default HEAD), never from a working tree. The gate runs the base branch's copy of this script on a bare
// repo holding the pull request, with --maintainers pointing at the base branch's MAINTAINERS; without it, MAINTAINERS
// is read from <base> in the repo, never from the pull request. --author-id is the author's numeric GitHub id: only
// an id listed in MAINTAINERS makes the author a maintainer, and a missing or malformed one fails closed.
// Prints one error per line and exits 1 on any; prints "ok" otherwise. Exits 2 on bad arguments.
import { readFileSync } from 'node:fs';
import { HANDLE, checkPr, isMaintainer, parseMaintainers } from './check.mjs';
import { blobAt, parseArgs, readPr } from './gitdata.mjs';

const USAGE = 'usage: node scripts/check-pr.mjs --base <ref> --author <login> --author-id <id> [--repo <git dir>] [--head <ref>] [--maintainers <file>]';

const args = parseArgs(process.argv.slice(2), ['repo', 'base', 'head', 'author', 'author-id', 'maintainers']);
if (!args || !args.base || !args.author || args['author-id'] === undefined || !HANDLE.test(args.author)) {
  console.error(USAGE);
  process.exit(2);
}
const repo = args.repo ?? '.';
const head = args.head ?? 'HEAD';

let maintainersText;
if (args.maintainers !== undefined) {
  try { maintainersText = readFileSync(args.maintainers, 'utf8'); } catch { maintainersText = null; }
} else {
  maintainersText = blobAt(repo, args.base, 'MAINTAINERS')?.toString('utf8') ?? null;
}
const maintainers = maintainersText === null ? null : parseMaintainers(maintainersText);
if (!maintainers) console.log('note: could not read MAINTAINERS; nobody counts as a maintainer');
else for (const m of maintainers) if (m.id === null) console.log(`note: MAINTAINERS lists ${m.login} without a numeric id; that line makes nobody a maintainer`);
const maintainer = isMaintainer(args['author-id'], maintainers);

let pr;
try {
  pr = readPr(repo, args.base, head);
} catch (e) {
  console.log(`could not read the pull request from git: ${String(e.stderr ?? e.message).trim()}`);
  process.exit(1);
}
const errors = checkPr(pr.changes, args.author, maintainer, pr.readFile, pr.tree, { modeOf: pr.modeOf });
if (errors.length) {
  for (const e of errors) console.log(e);
  process.exit(1);
}
console.log(`ok (${pr.changes.length} changed file${pr.changes.length === 1 ? '' : 's'}${maintainer ? ', by a maintainer' : ''})`);
