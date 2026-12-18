import assert from 'node:assert/strict';
import { test } from 'node:test';
import { render, type Rendered } from '../../../lib/test/render.ts';

const path = '/api/v2/me/agent-command-approval';
const accountId = '11111111-1111-4111-8111-111111111111';
const versionId = '33333333-3333-4333-8333-333333333333';
const available = { granted: false, available: true, needsConfirmation: false };
const verifiedStatus = { ok: true, ...available, confirmationMode: 'verified_session' };
const session = { access_token: 'test-dashboard-session', user: { id: accountId, email: 'owner@example.test' } };
const auth = { getSession: async () => ({ data: { session } }) };
const refusal = (code: string) => Object.assign(new Error('test refusal'), { body: { code } });
const settings = '../settings/run-environment/agent-command-approval.tsx';

function writes(r: Rendered) {
  return r.calls.backend.filter(call => (call.init as { method?: string }).method === 'POST')
    .map(call => ({ path: call.path, body: structuredClone((call.init as { body?: unknown }).body) }));
}

test('Settings scopes the authority, confirms in one click, and revokes in one click', async (t) => {
  let verified = false;
  const r = await render(settings, { accountId, initialApproval: available }, {
    auth, backend(_endpoint, init) {
      if ((init as { method?: string }).method === 'POST') {
        const request = (init as { body: { granted: boolean } }).body;
        verified = request.granted;
        return { ok: true, granted: verified };
      }
      return { ...verifiedStatus, granted: verified };
    },
  });
  t.after(() => r.cleanup());
  const trigger = r.getByText('Allow commands for my agents') as HTMLButtonElement;
  trigger.focus();
  await r.click(trigger);
  assert.equal(r.document.querySelector('[role="dialog"]')?.getAttribute('aria-label'), 'Allow account-wide commands');
  assert.match(r.text(), /owner@example\.test.*linked computers/);
  assert.deepEqual(writes(r), []);
  await r.click(r.getByText('Allow commands for all agents'));
  assert.equal(r.document.querySelector('[role="dialog"]'), null);
  assert.ok(r.queryByText('Account-wide command access is on.'));
  assert.deepEqual(writes(r), [{ path, body: { accountId, granted: true, confirmationMode: 'verified_session' } }]);
  await r.click(r.getByText('Turn off for my account'));
  assert.deepEqual(writes(r).at(-1), { path, body: { accountId, granted: false } });
  assert.ok(r.queryByText('Account-wide command access is off.'));
  assert.equal(r.document.querySelector('[role="dialog"]'), null);
});

