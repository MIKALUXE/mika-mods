const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('cap', {
  openMenu: (anchor) => ipcRenderer.send('cap:openMenu', anchor),
  onMenuClosed: (cb) => ipcRenderer.on('cap:menuClosed', () => cb()),
  region: (rect) => ipcRenderer.send('cap:region', rect),
  pickWindow: (id) => ipcRenderer.send('cap:pickWindow', id),
  cancel: () => ipcRenderer.send('cap:cancel'),
  hover: (over) => ipcRenderer.send('cap:hover', !!over),
  onInit: (cb) => ipcRenderer.on('cap:init', (_e, d) => cb(d)),
  onToast: (cb) => ipcRenderer.on('cap:toast', (_e, d) => cb(d))
});
