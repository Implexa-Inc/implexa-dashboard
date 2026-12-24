#!/usr/bin/env node
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const page = 'app/(dashboard)/runs/[id]/page.tsx';
const component = 'app/(dashboard)/_components/checkpointed-continuation-history.tsx';
const suite = 'lib/checkpointed-continuation-history-ui.test.ts';
const sources = [page, component, suite, 'lib/review-preview.ts', 'lib/playbook-github-issue-title.ts',
  'lib/run-recovery-presentation.ts', 'lib/run-state.ts', 'test-fixtures/generated/retained-owner-preview.json'];
const card = readFileSync(join(root, page), 'utf8').match(/<CheckpointedContinuationHistoryCard\b[^>]*\/>/)?.[0];
const mutations = [
  ['unavailable becomes empty', component, 'Continuation history could not be checked', ''],
  ['continuation is mislabeled Needs You', component, 'do not need your input', 'Needs You'],
  ['attempt state is overstated as verified reuse', component, 'Continuation process started', 'Verified and reused'],
  ['ended process state is hidden', component, 'Continuation process ended', 'Continuation process started'],
  ['pre-start exit is mislabeled reuse refusal', component, 'Continuation ended before process start', 'Reuse refused'],
  ['pending materialization is overstated', component, 'Preserved-file verification pending', 'Preserved files verified'],
  ['checkpoint identity is hidden', component, 'checkpoint {short(item.checkpointId)}', 'checkpoint hidden'],
  ['materialization receipt identity is hidden', component,
    'materialization {short(item.materializationDigest)}', 'materialization hidden'],
  ['run page omits history', page, card, ''],
  ['wrong run owns recovery', page, 'history={checkpointedContinuations} runId={r.id}', 'history={checkpointedContinuations} runId={null}'],
  ['retained Preview is hidden', page, 'stagePreview = parseStagePreviewRead(response, r.id);', ''],
];
const dir = mkdtempSync(join(tmpdir(), 'implexa-continuation-history-'));
const run = () => spawnSync(process.execPath, ['--test', '--test-reporter=tap', join(dir, suite)], { cwd: dir, encoding: 'utf8' });
let killed = 0;
try {
  for (const copied of sources) {
    const target = join(dir, copied);
    mkdirSync(dirname(target), { recursive: true });
    cpSync(join(root, copied), target);
  }
  // Run the same isolated copy first. A missing import is not a killed mutant.
  const baseline = run();
  if (baseline.status !== 0 || !/^# pass [1-9]/m.test(baseline.stdout)) {
    throw new Error(`Broken baseline: ${baseline.stdout}\n${baseline.stderr}`);
  }
  for (const [name, file, from, to] of mutations) {
    const target = join(dir, file);
    const source = readFileSync(target, 'utf8');
    if (!from || source.split(from).length - 1 !== 1) throw new Error(`${name}: unique seam required`);
    writeFileSync(target, source.replace(from, to));
    const result = run();
    writeFileSync(target, source);
    if (result.status === 0) throw new Error(`SURVIVED: ${name}`);
    if (!result.stdout?.includes('ERR_ASSERTION')) {
      throw new Error(`${name}: expected an assertion failure, got ${result.stdout}\n${result.stderr}`);
    }
    console.log(`KILLED: ${name}`);
    killed += 1;
  }
} finally { rmSync(dir, { recursive: true, force: true }); }
console.log(`${killed}/${mutations.length} continuation-history mutants killed`);
