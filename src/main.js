const { app, BrowserWindow, Tray, Menu, ipcMain, dialog, globalShortcut, shell, nativeImage, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');
const { Store } = require('./store');

const FIRST_INSTANCE = app.requestSingleInstanceLock();
if (!FIRST_INSTANCE) app.quit();

const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;   // look for app and mod updates every 4 hours
let store, runtime, manager, win, tray;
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
  autoCheck: true,
  autoUpdateMods: true
};

const general = () => ({ ...GENERAL_DEFAULTS, ...store.get('general', {}) });

function iconPath(name) { return path.join(__dirname, '..', 'assets', name); }

// Window frame colours follow the theme (the min/max/close buttons are drawn by Windows).
function chrome() {
  const t = general().theme;
  const light = t === 'Light' || (t === 'System' && !nativeTheme.shouldUseDarkColors);
  // Height 56 lines the window buttons up with the first row of the page (the Library's search and Add mod).
  return light ? { bg: '#f4f5f7', overlay: { color: '#f4f5f7', symbolColor: '#444b57', height: 56 } }
    : { bg: '#0f1115', overlay: { color: '#0f1115', symbolColor: '#9aa4b2', height: 56 } };
}
function applyChrome() {
  if (!win || win.isDestroyed()) return;
  const c = chrome();
  try { win.setBackgroundColor(c.bg); if (process.platform === 'win32') win.setTitleBarOverlay(c.overlay); } catch { /* not supported here */ }
}
const send = (channel, data) => { if (win && !win.isDestroyed()) win.webContents.send(channel, data); };
const isWebLink = (url) => /^https?:\/\//i.test(String(url));

