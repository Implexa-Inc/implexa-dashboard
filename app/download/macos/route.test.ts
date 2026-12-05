import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { buildSync } from 'esbuild';

const require = createRequire(import.meta.url);
const bundle = buildSync({ entryPoints: [new URL('./route.ts', import.meta.url).pathname],
  bundle: true, platform: 'node', format: 'cjs', write: false }).outputFiles[0].text;
const module = { exports: {} as { GET: () => Promise<Response> } };
new Function('require', 'module', 'exports', bundle)(require, module, module.exports);
const { GET } = module.exports;

test('the public Mac download goes directly to the latest Tukido installer', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', () => { throw new Error('unexpected API lookup'); });
  const response = await GET();
  assert.equal(response.status, 302);
  assert.equal(response.headers.get('location'),
    'https://github.com/Implexa-Inc/implexa-releases/releases/latest/download/Tukido-universal.dmg');
  assert.equal(fetch.mock.callCount(), 0);
});
