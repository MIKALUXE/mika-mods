"use strict";
const path = require('path');
const fs = require('fs');
let S = null;

exports.start = async (api, settings) => {
  const { BrowserWindow, ipcMain, screen, globalShortcut } = api.electron;
  const file = path.join(api.dataDir, 'notes.json');
  const st = { api, notes: [] };
  S = st;
  try { st.notes = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { /* new */ }
  if (!st.notes.length) st.notes = [{ id: Date.now(), text: '', ts: Date.now() }];
  const save = () => { try { fs.writeFileSync(file, JSON.stringify(st.notes)); } catch (e) { /* ignore */ } };
  ipcMain.handle('notes:get', () => st.notes);
  ipcMain.handle('notes:save', (_e, id, text) => { const n = st.notes.find((x) => x.id === id); if (n) { n.text = String(text).slice(0, 200000); n.ts = Date.now(); save(); } });
  ipcMain.handle('notes:new', () => { const n = { id: Date.now(), text: '', ts: Date.now() }; st.notes.unshift(n); save(); return st.notes; });
  ipcMain.handle('notes:del', (_e, id) => { st.notes = st.notes.filter((x) => x.id !== id); if (!st.notes.length) st.notes = [{ id: Date.now(), text: '', ts: Date.now() }]; save(); return st.notes; });
  ipcMain.on('notes:close', () => st.win.hide());

  st.win = new BrowserWindow({ width: 560, height: 420, show: false, frame: false, resizable: true, skipTaskbar: true, alwaysOnTop: true,
    backgroundColor: '#15181d', webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false } });
  st.win.setAlwaysOnTop(true, 'screen-saver');
  st.win.loadFile(path.join(__dirname, 'popup.html'));
  st.win.on('blur', () => st.win.hide());
  const open = () => {
    if (st.win.isVisible()) return st.win.hide();
    const wa = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    st.win.setPosition(Math.round(wa.x + wa.width - 580), Math.round(wa.y + 60));
    st.win.webContents.send('notes:open'); st.win.show(); st.win.focus();
  };
  try { if (!globalShortcut.register(settings.hotkey || 'Alt+N', open)) api.log('Hotkey is taken: ' + settings.hotkey); st.hotkey = settings.hotkey || 'Alt+N'; }
  catch (e) { api.log('Invalid hotkey: ' + e.message); }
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
