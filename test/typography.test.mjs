import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('font tokens use the root layout’s faces and keep a fallback in standalone previews', () => {
  const layout = read('app/layout.tsx');
  const defined = new Set(Array.from(layout.matchAll(/variable:\s*['"](--font-[\w-]+)['"]/g), ([, name]) => name));
  const faces = new Map([
    ['--font-ui', 'Zen Kaku Gothic New'],
    ['--font-display', 'Shippori Mincho'],
    ['--font-mono', 'JetBrains Mono'],
  ]);
  assert.deepEqual(defined, new Set(faces.keys()));

  for (const path of ['app/globals.css', 'tailwind.config.ts']) {
    const references = Array.from(read(path).matchAll(/var\(\s*(--font-[\w-]+)\s*(?:,\s*([^)]*))?\)/g));
    assert.ok(references.length > 0, `${path} should use the shared type system`);
    for (const [, token, fallback] of references) {
      assert.ok(defined.has(token), `${path} uses undefined token ${token}`);
      assert.equal(fallback?.trim(), `"${faces.get(token)}"`, `${path} should preserve the fallback for ${token}`);
    }
  }
});
