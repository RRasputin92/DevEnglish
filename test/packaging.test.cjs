const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const packageJson = require('../package.json');

test('Electron package explicitly includes generated Piper and ONNX runtime assets', () => {
  const files = packageJson.build.files;
  assert.ok(Array.isArray(files), 'electron-builder build.files must be configured');
  assert.equal(packageJson.overrides.plist, '5.0.1');
  assert.equal(packageJson.overrides.minimatch, '11.0.22');
  assert.equal(packageJson.overrides.semver, '7.8.6');
  assert.equal(packageJson.devDependencies['electron-builder'], '26.18.1');
  assert.equal(packageJson.build.updateManifest, undefined);
  assert.ok(files.includes('assets/tts-runtime/**/*'));
  assert.ok(files.includes('src/**/*'));
  const prepareScript = fs.readFileSync(path.resolve(__dirname, '..', 'scripts', 'prepare-tts.mjs'), 'utf8');
  assert.match(prepareScript, /ort-wasm-simd-threaded\.jsep\.mjs/);
  assert.match(prepareScript, /ort-wasm-simd-threaded\.jsep\.wasm/);
});

test('release write permissions are isolated to the tag-only publish job', () => {
  const workflow = fs.readFileSync(path.resolve(__dirname, '..', '.github', 'workflows', 'windows-installer.yml'), 'utf8');
  assert.match(workflow, /^permissions: \{\}$/m);
  assert.match(workflow, /windows-installer:[\s\S]*?permissions:\n      contents: read/);
  assert.match(workflow, /name: Audit dependencies\n        run: npm audit --audit-level=high/);
  assert.match(workflow, /publish-release:\n    if: startsWith\(github\.ref, 'refs\/tags\/v'\)[\s\S]*?permissions:\n      actions: read\n      contents: write/);
  assert.match(workflow, /gh release upload --repo "\$GH_REPO"/);
  assert.match(workflow, /GH_REPO: \$\{\{ github\.repository \}\}/);
  assert.equal((workflow.match(/^\s+contents: write$/gm) || []).length, 1);
});
