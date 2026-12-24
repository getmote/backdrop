import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { buildIndex, buildMarketplace, keepStamp, LOCAL_PLUGINS } from './build.mjs';
import { packObj, packText, png } from './testkit.mjs';

const NOW = '2026-11-30T12:00:00Z';
const SHA = 'c'.repeat(40);
const entry = (id, over = {}) => JSON.stringify({ repo: `mira/${id}`, sha: SHA, name: 'Night Train', command: `/${id}`, ...over });
const input = (over = {}) => ({ motes: [], themes: [], makers: [], profiles: {}, now: NOW, ...over });

test('empty input gives empty lists', () => {
  const idx = buildIndex(input());
  assert.deepEqual(idx, { version: 1, updated: NOW, makers: [], motes: [], themes: [], skipped: [] });
});

test('mote entry fields', () => {
  const first = png(24, 24, { noise: true });
  const p = packObj();
  p.moods.idle = [first, png(24, 24)];
  const text = JSON.stringify(p);
  const idx = buildIndex(input({ motes: [{ path: 'motes/mira/pebble.mote', text, commit: 'f'.repeat(40), added: '2026-11-29' }] }));
  assert.deepEqual(idx.motes, [{
    id: 'mira/pebble', name: 'Pebble', author: 'mira', size: 24, fps: 10, path: 'motes/mira/pebble.mote',
    commit: 'f'.repeat(40), sha256: createHash('sha256').update(text).digest('hex'), added: '2026-11-29', preview: first,
  }]);
});

test('theme entry fields', () => {
  const idx = buildIndex(input({ themes: [{ path: 'themes/mira/night-train.json', text: entry('night-train'), added: '2026-11-28' }] }));
  assert.deepEqual(idx.themes, [{
    id: 'night-train', name: 'Night Train', author: 'mira', repo: 'mira/night-train', sha: SHA, command: '/night-train',
    preview: `https://raw.githubusercontent.com/mira/night-train/${SHA}/preview.png`, added: '2026-11-28',
  }]);
});

test('maker from profile, file overrides', () => {
  const motes = [{ path: 'motes/mira/pebble.mote', text: packText(), commit: SHA, added: '2026-10-02' }];
  const themes = [{ path: 'themes/mira/night-train.json', text: entry('night-train'), added: '2026-11-28' }];
  const profiles = { mira: { name: 'Mira K', avatar: 'https://avatars.githubusercontent.com/u/1', bio: 'Draws.', site: 'https://a.dev' } };
  let idx = buildIndex(input({ motes, themes, profiles, makers: [{ path: 'makers/mira.json', text: '{"line":"Hi"}' }] }));
  assert.deepEqual(idx.makers, [{ handle: 'mira', name: 'Mira K', avatar: 'https://avatars.githubusercontent.com/u/1', site: 'https://a.dev', line: 'Hi', since: '2026-10' }]);
  idx = buildIndex(input({ motes, profiles, makers: [{ path: 'makers/mira.json', text: '{"site":"https://mira.design","name":"Mira"}' }] }));
  assert.equal(idx.makers[0].site, 'https://mira.design');
  assert.equal(idx.makers[0].name, 'Mira');
  assert.equal(idx.makers[0].line, 'Draws.');
});

test('makers are listed only with published work, sorted by handle', () => {
  const motes = ['zed', 'Ann', 'mira'].map((h) => ({ path: `motes/${h}/pebble.mote`, text: packText(), commit: SHA, added: '2026-11-01' }));
  const idx = buildIndex(input({ motes, makers: [{ path: 'makers/nobody.json', text: '{"line":"x"}' }] }));
  assert.deepEqual(idx.makers.map((m) => m.handle), ['Ann', 'mira', 'zed']);
  assert.deepEqual(idx.makers[0], { handle: 'Ann', since: '2026-11' });
});

test('newest first', () => {
  const motes = [['a', '2026-11-01'], ['b', '2026-11-20'], ['c', '2026-11-10']].map(([s, added]) => ({ path: `motes/mira/${s}${s}.mote`, text: packText(), commit: SHA, added }));
  const themes = [['old-one', '2026-09-01'], ['new-one', '2026-11-29']].map(([id, added]) => ({ path: `themes/mira/${id}.json`, text: entry(id), added }));
  const idx = buildIndex(input({ motes, themes }));
  assert.deepEqual(idx.motes.map((m) => m.id), ['mira/bb', 'mira/cc', 'mira/aa']);
  assert.deepEqual(idx.themes.map((t) => t.id), ['new-one', 'old-one']);
});

