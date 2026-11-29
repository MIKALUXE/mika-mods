// Add your own mods without an app release:
//  inspect()  -> look at a folder, .zip or GitHub link, check it, return what it is (nothing installed yet)
//  commit()   -> copy the checked mod into the user mods folder
//  publish()  -> upload a local mod to the update repository so every install can get it
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');
const { net } = require('electron');

const MAX_FILES = 500, MAX_BYTES = 50 * 1024 * 1024;
const ID_RE = /^[a-z0-9][a-z0-9-]{1,40}$/;
const VER_RE = /^\d+(\.\d+){0,3}$/;

function walk(dir, base = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const rel = base ? `${base}/${e.name}` : e.name;
    if (e.isSymbolicLink()) throw new Error('Mods cannot contain shortcuts or symlinks.');
    return e.isDirectory() ? walk(path.join(dir, e.name), rel) : [rel];
  });
}

function findRoot(dir) {
  if (fs.existsSync(path.join(dir, 'mod.json'))) return dir;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory() && fs.existsSync(path.join(dir, e.name, 'mod.json'))) return path.join(dir, e.name);
  }
  return null;
}

function extractZip(zip, dest) {
  const r = process.platform === 'win32'
    ? spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Expand-Archive -LiteralPath $env:MM_ZIP -DestinationPath $env:MM_DEST -Force'],
      { env: { ...process.env, MM_ZIP: zip, MM_DEST: dest }, windowsHide: true, encoding: 'utf8' })
    : spawnSync('unzip', ['-q', '-o', zip, '-d', dest], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error('Could not open the zip file.');
}

function validate(root, bundledIds) {
  let m;
  try { m = JSON.parse(fs.readFileSync(path.join(root, 'mod.json'), 'utf8')); }
  catch { throw new Error('mod.json is missing or is not valid.'); }
  if (!ID_RE.test(String(m.id || ''))) throw new Error('The mod id must be lowercase letters, numbers and dashes (for example "my-mod").');
  if (!m.name || typeof m.name !== 'string') throw new Error('The mod needs a name.');
  if (!VER_RE.test(String(m.version || ''))) throw new Error('The version must look like 1.0.0.');
  if (m.type !== 'script' && m.type !== 'module') throw new Error('The type must be "script" or "module".');
  if (!m.entry || !fs.existsSync(path.join(root, m.entry))) throw new Error(`The entry file "${m.entry || ''}" was not found.`);
  if (bundledIds.has(m.id)) throw new Error(`"${m.id}" is a built-in mod. Choose a different id.`);
  const files = walk(root);
  if (files.length > MAX_FILES) throw new Error('Too many files in this mod.');
  const bytes = files.reduce((n, f) => n + fs.statSync(path.join(root, f)).size, 0);
  if (bytes > MAX_BYTES) throw new Error('This mod is larger than 50 MB.');
  return { m, files, bytes };
}

async function ghFetch(url, token) {
  const headers = { 'User-Agent': 'MIKA-Mods', Accept: 'application/vnd.github+json' };
  if (token) headers.Authorization = `token ${token}`;
  const res = await net.fetch(url, { headers });
  if (!res.ok) throw new Error(`GitHub answered ${res.status} for that link.`);
  return res;
}

async function downloadGitHub(link, dest, token) {
  const u = new URL(link);
  const parts = u.pathname.split('/').filter(Boolean);
  if (u.hostname !== 'github.com' || parts.length < 2) throw new Error('Paste a GitHub link to the mod folder.');
  const [owner, repo] = parts;
  let ref = '', sub = '';
  if ((parts[2] === 'tree' || parts[2] === 'blob') && parts.length >= 4) { ref = parts[3]; sub = parts.slice(4).join('/'); }
  let count = 0;
  async function pull(rel, out) {
    const api = `https://api.github.com/repos/${owner}/${repo}/contents/${rel.split('/').map(encodeURIComponent).join('/')}${ref ? `?ref=${encodeURIComponent(ref)}` : ''}`;
    const list = await (await ghFetch(api, token)).json();
    if (!Array.isArray(list)) throw new Error('That link is a file. Link the mod folder instead.');
    fs.mkdirSync(out, { recursive: true });
    for (const it of list) {
      if (it.type === 'dir') await pull(it.path, path.join(out, it.name));
      else if (it.type === 'file' && it.download_url) {
        if (++count > MAX_FILES) throw new Error('Too many files in this mod.');
        const buf = Buffer.from(await (await ghFetch(it.download_url, token)).arrayBuffer());
        fs.writeFileSync(path.join(out, it.name), buf);
      }
    }
  }
  await pull(sub, dest);
}

class Importer {
  constructor(manager) {
    this.mgr = manager;
    this.staged = new Map(); // token -> { dir, id }
    this.root = path.join(os.tmpdir(), 'mika-mods-import');
  }

