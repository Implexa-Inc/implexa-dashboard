import test from 'node:test';
import assert from 'node:assert/strict';
import { render, type Rendered } from '../../../../lib/test/render.ts';
import fixture from '../../../../test-fixtures/generated/marketplace-research.json' with { type: 'json' };

const path = '/api/v2/data-rights/me/marketplace-research';
const { initial, enabled, withdrawn, stale } = fixture;
const { accountId, organizationId } = initial;
const jwt = 'test-jwt';

function mount(choice: typeof initial | null, backend: () => unknown, user = () => accountId) {
  return render('../settings/data/data-rights-form.tsx', { initial: choice, accountId }, {
    exportName: 'MarketplaceResearch', backend,
    auth: { getSession: async () => ({ data: { session: { access_token: jwt, user: { id: user() } } } }) },
  });
}
const status = (r: Rendered) => r.document.querySelector('[role="status"]')?.textContent;
const button = (r: Rendered) => r.document.querySelector('button')!;
function unknownStatus(r: Rendered) {
  assert.equal(status(r), 'We couldn’t confirm your research setting.');
  assert.equal(button(r).textContent, 'Refresh research status');
  assert.equal(button(r).disabled, false);
  assert.equal(r.document.querySelectorAll('button').length, 1);
}

test('research starts off and only a dedicated action submits each scoped revision', async t => {
  const replies = [enabled, withdrawn];
  const r = await mount(initial, () => replies.shift());
  t.after(r.cleanup);
  assert.equal(status(r), 'Off');
  assert.equal(r.calls.backend.length, 0);
  assert.equal(button(r).type, 'button');
  assert.equal(button(r).textContent, 'Turn on Marketplace research');
  assert.match(r.text(), /future public Marketplace jobs/);
  assert.match(r.text(), /distinct accepted jobs/);
  assert.match(r.text(), /files, prompts and feedback content/);
  assert.match(r.text(), /past contributions from future comparisons/);
  assert.match(r.text(), /start fresh/);
  await r.click(button(r));
  assert.equal(status(r), 'On');
  assert.equal(button(r).textContent, 'Turn off Marketplace research');
  await r.click(button(r));
  assert.equal(status(r), 'Off');
  assert.deepEqual(structuredClone(r.calls.backend), [initial, enabled].map(({ revision, enabled }) => ({
    path, init: { jwt, method: 'POST', body: { enabled: !enabled, revision, accountId, organizationId } },
  })));
});

test('unknown consent allows reads only until the server confirms the current account and revision', async t => {
  const replies = [null, { ...initial, enabled: 'false' }, { ...initial, accountId: organizationId },
    { ...initial, revision: '' }, { ...enabled, revision: initial.revision }, enabled];
  const r = await mount(null, () => replies.shift());
  t.after(r.cleanup);
  const reads = replies.length;
  for (let i = 0; i < reads; i++) {
    unknownStatus(r);
    await r.click(button(r));
  }
  assert.equal(status(r), 'On');
  assert.deepEqual(structuredClone(r.calls.backend), Array(reads).fill({ path, init: { jwt, method: 'GET' } }));
});

test('a stale withdrawal cannot claim off or replay the mutation on refresh', async t => {
  let first = true;
  const r = await mount(enabled, () => {
    if (!first) return withdrawn;
    first = false;
    throw Object.assign(new Error(stale.error), { status: 409, body: stale });
  });
  t.after(r.cleanup);
  await r.click(button(r));
  unknownStatus(r);
  assert.equal(r.calls.backend.length, 1);
  await r.click(button(r));
  assert.equal(status(r), 'Off');
  assert.deepEqual(structuredClone(r.calls.backend[1]), { path, init: { jwt, method: 'GET' } });
  assert.equal(r.calls.backend.length, 2);
});

test('a lost response, wrong scope, unchanged revision or mismatched choice cannot confirm withdrawal', async t => {
  for (const reply of [
    null, { ...withdrawn, ok: false }, { ...withdrawn, organizationId: accountId }, { ...withdrawn, accountId: organizationId },
    { ...withdrawn, revision: enabled.revision }, initial, { ...withdrawn, enabled: true },
  ]) {
    const r = await mount(enabled, () => {
      if (!reply) throw new Error('connection lost');
      return reply;
    });
    t.after(r.cleanup);
    await r.click(button(r));
    unknownStatus(r);
    assert.equal(r.calls.backend.length, 1);
  }
});

test('an account switch before the action blocks writes, and a switch during the action hides the result', async t => {
  let user = organizationId;
  const r = await mount(initial, () => enabled, () => user);
  t.after(r.cleanup);
  await r.click(button(r));
  unknownStatus(r);
  assert.equal(r.calls.backend.length, 0);
  user = accountId;
  const pending = await mount(initial, () => { user = organizationId; return enabled; }, () => user);
  t.after(pending.cleanup);
  await pending.click(button(pending));
  unknownStatus(pending);
  assert.equal(pending.calls.backend.length, 1);
});

test('duplicate clicks send one request and an older reply cannot overwrite refreshed server state', async t => {
  let finish!: (reply: typeof enabled) => void;
  const r = await mount(initial, () => new Promise(resolve => { finish = resolve; }));
  t.after(r.cleanup);
  await r.act(() => { button(r).click(); button(r).click(); });
  assert.equal(r.calls.backend.length, 1);
  assert.equal(button(r).disabled, true);
  assert.equal(status(r), 'Saving…');
  await r.rerender({ initial: withdrawn, accountId });
  await r.act(() => finish(enabled));
  assert.equal(status(r), 'Off');
  assert.equal(button(r).disabled, false);
  assert.equal(r.calls.backend.length, 1);
});
