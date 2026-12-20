// node --test "app/(dashboard)/_components/api-key-waiting-state.test.ts"
// (Node 22.6+ strips the types natively)
//
// REGRESSION GUARD — the key-entry "waiting" state must never trap the user.
//
// THIS BUG HAS SHIPPED TWICE. The #56 reviewer raised it as a P1 ("cancelling
// the local key window leaves the dashboard on 'Waiting for you to save…' until
// refresh — it needs a cancellation event so the Add key button returns"), and
// it was then reproduced verbatim in InlineAddKeyButton when that component was
// written for the requirements panel. The founder hit it live: clicked "Add API
// key", closed the window without saving, and both rows sat on "Waiting for
// save…" with no control at all and no way back short of a page reload.
//
// Root cause is structural, not cosmetic: the desktop bridge fires an event when
// a key IS saved (onKeysChanged) but has NO event for "the user closed the
// window without saving". So `awaiting` had exactly one exit — a successful save
// — and every other path (close, cancel, walk away) was a dead end. A real
// cancel event needs a desktop release; these two invariants fix it against the
// CURRENT installed app and stay correct once that event lands:
//
//   1. The control stays CLICKABLE while awaiting (re-opens the window).
//   2. The wait SELF-EXPIRES, so it stops claiming a save is still coming.
//
// Both components that render key entry must hold both invariants.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { render, type Rendered } from '../../../lib/test/render.ts';
import { mapActivationChecklist } from '../../../lib/activation-core.ts';

// Real getActivationChecklist responses from activation-compositor-setup.test.js
// (api, browser, unknown, unreadable), plus masked keysConfigured/grantsForAgent
// snapshots from Desktop createKeyVault with a temporary memoryKeychain.
const { setup, vault, browser, unknown, unreadable, active } = JSON.parse(readFileSync(
  join(import.meta.dirname, '../../../lib/test/fixtures/activation-key-access.json'), 'utf8'));
const { slug, requirements: req } = setup;
const provider = req.services[0].provider;
const checklist = mapActivationChecklist(setup, slug)!;
const readyCopy = /key allowed|key ready|ready for this agent|Everything’s set up|API key access confirmed|can use the key locally/;
const purchase = /Get it|Create one|free tier, then paid/;

function native() {
  const listeners = new Set<(info: { provider: string }) => void>();
  const opened: string[][] = [], reads: string[] = [];
  const access = {
    state: vault.denied,
    bridge: {
      keysConfigured: async () => access.state.saved,
      keysGrantedFor: async (agent: string) => { reads.push(agent); return access.state.grants; },
      onKeysChanged: (cb: (info: { provider: string }) => void) => { listeners.add(cb); return () => listeners.delete(cb); },
      openKeySetup: async (...args: string[]) => { opened.push(args); return { ok: true }; },
    },
    changed: (r: Rendered) => r.act(() => { for (const cb of listeners) cb({ provider }); }),
    opened, reads, listeners,
  };
  return access;
}

async function setupCard(api: ReturnType<typeof native>) {
  const r = await render('activation-card.tsx', {
    checklist, surface: 'setup', runInputs: null, statusUnavailable: false, revisePending: false,
  }, { exportName: 'ActivationCard', bridge: api.bridge });
  await r.act(() => {});
  await r.click(r.getByText(/^API keys$/).closest('li')!.querySelector('button')!);
  return r;
}

