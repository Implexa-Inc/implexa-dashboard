// node --test "app/(dashboard)/_components/outcome-production-monitor.render.test.ts"
//
// The production monitor, rendered. The invariants under guard:
//   1. Parent first: the accountable production leads; child activity is an
//      expandable section beneath it — no child ever renders above the parent
//      and no "AI team" tableau exists.
//   2. Exactly ONE stop control, on the parent, only while the backend says
//      the production can still be cancelled, and always behind a confirm.
//   3. Blockers render as the backend's typed words in a status region.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { render, type Rendered } from '../../../lib/test/render.ts';
import { shouldPollProduction, type Production } from '../../../lib/outcome-production.ts';
import fixture from '../../../test-fixtures/generated/outcome-orchestration.json' with { type: 'json' };

function stubFetch(rendered: Rendered, reply: { status: number; body: unknown }) {
  const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
  (rendered.window as unknown as Record<string, unknown>).fetch = async (url: string, init: { body: string }) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return { ok: reply.status < 300, status: reply.status, json: async () => reply.body };
  };
  return calls;
}

test('the parent renders first, with budget, progress, and expandable child activity', async () => {
  const rendered = await render('outcome-production-monitor.tsx', { production: fixture.productions.running });
  try {
    const text = rendered.text();
    const parentAt = text.indexOf(fixture.productions.running.goal);
    const childAt = text.indexOf('Cinematic Shot Generator');
    assert.ok(parentAt >= 0 && childAt >= 0 && parentAt < childAt, 'the parent leads; children follow');

    assert.ok(rendered.queryByText(/1 of 2 steps complete/));
    assert.ok(rendered.queryByText(/spent/), 'spend renders verbatim from the backend budget');
    const details = rendered.document.querySelector('details');
    assert.ok(details, 'child activity is an expandable section');
    assert.ok(details!.querySelector('ol'), 'children live inside it');
    assert.ok(rendered.queryByText(/Activity \(2 steps\)/));
  } finally { rendered.cleanup(); }
});

test('one stop control, parent-scoped, confirm-gated, wired to the cancel action', async () => {
  const rendered = await render('outcome-production-monitor.tsx', { production: fixture.productions.running });
  try {
    const calls = stubFetch(rendered, { status: 200, body: { ok: true } });
    const stops = rendered.document.querySelectorAll('[aria-label="Stop this production"]');
    assert.equal(stops.length, 1, 'exactly one stop control — stopping is a parent decision');

    await rendered.click(stops[0]);
    const dialog = rendered.document.querySelector('[role="dialog"]');
    assert.ok(dialog, 'stop asks first');
    assert.equal(calls.length, 0, 'opening the confirm sends nothing');

    await rendered.click(rendered.getByText('Stop production'));
    assert.equal(calls.length, 1);
    assert.equal(calls[0].body.action, 'cancel');
    assert.equal(calls[0].body.productionId, fixture.productions.running.id);
  } finally { rendered.cleanup(); }
});

test('declining the confirm sends nothing', async () => {
  const rendered = await render('outcome-production-monitor.tsx', { production: fixture.productions.running });
  try {
    const calls = stubFetch(rendered, { status: 200, body: { ok: true } });
    await rendered.click(rendered.document.querySelector('[aria-label="Stop this production"]')!);
    await rendered.click(rendered.getByText('Keep running'));
    assert.equal(calls.length, 0);
    assert.equal(rendered.document.querySelector('[role="dialog"]'), null);
  } finally { rendered.cleanup(); }
});

test('a settled production offers no stop control at all', async () => {
  for (const state of ['succeeded', 'cancelled'] as const) {
    const rendered = await render('outcome-production-monitor.tsx', { production: fixture.productions[state] });
    try {
      assert.equal(rendered.document.querySelector('[aria-label="Stop this production"]'), null, state);
    } finally { rendered.cleanup(); }
  }
});

test('a failed production surfaces its typed blockers and is no longer cancellable', async () => {
  const rendered = await render('outcome-production-monitor.tsx', { production: fixture.productions.failed });
  try {
    const region = rendered.document.querySelector('[role="status"][aria-label="Production error"]');
    assert.ok(region, 'blockers are an explicit status region');
    assert.match(region!.textContent || '', /failed verification/i);
    assert.match(region!.textContent || '', /Production error/);
    assert.equal(rendered.queryByText('Waiting on you'), null);
    assert.equal(rendered.document.querySelector('[aria-label="Stop this production"]'), null);
  } finally { rendered.cleanup(); }
});

test('a partial production says its nodes settled and never asks the user to repair terminal work', async () => {
  const rendered = await render('outcome-production-monitor.tsx', { production: fixture.productions.partial });
  try {
    assert.ok(rendered.queryByText('Production error'));
    assert.ok(rendered.queryByText('2 of 2 steps settled'));
    assert.equal(rendered.queryByText('Waiting on you'), null);
    assert.equal(rendered.queryByText('2 of 2 steps complete'), null);
  } finally { rendered.cleanup(); }
});

