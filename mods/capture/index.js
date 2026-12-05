'use strict';
const path = require('path');
const fs = require('fs');

let S = null; // state

exports.start = async (api, settings) => {
  const { BrowserWindow, Menu, ipcMain, screen, desktopCapturer, clipboard, globalShortcut, app } = api.electron;
  const warn = (m) => (api.warn || api.log)(m);
  const st = { api, settings, wins: {}, handlers: [] };
  S = st;
  // Captures happen on the screen the mouse is on, not always the main one.
  const activeDisplay = () => screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const hideButton = () => { if (st.wins.button && !st.wins.button.isDestroyed()) st.wins.button.hide(); };
  const showButton = () => { if (st.wins.button && !st.wins.button.isDestroyed() && st.settings.showButton !== false) st.wins.button.showInactive(); };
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

  async function grabScreen(d) {
    const size = { width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor) };
    const src = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
    const s = src.find((x) => String(x.display_id) === String(d.id)) || src[0];
    if (!s || s.thumbnail.isEmpty()) throw new Error('Windows did not return a picture of the screen');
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
  const closeMenu = () => {
    if (st.menuOpen) st.menu.closePopup(st.wins.button);
  };

  const fail = (e) => { showButton(); toast('Capture failed'); api.log('Capture failed: ' + (e && e.message || e)); };
  // The button hides itself first, so it is never in the picture.
  async function full() {
    closeMenu(); closeTemp();
    const d = activeDisplay();
    hideButton();
    try { await new Promise((r) => setTimeout(r, 150)); const img = await grabScreen(d); showButton(); output(img); }
    catch (e) { fail(e); }
  }
  async function region() {
    closeMenu();
    closeTemp();
    const d = activeDisplay();
    hideButton();
    let img;
    try { await new Promise((r) => setTimeout(r, 150)); img = await grabScreen(d); }
    catch (e) { return fail(e); }
    showButton();
    st.shot = { img, d };
    const w = mk('overlay.html', { x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height, transparent: false, backgroundColor: '#000', fullscreenable: false });
    st.wins.overlay = w;
    w.webContents.once('did-finish-load', () => { w.webContents.send('cap:init', { image: img.toDataURL() }); w.show(); w.focus(); });
  }
  async function windowPick() {
    closeMenu();
    closeTemp();
    const src = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 420, height: 270 } });
    const items = src.filter((s) => s.name && !s.thumbnail.isEmpty() && s.name !== 'MIKA Mods')
      .map((s) => ({ id: s.id, name: s.name, thumb: s.thumbnail.toDataURL() }));
    const w = mk('picker.html', { width: 900, height: 620, transparent: false, backgroundColor: '#0f1115', center: true });
    st.wins.picker = w;
    w.webContents.once('did-finish-load', () => { w.webContents.send('cap:init', { items }); w.show(); w.focus(); });
  }

  on('cap:cancel', () => closeTemp());
  on('cap:region', (_e, r) => {
    const { img, d } = st.shot || {};
    closeTemp();
    if (!img) return;
    if (!r || ![r.x, r.y, r.w, r.h].every(Number.isFinite)) return;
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
  if (st.settings.showButton !== false) {
    const wa = screen.getPrimaryDisplay().workArea;
    const width = 160, height = 84;
    const left = st.settings.corner === 'Left';
    const x = left ? wa.x + 12 : wa.x + wa.width - width - 12;
    const bw = mk('button.html', { width, height, x, y: wa.y + wa.height - height - 40 });
    st.wins.button = bw;
    st.menu = Menu.buildFromTemplate([
      { label: 'Region', click: region },
      { label: 'Window', click: windowPick },
      { label: 'Full screen', click: full }
    ]);
    on('cap:openMenu', (event, anchor) => {
      if (bw.isDestroyed() || event.sender !== bw.webContents || st.menuOpen) return;
      if (!Number.isFinite(anchor?.left) || !Number.isFinite(anchor?.bottom)) return;
      st.menuOpen = true;
      st.menu.popup({
        window: bw,
        x: Math.round(anchor.left),
        y: Math.round(anchor.bottom),
        callback: () => {
          st.menuOpen = false;
          if (!bw.isDestroyed()) bw.webContents.send('cap:menuClosed');
        }
      });
    });
    st.closeMenu = closeMenu;
    // The window is bigger than the button (room for the "Saved" message). Clicks on the empty
    // part go through to whatever is underneath; only the button itself takes the mouse.
    bw.setIgnoreMouseEvents(true, { forward: true });
    on('cap:hover', (event, over) => { if (!bw.isDestroyed() && event.sender === bw.webContents) bw.setIgnoreMouseEvents(!over, { forward: true }); });
    bw.webContents.once('did-finish-load', () => { bw.webContents.send('cap:init', { left }); bw.showInactive(); });
  }
  if (st.settings.hotkey) {
    const key = st.settings.hotkey;
    try { if (globalShortcut.register(key, region)) st.hotkey = key; else warn(`Hotkey ${key} is taken by another app`); }
    catch (e) { warn('Hotkey is not valid: ' + key); }
  }
  return st;
};

exports.stop = async () => {
  if (!S) return;
  S.closeMenu?.();
  const { ipcMain, globalShortcut } = S.api.electron;
  for (const [ch, fn] of S.handlers) ipcMain.removeListener(ch, fn);
  if (S.hotkey) try { globalShortcut.unregister(S.hotkey); } catch (e) { /* ignore */ }
  for (const w of Object.values(S.wins)) if (w && !w.isDestroyed()) w.destroy();
  S = null;
};
