const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('picker', {
  receive: fn => ipcRenderer.once('sources', (_, items) => fn(items)),
  select: id => ipcRenderer.send('select-source', id),
});