  bundledIds() {
    const ids = new Set();
    try { for (const e of fs.readdirSync(this.mgr.bundledDir, { withFileTypes: true })) if (e.isDirectory()) ids.add(e.name); } catch { /* none */ }
    for (const [id, m] of Object.entries(this.mgr.manifests)) if (m.dir && path.dirname(m.dir) === this.mgr.bundledDir) ids.add(id);
    return ids;
  }

  async inspect(src) {
    fs.rmSync(this.root, { recursive: true, force: true });
    const work = path.join(this.root, String(Date.now()));
    fs.mkdirSync(work, { recursive: true });
    let from;
    if (/^https?:\/\//i.test(src)) {
      from = path.join(work, 'dl');
      await downloadGitHub(src, from, this.mgr.store.get('general.updateToken', ''));
    } else if (/\.zip$/i.test(src)) {
      from = path.join(work, 'zip');
      extractZip(src, from);
    } else {
      if (!fs.existsSync(src) || !fs.statSync(src).isDirectory()) throw new Error('Choose a mod folder or a .zip file.');
      from = src;
    }
    const root = findRoot(from);
    if (!root) throw new Error('No mod.json found. A mod folder needs a mod.json file.');
    const { m, files } = validate(root, this.bundledIds());
    // copy into staging so the original can change or disappear before the user confirms
    const stage = path.join(work, 'stage');
    fs.cpSync(root, stage, { recursive: true });
    const token = String(Date.now()) + Math.random().toString(36).slice(2, 8);
    this.staged.set(token, { dir: stage, id: m.id });
    const existing = this.mgr.manifests[m.id];
    return {
      token, id: m.id, name: m.name, version: m.version, type: m.type, tagline: m.tagline || '',
      permissions: m.permissions || [], runs: m.runs || '', files: files.length,
      replacing: existing ? existing.version : null,
      runsCode: true
    };
  }

  async commit(token) {
    const s = this.staged.get(token);
    if (!s) throw new Error('That import expired. Add the mod again.');
    const target = path.join(this.mgr.userDir, s.id);
    const wasInstalled = this.mgr.state(s.id).installed;
    if (wasInstalled) await this.mgr.stop(s.id, true);
    fs.rmSync(target, { recursive: true, force: true });
    fs.cpSync(s.dir, target, { recursive: true });
    fs.writeFileSync(path.join(target, '.local'), 'added from this PC\n');
    this.staged.delete(token);
    this.mgr.discover();
    if (wasInstalled && this.mgr.state(s.id).enabled) await this.mgr.start(s.id);
    this.mgr.changed();
    return { id: s.id };
  }

  isLocal(id) {
    const m = this.mgr.manifests[id];
    return !!(m && m.dir && fs.existsSync(path.join(m.dir, '.local')));
  }

  async deleteLocal(id) {
    if (!this.isLocal(id)) throw new Error('Only mods you added yourself can be deleted.');
    const dir = this.mgr.manifests[id].dir;
    await this.mgr.remove(id);
    fs.rmSync(dir, { recursive: true, force: true });
    this.mgr.discover();
    this.mgr.changed();
  }

  async publish(id) {
    if (!this.isLocal(id)) throw new Error('Only mods you added yourself can be published.');
    const token = this.mgr.store.get('general.updateToken', '');
    if (!token) throw new Error('Add a GitHub token with write access in General settings first.');
    const repo = this.mgr.store.get('general.updateRepo', 'MIKALUXE/mika-mods');
    const dir = this.mgr.manifests[id].dir;
    const files = walk(dir).filter((f) => f !== '.local');
    const api = (p) => `https://api.github.com/repos/${repo}/contents/${p}`;
    const headers = { 'User-Agent': 'MIKA-Mods', Accept: 'application/vnd.github+json', Authorization: `token ${token}`, 'Content-Type': 'application/json' };
    for (const rel of files) {
      const p = ['mods', id, ...rel.split('/')].map(encodeURIComponent).join('/');
      let sha;
      const cur = await net.fetch(`${api(p)}?ref=main`, { headers });
      if (cur.ok) sha = (await cur.json()).sha;
      else if (cur.status === 401 || cur.status === 403) throw new Error('GitHub refused the token. It needs write access to the repository.');
      const body = { message: `Add mod ${id}: ${rel}`, branch: 'main', content: fs.readFileSync(path.join(dir, rel)).toString('base64') };
      if (sha) body.sha = sha;
      const res = await net.fetch(api(p), { method: 'PUT', headers, body: JSON.stringify(body) });
      if (!res.ok) throw new Error(`Upload of ${rel} failed (${res.status}).`);
    }
    fs.rmSync(path.join(dir, '.local'), { force: true });
    this.mgr.changed();
    return { files: files.length };
  }
}

module.exports = { Importer };
