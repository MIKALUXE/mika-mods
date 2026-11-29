'use strict';
const path = require('path');
const fs = require('fs');

let S = null; // state

exports.start = async (api, settings) => {
  const { BrowserWindow, ipcMain, screen, desktopCapturer, clipboard, globalShortcut, app, Notification, nativeImage } = api.electron;
  const st = { api, settings, wins: {}, handlers: [] };
  S = st;
  const pre = path.join(__dirname, 'preload.js');
  const mk = (file, opts) => {
    const w = new BrowserWindow({ show: false, frame: false, transparent: true, skipTaskbar: true, alwaysOnTop: true, resizable: false,
      webPreferences: { preload: pre, contextIsolation: true, sandbox: false }, ...opts });
    w.setAlwaysOnTop(true, 'screen-saver');
    w.loadFile(path.join(__dirname, file));
    return w;
  };
  const on = (ch, fn) => { ipcMain.on(ch, fn); st.handlers.push([ch, fn]); };
  const folder = () => {
    const f = st.settings.saveFolder || path.join(app.getPath('pictures'), 'Screenshots');
    fs.mkdirSync(f, { recursive: true }); return f;
  };
  const toast = (t) => { if (st.wins.button && !st.wins.button.isDestroyed()) st.wins.button.webContents.send('cap:toast', t); };

  async function grabScreen() {
    const d = screen.getPrimaryDisplay();
    const size = { width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor) };
    const src = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
    const s = src.find((x) => String(x.display_id) === String(d.id)) || src[0];
    return s.thumbnail;
  }
  function output(img) {
    const jpg = st.settings.format === 'JPG';
    let msg = '';
    if (st.settings.copy) { clipboard.writeImage(img); msg = 'Copied'; }
    if (st.settings.save) {
      const name = 'Capture ' + new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19) + (jpg ? '.jpg' : '.png');
      const file = path.join(folder(), name);
      fs.writeFileSync(file, jpg ? img.toJPEG(92) : img.toPNG());
      msg = (msg ? msg + ' and saved' : 'Saved') + ': ' + name;
    }
    toast(msg || 'Captured');
    api.log('Capture: ' + (msg || 'done'));
  }
  const closeTemp = () => { for (const k of ['overlay', 'picker']) { const w = st.wins[k]; if (w && !w.isDestroyed()) w.close(); st.wins[k] = null; } };

  async function full() { closeTemp(); await new Promise((r) => setTimeout(r, 150)); output(await grabScreen()); }
  async function region() {
    closeTemp();
    if (st.wins.button) st.wins.button.hide();
    await new Promise((r) => setTimeout(r, 150));
    const img = await grabScreen();
    if (st.wins.button && st.settings.showButton) st.wins.button.showInactive();
    const d = screen.getPrimaryDisplay();
    st.shot = { img, d };
    const w = mk('overlay.html', { x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height, transparent: false, backgroundColor: '#000', fullscreenable: false });
    st.wins.overlay = w;
    w.webContents.once('did-finish-load', () => { w.webContents.send('cap:init', { image: img.toDataURL() }); w.show(); w.focus(); });
  }
  async function windowPick() {
    closeTemp();
    const src = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 420, height: 270 } });
    const items = src.filter((s) => s.name && !s.thumbnail.isEmpty() && s.name !== 'MIKA Mods')
      .map((s) => ({ id: s.id, name: s.name, thumb: s.thumbnail.toDataURL() }));
    const w = mk('picker.html', { width: 900, height: 620, transparent: false, backgroundColor: '#0f1115', center: true });
    st.wins.picker = w;
    w.webContents.once('did-finish-load', () => { w.webContents.send('cap:init', { items }); w.show(); w.focus(); });
  }

  on('cap:action', (_e, name) => { if (name === 'region') region(); else if (name === 'window') windowPick(); else if (name === 'full') full(); });
  on('cap:cancel', () => closeTemp());
  on('cap:region', (_e, r) => {
    const { img, d } = st.shot || {};
    closeTemp();
    if (!img) return;
    const sf = img.getSize().width / d.size.width;
    output(img.crop({ x: Math.round(r.x * sf), y: Math.round(r.y * sf), width: Math.round(r.w * sf), height: Math.round(r.h * sf) }));
  });
  on('cap:pickWindow', async (_e, id) => {
    closeTemp();
    await new Promise((r) => setTimeout(r, 200));
    const src = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 3840, height: 2160 } });
    const s = src.find((x) => x.id === id);
    if (s && !s.thumbnail.isEmpty()) output(s.thumbnail); else toast('Could not capture that window');
  });
  on('cap:resize', (e, w, h) => {
    const bw = st.wins.button; if (!bw || bw.isDestroyed()) return;
    const wa = screen.getPrimaryDisplay().workArea;
    const x = st.settings.corner === 'Left' ? wa.x + 12 : wa.x + wa.width - w - 12;
    bw.setBounds({ x, y: wa.y + wa.height - h - 80, width: w, height: h + 40 });
  });

  if (st.settings.showButton !== false) {
    const wa = screen.getPrimaryDisplay().workArea;
    const bw = mk('button.html', { width: 200, height: 84, x: wa.x + wa.width - 212, y: wa.y + wa.height - 164, focusable: false });
    st.wins.button = bw;
    bw.webContents.once('did-finish-load', () => { bw.webContents.send('cap:init', { corner: st.settings.corner }); bw.showInactive(); });
  }
  if (st.settings.hotkey) {
    try { if (!globalShortcut.register(st.settings.hotkey, region)) api.log('Hotkey is taken by another app: ' + st.settings.hotkey); st.hotkey = st.settings.hotkey; }
    catch (e) { api.log('Invalid hotkey: ' + e.message); }
  }
  return st;
};

exports.stop = async () => {
  if (!S) return;
  const { ipcMain, globalShortcut } = S.api.electron;
  for (const [ch, fn] of S.handlers) ipcMain.removeListener(ch, fn);
  if (S.hotkey) try { globalShortcut.unregister(S.hotkey); } catch (e) { /* ignore */ }
  for (const w of Object.values(S.wins)) if (w && !w.isDestroyed()) w.destroy();
  S = null;
};
