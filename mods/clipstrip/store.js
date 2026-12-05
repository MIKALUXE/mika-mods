'use strict';
// Clipboard strip store: history plus boards (named shelves whose cards never expire).
// Pure Node (no Electron) so it can be unit-tested. A card on a board is its own copy,
// marked with `board`, and is left alone by limits, age and Clear.
// Items are kept newest first. Text, formatting and file lists live in history.json, images live
// as PNG files next to it. Pinned items are never evicted by limits or "Clear unpinned".
// codec (optional): { encode(string) -> Buffer, decode(Buffer) -> string } encrypts history.json.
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
  constructor({ dir, persist = true, now = Date.now, codec = null } = {}) {
    this.codec = codec;
    this.dir = dir;
    this.imgDir = path.join(dir, 'images');
    this.file = path.join(dir, 'history.json');
    this.persist = !!persist;
    this.now = now;
    this.items = [];
    this.boards = [];   // [{ id, name }]
    this._timer = null;
    this._dirty = false;
  }

  load() {
    fs.mkdirSync(this.imgDir, { recursive: true });
    if (!this.persist) { this.wipe(); return; }
    try {
      const data = this._read();
      const list = Array.isArray(data) ? data : data.items;
      this.boards = (Array.isArray(data.boards) ? data.boards : []).filter((b) => b && b.id && typeof b.name === 'string').slice(0, 9);
      // v1 stored a plain array of strings.
      this.items = (list || []).map((x, i) => (typeof x === 'string'
        ? this._textItem(x, this.now() - i) : x)).filter((x) => x && x.id && (x.type === 'text' || x.type === 'image' || x.type === 'files'));
      this.items = this.items.filter((x) => x.type !== 'image' || fs.existsSync(this.imgPath(x.id)));
      const known = new Set(this.boards.map((b) => b.id));
      this.items = this.items.filter((x) => !x.board || known.has(x.board));
    } catch (e) { this.items = []; this.boards = []; }
  }

  // The file is either plain JSON (older versions, or encryption off) or encrypted.
  _read() {
    const raw = fs.readFileSync(this.file);
    try { return JSON.parse(raw.toString('utf8')); }
    catch (e) { if (!this.codec) throw e; return JSON.parse(this.codec.decode(raw)); }
  }

  setCodec(codec) {
    if (!!codec === !!this.codec) { this.codec = codec; return; }
    this.codec = codec;
    this._dirty = true;
    this.save();
  }

  wipe() {
    this.items = []; this.boards = [];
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

  // html (optional): the same text with its formatting, as copied from a browser, Word or Excel.
  addText(text, html) {
    const hash = this._hash(text);
    const dup = this.items.find((x) => !x.board && x.type === 'text' && x.hash === hash);
    if (dup) {
      if (html) { dup.html = html; dup.size = Buffer.byteLength(text) + Buffer.byteLength(html); } else { delete dup.html; dup.size = Buffer.byteLength(text); }
      return this._bump(dup);
    }
    const item = this._textItem(text, this.now());
    if (html) { item.html = html; item.size += Buffer.byteLength(html); }
    this.items.unshift(item);
    this._touch();
    return item;
  }

  // Files copied in File Explorer: the list of paths is remembered, not the files themselves.
  addFiles(paths) {
    const list = [...new Set((paths || []).map((p) => String(p).trim()).filter(Boolean))].slice(0, 500);
    if (!list.length) return null;
    const hash = this._hash(list.join('\n'));
    const dup = this.items.find((x) => !x.board && x.type === 'files' && x.hash === hash);
    if (dup) return this._bump(dup);
    const item = { id: this._id(), type: 'files', paths: list, hash, ts: this.now(), pinned: false, size: Buffer.byteLength(list.join('\n')) };
    this.items.unshift(item);
    this._touch();
    return item;
  }

  addImage({ png, thumb, hash, width, height }) {
    const dup = this.items.find((x) => !x.board && x.type === 'image' && x.hash === hash);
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

  // Pasting a history card moves it to the front. Board cards keep the order you gave them.
  use(id) { const it = this.get(id); if (!it) return null; return it.board ? it : this._bump(it); }

  // ---- boards ----
  addBoard(name) {
    name = String(name || '').trim().slice(0, 30);
    if (!name || this.boards.length >= 9) return null;
    const b = { id: 'b' + this._id(), name };
    this.boards.push(b);
    this._touch();
    return b;
  }

  renameBoard(id, name) {
    const b = this.boards.find((x) => x.id === id);
    name = String(name || '').trim().slice(0, 30);
    if (!b || !name) return null;
    b.name = name;
    this._touch();
    return b;
  }

  // Removing a board removes the cards on it.
  removeBoard(id) {
    if (!this.boards.some((b) => b.id === id)) return false;
    this._drop(this.items.filter((x) => x.board === id));
    this.boards = this.boards.filter((b) => b.id !== id);
    this._touch();
    return true;
  }

  // Put a copy of a card on a board. The original stays in the history and ages out as usual.
  saveTo(itemId, boardId) {
    const src = this.get(itemId);
    if (!src || !this.boards.some((b) => b.id === boardId)) return null;
    const same = this.items.find((x) => x.board === boardId && x.type === src.type && x.hash === src.hash);
    if (same) return same;
    const copy = JSON.parse(JSON.stringify(src));
    copy.id = this._id(); copy.board = boardId; copy.pinned = false; copy.ts = this.now();
    if (src.type === 'image') {
      try {
        fs.copyFileSync(this.imgPath(src.id), this.imgPath(copy.id));
        if (src.hasThumb) fs.copyFileSync(this.thumbPath(src.id), this.thumbPath(copy.id));
      } catch (e) { return null; }
    }
    this.items.push(copy);   // board cards read left to right in the order they were added
    this._touch();
    return copy;
  }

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
    this._drop(this.items.filter((x) => !x.board && !(keepPinned && x.pinned)));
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
      if (it.pinned || it.board) continue;
      const old = keepDays > 0 && now - it.ts > keepDays * DAY;
      if (old || kept >= maxItems) { doomed.push(it); continue; }
      kept++;
      bytes += it.size || 0;
    }
    if (bytes > maxBytes) {
      for (let i = this.items.length - 1; i >= 0 && bytes > maxBytes; i--) {
        const it = this.items[i];
        if (it.pinned || it.board || doomed.includes(it)) continue;
        doomed.push(it);
        bytes -= it.size || 0;
      }
    }
    if (doomed.length) { this._drop(doomed); this._touch(); }
    return doomed.length;
  }

  // filter: all | text | image | files | link | pinned. Query: every word must match (case-insensitive).
  // board: a board id shows that board's cards; empty shows the history.
  query(q = '', filter = 'all', limit = 300, board = '') {
    const words = String(q).toLowerCase().split(/\s+/).filter(Boolean);
    const match = (it) => {
      if ((it.board || '') !== (board || '')) return false;
      if (filter === 'text' && it.type !== 'text') return false;
      if (filter === 'image' && it.type !== 'image') return false;
      if (filter === 'files' && it.type !== 'files') return false;
      if (filter === 'link' && it.tag !== 'link') return false;
      if (filter === 'pinned' && !it.pinned) return false;
      if (!words.length) return true;
      const hay = it.type === 'text' ? it.text.toLowerCase() : it.type === 'files' ? ('file ' + it.paths.join(' ')).toLowerCase() : `image ${it.w}x${it.h} png screenshot`;
      return words.every((w) => hay.includes(w));
    };
    const hits = this.items.filter(match);
    const ordered = [...hits.filter((x) => x.pinned), ...hits.filter((x) => !x.pinned)];
    return { total: ordered.length, all: this.items.filter((x) => (x.board || '') === (board || '')).length, items: ordered.slice(0, limit) };
  }

  counts() {
    const c = { all: this.items.length, text: 0, image: 0, files: 0, link: 0, pinned: 0 };
    for (const it of this.items) {
      if (it.type === 'text') c.text++; else if (it.type === 'files') c.files++; else c.image++;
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
      const json = JSON.stringify({ v: 3, items: this.items, boards: this.boards });
      fs.writeFileSync(tmp, this.codec ? this.codec.encode(json) : json);
      fs.renameSync(tmp, this.file);
      this._dirty = false;
    } catch (e) { /* ignore, retried on next change */ }
  }
}

module.exports = { HistoryStore, classify };
