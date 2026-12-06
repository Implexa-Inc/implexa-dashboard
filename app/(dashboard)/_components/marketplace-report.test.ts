import test from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../../../lib/test/render.ts';

test('reporting an active Marketplace run sends the exact target and distinguishes a pending stop', async t => {
  const target = { familyId: 'family', versionId: 'version', runId: 'run', active: true };
  const rendered = await render('marketplace-report.tsx', target, {
    backend: async () => ({ ok: true, stop: 'requested' }),
  });
  t.after(() => rendered.cleanup());

  await rendered.click(rendered.getByText('Stop and report'));
  const confirm = rendered.getByText('Stop, report and block') as HTMLButtonElement;
  assert.equal(confirm.disabled, true);
  const select = rendered.document.querySelector('select')!;
  await rendered.act(() => {
    select.value = 'privacy';
    select.dispatchEvent(new rendered.window.Event('change', { bubbles: true }));
  });
  await rendered.click(confirm);

  assert.equal(rendered.calls.backend.length, 1);
  assert.equal(rendered.calls.backend[0].path, '/api/v2/agents/discovery/family/report');
  assert.deepEqual(JSON.parse(JSON.stringify((rendered.calls.backend[0].init as {body: unknown}).body)),
    { versionId: 'version', reason: 'privacy', runId: 'run', stop: true });
  assert.match(rendered.text(), /The stop was requested/);
  assert.equal(rendered.calls.refresh, 1);
});
