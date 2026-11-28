const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('quorumVoice', {
  openSetup: () => ipcRenderer.invoke('quorum:voice-setup'),
})
