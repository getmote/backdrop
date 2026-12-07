import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkChange, checkPr, entryHandle, isMaintainer, parseMaintainers, reviewPath, validateThemeEntry, validateMaker, parseNameStatus, reservedByClaudeCode } from './check.mjs';
import { packText } from './testkit.mjs';

const M = ['BreadBanana-T'];
const SHA = 'a'.repeat(40);
const entry = (over = {}) => JSON.stringify({ repo: 'mira/night-train', sha: SHA, name: 'Night Train', command: '/night-train', ...over });
const has = (errors, text) => assert.ok(errors.some((e) => e.includes(text)), `expected an error with "${text}", got ${JSON.stringify(errors)}`);

test('own mote ok', () => {
  assert.deepEqual(checkChange({ status: 'A', path: 'motes/mira/pebble.mote' }, 'mira', M), []);
});

test('other folder rejected', () => {
  has(checkChange({ status: 'M', path: 'motes/lin/x.mote' }, 'mira', M), 'motes/lin/x.mote: only lin can change this folder');
});

test('handle case', () => {
  assert.deepEqual(checkChange({ status: 'A', path: 'motes/mira-k/pebble.mote' }, 'Mira-K', M), []);
});

test('maintainer may touch anything', () => {
  assert.deepEqual(checkChange({ status: 'M', path: 'motes/lin/pebble.mote' }, 'breadbanana-t', M), []);
  assert.deepEqual(checkChange({ status: 'M', path: 'index.json' }, 'BreadBanana-T', M), []);
  assert.deepEqual(checkChange({ status: 'A', path: '.github/workflows/x.yml' }, 'BreadBanana-T', M), []);
});

test('rename out of another folder', () => {
  const e = checkChange({ status: 'R', from: 'motes/lin/a.mote', path: 'motes/mira/a.mote' }, 'mira', M);
  has(e, 'motes/lin/a.mote: only lin can change this folder');
});

test('delete of own file ok, of another rejected', () => {
  assert.deepEqual(checkChange({ status: 'D', path: 'motes/mira/pebble.mote' }, 'mira', M), []);
  has(checkChange({ status: 'D', path: 'motes/lin/pebble.mote' }, 'mira', M), 'only lin can change this folder');
});

test('bad slug', () => {
  has(checkChange({ status: 'A', path: 'motes/mira/My Mote.mote' }, 'mira', M), 'motes/mira/My Mote.mote: the name');
});

test('wrong extension', () => {
  has(checkChange({ status: 'A', path: 'motes/mira/a.png' }, 'mira', M), 'motes/mira/a.png: only .mote files go in motes/');
});

test('wrong depth and bad handle', () => {
  has(checkChange({ status: 'A', path: 'motes/pebble.mote' }, 'mira', M), 'motes/<your GitHub login>/<name>.mote');
  has(checkChange({ status: 'A', path: 'motes/mi_ra/pebble.mote' }, 'mi_ra', M), 'is not a GitHub login');
  has(checkChange({ status: 'A', path: 'makers/mira/x.json' }, 'mira', M), 'makers/<your GitHub login>.json');
});

test('top-level files blocked', () => {
  has(checkChange({ status: 'M', path: 'index.json' }, 'mira', M), 'index.json: only maintainers');
  has(checkChange({ status: 'A', path: '.github/workflows/x.yml' }, 'mira', M), '.github/workflows/x.yml: only maintainers');
  has(checkChange({ status: 'A', path: 'motes/.gitkeep' }, 'mira', M), 'only maintainers');
});

test('theme entry ok', () => {
  assert.deepEqual(validateThemeEntry(entry(), 'night-train'), []);
});

test('sha must be 40 hex', () => {
  has(validateThemeEntry(entry({ sha: 'g'.repeat(40) }), 'night-train'), 'sha');
  has(validateThemeEntry(entry({ sha: 'abc123' }), 'night-train'), 'sha');
  has(validateThemeEntry(entry({ sha: SHA.toUpperCase() }), 'night-train'), 'sha');
});

test('reserved theme id', () => {
  has(validateThemeEntry(entry({ command: '/backdrop' }), 'backdrop'), 'reserved');
  has(validateThemeEntry(entry({ command: '/backdrops' }), 'backdrops'), 'reserved');
});

test('theme ids Claude Code keeps for Anthropic are refused', () => {
  for (const id of ['claude-night', 'anthropic-x', 'anthropics-x', 'cc-plugin-x', 'claude', 'anthropic', 'anthropics', 'claude-code', 'claude-mods', 'night-claude-official', 'official-anthropic']) {
    assert.equal(reservedByClaudeCode(id), true, id);
    has(validateThemeEntry(entry({ command: `/${id}` }), id), 'Claude Code keeps');
  }
  for (const id of ['claudette', 'night-claude', 'my-anthropic-sky', 'official-ish', 'clauded-x']) {
    assert.equal(reservedByClaudeCode(id), false, id);
  }
  assert.deepEqual(validateThemeEntry(entry({ command: '/night-claude' }), 'night-claude'), []);
});

