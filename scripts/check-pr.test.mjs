// The gate's way of running the checks: the base branch's scripts read a pull request held in a separate bare repo,
// as git objects, with MAINTAINERS from the base folder. These tests build that layout with real git.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packText } from './testkit.mjs';
import { parseArgs, readPr } from './gitdata.mjs';

const cli = fileURLToPath(new URL('./check-pr.mjs', import.meta.url));
const themesCli = fileURLToPath(new URL('./check-themes.mjs', import.meta.url));
const BOSS = 'boss 1001\n';
const entry = (repo = 'mira/night-train') => JSON.stringify({ repo, sha: 'a'.repeat(40), name: 'Night Train', command: '/night-train' });
const git = (cwd, args, input) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8', input });

/**
 * A work repo with a base commit on main and a pull request branch, fetched into a bare repo the way gate.yml does
 * (refs/gate/base and refs/gate/head), and a base folder holding MAINTAINERS. edit(write, work) makes the pull request
 * (returning 'staged' when it set up git's index itself).
 * after(write, work), when given, adds a commit to main after the pull request branched.
 */
function layout(edit, { maintainers = BOSS, after } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'gate-'));
  const work = join(root, 'work');
  const pr = join(root, 'pr.git');
  const base = join(root, 'base');
  mkdirSync(work);
  mkdirSync(base);
  const write = (p, text) => { mkdirSync(dirname(join(work, p)), { recursive: true }); writeFileSync(join(work, p), text); };
  git(work, ['init', '-q', '-b', 'main']);
  write('MAINTAINERS', maintainers);
  write('README.md', 'registry\n');
  git(work, ['add', '-A']);
  git(work, ['commit', '-q', '-m', 'base']);
  writeFileSync(join(base, 'MAINTAINERS'), maintainers);
  git(work, ['checkout', '-q', '-b', 'pr']);
  if (edit(write, work) !== 'staged') git(work, ['add', '-A']);
  git(work, ['commit', '-q', '--allow-empty', '-m', 'pr']);
  if (after) {
    git(work, ['checkout', '-q', 'main']);
    after(write, work);
    git(work, ['add', '-A']);
    git(work, ['commit', '-q', '-m', 'later on main']);
  }
  git(root, ['init', '-q', '--bare', pr]);
  git(pr, ['fetch', '-q', '--no-tags', work, '+main:refs/gate/base', '+pr:refs/gate/head']);
  return { root, pr, base, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

const REFS = (l) => ['--repo', l.pr, '--base', 'refs/gate/base', '--head', 'refs/gate/head'];
const gate = (l, author, id, extra = ['--maintainers', join(l.base, 'MAINTAINERS')]) =>
  spawnSync(process.execPath, [cli, ...REFS(l), '--author', author, '--author-id', id, ...extra], { cwd: l.root, encoding: 'utf8' });

test('parseArgs takes --name value pairs and refuses anything else', () => {
  assert.deepEqual(parseArgs(['--repo', 'x', '--author-id', '12'], ['repo', 'author-id']), { repo: 'x', 'author-id': '12' });
  assert.equal(parseArgs(['--repo'], ['repo']), null, 'a missing value');
  assert.equal(parseArgs(['--repo', 'x', '--repo', 'y'], ['repo']), null, 'twice');
  assert.equal(parseArgs(['--evil', 'x'], ['repo']), null, 'unknown');
  assert.equal(parseArgs(['repo', 'x'], ['repo']), null, 'not an option');
  assert.equal(parseArgs(['--__proto__', 'x'], ['repo']), null);
});

test('the gate reads a community pull request from the bare repo and passes it', () => {
  const l = layout((write) => { write('themes/mira/night-train.json', entry()); write('motes/mira/pebble.mote', packText()); });
  try {
    const r = gate(l, 'mira', '2002');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /ok \(2 changed files\)/);
  } finally { l.cleanup(); }
});

test('MAINTAINERS comes from the base folder, so a pull request cannot add its own author', () => {
  const l = layout((write) => write('MAINTAINERS', `${BOSS}mallory 6666\n`));
  try {
    const r = gate(l, 'mallory', '6666');
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /MAINTAINERS: only maintainers/);
    assert.equal(gate(l, 'mallory', '6666', []).status, 1, 'without --maintainers it is read from the base ref, not the pull request');
  } finally { l.cleanup(); }
});

test('a maintainer is matched by id: the same login with another id is not one', () => {
  const l = layout((write) => write('scripts/x.mjs', 'export {}\n'));
  try {
    assert.equal(gate(l, 'boss', '1001').status, 0, 'the real maintainer');
    const taken = gate(l, 'boss', '9999');
    assert.equal(taken.status, 1, 'a freed login taken over by someone else');
    assert.match(taken.stdout, /scripts\/x\.mjs: only maintainers/);
    for (const id of ['', 'boss', '1001 ', '0x3e9']) assert.notEqual(gate(l, 'boss', id).status, 0, JSON.stringify(id));
  } finally { l.cleanup(); }
});

test('a MAINTAINERS line without an id makes nobody a maintainer', () => {
  const l = layout((write) => write('scripts/x.mjs', 'export {}\n'), { maintainers: 'boss\n' });
  try {
    const r = gate(l, 'boss', '1001');
    assert.equal(r.status, 1);
    assert.match(r.stdout, /boss without a numeric id/);
  } finally { l.cleanup(); }
});

