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

const releases = 'https://github.com/Implexa-Inc/implexa-releases/releases';
const asset = (name: string) => ({ name });
const release = (assets: ReturnType<typeof asset>[]) => ({
  tag_name: 'v0.4.267', draft: false, prerelease: false, assets,
});

test('a public Mac link works before and after the installer filename changes', async t => {
  const cases = [
    { data: release([asset('Implexa-universal.dmg')]), path: '/download/v0.4.267/Implexa-universal.dmg' },
    { data: release([asset('Implexa-universal.dmg'), asset('Tukido-universal.dmg')]), path: '/download/v0.4.267/Tukido-universal.dmg' },
    { data: release([asset('Tukido-universal.zip')]), path: '/tag/v0.4.267' },
    { data: { ...release([asset('Tukido-universal.dmg')]), tag_name: 'https://other.example/' }, path: '/latest' },
    { data: { ...release([asset('Tukido-universal.dmg')]), draft: true }, path: '/latest' },
  ];
  let data: unknown;
  let available = true;
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    assert.equal(url, 'https://api.github.com/repos/Implexa-Inc/implexa-releases/releases/latest');
    if (!available) throw Error('down');
    return Response.json(data);
  });
  for (const entry of cases) {
    data = entry.data;
    const response = await GET();
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('location'), releases + entry.path);
  }
  available = false;
  assert.equal((await GET()).headers.get('location'), releases + '/latest');
});
