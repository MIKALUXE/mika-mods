const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('pt', {
  state: () => ipcRenderer.invoke('pt:state'),
  set: (min) => ipcRenderer.invoke('pt:set', min),
  cancel: () => ipcRenderer.invoke('pt:cancel'),
  close: () => ipcRenderer.send('pt:close')
});
