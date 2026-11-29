const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('cap', {
  action: (name) => ipcRenderer.send('cap:action', name),
  resize: (w, h) => ipcRenderer.send('cap:resize', w, h),
  region: (rect) => ipcRenderer.send('cap:region', rect),
  pickWindow: (id) => ipcRenderer.send('cap:pickWindow', id),
  cancel: () => ipcRenderer.send('cap:cancel'),
  onInit: (cb) => ipcRenderer.on('cap:init', (_e, d) => cb(d)),
  onToast: (cb) => ipcRenderer.on('cap:toast', (_e, d) => cb(d))
});
