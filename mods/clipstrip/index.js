'use strict';
// Clipboard strip: the clipboard as a row of cards along the bottom of the screen.
//  - Hold the hotkey's modifier and tap the key to walk along the cards; let go to paste (like Alt+Tab).
//  - Paste queue: copy several things in a row, then paste them one by one in the same order.
//  - Boards: named shelves whose cards never expire.
// It keeps its own history, separate from the "Clipboard history" mod, so the two can be compared.
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { pathToFileURL } = require('url');
const { HistoryStore } = require('./store');

const STRIP_H = 232;      // cards only
const PREVIEW_H = 340;    // extra height while a preview is open
const MARGIN = 20;
const SHOWN = 60;         // cards loaded into the strip
const MB = 1024 * 1024;
const KEYS_CLASS = 'MikaStripKeys1';
const KEYS_INIT = `Add-Type @"
using System; using System.Runtime.InteropServices;
public class ${KEYS_CLASS} {
 [DllImport("user32.dll")] static extern short GetAsyncKeyState(int k);
 [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
 // Windows opens an app's menu bar when Alt is pressed and let go with nothing in between.
 // The hotkey itself never reaches the app, so a key that means nothing is tapped for it instead.
 public static string Mask() { keybd_event(0xE8, 0, 0, UIntPtr.Zero); keybd_event(0xE8, 0, 2, UIntPtr.Zero); return "ok"; }
 static bool D(int k) { return (GetAsyncKeyState(k) & 0x8000) != 0; }
 public static string Down(int[] ks) {
  foreach (int k in ks) { if (k == 91) { if (!(D(91) || D(92))) return "0"; } else if (!D(k)) return "0"; }
  return "1";
 }
}
"@`;
let S = null;

