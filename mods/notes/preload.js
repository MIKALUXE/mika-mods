const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('notes', {
  get: () => ipcRenderer.invoke('notes:get'),
  save: (id, t) => ipcRenderer.invoke('notes:save', id, t),
  add: () => ipcRenderer.invoke('notes:new'),
  del: (id) => ipcRenderer.invoke('notes:del', id),
  close: () => ipcRenderer.send('notes:close'),
  onOpen: (cb) => ipcRenderer.on('notes:open', cb)
});
