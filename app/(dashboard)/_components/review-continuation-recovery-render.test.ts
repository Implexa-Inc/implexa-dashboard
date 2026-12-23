// node --test "app/(dashboard)/_components/review-continuation-recovery-render.test.ts"
//
// THE RECOVERY SURFACE, ACTUALLY RENDERED.
//
// The 2026-08-11 defect the Dashboard owned was not a wrong string. It was that
// three genuinely different situations — "it is still running", "we cannot prove
// the last attempt ended", "you can retry now" — all reached the user as the
// same grey sentence beside a text box, with nothing to click. A source regex
// would happily pass a panel that computed the right state and rendered the
// wrong control, so these MOUNT the component and read the DOM.
//
// The two properties that cannot be checked any other way:
//   • a refused retry must never render as Queued;
//   • a refusal must never cost the user their note.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { render } from '../../../lib/test/render.ts';
import queue from '../../../lib/test/fixtures/confirmed-work-queue.json' with { type: 'json' };

const REQUEST = '76669b5c-bb85-4785-820a-6103cbc90316';
const SUBMISSION = 'a406aa35-614c-44e9-a6c5-daddb960d52f';

const stateReply = (state: string, extra: Record<string, unknown> = {}) =>
  (path: string) => {
    if (path.includes('/recovery-state')) return { ok: true, state, ...extra };
    return { ok: true };
  };

for (const extra of [{}, { runId: 'child' }, { runId: 'child', artifactId: 'output' }, { deliveryVerified: true, runId: 'child' }]) {
  test(`legacy or incomplete completed response cannot announce delivery: ${JSON.stringify(extra)}`, async () => {
    let completed = 0;
    const rendered = await render('review-continuation-recovery.tsx', { requestId: REQUEST, onCompleted: () => { completed++; } }, { backend: stateReply('completed', extra) });
    try {
      assert.match(rendered.text(), /not yet verified/i);
      assert.equal(completed, 0);
      assert.equal(rendered.queryByText(/^Retry revision$/) === null, true);
      assert.equal(rendered.queryByText(/^Open the revised result$/) === null, true);
      assert.ok(rendered.queryByText(/^Check again$/));
    } finally { rendered.cleanup(); }
  });
}

test('verified delivery opens the exact child and does not claim Manager proof', async () => {
  const completed: unknown[] = [];
  const rendered = await render('review-continuation-recovery.tsx', { requestId: REQUEST, onCompleted: (r: unknown) => completed.push(r) }, {
    backend: stateReply('completed', { deliveryVerified: true, runId: 'child', artifactId: 'output', completedAt: '2026-09-04T00:00:00Z' }),
  });
  try {
    assert.equal(completed.length, 1);
    assert.equal(rendered.getByText(/^Open the revised result$/).getAttribute('href'), '/review/child');
    assert.match(rendered.text(), /Manager proof are reported separately/);
    assert.doesNotMatch(rendered.text(), /Your feedback was applied/);
    assert.equal(rendered.queryByText(/^Retry revision$/) === null, true);
  } finally { rendered.cleanup(); }
});

test('settling response allows a read refresh without offering another execution', async () => {
  const methods: string[] = [];
  const rendered = await render('review-continuation-recovery.tsx', { requestId: REQUEST }, {
    backend: (path: string, options: { method?: string }) => {
      methods.push(options?.method || 'GET');
      return { ok: true, state: 'settling' };
    },
  });
  try {
    await rendered.click(rendered.getByText(/^Check again$/));
    assert.ok(methods.length >= 2); assert.ok(methods.every(m => m === 'GET'));
    assert.equal(rendered.queryByText(/^Retry revision$/) === null, true);
  } finally { rendered.cleanup(); }
});

test('a still-running revision says WAIT and offers no retry at all', async () => {
  const rendered = await render('review-continuation-recovery.tsx', { requestId: REQUEST }, {
    backend: stateReply('running'),
  });
  try {
    assert.match(rendered.text(), /still running/i);
    assert.equal(rendered.queryByText(/retry/i) === null, true,
      'offering a retry while something is genuinely working is the one thing the guard exists to prevent');
    assert.match(rendered.text(), /Nothing new was queued/i);
  } finally { rendered.cleanup(); }
});

