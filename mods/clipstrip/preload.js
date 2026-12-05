const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('strip', {
  data: (q, board) => ipcRenderer.invoke('strip:data', q, board),
  detail: (id) => ipcRenderer.invoke('strip:detail', id),
  del: (id) => ipcRenderer.invoke('strip:del', id),
  boardAdd: (name) => ipcRenderer.invoke('strip:boardAdd', name),
  boardDel: (id) => ipcRenderer.invoke('strip:boardDel', id),
  saveTo: (id, board) => ipcRenderer.invoke('strip:saveTo', id, board),
  clear: () => ipcRenderer.invoke('strip:clear'),
  pick: (id, mode) => ipcRenderer.send('strip:pick', id, mode),
  close: () => ipcRenderer.send('strip:close'),
  released: () => ipcRenderer.send('strip:released'),
  preview: (open) => ipcRenderer.send('strip:preview', !!open),
  openFolder: () => ipcRenderer.send('strip:openFolder'),
  onOpen: (cb) => ipcRenderer.on('strip:open', (_e, d) => cb(d)),
  onSel: (cb) => ipcRenderer.on('strip:sel', (_e, i) => cb(i)),
  onMode: (cb) => ipcRenderer.on('strip:mode', (_e, m) => cb(m))
});
