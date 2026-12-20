import { test, type TestContext } from 'node:test';
import { render } from '../../../lib/test/render.ts';
import { mapActivationChecklist } from '../../../lib/activation-core.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const src = readFileSync(join(import.meta.dirname, 'activation-card.tsx'), 'utf8');

test('required high-trust access is visibly agent-scoped and blocks the activation CTA', () => {
  assert.match(src, /Grant once to this agent\. It stays available for its future runs until you revoke it\./);
  assert.match(src, /Allow for this agent/);
  assert.match(src, /This agent cannot deliver its final output without the highlighted permission/);
  assert.match(src, /\) : !allLocalGranted \? \(/,
    'the required-permission branch must precede the Activate branch');
});

test('bottom required-permission CTA grants instead of only focusing another control', () => {
  assert.match(src, /function allowFirstRequiredPermission\(\)/);
  assert.match(src, /requestPermissionChange\(missing\.group, true\)/,
    'the large CTA must actually grant the first missing required permission');
  assert.match(src, /onClick=\{allowFirstRequiredPermission\}/,
    'the visible "Allow required permission" button must use the grant helper');
  assert.doesNotMatch(src, /onClick=\{focusRequiredPermission\}/,
    'the bottom CTA must not be a focus-only no-op');
});

test('permissions row reflects a local required grant immediately', () => {
  assert.match(src, /permissionLocallyComplete = step\.id === 'permissions'/,
    'the parent row must derive completion from local opt-in state');
  assert.match(src, /const effectiveStatus = [^;]*permissionLocallyComplete \? 'done' : step\.status/,
    'local completion should flip the row checkmark before the server refresh returns');
  assert.match(src, /<StatusDot status=\{effectiveStatus\} \/>/,
    'the row dot must render the locally-derived status');
});

// Real responses from getActivationChecklist and setAgentPermissionGrant
// using the synthetic clip-renderer in activation-setup-completion.test.js.
const { active, revoke, revoked, restored, restoredChecklist } = JSON.parse(readFileSync(
  new URL('../../../lib/test/fixtures/setup-runtime.json', import.meta.url), 'utf8'));
const shell = '/api/v2/agents/clip-renderer/permissions/shell';
const activation = '/api/v2/agents/clip-renderer/activation';

function setup(checklist = active) {
  return { checklist: mapActivationChecklist(checklist, checklist.slug), surface: 'setup',
    runInputs: null, statusUnavailable: false, revisePending: false };
}

async function permissions(t: TestContext, options: {
  refused?: boolean; read?: () => unknown; save?: () => unknown; doubleClick?: boolean;
} = {}) {
  const accountId = active.commandApprovalAccountId;
  const session = { access_token: 'test-only', user: { id: accountId } };
  let response = active;
  const r = await render('activation-card.tsx', setup(), {
    exportName: 'ActivationCard',
    auth: { getSession: async () => ({ data: { session } }) },
    backend: (path, init) => {
      if (path === activation) return options.read ? options.read() : response;
      if (path !== shell || options.refused) throw Error('Private diagnostics');
      if (options.save) return options.save();
      const allow = (init as any).body.granted;
      response = allow ? restoredChecklist : revoked;
      return allow ? restored : revoke;
    },
  });
  t.after(r.cleanup);
  const row = () => r.getByText(/^Permissions$/).closest('li')!;
  await r.click(row().querySelector('button')!);
  assert.equal(r.calls.backend.length, 0);
  const button = r.getByText(/^Allowed for this agent$/) as HTMLButtonElement;
  await r.act(() => { button.click(); if (options.doubleClick) button.click(); });
  return { r, row, session };
}

test('saved permission note is shown inside the permissions section', async t => {
  const { r, row } = await permissions(t);
  assert.match(row().textContent || '', /Revoked for this agent. The agent is now inactive/);
  assert.equal(row().contains(r.getByText('Revoked for this agent')), true);
  assert.match(row().textContent || '', /Allow for this agent/);
  assert.doesNotMatch(row().textContent || '', /Allowed for this agent/);
  await r.click(r.getByText(/^Allow for this agent$/));
  assert.match(row().textContent || '', /Allowed for this agent only/);
  assert.doesNotMatch(row().textContent || '', /Revoked for this agent/);
});

test('a failed change restores the granted control and never claims a successful revocation', async t => {
  const { r, row } = await permissions(t, { refused: true });
  assert.match(row().querySelector('[role="alert"]')?.textContent || '', /Permission change could not be confirmed/);
  assert.doesNotMatch(r.text(), /Private diagnostics/);
  assert.match(row().textContent || '', /Allowed for this agent/);
  assert.doesNotMatch(r.text(), /Revoked for this agent|now inactive/);
  assert.deepEqual(r.calls.backend.map(c => c.path), [shell]);
});

