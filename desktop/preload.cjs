const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('floatshot', {
  mac: process.platform === 'darwin',
  windows: process.platform === 'win32',
  probeDisplay: () => ipcRenderer.invoke('probe-display'),
  access: () => ipcRenderer.invoke('screen-access'),
  reveal: () => ipcRenderer.invoke('reveal-app'),
  settings: () => ipcRenderer.invoke('screen-settings'),
  pinAction: (name, action) => ipcRenderer.invoke('pin-action', name, action),
  workspace: () => ipcRenderer.invoke('workspace'),
  target: (manual, previous) => ipcRenderer.invoke('capture-target', manual, previous),
  prepareFrame: () => ipcRenderer.invoke('prepare-frame'),
  restore: () => ipcRenderer.invoke('restore'),
  showOverlay: () => ipcRenderer.invoke('show-overlay'),
  hasMonitor: () => ipcRenderer.invoke('has-monitor'),
  cancelPicker: () => ipcRenderer.invoke('cancel-picker'),
  copy: bytes => ipcRenderer.invoke('copy-png', bytes),
  save: bytes => ipcRenderer.invoke('save-png', bytes),
});
