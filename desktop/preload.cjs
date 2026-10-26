const { contextBridge, ipcRenderer } = require("electron");
const subscribe = (channel, callback) => {
  const listener = (_event, value) => callback(value);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};
contextBridge.exposeInMainWorld("lumenDesktop", {
  ready: () => ipcRenderer.invoke("lumen:ready"),
  info: () => ipcRenderer.invoke("lumen:info"),
  setGlobalCapture: (enabled) =>
    ipcRenderer.invoke("lumen:global-capture", enabled),
  revealData: () => ipcRenderer.invoke("lumen:reveal"),
  onCapture: (callback) => subscribe("lumen:capture", callback),
  onFile: (callback) => subscribe("lumen:file", callback),
});