test('a pending launch never promises a retry and unlocks only on a fresh server response', async () => {
  let reads = 0;
  const rendered = await render('review-continuation-recovery.tsx', { requestId: REQUEST }, {
    backend: (path: string) => {
      assert.match(path, /recovery-state/, 'the waiting surface must never POST');
      reads += 1;
      return reads === 1
        ? { ok: true, state: 'running', reason: 'review_continuation_launch_window_open',
          attempt: { launchAttemptId: 'attempt', ackDeadline: new Date(Date.now() + 20).toISOString() } }
        : { ok: true, state: 'retryable', attempt: null };
    },
  });
  try {
    assert.match(rendered.text(), /refresh attempt details to check the status/i);
    assert.match(rendered.text(), /Checking revision progress/);
    assert.doesNotMatch(rendered.text(), /retry will become available|ready to retry/i);
    assert.doesNotMatch(rendered.text(), /This revision is still running/);
    assert.equal(rendered.queryByText(/^Retry revision$/) === null, true);
    await rendered.act(() => new Promise((resolve) => setTimeout(resolve, 400)));
    assert.ok(rendered.queryByText(/^Retry revision$/), 'the server is reread after the proof deadline');
    assert.equal(reads, 2);
  } finally { rendered.cleanup(); }
});

test('a failed deadline refresh retries without exposing Retry', async () => {
  let reads = 0;
  const rendered = await render('review-continuation-recovery.tsx', { requestId: REQUEST }, {
    backend: () => {
      reads += 1;
      if (reads === 1) return { ok: true, state: 'running', reason: 'review_continuation_launch_window_open',
        attempt: { launchAttemptId: 'attempt', ackDeadline: new Date(Date.now() + 20).toISOString() } };
      if (reads === 2) throw new Error('temporary read failure');
      return { ok: true, state: 'retryable', attempt: null };
    },
  });
  try {
    await rendered.act(() => new Promise((resolve) => setTimeout(resolve, 400)));
    assert.equal(rendered.queryByText(/^Retry revision$/) === null, true);
    await rendered.act(() => new Promise((resolve) => setTimeout(resolve, 1_100)));
    assert.ok(rendered.queryByText(/^Retry revision$/));
    assert.equal(reads, 3);
  } finally { rendered.cleanup(); }
});

