import { mkdir, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.join(root, 'assets', 'tts-runtime');
const ortOutput = path.join(output, 'ort');
const ortSource = path.join(root, 'node_modules', 'onnxruntime-web', 'dist');
const piperSource = path.join(root, 'node_modules', '@diffusionstudio', 'piper-wasm', 'build');

await mkdir(ortOutput, { recursive: true });
await build({
  entryPoints: [path.join(root, 'src', 'tts-engine-entry.js')],
  outfile: path.join(output, 'piper-engine.js'),
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['chrome120'],
  legalComments: 'inline',
  minify: true
});

for (const file of [
  'ort-wasm-simd-threaded.mjs',
  'ort-wasm-simd-threaded.wasm',
  'ort-wasm-simd-threaded.jsep.mjs',
  'ort-wasm-simd-threaded.jsep.wasm'
]) {
  await copyFile(path.join(ortSource, file), path.join(ortOutput, file));
}
for (const file of ['piper_phonemize.js', 'piper_phonemize.data', 'piper_phonemize.wasm']) {
  await copyFile(path.join(piperSource, file), path.join(output, file));
}
console.log('Piper engine and local WASM runtime prepared. Voice models are downloaded only when requested.');
