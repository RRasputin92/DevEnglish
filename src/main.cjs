const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { MAX_AUDIO_BYTES, allowedAudioType, isTrustedAppDocument, validateTtsSettings } = require('./security.cjs');

const APP_HTML = path.resolve(__dirname, '..', 'index.html');

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 920,
    minHeight: 680,
    backgroundColor: '#f5f7fb',
    title: 'DevEnglish',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false
    }
  });

  const appUrl = pathToFileURL(APP_HTML).href;
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    if (!isTrustedAppDocument(url, APP_HTML)) event.preventDefault();
  });
  win.webContents.on('will-redirect', (event, url) => {
    if (!isTrustedAppDocument(url, APP_HTML)) event.preventDefault();
  });
  win.webContents.on('will-attach-webview', event => event.preventDefault());
  win.webContents.session.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  win.loadURL(appUrl);
}

ipcMain.handle('local-tts', async (event, settings) => {
  if (event.senderFrame !== event.sender.mainFrame || !isTrustedAppDocument(event.senderFrame.url, APP_HTML)) {
    throw new Error('Запрос отклонён: недоверенный источник.');
  }
  const { url, model, text, voice } = validateTtsSettings(settings);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    const response = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: model || 'kokoro', input: text, voice: voice || 'af_heart', response_format: 'mp3' }),
      signal: controller.signal
    });
    if (!response.ok) throw new Error(`Локальная модель ответила с кодом ${response.status}.`);
    const type = allowedAudioType(response.headers.get('content-type'));
    if (!type) throw new Error('Модель вернула неподдерживаемый тип аудиофайла.');
    const declaredLength = Number(response.headers.get('content-length'));
    if (Number.isFinite(declaredLength) && declaredLength > MAX_AUDIO_BYTES) throw new Error('Аудиофайл слишком большой.');
    if (!response.body) throw new Error('Модель вернула пустой ответ.');

    const reader = response.body.getReader();
    const chunks = [];
    let totalBytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_AUDIO_BYTES) {
        await reader.cancel();
        throw new Error('Аудиофайл слишком большой.');
      }
      chunks.push(Buffer.from(value));
    }
    if (totalBytes === 0) throw new Error('Модель вернула пустой аудиофайл.');
    return { type, data: Buffer.concat(chunks, totalBytes).toString('base64') };
  } finally {
    clearTimeout(timeout);
  }
});

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
