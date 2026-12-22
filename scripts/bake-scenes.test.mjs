import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BAKED, ROOT, bake, escapeTemplate, sceneIds, stale } from './bake-scenes.mjs';
import { checkSvg } from './svg.mjs';
import { cook, lex } from './theme.mjs';

const REGISTER = join(ROOT, 'plugins', 'backdrops', 'hooks', 'register.tsx');

test('the baked scenes are up to date with their generators', async () => {
  assert.deepEqual(await stale(), [], 'run node scripts/bake-scenes.mjs');
});

test('a bake is the same twice', async () => {
  assert.deepEqual([...(await bake())], [...(await bake())]);
});

test('escapeTemplate reads back as the text it was given', () => {
  for (const s of ['plain', 'a\\b', 'a`b', '${x}', '$${x}', '\\${', 'a\r\nb', '\\`', '$', '{}']) {
    assert.equal(cook(escapeTemplate(s)).text, s, JSON.stringify(s));
  }
});

test('each baked file is one plain scene literal that passes checkSvg', () => {
  for (const id of sceneIds()) {
    const text = readFileSync(join(BAKED, `${id}.ts`), 'utf8');
    const { lits } = lex(text);
    assert.equal(lits.length, 1, `${id}: one literal`);
    assert.equal(lits[0].subst, false, `${id}: no \${...}`);
    assert.deepEqual(checkSvg(cook(lits[0].parts[0]).text), [], id);
  }
});

// The <Svg> branch in ui.render is the one place a wrong picture could get past the scan and the types, so each
// theme id must draw the scene imported from its own baked file, and THEMES must name the same one.
test('register.tsx draws each theme with the scene baked for its id', () => {
  const src = readFileSync(REGISTER, 'utf8');
  const imports = new Map([...src.matchAll(/^import \{ SCENE as ([A-Z_]+) \} from '\.\/scenes\/([a-z0-9-]+)'$/gm)].map((m) => [m[1], m[2]]));
  const listed = [...src.matchAll(/^ {4}id: '([a-z0-9-]+)',[\s\S]*?^ {4}scene: ([A-Z_]+),$/gm)].map((m) => [m[1], m[2]]);
  const drawn = [...src.matchAll(/case '([a-z0-9-]+)':\s*return <Svg source=\{([A-Z_]+)\}/g)].map((m) => [m[1], m[2]]);
  const ids = sceneIds();
  assert.deepEqual(listed.map(([id]) => id).sort(), ids, 'THEMES lists every baked scene, and only those');
  assert.deepEqual(drawn.map(([id]) => id).sort(), ids, 'ui.render has one branch per theme');
  assert.deepEqual([...imports.values()].sort(), ids, 'one import per baked scene');
  for (const [id, name] of listed) assert.equal(imports.get(name), id, `THEMES ${id} names the scene baked for it`);
  for (const [id, name] of drawn) assert.equal(imports.get(name), id, `ui.render draws ${id} with the scene baked for it`);
  assert.equal((lex(src).bare.match(/<\s*Svg\b/g) ?? []).length, ids.length + 1, 'no other <Svg> in code but the one for a downloaded background');
  assert.equal(src.match(/<Svg source=\{theme\.scene\}/g)?.length, 1);
  const named = [...src.matchAll(/case '([a-z0-9-]+)':\s*return '([a-z0-9-]+)'/g)];
  assert.deepEqual(named.map((m) => m[1]).sort(), ids, 'idOf names every theme');
  for (const m of named) assert.equal(m[2], m[1], `idOf gives ${m[1]} its own id`);
  assert.deepEqual(readdirSync(BAKED).sort(), ids.map((id) => `${id}.ts`), 'nothing else in hooks/scenes');
});
