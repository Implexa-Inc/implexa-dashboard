import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../../../lib/test/render.ts';

const accountId = 'f2eb0cae-2093-4626-8c49-f84bf4b71383';
const versionId = 'c3350000-0000-4000-8000-000000000010';
const target = { slug: 'maps', accountId, versionId };
const checklist = { slug: target.slug, name: 'Map Story', state: 'active', setupReadAvailable: true,
  readyToRun: true, managedRuntimeSetup: true, pendingQuestions: 0, blockingQuestions: 0,
  steps: [], verification: { verified: true, checks: [] }, setupContext: {
    accountId, versionId, requiredRouteClass: 'headless', needsBrowser: false, needsComputerUse: false,
    requiredGroups: [], missingRequiredGroups: [],
  } };
const setupProps = { checklist, surface: 'setup', runInputs: { workflowVersionId: versionId },
  statusUnavailable: false, revisePending: false };
const button = (view: Awaited<ReturnType<typeof render>>, name: string) =>
  [...view.document.querySelectorAll('button')].find(b => b.textContent === name);
const serialized = (value: unknown) => JSON.parse(JSON.stringify(value));

test('installed agent Setup starts tool preparation by itself and withholds Run until ready', async () => {
  let finish: (value: unknown) => void = () => {};
  const calls: unknown[] = [];
  const r = await render('activation-card.tsx', setupProps, { exportName: 'ActivationCard',
    bridge: { prepareInstalledAgentRuntime: (...args: unknown[]) => {
      calls.push(serialized(args));
      return new Promise(resolve => { finish = resolve; });
    } },
  });
  try {
    assert.deepEqual(calls, [[target, 'prepare']]);
    assert.match(r.text(), /Preparing this agent’s tools on this Mac/);
    assert.equal(button(r, 'Run'), undefined);
    assert.ok(!r.document.querySelector('input[type="file"]'));
    assert.deepEqual(r.calls.backend, []);
    await r.act(() => finish({ ok: true }));
    assert.match(r.text(), /Tools ready on this Mac/);
    assert.ok(button(r, 'Run'));
    assert.deepEqual(r.calls.backend, []);
  } finally { r.cleanup(); }
});

test('a space shortfall gives one Recheck and retries the same installed version', async () => {
  const calls: unknown[] = [];
  const r = await render('activation-card.tsx', setupProps, { exportName: 'ActivationCard',
    bridge: { prepareInstalledAgentRuntime: async (...args: unknown[]) => {
      calls.push(serialized(args));
      return calls.length === 1 ? { ok: false, reason: 'disk_space_required', diskShortfall: '128 MiB' } : { ok: true };
    } },
  });
  try {
    assert.match(r.text(), /Free at least 128 MiB/);
    assert.equal(button(r, 'Run'), undefined);
    await r.click(button(r, 'Check again')!);
    assert.deepEqual(calls, [[target, 'prepare'], [target, 'prepare']]);
    assert.ok(button(r, 'Run'));
    assert.deepEqual(r.calls.backend, []);
  } finally { r.cleanup(); }
});

test('Work checks the existing tools before opening the input form', async () => {
  const calls: unknown[] = [];
  const r = await render('agent-actions.tsx', { slug: target.slug, isActive: true,
    workflowVersionId: versionId, managedRuntimeTarget: target, runLabel: 'Run' },
  { bridge: { prepareInstalledAgentRuntime: async (...args: unknown[]) => {
    calls.push(serialized(args));
    return { ok: false, reason: 'tools_need_preparation' };
  } } });
  try {
    await r.click(button(r, 'Run')!);
    assert.deepEqual(calls, [[target, 'check']]);
    assert.match(r.calls.push[0], /^\/workflows\/maps\?tab=setup$/);
    assert.deepEqual(r.calls.backend, []);
    assert.ok(!r.document.querySelector('input[type="file"]'));
  } finally { r.cleanup(); }
});