test('the remote dashboard never writes a global Claude allowlist', () => {
  assert.doesNotMatch(src, /writeLocalAllowlist/);
  assert.doesNotMatch(src, /grantLocalPermissions\(/);
  assert.match(src, /never widen ~\/\.claude\/settings\.json globally/);
});

test('active-agent grant changes use the dedicated per-agent endpoint', async t => {
  const { r } = await permissions(t);
  await r.click(r.getByText(/^Allow for this agent$/));
  assert.deepEqual(r.calls.backend.map(c => c.path), [shell, activation, shell, activation]);
  const writes = r.calls.backend.filter(c => (c.init as any).method === 'POST');
  assert.deepEqual(writes.map(c => [c.path, structuredClone((c.init as any).body)]), [
    [shell, { granted: false }], [shell, { granted: true }],
  ]);
});

test('shared command approval shows Auto and is excluded from saved agent opt-ins', () => {
  assert.match(src, /it\.group === 'shell' && it\.granted === true && it\.grantScope === 'account_until_revoked'/);
  assert.match(src, /TIER_PRESENTATION\[inherited \? 0 : it\.tier\]/);
  assert.match(src, /i\.granted && i\.grantScope !== 'account_until_revoked'/);
  assert.match(src, /Allow commands for my agents/);
  assert.match(src, /setCommandConfirmation\(\{ accountId, target: completionKey, allowAgentOnly \}\)/);
  assert.match(src, /<AgentCommandConfirmation accountId=\{commandConfirmation\.accountId\}/);
  assert.match(src, /const accountId = checklist\.commandApprovalAccountId/);
});

test('an accepted change stays unverified until a matching read, Check again never repeats the write', async t => {
  const delayed = Promise.withResolvers();
  const replies = [
    () => { throw Error('Private diagnostics'); },
    () => active, // same target, old grant
    () => ({ ...revoked, slug: 'different-agent' }),
    () => ({ ...revoked, commandApprovalAccountId: 'ec120000-0000-4000-8000-000000006099' }),
    () => ({ ...revoked, steps: [] }),
    () => delayed.promise,
  ];
  const { r, row } = await permissions(t, { read: () => replies.shift()!(), doubleClick: true });
  const pending = () => {
    assert.match(row().textContent || '', /Permission change saved/);
    assert.doesNotMatch(r.text(), /Ready to run|Revoked for this agent|Allowed for this agent|Allow for this agent|Private diagnostics/);
    assert.equal(r.document.querySelector('[data-permission-action]'), null);
  };
  while (replies.length) {
    pending();
    assert.match(row().textContent || '', /couldn’t verify current access/);
    const retry = r.getByText(/^Check again$/) as HTMLButtonElement;
    await r.act(() => { retry.click(); retry.click(); });
  }
  pending();
  assert.equal((r.getByText(/^Check again$/) as HTMLButtonElement).disabled, true);
  assert.deepEqual(r.calls.backend.map(c => c.path), [shell, ...Array(6).fill(activation)]);
  assert.equal(r.calls.refresh, 0);
  await r.act(() => delayed.resolve(revoked));
  assert.match(row().textContent || '', /Revoked for this agent/);
  assert.match(row().textContent || '', /Allow for this agent/);
  assert.equal(r.queryByText('Check again'), null);
  assert.equal(r.calls.refresh, 1);
  assert.equal(r.calls.backend.filter(c => (c.init as any).method === 'POST').length, 1);
});

// The same activation-setup-completion producer with a different generated
// slug or customer returned byte-identical checklists except these fields.
const secondAgent = { ...active, slug: 'second-renderer', name: 'second-renderer' };
const secondAccount = { ...active, commandApprovalAccountId: 'ec120000-0000-4000-8000-000000006099' };

test('a completed grant note and old opt-ins cannot follow an agent, account or installed version change', async t => {
  for (const next of [setup(secondAgent), setup(secondAccount), {
    ...setup(), runInputs: { workflowVersionId: '44444444-4444-4444-8444-444444444444' },
  }]) {
    const { r, row } = await permissions(t);
    assert.match(row().textContent || '', /Revoked for this agent/);
    await r.rerender(next);
    if (!row().querySelector('[data-permission-action]')) await r.click(row().querySelector('button')!);
    assert.match(row().textContent || '', /Allowed for this agent/);
    assert.doesNotMatch(r.text(), /Revoked for this agent|now inactive/);
    assert.equal(r.calls.backend.length, 2);
  }
});

test('late save, refusal and verification responses are discarded even after switching away and back', async t => {
  for (const phase of ['save', 'refusal', 'read']) {
    const delayed = Promise.withResolvers();
    const { r, row } = await permissions(t, phase === 'read'
      ? { read: () => delayed.promise } : { save: () => delayed.promise });
    const calls = r.calls.backend.length;
    assert.equal(calls, phase === 'read' ? 2 : 1);
    await r.rerender(setup(secondAgent));
    await r.rerender(setup());
    await r.act(() => delayed.resolve(phase === 'read' ? revoked : phase === 'save' ? revoke : { ok: false }));
    await r.click(row().querySelector('button')!);
    assert.match(row().textContent || '', /Allowed for this agent/);
    assert.doesNotMatch(r.text(), /Revoked for this agent|Saving|Permission change|now inactive/);
    assert.equal(r.calls.backend.length, calls);
    assert.equal(r.calls.refresh, 0);
  }
});

test('changing the signed-in user during verification cannot confirm a grant for the earlier account', async t => {
  const delayed = Promise.withResolvers();
  const { r, row, session } = await permissions(t, { read: () => delayed.promise });
  session.user.id = secondAccount.commandApprovalAccountId;
  await r.act(() => delayed.resolve(revoked));
  assert.match(row().textContent || '', /couldn’t verify current access/);
  await r.click(r.getByText(/^Check again$/));
  assert.doesNotMatch(row().textContent || '', /Revoked for this agent|Allowed for this agent/);
  assert.deepEqual(r.calls.backend.map(c => c.path), [shell, activation]);
});
