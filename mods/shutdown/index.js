"use strict";
const path = require('path');
const { spawn } = require('child_process');
let S = null;

const powerOff = () => {
  if (process.platform === 'win32') spawn('shutdown', ['/s', '/t', '0'], { detached: true, stdio: 'ignore' }).unref();
  else if (process.platform === 'darwin') spawn('osascript', ['-e', 'tell app "System Events" to shut down'], { detached: true, stdio: 'ignore' }).unref();
  else spawn('shutdown', ['-h', 'now'], { detached: true, stdio: 'ignore' }).unref();
};

exports.start = async (api, settings) => {
  const { BrowserWindow, ipcMain, screen, globalShortcut, Notification } = api.electron;
  const st = { api, end: 0, timer: null, warn: null };
  S = st;
  const clear = () => { clearTimeout(st.timer); clearTimeout(st.warn); st.timer = st.warn = null; st.end = 0; };
  const note = (title, body) => { try { new Notification({ title, body }).show(); } catch (e) { /* ignore */ } };
  const set = (min) => {
    clear();
    const m = Math.min(1440, Math.max(1, Math.round(Number(min) || 0)));
    const ms = m * 60000;
    st.end = Date.now() + ms;
    if (ms > 90000) st.warn = setTimeout(() => note('Power-off in 1 minute', 'Press ' + (settings.hotkey || 'Ctrl+Alt+P') + ' to cancel.'), ms - 60000);
    st.timer = setTimeout(() => { clear(); api.log('Power-off timer finished'); powerOff(); }, ms);
    note('Power-off timer set', 'The computer will turn off in ' + (m >= 60 && m % 60 === 0 ? (m / 60) + ' h' : m + ' min') + '.');
    return { end: st.end };
  };
  ipcMain.handle('pt:state', () => ({ end: st.end }));
  ipcMain.handle('pt:set', (_e, m) => set(m));
  ipcMain.handle('pt:cancel', () => { clear(); note('Power-off timer cancelled', 'The computer will stay on.'); return { end: 0 }; });
  ipcMain.on('pt:close', () => st.win.hide());

  st.win = new BrowserWindow({ width: 320, height: 250, show: false, frame: false, resizable: false, skipTaskbar: true, alwaysOnTop: true,
    backgroundColor: '#15181d', webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false } });
  st.win.setAlwaysOnTop(true, 'screen-saver');
  st.win.loadFile(path.join(__dirname, 'popup.html'));
  st.win.on('blur', () => st.win.hide());
  const open = () => {
    if (st.win.isVisible()) return st.win.hide();
    const wa = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    st.win.setPosition(Math.round(wa.x + wa.width / 2 - 160), Math.round(wa.y + wa.height / 2 - 125));
    st.win.show(); st.win.focus();
  };
  try { if (!globalShortcut.register(settings.hotkey || 'Control+Alt+P', open)) api.log('Hotkey is taken: ' + settings.hotkey); st.hotkey = settings.hotkey || 'Control+Alt+P'; }
  catch (e) { api.log('Invalid hotkey: ' + e.message); }
  return st;
};

exports.stop = async () => {
  if (!S) return;
  const { ipcMain, globalShortcut } = S.api.electron;
  clearTimeout(S.timer); clearTimeout(S.warn);
  for (const c of ['pt:state', 'pt:set', 'pt:cancel']) ipcMain.removeHandler(c);
  ipcMain.removeAllListeners('pt:close');
  if (S.hotkey) try { globalShortcut.unregister(S.hotkey); } catch (e) { /* ignore */ }
  if (S.win && !S.win.isDestroyed()) S.win.destroy();
  S = null;
};
