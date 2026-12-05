'use strict';
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { HistoryStore } = require('./store');

const W = 520;          // list width
const MAX_H = 620;      // the list grows with its content up to this height
const MIN_H = 150;
const MB = 1024 * 1024;
let S = null;

const num = (v, d, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const limits = (s) => ({
  maxItems: num(s.maxItems, 500, 20, 5000),
  keepDays: num(s.keepDays, 30, 0, 365),
  maxBytes: num(s.maxStorageMB, 500, 50, 5000) * MB
});

exports.start = async (api, settings) => {
  const { BrowserWindow, ipcMain, screen, clipboard, globalShortcut, nativeImage, shell, safeStorage } = api.electron;
  const warn = (m) => (api.warn || api.log)(m);
  const st = { api, settings: { ...settings }, handlers: [], invokes: [], lastText: '', lastImg: '', imgAt: 0, selfImg: false, hotkey: null, size: { w: W, h: 320 }, pending: null };
  S = st;
  // The saved text history is encrypted with your Windows account (images stay as normal picture files).
  const codec = () => {
    try {
      if (st.settings.encrypt === false || !safeStorage || !safeStorage.isEncryptionAvailable()) return null;
      return { encode: (text) => safeStorage.encryptString(text), decode: (buf) => safeStorage.decryptString(buf) };
    } catch (e) { return null; }
  };
  st.codec = codec;
  // File lists are read and written through PowerShell (Electron cannot do it). Needs MIKA Mods 0.2.0 or newer.
  const sh = api.shell ? api.shell('') : null;
  st.lastFiles = '';
  st.store = new HistoryStore({ dir: api.dataDir, persist: st.settings.persist !== false, codec: codec() });
  st.store.load();
  st.store.prune(limits(st.settings));

  // Password managers mark sensitive copies with these formats so history tools skip them.
  const excluded = () => {
    try {
      if (clipboard.readBuffer('ExcludeClipboardContentFromMonitorProcessing').length) return true;
      if (clipboard.readBuffer('Clipboard Viewer Ignore').length) return true;
      const can = clipboard.readBuffer('CanIncludeInClipboardHistory');
      if (can.length >= 4 && can.readUInt32LE(0) === 0) return true;
    } catch (e) { /* format not available */ }
    return false;
  };

  try { st.lastText = clipboard.readText(); } catch (e) { /* ignore */ }

  const captureText = (t, formats) => {
    if (t === st.lastText) return;
    st.lastText = t;
    if (!t.trim()) return;
    if (Buffer.byteLength(t) > num(st.settings.maxTextKB, 1024, 1, 10240) * 1024) return;
    if (st.settings.skipSensitive !== false && excluded()) return;
    // Keep the formatting too (bold, links, table cells) when the app that copied offered it.
    let html = '';
    if (st.settings.keepFormatting !== false && formats.includes('text/html')) {
      try { html = clipboard.readHTML(); } catch (e) { html = ''; }
      if (Buffer.byteLength(html) > 400 * 1024) html = '';
    }
    st.store.addText(t, html);
    st.store.prune(limits(st.settings));
  };

  const firstFile = () => {
    try { return clipboard.readBuffer('FileNameW').toString('utf16le').replace(/\0+$/, ''); } catch (e) { return ''; }
  };
  const captureFiles = async () => {
    if (!sh || st.settings.saveFiles === false) return;
    const key = firstFile() || 'files';
    if (key === st.lastFiles) return;
    st.lastFiles = key;
    const out = await sh.run('(Get-Clipboard -Format FileDropList | ForEach-Object { $_.FullName }) -join [char]10');
    const paths = String(out || '').split(/\r?\n/).map((p) => p.trim()).filter((p) => /^([a-z]:\\|\\\\)/i.test(p));
    if (paths.length) { st.store.addFiles(paths); st.store.prune(limits(st.settings)); }
  };

  const captureImage = () => {
    // Reading a big image and comparing it is heavy, so while one image sits on the clipboard
    // it is re-checked every few seconds instead of on every tick.
    const now = Date.now();
    if (st.lastImg && now - st.imgAt < 2500) return;
    st.imgAt = now;
    let img;
    try { img = clipboard.readImage(); } catch (e) { return; }
    if (!img || img.isEmpty()) return;
    const { width, height } = img.getSize();
    const hash = crypto.createHash('sha1').update(img.toBitmap()).digest('hex');
    if (hash === st.lastImg) return;
    st.lastImg = hash;
    if (st.selfImg) { st.selfImg = false; return; } // our own paste writing the image back
    if (st.settings.saveImages === false) return;
    if (st.settings.skipSensitive !== false && excluded()) return;
    const png = img.toPNG();
    if (png.length > num(st.settings.maxImageMB, 25, 1, 100) * MB) return;
    const thumb = (width > 240 ? img.resize({ width: 240, quality: 'good' }) : img).toPNG();
    st.store.addImage({ png, thumb, hash, width, height });
    st.store.prune(limits(st.settings));
  };

  const tick = () => {
    try {
      let text = '';
      let formats = [];
      try { text = clipboard.readText(); } catch (e) { /* ignore */ }
      try { formats = clipboard.availableFormats(); } catch (e) { /* ignore */ }
      if (text) {
        captureText(text, formats);
        st.lastImg = ''; st.imgAt = 0; st.lastFiles = '';
      } else {
        st.lastText = '';
        if (formats.some((f) => f.startsWith('image/'))) { captureImage(); st.lastFiles = ''; }
        else {
          st.lastImg = ''; st.imgAt = 0;
          if (formats.includes('text/uri-list')) captureFiles().catch((e) => api.log('Could not read the copied files: ' + e.message));
          else st.lastFiles = '';
        }
      }
    } catch (e) { api.log('Clipboard capture failed: ' + e.message); }
    st.timer = setTimeout(tick, 600);
  };
  st.timer = setTimeout(tick, 600);

  const imgUrl = (it) => pathToFileURL(st.store.imgPath(it.id)).href;
  const thumbUrl = (it) => pathToFileURL(it.hasThumb ? st.store.thumbPath(it.id) : st.store.imgPath(it.id)).href;
  const summary = (it) => (it.type === 'text'
    ? { id: it.id, type: 'text', pinned: it.pinned, ts: it.ts, tag: it.tag || '', len: it.text.length, text: it.text.slice(0, 300), rich: !!it.html }
    : it.type === 'files'
    ? { id: it.id, type: 'files', pinned: it.pinned, ts: it.ts, count: it.paths.length, names: it.paths.slice(0, 3).map((p) => path.win32.basename(p)), paths: it.paths.slice(0, 200) }
    : { id: it.id, type: 'image', pinned: it.pinned, ts: it.ts, w: it.w, h: it.h, size: it.size, thumb: thumbUrl(it), url: imgUrl(it) });
  const snapshot = (q, filter) => {
    const r = st.store.query(typeof q === 'string' ? q.slice(0, 200) : '', typeof filter === 'string' ? filter : 'all');
    return { total: r.total, all: r.all, counts: st.store.counts(), items: r.items.map(summary),
      keep: { days: limits(st.settings).keepDays, items: limits(st.settings).maxItems, saved: st.settings.persist !== false } };
  };

  const on = (ch, fn) => { ipcMain.on(ch, fn); st.handlers.push([ch, fn]); };
  const handle = (ch, fn) => { ipcMain.handle(ch, fn); st.invokes.push(ch); };
  const hide = () => { if (st.win && !st.win.isDestroyed()) st.win.hide(); };
  const isId = (v) => typeof v === 'string' && v.length < 40;

  handle('clip:query', (_e, q, filter) => snapshot(q, filter));
  handle('clip:detail', (_e, id) => {
    const it = isId(id) ? st.store.get(id) : null;
    if (!it || it.type !== 'text') return null;
    return { text: it.text.slice(0, 200000), len: it.text.length };
  });
  on('clip:openFolder', () => { hide(); shell.openPath(api.dataDir); });
  on('clip:openImage', (_e, id) => { const it = isId(id) ? st.store.get(id) : null; if (it && it.type === 'image') { hide(); shell.openPath(st.store.imgPath(id)); } });
  handle('clip:pin', (_e, id) => { if (isId(id)) st.store.togglePin(id); return true; });
  handle('clip:delete', (_e, id) => { if (isId(id)) st.store.remove(id); return true; });
  handle('clip:clear', (_e, all) => { st.store.clear({ keepPinned: !all }); return true; });
  on('clip:close', hide);
  on('clip:pick', (_e, id, mode) => {
    const it = isId(id) ? st.store.get(id) : null;
    hide();
    if (!it) return;
    st.store.use(id);
    if (it.type === 'text') {
      st.lastText = it.text;
      // "plain" drops the formatting; otherwise the text goes back exactly as it was copied.
      if (it.html && mode !== 'plain') clipboard.write({ text: it.text, html: it.html });
      else clipboard.writeText(it.text);
    } else if (it.type === 'files') {
      const there = it.paths.filter((p) => { try { return fs.existsSync(p); } catch (e) { return false; } });
      if (!sh || !there.length) { api.log(there.length ? 'Pasting files needs MIKA Mods 0.2.0 or newer' : 'Those files are no longer where they were'); return; }
      st.lastFiles = there[0];
      const list = there.map((p) => "'" + p.replace(/'/g, "''") + "'").join(',');
      sh.run(`Set-Clipboard -LiteralPath @(${list})`).then(() => { if (mode !== 'copy') api.paste(); }).catch((e) => api.log('Could not copy the files: ' + e.message));
      return;
    } else {
      try {
        const img = nativeImage.createFromPath(st.store.imgPath(id));
        if (img.isEmpty()) return;
        st.selfImg = true;
        setTimeout(() => { st.selfImg = false; }, 2500);
        clipboard.writeImage(img);
      } catch (e) { api.log('Could not copy image: ' + e.message); return; }
    }
    if (mode !== 'copy') setTimeout(() => api.paste(), 80);
  });

  st.win = new BrowserWindow({ width: W, height: st.size.h, show: false, frame: false, resizable: false, skipTaskbar: true, alwaysOnTop: true,
    transparent: false, backgroundColor: '#15181d', webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false } });
  st.win.setAlwaysOnTop(true, 'screen-saver');
  st.win.loadFile(path.join(__dirname, 'popup.html'));
  st.win.on('blur', hide);

  // The window is as tall as its content (a short history is a short window) and grows for a preview.
  const place = (anchor) => {
    const wa = screen.getDisplayNearestPoint(anchor).workArea;
    const w = Math.min(st.size.w, wa.width), h = Math.min(st.size.h, wa.height);
    const x = Math.min(Math.max(anchor.x, wa.x), wa.x + wa.width - w);
    const y = Math.min(Math.max(anchor.y, wa.y), wa.y + wa.height - h);
    st.win.setBounds({ x: Math.round(x), y: Math.round(y), width: Math.round(w), height: Math.round(h) });
  };
  const reveal = () => {
    if (!st.pending || st.win.isDestroyed()) return;
    clearTimeout(st.pending.timer);
    const anchor = st.pending.anchor; st.pending = null;
    place(anchor);
    st.win.show(); st.win.focus();
  };
  on('clip:size', (_e, w, h) => {
    if (st.win.isDestroyed()) return;
    st.size = { w: Math.round(num(w, W, W, 1100)), h: Math.round(num(h, 320, MIN_H, 760)) };
    if (st.pending) return reveal();
    if (st.win.isVisible()) { const b = st.win.getBounds(); place({ x: b.x, y: b.y }); }
  });
  const open = () => {
    if (st.win.isVisible()) return hide();
    const p = screen.getCursorScreenPoint();
    let anchor = { x: p.x - 40, y: p.y - 40 };
    if (st.settings.position === 'Center') {
      const wa = screen.getDisplayNearestPoint(p).workArea;
      anchor = { x: wa.x + (wa.width - W) / 2, y: wa.y + wa.height * 0.18 };
    }
    // Shown as soon as the page reports its size, so it never flashes at the wrong height.
    st.pending = { anchor, timer: setTimeout(reveal, 350) };
    st.win.webContents.send('clip:open');
  };
  st.open = open;

  st.register = () => {
    if (st.hotkey) { try { globalShortcut.unregister(st.hotkey); } catch (e) { /* ignore */ } st.hotkey = null; }
    const key = st.settings.hotkey;
    if (!key) return;
    try {
      if (globalShortcut.register(key, open)) st.hotkey = key;
      else warn(`Hotkey ${key} is taken by another app`);
    } catch (e) { warn('Hotkey is not valid: ' + key); }
  };
  st.register();
  return st;
};

exports.onSettings = async (st, settings) => {
  if (!st) return;
  const hotkeyChanged = settings.hotkey !== st.settings.hotkey;
  st.settings = { ...settings };
  st.store.setPersist(settings.persist !== false);
  st.store.setCodec(st.codec());
  st.store.prune(limits(st.settings));
  if (hotkeyChanged) st.register();
};

exports.stop = async () => {
  if (!S) return;
  const { ipcMain, globalShortcut } = S.api.electron;
  clearTimeout(S.timer);
  if (S.pending) clearTimeout(S.pending.timer);
  for (const [ch, fn] of S.handlers) ipcMain.removeListener(ch, fn);
  for (const ch of S.invokes) ipcMain.removeHandler(ch);
  if (S.hotkey) try { globalShortcut.unregister(S.hotkey); } catch (e) { /* ignore */ }
  if (S.win && !S.win.isDestroyed()) S.win.destroy();
  S.store.save();
  if (!S.store.persist) S.store.wipe();
  S = null;
};
