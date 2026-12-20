import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { render } from '../../../lib/test/render.ts';

// Actual Backend GET /agents/:slug/setup bodies from the in-memory routeSeed
// in workflow-config-run-input-defaults.test.js. Same pin and CONTRACT, plus
// trainingRunPreflight from the installed-customer service test's fakeDb.
const read = (file: string) => JSON.parse(readFileSync(new URL('../../../lib/' + file, import.meta.url), 'utf8'));
const { preflight, inputContract, empty, questions, saved, watch } = read('test/fixtures/run-setup.json');
const props = { slug: empty.slug, source: empty.source, isActive: true, runLabel: 'Run',
  workflowVersionId: preflight.workflowVersionId, inputContractDigest: 'c'.repeat(64), inputContract };
const target = { slug: props.slug, versionId: props.workflowVersionId, accountId: '10000000-0000-4000-8000-000000000001' };
const setupPath = `/api/v2/agents/${props.slug}/setup?source=${props.source}`;
const readinessPath = `/api/v2/agent-training/agents/${props.slug}?scope=run&versionId=${props.workflowVersionId}`;
const unexpected = () => { throw Error('Unexpected local or backend action'); };

test('an installed run blocks on unreadable setup before file custody, then Check again reads the actual saved defaults', async () => {
  const malformed = [
    () => { throw Error('private diagnostics /synthetic/clip.mp4'); },
    () => ({ ok: false, reason: 'setup_unavailable' }),
    () => ({ ...saved, ok: false }),
    () => ({ ...saved, ok: undefined }), () => ({ ...saved, source: undefined }),
    () => ({ ...saved, slug: undefined }), () => ({ ...saved, note: undefined }),
    () => null, () => ({ ok: true }), () => ({ ...saved, slug: 'different' }),
    () => ({ ...saved, source: 'different' }), () => ({ ...saved, schema: {} }),
    () => ({ ...saved, schema: [null] }), () => ({ ...saved, schema: [{ ...questions.schema[0], optional: 'false' }] }),
    () => ({ ...saved, answers: [] }), () => ({ ...saved, answers: null }),
    () => ({ ...saved, note: null }), () => ({ ...saved, runInputDefaults: undefined }),
    () => ({ ...saved, runInputDefaults: [] }),
    () => ({ ...saved, runInputDefaults: { raw_presenter_video: {} } }),
  ];
  let reads = 0;
  const checks: unknown[] = [], bindings: string[] = [];
  const r = await render('agent-actions.tsx', { ...props, managedRuntimeTarget: target }, {
    bridge: {
      prepareInstalledAgentRuntime: async (...args: unknown[]) => { checks.push(args); return { ok: true }; },
      bindSavedRunInput: async ({ inputKey }: { inputKey: string }) => {
        bindings.push(inputKey);
        return { ok: false, error: 'file_missing' };
      },
    },
    backend: path => {
      if (path === readinessPath) return preflight;
      if (path === setupPath) return reads < malformed.length ? malformed[reads++]() : saved;
      unexpected();
    },
  });
  try {
    await r.click(r.getByText(/^Run$/));
    for (let i = 0; i < malformed.length; i++) {
      assert.equal(reads, i + 1);
      assert.ok(r.getByText('Setup unavailable'));
      assert.match(r.document.querySelector('[role=dialog] [role=alert]')?.textContent ?? '', /No run was started/);
      assert.doesNotMatch(r.text(), /synthetic\/clip|private diagnostics|Training readiness unavailable/);
      assert.equal(r.queryByText('Choose file'), null);
      assert.equal(r.queryByText('▶ Run now'), null);
      assert.deepEqual(bindings, []);
      await r.click(r.getByText('Check again'));
    }
    assert.deepEqual(r.calls.backend.map(c => c.path), Array(malformed.length + 1).fill([readinessPath, setupPath]).flat());
    assert.deepEqual(JSON.parse(JSON.stringify(checks)), Array(malformed.length + 1).fill([target, 'check']));
    assert.deepEqual(bindings, ['raw_presenter_video']);
    assert.equal(r.queryByText('Setup unavailable'), null);
    assert.ok([...r.document.querySelectorAll('textarea,input')].some(el =>
      (el as HTMLInputElement).value === saved.runInputDefaults.creative_brief));
    assert.ok(r.getByText('▶ Run now').matches(':disabled'), 'an unverified file remains required');
  } finally { r.cleanup(); }
});

