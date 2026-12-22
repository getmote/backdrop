// Pull request checks: where files may go, who may change them, and whether theme entries and maker files are valid.
// Pure functions; check-pr.mjs feeds them from git (scripts/gitdata.mjs).
import { validateMote } from './mote.mjs';

export const HANDLE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
export const SLUG = /^[a-z0-9][a-z0-9-]{1,39}$/;
export const SHA = /^[0-9a-f]{40}$/;
export const REPO = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;

const FOLDERS = {
  motes: { ext: '.mote', shape: 'motes/<your GitHub login>/<name>.mote', what: 'Mote' },
  themes: { ext: '.json', shape: 'themes/<your GitHub login>/<theme-id>.json', what: 'theme' },
};

const same = (a, b) => a.toLowerCase() === b.toLowerCase();

/** A GitHub account's numeric id, as text. Logins can be renamed and then taken by someone else; ids never change. */
export const USER_ID = /^[1-9][0-9]{0,19}$/;

/**
 * The maintainers in a MAINTAINERS file: one a line, the GitHub login, then the account's numeric id
 * (`gh api users/<login> --jq .id`). # starts a comment line. A line without a valid id, or with anything after it,
 * keeps its login but gets id null, and an id of null never matches: a broken line makes nobody a maintainer.
 */
export function parseMaintainers(text) {
  const out = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const [login, id, ...rest] = line.split(/\s+/);
    out.push({ login, id: id !== undefined && USER_ID.test(id) && !rest.length ? id : null });
  }
  return out;
}

/** The maintainer whose id is authorId, or null. Fails closed: no list, or an id that is not a plain number, is null. */
export function maintainerById(authorId, maintainers) {
  const id = authorId === undefined || authorId === null ? '' : String(authorId);
  if (!USER_ID.test(id) || !Array.isArray(maintainers)) return null;
  return maintainers.find((m) => m && m.id !== null && m.id === id) ?? null;
}

/** True when the pull request's author, by numeric id, is a maintainer. */
export const isMaintainer = (authorId, maintainers) => maintainerById(authorId, maintainers) !== null;

/**
 * How a theme under themes/<handle>/ is checked: 'maintainer' (the full draw-only scan) or 'template' (the theme must
 * be the template with only its slots filled in, and the scan as well). 'maintainer' only when the author is a
 * maintainer by numeric id and handle is a maintainer's login, so someone who takes over a freed maintainer login
 * gets the template. Fails closed: no handle, no id, or no maintainers list (null, when it could not be read).
 */
export function reviewPath(handle, maintainers, authorId) {
  if (typeof handle !== 'string' || !HANDLE.test(handle) || !isMaintainer(authorId, maintainers)) return 'template';
  return maintainers.some((m) => m && typeof m.login === 'string' && same(m.login, handle)) ? 'maintainer' : 'template';
}

/**
 * What a path is. { kind: 'mote' | 'theme' | 'maker', handle, id } for data files, { kind: 'other' } for repo files,
 * { kind: 'bad', handle?, error } for a path in a data folder that breaks the layout.
 */
export function classify(path) {
  const parts = path.split('/');
  const top = parts[0];
  if (FOLDERS[top]) {
    const f = FOLDERS[top];
    if (parts.length === 2 && parts[1] === '.gitkeep') return { kind: 'other' };
    if (parts.length !== 3) return { kind: 'bad', error: `${f.what} files go in ${f.shape}` };
    const [, handle, file] = parts;
    if (!HANDLE.test(handle)) return { kind: 'bad', error: `${handle} is not a GitHub login` };
    if (!file.endsWith(f.ext)) return { kind: 'bad', handle, error: `only ${f.ext} files go in ${top}/` };
    const id = file.slice(0, -f.ext.length);
    if (!SLUG.test(id)) return { kind: 'bad', handle, error: 'the name must be 2 to 40 lowercase letters, digits or dashes, starting with a letter or digit' };
    return { kind: top === 'motes' ? 'mote' : 'theme', handle, id };
  }
  if (top === 'makers') {
    if (parts.length === 2 && parts[1] === '.gitkeep') return { kind: 'other' };
    if (parts.length !== 2 || !parts[1].endsWith('.json')) return { kind: 'bad', error: 'maker files go in makers/<your GitHub login>.json' };
    const handle = parts[1].slice(0, -'.json'.length);
    if (!HANDLE.test(handle)) return { kind: 'bad', error: `${handle} is not a GitHub login` };
    return { kind: 'maker', handle, id: handle };
  }
  return { kind: 'other' };
}

