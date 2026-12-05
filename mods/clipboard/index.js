'use strict';
const path = require('path');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { HistoryStore } = require('./store');

const W = 520;
const H = 600;
const MB = 1024 * 1024;
let S = null;

const num = (v, d, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const limits = (s) => ({
  maxItems: num(s.maxItems, 500, 20, 5000),
  keepDays: num(s.keepDays, 30, 0, 365),
  maxBytes: num(s.maxStorageMB, 500, 50, 5000) * MB
});

exports.start = async (api, settings) => {
  const { BrowserWindow, ipcMain, screen, clipboard, globalShortcut, nativeImage } = api.electron;
  const st = { api, settings: { ...settings }, handlers: [], invokes: [], lastText: '', lastImg: '', selfImg: false, hotkey: null };
  S = st;
  st.store = new HistoryStore({ dir: api.dataDir, persist: st.settings.persist !== false });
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

  const captureText = (t) => {
    if (t === st.lastText) return;
    st.lastText = t;
    if (!t.trim()) return;
    if (Buffer.byteLength(t) > num(st.settings.maxTextKB, 1024, 1, 10240) * 1024) return;
    if (st.settings.skipSensitive !== false && excluded()) return;
    st.store.addText(t);
    st.store.prune(limits(st.settings));
  };

  const captureImage = () => {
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
      try { text = clipboard.readText(); } catch (e) { /* ignore */ }
      if (text) {
        captureText(text);
        st.lastImg = '';
      } else {
        st.lastText = '';
        let formats = [];
        try { formats = clipboard.availableFormats(); } catch (e) { /* ignore */ }
        if (formats.some((f) => f.startsWith('image/'))) captureImage(); else st.lastImg = '';
      }
    } catch (e) { api.log('Clipboard capture failed: ' + e.message); }
    st.timer = setTimeout(tick, 600);
  };
  st.timer = setTimeout(tick, 600);

  const imgUrl = (it) => pathToFileURL(st.store.imgPath(it.id)).href;
  const thumbUrl = (it) => pathToFileURL(it.hasThumb ? st.store.thumbPath(it.id) : st.store.imgPath(it.id)).href;
  const summary = (it) => (it.type === 'text'
    ? { id: it.id, type: 'text', pinned: it.pinned, ts: it.ts, tag: it.tag || '', len: it.text.length, text: it.text.slice(0, 300) }
    : { id: it.id, type: 'image', pinned: it.pinned, ts: it.ts, w: it.w, h: it.h, size: it.size, thumb: thumbUrl(it), url: imgUrl(it) });
  const snapshot = (q, filter) => {
    const r = st.store.query(typeof q === 'string' ? q.slice(0, 200) : '', typeof filter === 'string' ? filter : 'all');
    return { total: r.total, all: r.all, counts: st.store.counts(), items: r.items.map(summary) };
  };

  const on = (ch, fn) => { ipcMain.on(ch, fn); st.handlers.push([ch, fn]); };
  const handle = (ch, fn) => { ipcMain.handle(ch, fn); st.invokes.push(ch); };
  const hide = () => { if (st.win && !st.win.isDestroyed()) st.win.hide(); };
  const isId = (v) => typeof v === 'string' && v.length < 40;

  handle('clip:query', (_e, q, filter) => snapshot(q, filter));
  handle('clip:detail', (_e, id) => {
    const it = isId(id) ? st.store.get(id) : null;
    if (!it || it.type !== 'text') return null;
    return { text: it.text.slice(0, 2000), len: it.text.length };
  });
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
      let t = it.text;
      if (mode === 'line') t = t.replace(/\s*[\r\n]+\s*/g, ' ').trim();
      st.lastText = t;
      clipboard.writeText(t);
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

  st.win = new BrowserWindow({ width: W, height: H, show: false, frame: false, resizable: false, skipTaskbar: true, alwaysOnTop: true,
    transparent: false, backgroundColor: '#15181d', webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false } });
  st.win.setAlwaysOnTop(true, 'screen-saver');
  st.win.loadFile(path.join(__dirname, 'popup.html'));
  st.win.on('blur', hide);

  const open = () => {
    if (st.win.isVisible()) return hide();
    const p = screen.getCursorScreenPoint();
    const wa = screen.getDisplayNearestPoint(p).workArea;
    const x = Math.min(Math.max(p.x - 40, wa.x), wa.x + wa.width - W);
    const y = Math.min(Math.max(p.y - 40, wa.y), wa.y + wa.height - H);
    st.win.setPosition(Math.round(x), Math.round(y));
    st.win.webContents.send('clip:open');
    st.win.show(); st.win.focus();
  };
  st.open = open;

  st.register = () => {
    if (st.hotkey) { try { globalShortcut.unregister(st.hotkey); } catch (e) { /* ignore */ } st.hotkey = null; }
    const key = st.settings.hotkey;
    if (!key) return;
    try {
      if (globalShortcut.register(key, open)) st.hotkey = key;
      else api.log('Hotkey is taken by another app: ' + key);
    } catch (e) { api.log('Invalid hotkey: ' + e.message); }
  };
  st.register();
  return st;
};

exports.onSettings = async (st, settings) => {
  if (!st) return;
  const hotkeyChanged = settings.hotkey !== st.settings.hotkey;
  st.settings = { ...settings };
  st.store.setPersist(settings.persist !== false);
  st.store.prune(limits(st.settings));
  if (hotkeyChanged) st.register();
};

exports.stop = async () => {
  if (!S) return;
  const { ipcMain, globalShortcut } = S.api.electron;
  clearTimeout(S.timer);
  for (const [ch, fn] of S.handlers) ipcMain.removeListener(ch, fn);
  for (const ch of S.invokes) ipcMain.removeHandler(ch);
  if (S.hotkey) try { globalShortcut.unregister(S.hotkey); } catch (e) { /* ignore */ }
  if (S.win && !S.win.isDestroyed()) S.win.destroy();
  S.store.save();
  if (!S.store.persist) S.store.wipe();
  S = null;
};
