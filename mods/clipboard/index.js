'use strict';
const path = require('path');
const fs = require('fs');

let S = null;

exports.start = async (api, settings) => {
  const { BrowserWindow, ipcMain, screen, clipboard, globalShortcut } = api.electron;
  const file = path.join(api.dataDir, 'history.json');
  const st = { api, settings, items: [], last: '', handlers: [] };
  S = st;
  if (settings.persist) { try { st.items = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { /* none yet */ } }
  else { try { fs.unlinkSync(file); } catch (e) { /* none */ } }
  const save = () => { if (settings.persist) { try { fs.writeFileSync(file, JSON.stringify(st.items)); } catch (e) { /* ignore */ } } };
  const max = () => Math.max(5, Number(settings.maxItems) || 40);

  try { st.last = clipboard.readText(); } catch (e) { /* ignore */ }
  st.timer = setInterval(() => {
    let t = '';
    try { t = clipboard.readText(); } catch (e) { return; }
    if (!t || t === st.last || t.length > 20000) { st.last = t || st.last; return; }
    st.last = t;
    st.items = [t, ...st.items.filter((x) => x !== t)].slice(0, max());
    save();
  }, 600);

  const on = (ch, fn) => { ipcMain.on(ch, fn); st.handlers.push([ch, fn]); };
  const hide = () => { if (st.win && !st.win.isDestroyed()) st.win.hide(); };
  on('clip:close', hide);
  on('clip:clear', () => { st.items = []; st.last = clipboard.readText(); save(); if (st.win) st.win.webContents.send('clip:items', st.items); });
  on('clip:pick', (_e, i) => {
    const t = st.items[i];
    hide();
    if (typeof t !== 'string') return;
    st.last = t;
    st.items = [t, ...st.items.filter((x) => x !== t)];
    clipboard.writeText(t);
    setTimeout(() => api.paste(), 80);
  });

  st.win = new BrowserWindow({ width: 380, height: 440, show: false, frame: false, resizable: false, skipTaskbar: true, alwaysOnTop: true,
    transparent: false, backgroundColor: '#15181d', webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false } });
  st.win.setAlwaysOnTop(true, 'screen-saver');
  st.win.loadFile(path.join(__dirname, 'popup.html'));
  st.win.on('blur', hide);

  const open = () => {
    if (st.win.isVisible()) return hide();
    const p = screen.getCursorScreenPoint();
    const wa = screen.getDisplayNearestPoint(p).workArea;
    const x = Math.min(Math.max(p.x - 40, wa.x), wa.x + wa.width - 380);
    const y = Math.min(Math.max(p.y - 40, wa.y), wa.y + wa.height - 440);
    st.win.setPosition(Math.round(x), Math.round(y));
    st.win.webContents.send('clip:items', st.items);
    st.win.show(); st.win.focus();
  };
  if (settings.hotkey) {
    try { if (!globalShortcut.register(settings.hotkey, open)) api.log('Hotkey is taken by another app: ' + settings.hotkey); st.hotkey = settings.hotkey; }
    catch (e) { api.log('Invalid hotkey: ' + e.message); }
  }
  return st;
};

exports.stop = async () => {
  if (!S) return;
  const { ipcMain, globalShortcut } = S.api.electron;
  clearInterval(S.timer);
  for (const [ch, fn] of S.handlers) ipcMain.removeListener(ch, fn);
  if (S.hotkey) try { globalShortcut.unregister(S.hotkey); } catch (e) { /* ignore */ }
  if (S.win && !S.win.isDestroyed()) S.win.destroy();
  S = null;
};
