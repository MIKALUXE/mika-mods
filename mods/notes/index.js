"use strict";
const path = require('path');
const fs = require('fs');
let S = null;

exports.start = async (api, settings) => {
  const { BrowserWindow, ipcMain, screen, globalShortcut } = api.electron;
  const file = path.join(api.dataDir, 'notes.json');
  const warn = (m) => (api.warn || api.log)(m);
  const st = { api, notes: [] };
  S = st;
  try { const saved = JSON.parse(fs.readFileSync(file, 'utf8')); if (Array.isArray(saved)) st.notes = saved.filter((n) => n && typeof n.text === 'string'); } catch (e) { /* new */ }
  if (!st.notes.length) st.notes = [{ id: Date.now(), text: '', ts: Date.now() }];
  // Written to a spare file first, so a crash in the middle of saving can never empty your notes.
  const save = () => { try { fs.writeFileSync(file + '.tmp', JSON.stringify(st.notes)); fs.renameSync(file + '.tmp', file); } catch (e) { api.log('Could not save notes: ' + e.message); } };
  ipcMain.handle('notes:get', () => st.notes);
  ipcMain.handle('notes:save', (_e, id, text) => { const n = st.notes.find((x) => x.id === id); if (n) { n.text = String(text).slice(0, 200000); n.ts = Date.now(); save(); } });
  ipcMain.handle('notes:new', () => { const n = { id: Date.now(), text: '', ts: Date.now() }; st.notes.unshift(n); save(); return st.notes; });
  ipcMain.handle('notes:del', (_e, id) => { st.notes = st.notes.filter((x) => x.id !== id); if (!st.notes.length) st.notes = [{ id: Date.now(), text: '', ts: Date.now() }]; save(); return st.notes; });
  ipcMain.on('notes:close', () => { if (st.win && !st.win.isDestroyed()) st.win.hide(); });

  st.win = new BrowserWindow({ width: 560, height: 420, show: false, frame: false, resizable: true, skipTaskbar: true, alwaysOnTop: true,
    backgroundColor: '#15181d', webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false } });
  st.win.setAlwaysOnTop(true, 'screen-saver');
  st.win.loadFile(path.join(__dirname, 'popup.html'));
  st.win.on('blur', () => { if (!st.win.isDestroyed()) st.win.hide(); });
  const open = () => {
    if (st.win.isVisible()) return st.win.hide();
    const wa = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    st.win.setPosition(Math.round(wa.x + wa.width - 580), Math.round(wa.y + 60));
    st.win.webContents.send('notes:open'); st.win.show(); st.win.focus();
  };
  const key = settings.hotkey === undefined ? 'Control+Alt+N' : settings.hotkey;
  if (key) {
    try { if (globalShortcut.register(key, open)) st.hotkey = key; else warn(`Hotkey ${key} is taken by another app`); }
    catch (e) { warn('Hotkey is not valid: ' + key); }
  }
  return st;
};

exports.stop = async () => {
  if (!S) return;
  const { ipcMain, globalShortcut } = S.api.electron;
  for (const c of ['notes:get', 'notes:save', 'notes:new', 'notes:del']) ipcMain.removeHandler(c);
  ipcMain.removeAllListeners('notes:close');
  if (S.hotkey) try { globalShortcut.unregister(S.hotkey); } catch (e) { /* ignore */ }
  if (S.win && !S.win.isDestroyed()) S.win.destroy();
  S = null;
};
