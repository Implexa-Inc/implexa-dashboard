import test from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../../../lib/test/render.ts';
import fixture from '../../../test-fixtures/generated/training-agent-covers.json' with { type: 'json' };

// Backend ddaddfc, listMyWorkflows (only the picker fields) and sampleCovers
// over 51 generated agent families. Counts arrive independently of artwork.
const { owned, batches } = fixture;
const ids = (url: URL) => url.searchParams.get('familyIds')!.split(',');
const familyIds = owned.map(agent => agent.workflow_id);

test('Coach artwork is independent and batched at fifty families, never one request per row', async t => {
  const calls: URL[] = [];
  const r = await render('training-agent-picker.tsx', { owned }, { fetch: async input => {
    calls.push(new URL(String(input), 'https://fixture.invalid'));
    return Response.json(batches[calls.length - 1]);
  } });
  t.after(() => r.cleanup());
  assert.equal(calls.length, 2);
  assert.deepEqual(calls.map(ids), [familyIds.slice(0, 50), familyIds.slice(50)]);
  assert.ok(calls.every(url => url.pathname === '/api/agent-training/marketplace-samples'
    && url.searchParams.get('action') === 'covers'));
  assert.equal(r.document.querySelectorAll('img[alt="Trainer-provided example"]').length, 1);
  assert.ok(r.document.querySelector('section[aria-label="Agents you train"]'));
  assert.ok(r.document.querySelector(`a[href="/training/${owned[0].slug}"]`));
});

test('a delayed cover batch cannot overwrite a newer collection identity', async t => {
  let release!: () => void;
  const first = new Promise<void>(resolve => { release = resolve; });
  const calls: string[][] = [];
  const r = await render('training-agent-picker.tsx', { owned: owned.slice(0, 50) }, { fetch: async input => {
    const batch = ids(new URL(String(input), 'https://fixture.invalid'));
    calls.push(batch);
    if (batch[0] === familyIds[0]) {
      await first;
      return Response.json(batches[0]);
    }
    return Response.json(batches[1]);
  } });
  t.after(() => r.cleanup());
  await r.rerender({ owned: owned.slice(50) });
  const image = () => r.document.querySelector('img')?.getAttribute('src');
  const current = batches[1].items[0].cover!.id;
  assert.ok(image()?.includes(current));
  await r.act(async () => { release(); await new Promise(resolve => setTimeout(resolve, 0)); });
  assert.deepEqual(calls, [familyIds.slice(0, 50), familyIds.slice(50)]);
  assert.ok(image()?.includes(current));
  assert.ok(!image()?.includes(batches[0].items[0].cover!.id));
});
