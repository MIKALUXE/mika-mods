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
    this.stagingDir = path.join(userDir, '.updates', 'staging');
    this.backupDir = path.join(userDir, '.updates', 'backup');
  }

  recover() {
    if (fs.existsSync(this.backupDir)) {
      for (const id of fs.readdirSync(this.backupDir)) this.recoverMod(id);
    }
    fs.rmSync(this.stagingDir, { recursive: true, force: true });
  }

  recoverMod(id) {
    const backup = path.join(this.backupDir, id);
    if (!fs.existsSync(backup)) return;
    const target = path.join(this.userDir, id);
    if (fs.existsSync(target)) fs.rmSync(backup, { recursive: true });
    else fs.renameSync(backup, target);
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

  // Keep the active files intact until the entire replacement is ready.
  async apply(id, localMod) {
    const reg = this.registry || (await this.fetchRegistry());
    const remote = reg.mods && reg.mods[id];
    if (!remote) throw new Error(`Mod ${id} is not in the registry`);
    const validSegment = (part) => part && !/[<>:"\\|?*]/.test(part) &&
      !/[. ]$/.test(part) && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part);
    const files = Object.entries(remote.files || {});
    if (id.includes('/') || !validSegment(id) || id.toLowerCase() === '.updates' ||
        !Object.hasOwn(remote.files || {}, 'mod.json') ||
        files.some(([file]) => !file.split('/').every(validSegment))) {
      throw new Error(`Invalid registry paths for ${id}`);
    }
    this.recoverMod(id);
    const target = path.join(this.userDir, id);
    const backup = path.join(this.backupDir, id);
    fs.mkdirSync(this.stagingDir, { recursive: true });
    const staged = fs.mkdtempSync(path.join(this.stagingDir, 'mod-'));
    const base = this.base();
    const downloaded = [];
    try {
      for (const [file, hash] of files) {
        const source = localMod?.dir && path.join(localMod.dir, file);
        let data;
        if (source) {
          try { data = fs.readFileSync(source); } catch { /* fetch missing or unreadable files */ }
        }
        if (!data || sha256(data) !== hash) {
          const url = [id, ...file.split('/')].map(encodeURIComponent).join('/');
          data = await this.get(`${base}/mods/${url}`);
          if (sha256(data) !== hash) throw new Error(`Hash mismatch for ${id}/${file}`);
          downloaded.push(file);
        }
        const dest = path.join(staged, file);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, data);
      }
      const manifest = JSON.parse(fs.readFileSync(path.join(staged, 'mod.json'), 'utf8'));
      if (manifest.id !== id || manifest.version !== remote.version) throw new Error(`Manifest mismatch for ${id}`);

      if (fs.existsSync(target)) {
        fs.mkdirSync(this.backupDir, { recursive: true });
        fs.renameSync(target, backup);
      }
      try {
        fs.renameSync(staged, target);
      } catch (err) {
        try { this.recoverMod(id); } catch (restoreError) {
          throw new AggregateError([err, restoreError], `Could not activate or restore ${id}. The previous version is in ${backup}.`);
        }
        throw err;
      }
      try { this.recoverMod(id); } catch { /* retry backup cleanup on startup */ }
      return { id, version: remote.version, downloaded };
    } finally {
      try { fs.rmSync(staged, { recursive: true, force: true }); } catch { /* retry staging cleanup on startup */ }
    }
  }
}

module.exports = { ModUpdater, cmpVersion, sha256 };
