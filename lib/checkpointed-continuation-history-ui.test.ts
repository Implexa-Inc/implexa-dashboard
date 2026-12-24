import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';
import vm from 'node:vm';
import { parseStagePreviewRead } from './review-preview.ts';
import { parsePlaybookGithubIssueTitle } from './playbook-github-issue-title.ts';
import { planningTimeoutIncident } from './run-recovery-presentation.ts';

const component = fs.readFileSync(path.join(process.cwd(), 'app/(dashboard)/_components/checkpointed-continuation-history.tsx'), 'utf8');
const page = fs.readFileSync(path.join(process.cwd(), 'app/(dashboard)/runs/[id]/page.tsx'), 'utf8');

test('run page renders exact continuation identity and stage history', () => {
  for (const field of ['checkpointId', 'requestId', 'sourceAttemptId', 'continuationAttemptId', 'sourceFence',
    'continuationFence', 'continuationNumber', 'lastCompletedStage', 'nextStage',
    'materializationState', 'attemptLifecycleState', 'materializationDigest', 'attemptExitClassification']) {
    assert.match(component, new RegExp(field));
  }
  assert.match(page, /checkpointedContinuations/);
  const card = page.match(/<CheckpointedContinuationHistoryCard\b[^>]*\/>/)?.[0];
  assert.ok(card, 'render the history card on the run page');
  assert.match(card, /\bhistory=\{checkpointedContinuations\}/);
  assert.match(card, /\brunId=\{r\.id\}/);
  assert.match(card, /\bplanningStageIndex=\{planningIncident\?\.checkpointRecorded \? planningIncident\.planningStageIndex : null\}/);
  assert.match(card, /\bactionInChat=\{showAskTukido \? planningRecovery\?\.intentId : null\}/);
  assert.match(component, /short\(item\.checkpointId\)/);
});

test('unavailable history is visible and a legitimate continuation is not Needs You', () => {
  assert.match(component, /Continuation history could not be checked/);
  assert.match(component, /do not need your input/);
  assert.doesNotMatch(component, /Needs You/);
  assert.match(page, /unavailable is rendered honestly/);
});

test('UI distinguishes durable materialization proof from neutral attempt lifecycle', () => {
  assert.match(component, /Preserved files verified/);
  assert.match(component, /Preserved-file verification refused/);
  assert.match(component, /Preserved-file verification pending/);
  assert.match(component, /materialization \{short\(item\.materializationDigest\)\}/);
  assert.match(component, /Continuation process started/);
  assert.match(component, /Continuation process ended/);
  assert.match(component, /Continuation ended before process start/);
  assert.match(component, /durable attempt state/);
  assert.match(component, /Desktop verifies preserved files locally/);
  assert.doesNotMatch(component, /Verified and reused|Reuse refused|Verifying preserved work/);
});

test('the existing run-detail read exposes retained Preview without an approval hold or another request', async () => {
  const read = page.indexOf('const response = await callBackend(`/api/v2/runs/');
  const start = page.lastIndexOf('  let checkpointedContinuations:', read);
  const end = page.indexOf('  // 0139 is additive.', read);
  assert.ok(start > 0 && read > start && end > read);
  // Exercise the page's own unavailable defaults and the whole typed read block.
  const readRun = stripTypeScriptTypes(`(async () => {
    'use strict';
    ${page.slice(start, end)}
    return {stagePreview, checkpointedContinuations};
  })()`);
  // Backend da559fbda2ea2de51a7b170204b11b577dd9426e, GET /runs/:id with
  // visualReceiptFixture, previewOwnerSummary and getCheckpointedContinuationHistory.
  const response = JSON.parse(fs.readFileSync(new URL('../test-fixtures/generated/retained-owner-preview.json', import.meta.url), 'utf8'));
  const runId = response.run.id;
  assert.equal(response.run.stagePreview.ownerHoldReady, false);
  assert.equal(response.run.checkpointedContinuations.items[0].kind, 'owner_compose_revision');
  for (const unavailable of [false, true]) {
    const calls: unknown[] = [];
    const result = await vm.runInNewContext(readRun, {
      r: {id: runId, run_state: response.run.runState}, session: {access_token: 'synthetic-owner-session'},
      parseStagePreviewRead, parsePlaybookGithubIssueTitle, planningTimeoutIncident,
      callBackend: async (url: string, options: {jwt: string}) => {
        calls.push([url, options.jwt]);
        if (unavailable) throw Error('synthetic transport failure');
        return response;
      },
    });
    assert.deepEqual(calls, [[`/api/v2/runs/${runId}?continuationMedia=1&reviewActivity=1`, 'synthetic-owner-session']]);
    assert.equal(result.stagePreview.state, unavailable ? 'unavailable' : 'ready');
    if (unavailable) {
      assert.equal(result.checkpointedContinuations.status, 'unavailable');
      assert.equal(result.checkpointedContinuations.reason, 'continuation_history_unavailable');
    } else {
      assert.deepEqual(result.stagePreview.summary, response.run.stagePreview);
      assert.deepEqual(result.checkpointedContinuations, response.run.checkpointedContinuations);
    }
  }
});
