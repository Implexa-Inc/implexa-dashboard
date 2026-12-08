import test from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../../../lib/test/render.ts';

const primaryVersionId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const matches = [{ versionId: primaryVersionId, name: 'Raw Video Studio', slot: 'Maps' }];
const map = { versionId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', agentId: 'map-agent', name: 'Map Story',
  slot: 'Maps', connected: true, available: true };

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
