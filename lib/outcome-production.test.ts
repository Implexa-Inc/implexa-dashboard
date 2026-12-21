import test from 'node:test';
import assert from 'node:assert/strict';
import queue from './test/fixtures/confirmed-work-queue.json' with { type: 'json' };
import { runWithSpecialists } from './agent-specialists.ts';
import fixture from '../test-fixtures/generated/outcome-orchestration.json' with { type: 'json' };
import {
  canStartPlan, parsePlanResponse, parseProductionListResponse, parseProductionResponse,
  parseReceiptResponse, shouldPollProduction, startOutcomePlan, suggestOutcomeInputType,
} from './outcome-production.ts';

const PRODUCTION_ID = '00000040-0000-4000-8000-000000000040';
const WORKFLOW_ID = '11111111-1111-4111-8111-111111111111';
const VERSION_ID = '22222222-2222-4222-8222-222222222222';
const ARTIFACT_ID = '77777777-7777-4777-8777-777777777777';
const INPUT_SESSION_ID = '88888888-8888-4888-8888-888888888888';
const DIGEST = 'a'.repeat(64);
const intent = {
  goal: 'Produce a final master from the attached editable project.', quality: 'balanced', deadline_at: null,
  max_budget_credits: 100,
  consequential_action_ceiling: { max_provider_calls: 0, max_spend_minor: 0, currency: 'USD' },
  input_references: [{ kind: 'artifact', id: ARTIFACT_ID, digest: DIGEST, description: 'project.zip', input_type: 'project_bundle', input_session_id: INPUT_SESSION_ID }],
};
const plan = {
  digest: DIGEST, contract_version: 'outcome-production-plan.v1', scorer_version: 'outcome-scorer-v1',
  weight_set_digest: 'b'.repeat(64), intent_digest: 'c'.repeat(64), quality: 'balanced', deadline_at: null,
  nodes: [{ ordinal: 0, role: 'produce_outcome', workflow_id: WORKFLOW_ID, workflow_version_id: VERSION_ID, slug: 'final-video-compositor', budget_credits: 100, max_duration_ms: 3600000, max_retries: 1, max_invocations: 1000 }],
  budget: { max_budget_credits: 100, allocations: [{ ordinal: 0, budget_credits: 100 }] },
  unresolved_missing_assets: [],
  stop_conditions: { max_nodes: 2, sequential_only: true, on_child_failure: 'stop_with_typed_failure', on_budget_exhausted: 'stop_with_typed_failure', on_cancel: 'release_and_cancel_children' },
};

test('prepare plan preserves Backend production and digest identities', () => {
  const outcome = parsePlanResponse({ ok: true, kind: 'plan', productionId: PRODUCTION_ID, intent, plan });
  assert.ok(outcome && outcome.kind === 'plan');
  assert.equal(outcome.productionId, PRODUCTION_ID);
  assert.equal(outcome.plan.digest, DIGEST);
  assert.equal(outcome.plan.nodes[0].slug, 'final-video-compositor');
  assert.equal(canStartPlan(outcome.plan), true);
});

test('clarification, no-match, and existing no-eligible outcomes are distinct', () => {
  const clarification = parsePlanResponse({ ok: true, kind: 'clarification_required', clarification: { question: 'Which outcome?', choices: [{ taskKey: 'video', label: 'Final video', outputTypes: ['video'] }] } });
  assert.ok(clarification && clarification.kind === 'clarification_required');
  assert.equal(clarification.clarification.choices[0].taskKey, 'video');
  assert.equal('recommended' in clarification.clarification, false);

  const noMatch = parsePlanResponse({ ok: true, kind: 'no_match', reason: 'unsupported_goal', message: 'No outcome type matched.' });
  assert.ok(noMatch && noMatch.kind === 'no_match');

  const needsInput = parsePlanResponse({ ok: true, kind: 'needs_input', taskKey: 'video.final_master', question: 'Add the project bundle.', missingInputTypes: ['project_bundle'] });
  assert.ok(needsInput && needsInput.kind === 'needs_input');
  assert.deepEqual(needsInput.missingInputTypes, ['project_bundle']);

  const old = fixture.responses.prepare.no_eligible.noEligible;
  const noEligible = parsePlanResponse({ ok: true, kind: 'no_eligible', ...old });
  assert.ok(noEligible && noEligible.kind === 'no_eligible');
});

