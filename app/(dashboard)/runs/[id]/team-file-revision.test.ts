// Captured together from the PostgreSQL named-handoff test through 0763.
// The run, owner request, lineage, GET run, Review packet, both refusals and
// owner Continue response belong to the same synthetic deck and workbook.
import { renderRunPage } from '../../../../test/support/render-run-page.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../../../../lib/test/render.ts';
import { parseReviewPacketResponse } from '../../../../lib/review.ts';
import team from '../../../../test/fixtures/team-file-revision.json' with { type: 'json' };
// The same PostgreSQL producer through 0764. Owner Stop settled via Desktop
// v2 before this GET. Active is the next GET's lineage after another launch.
import stopped from '../../../../test/fixtures/team-file-owner-stop.json' with { type: 'json' };
// PostgreSQL named handoff through 0765, selected-files GET and submitted response.
import selected from '../../../../test/fixtures/team-file-selection.json' with { type: 'json' };
import queue from '../../../../lib/test/fixtures/confirmed-work-queue.json' with { type: 'json' };

const runId = team.row.id;
const submit = 'Run again with these changes';

test('before any notes, the team result discloses reuse beside its existing request', async () => {
  const page = await renderRunPage({ sample: { ...team, review: team.unannotated } });
  assert.deepEqual(page.buttons.filter(b => b === submit), [submit]);
  assert.match(page.text, /Add a note to each file you want to revise/);
  assert.match(page.text, /Request changes This request can reuse the original inputs and delivered files/);
  assert.ok(page.links.some(l => l.href === '/review/' + runId && l.label.includes('Mark up the result')));
});

test('Review shows the saved file selection and sends the session once without input authority', async () => {
  const { review, submitted } = selected;
  const packet = parseReviewPacketResponse(review, review.run.id)!;
  const requests: unknown[] = [];
  const room = await render('review-room.tsx', {
    ...packet, runId: review.run.id, runMarkup: true, agentName: packet.lineage.agentName,
    versions: packet.lineage.versions, isApprovalHold: false,
  }, { fetch: async (url, init) => {
    assert.equal(url, '/api/review');
    requests.push(JSON.parse(String(init?.body)));
    return Response.json(submitted);
  } });
  try {
    const files = () => room.document.querySelector('[aria-label="Files with feedback"]');
    assert.equal(files()?.textContent, 'deck.pptx');
    const scope = room.document.querySelector('input[type="checkbox"]:checked') as HTMLInputElement;
    assert.match(scope.closest('label')!.textContent!, /reviewed and attached files only/);
    await room.click(scope);
    assert.equal(files(), null);
    assert.match(room.text(), /You chose to reuse the original inputs/);
    await room.click(scope);
    assert.equal(files()?.textContent, 'deck.pptx');
    let wakes = 0;
    room.window.addEventListener('tukido-work-queued', () => wakes++);
    await room.click(room.getByText(submit));
    assert.deepEqual(requests, [{ action: 'submit', sessionId: review.session.id, revisionMode: 'selected_files', revisionNote: '' }]);
    assert.equal(wakes, 1);
    assert.equal(room.calls.refresh, 1);
    assert.equal(files(), null);
  } finally { room.cleanup(); }
});

test('a stale or incomplete draft never claims a selected file set', async () => {
  const { review } = selected;
  for (const change of [
    { sources: { ...review.sources, review_artifacts: 'unavailable' } },
    { issues: review.issues.map(i => ({ ...i, anchor: { ...i.anchor, artifactSha256: '0'.repeat(64) } })) },
  ]) {
    const packet = parseReviewPacketResponse({ ...review, ...change }, review.run.id)!;
    const room = await render('review-room.tsx', {
      ...packet, runId: review.run.id, runMarkup: true, agentName: packet.lineage.agentName,
      versions: packet.lineage.versions, isApprovalHold: false,
    });
    try {
      assert.doesNotMatch(room.text(), /Selected for this revision/);
    } finally { room.cleanup(); }
  }
});

test('a selected-files refusal retains the exact note and names the visible Work action', async () => {
  const packet = parseReviewPacketResponse(team.review, runId)!;
  const requests: any[] = [];
  const room = await render('review-room.tsx', {
    ...packet, runId, runMarkup: true, agentName: team.lineage.lineage.agentName,
    versions: packet.lineage.versions, isApprovalHold: false,
  }, { fetch: async (url, init) => {
    assert.equal(url, '/api/review');
    requests.push(JSON.parse(String(init?.body)));
    return Response.json(team.refusal.body, { status: team.refusal.status });
  } });
  try {
    await room.click(room.getByText(submit));
    assert.equal(requests.length, 1);
    assert.equal(requests[0].action, 'submit');
    assert.equal(requests[0].sessionId, team.review.session.id);
    assert.equal(requests[0].revisionMode, 'selected_files');
    assert.ok(room.text().includes(team.refusal.body.error));
    assert.ok(room.text().includes(team.review.issues[0].body));
    assert.equal(room.calls.refresh, 0);
    assert.doesNotMatch(room.text(), /Revision queued/);
  } finally { room.cleanup(); }

  for (const review of [team.review, team.after]) {
    const { text, links, buttons, summaries } = await renderRunPage({ sample: { ...team, review } });
    assert.equal(summaries.filter(s => s === 'Request changes').length, 1);
    assert.deepEqual(buttons.filter(b => b === submit), [submit]);
    assert.match(text, /reuse the original inputs and delivered files.*won’t include unsent Review comments/);
    assert.ok(links.some(l => l.href === '/review/' + runId && /Continue editing this result.*1 saved note/.test(l.label)));
    assert.doesNotMatch(text, /Accept result|Approve & finish/);
    assert.ok(!text.includes(team.request.input_bindings.clean_csv.artifactId));
  }
});

