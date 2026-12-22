import { CachedFileReader, TtsSession, PATH_MAP } from '@jtsage/piper-tts-web';

const VOICES = Object.freeze([
  { id: 'en_US-lessac-medium', label: 'AmE — Lessac (женский, medium)' },
  { id: 'en_US-ryan-medium', label: 'AmE — Ryan (мужской, medium)' },
  { id: 'en_US-amy-medium', label: 'AmE — Amy (женский, medium)' },
  { id: 'en_GB-alan-medium', label: 'BrE — Alan (мужской, medium)' },
  { id: 'en_GB-cori-medium', label: 'BrE — Cori (женский, medium)' },
  { id: 'en_GB-alba-medium', label: 'BrE — Alba (женский, medium)' }
]);
const VOICE_IDS = new Set(VOICES.map(({ id }) => id));
const progressEvent = (detail) => window.dispatchEvent(new CustomEvent('devenglish:piper-progress', { detail }));
let activeSession = null;
let activeVoice = '';

function validateVoice(voiceId) {
  if (!VOICE_IDS.has(voiceId) || !PATH_MAP[voiceId]) throw new Error('Выбранная модель голоса не поддерживается.');
  return voiceId;
}

function modelKindFromUrl(rawUrl) {
  const fileName = new URL(rawUrl).pathname.split('/').pop();
  if (fileName.endsWith('.onnx.json')) return { voiceId: fileName.slice(0, -10), kind: 'config' };
  if (fileName.endsWith('.onnx')) return { voiceId: fileName.slice(0, -5), kind: 'model' };
  throw new Error('Запрошен недопустимый файл модели.');
}

const fileReader = new CachedFileReader({
  useLocalCache: false,
  customLoader: async (url) => {
    const { voiceId, kind } = modelKindFromUrl(url);
    validateVoice(voiceId);
    const bytes = await window.devEnglish.loadPiperModel(voiceId, kind);
    if (!(bytes instanceof ArrayBuffer) && !ArrayBuffer.isView(bytes)) throw new Error('Файл модели не получен.');
    return new Blob([bytes]);
  },
  progress: (progress) => progressEvent(progress)
});

function setCompatibleThreadCount() {
  // Threaded WebAssembly requires cross-origin isolation; the desktop file app runs one worker.
  try { Object.defineProperty(navigator, 'hardwareConcurrency', { configurable: true, value: 1 }); }
  catch { /* The runtime will use the browser-reported count if the property is immutable. */ }
}

async function prepare(voiceId) {
  validateVoice(voiceId);
  progressEvent({ voiceId, stage: 'prepare', loaded: 0, total: 0 });
  await Promise.all([fileReader.loadVoice(voiceId, false), fileReader.loadVoice(voiceId, true)]);
  const stored = await window.devEnglish.listPiperModels();
  if (!stored.includes(voiceId)) throw new Error('Не удалось сохранить модель на этом устройстве.');
  progressEvent({ voiceId, stage: 'ready', loaded: 1, total: 1 });
  return stored;
}

async function getSession(voiceId) {
  validateVoice(voiceId);
  if (activeSession && activeVoice === voiceId) return activeSession;
  setCompatibleThreadCount();
  TtsSession._instance = null;
  activeSession = await TtsSession.create({
    voiceId,
    allowLocalModels: true,
    fallbackStrategy: 'local',
    fileReader,
    wasmPaths: {
      onnxWasm: new URL('assets/tts-runtime/ort/', document.baseURI).href,
      piperData: new URL('assets/tts-runtime/piper_phonemize.data', document.baseURI).href,
      piperWasm: new URL('assets/tts-runtime/piper_phonemize.wasm', document.baseURI).href
    },
    logger: (message) => progressEvent({ voiceId, stage: 'engine', message })
  });
  activeVoice = voiceId;
  return activeSession;
}

async function synthesize(text, voiceId) {
  if (typeof text !== 'string' || !text.trim() || text.length > 800) throw new Error('Текст должен содержать от 1 до 800 символов.');
  const session = await getSession(voiceId);
  return session.predict(text);
}

async function stored() {
  return window.devEnglish.listPiperModels();
}

async function remove(voiceId) {
  validateVoice(voiceId);
  if (activeVoice === voiceId) {
    activeSession = null;
    activeVoice = '';
    TtsSession._instance = null;
  }
  await window.devEnglish.removePiperModel(voiceId);
  return stored();
}

window.devEnglishPiper = Object.freeze({ voices: VOICES, prepare, synthesize, stored, remove });
