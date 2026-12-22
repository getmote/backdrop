// Keeps the browser check's corpus honest (tools/scene-corpus.mjs, rendered by tools/scene-render-check.py): every
// scene in it passes checkSvg, every control fails it, and the variants use every element checkSvg allows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkSvg, ELEMENTS } from './svg.mjs';
import { controls, corpus, variants } from '../tools/scene-corpus.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

test('every corpus scene passes checkSvg and every control fails it', async () => {
  const c = await corpus();
  for (const s of c.scenes) assert.deepEqual(checkSvg(s.svg), [], s.name);
  for (const s of c.controls) assert.ok(checkSvg(s.svg).length, `${s.name} passed checkSvg`);
  const house = readdirSync(join(ROOT, 'plugins', 'backdrops', 'hooks', 'scenes')).filter((f) => f.endsWith('.ts'));
  assert.equal(c.scenes.filter((s) => s.name.startsWith('house/')).length, house.length);
  assert.ok(c.scenes.some((s) => s.name.startsWith('template/')));
  assert.ok(new Set(controls().map((s) => s.expect)).size === 2);
});

test('the variants use every element checkSvg allows', () => {
  const all = variants().map((v) => v.svg).join('\n');
  const missing = [...ELEMENTS].filter((el) => !new RegExp(`<${el}[\\s/>]`).test(all));
  assert.deepEqual(missing, []);
});
