import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openingElements, propValue } from '../../../lib/jsx-source.ts';
import { render } from '../../../lib/test/render.ts';

const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');

test('both the page dock and installed Setup pass the waiting update with the installed pin', () => {
  const page = read('../workflows/[slug]/page.tsx');
  const docks = openingElements(page, 'AgentActions').filter(el => propValue(el, 'presentation') === '"dock"');
  const installed = docks.filter(el => !propValue(el, 'publishedTarget'));
  const published = docks.filter(el => propValue(el, 'publishedTarget'));
  assert.equal(installed.length, 1);
  assert.equal(published.length, 1);
  assert.equal(propValue(published[0], 'workflowVersionId'), 'option.publishedRunCheck.versionId');
  assert.equal(propValue(published[0], 'inputContract'), 'option.inputContract');
  assert.equal(propValue(published[0], 'inputContractDigest'), 'option.inputContractDigest');
  const [dock] = installed;
  const [setup] = openingElements(page, 'ActivationCard');
  for (const surface of [dock, setup]) {
    assert.ok(surface);
    assert.match(propValue(surface, 'pendingUpdate') || '',
      /^workflow\.update_available \? \{ version: workflow\.update_available\.version, state: workflow\.update_available\.state \} : null$/);
  }
  assert.equal(propValue(dock, 'workflowVersionId'), 'workflow.workflow_version_id');
  assert.equal(propValue(setup, 'runInputs'), 'workflowRunInputs(workflow)');
  const [managed] = openingElements(read('./activation-card.tsx'), 'AgentActions')
    .filter(el => propValue(el, 'managedRuntimeTarget') === 'runtimeTarget');
  assert.ok(managed);
  assert.equal(propValue(managed, 'pendingUpdate'), 'pendingUpdate');
  assert.equal(propValue(managed, 'workflowVersionId'), 'runInputs?.workflowVersionId ?? null');
});

test('a waiting agent update cannot silently launch the installed version', async t => {
  // Actual Backend setup, training and run-admission responses from run-setup-preflight.test.ts.
  const { preflight, empty, watch } = JSON.parse(read('../../../lib/test/fixtures/run-setup.json'));
  const props = { slug: empty.slug, source: empty.source, isActive: true, runLabel: 'Run',
    workflowVersionId: preflight.workflowVersionId, activeVersionNumber: 2,
    presentation: 'dock', pendingUpdate: { version: 3, state: 'compatible' } };
  const r = await render('agent-actions.tsx', props, { backend: path => {
    if (path.startsWith('/api/v2/agent-training/agents/')) return preflight;
    if (path.includes('/setup?')) return empty;
    if (path === '/api/v2/me/run-admission') return watch.admission;
    throw Error('Stop at the local request boundary');
  } });
  t.after(r.cleanup);
  await r.click(r.getByText(/^Run$/));
  assert.match(r.text(), /This run uses version 2.*Available update: version 3.*An update needs your review/);
  assert.doesNotMatch(r.text(), /Open in a session to watch/);
  const check = r.getByText('Use my current agent for this run.').querySelector('input')!;
  const submit = r.getByText('Run installed version') as HTMLButtonElement;
  assert.equal(check.checked, false);
  assert.equal(submit.disabled, true);
  const reads = r.calls.backend.length;
  await r.click(submit);
  assert.equal(r.calls.backend.length, reads, 'no advisory check, admission or submission without consent');
  await r.click(check);
  assert.equal(submit.disabled, false);
  await r.click(submit);
  const post = (path: string) => r.calls.backend.filter(c => c.path === path && (c.init as any).method === 'POST');
  assert.equal(post('/api/v2/me/run-admission').length, 1);
  assert.equal((post('/api/v2/me/run-admission')[0].init as any).body.workflowVersionId, props.workflowVersionId);
  const launches = post('/api/v2/me/run-requests');
  assert.equal(launches.length, 1);
  assert.equal((launches[0].init as any).body.allowSupersededInstalledVersion, true);
});
