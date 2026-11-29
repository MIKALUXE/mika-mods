"use strict";
const path = require('path');
const fs = require('fs');
let S = null;

exports.start = async (api, settings) => {
  const { BrowserWindow, ipcMain, screen, globalShortcut, clipboard, net } = api.electron;
  const st = { api, cache: {} };
  S = st;
  const cacheFile = path.join(api.dataDir, 'rates.json');
  try { st.cache = JSON.parse(fs.readFileSync(cacheFile, 'utf8')); } catch (e) { /* new */ }
  ipcMain.handle('cur:rate', async (_e, from, to) => {
    if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to)) return { ok: false };
    if (from === to) return { ok: true, rate: 1 };
    const key = from + to; const c = st.cache[key];
    if (c && Date.now() - c.at < 3600e3) return { ok: true, rate: c.rate };
    try {
      const res = await net.fetch(`https://api.frankfurter.dev/v1/latest?base=${from}&symbols=${to}`);
      const j = await res.json(); const rate = j.rates && j.rates[to];
      if (!rate) throw new Error('no rate');
      st.cache[key] = { rate, at: Date.now() };
      try { fs.writeFileSync(cacheFile, JSON.stringify(st.cache)); } catch (e) { /* ignore */ }
      return { ok: true, rate };
    } catch (e) { return c ? { ok: true, rate: c.rate, stale: true } : { ok: false }; }
  });
  ipcMain.on('cur:copy', (_e, t) => clipboard.writeText(String(t)));
  ipcMain.on('cur:close', () => st.win.hide());
  ipcMain.handle('cur:defaults', () => ({ from: settings.from || 'USD', to: settings.to || 'ILS' }));

  st.win = new BrowserWindow({ width: 360, height: 250, show: false, frame: false, resizable: false, skipTaskbar: true, alwaysOnTop: true,
    backgroundColor: '#15181d', webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false } });
  st.win.setAlwaysOnTop(true, 'screen-saver');
  st.win.loadFile(path.join(__dirname, 'popup.html'));
  st.win.on('blur', () => st.win.hide());
  const open = () => {
    if (st.win.isVisible()) return st.win.hide();
    const wa = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    st.win.setPosition(Math.round(wa.x + wa.width / 2 - 180), Math.round(wa.y + wa.height * 0.25));
    st.win.webContents.send('cur:open'); st.win.show(); st.win.focus();
  };
  try { if (!globalShortcut.register(settings.hotkey || 'Alt+C', open)) api.log('Hotkey is taken: ' + settings.hotkey); st.hotkey = settings.hotkey || 'Alt+C'; }
  catch (e) { api.log('Invalid hotkey: ' + e.message); }
  return st;
};

exports.stop = async () => {
  if (!S) return;
  const { ipcMain, globalShortcut } = S.api.electron;
  ipcMain.removeHandler('cur:rate'); ipcMain.removeHandler('cur:defaults'); ipcMain.removeAllListeners('cur:copy'); ipcMain.removeAllListeners('cur:close');
  if (S.hotkey) try { globalShortcut.unregister(S.hotkey); } catch (e) { /* ignore */ }
  if (S.win && !S.win.isDestroyed()) S.win.destroy();
  S = null;
};