test('a verified owner Stop preserves the original team draft and exposes one manual request', async () => {
  const { text, links, buttons, summaries } = await renderRunPage({ sample: stopped });
  assert.deepEqual(summaries.filter(s => s === 'Request changes'), ['Request changes']);
  assert.deepEqual(buttons.filter(b => b === submit), [submit]);
  assert.match(text, /reuse the original inputs and delivered files.*won’t include unsent Review comments/);
  assert.ok(links.some(l => l.href === '/review/' + stopped.row.id && /Continue editing this result.*1 saved note/.test(l.label)));
  assert.doesNotMatch(text, /Accept result|Revision queued|Retry revision/);
});

test('only a confirmed Stop of a distinct failed revision can clear that version for the draft', async () => {
  const { review } = stopped;
  const [original, child] = review.lineage.versions;
  const versions = (...rows: unknown[]) => ({ lineage: { ...review.lineage, versions: rows } });
  for (const change of [
    { lineage: stopped.active },
    { lineage: { ...review.lineage, rootRunId: child.runId } },
    versions({ ...original, ownerCancelled: true }, child),
    versions(original, { ...child, runId: original.runId.toUpperCase() }),
    versions(original, { ...child, runId: 'unknown' }),
    ...[undefined, null, false, 'true', 1].map(ownerCancelled => versions(original, { ...child, ownerCancelled })),
    ...[undefined, null, 'running', 'queued', 'completed'].flatMap(state => [
      versions(original, { ...child, runState: state }), versions(original, { ...child, status: state }),
    ]),
    { sources: { ...review.sources, lineage: 'unavailable' } },
    { issues: [{ ...review.issues[0], status: 'submitted' }] },
    { issues: [{ ...review.issues[0], runId: child.runId }] },
    { session: { ...review.session, state: 'submitting' } },
  ]) {
    const page = await renderRunPage({ sample: { ...stopped, review: { ...review, ...change } } });
    assert.ok(!page.summaries.includes('Request changes'), JSON.stringify(change));
    assert.ok(!page.buttons.includes(submit));
    assert.ok(!page.buttons.includes('Continue & re-run'));
    assert.ok(!page.text.includes('reuse the original inputs'));
  }
});

test('unreadable team Review offers recovery without falling through to the standalone composer', async () => {
  const { review, row } = stopped;
  const [original, child] = review.lineage.versions;
  for (const packet of [
    null,
    { ...review, run: { ...review.run, id: child.runId } },
    { ...review, lineage: { ...review.lineage, versions: [original, { ...child, runId: undefined }] } },
    { ...review, lineage: { ...review.lineage, versions: [original, original] } },
  ]) {
    const page = await renderRunPage({ sample: { ...stopped, review: packet } });
    assert.match(page.text, /Review couldn’t be loaded/);
    assert.ok(page.links.some(l => l.href === '/review/' + row.id && l.label === 'Retry review'));
    assert.ok(!page.buttons.includes(submit) && !page.buttons.includes('Continue & re-run'));
  }
  const standalone = await renderRunPage({ mode: 'files' });
  assert.deepEqual(standalone.buttons.filter(b => b === 'Continue & re-run'), ['Continue & re-run']);
});

test('a draft never unlocks a competing request, held run or unverified team input', async () => {
  for (const change of [
    { request: null }, { request: { ...team.request, input_bindings: {} } },
    { request: { ...team.request, user_id: 'another' } }, { request: { ...team.request, organization_id: 'another' } },
    { request: { ...team.request, kind: 'continue' } }, { request: { ...team.request, status: 'pending' } },
    { request: { ...team.request, run_id: 'another' } },
    { request: { ...team.request, input_bindings: { document: team.request.input_bindings.clean_csv } } },
    { request: { ...team.request, source: 'dashboard' } },
    { request: { ...team.request, input_bindings: { clean_csv: { ...team.request.input_bindings.clean_csv, sha256: 'bad' } } } },
    { lineage: null }, { lineage: { ok: true, lineage: { ...team.lineage.lineage, isAuthoritative: false } } },
    { lineage: { ok: true, lineage: { ...team.lineage.lineage, productionState: 'partial' } } },
    { review: { ...team.review, submission: {} } }, { review: { ...team.review, submission: undefined } },
    { review: { ...team.review, run: { ...team.review.run, holdKind: 'approval_before_action' } } },
    { review: { ...team.review, session: { ...team.review.session, state: 'submitting' } } },
    { review: { ...team.review, issues: [{ ...team.review.issues[0], status: 'submitted' }] } },
    { review: { ...team.review, issues: [{ ...team.review.issues[0], anchor: { ...team.review.issues[0].anchor, artifactSha256: 'a'.repeat(64) } }] } },
    { review: { ...team.review, lineage: { ...team.after.lineage, versions: team.after.lineage.versions.map((v, i) => i ? { ...v, runState: 'running' } : v) } } },
    ...['submission','issues','reviewer_resolutions','session','lineage','artifacts'].map(key =>
      ({ review: { ...team.review, sources: { ...team.review.sources, [key]: 'unavailable' } } })),
  ]) {
    const page = await renderRunPage({ sample: { ...team, ...change } });
    assert.ok(!page.buttons.includes(submit), JSON.stringify(change));
    assert.ok(!page.text.includes('reuse the original inputs'), JSON.stringify(change));
  }
});

