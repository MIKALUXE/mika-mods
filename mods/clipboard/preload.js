const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('clip', {
  query: (q, filter) => ipcRenderer.invoke('clip:query', q, filter),
  detail: (id) => ipcRenderer.invoke('clip:detail', id),
  pin: (id) => ipcRenderer.invoke('clip:pin', id),
  del: (id) => ipcRenderer.invoke('clip:delete', id),
  clear: (all) => ipcRenderer.invoke('clip:clear', !!all),
  pick: (id, mode) => ipcRenderer.send('clip:pick', id, mode),
  size: (w, h) => ipcRenderer.send('clip:size', w, h),
  openFolder: () => ipcRenderer.send('clip:openFolder'),
  openImage: (id) => ipcRenderer.send('clip:openImage', id),
  close: () => ipcRenderer.send('clip:close'),
  onOpen: (cb) => ipcRenderer.on('clip:open', () => cb())
});
