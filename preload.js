const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopBridge', {
  hideMain: () => ipcRenderer.send('hide-main-window'),
  showMain: () => ipcRenderer.send('show-main-window'),
  setOverlayIgnoreMouse: (ignore) => ipcRenderer.send('overlay-mouse', !!ignore),
  sendToOverlay: (payload) => ipcRenderer.send('to-overlay', payload),
  sendToMain: (payload) => ipcRenderer.send('to-main', payload),
  onFromMain: (cb) => ipcRenderer.on('from-main', (_e, data) => cb(data)),
  onFromOverlay: (cb) => ipcRenderer.on('from-overlay', (_e, data) => cb(data)),
});
