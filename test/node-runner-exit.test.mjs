import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, copyFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

test('a test process that exits after a pass must still fail the full runner', t => {
  const dir = mkdtempSync(join(tmpdir(), 'tukido-runner-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'scripts'));
  const runner = join(dir, 'scripts/run-tests.mjs');
  copyFileSync('scripts/run-tests.mjs', runner);
  writeFileSync(join(dir, 'partial.test.mjs'), `
    import test from 'node:test';
    test('reported first', () => {});
    test('crashes later', () => { process.exitCode = 7; });
  `);
  const result = spawnSync(process.execPath, [runner], { cwd: dir, encoding: 'utf8',
    env: { PATH: process.env.PATH }, timeout: 15000 });
  assert.ifError(result.error);
  assert.match(result.stdout, /reported first/);
  assert.equal(result.status, 1, result.stdout);
});