test('prepare responses fail closed on identity and nested-plan drift', () => {
  assert.equal(parsePlanResponse(null), null);
  assert.equal(parsePlanResponse({ ok: true, kind: 'surprise' }), null);
  assert.equal(parsePlanResponse({ ok: true, kind: 'plan', productionId: 'browser-id', intent, plan }), null);
  assert.equal(parsePlanResponse({ ok: true, kind: 'plan', productionId: PRODUCTION_ID, intent, plan: { ...plan, digest: 'short' } }), null);
  assert.equal(parsePlanResponse({ ok: true, kind: 'plan', productionId: PRODUCTION_ID, intent: { ...intent, consequential_action_ceiling: { ...intent.consequential_action_ceiling, currency: 'EUR' } }, plan }), null);
  assert.equal(parsePlanResponse({ ok: true, kind: 'clarification_required', clarification: { question: 'Which?', choices: [] } }), null);
});

test('a plan with an unresolved asset is inspectable but not startable', () => {
  const outcome = parsePlanResponse({ ok: true, kind: 'plan', productionId: PRODUCTION_ID, intent, plan: { ...plan, unresolved_missing_assets: [{ kind: 'video', description: 'Presenter video' }] } });
  assert.ok(outcome && outcome.kind === 'plan');
  assert.equal(canStartPlan(outcome.plan), false);
});

test('input type suggestions are deterministic and correction vocabulary is bounded', () => {
  assert.equal(suggestOutcomeInputType('project-bundle.zip', 'application/octet-stream'), 'project_bundle');
  assert.equal(suggestOutcomeInputType('talk.MOV', 'application/octet-stream'), 'presenter_video');
  assert.equal(suggestOutcomeInputType('photo.bin', 'image/png'), 'image');
  assert.equal(suggestOutcomeInputType('brief.pdf', 'application/pdf'), 'document');
});

test('existing production, list, and receipt readers remain fail closed', () => {
  const running = parseProductionResponse(fixture.responses.statusRunning);
  assert.ok(running && running.children.length === 2);
  assert.equal(shouldPollProduction(running), true);
  assert.equal(shouldPollProduction(parseProductionResponse(fixture.responses.statusCompleted)!), false);
  assert.ok(parseProductionListResponse(fixture.responses.list));
  assert.ok(parseReceiptResponse(fixture.responses.receiptSuccess));

  const driftedProduction = structuredClone(fixture.responses.statusRunning);
  delete (driftedProduction.production.children[0] as Record<string, unknown>).spentCredits;
  assert.equal(parseProductionResponse(driftedProduction), null);
  const driftedReceipt = structuredClone(fixture.responses.receiptSuccess);
  (driftedReceipt.receipt.outcome as Record<string, unknown>).type = 'great';
  assert.equal(parseReceiptResponse(driftedReceipt), null);
});

test('a four-agent plan requires all specialist versions and every distinct handoff', () => {
  const handoffs = ['map_clip', 'specialist_cut_paper_clip', 'specialist_blender_clip'].map((key, ordinal) => ({
    input_type: key, producer_version_id: `00000000-0000-4000-8000-00000000000${ordinal + 1}`,
    consumer_version_id: VERSION_ID,
  }));
  const fourAgentPlan = {
    ...plan, stop_conditions: { ...plan.stop_conditions, max_nodes: 11 },
    nodes: [...handoffs.map((handoff, ordinal) => ({ ...plan.nodes[0], ordinal, role: 'generate_asset',
      workflow_version_id: handoff.producer_version_id, budget_credits: 10 })),
      { ...plan.nodes[0], ordinal: 3, budget_credits: 70,
        inputs: handoffs.map((handoff, ordinal) => ({ kind: 'artifact_of_node', ordinal, expected_kind: handoff.input_type })) }],
    budget: { ...plan.budget, allocations: [10, 10, 10, 70].map((budget_credits, ordinal) => ({ ordinal, budget_credits })) },
  };
  const reply = { ok: true, kind: 'plan', productionId: PRODUCTION_ID,
    intent: { ...intent, specialist_handoffs: handoffs }, plan: fourAgentPlan };
  const parsed = parsePlanResponse(reply);
  assert.ok(parsed?.kind === 'plan' && canStartPlan(parsed.plan));
  fourAgentPlan.nodes[3].inputs?.pop();
  assert.equal(parsePlanResponse(reply), null);
});

