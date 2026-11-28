const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('quorumVoice', {
  openSetup: () => ipcRenderer.invoke('quorum:voice-setup'),
  onCommand(handler) {
    const receive = (_event, command) => {
      Promise.resolve().then(() => handler(command)).then(
        (result) => ipcRenderer.send('quorum:voice-reply', { id: command.id, result }),
        (error) => ipcRenderer.send('quorum:voice-reply', { id: command.id, error: error instanceof Error ? error.message : 'Quorum command failed.' }),
      )
    }
    ipcRenderer.on('quorum:voice-command', receive)
    ipcRenderer.send('quorum:voice-ready')
    return () => { ipcRenderer.removeListener('quorum:voice-command', receive); ipcRenderer.send('quorum:voice-unready') }
  },
})
