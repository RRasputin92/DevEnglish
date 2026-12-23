const { app, BrowserWindow, ipcMain, protocol } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { MAX_AUDIO_BYTES, allowedAudioType, isTrustedAppDocument, isAllowedAppAssetPath, validateTtsSettings } = require('./security.cjs');
const { createPiperModelStore } = require('./tts-models.cjs');

protocol.registerSchemesAsPrivileged([{
  scheme: 'devenglish',
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true }
}]);

const APP_ROOT = path.resolve(__dirname, '..');
const APP_HTML = path.join(APP_ROOT, 'index.html');
const APP_URL = 'devenglish://app/index.html';
const CONTENT_TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.data': 'application/octet-stream'
});
let piperModelStore;

function assertTrustedSender(event) {
  if (event.senderFrame !== event.sender.mainFrame || !isTrustedAppDocument(event.senderFrame.url, APP_HTML)) {
    throw new Error('Запрос отклонён: недоверенный источник.');
  }
}

function installAppProtocol() {
  protocol.handle('devenglish', async (request) => {
    if (!isAllowedAppAssetPath(request.url)) return new Response('Not found', { status: 404 });
    const url = new URL(request.url);
    const relativePath = decodeURIComponent(url.pathname).replace(/^\//, '');
    const assetPath = path.resolve(APP_ROOT, relativePath);
    if (!assetPath.startsWith(APP_ROOT + path.sep)) return new Response('Not found', { status: 404 });
    try {
      const body = await fs.readFile(assetPath);
      const contentType = CONTENT_TYPES[path.extname(assetPath).toLowerCase()] || 'application/octet-stream';
      return new Response(body, {
        status: 200,
        headers: {
          'Content-Type': contentType,
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store'
        }
      });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}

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

  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, url) => {
    if (!isTrustedAppDocument(url, APP_HTML)) event.preventDefault();
  });
  win.webContents.on('will-redirect', (event, url) => {
    if (!isTrustedAppDocument(url, APP_HTML)) event.preventDefault();
  });
  win.webContents.on('will-attach-webview', event => event.preventDefault());
  win.webContents.session.setPermissionRequestHandler((_webContents, _permission, callback) => callback(false));
  win.loadURL(APP_URL);
}

ipcMain.handle('local-tts', async (event, settings) => {
  assertTrustedSender(event);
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

ipcMain.handle('piper-model-file', async (event, voiceId, kind) => {
  assertTrustedSender(event);
  if (!piperModelStore) throw new Error('Хранилище голосовых моделей ещё не готово.');
  const bytes = await piperModelStore.load(voiceId, kind, progress => {
    if (!event.sender.isDestroyed()) event.sender.send('piper-model-progress', progress);
  });
  return Uint8Array.from(bytes);
});

ipcMain.handle('piper-model-list', async (event) => {
  assertTrustedSender(event);
  return piperModelStore ? piperModelStore.list() : [];
});

ipcMain.handle('piper-model-remove', async (event, voiceId) => {
  assertTrustedSender(event);
  if (!piperModelStore) throw new Error('Хранилище голосовых моделей ещё не готово.');
  await piperModelStore.remove(voiceId);
  return piperModelStore.list();
});

app.whenReady().then(() => {
  piperModelStore = createPiperModelStore({ directory: path.join(app.getPath('userData'), 'voice-models') });
  installAppProtocol();
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
