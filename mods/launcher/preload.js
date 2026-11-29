const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('launch', {
  query: (q) => ipcRenderer.invoke('launch:query', q),
  run: (it) => ipcRenderer.invoke('launch:run', it),
  close: () => ipcRenderer.send('launch:close'),
  onOpen: (cb) => ipcRenderer.on('launch:open', cb)
});