const num = (v, d, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const limits = (s) => ({ maxItems: num(s.maxItems, 500, 20, 5000), keepDays: num(s.keepDays, 30, 0, 365), maxBytes: 500 * MB });
// The modifier keys of a hotkey such as "Alt+`", as Windows key codes.
function modifierKeys(accel) {
  const out = [];
  for (const p of String(accel || '').toLowerCase().split('+').map((x) => x.trim())) {
    if (p === 'alt' || p === 'option') out.push(18);
    else if (p === 'control' || p === 'ctrl' || p === 'commandorcontrol' || p === 'cmdorctrl') out.push(17);
    else if (p === 'shift') out.push(16);
    else if (p === 'super' || p === 'meta' || p === 'command' || p === 'cmd') out.push(91);
  }
  return out;
}
const pretty = (accel) => String(accel || '').split('+').map((p) => (/^(commandorcontrol|control)$/i.test(p) ? 'Ctrl' : /^super$/i.test(p) ? 'Win' : p)).join(' + ');

exports.modifierKeys = modifierKeys;

exports.start = async (api, settings) => {
  const { BrowserWindow, ipcMain, screen, clipboard, globalShortcut, nativeImage, shell, safeStorage } = api.electron;
  const warn = (m) => (api.warn || api.log)(m);
  const st = { api, settings: { ...settings }, handlers: [], invokes: [], keys: [], lastText: '', lastImg: '', imgAt: 0, selfImg: false, lastFiles: '',
    hold: false, sel: 0, taps: 0, shown: [], fastKeys: false, pollToken: 0, preview: false,
    queue: { on: false, ids: [], pasted: 0 } };
  S = st;
  const codec = () => {
    try {
      if (st.settings.encrypt === false || !safeStorage || !safeStorage.isEncryptionAvailable()) return null;
      return { encode: (text) => safeStorage.encryptString(text), decode: (buf) => safeStorage.decryptString(buf) };
    } catch (e) { return null; }
  };
  const sh = api.shell ? api.shell('') : null;            // file lists
  const keys = api.shell ? api.shell(KEYS_INIT) : null;   // "is the modifier still held?"
  st.store = new HistoryStore({ dir: api.dataDir, persist: true, codec: codec() });
  st.store.load();
  st.store.prune(limits(st.settings));

  // Asking Windows whether a key is down only helps if the answer comes back quickly.
  // Measured once at start; if it is slow the strip takes the keyboard focus instead.
  if (keys) {
    (async () => {
      const cmd = `[${KEYS_CLASS}]::Down([int[]]@(18))`;
      await keys.run(cmd);
      const t = Date.now();
      const out = await keys.run(cmd);
      st.fastKeys = /^[01]$/.test(String(out).trim()) && Date.now() - t < 250;
      api.log(st.fastKeys ? 'Hold-and-release: fast key check is on' : 'Hold-and-release: using keyboard focus (key check too slow)');
    })().catch(() => {});
  }

  // ---------- capture (same rules as the Clipboard history mod) ----------
  const excluded = () => {
    try {
      if (clipboard.readBuffer('ExcludeClipboardContentFromMonitorProcessing').length) return true;
      if (clipboard.readBuffer('Clipboard Viewer Ignore').length) return true;
      const can = clipboard.readBuffer('CanIncludeInClipboardHistory');
      if (can.length >= 4 && can.readUInt32LE(0) === 0) return true;
    } catch (e) { /* format not available */ }
    return false;
  };
  const captured = (item) => {
    if (!item) return;
    st.store.prune(limits(st.settings));
    if (st.queue.on) { st.queue.ids.push(item.id); pill(); }
  };
  try { st.lastText = clipboard.readText(); } catch (e) { /* ignore */ }
  const captureText = (t, formats) => {
    if (t === st.lastText) return;
    st.lastText = t;
    if (!t.trim() || Buffer.byteLength(t) > MB) return;
    if (excluded()) return;
    let html = '';
    if (formats.includes('text/html')) {
      try { html = clipboard.readHTML(); } catch (e) { html = ''; }
      if (Buffer.byteLength(html) > 400 * 1024) html = '';
    }
    captured(st.store.addText(t, html));
  };
  const captureImage = () => {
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
    if (st.selfImg) { st.selfImg = false; return; }
    if (excluded()) return;
    const png = img.toPNG();
    if (png.length > 25 * MB) return;
    const thumb = (width > 360 ? img.resize({ width: 360, quality: 'good' }) : img).toPNG();
    captured(st.store.addImage({ png, thumb, hash, width, height }));
  };
  const firstFile = () => { try { return clipboard.readBuffer('FileNameW').toString('utf16le').replace(/\0+$/, ''); } catch (e) { return ''; } };
  const captureFiles = async () => {
    if (!sh) return;
    const key = firstFile() || 'files';
    if (key === st.lastFiles) return;
    st.lastFiles = key;
    const out = await sh.run('(Get-Clipboard -Format FileDropList | ForEach-Object { $_.FullName }) -join [char]10');
    const paths = String(out || '').split(/\r?\n/).map((p) => p.trim()).filter((p) => /^([a-z]:\\|\\\\)/i.test(p));
    if (paths.length) captured(st.store.addFiles(paths));
  };
  const tick = () => {
    try {
      let text = ''; let formats = [];
      try { text = clipboard.readText(); } catch (e) { /* ignore */ }
      try { formats = clipboard.availableFormats(); } catch (e) { /* ignore */ }
      if (text) { captureText(text, formats); st.lastImg = ''; st.imgAt = 0; st.lastFiles = ''; }
      else {
        st.lastText = '';
        if (formats.some((f) => f.startsWith('image/'))) { captureImage(); st.lastFiles = ''; }
        else {
          st.lastImg = ''; st.imgAt = 0;
          if (formats.includes('text/uri-list')) captureFiles().catch((e) => api.log('Could not read the copied files: ' + e.message));
          else st.lastFiles = '';
        }
      }
    } catch (e) { api.log('Clipboard capture failed: ' + e.message); }
    st.timer = setTimeout(tick, 500);
  };
  st.timer = setTimeout(tick, 500);

  // ---------- putting a card back on the clipboard ----------
  // Resolves true once the clipboard holds the card.
  const writeItem = async (it, mode) => {
    if (it.type === 'text') {
      st.lastText = it.text;
      if (it.html && mode !== 'plain') clipboard.write({ text: it.text, html: it.html }); else clipboard.writeText(it.text);
      return true;
    }
    if (it.type === 'files') {
      const there = it.paths.filter((p) => { try { return fs.existsSync(p); } catch (e) { return false; } });
      if (!sh || !there.length) { api.log(there.length ? 'Pasting files needs MIKA Mods 0.2.0 or newer' : 'Those files are no longer where they were'); return false; }
      st.lastFiles = there[0];
      await sh.run(`Set-Clipboard -LiteralPath @(${there.map((p) => "'" + p.replace(/'/g, "''") + "'").join(',')})`);
      return true;
    }
    const img = nativeImage.createFromPath(st.store.imgPath(it.id));
    if (img.isEmpty()) return false;
    st.selfImg = true;
    setTimeout(() => { st.selfImg = false; }, 2500);
    clipboard.writeImage(img);
    return true;
  };

  // ---------- data for the window ----------
  const fileUrl = (p) => pathToFileURL(p).href;
  const summary = (it) => {
    const base = { id: it.id, type: it.type, ts: it.ts, board: it.board || '' };
    if (it.type === 'text') return { ...base, tag: it.tag || '', len: it.text.length, text: it.text.slice(0, 400), rich: !!it.html };
    if (it.type === 'files') return { ...base, count: it.paths.length, names: it.paths.slice(0, 3).map((p) => path.win32.basename(p)), paths: it.paths.slice(0, 100) };
    return { ...base, w: it.w, h: it.h, size: it.size, thumb: fileUrl(it.hasThumb ? st.store.thumbPath(it.id) : st.store.imgPath(it.id)), url: fileUrl(st.store.imgPath(it.id)) };
  };
  const snapshot = (q, board) => {
    const boards = st.store.boards.map((b) => ({ id: b.id, name: b.name, count: st.store.items.filter((x) => x.board === b.id).length }));
    let items;
    if (board === 'queue') items = st.queue.ids.map((id) => st.store.get(id)).filter(Boolean);
    else items = st.store.query(typeof q === 'string' ? q.slice(0, 200) : '', 'all', SHOWN, typeof board === 'string' ? board : '').items;
    return { items: items.map(summary), boards, queue: { on: st.queue.on, waiting: st.queue.ids.length, pasted: st.queue.pasted },
      keys: { open: pretty(st.settings.hotkey), queue: pretty(st.settings.queueKey) }, keepDays: limits(st.settings).keepDays };
  };

  // ---------- the strip window ----------
  const on = (ch, fn) => { ipcMain.on(ch, fn); st.handlers.push([ch, fn]); };
  const handle = (ch, fn) => { ipcMain.handle(ch, fn); st.invokes.push(ch); };
  const isId = (v) => typeof v === 'string' && v.length < 40;
  const alive = () => st.win && !st.win.isDestroyed();
  const send = (ch, data) => { if (alive()) st.win.webContents.send(ch, data); };
  const hide = () => { st.hold = false; st.pollToken++; st.preview = false; if (alive()) st.win.hide(); };

  st.win = new BrowserWindow({ width: 1200, height: STRIP_H, show: false, frame: false, resizable: false, skipTaskbar: true, alwaysOnTop: true,
    transparent: false, backgroundColor: '#15181d', webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false } });
  st.win.setAlwaysOnTop(true, 'screen-saver');
  st.win.loadFile(path.join(__dirname, 'strip.html'));
  st.win.on('blur', () => { if (!st.hold) hide(); });

  const place = () => {
    const wa = (st.area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea);
    const h = STRIP_H + (st.preview ? PREVIEW_H : 0);
    st.win.setBounds({ x: wa.x + MARGIN, y: wa.y + wa.height - h - MARGIN, width: wa.width - MARGIN * 2, height: h });
  };
  const pick = async (id, mode) => {
    const it = isId(id) ? st.store.get(id) : null;
    hide();
    if (!it) return;
    try {
      if (!(await writeItem(it, mode))) return;
      st.store.use(id);
      if (mode !== 'copy') setTimeout(() => api.paste(), 80);
    } catch (e) { api.log('Could not paste that card: ' + e.message); }
  };

  // Letting go of the modifier: after two or more taps it pastes the lit card;
  // after a single tap the strip simply stays open to browse.
  const release = () => {
    if (!st.hold) return;
    st.hold = false; st.pollToken++;
    if (st.taps >= 2 && st.shown[st.sel]) return pick(st.shown[st.sel], 'paste');
    if (alive()) { st.win.show(); st.win.focus(); send('strip:mode', 'browse'); }
  };
  const pollRelease = async () => {
    const token = ++st.pollToken;
    const cmd = `[${KEYS_CLASS}]::Down([int[]]@(${modifierKeys(st.settings.hotkey).join(',')}))`;
    const until = Date.now() + 30000;
    while (st.hold && token === st.pollToken && Date.now() < until) {
      const out = String(await keys.run(cmd)).trim();
      if (token !== st.pollToken) return;
      if (out !== '1') return release();
      await new Promise((r) => setTimeout(r, 45));
    }
    if (token === st.pollToken) { st.taps = 1; release(); }   // held for very long: just leave it open
  };
  const open = () => {
    if (!alive()) return;
    // A key held down repeats many times a second: only separate presses count as taps.
    const now = Date.now(); const repeat = now - (st.lastHot || 0) < 90; st.lastHot = now;
    if (repeat) return;
    if (st.win.isVisible()) {
      if (!st.hold) return hide();
      st.taps++;
      st.sel = st.shown.length ? (st.sel + 1) % st.shown.length : 0;
      return send('strip:sel', st.sel);
    }
    st.shown = st.store.query('', 'all', SHOWN, '').items.map((x) => x.id);
    st.sel = 0; st.taps = 1; st.preview = false;
    const mods = modifierKeys(st.settings.hotkey);
    st.hold = mods.length > 0;
    place();
    send('strip:open', { hold: st.hold });
    // With the fast key check the strip does not take focus while you hold: your app stays
    // active, so the paste lands exactly where the cursor was.
    if (st.hold && st.fastKeys) {
      if (mods.includes(18)) keys.run(`[${KEYS_CLASS}]::Mask()`).catch(() => {});
      st.win.showInactive(); pollRelease();
    }
    else { st.win.show(); st.win.focus(); }
  };
  st.open = open;

  handle('strip:data', (_e, q, board) => snapshot(q, board));
  handle('strip:detail', (_e, id) => { const it = isId(id) ? st.store.get(id) : null; return it && it.type === 'text' ? { text: it.text.slice(0, 200000), len: it.text.length } : null; });
  handle('strip:del', (_e, id) => { if (isId(id)) { st.store.remove(id); st.queue.ids = st.queue.ids.filter((x) => x !== id); } return true; });
  handle('strip:boardAdd', (_e, name) => { const b = st.store.addBoard(name); return b ? b.id : ''; });
  handle('strip:boardDel', (_e, id) => (isId(id) ? st.store.removeBoard(id) : false));
  handle('strip:saveTo', (_e, id, board) => !!(isId(id) && isId(board) && st.store.saveTo(id, board)));
  handle('strip:clear', () => { st.store.clear({ keepPinned: false }); return true; });
  on('strip:pick', (_e, id, mode) => { pick(id, mode); });
  on('strip:close', hide);
  on('strip:released', release);   // seen by the window itself when it has the keyboard focus
  on('strip:preview', (_e, open_) => { st.preview = !!open_; if (alive() && st.win.isVisible()) { const wa = st.area; const h = STRIP_H + (st.preview ? PREVIEW_H : 0); st.win.setBounds({ x: wa.x + MARGIN, y: wa.y + wa.height - h - MARGIN, width: wa.width - MARGIN * 2, height: h }); } });
  on('strip:openFolder', () => { hide(); shell.openPath(api.dataDir); });

  // ---------- paste queue ----------
  // One hotkey does it all: the first press starts a queue, every copy joins it,
  // every later press pastes the next one. The queue ends when it is empty.
  const pillText = () => {
    const q = st.queue; const key = pretty(st.settings.queueKey);
    if (!q.ids.length && !q.pasted) return ['Queue started', `Copy things in order, then press ${key} to paste each`];
    if (!q.ids.length) return ['Queue finished', `${q.pasted} pasted`];
    return [`Queue: ${q.ids.length} waiting`, q.pasted ? `${q.pasted} pasted · ${key} pastes the next` : `${key} pastes the first · keep copying to add more`];
  };
  const closePill = () => { clearTimeout(st.pillTimer); if (st.pill && !st.pill.isDestroyed()) st.pill.destroy(); st.pill = null; };
  function pill(lingerMs) {
    clearTimeout(st.pillTimer);
    const [a, b] = pillText();
    const draw = () => { if (st.pill && !st.pill.isDestroyed()) st.pill.webContents.executeJavaScript(`document.getElementById('a').textContent=${JSON.stringify(a)};document.getElementById('b').textContent=${JSON.stringify(b)}`).catch(() => {}); };
    if (!st.pill || st.pill.isDestroyed()) {
      const wa = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
      st.pill = new BrowserWindow({ width: 420, height: 64, x: Math.round(wa.x + wa.width / 2 - 210), y: wa.y + wa.height - 64 - 28, frame: false, transparent: true,
        focusable: false, skipTaskbar: true, alwaysOnTop: true, resizable: false, show: false, webPreferences: { sandbox: true } });
      st.pill.setIgnoreMouseEvents(true); st.pill.setAlwaysOnTop(true, 'screen-saver');
      const html = '<body style="margin:0;font:13px Segoe UI,sans-serif;color:#e8eaee"><div style="margin:4px;height:54px;border-radius:28px;background:#15181d;border:1px solid #00aaff;box-shadow:0 4px 14px rgba(0,0,0,.45);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px"><b id="a"></b><span id="b" style="font-size:11.5px;color:#9aa1ad"></span></div></body>';
      st.pill.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
      st.pill.once('ready-to-show', () => { if (st.pill && !st.pill.isDestroyed()) { st.pill.showInactive(); draw(); } });
    } else draw();
    if (lingerMs) st.pillTimer = setTimeout(closePill, lingerMs);
  }
  const queueNext = async () => {
    const q = st.queue;
    if (!q.on) { q.on = true; q.ids = []; q.pasted = 0; return pill(); }
    if (!q.ids.length) { q.on = false; return closePill(); }   // pressed again with nothing copied: cancel
    const it = st.store.get(q.ids.shift());
    try { if (it && (await writeItem(it, 'paste'))) { q.pasted++; api.paste(); } }
    catch (e) { api.log('Queue paste failed: ' + e.message); }
    if (!q.ids.length) { pill(1600); q.on = false; } else pill();
  };
  st.queueNext = queueNext;
  st.closePill = closePill;

  // ---------- hotkeys ----------
  const reg = (key, fn, what) => {
    if (!key) return;
    try { if (globalShortcut.register(key, fn)) st.keys.push(key); else warn(`${what} hotkey ${pretty(key)} is taken by another app`); }
    catch (e) { warn(`${what} hotkey is not valid: ${key}`); }
  };
  reg(st.settings.hotkey, open, 'Open');
  reg(st.settings.queueKey, () => { queueNext(); }, 'Queue');
  return st;
};

exports.stop = async () => {
  if (!S) return;
  const { ipcMain, globalShortcut } = S.api.electron;
  clearTimeout(S.timer);
  S.hold = false; S.pollToken++;
  if (S.closePill) S.closePill();
  for (const [ch, fn] of S.handlers) ipcMain.removeListener(ch, fn);
  for (const ch of S.invokes) ipcMain.removeHandler(ch);
  for (const k of S.keys) try { globalShortcut.unregister(k); } catch (e) { /* ignore */ }
  if (S.win && !S.win.isDestroyed()) S.win.destroy();
  if (S.store) S.store.save();
  S = null;
};