test('both Setup views follow native grant, revoke and deletion even while the server still reports done', async t => {
  const api = native();
  const r = await setupCard(api);
  t.after(() => { r.cleanup(); assert.equal(api.listeners.size, 0); });
  assert.equal(checklist.steps.find(s => s.id === 'api-keys')?.status, 'done');
  assert.equal(api.listeners.size, 1);
  assert.deepEqual(api.reads, [slug]);
  assert.doesNotMatch(r.text(), readyCopy);
  assert.doesNotMatch(r.text(), purchase);
  assert.match(r.text(), /saved — not allowed for this agent yet/);
  assert.match(r.text(), /Allow saved key/);
  await r.click(r.getByText('Use saved key'));
  assert.deepEqual(api.opened, [[provider, slug]]);
  await api.changed(r); // a change notification alone never proves consent
  assert.doesNotMatch(r.text(), readyCopy);
  assert.equal(r.calls.refresh, 0);
  api.state = vault.allowed;
  await api.changed(r);
  assert.match(r.text(), /✓ key allowed/);
  assert.match(r.text(), /ready for this agent/);
  assert.match(r.text(), /Everything’s set up for this agent/);
  assert.doesNotMatch(r.text(), /Use saved key|Allow saved key|No paste needed|Reopen/);
  assert.doesNotMatch(r.text(), purchase);
  assert.equal(r.calls.refresh, 1);
  api.state = vault.revoked;
  await api.changed(r);
  assert.doesNotMatch(r.text(), readyCopy);
  assert.match(r.text(), /Use saved key/);
  assert.match(r.text(), /Allow saved key/);
  assert.doesNotMatch(r.text(), purchase);
  api.state = vault.deleted;
  await api.changed(r);
  assert.doesNotMatch(r.text(), readyCopy);
  assert.match(r.text(), /Add API key/);
  assert.match(r.text(), /Create one/);
  assert.match(r.text(), /Get it/);
  assert.deepEqual(api.opened, [[provider, slug]]);
  assert.equal(r.calls.refresh, 1);
  assert.deepEqual(r.calls.backend, []);
});

test('failed or malformed native reads remove previous readiness and can be checked again without granting', async t => {
  const api = native();
  api.state = vault.allowed;
  const r = await setupCard(api);
  t.after(r.cleanup);
  const read = api.bridge.keysGrantedFor;
  api.bridge.keysGrantedFor = async () => { throw Error('IPC unavailable'); };
  await api.changed(r);
  assert.doesNotMatch(r.text(), readyCopy);
  assert.doesNotMatch(r.text(), purchase);
  assert.match(r.text(), /couldn’t check this agent’s access/);
  assert.match(r.text(), /Use saved key/);
  api.bridge.keysGrantedFor = read;
  await r.click(r.getByText('Check again'));
  assert.match(r.text(), /✓ key allowed/);
  for (const bad of [{}, { [provider]: 'true' }, null]) {
    api.state = { ...vault.allowed, grants: bad };
    await api.changed(r);
    assert.doesNotMatch(r.text(), readyCopy);
    assert.doesNotMatch(r.text(), purchase);
  }
  api.state = { ...vault.allowed, saved: vault.deleted.saved };
  await api.changed(r);
  assert.match(r.text(), /Key status unavailable/);
  assert.doesNotMatch(r.text(), readyCopy);
  assert.doesNotMatch(r.text(), purchase);
  api.state = vault.allowed;
  api.bridge.keysConfigured = async () => { throw Error('vault unavailable'); };
  await api.changed(r);
  assert.match(r.text(), /Key status unavailable/);
  assert.doesNotMatch(r.text(), readyCopy);
  assert.doesNotMatch(r.text(), purchase);
  assert.doesNotMatch(r.text(), /not set|Add API key/);
  assert.deepEqual(api.opened, []);
});

test('a late grant cannot override a revocation or move to another agent or account', async t => {
  const api = native();
  api.state = vault.allowed;
  const props = { req, slug, target: { ...setup.setupContext, slug } };
  const r = await render('activation-requirements.tsx', props, { exportName: 'ActivationRequirements', bridge: api.bridge });
  t.after(() => { r.cleanup(); assert.equal(api.listeners.size, 0); });
  await r.act(() => {});
  for (const change of ['revoke', 'agent', 'account', 'version']) {
    assert.match(r.text(), /✓ key allowed/);
    const old = Promise.withResolvers();
    api.state = { ...vault.allowed, grants: old.promise };
    await api.changed(r);
    assert.doesNotMatch(r.text(), readyCopy);
    const next = Promise.withResolvers();
    api.state = { ...vault.allowed, grants: next.promise };
    if (change === 'agent') props.target.slug = props.slug = 'second-agent';
    if (change === 'account') props.target.accountId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    if (change === 'version') props.target.versionId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    if (change === 'revoke') await api.changed(r);
    else await r.rerender({ ...props, target: { ...props.target } });
    assert.equal(api.reads.at(-1), props.slug);
    await r.act(() => next.resolve(vault.revoked.grants));
    await r.act(() => old.resolve(vault.allowed.grants));
    assert.doesNotMatch(r.text(), readyCopy);
    await r.click(r.getByText('Allow saved key'));
    assert.deepEqual(api.opened.at(-1), [provider, props.slug]);
    api.state = vault.allowed;
    await api.changed(r);
    assert.match(r.text(), /✓ key allowed/);
    assert.doesNotMatch(r.text(), /reopen|allow this agent/i);
  }
});

