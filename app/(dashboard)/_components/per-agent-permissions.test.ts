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

async function permissions(t: TestContext, refused = false) {
  const accountId = active.commandApprovalAccountId;
  const session = { access_token: 'test-only', user: { id: accountId } };
  let response = active;
  const r = await render('activation-card.tsx', {
    checklist: mapActivationChecklist(active, active.slug), surface: 'setup',
    runInputs: null, statusUnavailable: false, revisePending: false,
  }, {
    exportName: 'ActivationCard',
    auth: { getSession: async () => ({ data: { session } }) },
    backend: (path, init) => {
      if (path === activation) return response;
      if (path !== shell || refused) throw Error('Permission could not be saved.');
      const allow = (init as any).body.granted;
      response = allow ? restoredChecklist : revoked;
      return allow ? restored : revoke;
    },
  });
  t.after(r.cleanup);
  const row = () => r.getByText(/^Permissions$/).closest('li')!;
  await r.click(row().querySelector('button')!);
  assert.equal(r.calls.backend.length, 0);
  await r.click(r.getByText(/^Allowed for this agent$/));
  return { r, row };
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
  const { r, row } = await permissions(t, true);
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
