const { contextBridge, ipcRenderer, webUtils } = require('electron');

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('mm', {
  listMods: () => invoke('mods:list'),
  install: (id) => invoke('mods:install', id),
  remove: (id) => invoke('mods:remove', id),
  enable: (id) => invoke('mods:enable', id),
  disable: (id) => invoke('mods:disable', id),
  restart: (id) => invoke('mods:restart', id),
  setSetting: (id, key, value) => invoke('mods:setSetting', id, key, value),
  resetSettings: (id) => invoke('mods:resetSettings', id),
  getLog: (id) => invoke('mods:log', id),
  openModFolder: (id) => invoke('mods:openFolder', id),
  checkUpdates: () => invoke('mods:checkUpdates'),
  updateMod: (id) => invoke('mods:update', id),
  updateAll: () => invoke('mods:updateAll'),
  getGeneral: () => invoke('app:getGeneral'),
  setGeneral: (key, value) => invoke('app:setGeneral', key, value),
  pauseAll: () => invoke('app:pauseAll'),
  resumeAll: () => invoke('app:resumeAll'),
  appInfo: () => invoke('app:info'),
  pickFolder: () => invoke('app:pickFolder'),
  openModsFolder: () => invoke('app:openModsFolder'),
  exportSettings: () => invoke('app:exportSettings'),
  importSettings: () => invoke('app:importSettings'),
  pickImport: (kind) => invoke('mods:pickImport', kind),
  inspectMod: (src) => invoke('mods:inspect', src),
  commitImport: (token) => invoke('mods:commitImport', token),
  publishMod: (id) => invoke('mods:publish', id),
  deleteLocal: (id) => invoke('mods:deleteLocal', id),
  backupNow: () => invoke('app:backupNow'),
  restoreBackup: () => invoke('app:restoreBackup'),
  googleProfile: () => invoke('google:profile'),
  googleSignIn: () => invoke('google:signIn'),
  googleSignOut: () => invoke('google:signOut'),
  googleSetSync: (on) => invoke('google:setSync', on),
  googleFolders: (parent) => invoke('google:folders', parent),
  googleMkdir: (name, parent) => invoke('google:mkdir', name, parent),
  googleSetFolder: (id, name) => invoke('google:setFolder', id, name),
  googleUpload: () => invoke('google:upload'),
  googleRestore: () => invoke('google:restore'),
  checkAppUpdate: () => invoke('app:checkUpdate'),
  installAppUpdate: () => invoke('app:installUpdate'),
  on: (channel, cb) => {
    const allowed = ['changed', 'app-update', 'toast'];
    if (!allowed.includes(channel)) return;
    ipcRenderer.on(channel, (_e, data) => cb(data));
  }
});

// Dropping a folder or .zip anywhere on the window: send the paths to the page.
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault();
  const paths = [...(e.dataTransfer ? e.dataTransfer.files : [])].map((f) => { try { return webUtils.getPathForFile(f); } catch { return ''; } }).filter(Boolean);
  if (paths.length) window.postMessage({ mmDrop: paths }, '*');
});
