"use strict";
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
let S = null;

const powerOff = () => {
  if (process.platform === 'win32') spawn('shutdown', ['/s', '/t', '0'], { detached: true, stdio: 'ignore' }).unref();
  else if (process.platform === 'darwin') spawn('osascript', ['-e', 'tell app "System Events" to shut down'], { detached: true, stdio: 'ignore' }).unref();
  else spawn('shutdown', ['-h', 'now'], { detached: true, stdio: 'ignore' }).unref();
};

exports.start = async (api, settings) => {
  const { BrowserWindow, ipcMain, screen, globalShortcut, Notification } = api.electron;
  const warn = (m) => (api.warn || api.log)(m);
  const file = path.join(api.dataDir, 'timer.json');
  const st = { api, end: 0, tick: null, warned: false };
  S = st;
  const note = (title, body) => { try { new Notification({ title, body }).show(); } catch (e) { /* ignore */ } };
  const keyName = String(settings.hotkey || 'Control+Alt+P').replace(/CommandOrControl|Control/i, 'Ctrl').replace(/\+/g, ' + ');
  // The end time is saved, so the timer survives an app restart, a mod update or a settings change.
  const remember = () => { try { if (st.end) fs.writeFileSync(file, JSON.stringify({ end: st.end })); else fs.rmSync(file, { force: true }); } catch (e) { /* ignore */ } };
  const clear = () => { clearInterval(st.tick); st.tick = null; st.end = 0; st.warned = false; remember(); };
  const watch = () => {
    clearInterval(st.tick);
    // Checked against the clock every few seconds (a single long timer drifts and breaks across sleep).
    st.tick = setInterval(() => {
      const left = st.end - Date.now();
      if (left < -120000) { clear(); note('Power-off timer skipped', 'The computer was asleep when the timer ended, so it was not turned off.'); api.log('Timer ended while the computer was asleep: skipped'); return; }
      if (left <= 0) { clear(); api.log('Power-off timer finished'); powerOff(); return; }
      if (left <= 60000 && !st.warned) { st.warned = true; note('Power-off in 1 minute', 'Press ' + keyName + ' to cancel.'); }
    }, 5000);
  };
  const set = (min) => {
    const m = Math.min(1440, Math.max(1, Math.round(Number(min) || 0)));
    st.end = Date.now() + m * 60000; st.warned = m <= 1; remember(); watch();
    note('Power-off timer set', 'The computer will turn off in ' + (m >= 60 && m % 60 === 0 ? (m / 60) + ' h' : m + ' min') + '.');
    return { end: st.end };
  };
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (saved && saved.end > Date.now() + 5000) { st.end = saved.end; st.warned = saved.end - Date.now() <= 60000; watch(); api.log('Timer restored: power-off at ' + new Date(st.end).toLocaleTimeString()); }
    else fs.rmSync(file, { force: true });
  } catch (e) { /* no timer saved */ }
  ipcMain.handle('pt:state', () => ({ end: st.end }));
  ipcMain.handle('pt:set', (_e, m) => set(m));
  ipcMain.handle('pt:cancel', () => { clear(); note('Power-off timer cancelled', 'The computer will stay on.'); return { end: 0 }; });
  ipcMain.on('pt:close', () => { if (st.win && !st.win.isDestroyed()) st.win.hide(); });

  st.win = new BrowserWindow({ width: 320, height: 250, show: false, frame: false, resizable: false, skipTaskbar: true, alwaysOnTop: true,
    backgroundColor: '#15181d', webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false } });
  st.win.setAlwaysOnTop(true, 'screen-saver');
  st.win.loadFile(path.join(__dirname, 'popup.html'));
  st.win.on('blur', () => { if (!st.win.isDestroyed()) st.win.hide(); });
  const open = () => {
    if (st.win.isVisible()) return st.win.hide();
    const wa = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    st.win.setPosition(Math.round(wa.x + wa.width / 2 - 160), Math.round(wa.y + wa.height / 2 - 125));
    st.win.show(); st.win.focus();
  };
  const key = settings.hotkey === undefined ? 'Control+Alt+P' : settings.hotkey;
  if (key) {
    try { if (globalShortcut.register(key, open)) st.hotkey = key; else warn(`Hotkey ${key} is taken by another app`); }
    catch (e) { warn('Hotkey is not valid: ' + key); }
  }
  return st;
};

exports.stop = async () => {
  if (!S) return;
  const { ipcMain, globalShortcut } = S.api.electron;
  clearInterval(S.tick);   // the saved end time stays, so the timer picks up again when the mod restarts
  for (const c of ['pt:state', 'pt:set', 'pt:cancel']) ipcMain.removeHandler(c);
  ipcMain.removeAllListeners('pt:close');
  if (S.hotkey) try { globalShortcut.unregister(S.hotkey); } catch (e) { /* ignore */ }
  if (S.win && !S.win.isDestroyed()) S.win.destroy();
  S = null;
};
