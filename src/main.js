const { app, BrowserWindow, Tray, Menu, ipcMain, dialog, globalShortcut, shell, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const { Store } = require('./store');

if (!app.requestSingleInstanceLock()) { app.quit(); }

let store, manager, win, tray;
let quitting = false;
let googleSync = () => {};
let appUpdate = { state: 'idle' };
let updaterCheck = async () => ({ state: 'dev', message: 'Updates work in the installed app.' });
let updaterInstall = () => {};

const GENERAL_DEFAULTS = {
  startWithWindows: true,
  keepInTray: true,
  startMinimized: true,
  safeStart: true,
  restartOnCrash: true,
  theme: 'Dark',
  updateRepo: 'MIKALUXE/mika-mods',
  updateToken: '',
  autoCheck: true
};

const general = () => ({ ...GENERAL_DEFAULTS, ...store.get('general', {}) });

function iconPath(name) { return path.join(__dirname, '..', 'assets', name); }

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 1020, minHeight: 640,
    backgroundColor: '#0f1115', title: 'MIKA Mods', autoHideMenuBar: true,
    ...(process.platform === 'win32' ? { titleBarStyle: 'hidden', titleBarOverlay: { color: '#0f1115', symbolColor: '#9aa4b2', height: 40 } } : {}),
    icon: iconPath('icon.png'),
    show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.once('ready-to-show', () => { if (!process.argv.includes('--hidden') || !general().startMinimized) win.show(); });
  win.on('close', (e) => {
    if (!quitting && general().keepInTray) { e.preventDefault(); win.hide(); }
  });
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
}

function showWindow() {
  if (!win || win.isDestroyed()) createWindow();
  win.show(); win.focus();
}

function buildTray() {
  let img = nativeImage.createFromPath(iconPath('icon.png'));
  if (!img.isEmpty()) img = img.resize({ width: 16, height: 16 });
  tray = new Tray(img);
  tray.setToolTip('MIKA Mods');
  tray.on('click', showWindow);
  refreshTray();
}

function refreshTray() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open MIKA Mods', click: showWindow },
    { label: manager.paused ? 'Resume all mods' : 'Pause all mods', click: () => (manager.paused ? manager.resumeAll() : manager.pauseAll()) },
    { type: 'separator' },
    { label: 'Quit', click: () => { quitting = true; app.quit(); } }
  ]));
}

function setupAutoUpdate() {
  if (!app.isPackaged) return;
  try {
    const { autoUpdater } = require('electron-updater');
    const token = general().updateToken;
    if (token) process.env.GH_TOKEN = token;
    autoUpdater.autoDownload = true;
    const push = (s) => { appUpdate = s; if (win && !win.isDestroyed()) win.webContents.send('app-update', s); };
    autoUpdater.on('checking-for-update', () => push({ state: 'checking' }));
    autoUpdater.on('update-available', (i) => push({ state: 'downloading', version: i.version }));
    autoUpdater.on('update-not-available', () => push({ state: 'current' }));
    autoUpdater.on('update-downloaded', (i) => push({ state: 'ready', version: i.version }));
    autoUpdater.on('error', (e) => push({ state: 'error', message: String(e && e.message || e) }));
    updaterCheck = () => autoUpdater.checkForUpdates().then(() => appUpdate).catch((e) => ({ state: 'error', message: e.message }));
    updaterInstall = () => { quitting = true; autoUpdater.quitAndInstall(); };
    if (general().autoCheck) setTimeout(() => autoUpdater.checkForUpdates().catch(() => {}), 8000);
  } catch (e) { /* electron-updater not available */ }
}

// Copy the mods you added, and your settings, into the backup folder (e.g. inside OneDrive or Dropbox).
function backupNow(force) {
  const dir = general().backupDir;
  if (!dir) { if (force) throw new Error('Choose a backup folder in General settings first.'); return null; }
  fs.mkdirSync(path.join(dir, 'mods'), { recursive: true });
  let n = 0;
  const seen = new Set();
  for (const e of fs.readdirSync(manager.userDir, { withFileTypes: true })) {
    if (!e.isDirectory() || e.name.startsWith('.')) continue;
    const src = path.join(manager.userDir, e.name);
    if (!fs.existsSync(path.join(src, '.local'))) continue;
    const to = path.join(dir, 'mods', e.name);
    fs.rmSync(to, { recursive: true, force: true });
    fs.cpSync(src, to, { recursive: true, filter: (p) => path.basename(p) !== '.local' });
    seen.add(e.name); n++;
  }
  const data = { ...store.all() };
  const g = { ...(data.general || {}) }; delete g.updateToken; data.general = g; delete data.runtime;
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(data, null, 2));
  return { mods: n };
}

