const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { allowedAudioType, isTrustedAppDocument, isAllowedAppAssetPath, validateTtsSettings } = require('../src/security.cjs');

const appPath = path.resolve(__dirname, '..', 'index.html');
const fileUrl = pathToFileURL(appPath).href;

test('only the packaged app file is a trusted renderer document', () => {
  assert.equal(isTrustedAppDocument(fileUrl, appPath), true);
  assert.equal(isTrustedAppDocument(`${fileUrl}#home`, appPath), true);
  assert.equal(isTrustedAppDocument('devenglish://app/index.html', appPath), true);
  assert.equal(isTrustedAppDocument('devenglish://evil/index.html', appPath), false);
  assert.equal(isTrustedAppDocument('devenglish://app/app.js', appPath), false);
  assert.equal(isTrustedAppDocument('devenglish://app:4321/index.html', appPath), false);
  assert.equal(isTrustedAppDocument('https://example.com/index.html', appPath), false);
  assert.equal(isAllowedAppAssetPath('devenglish://app/assets/tts-runtime/piper-engine.js'), true);
  assert.equal(isAllowedAppAssetPath('devenglish://app/assets/tts-runtime/ort/ort-wasm-simd-threaded.mjs'), true);
  assert.equal(isAllowedAppAssetPath('devenglish://app/assets/tts-runtime/ort/ort-wasm-simd-threaded.jsep.mjs'), true);
  assert.equal(isAllowedAppAssetPath('devenglish://app/assets/tts-runtime/ort/ort-wasm-simd-threaded.jsep.wasm'), true);
  assert.equal(isAllowedAppAssetPath('devenglish://app/../../src/main.cjs'), false);
  assert.equal(isAllowedAppAssetPath('devenglish://evil/index.html'), false);
  assert.equal(isTrustedAppDocument(pathToFileURL(path.join(__dirname, 'other.html')).href, appPath), false);
  assert.equal(isTrustedAppDocument('not a URL', appPath), false);
});

test('TTS endpoint permits only loopback HTTP and bounded string inputs', () => {
  assert.equal(validateTtsSettings({ endpoint: 'http://127.0.0.1:8880/v1/audio/speech', text: 'hello' }).model, 'kokoro');
  assert.equal(validateTtsSettings({ endpoint: 'http://[::1]:8880/speech', text: 'hello' }).voice, 'af_heart');
  assert.throws(() => validateTtsSettings({ endpoint: 'https://127.0.0.1/speech', text: 'hello' }));
  assert.throws(() => validateTtsSettings({ endpoint: 'http://127.0.0.1.attacker.test/speech', text: 'hello' }));
  assert.throws(() => validateTtsSettings({ endpoint: 'http://user:pass@localhost/speech', text: 'hello' }));
  assert.throws(() => validateTtsSettings({ endpoint: 'http://localhost/speech', text: 'x'.repeat(801) }));
  assert.throws(() => validateTtsSettings({ endpoint: 'http://localhost/speech', text: 'hello', model: 'x'.repeat(101) }));
  assert.throws(() => validateTtsSettings([]));
});

test('local TTS response types are restricted to audio formats', () => {
  assert.equal(allowedAudioType('audio/mpeg; charset=binary'), 'audio/mpeg');
  assert.equal(allowedAudioType('audio/ogg'), 'audio/ogg');
  assert.equal(allowedAudioType('text/html'), null);
  assert.equal(allowedAudioType('image/svg+xml'), null);
  assert.equal(allowedAudioType(''), null);
});

test('Electron main process keeps redirects, windows and renderer IPC constrained', () => {
  const main = fs.readFileSync(path.resolve(__dirname, '..', 'src', 'main.cjs'), 'utf8');
  assert.match(main, /setWindowOpenHandler\(\(\) => \(\{ action: 'deny' \}\)\)/);
  assert.match(main, /will-navigate/);
  assert.match(main, /will-redirect/);
  assert.match(main, /event\.senderFrame !== event\.sender\.mainFrame/);
  assert.match(main, /redirect: 'error'/);
  assert.match(main, /protocol\.handle\('devenglish'/);
  assert.match(main, /corsEnabled: true/);
  assert.match(main, /'\.mjs': 'text\/javascript; charset=utf-8'/);
  assert.match(main, /assertTrustedSender\(event\)/);
  assert.match(main, /piperModelStore\.load\(voiceId, kind/);
  assert.match(main, /contextIsolation: true/);
  assert.match(main, /nodeIntegration: false/);
  assert.match(main, /sandbox: true/);
  assert.match(main, /webSecurity: true/);
});

test('Content Security Policy denies remote connections, frames, plugins and inline scripts', () => {
  const html = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');
  const csp = html.match(/Content-Security-Policy" content="([^"]+)"/i)?.[1] || '';
  assert.match(csp, /script-src 'self' blob: 'wasm-unsafe-eval'/);
  assert.match(csp, /connect-src 'self'/);
  assert.match(csp, /worker-src 'self' blob:/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /frame-src 'none'/);
  assert.doesNotMatch(csp, /(?:^|[; ])'unsafe-eval'(?:[; ]|$)|https?:\/\/|localhost/);
});