test('no bridge or legacy missing grant method leaves access unverified, browser and ambiguous routes never offer key entry', async () => {
  for (const bridge of [null, { ...native().bridge, keysGrantedFor: undefined }]) {
    const r = await render('activation-requirements.tsx', { req, slug }, { exportName: 'ActivationRequirements', bridge });
    try {
      await r.act(() => {});
      assert.match(r.text(), /Key access unverified/);
      assert.doesNotMatch(r.text(), readyCopy);
      assert.doesNotMatch(r.text(), purchase);
      if (bridge) assert.match(r.text(), /Allow saved key/);
    } finally { r.cleanup(); }
  }
  const api = native();
  api.state = vault.allowed;
  const r = await render('activation-requirements.tsx', { req: browser, slug }, { exportName: 'ActivationRequirements', bridge: api.bridge });
  try {
    for (const route of [browser, unknown]) {
      await r.rerender({ req: route, slug });
      assert.doesNotMatch(r.text(), readyCopy);
      assert.doesNotMatch(r.text(), /Add API key|Allow saved key|Check key access/);
      assert.doesNotMatch(r.text(), purchase);
      assert.equal(api.listeners.size, 0);
    }
    await r.rerender({ req: unreadable, slug });
    assert.match(r.text(), /✓ key allowed/);
  } finally { r.cleanup(); }
});

for (const [first, reopen] of [['Add API key', 'Waiting… — reopen'], ['Add key', 'Reopen']]) {
  test(first + ' can reopen and self-expires after 90 seconds with polling and subscription cleanup', async () => {
    const api = native();
    api.state = vault.absent;
    const r = await setupCard(api);
    const timers = new Map<number, () => void>();
    const { window: w } = r;
    const timeout = w.setTimeout.bind(w), interval = w.setInterval.bind(w);
    w.setTimeout = ((fn, delay) => delay === 90_000 ? (timers.set(901, fn), 901) : timeout(fn, delay)) as typeof w.setTimeout;
    w.setInterval = ((fn, delay) => delay === 3000 ? (timers.set(302, fn), 302) : interval(fn, delay)) as typeof w.setInterval;
    w.clearTimeout = id => { timers.delete(Number(id)); };
    w.clearInterval = id => { timers.delete(Number(id)); };
    try {
      const action = () => r.getByText(new RegExp('^' + first + '$'));
      await r.click(action());
      await r.click(r.getByText(new RegExp('^' + reopen + '$')));
      assert.deepEqual(api.opened, [[provider, slug], [provider, slug]]);
      assert.equal(timers.size, 2);
      await r.act(timers.get(302)!);
      assert.doesNotMatch(r.text(), readyCopy);
      await r.act(timers.get(901)!);
      assert.equal(timers.size, 0);
      assert.equal(action().tagName, 'BUTTON');
      await r.click(action());
      api.state = vault.allowed;
      await r.act(timers.get(302)!);
      assert.match(r.text(), /✓ key allowed/);
      assert.equal(timers.size, 0);
      api.state = vault.deleted;
      await api.changed(r);
      await r.click(action());
      assert.equal(timers.size, 2);
    } finally { r.cleanup(); }
    assert.equal(timers.size, 0);
    assert.equal(api.listeners.size, 0);
  });
}

// A premature retry re-runs the agent BEFORE it can read the key — a keyless run
// and a second Needs-You for the same underlying cause.
test('CapabilityCard retries only once THIS AGENT is granted, never on the provider boolean', () => {
  const src = readFileSync(join(import.meta.dirname, 'capability-card.tsx'), 'utf8');
  const start = src.indexOf('useEffect(() => {\n    if (!awaitingKey) return;');
  assert.ok(start !== -1, 'the awaiting-key effect must still exist');
  const body = src.slice(start, src.indexOf('}, [awaitingKey])', start));

  // The grant check must come FIRST and must early-return, so the provider
  // fallback below can never run on a build that has keysGrantedFor.
  const grantIdx = body.indexOf('bridge.keysGrantedFor');
  const cfgIdx = body.indexOf('bridge.keysConfigured!()');
  assert.ok(grantIdx !== -1, 'must consult the per-agent grant');
  assert.ok(cfgIdx !== -1, 'the provider fallback is still present for older desktop builds');
  assert.ok(grantIdx < cfgIdx, 'the per-agent grant must be checked BEFORE the provider fallback');
  assert.match(body, /if \(grants && grants\[awaitingKey\] === true\) \{ done = true; setAwaitingKey\(null\); await onRetry\(\); \}\s*\n\s*return;/,
    'the grant branch must early-return so a granted-false agent never falls through to the provider check');
  assert.match(body, /if \(bridge\.keysGrantedFor && card\.slug\)/, 'the fallback is used only when the per-agent read is unavailable');
});

