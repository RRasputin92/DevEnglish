const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('node:path');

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
      sandbox: true
    }
  });
  win.loadFile(path.join(__dirname, '..', 'index.html'));
}

ipcMain.handle('local-tts', async (_event, settings) => {
  const { endpoint, model, text, voice } = settings || {};
  if (typeof endpoint !== 'string' || typeof text !== 'string' || text.length > 800) throw new Error('Некорректные параметры озвучивания.');
  const url = new URL(endpoint);
  if (url.protocol !== 'http:' || !['localhost', '127.0.0.1', '::1'].includes(url.hostname)) {
    throw new Error('Разрешён только локальный адрес TTS-модели (localhost).');
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: model || 'kokoro', input: text, voice: voice || 'af_heart', response_format: 'mp3' }),
      signal: controller.signal
    });
    if (!response.ok) throw new Error(`Локальная модель ответила с кодом ${response.status}.`);
    const type = response.headers.get('content-type') || 'audio/mpeg';
    if (!type.startsWith('audio/')) throw new Error('Модель вернула не аудиофайл.');
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > 15 * 1024 * 1024) throw new Error('Аудиофайл слишком большой.');
    return { type, data: bytes.toString('base64') };
  } finally {
    clearTimeout(timeout);
  }
});

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
