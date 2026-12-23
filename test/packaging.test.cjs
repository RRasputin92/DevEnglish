const test = require('node:test');
const assert = require('node:assert/strict');
const packageJson = require('../package.json');

test('Electron package explicitly includes generated Piper and ONNX runtime assets', () => {
  const files = packageJson.build.fileOptions?.files;
  assert.ok(Array.isArray(files), 'electron-builder build.fileOptions.files must be configured');
  assert.ok(files.includes('assets/tts-runtime/**/*'));
  assert.ok(files.includes('src/**/*'));
});
