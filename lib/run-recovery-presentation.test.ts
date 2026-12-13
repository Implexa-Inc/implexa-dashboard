import test from 'node:test';
import assert from 'node:assert/strict';
import { closeReasonMessage, recoveredArtifactHeadline, recoveredResultWarning, runProblemHeadline, stoppedRunMessage, suppressDuplicateRetry, workCaptureBlocker } from './run-recovery-presentation.ts';
import { deriveRunState, shouldShowRunProblem, type RunRow } from './run-state.ts';

test('an interrupted revision with a completed lifecycle projection still needs attention', () => {
  const row: RunRow = {
    id: 'revision',
    skill_slug: 'brief',
    status: 'partial',
    run_state: 'completed',
    ran_at: '2026-12-01T02:16:50Z',
    run_close_reason: 'consequential_state_uncertain',
  };
  const info = deriveRunState(row);
  assert.equal(info.label, 'Needs attention');
  assert.equal(shouldShowRunProblem(info, closeReasonMessage(row.run_close_reason)), true);
  assert.equal(deriveRunState({ ...row, run_close_reason: 'owner_verified_export' }).state, 'completed');
});

test('a failed run with a validated final output leads with the artifact, not a contradictory failure conclusion', () => {
  const input = { hasValidatedFinalOutput: true, runState: 'failed', hasDeterministicContinuation: false };
  assert.match(recoveredArtifactHeadline(input)!, /validated final output/i);
  assert.match(runProblemHeadline(input, true), /verified result is available/i);
  assert.equal(suppressDuplicateRetry(input), true);
});

test('a deterministic continuation is surfaced without claiming a final artifact exists', () => {
  const input = { hasValidatedFinalOutput: false, runState: 'failed', hasDeterministicContinuation: true };
  assert.equal(recoveredArtifactHeadline(input), null);
  assert.match(runProblemHeadline(input, true), /verified recovery path/i);
  assert.equal(suppressDuplicateRetry(input), true);
});

test('an ordinary failure keeps the ordinary failure conclusion and retry', () => {
  const input = { hasValidatedFinalOutput: false, runState: 'failed', hasDeterministicContinuation: false };
  assert.equal(runProblemHeadline(input, true), 'This run did not finish');
  assert.equal(suppressDuplicateRetry(input), false);
});

test('only an identified coaching check failure gets coaching copy', () => {
  assert.equal(closeReasonMessage('manager_prelaunch_evidence_unavailable'),
    'Tukido could not finish checking this agent’s coaching. Work did not start.');
  assert.equal(closeReasonMessage('input_authority_never_issued'), null);
});

test('the stopped summary favors known close reasons and does not copy arbitrary trace text', () => {
  const steps = [{index:1,status:'done' as const},{index:2,status:'pending' as const}];
  const input = {steps, note:'Private technical details'};
  assert.equal(stoppedRunMessage({...input, explanation:null}), 'This run stopped before step 2 of 2.');
  assert.equal(stoppedRunMessage({...input, explanation:'The executor reached its time limit.'}), 'The executor reached its time limit.');
  assert.equal(stoppedRunMessage({steps:steps.slice(1), explanation:null}), null);
});

test('Work capture explains a verified blocker without repeating the recorded diagnostic', () => {
  const steps = [{index:1,status:'done' as const},{index:2,status:'failed' as const}];
  const explanation = closeReasonMessage('exit_code_nonzero');
  const note = 'work_capture_target_unverified: private page details and identifier';
  const summary = stoppedRunMessage({steps, explanation, note});
  assert.match(summary!, /^This run stopped at step 2 of 2\. Tukido couldn’t verify the selected Work delivery/);
  assert.doesNotMatch(summary!, /private page details|work_capture_target_unverified/);
  assert.equal(workCaptureBlocker(note)?.openSetup, true);
  assert.equal(workCaptureBlocker('work_capture_page_not_approved: unrelated page')?.openSetup, undefined);
  assert.equal(workCaptureBlocker('work_capture_unrecognized: untrusted trace'), null);
  assert.match(stoppedRunMessage({steps, explanation:null, note:'local_tool_failed: the previously healthy managed Tukido browser stopped responding to click, navigation and snapshot. Old trace.'})!, /Studio signed in, then couldn’t open an approved capture screen/);
});

test('recovered result warnings use recorded interruption details across recovery types', () => {
  const steps = [
    {index: 1, status: 'done', label: 'Editing'},
    {index: 2, status: 'failed', label: 'Delivery check'},
    {index: 3, status: 'running', label: 'Publishing'},
  ] as const;
  assert.match(recoveredResultWarning('owner_verified_export', [...steps])!, /reported a failure at “Delivery check/);
  assert.match(recoveredResultWarning('user_finalized_recovered', [steps[2]])!, /still working on “Publishing/);
  assert.equal(recoveredResultWarning('user_finalized_brokered_recovered_artifact', [steps[0]]),
    'The run did not complete its normal delivery. The saved output was recovered.');
  assert.equal(recoveredResultWarning('brokered_input_settlement_verified', [...steps]), null);
});