test('a pending setup read keeps Run and Watch single-flight until the real empty setup opens', async () => {
  const pending = Promise.withResolvers<unknown>();
  const r = await render('agent-actions.tsx', { ...props, inputContract: null }, {
    backend: path => path === readinessPath ? preflight : path === setupPath ? pending.promise : unexpected(),
  });
  try {
    const run = r.getByText(/^Run$/) as HTMLButtonElement;
    const watch = r.getByText('Open in a session to watch') as HTMLButtonElement;
    await r.act(() => { run.click(); watch.click(); });
    assert.ok(run.disabled && watch.disabled);
    await r.act(() => { watch.click(); run.click(); });
    assert.equal(r.document.querySelector('[role=dialog]'), null);
    await r.act(() => pending.resolve(empty));
    assert.deepEqual(r.calls.backend.map(c => c.path), [readinessPath, setupPath]);
    assert.equal(r.document.querySelectorAll('[role=dialog]').length, 1);
    assert.ok(!r.getByText('▶ Run now').matches(':disabled'));
  } finally { r.cleanup(); }
});

test('Watch retries a failed read into the questions form and keeps unanswered required inputs blocking', async () => {
  let reads = 0;
  const r = await render('agent-actions.tsx', props, { backend: path => {
    if (path === readinessPath) return preflight;
    if (path === setupPath && ++reads === 2) return questions;
    throw Error('unavailable');
  } });
  try {
    await r.click(r.getByText('Open in a session to watch'));
    await r.click(r.getByText('Check again'));
    assert.equal(reads, 2);
    assert.ok(r.getByText('Open in Claude →').matches(':disabled'));
    assert.match(r.text(), /Which raw presenter video/);
    assert.equal(r.queryByText('▶ Run now'), null);
  } finally { r.cleanup(); }
});

test('a late saved path cannot be verified on a changed version, unavailable status or new account', async () => {
  for (const change of ['version', 'status', 'account']) {
    let user = target.accountId;
    const pending = Promise.withResolvers<unknown>();
    let binds = 0;
    const r = await render('agent-actions.tsx', props, {
      auth: { getSession: async () => ({ data: { session: { user: { id: user }, access_token: 'synthetic' } } }) },
      bridge: { bindSavedRunInput: async () => { binds++; unexpected(); } },
      backend: path => path === readinessPath ? preflight : path === setupPath ? pending.promise : unexpected(),
    });
    try {
      await r.click(r.getByText(/^Run$/));
      assert.equal(r.calls.backend.at(-1)?.path, setupPath);
      if (change === 'account') user = 'different';
      else if (change === 'status') await r.rerender({ ...props, statusUnavailable: true });
      else {
        await r.rerender({ ...props, workflowVersionId: 'different' });
        await r.rerender(props);
      }
      await r.act(() => pending.resolve(saved));
      assert.equal(binds, 0);
      assert.equal(r.queryByText('▶ Run now'), null);
      assert.equal(!!r.queryByText('Status unavailable'), change === 'status');
      assert.equal(!!r.queryByText('Setup unavailable'), change === 'account');
    } finally { r.cleanup(); }
  }
});

test('Check again preserves a prepared Training test and repeats both reads before opening', async () => {
  const { preflight: testRun } = read('__fixtures__/training-snapshot-sql.v1.json');
  const binding = testRun.trainingTest;
  let reads = 0;
  const r = await render('agent-actions.tsx', { ...props, workflowVersionId: testRun.workflowVersionId,
    presentation: 'training', runRequest: { nonce: 'first', binding } }, { backend: path => {
    if (path === setupPath) return ++reads === 1 ? { ok: false } : questions;
    if (path.startsWith('/api/v2/agent-training/agents/')) return testRun;
    unexpected();
  } });
  try {
    await r.act(() => {});
    await r.click(r.getByText('Check again'));
    const query = new URLSearchParams({ scope: 'run', versionId: testRun.workflowVersionId,
      testPreparationId: binding.testPreparationId, preparationDigest: binding.preparationDigest });
    const trainingPath = `/api/v2/agent-training/agents/${props.slug}?${query}`;
    assert.deepEqual(r.calls.backend.map(c => c.path), [trainingPath, setupPath, trainingPath, setupPath]);
    assert.ok(r.getByText('▶ Run now').matches(':disabled'));
  } finally { r.cleanup(); }
});

// The same real setup handlers, with one preference and no typed inputs,
// plus /me/run-admission for the unclassified version on that fixture.
const watched = { ...props, activeVersionNumber: 1, inputContract: null, inputContractDigest: null };
const update = (version: number) => ({ ...watched, pendingUpdate: { version, state: 'pending' } });
const requestPath = '/api/v2/me/run-requests';
const admissionPath = '/api/v2/me/run-admission';