function createWindow() {
  const c = chrome();
  win = new BrowserWindow({
    width: 1280, height: 800, minWidth: 880, minHeight: 600,
    backgroundColor: c.bg, title: 'MIKA Mods', autoHideMenuBar: true,
    ...(process.platform === 'win32' ? { titleBarStyle: 'hidden', titleBarOverlay: c.overlay } : {}),
    icon: iconPath('icon.png'),
    show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.once('ready-to-show', () => { if (!process.argv.includes('--hidden') || !general().startMinimized) win.show(); });
  win.on('close', (e) => {
    if (!quitting && general().keepInTray) { e.preventDefault(); win.hide(); }
  });
  // The window only ever shows the app itself. Web links open in the browser, nothing else opens at all.
  win.webContents.setWindowOpenHandler(({ url }) => { if (isWebLink(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { e.preventDefault(); if (isWebLink(url)) shell.openExternal(url); });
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
    const push = (s) => { appUpdate = s; send('app-update', s); };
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

// The app lives in the tray for days, so one check at start-up is not enough.
function scheduleUpdateChecks() {
  const run = () => {
    if (!general().autoCheck) return;
    manager.checkUpdates({ auto: true }).catch(() => {});
    if (appUpdate.state !== 'ready' && appUpdate.state !== 'downloading') updaterCheck().catch(() => {});
  };
  setTimeout(() => { if (general().autoCheck) manager.checkUpdates({ auto: true }).catch(() => {}); }, 5000);
  setInterval(run, CHECK_EVERY_MS);
}

// Settings that arrive from a file or a backup: keep only what the app understands.
function cleanSettings(incoming) {
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) throw new Error('That file is not a MIKA Mods settings file.');
  const out = {};
  if (incoming.general && typeof incoming.general === 'object' && !Array.isArray(incoming.general)) out.general = { ...incoming.general };
  if (incoming.mods && typeof incoming.mods === 'object' && !Array.isArray(incoming.mods)) {
    out.mods = {};
    for (const [id, m] of Object.entries(incoming.mods)) {
      if (!m || typeof m !== 'object') continue;
      out.mods[id] = { installed: !!m.installed, enabled: !!m.enabled, settings: m.settings && typeof m.settings === 'object' && !Array.isArray(m.settings) ? m.settings : {} };
    }
  }
  if (!out.general && !out.mods) throw new Error('That file is not a MIKA Mods settings file.');
  return out;
}
function exportable() {
  const data = { ...store.all() };
  const g = { ...(data.general || {}) };
  delete g.updateToken; delete g.googleClientSecret;
  data.general = g; delete data.runtime; delete data.google;
  return data;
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
  // Data that mods ask to keep safe (for example your notes).
  const dataDir = path.join(dir, 'data');
  fs.rmSync(dataDir, { recursive: true, force: true });
  for (const f of manager.backupFiles()) {
    fs.mkdirSync(path.join(dataDir, f.id), { recursive: true });
    fs.copyFileSync(f.file, path.join(dataDir, f.id, f.name));
  }
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify(exportable(), null, 2));
  return { mods: n };
}

function registerIpc() {
  const { ModManager } = require('./modmanager');
  manager = new ModManager(store);
  let bk; const scheduleBackup = () => { clearTimeout(bk); bk = setTimeout(() => { try { backupNow(); } catch (e) { /* offline */ } googleSync(); }, 6000); };
  // Many things can change at once (a mod starting, a log line, an update): tell the window once.
  let notify; const notifyChanged = () => { clearTimeout(notify); notify = setTimeout(() => send('changed'), 60); };
  manager.on('changed', () => { scheduleBackup(); refreshTray(); notifyChanged(); });
  manager.on('auto-updated', (u) => send('toast', `${u.name} updated to ${u.version}`));

  ipcMain.handle('mods:list', () => ({ mods: manager.list(), paused: manager.paused }));
  ipcMain.handle('mods:install', (_e, id) => manager.install(id));
  ipcMain.handle('mods:remove', (_e, id) => manager.remove(id));
  ipcMain.handle('mods:enable', (_e, id) => manager.enable(id));
  ipcMain.handle('mods:disable', (_e, id) => manager.disable(id));
  const guard = async (fn) => { try { return { ok: true, result: await fn() }; } catch (e) { return { ok: false, error: e.message || String(e) }; } };
  const { Google } = require('./google');
  const google = new Google(store, manager);
  ipcMain.handle('google:profile', () => google.profile());
  ipcMain.handle('google:signIn', async () => { const r = await guard(() => google.signIn()); if (r.ok && google.acct().sync) guard(() => google.upload()); send('changed'); return r; });
  ipcMain.handle('google:signOut', async () => { const r = await guard(() => google.signOut()); send('changed'); return r; });
  ipcMain.handle('google:setSync', (_e, on) => google.setSync(on));
  ipcMain.handle('google:folders', (_e, parent) => guard(() => google.folders(parent)));
  ipcMain.handle('google:mkdir', (_e, name, parent) => guard(() => google.mkdir(name, parent)));
  ipcMain.handle('google:setFolder', (_e, id, name) => guard(async () => { const p = google.setFolder(id, name); google.upload().catch(() => {}); return p; }));
  ipcMain.handle('google:upload', () => guard(() => google.upload()));
  ipcMain.handle('google:restore', () => guard(async () => {
    await manager.stopAll();
    let r;
    try {
      r = await google.download();
      if (r.settings) {
        const g = store.get('general', {});
        const incoming = cleanSettings(r.settings);
        incoming.general = { ...(incoming.general || {}), updateToken: g.updateToken, googleClientId: g.googleClientId, googleClientSecret: g.googleClientSecret, backupDir: g.backupDir };
        store.replace({ ...store.all(), ...incoming, google: store.get('google', null) });
      }
    } finally { manager.discover(); await manager.startEnabled(); manager.changed(); applyChrome(); }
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
    await manager.stopAll();
    try {
      for (const e of fs.readdirSync(path.join(dir, 'mods'), { withFileTypes: true })) {
        if (!e.isDirectory() || !/^[a-z0-9][a-z0-9-]{1,40}$/.test(e.name)) continue;
        const to = path.join(manager.userDir, e.name);
        fs.rmSync(to, { recursive: true, force: true });
        fs.cpSync(path.join(dir, 'mods', e.name), to, { recursive: true });
        fs.writeFileSync(path.join(to, '.local'), 'restored from backup\n'); n++;
      }
      manager.discover();
      manager.restoreData(path.join(dir, 'data'));
      const sf = path.join(dir, 'settings.json');
      if (fs.existsSync(sf)) {
        const g = store.get('general', {});
        const incoming = cleanSettings(JSON.parse(fs.readFileSync(sf, 'utf8')));
        incoming.general = { ...(incoming.general || {}), updateToken: g.updateToken || '', googleClientSecret: g.googleClientSecret, backupDir: dir };
        store.replace({ ...store.all(), ...incoming });
      }
    } finally { manager.discover(); await manager.startEnabled(); manager.changed(); applyChrome(); }
    return { mods: n };
  }));
  ipcMain.handle('mods:restart', (_e, id) => manager.restart(id));
  ipcMain.handle('mods:setSetting', (_e, id, key, value) => manager.setSetting(id, key, value));
  ipcMain.handle('mods:resetSettings', (_e, id) => manager.resetSettings(id));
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
    try { const result = await manager.updateAll(); return { ok: true, result, failed: manager.updateFailures || [] }; } catch (e) { return { ok: false, error: e.message }; }
  });

  ipcMain.handle('app:checkUpdate', () => updaterCheck());
  ipcMain.handle('app:installUpdate', () => updaterInstall());
  ipcMain.handle('app:getGeneral', () => general());
  ipcMain.handle('app:setGeneral', (_e, key, value) => {
    if (typeof key !== 'string' || !/^[A-Za-z]+$/.test(key)) return general();
    store.set(`general.${key}`, value);
    if (key === 'restartOnCrash' && !value) manager.cancelRestarts();
    if (key === 'startWithWindows') setLoginItem(!!value);
    if (key === 'updateToken') { if (value) process.env.GH_TOKEN = value; else delete process.env.GH_TOKEN; }
    if (key === 'theme') applyChrome();
    scheduleBackup();
    if (key === 'backupDir' && value) { try { backupNow(); } catch { /* shown on Back up now */ } }
    send('changed');
    return general();
  });
  ipcMain.handle('app:pauseAll', () => manager.pauseAll().then(refreshTray));
  ipcMain.handle('app:resumeAll', () => { runtime.set('safeModeNotice', false); return manager.resumeAll().then(refreshTray); });
  ipcMain.handle('app:info', () => ({
    version: app.getVersion(), packaged: app.isPackaged, modsDir: manager.userDir,
    safeModeNotice: runtime.get('safeModeNotice', false), appUpdate, lastCheck: manager.lastCheck,
    settingsRecovered: store.recovered, hotkeyTaken: !emergencyHotkey
  }));
  ipcMain.handle('app:pickFolder', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle('app:openModsFolder', () => shell.openPath(manager.userDir));
  ipcMain.handle('app:exportSettings', async () => {
    const r = await dialog.showSaveDialog(win, { defaultPath: 'mika-mods-settings.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (r.canceled) return false;
    fs.writeFileSync(r.filePath, JSON.stringify(exportable(), null, 2));
    return true;
  });
  ipcMain.handle('app:importSettings', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (r.canceled) return false;
    return guard(async () => {
      let incoming;
      try { incoming = cleanSettings(JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8'))); }
      catch (e) { throw new Error(e instanceof SyntaxError ? 'That file is not a MIKA Mods settings file.' : e.message); }
      const g = store.get('general', {});
      incoming.general = { ...(incoming.general || {}), updateToken: g.updateToken || '', googleClientSecret: g.googleClientSecret, backupDir: g.backupDir };
      store.replace({ ...store.all(), ...incoming });
      await manager.stopAll();
      await manager.startEnabled();
      manager.changed(); applyChrome();
      return true;
    });
  });
}

app.on('second-instance', showWindow);

// Only the installed app registers itself to start with Windows (never a development copy).
function setLoginItem(on) { if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: on, args: ['--hidden'] }); }
let emergencyHotkey = true;

// A mod that throws must not take the whole app (and every other mod) down with it.
function logCrash(kind, err) {
  const text = `${kind}: ${(err && (err.stack || err.message)) || err}`;
  try { if (manager) { manager.log('app', text); manager.changed(); } } catch { /* nothing more to do */ }
}
process.on('uncaughtException', (e) => logCrash('Unexpected error', e));
process.on('unhandledRejection', (e) => logCrash('Unexpected error', e));

if (FIRST_INSTANCE) app.whenReady().then(async () => {
  store = new Store('config.json');
  runtime = new Store('runtime.json');
  registerIpc();
  buildTray();
  createWindow();
  setupAutoUpdate();
  nativeTheme.on('updated', applyChrome);

  const g = general();
  setLoginItem(!!g.startWithWindows);

  // Safe start: if the app did not close cleanly last time, start with every mod off.
  // Only treat it as a crash loop if the last run died within 90 seconds of starting
  // (an installer or Windows shutdown killing a healthy app must not pause your mods).
  // The heartbeat lives in its own small file and stops once the app has clearly started fine,
  // so the settings file is not rewritten every 15 seconds for as long as the PC is on.
  const wasRunning = runtime.get('running', false);
  const lastBeat = runtime.get('beat', 0), lastStart = runtime.get('startTs', 0);
  const crashLoop = wasRunning && lastBeat && lastStart && (lastBeat - lastStart) < 90000;
  const startTs = Date.now();
  runtime.replace({ running: true, startTs, beat: startTs, safeModeNotice: false });
  const beat = setInterval(() => { runtime.set('beat', Date.now()); if (Date.now() - startTs > 120000) clearInterval(beat); }, 15000);
  if (crashLoop && g.safeStart) {
    runtime.set('safeModeNotice', true);
    manager.paused = true;
    refreshTray();
  } else {
    await manager.startEnabled();
  }
  manager.warmUp();

  // Emergency hotkey: pause every mod and restore the taskbar/screen
  try { emergencyHotkey = globalShortcut.register('CommandOrControl+Alt+Shift+P', () => (manager.paused ? manager.resumeAll() : manager.pauseAll()).then(refreshTray)); }
  catch { emergencyHotkey = false; }

  try { backupNow(); } catch { /* backup folder missing or offline */ }
  setTimeout(() => googleSync(), 12000);
  // Look for updates in the background, now and every few hours (never blocks start-up)
  scheduleUpdateChecks();
});

app.on('before-quit', async (e) => {
  if (manager && !manager._quitDone) {
    e.preventDefault();
    quitting = true;
    manager._quitDone = true;
    manager.paused = true;
    try { await manager.stopAll(); } catch {}
    try { manager.dispose(); } catch {}
    runtime.set('running', false);
    app.quit();
  }
});

app.on('will-quit', () => globalShortcut.unregisterAll());
app.on('window-all-closed', () => { /* stay in the tray */ });
