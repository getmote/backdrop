// Checks a pull request's changes. Run from the pull request's checkout:
//   node scripts/check-pr.mjs <base-ref> <author-login>
// Prints one error per line and exits 1 on any; prints "ok" otherwise.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { checkPr, parseMaintainers, parseNameStatus } from './check.mjs';

const [base, author] = process.argv.slice(2);
if (!base || !author) {
  console.error('usage: node scripts/check-pr.mjs <base-ref> <author-login>');
  process.exit(2);
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const changes = parseNameStatus(git('diff', '--name-status', '-z', '-M', `${base}...HEAD`));
const tree = git('ls-files', '-z').split('\0').filter(Boolean);
// From the base branch, never the pull request's own copy: a pull request must not make its author a maintainer.
const maintainers = parseMaintainers(git('show', `${base}:MAINTAINERS`));

const errors = checkPr(changes, author, maintainers, (p) => readFileSync(p, 'utf8'), tree);
if (errors.length) {
  for (const e of errors) console.log(e);
  process.exit(1);
}
console.log(`ok (${changes.length} changed file${changes.length === 1 ? '' : 's'})`);