test('launch-window automatic reads are finitely budgeted and never start before the deadline', () => {
  const source = readFileSync(new URL('./review-continuation-recovery.tsx', import.meta.url), 'utf8');
  assert.match(source, /LAUNCH_WINDOW_REFRESH_RETRIES_MS\s*=\s*\[1_000, 3_000, 10_000\]/);
  assert.match(source, /deadlineMs\s*-\s*Date\.now\(\)\s*\+\s*250/);
  assert.doesNotMatch(source, /Math\.min\(5\s*\*\s*60_000,\s*deadlineMs/);
});

test('an unverifiable attempt names the restart AND the retry — the state_unknown case', async () => {
  const rendered = await render('review-continuation-recovery.tsx', { requestId: REQUEST }, {
    backend: stateReply('unverifiable', {
      legacy: true, attempt: { executor: 'codex', consequentialWorkStarted: false },
    }),
  });
  try {
    const text = rendered.text();
    assert.match(text, /Couldn’t verify the previous revision/i);
    assert.match(text, /If the revisions were not applied in the previous run, you can retry this revision\./i);
    assert.match(text, /quit .*ChatGPT \/ Codex.* and open it again/i,
      'the action the user had already taken must be the action the product names');
    assert.match(text, /don’t re-enter anything/i, 'and their review is reused, not retyped');
    assert.ok(rendered.queryByText(/^Retry revision$/),
      'the recovery action must be a control, not a sentence');
    assert.doesNotMatch(text, /^Queued$/im, 'and nothing may claim the revision is queued');
  } finally { rendered.cleanup(); }
});

test('a proven-ended attempt offers a plain retry and says no edits were made', async () => {
  const rendered = await render('review-continuation-recovery.tsx', { requestId: REQUEST }, {
    backend: stateReply('retryable', {
      attempt: { executor: 'codex', endedAt: '2026-08-11T04:00:00Z', consequentialWorkStarted: false },
    }),
  });
  try {
    assert.match(rendered.text(), /Ready to retry/i);
    assert.match(rendered.text(), /made no edits/i);
    assert.ok(rendered.queryByText(/^Retry revision$/));
  } finally { rendered.cleanup(); }
});

test('a cancelled revision offers new work, never a retry', async () => {
  const rendered = await render('review-continuation-recovery.tsx', { requestId: REQUEST }, {
    backend: stateReply('cancelled'),
  });
  try {
    assert.match(rendered.text(), /cancelled/i);
    assert.equal(rendered.queryByText(/^Retry revision$/) === null, true);
    assert.equal(rendered.queryByText(/I restarted/) === null, true);
  } finally { rendered.cleanup(); }
});

test('only a cancelled server state offers the feedback draft action', async () => {
  for (const state of ['running', 'settling', 'unverifiable', 'retryable', 'queued', 'completed', 'cancelled']) {
    let amendments = 0;
    const rendered = await render('review-continuation-recovery.tsx', {
      requestId: REQUEST, onAmendCancelled: async () => { amendments++; },
    }, { backend: stateReply(state) });
    try {
      const action = rendered.queryByText(/^Open a new draft with this feedback$/);
      assert.equal(Boolean(action), state === 'cancelled');
      if (action) {
        await rendered.click(action);
        assert.equal(amendments, 1);
        assert.equal(rendered.calls.backend.some(c => c.path.includes('/recover-review-continuation')), false);
        assert.equal(rendered.document.querySelector('[data-recovery-state="queued"]') === null, true);
      }
    } finally { rendered.cleanup(); }
  }
});

test('a refused draft action retains cancellation and permits another deliberate attempt', async () => {
  let attempts = 0;
  const rendered = await render('review-continuation-recovery.tsx', {
    requestId: REQUEST, onAmendCancelled: async () => { attempts++; throw new Error('refused'); },
  }, { backend: stateReply('cancelled') });
  try {
    await rendered.click(rendered.getByText(/^Open a new draft with this feedback$/));
    assert.match(rendered.text(), /Your submitted feedback is unchanged/);
    assert.ok(rendered.document.querySelector('[data-recovery-state="cancelled"]'));
    await rendered.click(rendered.getByText(/^Open a new draft with this feedback$/));
    assert.equal(attempts, 2);
  } finally { rendered.cleanup(); }
});

test('a saved review waiting for verification retires a stale retry button even if refresh fails', async () => {
  // Captured from recoverReviewContinuationRequest in chat-video-review.postgres.test.js.
  const refusal = {
    ok: false, reason: 'review_continuation_delivery_verification_required',
    error: 'review_continuation_delivery_verification_required', requestId: 'a2f70abc-eb58-4172-9c13-f777aa71d28c',
  };
  let reads = 0, posts = 0;
  const rendered = await render('review-continuation-recovery.tsx', { requestId: refusal.requestId }, {
    backend: (path: string) => {
      if (path.includes('/recovery-state')) {
        if (++reads === 1) return stateReply('retryable')(path);
        throw new Error('read unavailable');
      }
      posts++;
      throw Object.assign(new Error(refusal.error), { status: 409, body: refusal });
    },
  });
  try {
    await rendered.click(rendered.getByText(/^Retry revision$/));
    assert.ok(!rendered.queryByText(/^Retry revision$/), 'a verification refusal must retire the retry button');
    assert.match(rendered.text(), /verify the revised result/i);
    await rendered.click(rendered.getByText(/^Check again$/));
    assert.ok(!rendered.queryByText(/^Retry revision$/), 'a verification refusal must retire the retry button');
    assert.equal(posts, 1);
  } finally { rendered.cleanup(); }
});

test('NO FALSE QUEUED: a refused retry leaves the panel on its refusal, not on Queued', async () => {
  // The exact regression this whole lane exists to prevent, at the UI layer: a
  // click that the backend refused must not paint success.
  let calls = 0;
  const rendered = await render('review-continuation-recovery.tsx', { requestId: REQUEST }, {
    backend: (path: string) => {
      if (path.includes('/recovery-state')) return { ok: true, state: 'unverifiable', legacy: true };
      calls += 1;
      const error = new Error('review_continuation_still_running') as Error & { status: number; body: unknown };
      error.status = 409;
      error.body = { ok: false, reason: 'review_continuation_still_running', requestId: REQUEST };
      throw error;
    },
  });
  try {
    await rendered.click(rendered.getByText(/^Retry revision$/));
    assert.equal(calls, 1, 'the retry was attempted');
    const text = rendered.text();
    assert.doesNotMatch(text, /lands in your inbox/i, 'a refused retry must not render the queued confirmation');
    assert.match(text, /still running/i, 'it must render the refusal it actually received');
    assert.equal(rendered.document.querySelector('[data-recovery-state="queued"]') === null, true);
  } finally { rendered.cleanup(); }
});

test('a SUCCESSFUL retry renders Queued — and only then', async () => {
  const rendered = await render('review-continuation-recovery.tsx', { requestId: REQUEST }, {
    backend: (path: string) => {
      if (path.includes('/recovery-state')) return { ok: true, state: 'unverifiable', legacy: true };
      return queue.retry;
    },
  });
  let wakes = 0;
  rendered.window.addEventListener('tukido-work-queued', () => wakes++);
  try {
    assert.equal(rendered.document.querySelector('[data-recovery-state="queued"]') === null, true);
    await rendered.click(rendered.getByText(/^Retry revision$/));
    assert.equal(wakes, 1);
    assert.ok(rendered.document.querySelector('[data-recovery-state="queued"]'));
    assert.match(rendered.text(), /Queued with your original review submission/i);
  } finally { rendered.cleanup(); }
});

test('a replayed or mismatched recovery receipt cannot wake Desktop', async () => {
  for (const receipt of [
    { ...queue.retry, reviewRetry: { ...queue.retry.reviewRetry, alreadyQueued: true } },
    { ...queue.retry, request: queue.run.request },
    { ...queue.retry, ok: false },
    { ...queue.retry, request: undefined },
  ]) {
    const rendered = await render('review-continuation-recovery.tsx', { requestId: REQUEST }, {
      backend: path => path.includes('/recovery-state') ? { ok: true, state: 'retryable' } : receipt,
    });
    try {
      let wakes = 0;
      rendered.window.addEventListener('tukido-work-queued', () => wakes++);
      await rendered.click(rendered.getByText(/^Retry revision$/));
      assert.equal(wakes, 0);
      if (receipt.request?.id !== REQUEST || !receipt.ok) {
        assert.doesNotMatch(rendered.text(), /Queued with your original/);
      }
    } finally { rendered.cleanup(); }
  }
});

test('the retry carries the user’s note, so the review is never re-entered', async () => {
  const seen: Array<{ path: string; init: unknown }> = [];
  const rendered = await render('review-continuation-recovery.tsx', {
    requestId: REQUEST, note: 'tighten the pause at five seconds',
  }, {
    backend: (path: string, init: unknown) => {
      seen.push({ path, init });
      if (path.includes('/recovery-state')) return { ok: true, state: 'retryable', attempt: { executor: 'codex' } };
      return queue.retry;
    },
  });
  try {
    await rendered.click(rendered.getByText(/^Retry revision$/));
    const post = seen.find((c) => c.path.includes('/recover-review-continuation'));
    assert.ok(post, 'the recovery endpoint must be the one addressed');
    assert.match(post!.path, new RegExp(REQUEST), 'and it must name the exact request that was refused');
    assert.equal((post!.init as { body?: { note?: string } }).body?.note, 'tighten the pause at five seconds');
  } finally { rendered.cleanup(); }
});

test('an unreadable recovery state renders nothing rather than inventing one', async () => {
  const rendered = await render('review-continuation-recovery.tsx', { requestId: REQUEST }, {
    backend: () => { throw new Error('network down'); },
  });
  try {
    assert.equal(rendered.text().trim(), '',
      'a failed read is not a state; guessing one here would be the same class of bug as guessing a process ended');
  } finally { rendered.cleanup(); }
});

test('validated terminal files are reviewable while automatic checks remain inconclusive', async () => {
  // Producer output from reviewContinuationRecoveryState in the Backend delivery suite.
  const actual = JSON.parse(readFileSync(new URL('../../../lib/test/fixtures/review-files-state.json', import.meta.url), 'utf8'));
  let completed = 0;
  const rendered = await render('review-continuation-recovery.tsx', { requestId: REQUEST, onCompleted: () => { completed++; } },
    { backend: () => actual });
  try {
    assert.match(rendered.text(), /Revised files ready for review/);
    assert.match(rendered.text(), /couldn’t verify every requested change/);
    assert.equal(rendered.getByText(/^Review revised files$/).getAttribute('href'), `/review/${actual.fileReviewRunId}`);
    await rendered.click(rendered.getByText(/^Refresh attempt details$/));
    assert.equal(completed, 0);
    assert.doesNotMatch(rendered.text(), /retry revision|revision is complete|feedback was applied/i);
    assert.ok(rendered.calls.backend.every(call => !call.init?.method || call.init.method === 'GET'));
  } finally { rendered.cleanup(); }
});

test('a run pointer or malformed review hint alone never claims revised files', async () => {
  for (const extra of [{ runId: REQUEST }, { fileReviewRunId: '../outside' }]) {
    const rendered = await render('review-continuation-recovery.tsx', { requestId: REQUEST },
      { backend: stateReply('settling', extra) });
    try {
      assert.match(rendered.text(), /Revised delivery is not yet verified/);
      assert.equal(rendered.queryByText(/^Review revised files$/) === null, true);
    } finally { rendered.cleanup(); }
  }
});

// Full schema 0773 → 0774. The same submission has an ended first attempt,
// a new launch, and then an open attempt after the startup deadline.
const recovery = JSON.parse(readFileSync(new URL('../../../lib/test/fixtures/review-retry-postgres.json', import.meta.url), 'utf8'));
const readyFiles = JSON.parse(readFileSync(new URL('../../../lib/test/fixtures/review-files-state.json', import.meta.url), 'utf8'));

test('new evidence supersedes a queue receipt without a second submission', async () => {
  let reply = recovery.before, posts = 0;
  const view = await render('review-continuation-recovery.tsx', { requestId: REQUEST }, {
    backend: path => {
      if (path.includes('/recovery-state')) return reply;
      posts++;
      return queue.retry;
    },
  });
  try {
    await view.click(view.getByText(/^Retry revision$/));
    const refresh = () => view.click(view.getByText(/^Refresh attempt details$/));
    assert.match(view.text(), /Queued with/);
    reply = recovery.live;
    await refresh();
    assert.match(view.text(), /Checking revision progress/);
    reply = recovery.later;
    await refresh();
    assert.doesNotMatch(view.text(), /Queued with|Retry revision|Fully quit/i);
    assert.match(view.text(), /hasn’t confirmed that this attempt ended/);
    reply = readyFiles;
    await refresh();
    assert.equal(view.getByText(/^Review revised files$/).getAttribute('href'), '/review/' + readyFiles.fileReviewRunId);
    assert.equal(posts, 1);
  } finally { view.cleanup(); }
});

test('a queued revision checks again automatically and stops at a file receipt', async () => {
  let reads = 0;
  const view = await render('review-continuation-recovery.tsx', { requestId: REQUEST }, {
    backend: path => path.includes('/recovery-state') ? (++reads === 1 ? recovery.before : readyFiles) : queue.retry,
  });
  try {
    const timers: Array<() => unknown> = [];
    const original = view.window.setTimeout;
    view.window.setTimeout = ((fn: () => unknown, delay = 0) => delay >= 2000 ? timers.push(fn) : original.call(view.window, fn, delay)) as typeof original;
    await view.click(view.getByText(/^Retry revision$/));
    assert.equal(timers.length, 1);
    await view.act(async () => { await timers.shift()!(); });
    assert.match(view.text(), /Revised files ready for review/);
    assert.equal(reads, 2);
    assert.equal(view.calls.backend.length, 3);
    view.window.setTimeout = original;
  } finally { view.cleanup(); }
});

test('a pending retry cannot announce success and a slow pre-retry refresh cannot undo its receipt', async () => {
  let reads = 0, posts = 0, wakes = 0;
  let releasePost!: () => void, releaseGet!: () => void;
  const slow = new Promise(resolve => { releaseGet = () => resolve(recovery.before); });
  const receipt = new Promise(resolve => { releasePost = () => resolve(queue.retry); });
  const view = await render('review-continuation-recovery.tsx', { requestId: REQUEST }, {
    backend: path => {
      if (path.includes('/recovery-state')) return ++reads === 1 ? recovery.before : slow;
      posts++;
      return receipt;
    },
  });
  view.window.addEventListener('tukido-work-queued', () => wakes++);
  try {
    await view.click(view.getByText(/^Refresh attempt details$/));
    await view.click(view.getByText(/^Retry revision$/));
    assert.equal(posts, 1);
    assert.equal(wakes, 0);
    assert.equal(view.document.querySelector('[data-recovery-state="queued"]') === null, true);
    await view.act(releasePost);
    assert.equal(wakes, 1);
    assert.match(view.text(), /Queued with/);
    await view.act(releaseGet);
    assert.match(view.text(), /Queued with/);
    assert.equal(reads, 2);
  } finally { view.cleanup(); }
});
