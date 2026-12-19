const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('devEnglish', {
  synthesize: (settings) => ipcRenderer.invoke('local-tts', settings)
});
