import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkChange, checkPr, entryHandle, isMaintainer, parseMaintainers, reviewPath, validateThemeEntry, validateMaker, parseNameStatus, reservedByClaudeCode } from './check.mjs';
import { readFileSync } from 'node:fs';
import { packText } from './testkit.mjs';

const SHA = 'a'.repeat(40);
const entry = (over = {}) => JSON.stringify({ repo: 'mira/night-train', sha: SHA, name: 'Night Train', command: '/night-train', ...over });
const has = (errors, text) => assert.ok(errors.some((e) => e.includes(text)), `expected an error with "${text}", got ${JSON.stringify(errors)}`);

test('own mote ok', () => {
  assert.deepEqual(checkChange({ status: 'A', path: 'motes/mira/pebble.mote' }, 'mira', false), []);
});

test('other folder rejected', () => {
  has(checkChange({ status: 'M', path: 'motes/lin/x.mote' }, 'mira', false), 'motes/lin/x.mote: only lin can change this folder');
});

test('handle case', () => {
  assert.deepEqual(checkChange({ status: 'A', path: 'motes/mira-k/pebble.mote' }, 'Mira-K', false), []);
});

test('maintainer may touch anything', () => {
  assert.deepEqual(checkChange({ status: 'M', path: 'motes/lin/pebble.mote' }, 'breadbanana-t', true), []);
  assert.deepEqual(checkChange({ status: 'M', path: 'index.json' }, 'BreadBanana-T', true), []);
  assert.deepEqual(checkChange({ status: 'A', path: '.github/workflows/x.yml' }, 'BreadBanana-T', true), []);
});

test('rename out of another folder', () => {
  const e = checkChange({ status: 'R', from: 'motes/lin/a.mote', path: 'motes/mira/a.mote' }, 'mira', false);
  has(e, 'motes/lin/a.mote: only lin can change this folder');
});

test('delete of own file ok, of another rejected', () => {
  assert.deepEqual(checkChange({ status: 'D', path: 'motes/mira/pebble.mote' }, 'mira', false), []);
  has(checkChange({ status: 'D', path: 'motes/lin/pebble.mote' }, 'mira', false), 'only lin can change this folder');
});

test('bad slug', () => {
  has(checkChange({ status: 'A', path: 'motes/mira/My Mote.mote' }, 'mira', false), 'motes/mira/My Mote.mote: the name');
});

test('wrong extension', () => {
  has(checkChange({ status: 'A', path: 'motes/mira/a.png' }, 'mira', false), 'motes/mira/a.png: only .mote files go in motes/');
});

test('wrong depth and bad handle', () => {
  has(checkChange({ status: 'A', path: 'motes/pebble.mote' }, 'mira', false), 'motes/<your GitHub login>/<name>.mote');
  has(checkChange({ status: 'A', path: 'motes/mi_ra/pebble.mote' }, 'mi_ra', false), 'is not a GitHub login');
  has(checkChange({ status: 'A', path: 'makers/mira/x.json' }, 'mira', false), 'makers/<your GitHub login>.json');
});

test('top-level files blocked', () => {
  has(checkChange({ status: 'M', path: 'index.json' }, 'mira', false), 'index.json: only maintainers');
  has(checkChange({ status: 'A', path: '.github/workflows/x.yml' }, 'mira', false), '.github/workflows/x.yml: only maintainers');
  has(checkChange({ status: 'A', path: 'motes/.gitkeep' }, 'mira', false), 'only maintainers');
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
  const errors = checkPr([{ status: 'A', path: 'themes/mira/claude-night.json' }], 'mira', false, () => entry({ command: '/claude-night' }));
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
  const e = checkPr(changes, 'mira', false, (p) => files[p]);
  assert.deepEqual(e, ['motes/mira/bad.mote: Frame rate must be 1 to 30.']);
});

test('checkPr reports a missing file instead of crashing', () => {
  const e = checkPr([{ status: 'A', path: 'motes/mira/pebble.mote' }], 'mira', false, () => { throw new Error('ENOENT'); });
  has(e, 'motes/mira/pebble.mote: could not read');
});

