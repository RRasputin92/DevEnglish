const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const MODEL_FILES = Object.freeze({
  'en_US-lessac-medium': 'en/en_US/lessac/medium/en_US-lessac-medium.onnx',
  'en_US-ryan-medium': 'en/en_US/ryan/medium/en_US-ryan-medium.onnx',
  'en_US-amy-medium': 'en/en_US/amy/medium/en_US-amy-medium.onnx',
  'en_GB-alan-medium': 'en/en_GB/alan/medium/en_GB-alan-medium.onnx',
  'en_GB-cori-medium': 'en/en_GB/cori/medium/en_GB-cori-medium.onnx',
  'en_GB-alba-medium': 'en/en_GB/alba/medium/en_GB-alba-medium.onnx'
});
const MAX_MODEL_FILE_BYTES = 512 * 1024 * 1024;
const MODEL_BASE_URL = 'https://huggingface.co/diffusionstudio/piper-voices/resolve/main/';
const MAX_MODEL_REDIRECTS = 5;

function resolvePiperModelFile(voiceId, kind) {
  const baseName = MODEL_FILES[voiceId];
  if (!baseName || !['model', 'config'].includes(kind)) {
    throw new Error('Недопустимая голосовая модель.');
  }
  const fileName = `${voiceId}.onnx${kind === 'config' ? '.json' : ''}`;
  return {
    fileName,
    url: new URL(`${baseName}${kind === 'config' ? '.json' : ''}`, MODEL_BASE_URL).href
  };
}

async function fetchModelResponse(fetchImpl, initialUrl, signal) {
  let url = new URL(initialUrl);
  for (let redirectCount = 0; redirectCount <= MAX_MODEL_REDIRECTS; redirectCount += 1) {
    const response = await fetchImpl(url.href, { method: 'GET', redirect: 'manual', signal });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    if (redirectCount === MAX_MODEL_REDIRECTS) throw new Error('Слишком много перенаправлений при загрузке модели.');
    const location = response.headers.get('location');
    if (!location) throw new Error('Сервер модели вернул некорректное перенаправление.');
    const nextUrl = new URL(location, url);
    const host = nextUrl.hostname.toLowerCase();
    const allowedHost = host === 'huggingface.co' || host.endsWith('.huggingface.co') || host === 'hf.co' || host.endsWith('.hf.co');
    if (nextUrl.protocol !== 'https:' || !allowedHost || nextUrl.username || nextUrl.password) {
      await response.body?.cancel().catch(() => {});
      throw new Error('Сервер модели перенаправил на недоверенный адрес.');
    }
    await response.body?.cancel().catch(() => {});
    url = nextUrl;
  }
  throw new Error('Не удалось загрузить модель.');
}

function createPiperModelStore({ directory, fetchImpl = globalThis.fetch, onProgress = () => {} }) {
  if (!directory || typeof fetchImpl !== 'function') throw new TypeError('Нужен каталог моделей и fetch.');
  const inFlight = new Map();

  async function load(voiceId, kind, reportProgress = onProgress) {
    const { fileName, url } = resolvePiperModelFile(voiceId, kind);
    await fs.mkdir(directory, { recursive: true });
    const target = path.join(directory, fileName);
    try {
      const existing = await fs.readFile(target);
      if (existing.length > 0) return existing;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }

    const key = `${voiceId}:${kind}`;
    if (inFlight.has(key)) return inFlight.get(key);
    const pending = (async () => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 180_000);
      const temp = `${target}.${randomUUID()}.part`;
      try {
        const response = await fetchModelResponse(fetchImpl, url, controller.signal);
        if (!response.ok) throw new Error(`Не удалось скачать модель речи (HTTP ${response.status}).`);
        if (!response.body) throw new Error('Сервер модели вернул пустой ответ.');
        const declaredLength = Number(response.headers.get('content-length'));
        if (Number.isFinite(declaredLength) && declaredLength > MAX_MODEL_FILE_BYTES) {
          throw new Error('Файл модели превышает допустимый размер.');
        }

        const reader = response.body.getReader();
        const chunks = [];
        let total = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          total += value.byteLength;
          if (total > MAX_MODEL_FILE_BYTES) {
            await reader.cancel();
            throw new Error('Файл модели превышает допустимый размер.');
          }
          chunks.push(Buffer.from(value));
          try { reportProgress({ voiceId, kind, loaded: total, total: Number.isFinite(declaredLength) ? declaredLength : 0 }); }
          catch { /* UI may close while the background download continues. */ }
        }
        if (!total) throw new Error('Сервер модели вернул пустой файл.');
        const bytes = Buffer.concat(chunks, total);
        await fs.writeFile(temp, bytes, { flag: 'wx' });
        await fs.rename(temp, target);
        return bytes;
      } catch (error) {
        await fs.rm(temp, { force: true }).catch(() => {});
        if (error.name === 'AbortError') throw new Error('Загрузка голосовой модели заняла слишком много времени.');
        throw error;
      } finally {
        clearTimeout(timeout);
      }
    })();
    inFlight.set(key, pending);
    try { return await pending; }
    finally { inFlight.delete(key); }
  }

  async function list() {
    let names;
    try { names = new Set(await fs.readdir(directory)); }
    catch (error) { if (error.code === 'ENOENT') return []; throw error; }
    return Object.keys(MODEL_FILES).filter(id => names.has(`${id}.onnx`) && names.has(`${id}.onnx.json`));
  }

  async function remove(voiceId) {
    resolvePiperModelFile(voiceId, 'model');
    await Promise.all(['model', 'config'].map(async kind => {
      const { fileName } = resolvePiperModelFile(voiceId, kind);
      await fs.rm(path.join(directory, fileName), { force: true });
    }));
  }

  return Object.freeze({ load, list, remove });
}

module.exports = { MODEL_FILES, MAX_MODEL_FILE_BYTES, resolvePiperModelFile, fetchModelResponse, createPiperModelStore };