test('an unsettled actionable blocker still says Waiting on you', async () => {
  const production = {
    ...fixture.productions.running,
    blockers: [{ reasonCode: 'input_required', detail: 'Choose a presenter video.' }],
  };
  const rendered = await render('outcome-production-monitor.tsx', { production });
  try {
    assert.ok(rendered.queryByText('Waiting on you'));
    assert.equal(rendered.queryByText('Production error'), null);
  } finally { rendered.cleanup(); }
});

test('unsettled work keeps re-reading itself; settled work does not', () => {
  // A monitor that never re-reads shows a snapshot that quietly becomes a lie:
  // the parent keeps claiming "Running · 1 of 2 steps · $19.00" while children
  // finish and real money moves.
  for (const key of ['running', 'ready'] as const) {
    assert.equal(shouldPollProduction(fixture.productions[key] as unknown as Production), true, key);
  }
  for (const key of ['succeeded', 'partial', 'cancelled', 'failed'] as const) {
    assert.equal(shouldPollProduction(fixture.productions[key] as unknown as Production), false, key);
  }
});

test('the unsettled monitor reads without driving the backend worker', () => {
  const source = readFileSync(new URL('./outcome-production-monitor.tsx', import.meta.url), 'utf8');
  assert.match(source, /setInterval\(\(\)\s*=>\s*router\.refresh\(\)/);
  assert.doesNotMatch(source, /action:\s*'reconcile'/);
});

test('the held run offers Coach and an automatic retry uses a distinct status', async () => {
  const base = fixture.productions.running;
  const held = await render('outcome-production-monitor.tsx', { production: {
    ...base, blockers: [{reasonCode:'work_training_required',detail:'Finish training in Coach.',agentSlug:'video-studio'}],
  }});
  try {
    assert.ok(held.queryByText('Needs you'));
    assert.ok(held.queryByText('Finish training in Coach.'));
    assert.equal(held.document.querySelector('a[href="/training/video-studio"]')?.textContent,'Open Coach');
  } finally { held.cleanup(); }
  const retry = await render('outcome-production-monitor.tsx', { production: {
    ...base, blockers: [{reasonCode:'work_reconciliation_retrying',detail:'Work will check again automatically.'}],
  }});
  try {
    assert.ok(retry.queryByText('Work will check again automatically.'));
    assert.equal(retry.queryByText('Needs you'),null);
  } finally { retry.cleanup(); }
});

test('a failed production renders its blockers and no stop control', async () => {
  const rendered = await render('outcome-production-monitor.tsx', { production: fixture.productions.failed });
  try {
    assert.ok(rendered.queryByText(/No deliverable completed/));
    assert.equal(rendered.document.querySelector('[aria-label="Stop this production"]'), null);
  } finally { rendered.cleanup(); }
});

test('an unconfirmable stop says so instead of pretending it landed', async () => {
  const rendered = await render('outcome-production-monitor.tsx', { production: fixture.productions.running });
  try {
    stubFetch(rendered, { status: 503, body: { ok: false, error: 'unreachable' } });
    await rendered.click(rendered.document.querySelector('[aria-label="Stop this production"]')!);
    await rendered.click(rendered.getByText('Stop production'));
    assert.match(rendered.text(), /couldn’t confirm the stop/);
  } finally { rendered.cleanup(); }
});

test('reopened plans start with the same immutable digest and no write on arrival', async () => {
  const ready = review.ready;
  const rendered=await render('outcome-production-monitor.tsx',{
    production:ready,savedPlan:{agents:['Editorial agent','Report agent'],missingInputs:[]},
  });
  try {
    const calls=stubFetch(rendered,{status:200,body:{ok:true,production:{id:ready.id}}});
    assert.ok(rendered.getByText('Editorial agent'));
    assert.match(rendered.text(), /Judge checks each step using your connected subscription.*Only work that passes goes to the next agent.*enable it in Setup.*Local corrections stay inside the approved step\. A review cannot authorize another purchase\./);
    assert.equal(calls.length,0);
    await rendered.click(rendered.getByText(/^Start saved plan$/));
    assert.deepEqual(calls,[{url:'/api/outcome-productions',body:{
      action:'start',productionId:ready.id,expected_plan_digest:ready.planDigest,
    }}]);
    assert.equal(rendered.calls.refresh,1);
    await rendered.rerender({
      production:ready,savedPlan:{agents:['Editorial agent','Report agent'],missingInputs:['presenter_video']},
    });
    assert.equal(rendered.queryByText(/^Start saved plan$/),null);
    assert.ok(rendered.getByText(/Needs presenter video before/));
  } finally {rendered.cleanup();}
});

test('choosing a document requires an explicit selection and posts its exact run, file and digest', async () => {
  const optionA = { artifactId: '3c1c0000-0000-4000-8000-000000000001', name: 'Opening A.md', sha256: 'a'.repeat(64) };
  const optionB = { artifactId: '3c1c0000-0000-4000-8000-000000000002', name: 'Opening B.md', sha256: 'b'.repeat(64) };
  const runId = '3c1c0000-0000-4000-8000-000000000003';
  const production = fixture.productions.running;
  const rendered = await render('outcome-production-monitor.tsx', {
    production, documentChoice: { runId, expiresAt: '2026-11-29T01:00:00Z', options: [optionA, optionB] },
  });
  try {
    const calls = stubFetch(rendered, { status: 200, body: { ok: true, documentChoiceRecorded: true } });
    assert.equal(rendered.queryByText('Use selected'),null);
    assert.deepEqual(calls, []);
    const optionBInput=rendered.document.querySelector<HTMLInputElement>(`input[value="${optionB.artifactId}"]`)!;
    assert.equal(optionBInput.checked,false);
    await rendered.click(optionBInput);
    const button = rendered.getByText('Use selected') as HTMLButtonElement;
    assert.equal(button.disabled, false);
    assert.equal(rendered.getByText('Open preview').getAttribute('href'),
      `/review/${runId}?artifact=${optionB.artifactId}`);
    await rendered.click(button);
    assert.deepEqual(calls, [{ url: '/api/outcome-productions', body: {
      action: 'choose_document', productionId: production.id, runId, artifactId: optionB.artifactId, sha256: optionB.sha256,
    } }]);
    assert.ok(rendered.getByText('Choice saved'));
  } finally { rendered.cleanup(); }
});

test('a late delivery links to the finished editor without offering a retry', async () => {
  const production = fixture.productions.partial;
  const lateVideoRunId = production.children[1].runId;
  const rendered = await render('outcome-production-monitor.tsx', { production, lateVideoRunId });
  try {
    assert.match(rendered.text(), /Partially delivered/);
    assert.equal(rendered.getByText('View finished video').getAttribute('href'), '/runs/' + lateVideoRunId);
    assert.doesNotMatch(rendered.text(), /Retry|Start again/);
  } finally { rendered.cleanup(); }
});

test('a storage hold explains automatic recovery without sending users to agent Setup', async () => {
  const production = { ...fixture.productions.running, blockers: [
    { reasonCode: 'work_storage_required', agentSlug: 'editor', detail: 'Free up disk space on that Mac.' },
  ] };
  const rendered = await render('outcome-production-monitor.tsx', { production });
  try {
    assert.match(rendered.text(), /Needs you/);
    assert.match(rendered.text(), /Free up disk space/);
    assert.doesNotMatch(rendered.text(), /Open Setup/);
  } finally { rendered.cleanup(); }
});

// Backend projectOutcomeProduction + projectProductionDetail over the producer's
// monitorPlan/monitorGrant, with a settled producer and an undispatched consumer.
import review from '../../../test-fixtures/generated/production-judge.json' with { type: 'json' };
import { parseProduction, productionHold } from '../../../lib/outcome-production.ts';

for (const [kind, label] of [
  ['pending', 'Waiting for Judge review'], ['review', 'Held for your review'],
  ['repair', 'Repair needed'], ['unavailable', 'Judge review unavailable'],
] as const) test('production remains open for ' + kind + ' with a direct link to the reviewed step', async t => {
  const blocker = review[kind];
  const production = parseProduction({ ...review.monitor, blockers: [blocker] });
  assert.ok(production);
  assert.ok(shouldPollProduction(production));
  const hold = productionHold(production);
  assert.equal(hold?.label, label);
  assert.equal(hold?.automatic, kind === 'pending');
  const r = await render('outcome-production-monitor.tsx', { production });
  t.after(r.cleanup);
  assert.ok(r.text().includes(label));
  assert.ok(r.text().includes(blocker.detail));
  assert.equal(r.document.querySelector('a')?.getAttribute('href'), '/runs/' + blocker.runId);
  assert.doesNotMatch(r.text(), /Completed|steps complete|Waiting on you|Needs you/);
  const list = await render('../work/_components/outcome-productions-list.tsx', {
    load: { status: 'ready', productions: [production] },
  });
  t.after(list.cleanup);
  assert.ok(list.text().includes(label));
  assert.ok(list.text().includes(blocker.detail));
  assert.doesNotMatch(list.text(), /Completed|1 running/);
});

test('a validated file can be held without claiming completion or dispatch', async t => {
  const reviewHold = productionHold(parseProduction(review.monitor)!)!.label;
  const node = await render('outcome-node-section.tsx', { node: review.node, reviewHold });
  t.after(node.cleanup);
  assert.ok(node.text().includes(reviewHold));
  assert.doesNotMatch(node.text(), /Completed/);
  const seam = await render('outcome-handoff-row.tsx', { handoff: review.handoff, reviewHold });
  t.after(seam.cleanup);
  assert.match(seam.text(), /digest verified.*Handoff on hold/);
  assert.doesNotMatch(seam.text(), /completed|handed to|dispatched/);
});

test('a malformed or contradictory hold cannot direct the user to another run', () => {
  for (const runId of ['invalid', review.monitor.id, review.monitor.children[1].requestId]) {
    assert.equal(parseProduction({ ...review.monitor, blockers: [{ ...review.pending, runId }] }), null);
  }
  assert.equal(parseProduction({ ...review.monitor, settled: true }), null);
  assert.equal(parseProduction({ ...review.monitor, reviewRequired: false }), null);
});
