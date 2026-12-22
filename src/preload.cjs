const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('devEnglish', {
  synthesize: (settings) => ipcRenderer.invoke('local-tts', settings),
  loadPiperModel: (voiceId, kind) => ipcRenderer.invoke('piper-model-file', voiceId, kind),
  listPiperModels: () => ipcRenderer.invoke('piper-model-list'),
  removePiperModel: (voiceId) => ipcRenderer.invoke('piper-model-remove', voiceId),
  onPiperModelProgress: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('piper-model-progress', listener);
    return () => ipcRenderer.removeListener('piper-model-progress', listener);
  }
});
