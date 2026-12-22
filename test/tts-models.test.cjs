const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { MODEL_FILES, MAX_MODEL_FILE_BYTES, resolvePiperModelFile, createPiperModelStore } = require('../src/tts-models.cjs');
const html = require('node:fs').readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');

async function tempStore(fetchImpl) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'devenglish-tts-'));
  return { directory, store: createPiperModelStore({ directory, fetchImpl }) };
}

test('Piper settings expose every approved model and load the built engine before app.js', () => {
  const optionIds = [...html.matchAll(/<option value="(en_(?:US|GB)-[a-z0-9_-]+-medium)">/g)].map(match => match[1]);
  assert.deepEqual(new Set(optionIds), new Set(Object.keys(MODEL_FILES)));
  assert.match(html, /src="assets\/tts-runtime\/piper-engine\.js"><\/script>\s*<script defer src="app\.js"/);
  assert.match(html, /id="tts-speed" type="range"/);
  assert.match(html, /id="tts-prepare"/);
  assert.match(html, /id="tts-remove"/);
});

test('Piper model URLs come only from the curated English voice catalog', () => {
  const model = resolvePiperModelFile('en_US-lessac-medium', 'model');
  const config = resolvePiperModelFile('en_GB-cori-medium', 'config');
  assert.equal(model.fileName, 'en_US-lessac-medium.onnx');
  assert.equal(model.url, 'https://huggingface.co/diffusionstudio/piper-voices/resolve/main/en/en_US/lessac/medium/en_US-lessac-medium.onnx');
  assert.equal(config.fileName, 'en_GB-cori-medium.onnx.json');
  assert.equal(config.url.endsWith('/en_GB/cori/medium/en_GB-cori-medium.onnx.json'), true);
  assert.throws(() => resolvePiperModelFile('../../evil', 'model'));
  assert.throws(() => resolvePiperModelFile('en_US-lessac-medium', '../model'));
  assert.equal(Object.keys(MODEL_FILES).length, 6);
});

test('model store downloads once, reports progress, and persists both files for offline use', async () => {
  let calls = 0;
  const progress = [];
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'devenglish-tts-'));
  const store = createPiperModelStore({ directory, fetchImpl: async url => {
    calls += 1;
    assert.match(url, /^https:\/\/huggingface\.co\/diffusionstudio\/piper-voices\//);
    const content = url.endsWith('.json') ? '{"audio":{"sample_rate":22050}}' : 'onnx model bytes';
    return new Response(content, { status: 200, headers: { 'content-length': String(Buffer.byteLength(content)) } });
  }, onProgress: value => progress.push(value) });

  await Promise.all([
    store.load('en_US-lessac-medium', 'model'),
    store.load('en_US-lessac-medium', 'model'),
    store.load('en_US-lessac-medium', 'config')
  ]);
  assert.equal(calls, 2);
  assert.equal((await store.list()).includes('en_US-lessac-medium'), true);
  assert.equal(progress.length > 0, true);
  assert.equal(await fs.readFile(path.join(directory, 'en_US-lessac-medium.onnx'), 'utf8'), 'onnx model bytes');
  const previousCalls = calls;
  await store.load('en_US-lessac-medium', 'model');
  assert.equal(calls, previousCalls);
  await store.remove('en_US-lessac-medium');
  assert.equal((await store.list()).includes('en_US-lessac-medium'), false);
  await fs.rm(directory, { recursive: true, force: true });
});

test('model store rejects HTTP failures, empty files, and oversized models', async () => {
  const { directory } = await tempStore(async () => new Response('unavailable', { status: 503 }));
  const unavailable = createPiperModelStore({ directory, fetchImpl: async () => new Response('unavailable', { status: 503 }) });
  await assert.rejects(unavailable.load('en_US-ryan-medium', 'model'), /HTTP 503/);

  const empty = createPiperModelStore({ directory, fetchImpl: async () => new Response(new Uint8Array(), { status: 200 }) });
  await assert.rejects(empty.load('en_US-amy-medium', 'model'), /пустой файл/);

  const large = createPiperModelStore({ directory, fetchImpl: async () => new Response('x', {
    status: 200,
    headers: { 'content-length': String(MAX_MODEL_FILE_BYTES + 1) }
  }) });
  await assert.rejects(large.load('en_GB-alan-medium', 'model'), /превышает допустимый размер/);

  const redirect = createPiperModelStore({ directory, fetchImpl: async () => new Response(null, {
    status: 302,
    headers: { location: 'http://127.0.0.1/private' }
  }) });
  await assert.rejects(redirect.load('en_US-lessac-medium', 'model'), /недоверенный адрес/);
  await fs.rm(directory, { recursive: true, force: true });
});
