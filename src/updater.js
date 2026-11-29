// Mod updates: only the files that changed are downloaded, one mod at a time.
// The repo publishes registry.json (built by scripts/build-registry.js) with a hash for every file of every mod.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { net } = require('electron');

function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }

function cmpVersion(a, b) {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

class ModUpdater {
  // cfg(): { repo, branch, token }   userDir: where updated mods are stored
  constructor(cfg, userDir) {
    this.cfg = cfg;
    this.userDir = userDir;
    this.registry = null;
  }

  base() {
    const { repo, branch } = this.cfg();
    return `https://raw.githubusercontent.com/${repo}/${branch || 'main'}`;
  }

  async get(url) {
    const { token } = this.cfg();
    const headers = { 'Cache-Control': 'no-cache' };
    if (token) headers.Authorization = `token ${token}`;
    const res = await net.fetch(url, { headers });
    if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
    return Buffer.from(await res.arrayBuffer());
  }

  async fetchRegistry() {
    const buf = await this.get(`${this.base()}/registry.json?t=${Date.now()}`);
    this.registry = JSON.parse(buf.toString('utf8'));
    return this.registry;
  }

  // Compare the registry with what is on disk. localMods: { id: { version, dir } }
  async check(localMods) {
    const reg = await this.fetchRegistry();
    const result = {};
    for (const [id, remote] of Object.entries(reg.mods || {})) {
      const local = localMods[id];
      if (!local) result[id] = { kind: 'new', version: remote.version };
      else if (cmpVersion(remote.version, local.version) > 0) result[id] = { kind: 'update', version: remote.version, from: local.version };
      else if (this.changedFiles(remote, local.dir).length) result[id] = { kind: 'update', version: remote.version, from: local.version };
    }
    return result;
  }

  changedFiles(remote, dir) {
    const out = [];
    for (const [file, hash] of Object.entries(remote.files || {})) {
      try {
        if (sha256(fs.readFileSync(path.join(dir, file))) !== hash) out.push(file);
      } catch { out.push(file); }
    }
    return out;
  }

  // Download only the changed files of one mod into the user mods folder.
  async apply(id, localMod) {
    const reg = this.registry || (await this.fetchRegistry());
    const remote = reg.mods && reg.mods[id];
    if (!remote) throw new Error(`Mod ${id} is not in the registry`);
    const target = path.join(this.userDir, id);
    fs.mkdirSync(target, { recursive: true });
    // Start from the version we already have, so unchanged files are not downloaded again.
    if (localMod && localMod.dir && path.resolve(localMod.dir) !== path.resolve(target)) {
      for (const f of Object.keys(remote.files)) {
        const src = path.join(localMod.dir, f);
        if (fs.existsSync(src)) { fs.mkdirSync(path.dirname(path.join(target, f)), { recursive: true }); fs.copyFileSync(src, path.join(target, f)); }
      }
    }
    const changed = this.changedFiles(remote, target);
    for (const f of changed) {
      const buf = await this.get(`${this.base()}/mods/${id}/${f}`);
      if (sha256(buf) !== remote.files[f]) throw new Error(`Hash mismatch for ${id}/${f}`);
      const dest = path.join(target, f);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest + '.tmp', buf);
      fs.renameSync(dest + '.tmp', dest);
    }
    // Remove files that no longer exist in the new version
    const keep = new Set(Object.keys(remote.files).map((f) => path.normalize(f)));
    const walk = (d, rel = '') => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const r = path.join(rel, e.name);
        if (e.isDirectory()) walk(path.join(d, e.name), r);
        else if (!keep.has(path.normalize(r))) fs.unlinkSync(path.join(d, e.name));
      }
    };
    walk(target);
    return { id, version: remote.version, downloaded: changed };
  }
}

module.exports = { ModUpdater, cmpVersion, sha256 };
