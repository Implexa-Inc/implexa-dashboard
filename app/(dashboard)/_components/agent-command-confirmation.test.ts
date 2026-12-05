import assert from 'node:assert/strict';
import { test } from 'node:test';
import { render, type Rendered } from '../../../lib/test/render.ts';

const path = '/api/v2/me/agent-command-approval';
const accountId = '11111111-1111-4111-8111-111111111111';
const challengeId = '22222222-2222-4222-8222-222222222222';
const versionId = '33333333-3333-4333-8333-333333333333';
const available = { granted: false, available: true, needsConfirmation: false };
const session = { access_token: 'test-dashboard-session', user: { id: accountId, email: 'owner@example.test' } };
const auth = { getSession: async () => ({ data: { session } }) };
const challenge = () => ({ ok: true, challengeId, expiresAt: new Date(Date.now() + 60000).toISOString() });
const refusal = (code: string) => Object.assign(new Error('test refusal'), { body: { code } });
const settings = '../settings/run-environment/agent-command-approval.tsx';

function writes(r: Rendered) {
  return r.calls.backend.filter(call => (call.init as { method?: string }).method === 'POST')
    .map(call => ({ path: call.path, body: structuredClone((call.init as { body?: unknown }).body) }));
}

async function enterCode(r: Rendered, code: string) {
  const input = r.document.querySelector<HTMLInputElement>('#agent-command-confirmation-code')!;
  const setValue = Object.getOwnPropertyDescriptor(r.window.HTMLInputElement.prototype, 'value')!.set!;
  await r.act(() => {
    setValue.call(input, code);
    input.dispatchEvent(new r.window.Event('input', { bubbles: true }));
  });
}

test('Settings scopes the authority, requires the emailed code, and revokes in one click', async (t) => {
  let verified = false;
  const r = await render(settings, { accountId, initialApproval: available }, {
    auth, backend(endpoint, init) {
      if (endpoint.endsWith('/challenge')) return challenge();
      if ((init as { method?: string }).method === 'POST') {
        const request = (init as { body: { granted: boolean; code?: string } }).body;
        if (request.granted && request.code !== '01234567') throw refusal('command_confirmation_invalid');
        verified = request.granted;
        return { ok: true, granted: verified };
      }
      return { ok: true, ...available, granted: verified };
    },
  });
  t.after(() => r.cleanup());
  const trigger = r.getByText('Allow commands for my agents') as HTMLButtonElement;
  trigger.focus();
  await r.click(trigger);
  assert.equal(r.document.querySelector('[role="dialog"]')?.getAttribute('aria-label'), 'Allow account-wide commands');
  assert.match(r.text(), /owner@example\.test.*linked computers/);
  assert.deepEqual(writes(r), []);
  await r.click(r.getByText('Send confirmation code'));
  await r.click(r.getByText('Allow commands for all agents'));
  assert.deepEqual(writes(r), [{ path: `${path}/challenge`, body: { accountId } }]);
  assert.equal(r.document.activeElement?.id, 'agent-command-confirmation-code');
  await enterCode(r, '00000000');
  await r.click(r.getByText('Allow commands for all agents'));
  assert.match(r.text(), /code didn’t match/);
  assert.equal(verified, false);
  await enterCode(r, '01234567');
  await r.click(r.getByText('Allow commands for all agents'));
  assert.equal(r.document.querySelector('[role="dialog"]'), null);
  assert.ok(r.queryByText('Account-wide command access is on.'));
  assert.deepEqual(writes(r).at(-1), { path, body: { accountId, granted: true, challengeId, code: '01234567' } });
  await r.click(r.getByText('Turn off for my account'));
  assert.deepEqual(writes(r).at(-1), { path, body: { accountId, granted: false } });
  assert.ok(r.queryByText('Account-wide command access is off.'));
  assert.equal(r.document.querySelector('[role="dialog"]'), null);
});