test('a paused legacy approval does not start confirmation or silently restore on load or cancel', async (t) => {
  const paused = { ...available, needsConfirmation: true };
  const r = await render(settings, { accountId, initialApproval: paused }, {
    auth, backend: () => ({ ...verifiedStatus, ...paused }),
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

test('a changed sign-in is explained and a Desktop account mismatch cannot submit', async (t) => {
  let matches = true;
  const r = await render(settings, { accountId, initialApproval: available }, {
    auth, bridge: { commandApproval: async () => ({ ok: matches }) }, backend(_endpoint, init) {
      if ((init as { method?: string }).method === 'POST') throw refusal('command_approval_verified_sign_in_required');
      return verifiedStatus;
    },
  });
  t.after(() => r.cleanup());
  await r.click(r.getByText('Allow commands for my agents'));
  await r.click(r.getByText('Allow commands for all agents'));
  assert.ok(r.queryByText(/Sign in with your password or a connected sign-in provider/));
  matches = false;
  await r.click(r.getByText('Allow commands for all agents'));
  assert.ok(r.queryByText('The account changed.'));
  assert.equal(writes(r).length, 1);
});

test('Agent Setup only opens the modal on request and fails closed against an older Backend', async (t) => {
  const checklist = {
    slug: 'test-agent', name: 'Test agent', state: 'created', stepsLeft: 1, commandApprovalAccountId: accountId,
    steps: [{ id: 'permissions', status: 'todo', title: 'Permissions', cta: 'Review', detail: 'Allow commands.', data: {
      items: [{ tier: 2, group: 'shell', label: 'Run commands', reusableCommandApproval: true, granted: false }],
    } }],
  };
  const r = await render('activation-card.tsx', {
    checklist, surface: 'setup', runInputs: null, statusUnavailable: false, revisePending: false,
  }, { exportName: 'ActivationCard', auth, backend: () => ({ ok: true, ...available }) });
  t.after(() => r.cleanup());
  assert.equal(r.document.querySelector('[role="dialog"]'), null);
  assert.equal(r.calls.backend.filter(call => call.path.startsWith(path)).length, 0);
  await r.click(r.getByText('Allow commands for my agents'));
  assert.equal(r.document.querySelector('[role="dialog"]')?.getAttribute('aria-label'), 'Allow account-wide commands');
  assert.ok(r.queryByText('Account-wide command access is unavailable.'));
  assert.equal(r.queryByText('Allow commands for all agents'), null);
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

function previousGrantSetup() {
  const props = versionedSetup({});
  const checklist = { ...props.checklist, state: 'active', stepsLeft: 0,
    setupContext: { ...props.checklist.setupContext, requiredGroups: [], missingRequiredGroups: [] },
    steps: [{ id: 'permissions', status: 'auto', title: 'Permissions', detail: 'Write files',
      data: { items: [{ tier: 1, group: 'write', label: 'Write files' }], previousCommandGrant: true } }] };
  return { ...props, checklist };
}

test('an earlier grant can only be withdrawn, without reactivating or disabling the current agent', async t => {
  const r = await render('activation-card.tsx', previousGrantSetup(), {
    exportName: 'ActivationCard', auth, backend: () => ({ ok: true, granted: false, deactivated: false }),
  });
  t.after(() => r.cleanup());
  assert.deepEqual(writes(r), []);
  await r.click(r.getByText('View'));
  assert.equal(r.queryByText('Review command access'), null);
  await r.click(r.getByText('Revoke previous access'));
  assert.deepEqual(writes(r), [{ path: '/api/v2/agents/test-agent/permissions/shell',
    body: { granted: false, previousOnly: true } }]);
  assert.equal(r.queryByText('Revoke previous access'), null);
  assert.match(r.text(), /Previous command access revoked/);
  assert.doesNotMatch(r.text(), /now inactive|autopilot|Allow for this agent/i);
});

test('a failed withdrawal remains visible with no false success or grant action', async t => {
  const r = await render('activation-card.tsx', previousGrantSetup(), {
    exportName: 'ActivationCard', auth, backend: () => ({ ok: false }),
  });
  t.after(() => r.cleanup());
  await r.click(r.getByText('View'));
  await r.click(r.getByText('Revoke previous access'));
  assert.ok(r.queryByText('Revoke previous access'));
  assert.doesNotMatch(r.text(), /Previous command access revoked|Allow for this agent/);
  assert.deepEqual(writes(r).map(w => w.body), [{ granted: false, previousOnly: true }]);
});

test('ordinary versioned Setup defaults to account-wide scope and requires an explicit click', async (t) => {
  const r = await render('activation-card.tsx', versionedSetup({}), { exportName: 'ActivationCard', auth, backend(endpoint, init) {
    if (endpoint === path && (init as { method?: string }).method === 'POST') return { ok: true, granted: true };
    return verifiedStatus;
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
  assert.equal(r.document.querySelector('[autocomplete="one-time-code"]'), null);
  await r.click(r.getByText('Allow commands for all agents'));
  assert.equal(r.document.querySelector('[role="dialog"]'), null);
  assert.deepEqual(writes(r), [{ path, body: { accountId, granted: true, confirmationMode: 'verified_session' } }]);
});

test('clearing the scope checkbox sends only one bounded agent activation', async (t) => {
  const r = await render('activation-card.tsx', versionedSetup({}), { exportName: 'ActivationCard', auth, backend: (endpoint) => {
    if (endpoint === '/api/v2/agents/test-agent/activate') return { ok: true };
    return verifiedStatus;
  } });
  t.after(() => r.cleanup());
  assert.deepEqual(writes(r), []);
  await r.click(r.getByText('Review command access'));
  await r.click(r.getByText('Allow commands for all my Tukido agents'));
  assert.equal(r.queryByText('Allow commands for all agents'), null);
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

function proposalSetup(shell: Record<string,boolean|string> = {}) {
  return {...versionedSetup(shell),proposal:{accountId,workflowVersionId:versionId,workflowSlug:'test-agent'}};
}
test('proposal review focuses Cancel and requires an explicit agent-only command decision',async t=>{
  const checks: unknown[]=[];
  const r=await render('activation-card.tsx',proposalSetup(),{
    exportName:'ActivationCard',auth,backend:()=>({ok:true}),
    bridge:{commandApproval:async(decision:unknown)=>{checks.push(structuredClone(decision));return {ok:true};}},
  });
  t.after(()=>r.cleanup());
  assert.deepEqual(writes(r),[]);
  await r.click(r.getByText('Review command access'));
  assert.equal(r.document.querySelector('[role="dialog"] input[type="checkbox"]'),null);
  assert.doesNotMatch(r.text(),/all (my Tukido )?agents|Choose which agents|account-wide/i);
  assert.equal(r.document.activeElement,r.getByText('Cancel'));
  // jsdom does not synthesize the browser's native button click on Enter.
  const focused=r.document.activeElement as HTMLButtonElement;
  await r.act(()=>focused.dispatchEvent(new r.window.KeyboardEvent('keydown',{key:'Enter',bubbles:true})));
  await r.click(focused);
  assert.equal(r.document.querySelector('[role="dialog"]'),null);
  assert.deepEqual(writes(r),[]);
  await r.click(r.getByText('Review command access'));
  await r.click(r.getByText('Allow commands for this agent'));
  assert.deepEqual(checks,[{operation:'check',accountId}]);
  assert.ok(!r.calls.backend.some(call=>call.path===path));
  assert.deepEqual(writes(r),[{path:'/api/v2/agents/test-agent/activate',body:{
    optIns:{shell:true},onDemand:true,completeSetup:true,expectedVersionId:versionId,shellConsent:'agent_only',
  }}]);
});
for(const scope of ['agent','account_until_revoked']){
  test('proposal respects an existing '+scope+' approval without new consent',async t=>{
    const r=await render('activation-card.tsx',proposalSetup({granted:true,grantScope:scope}),{
      exportName:'ActivationCard',auth,backend:()=>({ok:true}),
    });
    t.after(()=>r.cleanup());
    assert.equal(r.document.querySelector('[role="dialog"]'),null);
    assert.ok(!r.calls.backend.some(call=>call.path===path));
    assert.deepEqual(writes(r),[{path:'/api/v2/agents/test-agent/activate',body:{
      optIns:scope==='agent'?{shell:true}:{},onDemand:true,completeSetup:true,expectedVersionId:versionId,
    }}]);
  });
}
test('a proposal cannot fall back to account approval when scoped consent is missing',async t=>{
  const r=await render('activation-card.tsx',proposalSetup({agentOnlyCommandConsent:false}),{
    exportName:'ActivationCard',auth,backend:()=>({ok:true}),
  });
  t.after(()=>r.cleanup());
  if(!r.queryByText('Review command access'))await r.click(r.getByText('Review'));
  assert.equal((r.getByText('Review command access') as HTMLButtonElement).disabled,true);
  assert.doesNotMatch(r.text(),/Allow commands for my agents/);
  assert.deepEqual(writes(r),[]);
});
test('a proposal refuses a changed Desktop identity at the scoped confirmation',async t=>{
  const r=await render('activation-card.tsx',proposalSetup(),{
    exportName:'ActivationCard',auth,backend:()=>({ok:true}),bridge:{commandApproval:async()=>({ok:false})},
  });
  t.after(()=>r.cleanup());
  await r.click(r.getByText('Review command access'));
  await r.click(r.getByText('Allow commands for this agent'));
  assert.match(r.text(),/same account/);
  assert.deepEqual(writes(r),[]);
});

for (const transition of ['unmount', 'account change']) {
  test('delayed scoped confirmation is discarded on ' + transition, async () => {
    let finish!: (result: {ok: boolean}) => void;
    const delayed = new Promise<{ok: boolean}>(resolve => { finish = resolve; });
    const decisions: string[] = [];
    const props = { accountId, scopedOnly: true, onClose: () => {},
      onGranted: () => decisions.push('account'), onAgentOnly: () => decisions.push('old') };
    let checks = 0;
    const r = await render('agent-command-confirmation.tsx', props, {
      auth, bridge: { commandApproval: () => { checks++; return delayed; } },
    });
    let unmounted = false;
    try {
      await r.click(r.getByText('Allow commands for this agent'));
      assert.equal(checks, 1);
      assert.deepEqual(decisions, []);
      if (transition === 'unmount') {
        r.cleanup();
        unmounted = true;
      } else {
        await r.rerender({ ...props, accountId: versionId, onAgentOnly: () => decisions.push('new') });
      }
      finish({ok: true});
      await new Promise<void>(resolve => setImmediate(resolve));
      assert.deepEqual(decisions, []);
      assert.deepEqual(writes(r), []);
      if (!unmounted) assert.equal((r.getByText('Cancel') as HTMLButtonElement).disabled, false);
    } finally {
      if (!unmounted) r.cleanup();
    }
  });
}
