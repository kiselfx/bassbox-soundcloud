const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  search: q => ipcRenderer.invoke('search', q),
  fetchTrack: url => ipcRenderer.invoke('fetch', url),
  onStatus: cb => ipcRenderer.on('status', (_, m) => cb(m))
});