test('theme id taken by another handle', () => {
  const files = { 'themes/mira/night-train.json': entry() };
  const tree = ['themes/lin/night-train.json', 'themes/mira/night-train.json'];
  const e = checkPr([{ status: 'A', path: 'themes/mira/night-train.json' }], 'mira', false, (p) => files[p], tree);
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

test('theme id taken on the base branch or in the pull request, each owner named once', () => {
  const files = { 'themes/mira/night-train.json': entry() };
  const tree = ['themes/lin/night-train.json', 'themes/lin/night-train.json', 'themes/mira/night-train.json'];
  const e = checkPr([{ status: 'A', path: 'themes/mira/night-train.json' }], 'mira', false, (p) => files[p], tree);
  assert.deepEqual(e, ['themes/mira/night-train.json: the theme id night-train is taken by lin']);
});

test('data files must be plain files in git', () => {
  const files = { 'motes/mira/pebble.mote': packText(), 'themes/mira/night-train.json': entry() };
  const changes = Object.keys(files).map((path) => ({ status: 'A', path }));
  for (const mode of ['120000', '160000', '100755', undefined]) {
    const e = checkPr(changes, 'mira', false, (p) => files[p], [], { modeOf: () => mode });
    has(e, 'motes/mira/pebble.mote: must be a plain file');
    has(e, 'themes/mira/night-train.json: must be a plain file');
  }
  assert.deepEqual(checkPr(changes, 'mira', false, (p) => files[p], [], { modeOf: () => '100644' }), []);
});

const MAINTAINERS = '# who\r\nBreadBanana-T 251998384\n\n  Basaltlabs-app   273916896  \n';

test('MAINTAINERS lists a login and a numeric id a line', () => {
  assert.deepEqual(parseMaintainers(MAINTAINERS), [{ login: 'BreadBanana-T', id: '251998384' }, { login: 'Basaltlabs-app', id: '273916896' }]);
  assert.deepEqual(parseMaintainers('boss\nlin 0123\nmia 12 x\nkai -5\nzed 1e9\n'), [
    { login: 'boss', id: null }, { login: 'lin', id: null }, { login: 'mia', id: null }, { login: 'kai', id: null }, { login: 'zed', id: null },
  ]);
});

test('a maintainer is matched by numeric id, never by login', () => {
  const m = parseMaintainers(MAINTAINERS);
  assert.equal(isMaintainer('251998384', m), true);
  assert.equal(isMaintainer(251998384, m), true, 'a number from the event payload works too');
  assert.equal(isMaintainer('BreadBanana-T', m), false, 'a login is not an id');
  assert.equal(isMaintainer('999', m), false, 'someone who took over a freed login has another id');
  for (const bad of [undefined, null, '', '0', ' 251998384', '251998384 ', '+251998384', '2.5e8', 'NaN']) assert.equal(isMaintainer(bad, m), false, JSON.stringify(bad));
  assert.equal(isMaintainer('251998384', null), false, 'an unread list fails closed');
  assert.equal(isMaintainer('251998384', parseMaintainers('BreadBanana-T\n')), false, 'a line without an id fails closed');
});

test('review path: maintainer only for a maintainer by id, under a maintainer\'s login', () => {
  const m = parseMaintainers(MAINTAINERS);
  assert.equal(reviewPath('Basaltlabs-app', m, '273916896'), 'maintainer');
  assert.equal(reviewPath('basaltlabs-app', m, '273916896'), 'maintainer', 'GitHub logins ignore case');
  assert.equal(reviewPath('Basaltlabs-app', m, '999'), 'template', 'the same login with another id: a renamed account taken over');
  assert.equal(reviewPath('Basaltlabs-app', m, undefined), 'template', 'no id fails closed');
  assert.equal(reviewPath('Basaltlabs-app', m, '251998384'), 'maintainer', 'one maintainer changing another maintainer\'s theme');
  assert.equal(reviewPath('mira', m, '273916896'), 'template', 'a maintainer editing a community theme');
  assert.equal(reviewPath('Basaltlabs-app', null, '273916896'), 'template', 'an unread list fails closed');
  assert.equal(reviewPath('Basaltlabs-app', parseMaintainers('Basaltlabs-app\n'), '273916896'), 'template', 'a line without an id');
  assert.equal(reviewPath(null, m, '273916896'), 'template');
  assert.equal(reviewPath('Basaltlabs-app/../x', m, '273916896'), 'template');
});

test('the same login with another id is not a maintainer for ownership either', () => {
  const m = parseMaintainers(MAINTAINERS);
  has(checkChange({ status: 'M', path: 'index.json' }, 'BreadBanana-T', isMaintainer('999', m)), 'index.json: only maintainers');
  has(checkChange({ status: 'M', path: 'motes/lin/x.mote' }, 'BreadBanana-T', isMaintainer('999', m)), 'only lin can change this folder');
  assert.deepEqual(checkChange({ status: 'M', path: 'index.json' }, 'BreadBanana-T', isMaintainer('251998384', m)), []);
  assert.deepEqual(checkChange({ status: 'M', path: 'index.json' }, 'BreadBanana-T', 'yes'), ['index.json: only maintainers can change files outside motes/, themes/ and makers/'], 'only true counts');
});

test('the real MAINTAINERS file gives every maintainer an id', () => {
  const m = parseMaintainers(readFileSync(new URL('../MAINTAINERS', import.meta.url), 'utf8'));
  assert.ok(m.length >= 1);
  for (const { login, id } of m) assert.ok(id !== null, `${login} needs a numeric id`);
});

test('CODEOWNERS names every maintainer and leaves only the data folders unowned', () => {
  const m = parseMaintainers(readFileSync(new URL('../MAINTAINERS', import.meta.url), 'utf8'));
  const lines = readFileSync(new URL('../.github/CODEOWNERS', import.meta.url), 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  assert.deepEqual(lines[0].split(/\s+/), ['*', ...m.map((x) => `@${x.login}`)]);
  assert.deepEqual(lines.slice(1), ['/themes/', '/motes/', '/makers/']);
});

test('entryHandle reads the handle of a theme entry path only', () => {
  assert.equal(entryHandle('themes/Basaltlabs-app/deep-signal.json'), 'Basaltlabs-app');
  assert.equal(entryHandle('themes\\mira\\night-train.json'), 'mira');
  assert.equal(entryHandle('themes/mira/x/night-train.json'), null);
  assert.equal(entryHandle('makers/mira.json'), null);
  assert.equal(entryHandle('./themes/mira/night-train.json'), null);
});