test('a reserved theme id fails the pull request check', () => {
  const errors = checkPr([{ status: 'A', path: 'themes/mira/claude-night.json' }], 'mira', M, () => entry({ command: '/claude-night' }));
  has(errors, 'themes/mira/claude-night.json: the theme id claude-night is a name Claude Code keeps');
});

test('command must match file', () => {
  has(validateThemeEntry(entry(), 'night'), 'command must be /night');
});

test('theme entry extra key', () => {
  has(validateThemeEntry(entry({ hooks: 'x' }), 'night-train'), 'unknown key "hooks"');
});

test('theme entry bad repo, name and JSON', () => {
  has(validateThemeEntry(entry({ repo: 'https://github.com/mira/x' }), 'night-train'), 'repo');
  has(validateThemeEntry(entry({ name: '' }), 'night-train'), 'name');
  has(validateThemeEntry('{', 'night-train'), 'not valid JSON');
  const missing = JSON.parse(entry());
  delete missing.sha;
  has(validateThemeEntry(JSON.stringify(missing), 'night-train'), 'needs "sha"');
});

test('makers file ok', () => {
  assert.deepEqual(validateMaker(JSON.stringify({ site: 'https://mira.design', line: 'Night themes.' })), []);
  assert.deepEqual(validateMaker(JSON.stringify({ name: 'Mira K' })), []);
});

test('makers file rejects bad fields', () => {
  has(validateMaker(JSON.stringify({ site: 'http://mira.design' })), 'site');
  has(validateMaker(JSON.stringify({ line: 'x'.repeat(81) })), 'line');
  has(validateMaker(JSON.stringify({ name: 'x'.repeat(41) })), 'name');
  has(validateMaker(JSON.stringify({ email: 'a@b.c' })), 'unknown key "email"');
});

test('checkPr reads and validates changed files', () => {
  const files = {
    'motes/mira/pebble.mote': packText(),
    'motes/mira/bad.mote': packText({ fps: 99 }),
    'themes/mira/night-train.json': entry(),
    'makers/mira.json': '{"line":"Hi"}',
  };
  const changes = Object.keys(files).map((path) => ({ status: 'A', path }));
  const e = checkPr(changes, 'mira', M, (p) => files[p]);
  assert.deepEqual(e, ['motes/mira/bad.mote: Frame rate must be 1 to 30.']);
});

test('checkPr reports a missing file instead of crashing', () => {
  const e = checkPr([{ status: 'A', path: 'motes/mira/pebble.mote' }], 'mira', M, () => { throw new Error('ENOENT'); });
  has(e, 'motes/mira/pebble.mote: could not read');
});

test('theme id taken by another handle', () => {
  const files = { 'themes/mira/night-train.json': entry() };
  const tree = ['themes/lin/night-train.json', 'themes/mira/night-train.json'];
  const e = checkPr([{ status: 'A', path: 'themes/mira/night-train.json' }], 'mira', M, (p) => files[p], tree);
  has(e, 'themes/mira/night-train.json: the theme id night-train is taken by lin');
});

test('parseNameStatus reads git diff -z output', () => {
  const out = 'A\0motes/mira/a b.mote\0R087\0motes/lin/x.mote\0motes/mira/x.mote\0D\0makers/mira.json\0C100\0a.json\0b.json\0T\0c.json\0';
  assert.deepEqual(parseNameStatus(out), [
    { status: 'A', path: 'motes/mira/a b.mote' },
    { status: 'R', from: 'motes/lin/x.mote', path: 'motes/mira/x.mote' },
    { status: 'D', path: 'makers/mira.json' },
    { status: 'A', path: 'b.json' },
    { status: 'M', path: 'c.json' },
  ]);
});

test('maintainers file and review path', () => {
  assert.deepEqual(parseMaintainers('# who\r\nBreadBanana-T\n\n  Basaltlabs-app  \n'), ['BreadBanana-T', 'Basaltlabs-app']);
  const m = ['BreadBanana-T', 'Basaltlabs-app'];
  assert.equal(reviewPath('Basaltlabs-app', m), 'maintainer');
  assert.equal(reviewPath('basaltlabs-app', m), 'maintainer', 'GitHub logins ignore case');
  assert.equal(reviewPath('mira', m), 'template');
  assert.equal(reviewPath('Basaltlabs-app', null), 'template', 'an unread list fails closed');
  assert.equal(reviewPath(null, m), 'template');
  assert.equal(reviewPath('Basaltlabs-app/../x', m), 'template');
  assert.equal(isMaintainer('breadbanana-t', m), true);
});

test('entryHandle reads the handle of a theme entry path only', () => {
  assert.equal(entryHandle('themes/Basaltlabs-app/deep-signal.json'), 'Basaltlabs-app');
  assert.equal(entryHandle('themes\\mira\\night-train.json'), 'mira');
  assert.equal(entryHandle('themes/mira/x/night-train.json'), null);
  assert.equal(entryHandle('makers/mira.json'), null);
  assert.equal(entryHandle('./themes/mira/night-train.json'), null);
});