for (const count of [5, 10]) {
  test(`a ${count}-specialist run starts only with the original direction and selected versions`, async t => {
    const versions = Array.from({ length: count }, (_, i) => `00000000-0000-4000-8000-00000000000${i}`);
    const handoffs = versions.map((id, i) => ({
      producer_version_id: id, consumer_version_id: VERSION_ID, input_type: i ? `specialist_${i}_clip` : 'map_clip',
    }));
    const nodes = [
      ...versions.map((id, ordinal) => ({ ...plan.nodes[0], ordinal, role: 'generate_asset', workflow_version_id: id, budget_credits: 30 / count })),
      { ...plan.nodes[0], ordinal: count, budget_credits: 70,
        inputs: handoffs.map((handoff, ordinal) => ({ kind: 'artifact_of_node', ordinal, expected_kind: handoff.input_type })) },
    ];
    const direction = 'Use Vox-style maps for every map scene. Keep the rest understated.';
    let returned: string | undefined;
    const calls: string[] = [];
    const saved: string[] = [];
    t.mock.method(globalThis, 'fetch', async (_url: string, request: RequestInit) => {
      const body = JSON.parse(String(request.body));
      calls.push(body.action);
      if (body.action === 'start') return Response.json({ ok: true, productionId: PRODUCTION_ID });
      assert.deepEqual(body.specialists.version_ids, versions);
      assert.deepEqual(body.consequential_action_ceiling, intent.consequential_action_ceiling);
      assert.equal(body.run_instructions, calls.length === 1 ? undefined : direction);
      return Response.json({ ok: true, kind: 'plan', productionId: PRODUCTION_ID,
        intent: { ...body, run_instructions: returned, specialist_handoffs: handoffs },
        plan: { ...plan, nodes, stop_conditions: { ...plan.stop_conditions, max_nodes: 11 },
          budget: { ...plan.budget, allocations: nodes.map(({ ordinal, budget_credits }) => ({ ordinal, budget_credits })) } },
      });
    });
    const run = (note: string) => runWithSpecialists({
      primaryVersionId: VERSION_ID, versions: [...versions].reverse(), name: 'Video Studio',
      inputKey: 'presenter_video', input: { artifactId: ARTIFACT_ID, sha256: DIGEST, displayName: 'source.mp4' },
      inputSessionId: INPUT_SESSION_ID, idempotencyKey: INPUT_SESSION_ID, note,
      rememberPlan: prepared => { saved.push(prepared.digest); },
    });
    assert.equal(await run('  '), PRODUCTION_ID);
    await assert.rejects(run(direction), /confirm your creative direction/);
    returned = 'Use every contribution.';
    await assert.rejects(run(direction), /confirm your creative direction/);
    assert.deepEqual(saved, [DIGEST]);
    returned = direction;
    assert.equal(await run('  ' + direction.replace('. ', '.\n  ')), PRODUCTION_ID);
    assert.deepEqual(calls, ['prepare', 'start', 'prepare', 'prepare', 'prepare', 'start']);
    assert.deepEqual(saved, [DIGEST, DIGEST]);
  });
}

// Synthetic Backend #1045 projections. scripts/brokered-outcome-document-choice.postgres.test.js
// (0762, named handoff) through createRunRequest + startProduction, a same-digest
// replay and a stale digest. Retry comes from recoverReviewContinuationRequest in
// review-continuation-recovery.test.js. No file details or grant tokens retained.
test('only a fresh confirmed Work start wakes Desktop, with no data or extra submission', async t => {
  const { productionId, expectedPlanDigest } = queue.input;
  const start = () => startOutcomePlan(productionId, expectedPlanDigest);
  const target = Object.assign(new EventTarget(), { Event });
  const events: Event[] = [];
  target.addEventListener('tukido-work-queued', event => events.push(event));
  Object.defineProperty(globalThis, 'window', { configurable: true, value: target });
  t.after(() => { Reflect.deleteProperty(globalThis, 'window'); });
  let response: Response;
  const send = t.mock.method(globalThis, 'fetch', async () => response);
  for (response of [
    Response.json(queue.refusal, { status: 422 }), Response.json(queue.refusal),
    Response.json(queue.started, { status: 503 }), Response.json(queue.replay),
    Response.json({ ...queue.started, production: { ...queue.started.production, id: queue.run.request.id } }),
    Response.json({ ...queue.started, production: { ...queue.started.production, status: 'failed' } }),
    new Response(''),
  ]) {
    await start();
    assert.equal(events.length, 0);
  }
  send.mock.mockImplementationOnce(async () => { throw new Error('offline'); });
  await assert.rejects(start(), /offline/);
  const before = send.mock.callCount();
  assert.equal(events.length, 0);
  response = Response.json(queue.started);
  assert.equal((await start()).confirmed, true);
  assert.equal(events.length, 1);
  assert.equal(events[0].constructor, Event);
  assert.equal('detail' in events[0], false);
  assert.equal(send.mock.callCount(), before + 1);
  // A missing or broken optional listener cannot undo the durable receipt.
  t.mock.method(target, 'dispatchEvent', () => { throw new Error('unavailable'); });
  response = Response.json(queue.started);
  assert.equal((await start()).confirmed, true);
});
