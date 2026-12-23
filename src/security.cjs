const path = require('node:path');
const { fileURLToPath } = require('node:url');

const MAX_TEXT_LENGTH = 800;
const MAX_MODEL_FIELD_LENGTH = 100;
const MAX_ENDPOINT_LENGTH = 512;
const MAX_AUDIO_BYTES = 15 * 1024 * 1024;
const AUDIO_TYPES = new Set(['audio/mpeg', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/mp4', 'audio/aac', 'audio/flac', 'audio/webm']);
const APP_SCHEME = 'devenglish:';
const APP_HOST = 'app';
const APP_DOCUMENT_PATH = '/index.html';
const APP_ASSET_PATHS = new Set([
  '/index.html',
  '/app.js',
  '/styles.css',
  '/data/vocabulary.js',
  '/assets/devenglish.ico',
  '/assets/devenglish-icon.svg',
  '/assets/tts-runtime/piper-engine.js',
  '/assets/tts-runtime/piper_phonemize.js',
  '/assets/tts-runtime/piper_phonemize.data',
  '/assets/tts-runtime/piper_phonemize.wasm',
  '/assets/tts-runtime/ort/ort-wasm-simd-threaded.mjs',
  '/assets/tts-runtime/ort/ort-wasm-simd-threaded.wasm',
  '/assets/tts-runtime/ort/ort-wasm-simd-threaded.jsep.mjs',
  '/assets/tts-runtime/ort/ort-wasm-simd-threaded.jsep.wasm'
]);

function isTrustedAppDocument(rawUrl, expectedPath) {
  try {
    const url = new URL(rawUrl);
    if (url.protocol === APP_SCHEME) {
      return url.hostname === APP_HOST && !url.port && !url.username && !url.password && !url.search && url.pathname === APP_DOCUMENT_PATH;
    }
    return url.protocol === 'file:' && path.resolve(fileURLToPath(url)) === path.resolve(expectedPath);
  } catch {
    return false;
  }
}

function isAllowedAppAssetPath(rawUrl) {
  try {
    const url = new URL(rawUrl);
    return url.protocol === APP_SCHEME && url.hostname === APP_HOST && !url.port && !url.username && !url.password && !url.search && APP_ASSET_PATHS.has(decodeURIComponent(url.pathname));
  } catch {
    return false;
  }
}

function validateTtsSettings(settings) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
    throw new Error('Некорректные параметры озвучивания.');
  }
  const { endpoint, model, text, voice } = settings;
  if (typeof endpoint !== 'string' || endpoint.length > MAX_ENDPOINT_LENGTH || typeof text !== 'string' || !text.trim() || text.length > MAX_TEXT_LENGTH) {
    throw new Error('Некорректные параметры озвучивания.');
  }
  if ((model != null && (typeof model !== 'string' || model.length > MAX_MODEL_FIELD_LENGTH)) || (voice != null && (typeof voice !== 'string' || voice.length > MAX_MODEL_FIELD_LENGTH))) {
    throw new Error('Некорректные параметры модели или голоса.');
  }

  let url;
  try { url = new URL(endpoint); }
  catch { throw new Error('Адрес локальной TTS-модели некорректен.'); }
  if (url.protocol !== 'http:' || url.username || url.password || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    throw new Error('Разрешён только HTTP-адрес локальной TTS-модели (localhost).');
  }
  return { url, text, model: model || 'kokoro', voice: voice || 'af_heart' };
}

function allowedAudioType(header) {
  const type = (header || '').split(';', 1)[0].trim().toLowerCase();
  return AUDIO_TYPES.has(type) ? type : null;
}

module.exports = { MAX_AUDIO_BYTES, allowedAudioType, isTrustedAppDocument, isAllowedAppAssetPath, validateTtsSettings };
