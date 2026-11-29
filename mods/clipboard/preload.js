const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('clip', {
  pick: (i) => ipcRenderer.send('clip:pick', i),
  clear: () => ipcRenderer.send('clip:clear'),
  close: () => ipcRenderer.send('clip:close'),
  onItems: (cb) => ipcRenderer.on('clip:items', (_e, d) => cb(d))
});
