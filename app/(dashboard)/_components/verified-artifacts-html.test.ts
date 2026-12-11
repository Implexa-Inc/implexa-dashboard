import assert from 'node:assert/strict';
import test from 'node:test';
import { projectRunArtifacts } from '../../../lib/run-artifact-projection.ts';
import { render } from '../../../lib/test/render.ts';

const runId = '11111111-1111-4111-8111-111111111111';
const id = '22222222-2222-4222-8222-222222222222';
const [page] = projectRunArtifacts([{
  id, status: 'validated', role: 'final_output', relative_path: 'site/index.html',
  validated_path: '/Users/test/Implexa Agents/site/index.html', size_bytes: 456,
}]).verified;

for (const finished of [true, false]) test(`a validated page opens directly with the owning IDs (finished=${finished})`, async () => {
  const calls: unknown[][] = [];
  const props = finished ? { artifacts: [page], runId, finished } : { artifacts: [{ ...page, artifactRunId: runId }] };
  const view = await render('verified-artifacts.tsx', props, { bridge: {
    openVerifiedHtml: async (...args: unknown[]) => { calls.push(args); return { ok: true }; },
  } });
  try {
    await view.click(view.getByText('Open page'));
    assert.deepEqual(calls, [[runId, id]]);
    assert.match(view.text(), /Opening page/);
    assert.doesNotMatch(view.text(), /\/Users\//);
  } finally { view.cleanup(); }
});

test('a failed HTML verification never launches another file with the same basename', async () => {
  let error = 'changed_since_validation';
  let fallback = 0;
  const view = await render('verified-artifacts.tsx', { artifacts: [page], runId, finished: true }, { bridge: {
    openVerifiedHtml: async () => ({ ok: false, error }),
    openPath: async () => { fallback++; },
  } });
  try {
    for (const [reason, message] of [['changed_since_validation', 'changed since delivery'],
      ['unavailable', 'missing from its original location'], ['forbidden', 'Try again on the Mac']]) {
      error = reason;
      await view.click(view.getByText('Open page'));
      assert.ok(view.text().includes(message));
    }
    assert.equal(fallback, 0);
  } finally { view.cleanup(); }
});

test('older Desktop offers a path copy instead of its fuzzy opener', async () => {
  const view = await render('verified-artifacts.tsx', { artifacts: [page], runId, finished: true },
    { bridge: { openPath: async () => ({ ok: true }) } });
  try {
    assert.ok(view.getByText('Copy path'));
    assert.match(view.text(), /On the Mac that made this page/);
    const actions = Array.from(view.document.querySelectorAll('button'), btn => btn.textContent?.trim());
    assert.ok(!actions.includes('Finder') && !actions.includes('Open page'));
  } finally { view.cleanup(); }
});
