const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('cur', {
  rate: (f, t) => ipcRenderer.invoke('cur:rate', f, t),
  defaults: () => ipcRenderer.invoke('cur:defaults'),
  copy: (t) => ipcRenderer.send('cur:copy', t),
  close: () => ipcRenderer.send('cur:close'),
  onOpen: (cb) => ipcRenderer.on('cur:open', cb)
});