test('marketplace pins sha', () => {
  const themes = [{ path: 'themes/mira/night-train.json', text: entry('night-train'), added: '2026-11-28' }];
  assert.deepEqual(buildMarketplace(buildIndex(input({ themes }))), {
    name: 'backdrop',
    owner: { name: 'BasaltLabs' },
    description: 'Animated themes for Claude Code, from the Backdrop community.',
    plugins: [
      { name: 'backdrops', displayName: 'Backdrops', source: './plugins/backdrops', description: 'An open gallery of animated backgrounds for Claude Desktop. Pick one, paste its command, and it moves behind your chat. Or make your own for free and share it.' },
      { name: 'night-train', source: { source: 'url', url: 'https://github.com/mira/night-train.git', sha: SHA }, description: 'Night Train by mira' },
    ],
    renames: { backdrop: 'backdrops' },
  });
});

test('marketplace keeps the in-repo plugin with no themes', () => {
  const m = buildMarketplace(buildIndex(input({})));
  assert.deepEqual(m.plugins.map((p) => [p.name, p.source]), [['backdrops', './plugins/backdrops']]);
});

test('invalid files skipped', () => {
  const idx = buildIndex(input({
    motes: [
      { path: 'motes/mira/bad.mote', text: packText({ fps: 0 }), commit: SHA, added: '2026-11-01' },
      { path: 'motes/mira/x y.mote', text: packText(), commit: SHA, added: '2026-11-01' },
    ],
    themes: [{ path: 'themes/mira/night.json', text: entry('night-train'), added: '2026-11-01' }],
    makers: [{ path: 'makers/mira.json', text: '{"email":"x"}' }],
  }));
  assert.deepEqual(idx.motes, []);
  assert.deepEqual(idx.themes, []);
  assert.deepEqual(idx.skipped.map((s) => s.path), ['motes/mira/bad.mote', 'motes/mira/x y.mote', 'themes/mira/night.json', 'makers/mira.json']);
  assert.match(idx.skipped[0].error, /Frame rate/);
});

test('a theme id used twice keeps the first one added', () => {
  const themes = [
    { path: 'themes/lin/night-train.json', text: entry('night-train', { repo: 'lin/nt' }), added: '2026-11-20' },
    { path: 'themes/mira/night-train.json', text: entry('night-train'), added: '2026-11-01' },
  ];
  const idx = buildIndex(input({ themes }));
  assert.deepEqual(idx.themes.map((t) => t.author), ['mira']);
  assert.deepEqual(idx.skipped, [{ path: 'themes/lin/night-train.json', error: 'the theme id night-train is taken by mira' }]);
});

test('keepStamp keeps the old time when nothing else changed', () => {
  const prev = buildIndex(input({ now: '2026-11-01T00:00:00Z' }));
  const same = buildIndex(input());
  assert.equal(keepStamp(same, prev).updated, '2026-11-01T00:00:00Z');
  const changed = buildIndex(input({ motes: [{ path: 'motes/mira/pebble.mote', text: packText(), commit: SHA, added: '2026-11-30' }] }));
  assert.equal(keepStamp(changed, prev).updated, NOW);
  assert.equal(keepStamp(same, null).updated, NOW);
});

test('a Mote entry carries moodFps when the pack has it', () => {
  const text = packText({ moodFps: { sleep: 2 } });
  const idx = buildIndex(input({ motes: [{ path: 'motes/mira/pebble.mote', text, commit: 'f'.repeat(40), added: '2026-11-29' }] }));
  assert.deepEqual(idx.motes[0].moodFps, { sleep: 2 });
});

test('each in-repo plugin agrees with its manifest, and its hooks module draws under that name', async () => {
  const { readFileSync, existsSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  for (const p of LOCAL_PLUGINS) {
    const dir = fileURLToPath(new URL(`../${p.source.replace(/^\.\//, '')}/`, import.meta.url));
    const manifest = JSON.parse(readFileSync(`${dir}.claude-plugin/plugin.json`, 'utf8'));
    assert.equal(manifest.name, p.name, `${p.source}: plugin.json names "${manifest.name}"`);
    const register = `${dir}hooks/register.tsx`;
    if (!existsSync(register)) continue;
    // The Backdrop render site passes the plugin's bare name as props.plugin; a wrong constant draws no scene.
    const named = /^const PLUGIN = '([^']+)'$/m.exec(readFileSync(register, 'utf8'))?.[1];
    assert.equal(named, p.name, `${p.source}: register.tsx draws for "${named}"`);
  }
});
