const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('picker', {
  receive: fn => ipcRenderer.once('sources', (_, items, denied) => fn(items, denied)),
  select: id => ipcRenderer.send('select-source', id),
});
