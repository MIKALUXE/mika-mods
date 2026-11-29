const { contextBridge, ipcRenderer } = require('electron');

const invoke = (channel, ...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('mm', {
  listMods: () => invoke('mods:list'),
  install: (id) => invoke('mods:install', id),
  remove: (id) => invoke('mods:remove', id),
  enable: (id) => invoke('mods:enable', id),
  disable: (id) => invoke('mods:disable', id),
  restart: (id) => invoke('mods:restart', id),
  setSetting: (id, key, value) => invoke('mods:setSetting', id, key, value),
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
  checkAppUpdate: () => invoke('app:checkUpdate'),
  installAppUpdate: () => invoke('app:installUpdate'),
  on: (channel, cb) => {
    const allowed = ['changed', 'app-update'];
    if (!allowed.includes(channel)) return;
    ipcRenderer.on(channel, (_e, data) => cb(data));
  }
});
