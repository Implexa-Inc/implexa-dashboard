import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../../../lib/test/render.ts';
import { parseReviewPacketResponse } from '../../../lib/review.ts';
// One real multi-file delivery, both draft selections and the acceptance
// responses from brokered-outcome-document-choice.postgres.test.js at 0781.
import review from '../../../test/fixtures/review-selection.json' with { type: 'json' };

const { packet: raw, first, second, stale, decision } = review;
const runId = raw.run.id;
const packet = parseReviewPacketResponse(raw, runId)!;
const initial = first.session.selectedArtifactId;
const target = second.session.selectedArtifactId;
const select = { action: 'ensure_session', runId, artifactId: target };
const accept = { action: 'accept', sessionId: second.session.id, expectedArtifactId: target, discardOpenIssues: false };

async function mount(session: typeof first.session | null, ...responses: unknown[]) {
  const requests: unknown[] = [];
  const room = await render('review-room.tsx', {
    ...packet, session, runId, agentName: packet.lineage.agentName, versions: packet.lineage.versions,
    isApprovalHold: false, finishedView: { reviewHref: '/review/' + runId, changes: null },
    initialArtifactId: session?.selectedArtifactId ?? target,
  }, { fetch: async (url, init) => {
    assert.equal(url, '/api/review');
    requests.push(JSON.parse(String(init?.body)));
    return Response.json(await responses.shift());
  } });
  const choose = (id: string) => room.act(() => {
    const picker = room.document.querySelector<HTMLSelectElement>('select[aria-label="Result file"]')!;
    picker.value = id;
    picker.dispatchEvent(new room.window.Event('change', { bubbles: true }));
  });
  return { ...room, requests, choose, acceptResult: () => room.click(room.getByText('Accept result')) };
}

test('accepting for the first time binds the displayed file without submitting a revision', async () => {
  const room = await mount(null, second, decision);
  try {
    assert.deepEqual(room.requests, []);
    await room.acceptResult();
    assert.deepEqual(room.requests, [select, accept]);
    assert.equal(room.calls.refresh, 1);
    assert.match(room.text(), /Free up local storage/);
  } finally { room.cleanup(); }
});

test('the acceptance reply must name the same file before offering cleanup', async () => {
  const room = await mount(null, first, decision);
  try {
    await room.choose(initial);
    assert.deepEqual(room.requests, []);
    await room.acceptResult();
    assert.deepEqual(room.requests, [{ ...select, artifactId: initial }, { ...accept, expectedArtifactId: initial }]);
    assert.doesNotMatch(room.text(), /Result accepted|Free up local storage/);
    assert.match(room.text(), /Could not confirm acceptance/);
  } finally { room.cleanup(); }
});

test('accepting a changed selection rebinds the draft, checks the same file and offers cleanup only on success', async () => {
  const room = await mount(first.session, second, decision);
  try {
    await room.choose(target);
    assert.deepEqual(room.requests, []);
    await room.acceptResult();
    assert.deepEqual(room.requests, [select, accept]);
    assert.equal(room.calls.refresh, 1);
    assert.match(room.text(), /Free up local storage/);
  } finally { room.cleanup(); }
});

test('a returned draft bound to the other file cannot be accepted', async () => {
  const room = await mount(first.session, first);
  try {
    await room.choose(target);
    await room.acceptResult();
    assert.deepEqual(room.requests, [select]);
    assert.match(room.text(), /selected file changed/);
    assert.equal(room.calls.refresh, 0);
  } finally { room.cleanup(); }
});

test('a concurrent change in another tab cannot turn into a successful acceptance', async () => {
  const room = await mount(first.session, stale);
  try {
    await room.acceptResult();
    assert.deepEqual(room.requests, [{ ...accept, expectedArtifactId: initial }]);
    assert.match(room.text(), /selected file changed/);
    assert.doesNotMatch(room.text(), /Result accepted|Free up local storage/);
    assert.equal(room.calls.refresh, 0);
  } finally { room.cleanup(); }
});

test('switching files during the draft request stops the accept action', async () => {
  const pending = Promise.withResolvers<typeof second>();
  const room = await mount(first.session, pending.promise);
  try {
    await room.choose(target);
    await room.acceptResult();
    await room.choose(initial);
    await room.act(() => pending.resolve(second));
    assert.deepEqual(room.requests, [select]);
    assert.equal(room.calls.refresh, 0);
  } finally { room.cleanup(); }
});