/** Errors for one changed path: layout (for files being written) and ownership (for every path touched). */
function checkPath(path, writing, author, maintainer) {
  const c = classify(path);
  if (c.kind === 'bad') {
    // Ownership first: someone else's folder is the answer whatever the file is called.
    if (c.handle && !maintainer && !same(c.handle, author)) return [`${path}: only ${c.handle} can change this folder`];
    if (writing) return [`${path}: ${c.error}`];
    if (!c.handle && !maintainer) return [`${path}: only maintainers can change this`];
    return [];
  }
  if (c.kind === 'other') return maintainer ? [] : [`${path}: only maintainers can change files outside motes/, themes/ and makers/`];
  if (maintainer || same(c.handle, author)) return [];
  return [`${path}: only ${c.handle} can change this ${c.kind === 'maker' ? 'file' : 'folder'}`];
}

/**
 * Errors for one change ({ status: 'A' | 'M' | 'D' | 'R', path, from? }). Empty when fine. author is the login (it
 * owns the folders named after it), maintainer whether the author is a maintainer by id (isMaintainer).
 */
export function checkChange(change, author, maintainer) {
  maintainer = maintainer === true;
  const errors = checkPath(change.path, change.status !== 'D', author, maintainer);
  if (change.status === 'R' && change.from) errors.unshift(...checkPath(change.from, false, author, maintainer));
  return errors;
}

function parseObject(text) {
  let o;
  try { o = JSON.parse(text); } catch { return [null, 'not valid JSON']; }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return [null, 'must be a JSON object'];
  return [o, null];
}

const THEME_KEYS = ['repo', 'sha', 'name', 'command'];
/**
 * Theme ids that name Backdrop's own plugins in this repo (LOCAL_PLUGINS in build.mjs), now or before a rename
 * (RENAMES in build.mjs). `backdrop` is also the marketplace's own name.
 */
export const RESERVED = ['backdrop', 'backdrops'];

/**
 * True for plugin names Claude Code keeps for Anthropic's own plugins: `claude plugin validate` refuses them, and a
 * marketplace that lists one fails as a whole. A theme id is its plugin's name in marketplace.json, so these are out.
 */
export function reservedByClaudeCode(id) {
  if (/^(?:claude|anthropics?|cc-plugin)-/.test(id)) return true;
  if (['claude', 'anthropic', 'anthropics', 'claude-code', 'claude-mods'].includes(id)) return true;
  const word = (w) => new RegExp(`(?:^|-)${w}(?:-|$)`).test(id);
  return word('official') && (word('claude') || word('anthropics?'));
}

/** Errors in a theme entry. fileId is the file name without .json. */
export function validateThemeEntry(text, fileId) {
  const [o, bad] = parseObject(text);
  if (bad) return [bad];
  const errors = [];
  if (RESERVED.includes(fileId)) errors.push(`the theme id ${fileId} is reserved for Backdrop's own plugin`);
  else if (reservedByClaudeCode(fileId)) errors.push(`the theme id ${fileId} is a name Claude Code keeps for Anthropic's own plugins; pick another`);
  for (const k of Object.keys(o)) if (!THEME_KEYS.includes(k)) errors.push(`unknown key "${k}"; a theme entry holds only repo, sha, name and command`);
  for (const k of THEME_KEYS) if (!(k in o)) errors.push(`needs "${k}"`);
  if ('repo' in o && (typeof o.repo !== 'string' || !REPO.test(o.repo) || /\/\.{1,2}$/.test(o.repo))) errors.push('repo must be owner/name, for example mira/night-train');
  if ('sha' in o && (typeof o.sha !== 'string' || !SHA.test(o.sha))) errors.push('sha must be the full 40-character commit id, in lowercase');
  if ('name' in o && (typeof o.name !== 'string' || !o.name.trim() || o.name.length > 40)) errors.push('name must be 1 to 40 characters');
  if ('command' in o && o.command !== `/${fileId}`) errors.push(`command must be /${fileId}, to match the file name`);
  return errors;
}