test('bad arguments exit 2', () => {
  assert.equal(spawnSync(process.execPath, [cli, 'main', 'mira'], { encoding: 'utf8' }).status, 2, 'the old positional form');
  assert.equal(spawnSync(process.execPath, [cli, '--base', 'main', '--author', 'mira'], { encoding: 'utf8' }).status, 2, 'no --author-id');
});

test('a link in a data folder is refused, never followed', () => {
  // A 120000 (link) entry made with git plumbing, so this runs on Windows too.
  const l = layout((write, work) => {
    const blob = git(work, ['hash-object', '-w', '--stdin'], '../../README.md').trim();
    git(work, ['update-index', '--add', '--cacheinfo', `120000,${blob},motes/mira/pebble.mote`]);
    return 'staged';
  });
  try {
    const r = gate(l, 'mira', '2002');
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /motes\/mira\/pebble\.mote: must be a plain file/);
  } finally { l.cleanup(); }
});

test('the pull request is read as git objects: its own .gitattributes changes nothing', () => {
  // eol=crlf would put CRs into a working tree; the bare repo has none, so the bytes read are the blob's.
  const l = layout((write) => { write('.gitattributes', '* text eol=crlf\n'); write('themes/mira/night-train.json', entry()); });
  try {
    const pr = readPr(l.pr, 'refs/gate/base', 'refs/gate/head');
    assert.equal(pr.readFile('themes/mira/night-train.json'), entry());
    assert.equal(pr.modeOf('themes/mira/night-train.json'), '100644');
  } finally { l.cleanup(); }
});

test('a theme id taken on the base branch is caught when the pull request branched before it', () => {
  const l = layout((write) => write('themes/mira/night-train.json', entry()), { after: (write) => write('themes/lin/night-train.json', entry('lin/night-train')) });
  try {
    const r = gate(l, 'mira', '2002');
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /the theme id night-train is taken by lin/);
  } finally { l.cleanup(); }
});

test('refs that look like options or ranges are refused', () => {
  const l = layout(() => {});
  try {
    for (const head of ['--output=x', 'refs/gate/base..refs/gate/head']) {
      const r = spawnSync(process.execPath, [cli, '--repo', l.pr, '--base', 'refs/gate/base', '--head', head, '--author', 'mira', '--author-id', '2002'], { encoding: 'utf8' });
      assert.equal(r.status, 1, head);
      assert.match(r.stdout, /could not read the pull request/);
    }
  } finally { l.cleanup(); }
});

test('check-themes finds the changed theme entries in the bare repo itself', () => {
  const l = layout((write) => {
    write('themes/mira/night-train.json', entry());
    write('themes/mira/notes.txt', 'not an entry\n');
    write('motes/mira/pebble.mote', packText());
  });
  const none = layout((write) => write('motes/mira/pebble.mote', packText()));
  try {
    const c = spawnSync(process.execPath, [themesCli, ...REFS(l), '--count'], { encoding: 'utf8' });
    assert.equal(c.status, 0, c.stderr);
    assert.equal(c.stdout.trim(), '1');
    const r = spawnSync(process.execPath, [themesCli, ...REFS(none), '--author-id', '2002'], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /no theme entries changed/);
    assert.equal(spawnSync(process.execPath, [themesCli, ...REFS(l)], { encoding: 'utf8' }).status, 2, 'neither --author-id nor --count');
    assert.equal(spawnSync(process.execPath, [themesCli, ...REFS(l), '--count', '--author-id', '2002'], { encoding: 'utf8' }).status, 2, 'both');
    assert.equal(spawnSync(process.execPath, [themesCli, ...REFS(l), '--dir', '.'], { encoding: 'utf8' }).status, 2, 'two modes');
  } finally { l.cleanup(); none.cleanup(); }
});

test('check-themes gives the maintainer path by id only, with MAINTAINERS from the base folder', () => {
  // The entry is invalid (a short sha), so it fails before any clone and the test stays offline; the label still
  // says which path the theme took. The pull request also tries to add its author to MAINTAINERS.
  const bad = JSON.stringify({ repo: 'boss/tide', sha: 'abc', name: 'Tide', command: '/tide' });
  const l = layout((write) => { write('themes/boss/tide.json', bad); write('MAINTAINERS', `${BOSS}mallory 6666\n`); });
  const themes = (id) => spawnSync(process.execPath, [themesCli, ...REFS(l), '--author-id', id, '--maintainers', join(l.base, 'MAINTAINERS')], { encoding: 'utf8' });
  try {
    const own = themes('1001');
    assert.equal(own.status, 1);
    assert.match(own.stdout, /themes\/boss\/tide\.json \(maintainer: draw-only scan\)/);
    assert.match(own.stdout, /sha must be the full 40-character commit id/);
    for (const id of ['9999', '6666', '', 'boss']) {
      const r = themes(id);
      if (id === '') { assert.equal(r.status, 2, 'an empty id is a usage error'); continue; }
      assert.match(r.stdout, /themes\/boss\/tide\.json \(community: the template/, `id ${JSON.stringify(id)}`);
    }
  } finally { l.cleanup(); }
});
