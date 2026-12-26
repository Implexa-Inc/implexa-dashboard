import test from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../../../lib/test/render.ts';

const primaryVersionId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const matches = [{ versionId: primaryVersionId, name: 'Raw Video Studio', slot: 'Maps' }];
const map = { versionId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', agentId: 'map-agent', name: 'Map Story',
  slot: 'Maps', slotKey: 'map_clip', slug: 'map-story', connected: true, available: true };

test('the regular agent page Run action shows specialists in its docked form', async t => {
  const calls: unknown[] = [];
  const view = await render('agent-actions.tsx', {
    presentation: 'dock', runLabel: 'Run', slug: 'video-studio', name: 'Video Studio', isActive: true,
    workflowVersionId: primaryVersionId, inputContract: { version: 1, fields: [
      { key: 'presenter_video', label: 'Presenter video', kind: 'file', cardinality: 'one', required: true, order: 1 },
      { key: 'map_clip', label: 'Map clip', kind: 'file', cardinality: 'one', required: false, order: 2 },
    ] },
  }, { backend: path => path.includes('/agent-training/') ? {
    ok: true, contractVersion: 'owner-agent-training-preflight.v1', agentFamilyId: primaryVersionId,
    workflowVersionId: primaryVersionId, managerTrainingRequirements: {
      contractVersion: 'manager-reference-training-readiness.v1', scope: 'workflow_version_quality_references',
      workflowVersionId: primaryVersionId, classified: false, requiredPairs: [], fulfilledPairs: [],
      missingPairs: [], readiness: 'not_applicable', reason: null,
    },
  } : { schema: [], answers: {}, note: '', runInputDefaults: {} } });
  t.after(() => view.cleanup());
  (view.window as unknown as { fetch: typeof fetch }).fetch = async (url, request) => {
    if (url !== '/api/outcome-productions') return Response.json({ ok: true });
    calls.push(JSON.parse(String(request?.body)));
    return Response.json({ ok: true, options: [map] });
  };
  await view.click(view.getByText('Run'));
  assert.ok(view.getByText('Specialist agents'));
  assert.deepEqual(calls, [{ action: 'specialists', primaryVersionId }]);
  const choices = view.getByText('Specialist agents').parentElement!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
  assert.equal(choices.length, 1);
  assert.equal(choices[0].checked, false);
  const ordinary = 'textarea[aria-label="Instructions for this run"]';
  assert.ok(view.document.querySelector(ordinary));
  await view.act(() => choices[0].click());
  assert.equal(view.document.querySelector(ordinary), null);
  assert.match(view.text(), /Use all selected specialists/);
  const field = view.document.querySelector<HTMLTextAreaElement>('textarea[placeholder*="Use all selected specialists"]')!;
  const direction = 'Use Vox-style maps for every map scene. Keep the rest understated.';
  await view.act(() => {
    Object.getOwnPropertyDescriptor(view.window.HTMLTextAreaElement.prototype, 'value')!.set!.call(field, direction);
    field.dispatchEvent(new view.window.Event('input', { bubbles: true }));
  });
  assert.equal(field.value, direction);
  assert.equal(view.document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Standing instructions for every run"]')!.value, '');
  await view.act(() => choices[0].click());
  assert.equal(view.document.querySelector<HTMLTextAreaElement>(ordinary)!.value, direction);
  assert.equal(view.document.querySelector('textarea[placeholder*="Use all selected specialists"]'), null);
  assert.equal(calls.length, 1);
});

test('connecting a specialist uses one explicit action and confirms the connection', async t => {
  const view = await render('specialist-agents.tsx', {
    matches, specialistId: map.agentId, installed: true,
  }, { exportName: 'MarketplaceSpecialistConnections' });
  t.after(() => view.cleanup());
  const calls: unknown[] = [];
  (view.window as unknown as { fetch: typeof fetch }).fetch = async (_url, request) => {
    calls.push(JSON.parse(String(request?.body)));
    return Response.json({ ok: true });
  };
  await view.click(view.getByText('Add to agent'));
  assert.deepEqual(calls, [{ action: 'connect_specialist', primaryVersionId, specialistId: map.agentId, connected: true }]);
  assert.ok(view.getByText('Connected. Choose it when you start a run.'));
});

test('a saved connection starts unchecked and the run choice is separate from connection management', async t => {
  const selections: string[][] = [];
  const view = await render('specialist-agents.tsx', {
    primaryVersionId, options: [map], selected: [], disabled: false,
    onSelect: (ids: string[]) => selections.push(Array.from(ids)),
    onChangeConnection: () => assert.fail('a run selection should not edit the connection'),
  }, { exportName: 'RunSpecialists' });
  t.after(() => view.cleanup());
  const input = view.document.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
  assert.equal(input.checked, false);
  assert.equal(view.document.querySelector('details')?.open, false);
  assert.equal(view.getByText('Find specialists').getAttribute('href'), `/workflows?tab=rent&for=${primaryVersionId}`);
  await view.act(() => input.click());
  assert.deepEqual(selections, [[map.versionId]]);
});

test('several different contributions can be selected while duplicate inputs are disabled', async t => {
  const motion = { ...map, versionId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', agentId: 'motion-agent',
    name: 'Blender', slot: '3D clip', slotKey: 'specialist_blender_clip', slug: 'blender' };
  const alternateMap = { ...map, versionId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', agentId: 'map-agent-2',
    name: 'Another map' };
  const selections: string[][] = [];
  const view = await render('specialist-agents.tsx', {
    primaryVersionId, options: [map, alternateMap, motion], selected: [map.versionId], disabled: false,
    onSelect: (ids: string[]) => selections.push(Array.from(ids)),
  }, { exportName: 'RunSpecialists' });
  t.after(() => view.cleanup());
  const [chosen, blocked, available] = view.document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
  assert.equal(chosen.checked, true);
  assert.equal(blocked.disabled, true);
  assert.equal(available.disabled, false);
  await view.act(() => available.click());
  assert.deepEqual(selections, [[map.versionId, motion.versionId]]);
});

// Backend's real listSpecialists handler with both versions connected in
// its chapter and quote-check fixture, using the same primary input contract.
import connected from '../../../lib/test/fixtures/connected-editorial-options.json' with { type: 'json' };

test('a failed specialist lookup can recover, compare slots and return to the lead agent without starting', async t => {
  const view = await render('agent-actions.tsx', {
    presentation: 'dock', runLabel: 'Run', slug: 'video', name: 'Raw Video Studio', isActive: true,
    workflowVersionId: connected.response.primaryVersionId, inputContract: connected.contract,
  }, { backend: path => path.includes('/agent-training/') ? {
    ok: true, contractVersion: 'owner-agent-training-preflight.v1', agentFamilyId: connected.response.primaryVersionId,
    workflowVersionId: connected.response.primaryVersionId, managerTrainingRequirements: {
      contractVersion: 'manager-reference-training-readiness.v1', scope: 'workflow_version_quality_references',
      workflowVersionId: connected.response.primaryVersionId, classified: false, requiredPairs: [], fulfilledPairs: [],
      missingPairs: [], readiness: 'not_applicable', reason: null,
    },
  } : { schema: [], answers: {}, note: '', runInputDefaults: {} } });
  t.after(() => view.cleanup());
  const calls: unknown[] = [];
  (view.window as unknown as { fetch: typeof fetch }).fetch = async (url, request) => {
    assert.equal(url, '/api/outcome-productions');
    calls.push(JSON.parse(String(request?.body)));
    return calls.length === 1 ? new Response(null, { status: 503 }) : Response.json(connected.response);
  };
  await view.click(view.getByText('Run'));
  assert.match(view.text(), /couldn’t check your specialists/);
  await view.click(view.getByText('Check specialists again'));
  const choices = view.getByText('Specialist agents').parentElement!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
  assert.equal(choices.length, 2);
  assert.ok(Array.from(choices).every(choice => !choice.checked));
  assert.match(view.text(), /At least 3 Work credits if all 3 agents start/);
  assert.match(view.text(), /Chapter cards to mark topic changes/);
  assert.match(view.text(), /Quote check against the recording/);
  await view.click(view.getByText('Use both specialists'));
  assert.ok(Array.from(choices).every(choice => choice.checked));
  const summary = view.document.querySelector('[aria-label="Your team for this run"]')!;
  assert.match(summary.textContent!, /Judge checks each step using your connected subscription.*Only work that passes goes to the next agent.*enable it in Setup.*Local corrections stay inside the approved step\. A review cannot authorize another purchase\./);
  assert.match(summary.textContent!, /Chapters · Chapter cards/);
  assert.match(summary.textContent!, /Quote check · Quote check against/);
  assert.match(summary.textContent!, /At least 3 Work credits/);
  assert.match(summary.textContent!, /100 Work credits and \$0 for paid providers/);
  assert.match(summary.textContent!, /final charge is unknown/);
  await view.act(() => choices[0].click());
  assert.match(summary.textContent!, /At least 2 Work credits/);
  assert.doesNotMatch(summary.textContent!, /Chapter cards/);
  await view.click(view.getByText('Use the lead agent only'));
  assert.equal(view.document.querySelector('[aria-label="Your team for this run"]'), null);
  assert.ok(Array.from(choices).every(choice => !choice.checked && !choice.disabled));
  assert.deepEqual(calls, Array(2).fill({ action: 'specialists', primaryVersionId: connected.response.primaryVersionId }));
});