test('an explicit installed choice is valid only for the displayed agent and exact version pair', async () => {
  const r = await render('agent-actions.tsx', update(2), { backend: path => {
    if (path === readinessPath) return preflight;
    if (path === setupPath) return empty;
    if (path === admissionPath) return watch.admission;
    unexpected(); // Both the advisory check and actual POST stop here.
  } });
  const choice = () => r.getByText('Use my current agent for this run.').querySelector('input')!;
  const submit = () => r.getByText('Run installed version') as HTMLButtonElement;
  try {
    assert.equal(r.queryByText('Open in a session to watch'), null);
    await r.click(r.getByText(/^Run$/));
    assert.match(r.text(), /version 1.*Available update: version 2/);
    assert.ok(submit().disabled && !choice().checked);
    await r.click(submit());
    assert.equal(r.calls.backend.length, 2);
    await r.click(choice());
    assert.ok(!submit().disabled && choice().checked);
    await r.rerender(update(3));
    assert.ok(submit().disabled && !choice().checked);
    await r.rerender(update(2));
    assert.ok(submit().disabled && !choice().checked, 'the earlier selection cannot come back');
    await r.click(choice());
    await r.rerender({ ...update(2), slug: 'another-agent' });
    assert.ok(submit().disabled);
    assert.equal(r.queryByText('Use my current agent for this run.'), null);
    await r.rerender(update(2));
    assert.ok(!choice().checked);
    await r.click(choice());
    await r.rerender({ ...update(2), workflowVersionId: 'changed' });
    assert.ok(submit().disabled);
    await r.rerender(update(2));
    assert.ok(submit().disabled && !choice().checked);
    await r.click(choice());
    await r.click(submit());
    const posts = r.calls.backend.filter(c => c.path === requestPath);
    assert.equal(posts.length, 1);
    assert.equal((posts[0].init as any).body.allowSupersededInstalledVersion, true);
  } finally { r.cleanup(); }
});

test('an update during admission stops a previously confirmed request before submission', async () => {
  const gate = Promise.withResolvers<unknown>();
  const r = await render('agent-actions.tsx', update(2), { backend: path => {
    if (path === readinessPath) return preflight;
    if (path === setupPath) return empty;
    if (path === admissionPath) return gate.promise;
    unexpected();
  } });
  try {
    await r.click(r.getByText(/^Run$/));
    await r.click(r.getByText('Use my current agent for this run.').querySelector('input')!);
    await r.click(r.getByText('Run installed version'));
    assert.equal(r.calls.backend.at(-1)?.path, admissionPath);
    await r.rerender(update(3));
    await r.act(() => gate.resolve(watch.admission));
    assert.ok(!r.calls.backend.some(c => c.path === requestPath));
    assert.match(r.text(), /agent version changed/i);
  } finally { r.cleanup(); }
});

test('Watch uses the reviewed preference exactly once and never hands off on a stale version or failed save', async () => {
  for (const stage of ['unchanged', 'before submit', 'saving', 'copying', 'save refused']) {
    const gate = Promise.withResolvers<unknown>();
    const prompts: string[] = [], copies: string[] = [];
    let reads = 0;
    const r = await render('agent-actions.tsx', watched, {
      backend: path => {
        if (path === readinessPath) return preflight;
        if (path === setupPath && ++reads === 1) return watch.read;
        if (path === setupPath.split('?')[0]) return stage === 'saving' ? gate.promise
          : stage === 'save refused' ? { ok: false } : watch.saved;
        unexpected();
      },
      bridge: { handoffAgent: async (prompt: string) => { prompts.push(prompt); return { ok: true, mode: 'deeplink' }; } },
    });
    try {
      Object.defineProperty(r.window.navigator, 'clipboard', { value: { writeText: async (value: string) => {
        copies.push(value);
        if (stage === 'copying') await gate.promise;
      } } });
      await r.click(r.getByText('Open in a session to watch'));
      const input = r.document.querySelector<HTMLInputElement>('input[placeholder="Type your answer"]')!;
      await r.act(() => {
        Object.getOwnPropertyDescriptor(r.window.HTMLInputElement.prototype, 'value')!.set!.call(input, watch.request.answers.creative_brief);
        input.dispatchEvent(new r.window.Event('input', { bubbles: true }));
      });
      if (stage === 'before submit') {
        await r.rerender(update(2));
        assert.ok(r.getByText('Open in Claude →').matches(':disabled'));
        assert.match(r.text(), /agent version changed/i);
        assert.equal(r.queryByText('Use my current agent for this run.'), null);
      }
      await r.click(r.getByText('Open in Claude →'));
      if (stage === 'saving' || stage === 'copying') {
        await r.rerender(update(2));
        await r.act(() => gate.resolve(watch.saved));
      }
      assert.equal(reads, 1);
      assert.equal(copies.length, Number(stage === 'unchanged' || stage === 'copying'));
      assert.equal(prompts.length, Number(stage === 'unchanged'));
      assert.ok(!r.calls.backend.some(c => c.path === requestPath || c.path === admissionPath));
      if (stage === 'unchanged') {
        const save = r.calls.backend.find(c => c.path === setupPath.split('?')[0]);
        assert.deepEqual(JSON.parse(JSON.stringify((save?.init as any).body)), watch.request);
        assert.ok(prompts[0].includes(watch.request.answers.creative_brief));
        assert.equal(prompts[0], copies[0]);
      }
      if (stage === 'save refused') assert.match(r.document.querySelector('[role=dialog]')?.textContent ?? '', /couldn’t confirm/);
    } finally { r.cleanup(); }
  }
});
