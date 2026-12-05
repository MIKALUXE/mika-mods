const fs = require('fs');
const path = require('path');
const { app } = require('electron');

// Tiny JSON file store with dotted keys, e.g. store.get('general.tray', true)
// Every save keeps the previous good file as <name>.bak, and a damaged file falls back to it,
// so a crash in the middle of a write can never reset all your mods and settings.
class Store {
  constructor(name, dir) {
    this.file = path.join(dir || app.getPath('userData'), name);
    this.recovered = false;
    this.data = this.read(this.file);
    if (!this.data) {
      const bak = this.read(this.file + '.bak');
      if (bak) { this.data = bak; this.recovered = true; }
    }
    if (!this.data) this.data = {};
  }
  read(file) {
    try {
      const d = JSON.parse(fs.readFileSync(file, 'utf8'));
      return d && typeof d === 'object' && !Array.isArray(d) ? d : null;
    } catch { return null; }
  }
  get(key, fallback) {
    const v = key.split('.').reduce((o, p) => (o && typeof o === 'object' ? o[p] : undefined), this.data);
    return v === undefined ? fallback : v;
  }
  set(key, value) {
    const parts = key.split('.');
    let o = this.data;
    for (const p of parts.slice(0, -1)) {
      if (!o[p] || typeof o[p] !== 'object') o[p] = {};
      o = o[p];
    }
    o[parts[parts.length - 1]] = value;
    this.save();
  }
  save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
      if (this.read(this.file)) { try { fs.copyFileSync(this.file, this.file + '.bak'); } catch { /* keep going */ } }
      fs.renameSync(tmp, this.file);
    } catch (e) { this.lastError = e.message; }
  }
  all() { return this.data; }
  replace(data) { this.data = data && typeof data === 'object' && !Array.isArray(data) ? data : {}; this.save(); }
}

module.exports = { Store };
