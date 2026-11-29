const fs = require('fs');
const path = require('path');
const { app } = require('electron');

// Tiny JSON file store with dotted keys, e.g. store.get('general.tray', true)
class Store {
  constructor(name) {
    this.file = path.join(app.getPath('userData'), name);
    try { this.data = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { this.data = {}; }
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
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }
  all() { return this.data; }
  replace(data) { this.data = data; this.save(); }
}

module.exports = { Store };