function registerIpc() {
  const { ModManager } = require('./modmanager');
  manager = new ModManager(store);
  let bk; const scheduleBackup = () => { clearTimeout(bk); bk = setTimeout(() => { try { backupNow(); } catch (e) { /* offline */ } googleSync(); }, 6000); };
  manager.on('changed', () => { scheduleBackup(); refreshTray(); if (win && !win.isDestroyed()) win.webContents.send('changed'); });

  ipcMain.handle('mods:list', () => ({ mods: manager.list(), paused: manager.paused }));
  ipcMain.handle('mods:install', (_e, id) => manager.install(id));
  ipcMain.handle('mods:remove', (_e, id) => manager.remove(id));
  ipcMain.handle('mods:enable', (_e, id) => manager.enable(id));
  ipcMain.handle('mods:disable', (_e, id) => manager.disable(id));
  const guard = async (fn) => { try { return { ok: true, result: await fn() }; } catch (e) { return { ok: false, error: e.message || String(e) }; } };
  const { Google } = require('./google');
  const google = new Google(store, manager);
  ipcMain.handle('google:profile', () => google.profile());
  ipcMain.handle('google:signIn', async () => { const r = await guard(() => google.signIn()); if (r.ok && google.acct().sync) guard(() => google.upload()); if (win && !win.isDestroyed()) win.webContents.send('changed'); return r; });
  ipcMain.handle('google:signOut', async () => { const r = await guard(() => google.signOut()); if (win && !win.isDestroyed()) win.webContents.send('changed'); return r; });
  ipcMain.handle('google:setSync', (_e, on) => google.setSync(on));
  ipcMain.handle('google:folders', (_e, parent) => guard(() => google.folders(parent)));
  ipcMain.handle('google:mkdir', (_e, name, parent) => guard(() => google.mkdir(name, parent)));
  ipcMain.handle('google:setFolder', (_e, id, name) => guard(async () => { const p = google.setFolder(id, name); google.upload().catch(() => {}); return p; }));
  ipcMain.handle('google:upload', () => guard(() => google.upload()));
  ipcMain.handle('google:restore', () => guard(async () => {
    const r = await google.download();
    if (r.settings) {
      const g = store.get('general', {});
      const incoming = r.settings; incoming.general = { ...(incoming.general || {}), updateToken: g.updateToken, googleClientId: g.googleClientId, googleClientSecret: g.googleClientSecret, backupDir: g.backupDir };
      store.replace({ ...store.all(), ...incoming, google: store.get('google', null) });
    }
    manager.discover(); await manager.stopAll(); await manager.startEnabled(); manager.changed();
    return { mods: r.mods };
  }));
  googleSync = () => { try { if (google.acct() && google.acct().sync) google.upload().catch(() => {}); } catch { /* ignore */ } };
  const { Importer } = require('./importer');
  const importer = new Importer(manager);
  ipcMain.handle('mods:pickImport', async (_e, kind) => {
    const r = await dialog.showOpenDialog(win, kind === 'zip'
      ? { properties: ['openFile'], filters: [{ name: 'Mod zip', extensions: ['zip'] }] }
      : { properties: ['openDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle('mods:inspect', (_e, src) => guard(() => importer.inspect(String(src))));
  ipcMain.handle('mods:commitImport', (_e, token) => guard(async () => { const r = await importer.commit(token); backupNow(); googleSync(); return r; }));
  ipcMain.handle('mods:publish', (_e, id) => guard(() => importer.publish(id)));
  ipcMain.handle('mods:deleteLocal', (_e, id) => guard(async () => { await importer.deleteLocal(id); backupNow(); googleSync(); }));
  ipcMain.handle('app:backupNow', () => guard(async () => backupNow(true)));
  ipcMain.handle('app:restoreBackup', () => guard(async () => {
    const dir = general().backupDir;
    if (!dir || !fs.existsSync(path.join(dir, 'mods'))) throw new Error('No backup found in the backup folder.');
    let n = 0;
    for (const e of fs.readdirSync(path.join(dir, 'mods'), { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      const to = path.join(manager.userDir, e.name);
      fs.rmSync(to, { recursive: true, force: true });
      fs.cpSync(path.join(dir, 'mods', e.name), to, { recursive: true });
      fs.writeFileSync(path.join(to, '.local'), 'restored from backup\n'); n++;
    }
    const sf = path.join(dir, 'settings.json');
    if (fs.existsSync(sf)) {
      const incoming = JSON.parse(fs.readFileSync(sf, 'utf8'));
      incoming.general = { ...(incoming.general || {}), updateToken: store.get('general.updateToken', ''), backupDir: dir };
      store.replace({ ...store.all(), ...incoming });
    }
    manager.discover(); await manager.stopAll(); await manager.startEnabled(); manager.changed();
    return { mods: n };
  }));
  ipcMain.handle('mods:restart', (_e, id) => manager.restart(id));
  ipcMain.handle('mods:setSetting', (_e, id, key, value) => manager.setSetting(id, key, value));
  ipcMain.handle('mods:log', (_e, id) => manager.getLog(id));
  ipcMain.handle('mods:openFolder', (_e, id) => { const m = manager.manifests[id]; if (m) shell.openPath(m.dir); });
  ipcMain.handle('mods:checkUpdates', async () => {
    try { return { ok: true, updates: await manager.checkUpdates() }; }
    catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('mods:update', async (_e, id) => {
    try { return { ok: true, result: await manager.updateMod(id) }; } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('mods:updateAll', async () => {
    try { return { ok: true, result: await manager.updateAll() }; } catch (e) { return { ok: false, error: e.message }; }
  });

  ipcMain.handle('app:checkUpdate', () => updaterCheck());
  ipcMain.handle('app:installUpdate', () => updaterInstall());
  ipcMain.handle('app:getGeneral', () => general());
  ipcMain.handle('app:setGeneral', (_e, key, value) => {
    store.set(`general.${key}`, value);
    if (key === 'restartOnCrash' && !value) manager.cancelRestarts();
    if (key === 'startWithWindows') app.setLoginItemSettings({ openAtLogin: !!value, args: ['--hidden'] });
    if (key === 'updateToken' && value) process.env.GH_TOKEN = value;
    scheduleBackup();
    if (key === 'backupDir' && value) { try { backupNow(); } catch { /* shown on Back up now */ } }
    if (win && !win.isDestroyed()) win.webContents.send('changed');
    return general();
  });
  ipcMain.handle('app:pauseAll', () => manager.pauseAll().then(refreshTray));
  ipcMain.handle('app:resumeAll', () => { store.set('runtime.safeModeNotice', false); return manager.resumeAll().then(refreshTray); });
  ipcMain.handle('app:info', () => ({
    version: app.getVersion(), packaged: app.isPackaged, modsDir: manager.userDir,
    safeModeNotice: store.get('runtime.safeModeNotice', false), appUpdate
  }));
  ipcMain.handle('app:pickFolder', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle('app:openModsFolder', () => shell.openPath(manager.userDir));
  ipcMain.handle('app:exportSettings', async () => {
    const r = await dialog.showSaveDialog(win, { defaultPath: 'mika-mods-settings.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (r.canceled) return false;
    const data = { ...store.all() };
    const g = { ...(data.general || {}) }; delete g.updateToken; data.general = g;
    fs.writeFileSync(r.filePath, JSON.stringify(data, null, 2));
    return true;
  });
  ipcMain.handle('app:importSettings', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (r.canceled) return false;
    const incoming = JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'));
    const token = store.get('general.updateToken', '');
    incoming.general = { ...(incoming.general || {}), updateToken: token };
    store.replace({ ...store.all(), ...incoming });
    await manager.stopAll();
    await manager.startEnabled();
    manager.changed();
    return true;
  });
}

app.on('second-instance', showWindow);

app.whenReady().then(async () => {
  store = new Store('config.json');
  registerIpc();
  buildTray();
  createWindow();
  setupAutoUpdate();

  const g = general();
  app.setLoginItemSettings({ openAtLogin: !!g.startWithWindows, args: ['--hidden'] });

  // Safe start: if the app did not close cleanly last time, start with every mod off.
  // Only treat it as a crash loop if the last run died within 90 seconds of starting
  // (an installer or Windows shutdown killing a healthy app must not pause your mods).
  const wasRunning = store.get('runtime.running', false);
  const lastBeat = store.get('runtime.beat', 0), lastStart = store.get('runtime.startTs', 0);
  const crashLoop = wasRunning && lastBeat && lastStart && (lastBeat - lastStart) < 90000;
  store.set('runtime.running', true);
  store.set('runtime.startTs', Date.now());
  store.set('runtime.beat', Date.now());
  setInterval(() => store.set('runtime.beat', Date.now()), 15000);
  if (crashLoop && g.safeStart) {
    store.set('runtime.safeModeNotice', true);
    manager.paused = true;
    refreshTray();
  } else {
    store.set('runtime.safeModeNotice', false);
    await manager.startEnabled();
  }

  // Emergency hotkey: pause every mod and restore the taskbar/screen
  globalShortcut.register('CommandOrControl+Alt+Shift+P', () => (manager.paused ? manager.resumeAll() : manager.pauseAll()).then(refreshTray));

  try { backupNow(); } catch { /* backup folder missing or offline */ }
  setTimeout(() => googleSync(), 12000);
  // Look for mod updates in the background (never blocks start-up)
  if (g.autoCheck) setTimeout(() => manager.checkUpdates().catch(() => {}), 5000);
});

app.on('before-quit', async (e) => {
  if (manager && !manager._quitDone) {
    e.preventDefault();
    quitting = true;
    manager._quitDone = true;
    manager.paused = true;
    try { await manager.stopAll(); } catch {}
    store.set('runtime.running', false);
    app.quit();
  }
});

app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => { /* stay in the tray */ });
