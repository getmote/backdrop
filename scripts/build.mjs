// Builds index.json (read by the site and the desktop app) and .claude-plugin/marketplace.json (read by /plugin)
// from the registry's files. Pure; publish.mjs gathers the files from git. Invalid files are listed in `skipped`,
// never published.
import { createHash } from 'node:crypto';
import { validateMote } from './mote.mjs';
import { classify, validateThemeEntry, validateMaker } from './check.mjs';

const lower = (s) => s.toLowerCase();
const newestFirst = (a, b) => (a.added < b.added ? 1 : a.added > b.added ? -1 : a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

/**
 * input: { motes: { path, text, commit, added }[], themes: { path, text, added }[], makers: { path, text }[],
 *          profiles: Record<handle, { name?, avatar?, bio?, site? }>, now: ISO time }
 */
export function buildIndex({ motes = [], themes = [], makers = [], profiles = {}, now }) {
  const skipped = [];
  const day = now.slice(0, 10);

  const moteOut = [];
  for (const f of motes) {
    const c = classify(f.path);
    if (c.kind !== 'mote') { skipped.push({ path: f.path, error: c.error ?? 'not a Mote path' }); continue; }
    const r = validateMote(f.text);
    if (!r.ok) { skipped.push({ path: f.path, error: r.error }); continue; }
    const p = r.pack;
    moteOut.push({
      id: `${c.handle}/${c.id}`, name: p.name, author: c.handle, size: p.size, fps: p.fps, ...(p.moodFps ? { moodFps: p.moodFps } : {}), path: f.path,
      commit: f.commit, sha256: createHash('sha256').update(f.text).digest('hex'), added: f.added || day, preview: p.moods.idle[0],
    });
  }

  const themeOut = [];
  const sortedThemes = themes.map((f) => ({ ...f, added: f.added || day })).sort((a, b) => -newestFirst(a, b));
  const owner = new Map(); // theme id -> handle that has it
  for (const f of sortedThemes) {
    const c = classify(f.path);
    if (c.kind !== 'theme') { skipped.push({ path: f.path, error: c.error ?? 'not a theme path' }); continue; }
    const errors = validateThemeEntry(f.text, c.id);
    if (errors.length) { skipped.push({ path: f.path, error: errors.join('; ') }); continue; }
    if (owner.has(c.id)) { skipped.push({ path: f.path, error: `the theme id ${c.id} is taken by ${owner.get(c.id)}` }); continue; }
    owner.set(c.id, c.handle);
    const e = JSON.parse(f.text);
    themeOut.push({
      id: c.id, name: e.name.trim(), author: c.handle, repo: e.repo, sha: e.sha, command: e.command,
      preview: `https://raw.githubusercontent.com/${e.repo}/${e.sha}/preview.png`, added: f.added,
    });
  }

  const overrides = new Map();
  for (const f of makers) {
    const c = classify(f.path);
    if (c.kind !== 'maker') { skipped.push({ path: f.path, error: c.error ?? 'not a maker path' }); continue; }
    const errors = validateMaker(f.text);
    if (errors.length) { skipped.push({ path: f.path, error: errors.join('; ') }); continue; }
    overrides.set(lower(c.handle), JSON.parse(f.text));
  }

  // One maker per handle (any case) with published work. `since` is the month of their first piece.
  const work = new Map();
  for (const x of [...moteOut, ...themeOut]) {
    const k = lower(x.author), w = work.get(k);
    if (!w) work.set(k, { handle: x.author, first: x.added });
    else if (x.added < w.first) w.first = x.added;
  }
  const makerOut = [...work.entries()].map(([k, w]) => {
    const prof = profiles[w.handle] ?? profiles[k] ?? {}, own = overrides.get(k) ?? {};
    const m = { handle: w.handle };
    const name = own.name ?? prof.name, site = own.site ?? prof.site, line = own.line ?? prof.bio;
    if (name) m.name = name;
    if (prof.avatar) m.avatar = prof.avatar;
    if (site) m.site = site;
    if (line) m.line = line;
    m.since = w.first.slice(0, 7);
    return m;
  }).sort((a, b) => (lower(a.handle) < lower(b.handle) ? -1 : 1));

  return { version: 1, updated: now, makers: makerOut, motes: moteOut.sort(newestFirst), themes: themeOut.sort(newestFirst), skipped };
}

/**
 * Plugins that live in this repo, under plugins/, and install from it by a relative path: Backdrop's own themes.
 * Their names are reserved, so no theme entry can take one (see RESERVED in check.mjs).
 */
export const LOCAL_PLUGINS = [
  { name: 'backdrops', displayName: 'Backdrops', source: './plugins/backdrops', description: 'An open gallery of animated backgrounds for Claude Desktop. Pick one, paste its command, and it moves behind your chat. Or make your own for free and share it.' },
];

/**
 * Old names of Backdrop's own plugins, mapped to their names now. Claude Code reads this map and moves an install made
 * under an old name to the new one on the user's next sync, so a rename doesn't break existing installs.
 */
export const RENAMES = { backdrop: 'backdrops' };

/** The Claude Code marketplace: Backdrop's own plugins, then one plugin per theme, pinned to its reviewed commit. */
export function buildMarketplace(index) {
  const themes = index.themes
    .filter((t) => !LOCAL_PLUGINS.some((p) => p.name === t.id) && !(t.id in RENAMES))
    .map((t) => ({ name: t.id, source: { source: 'url', url: `https://github.com/${t.repo}.git`, sha: t.sha }, description: `${t.name} by ${t.author}` }));
  return {
    name: 'backdrop',
    owner: { name: 'BasaltLabs' },
    description: 'Animated themes for Claude Code, from the Backdrop community.',
    plugins: [...LOCAL_PLUGINS.map((p) => ({ ...p })), ...themes].sort((a, b) => (a.name < b.name ? -1 : 1)),
    renames: { ...RENAMES },
  };
}

/** Keeps the previous `updated` time when nothing else changed, so a rebuild with no news makes no commit. */
export function keepStamp(next, prev) {
  if (!prev || typeof prev !== 'object') return next;
  const strip = (x) => JSON.stringify({ ...x, updated: '' });
  return strip(next) === strip(prev) ? { ...next, updated: prev.updated } : next;
}