// The active samples have a real compiled lifecycle and the same server key
// snapshot. Only the selected tool route differs.
const account = {
  getSession: async () => ({ data: { session: { access_token: 'fixture', user: { id: active.required.setupContext.accountId } } } }),
  onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
};
for (const surface of ['setup', 'activation']) {
  test(`active ${surface} withdraws readiness on a pending, failed or revoked required-key read`, async t => {
    const api = native();
    api.state = vault.allowed;
    const value = mapActivationChecklist(active.required, slug)!;
    assert.equal(value.state, 'active');
    assert.equal(value.readyToRun, true);
    const r = await render('activation-card.tsx', {
      checklist: value, surface, runInputs: null, statusUnavailable: false, revisePending: false,
    }, { exportName: 'ActivationCard', bridge: api.bridge, auth: account, backend: path => {
      if (path.startsWith('/api/v2/agents/compositor/setup?')) return active.defaults;
      throw Error('Unrelated service unavailable');
    } });
    t.after(() => { r.cleanup(); assert.equal(api.listeners.size, 0); });
    await r.act(() => {});
    const ready = surface === 'setup' ? /Ready to run/ : /runs hands-free/;
    assert.match(r.text(), ready);
    assert.equal(api.listeners.size, 1);
    const run = r.queryByText(/Run now/)?.closest('button');
    api.state = vault.revoked;
    await api.changed(r);
    assert.doesNotMatch(r.text(), ready);
    api.state = vault.allowed;
    await api.changed(r);
    assert.match(r.text(), ready);
    const read = api.bridge.keysGrantedFor;
    let release!: () => void;
    api.bridge.keysGrantedFor = () => new Promise(resolve => { release = () => resolve(vault.allowed.grants); });
    await api.changed(r);
    assert.doesNotMatch(r.text(), ready);
    api.bridge.keysGrantedFor = async () => { throw Error('unavailable'); };
    await api.changed(r);
    assert.doesNotMatch(r.text(), ready);
    assert.match(r.text(), /[Kk]ey access unverified/);
    api.bridge.keysGrantedFor = read;
    api.state = vault.revoked;
    await api.changed(r);
    await r.act(release);
    assert.doesNotMatch(r.text(), ready);
    assert.match(r.text(), surface === 'setup' ? /Complete required setup/ : /Active · needs a check/);
    assert.match(r.text(), /A run may pause/);
    api.state = vault.deleted;
    await api.changed(r);
    assert.doesNotMatch(r.text(), ready);
    if (surface === 'activation') {
      assert.ok(run);
      assert.equal(r.queryByText(/Run now/)?.closest('button'), run);
      assert.equal(run.hasAttribute('disabled'), false);
    }
    api.state = vault.allowed;
    await api.changed(r);
    assert.match(r.text(), ready);
    assert.equal(api.listeners.size, 1);
    assert.deepEqual(api.opened, []);
    assert.ok(r.calls.backend.every(call => /\/agents\/compositor\/(?:setup\?|judge-policy$)/.test(call.path)));
  });
}

test('an optional API route and a browser-only tool keep their own readiness rules', async () => {
  for (const mode of ['optional', 'browser']) {
    const api = native();
    const r = await render('activation-card.tsx', {
      checklist: mapActivationChecklist(active[mode], slug), surface: 'setup', runInputs: null,
      statusUnavailable: false, revisePending: false,
    }, { exportName: 'ActivationCard', bridge: api.bridge, auth: account });
    try {
      await r.act(() => {});
      if (mode === 'browser') {
        assert.equal(api.listeners.size, 0);
        assert.deepEqual(api.reads, []);
        assert.doesNotMatch(r.text(), /[Kk]ey access/);
      } else {
        assert.match(r.text(), /Ready to run/);
        api.bridge.keysConfigured = async () => { throw Error('unavailable'); };
        await api.changed(r);
        assert.match(r.text(), /Ready to run/);
      }
    } finally { r.cleanup(); }
  }
});