const MAKER_KEYS = ['site', 'line', 'name'];

/** Errors in a makers/<handle>.json file: { site?, line?, name? }. */
export function validateMaker(text) {
  const [o, bad] = parseObject(text);
  if (bad) return [bad];
  const errors = [];
  for (const k of Object.keys(o)) if (!MAKER_KEYS.includes(k)) errors.push(`unknown key "${k}"; a maker file holds only site, line and name`);
  if ('site' in o && (typeof o.site !== 'string' || !o.site.startsWith('https://') || o.site.length > 200 || /\s/.test(o.site))) errors.push('site must be a https:// address');
  if ('line' in o && (typeof o.line !== 'string' || o.line.length > 80)) errors.push('line must be up to 80 characters');
  if ('name' in o && (typeof o.name !== 'string' || o.name.length > 40)) errors.push('name must be up to 40 characters');
  return errors;
}

/** Errors in a file's content, by its kind. */
export function checkContent(path, text) {
  const c = classify(path);
  if (c.kind === 'mote') {
    const r = validateMote(text);
    return r.ok ? [] : [r.error];
  }
  if (c.kind === 'theme') return validateThemeEntry(text, c.id);
  if (c.kind === 'maker') return validateMaker(text);
  return [];
}

/** Data files must be plain files in git: not links, submodules or executables. */
const PLAIN_MODE = '100644';

/**
 * All errors for a pull request. readFile reads a file as it is in the pull request. maintainer is whether the author
 * is a maintainer by id. tree, when given, lists the files a theme id could clash with (the base branch's and the
 * pull request's), so an id already used under another handle is caught. modeOf, when given, is a path's git mode in
 * the pull request.
 */
export function checkPr(changes, author, maintainer, readFile, tree = [], { modeOf } = {}) {
  const errors = [];
  for (const ch of changes) {
    const pathErrors = checkChange(ch, author, maintainer);
    errors.push(...pathErrors);
    if (ch.status === 'D' || pathErrors.some((e) => e.startsWith(`${ch.path}:`))) continue;
    const c = classify(ch.path);
    if (modeOf && c.kind !== 'other' && c.kind !== 'bad') {
      const mode = modeOf(ch.path);
      if (mode !== PLAIN_MODE) { errors.push(`${ch.path}: must be a plain file, not a link, a submodule or an executable`); continue; }
    }
    let text;
    try { text = readFile(ch.path); } catch { errors.push(`${ch.path}: could not read the file`); continue; }
    if (typeof text !== 'string') { errors.push(`${ch.path}: could not read the file`); continue; }
    for (const e of checkContent(ch.path, text)) errors.push(`${ch.path}: ${e}`);
    if (c.kind === 'theme') {
      const owners = new Set();
      for (const p of tree) {
        const o = classify(p);
        if (o.kind === 'theme' && o.id === c.id && !same(o.handle, c.handle)) owners.add(o.handle);
      }
      for (const h of owners) errors.push(`${ch.path}: the theme id ${c.id} is taken by ${h}`);
    }
  }
  return errors;
}

/** The handle of a theme entry path (themes/<handle>/<id>.json, from the repo root), or null for any other path. */
export function entryHandle(path) {
  const c = classify(String(path).replace(/\\/g, '/'));
  return c.kind === 'theme' ? c.handle : null;
}

/** Changes from `git diff --name-status -z -M`. Copies count as adds, type changes as edits. */
export function parseNameStatus(out) {
  const t = out.split('\0');
  const changes = [];
  for (let i = 0; i < t.length && t[i]; ) {
    const s = t[i++][0];
    if (s === 'R') { changes.push({ status: 'R', from: t[i], path: t[i + 1] }); i += 2; }
    else if (s === 'C') { changes.push({ status: 'A', path: t[i + 1] }); i += 2; }
    else changes.push({ status: s === 'T' ? 'M' : s, path: t[i++] });
  }
  return changes;
}