test('a paused legacy approval does not start confirmation or silently restore on load or cancel', async (t) => {
  const paused = { ...available, needsConfirmation: true };
  const r = await render(settings, { accountId, initialApproval: paused }, {
    auth, backend: () => ({ ok: true, ...paused }),
  });
  t.after(() => r.cleanup());
  assert.ok(r.queryByText('Your earlier approval is paused.'));
  const trigger = r.getByText('Confirm command access again') as HTMLButtonElement;
  trigger.focus();
  assert.deepEqual(writes(r), []);
  await r.click(trigger);
  await r.act(() => r.window.dispatchEvent(new r.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  assert.equal(r.document.querySelector('[role="dialog"]'), null);
  assert.equal(r.document.activeElement, trigger);
  assert.deepEqual(writes(r), []);
});

test('expired proof can request a replacement and a Desktop account mismatch never starts a write', async (t) => {
  let matches = true;
  const r = await render(settings, { accountId, initialApproval: available }, {
    auth, bridge: { commandApproval: async () => ({ ok: matches }) }, backend(endpoint, init) {
      if (endpoint.endsWith('/challenge')) return challenge();
      if ((init as { method?: string }).method === 'POST') throw refusal('command_confirmation_expired');
      return { ok: true, ...available };
    },
  });
  t.after(() => r.cleanup());
  await r.click(r.getByText('Allow commands for my agents'));
  await r.click(r.getByText('Send confirmation code'));
  await enterCode(r, '01234567');
  await r.click(r.getByText('Allow commands for all agents'));
  assert.ok(r.queryByText('This code has expired.'));
  assert.equal(r.document.querySelector('#agent-command-confirmation-code'), null);
  matches = false;
  await r.click(r.getByText('Send a new code'));
  assert.ok(r.queryByText('The account changed.'));
  assert.equal(writes(r).length, 2);
});

test('Agent Setup only opens the same modal on request and fails closed against the containment response', async (t) => {
  const checklist = {
    slug: 'test-agent', name: 'Test agent', state: 'created', stepsLeft: 1, commandApprovalAccountId: accountId,
    steps: [{ id: 'permissions', status: 'todo', title: 'Permissions', cta: 'Review', detail: 'Allow commands.', data: {
      items: [{ tier: 2, group: 'shell', label: 'Run commands', reusableCommandApproval: true, granted: false }],
    } }],
  };
  const r = await render('activation-card.tsx', {
    checklist, surface: 'setup', runInputs: null, statusUnavailable: false, revisePending: false,
  }, { exportName: 'ActivationCard', auth, backend: () => ({ ok: true, available: false, granted: false }) });
  t.after(() => r.cleanup());
  assert.equal(r.document.querySelector('[role="dialog"]'), null);
  assert.equal(r.calls.backend.filter(call => call.path.startsWith(path)).length, 0);
  await r.click(r.getByText('Allow commands for my agents'));
  assert.equal(r.document.querySelector('[role="dialog"]')?.getAttribute('aria-label'), 'Allow account-wide commands');
  assert.ok(r.queryByText('Account-wide command access is unavailable.'));
  assert.equal(r.queryByText('Send confirmation code'), null);
  assert.deepEqual(writes(r), []);
});

function versionedSetup(shell: Record<string, boolean | string>) {
  const checklist = {
    slug: 'test-agent', name: 'Test agent', state: 'created', stepsLeft: 1, commandApprovalAccountId: accountId,
    setupReadAvailable: true, readyToRun: true, canActivate: true,
    setupContext: { accountId, versionId, requiredRouteClass: 'headless', needsBrowser: false, needsComputerUse: false,
      requiredGroups: ['shell'], missingRequiredGroups: ['shell'] },
    steps: [{ id: 'permissions', status: 'todo', title: 'Permissions', cta: 'Review', detail: 'Allow commands.', data: {
      items: [{ tier: 2, group: 'shell', label: 'Run commands', reusableCommandApproval: true, agentOnlyCommandConsent: true,
        granted: false, ...shell }],
    } }],
  };
  return {
    checklist, surface: 'setup', runInputs: { workflowVersionId: versionId }, statusUnavailable: false, revisePending: false,
  };
}

test('ordinary versioned Setup defaults to account-wide scope but requires an emailed code and explicit confirmation', async (t) => {
  const r = await render('activation-card.tsx', versionedSetup({}), { exportName: 'ActivationCard', auth, backend(endpoint, init) {
    if (endpoint === path + '/challenge') return challenge();
    if (endpoint === path && (init as { method?: string }).method === 'POST') return { ok: true, granted: true };
    return { ok: true, ...available };
  } });
  t.after(() => r.cleanup());
  const open = r.getByText('Review command access');
  assert.equal(r.document.querySelector('[role="dialog"]'), null);
  assert.equal(r.calls.backend.filter(call => call.path.startsWith(path)).length, 0);
  await r.click(open);
  assert.equal(r.document.querySelector<HTMLInputElement>('[role="dialog"] input[type="checkbox"]')?.checked, true);
  assert.deepEqual(writes(r), []);
  await r.act(() => r.window.dispatchEvent(new r.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  assert.equal(r.document.querySelector('[role="dialog"]'), null);
  assert.deepEqual(writes(r), []);
  await r.click(open);
  assert.equal(r.document.querySelector<HTMLInputElement>('[role="dialog"] input[type="checkbox"]')?.checked, true);
  await r.click(r.getByText('Send confirmation code'));
  assert.deepEqual(writes(r), [{ path: path + '/challenge', body: { accountId } }]);
  await enterCode(r, '01234567');
  await r.click(r.getByText('Allow commands for all agents'));
  assert.equal(r.document.querySelector('[role="dialog"]'), null);
  assert.deepEqual(writes(r).at(-1), { path, body: { accountId, granted: true, challengeId, code: '01234567' } });
});

test('clearing the scope checkbox sends one bounded agent activation without requesting a code', async (t) => {
  const r = await render('activation-card.tsx', versionedSetup({}), { exportName: 'ActivationCard', auth, backend: (endpoint) => {
    if (endpoint === '/api/v2/agents/test-agent/activate') return { ok: true };
    return { ok: true, ...available };
  } });
  t.after(() => r.cleanup());
  assert.deepEqual(writes(r), []);
  await r.click(r.getByText('Review command access'));
  await r.click(r.getByText('Allow commands for all my Tukido agents'));
  assert.equal(r.queryByText('Send confirmation code'), null);
  assert.deepEqual(writes(r), []);
  await r.click(r.getByText('Allow commands for this agent'));
  assert.equal(r.document.querySelector('[role="dialog"]'), null);
  assert.deepEqual(writes(r), [{ path: '/api/v2/agents/test-agent/activate', body: {
    optIns: { shell: true }, onDemand: true, completeSetup: true, expectedVersionId: versionId, shellConsent: 'agent_only',
  } }]);
});

test('an existing per-agent permission runs through normal activation without requesting consent again', async (t) => {
  const r = await render('activation-card.tsx', versionedSetup({ granted: true }), {
    exportName: 'ActivationCard', auth, backend: () => ({ ok: true }),
  });
  t.after(() => r.cleanup());
  assert.equal(r.document.querySelector('[role="dialog"]'), null);
  assert.equal(r.calls.backend.filter(call => call.path.startsWith(path)).length, 0);
  assert.deepEqual(writes(r), [{ path: '/api/v2/agents/test-agent/activate', body: {
    optIns: { shell: true }, onDemand: true, completeSetup: true, expectedVersionId: versionId,
  } }]);
});

test('another eligible agent uses the existing account approval without asking again', async (t) => {
  const r = await render('activation-card.tsx', versionedSetup({ granted: true, grantScope: 'account_until_revoked' }), {
    exportName: 'ActivationCard', auth, backend: () => ({ ok: true }),
  });
  t.after(() => r.cleanup());
  assert.equal(r.document.querySelector('[role="dialog"]'), null);
  assert.equal(r.calls.backend.filter(call => call.path.startsWith(path)).length, 0);
  assert.deepEqual(writes(r), [{ path: '/api/v2/agents/test-agent/activate', body: {
    optIns: {}, onDemand: true, completeSetup: true, expectedVersionId: versionId,
  } }]);
});

test('a private agent invitation keeps its existing per-agent action and never offers account-wide access', async (t) => {
  const r = await render('activation-card.tsx', versionedSetup({ reusableCommandApproval: false, agentOnlyCommandConsent: false }), {
    exportName: 'ActivationCard', auth, backend: () => ({ ok: true }),
  });
  t.after(() => r.cleanup());
  await r.click(r.getByText('Review'));
  assert.equal(r.queryByText('Review command access'), null);
  assert.equal(r.queryByText('Allow commands for all agents'), null);
  await r.click(r.getByText('Allow for this agent'));
  assert.equal(r.document.querySelector('[role="dialog"]'), null);
  assert.deepEqual(writes(r), [{ path: '/api/v2/agents/test-agent/activate', body: {
    optIns: { shell: true }, onDemand: true, completeSetup: true, expectedVersionId: versionId,
  } }]);
});
