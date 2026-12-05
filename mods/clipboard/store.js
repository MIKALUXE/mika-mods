'use strict';
// Clipboard history store. Pure Node (no Electron) so it can be unit-tested.
// Items are kept newest first. Text lives in history.json, images live as PNG files
// next to it. Pinned items are never evicted by limits or "Clear unpinned".
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DAY = 86400000;

function classify(text) {
  const t = text.trim();
  if (t.length > 2000 || /\n/.test(t)) return '';
  if (/^https?:\/\/\S+$/i.test(t)) return 'link';
  if (/^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(t)) return 'color';
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) return 'email';
  if (/^(?:[a-z]:\\|\\\\)[^\n]+$/i.test(t)) return 'path';
  return '';
}

class HistoryStore {
  constructor({ dir, persist = true, now = Date.now } = {}) {
    this.dir = dir;
    this.imgDir = path.join(dir, 'images');
    this.file = path.join(dir, 'history.json');
    this.persist = !!persist;
    this.now = now;
    this.items = [];
    this._timer = null;
    this._dirty = false;
  }

  load() {
    fs.mkdirSync(this.imgDir, { recursive: true });
    if (!this.persist) { this.wipe(); return; }
    try {
      const data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      const list = Array.isArray(data) ? data : data.items;
      // v1 stored a plain array of strings.
      this.items = (list || []).map((x, i) => (typeof x === 'string'
        ? this._textItem(x, this.now() - i) : x)).filter((x) => x && x.id && (x.type === 'text' || x.type === 'image'));
      this.items = this.items.filter((x) => x.type === 'text' || fs.existsSync(this.imgPath(x.id)));
    } catch (e) { this.items = []; }
  }

  wipe() {
    this.items = [];
    try { for (const f of fs.readdirSync(this.imgDir)) fs.unlinkSync(path.join(this.imgDir, f)); } catch (e) { /* none */ }
    try { fs.unlinkSync(this.file); } catch (e) { /* none */ }
  }

  setPersist(on) {
    on = !!on;
    if (on === this.persist) return;
    this.persist = on;
    if (on) this.save(); else { try { fs.unlinkSync(this.file); } catch (e) { /* none */ } }
  }

  imgPath(id) { return path.join(this.imgDir, `${id}.png`); }
  thumbPath(id) { return path.join(this.imgDir, `${id}.t.png`); }

  _id() { return this.now().toString(36) + crypto.randomBytes(3).toString('hex'); }
  _hash(text) { return crypto.createHash('sha1').update(text).digest('hex'); }

  _textItem(text, ts) {
    return { id: this._id(), type: 'text', text, hash: this._hash(text), ts, pinned: false, size: Buffer.byteLength(text), tag: classify(text) };
  }

  _bump(item) {
    this.items = [item, ...this.items.filter((x) => x !== item)];
    item.ts = this.now();
    this._touch();
    return item;
  }

  addText(text) {
    const hash = this._hash(text);
    const dup = this.items.find((x) => x.type === 'text' && x.hash === hash);
    if (dup) return this._bump(dup);
    const item = this._textItem(text, this.now());
    this.items.unshift(item);
    this._touch();
    return item;
  }

  addImage({ png, thumb, hash, width, height }) {
    const dup = this.items.find((x) => x.type === 'image' && x.hash === hash);
    if (dup) return this._bump(dup);
    const id = this._id();
    fs.mkdirSync(this.imgDir, { recursive: true });
    fs.writeFileSync(this.imgPath(id), png);
    if (thumb) fs.writeFileSync(this.thumbPath(id), thumb);
    const item = { id, type: 'image', hash, ts: this.now(), pinned: false, size: png.length + (thumb ? thumb.length : 0), w: width, h: height, hasThumb: !!thumb };
    this.items.unshift(item);
    this._touch();
    return item;
  }

  get(id) { return this.items.find((x) => x.id === id); }

  use(id) { const it = this.get(id); return it ? this._bump(it) : null; }

  togglePin(id) {
    const it = this.get(id);
    if (!it) return null;
    it.pinned = !it.pinned;
    this._touch();
    return it;
  }

  remove(id) {
    const it = this.get(id);
    if (!it) return false;
    this._drop([it]);
    this._touch();
    return true;
  }

  clear({ keepPinned = true } = {}) {
    this._drop(this.items.filter((x) => !(keepPinned && x.pinned)));
    this._touch();
  }

  _drop(list) {
    const gone = new Set(list);
    for (const it of list) {
      if (it.type === 'image') {
        for (const p of [this.imgPath(it.id), this.thumbPath(it.id)]) { try { fs.unlinkSync(p); } catch (e) { /* none */ } }
      }
    }
    this.items = this.items.filter((x) => !gone.has(x));
  }

  // limits: { maxItems, keepDays (0 = forever), maxBytes }. Only unpinned items are removed.
  prune({ maxItems = 500, keepDays = 0, maxBytes = Infinity } = {}) {
    const doomed = [];
    const now = this.now();
    let kept = 0;
    let bytes = 0;
    for (const it of this.items) {
      if (it.pinned) continue;
      const old = keepDays > 0 && now - it.ts > keepDays * DAY;
      if (old || kept >= maxItems) { doomed.push(it); continue; }
      kept++;
      bytes += it.size || 0;
    }
    if (bytes > maxBytes) {
      for (let i = this.items.length - 1; i >= 0 && bytes > maxBytes; i--) {
        const it = this.items[i];
        if (it.pinned || doomed.includes(it)) continue;
        doomed.push(it);
        bytes -= it.size || 0;
      }
    }
    if (doomed.length) { this._drop(doomed); this._touch(); }
    return doomed.length;
  }

  // filter: all | text | image | link | pinned. Query: every word must match (case-insensitive).
  query(q = '', filter = 'all', limit = 300) {
    const words = String(q).toLowerCase().split(/\s+/).filter(Boolean);
    const match = (it) => {
      if (filter === 'text' && it.type !== 'text') return false;
      if (filter === 'image' && it.type !== 'image') return false;
      if (filter === 'link' && it.tag !== 'link') return false;
      if (filter === 'pinned' && !it.pinned) return false;
      if (!words.length) return true;
      const hay = it.type === 'text' ? it.text.toLowerCase() : `image ${it.w}x${it.h} png screenshot`;
      return words.every((w) => hay.includes(w));
    };
    const hits = this.items.filter(match);
    const ordered = [...hits.filter((x) => x.pinned), ...hits.filter((x) => !x.pinned)];
    return { total: ordered.length, all: this.items.length, items: ordered.slice(0, limit) };
  }

  counts() {
    const c = { all: this.items.length, text: 0, image: 0, link: 0, pinned: 0 };
    for (const it of this.items) {
      if (it.type === 'text') c.text++; else c.image++;
      if (it.tag === 'link') c.link++;
      if (it.pinned) c.pinned++;
    }
    return c;
  }

  totalBytes() { return this.items.reduce((n, x) => n + (x.size || 0), 0); }

  _touch() {
    this._dirty = true;
    if (!this.persist || this._timer) return;
    this._timer = setTimeout(() => { this._timer = null; this.save(); }, 400);
    if (this._timer.unref) this._timer.unref();
  }

  save() {
    if (this._timer) { clearTimeout(this._timer); this._timer = null; }
    if (!this.persist || !this._dirty) return;
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({ v: 2, items: this.items }));
      fs.renameSync(tmp, this.file);
      this._dirty = false;
    } catch (e) { /* ignore, retried on next change */ }
  }
}

module.exports = { HistoryStore, classify };