test('only an explicit new note crosses Continue once, with no draft, file or grant fields', async () => {
  const note = 'Keep the supporting workbook unchanged.';
  for (const refusal of [false, true]) {
    const target = refusal ? team.after.lineage.versions[1].runId : runId;
    const form = await render('run-continue-box.tsx', {
      runId: target, agentName: team.lineage.lineage.agentName, initialNote: note, presentation: 'finished',
    }, { backend: () => {
      if (refusal) throw team.revisionRefusal;
      return team.continuation.body;
    } });
    try {
      const action = form.getByText(submit);
      const wakes: Event[] = [];
      form.window.addEventListener('tukido-work-queued', event => wakes.push(event));
      await form.act(() => { (action as HTMLButtonElement).click(); (action as HTMLButtonElement).click(); });
      assert.equal(form.calls.backend.length, 1);
      assert.equal(wakes.length, refusal ? 0 : 1);
      assert.ok(wakes.every(event => !('detail' in event)), 'the wake carries no run or file data');
      const [call] = form.calls.backend;
      assert.equal(call.path, '/api/v2/me/run-requests');
      assert.deepEqual(JSON.parse(JSON.stringify((call.init as { body: unknown }).body)),
        { kind: 'continue', source: 'dashboard', runId: target, note });
      if (refusal) {
        assert.match(form.text(), /verify the original team delivery.*Open the original result in Work.*Nothing was queued/);
        assert.equal(form.document.querySelector('textarea')?.value, note);
        assert.doesNotMatch(form.text(), /Queued —|Retry/);
      } else {
        assert.match(form.text(), /Queued — continuing this run/);
        assert.equal(team.continuation.body.request.origin_review_session_id, null);
        assert.deepEqual(team.continuation.body.request.input_bindings, team.request.input_bindings);
        assert.deepEqual(team.continuation.body.request.review_artifact_manifest.map(a => a.artifactId), team.review.artifacts.map(a => a.id));
      }
    } finally { form.cleanup(); }
  }
});

test('the same form wakes for fresh work only, including an explicit Review requeue', async () => {
  const body = team.continuation.body;
  for (const receipt of [
    body, queue.retry,
    { ...body, alreadyQueued: true }, { ...body, idempotent: true }, { ...body, replayed: true },
    { ...body, request: { ...body.request, status: 'consumed' } },
    { ...body, request: { ...body.request, run_id: 'different-run' } }, queue.run,
    { ...queue.retry, reviewRetry: { ...queue.retry.reviewRetry, alreadyQueued: true } },
    { ...queue.retry, reviewRetry: { ...queue.retry.reviewRetry, requeued: false } },
    { ...queue.retry, reviewRetry: { ...queue.retry.reviewRetry, readbackPending: true } },
  ]) {
    const form = await render('run-continue-box.tsx', { runId, agentName: 'Deck', inChat: true, initialNote: 'Edit title' },
      { backend: () => receipt });
    try {
      let wakes = 0;
      form.window.addEventListener('tukido-work-queued', () => wakes++);
      await form.click(form.getByText('Send & continue'));
      assert.equal(form.calls.backend.length, 1);
      assert.equal(wakes, receipt === body || receipt === queue.retry ? 1 : 0);
    } finally { form.cleanup(); }
  }
});

test('a lost or incomplete continuation response keeps the note and does not wake or resubmit', async () => {
  const body = team.continuation.body;
  for (const receipt of [null, { ...body, ok: false }, { ...body, request: null },
    { ...body, request: { ...body.request, id: ' ' } }, new Error('lost response')]) {
    const form = await render('run-continue-box.tsx', { runId, agentName: 'Deck', presentation: 'finished', initialNote: 'Edit title' },
      { backend: () => { if (receipt instanceof Error) throw receipt; return receipt; } });
    try {
      let wakes = 0;
      form.window.addEventListener('tukido-work-queued', () => wakes++);
      await form.click(form.getByText(submit));
      assert.equal(form.calls.backend.length, 1);
      assert.equal(wakes, 0);
      assert.equal(form.calls.refresh, 0);
      assert.equal(form.document.querySelector('textarea')?.value, 'Edit title');
      assert.doesNotMatch(form.text(), /Queued —/);
    } finally { form.cleanup(); }
  }
});
