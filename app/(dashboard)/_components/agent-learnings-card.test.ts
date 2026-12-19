import test from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../../../lib/test/render.ts';

const ready = { ok: true, source: 'ready',
  selectedVersion: { id: 'agent-version-13', version: 13, taskSignatureDigest: 'b'.repeat(64) },
  suggested: [], active: [] };

test('only the latest explicitly disabled rule can be enabled through its exact version digest', async () => {
  const item = { ruleVersionId: 'version-2', ruleId: 'rule-1', version: 2, state: 'disabled',
    action: 'disable', versionDigest: 'd'.repeat(64), latest: true,
    suggestedAt: null, approvedAt: null, runs: [] };
  const payload = { ...ready, history: [item] };
  const rendered = await render('agent-learnings-card.tsx', {
    canInspectOwnLearningInfluence: true, slug: 'video/agent', initialPayload: payload, initialSource: 'ready',
  }, { backend() { return payload; } });
  try {
    await rendered.click(rendered.getByText('Enable rule'));
    const writes = rendered.calls.backend.filter((call) => (call.init as { method?: string })?.method === 'POST');
    assert.equal(writes.length, 1);
    assert.equal(writes[0].path, '/api/v2/agents/video%2Fagent/learning-influence/rules/rule-1/enable');
    assert.equal(JSON.stringify((writes[0].init as { body?: unknown }).body), JSON.stringify({ versionDigest: 'd'.repeat(64) }));
    assert.ok((writes[0].init as { jwt?: string }).jwt);
  } finally { rendered.cleanup(); }
  for (const change of [{ latest: false }, { latest: undefined }, { state: 'revoked' },
    { action: 'undo' }, { versionDigest: null }, { versionDigest: 'bad' }]) {
    const p = { ...ready, history: [{ ...item, ...change }] };
    const r = await render('agent-learnings-card.tsx', {
      canInspectOwnLearningInfluence: true, slug: 'video-agent', initialPayload: p, initialSource: 'ready',
    }, { backend() { return p; } });
    try { assert.equal(r.queryByText('Enable rule'), null); }
    finally { r.cleanup(); }
  }
});
const oneRunSuggestion = {
  id: 'candidate-1', candidateKey: 'a'.repeat(64), ruleClass: 'preference', polarity: 'positive',
  summary: 'Time text and animations to the spoken narration.',
  instruction: 'Align text and animation timing precisely with the spoken narration.',
  scope: { kind: 'private_agent', agentSlug: 'video-agent', agentFamilyId: 'family-1',
    taskSignatureDigest: 'b'.repeat(64), stepIndex: null, capabilityIdentity: null, toolIdentity: null },
  evidenceCount: 1, recurrenceCount: 1, taskCoverage: 1, contradictionCount: 0,
  eligible: false, eligibilityReason: 'insufficient_recurrence',
};

const proposal = { requestId: '11111111-1111-4111-8111-111111111111',
  issueId: '22222222-2222-4222-8222-222222222222', category: 'factuality',
  ruleClass: 'preference', polarity: 'negative',
  rule: 'Keep diagnostic timing readouts out of audience-facing content.' };
const proposalReceipt = { ok: true, status: 'suggested', active: false, created: true,
  candidateId: '33333333-3333-4333-8333-333333333333', candidateKey: 'a'.repeat(64) };

async function fillProposal(rendered: Awaited<ReturnType<typeof render>>, values = proposal) {
  await rendered.click(rendered.getByText('Propose from a Review issue'));
  const inputs = rendered.document.querySelectorAll('input');
  await rendered.act(() => {
    const setInput = Object.getOwnPropertyDescriptor(rendered.window.HTMLInputElement.prototype, 'value')!.set!;
    for (const [index, value] of [values.requestId, values.issueId].entries()) {
      setInput.call(inputs[index], value);
      inputs[index].dispatchEvent(new rendered.window.Event('input', { bubbles: true }));
    }
    const textarea = rendered.document.querySelector('textarea')!;
    Object.getOwnPropertyDescriptor(rendered.window.HTMLTextAreaElement.prototype, 'value')!.set!.call(textarea, values.rule);
    textarea.dispatchEvent(new rendered.window.Event('input', { bubbles: true }));
  });
}
async function submitProposal(rendered: Awaited<ReturnType<typeof render>>) {
  await rendered.act(() => rendered.document.querySelector('form')!.dispatchEvent(
    new rendered.window.Event('submit', { bubbles: true, cancelable: true })));
}

test('owner proposal records only an inert suggestion through the agent-bound API, including replay', async () => {
  for (const created of [true, false]) {
    const calls: Array<{ path: string; body?: unknown; method?: string; jwt?: string }> = [];
    const rendered = await render('agent-learnings-card.tsx', {
      canInspectOwnLearningInfluence: true, slug: 'video/agent', initialPayload: ready, initialSource: 'ready',
    }, { backend(path, init) {
      calls.push({ path, ...(init as object) });
      return path.endsWith('/propose') ? { ...proposalReceipt, created } : ready;
    } });
    try {
      await fillProposal(rendered); await submitProposal(rendered);
      const writes = calls.filter((call) => call.method === 'POST');
      assert.equal(writes.length, 1);
      assert.equal(writes[0].path, '/api/v2/agents/video%2Fagent/learning-influence/propose');
      assert.equal(JSON.stringify(writes[0].body), JSON.stringify(proposal));
      assert.ok(writes[0].jwt, 'uses the existing session auth path');
      assert.match(rendered.text(), /Suggestion recorded|Existing suggestion linked/);
      assert.match(rendered.text(), /not active or approved/);
      assert.equal(rendered.document.querySelector('[role="dialog"]'), null);
      assert.ok(calls.filter((call) => call.path.endsWith('/learning-influence')).length >= 2, 'refreshes the server-owned candidate list');
    } finally { rendered.cleanup(); }
  }
});

test('owner proposal refuses unverifiable or active responses without showing success or approving', async () => {
  for (const result of [{ ok: false, error: 'wrong owner' }, { ...proposalReceipt, active: true },
    { ...proposalReceipt, candidateId: null }, { ...proposalReceipt, candidateKey: '' }]) {
    const rendered = await render('agent-learnings-card.tsx', {
      canInspectOwnLearningInfluence: true, slug: 'video-agent', initialPayload: ready, initialSource: 'ready',
    }, { backend(path) { return path.endsWith('/propose') ? result : ready; } });
    try {
      await fillProposal(rendered); await submitProposal(rendered);
      assert.match(rendered.text(), /proposal result could not be verified/);
      assert.doesNotMatch(rendered.text(), /Suggestion recorded|Existing suggestion linked/);
      assert.ok(rendered.document.querySelector('[role="dialog"]'));
    } finally { rendered.cleanup(); }
  }
});

test('owner proposal validates IDs and general rule before a write; unavailable source exposes no action', async () => {
  for (const values of [{ ...proposal, requestId: 'not-an-id' }, { ...proposal, rule: 'short' }]) {
    const rendered = await render('agent-learnings-card.tsx', {
      canInspectOwnLearningInfluence: true, slug: 'video-agent', initialPayload: ready, initialSource: 'ready',
    }, { backend() { return ready; } });
    try {
      await fillProposal(rendered, values); await submitProposal(rendered);
      assert.equal(rendered.calls.backend.filter((call) => (call.init as { method?: string })?.method === 'POST').length, 0);
      assert.ok(rendered.document.querySelector('[role="alert"]'));
    } finally { rendered.cleanup(); }
  }
  const rendered = await render('agent-learnings-card.tsx', {
    canInspectOwnLearningInfluence: true, slug: 'video-agent', initialPayload: null, initialSource: 'unavailable',
  }, { backend() { return { ok: false }; } });
  try { assert.equal(rendered.queryByText('Propose from a Review issue'), null); }
  finally { rendered.cleanup(); }
});

test('historical feedback analysis posts to the agent-bound backfill and refreshes suggestions', async () => {
  const responses: Array<{ path: string; method?: string }> = [];
  const rendered = await render('agent-learnings-card.tsx', {
    canInspectOwnLearningInfluence: true, slug: 'video-agent', initialPayload: ready, initialSource: 'ready',
  }, {
    backend(path, init) {
      const method = (init as { method?: string })?.method;
      responses.push({ path, method });
      if (path.endsWith('/backfill')) return {
        ok: true, source: 'ready', scannedEvidence: 103, agentEvidence: 87,
        matchedEvidence: 42, proposals: 58, createdCandidates: 6,
        attachedEvidence: 42, replaySafe: true,
      };
      return ready;
    },
  });
  try {
    await rendered.click(rendered.getByText('Analyze past feedback'));
    assert.ok(responses.some(({ path, method }) =>
      path === '/api/v2/agents/video-agent/learning-influence/backfill' && method === 'POST'));
    assert.match(rendered.text(), /42 of 87 implemented feedback items matched reviewed patterns/);
    assert.match(rendered.text(), /6 new suggestions and 42 new evidence links were added without duplicates/);
  } finally { rendered.cleanup(); }
});

test('an unverifiable backfill result fails closed and never reports analysis success', async () => {
  const rendered = await render('agent-learnings-card.tsx', {
    canInspectOwnLearningInfluence: true, slug: 'video-agent', initialPayload: ready, initialSource: 'ready',
  }, {
    backend(path) {
      if (path.endsWith('/backfill')) return {
        ok: true, source: 'ready', scannedEvidence: 103, agentEvidence: 87,
        matchedEvidence: 42, proposals: 58, createdCandidates: -1,
        attachedEvidence: 42, replaySafe: true,
      };
      return ready;
    },
  });
  try {
    await rendered.click(rendered.getByText('Analyze past feedback'));
    assert.match(rendered.text(), /Historical feedback analysis returned an unverifiable result/);
    assert.doesNotMatch(rendered.text(), /implemented feedback items matched reviewed patterns/);
  } finally { rendered.cleanup(); }
});

test('a legacy payload without selected-version eligibility authority fails closed', async () => {
  const rendered = await render('agent-learnings-card.tsx', {
    canInspectOwnLearningInfluence: true, slug: 'video-agent', initialPayload: null, initialSource: 'loading',
  }, { backend() { return { ok: true, source: 'ready', suggested: [], active: [] }; } });
  try {
    await rendered.act(async () => { await Promise.resolve(); await Promise.resolve(); });
    assert.match(rendered.text(), /could not be verified/i);
    assert.doesNotMatch(rendered.text(), /No active approved rules/);
  } finally { rendered.cleanup(); }
});

test('an edited one-run suggestion atomically approves the replacement text', async () => {
  const calls: Array<{ path: string; body?: unknown }> = [];
  const payload = { ...ready, suggested: [oneRunSuggestion] };
  const rendered = await render('agent-learnings-card.tsx', {
    canInspectOwnLearningInfluence: true, slug: 'video-agent', initialPayload: payload, initialSource: 'ready',
  }, {
    backend(path, init) {
      calls.push({ path, body: (init as { body?: unknown })?.body });
      return path.endsWith('/refine-and-approve')
        ? { ok: true, approved: true, candidateId: 'candidate-2', ruleId: 'rule-1', version: 1 }
        : payload;
    },
  });
  try {
    assert.match(rendered.text(), /Only 1 independent run supports this suggestion/);
    await rendered.click(rendered.getByText('Edit rule'));
    assert.match(rendered.text(), /does not manufacture another supporting run/);
    const buttonLabels = Array.from(rendered.document.querySelectorAll('button')).map((button) => button.textContent?.trim());
    assert.equal(buttonLabels.includes('Approve anyway'), false, 'the original candidate must not remain separately approvable while editing');
    const textarea = rendered.document.querySelector('textarea') as HTMLTextAreaElement;
    const refined = 'Align text and animation timing precisely with the spoken narration. Make sure animations start slightly after the narration, never before it.';
    await rendered.act(() => {
      const setter = Object.getOwnPropertyDescriptor(rendered.window.HTMLTextAreaElement.prototype, 'value')!.set!;
      setter.call(textarea, refined);
      textarea.dispatchEvent(new rendered.window.Event('input', { bubbles: true }));
    });
    await rendered.click(rendered.getByText('Save & approve'));
    const call = calls.find(({ path }) => path.endsWith('/candidates/candidate-1/refine-and-approve'));
    assert.ok(call);
    assert.equal(JSON.stringify(call.body), JSON.stringify({
      candidateKey: 'a'.repeat(64), instruction: refined, allowLowEvidence: true,
    }));
    assert.equal(calls.some(({ path }) => path.endsWith('/candidates/candidate-1/approve')), false,
      'editing must never activate the stale original candidate through a separate approval request');
  } finally { rendered.cleanup(); }
});

test('editing an active rule appends a new immutable version', async () => {
  const calls: Array<{ path: string; body?: unknown }> = [];
  const activeRule = {
    id: 'version-1', ruleId: 'rule-1', version: 1, versionDigest: 'd'.repeat(64),
    ruleClass: 'preference', instruction: oneRunSuggestion.instruction,
    scope: oneRunSuggestion.scope, evidenceIds: ['evidence-1'], lastAppliedRun: null,
    contradictionCount: 0, influenceState: 'active',
    eligibleForVersion: true, eligibilityReason: 'same_task_key_and_task_contract',
    compatibilityReceiptId: 'compatibility-1', targetWorkflowVersionId: 'agent-version-13',
  };
  const payload = { ...ready, active: [activeRule] };
  const rendered = await render('agent-learnings-card.tsx', {
    canInspectOwnLearningInfluence: true, slug: 'video-agent', initialPayload: payload, initialSource: 'ready',
  }, {
    backend(path, init) {
      calls.push({ path, body: (init as { body?: unknown })?.body });
      return path.endsWith('/rules/rule-1/refine')
        ? { ok: true, ruleId: 'rule-1', version: 2, instruction: 'replacement' }
        : payload;
    },
  });
  try {
    await rendered.click(rendered.getByText('Edit active rule'));
    assert.match(rendered.text(), /Saving appends v2/);
    assert.match(rendered.text(), /current version.*remain unchanged and auditable/);
    const textarea = rendered.document.querySelector('textarea') as HTMLTextAreaElement;
    const refined = 'Align text and animation timing precisely with the spoken narration. Make sure animations start slightly after the narration, never before it.';
    await rendered.act(() => {
      const setter = Object.getOwnPropertyDescriptor(rendered.window.HTMLTextAreaElement.prototype, 'value')!.set!;
      setter.call(textarea, refined);
      textarea.dispatchEvent(new rendered.window.Event('input', { bubbles: true }));
    });
    await rendered.click(rendered.getByText('Save new version'));
    const call = calls.find(({ path }) => path.endsWith('/rules/rule-1/refine'));
    assert.ok(call);
    assert.equal(JSON.stringify(call.body), JSON.stringify({ versionDigest: 'd'.repeat(64), instruction: refined }));
  } finally { rendered.cleanup(); }
});

test('an active rule that is ineligible for the selected version is never presented as influencing its runs', async () => {
  const activeRule = {
    id: 'version-legacy', ruleId: 'rule-legacy', version: 1, versionDigest: 'd'.repeat(64),
    ruleClass: 'preference', instruction: oneRunSuggestion.instruction,
    scope: oneRunSuggestion.scope, evidenceIds: ['evidence-1'], lastAppliedRun: null,
    contradictionCount: 0, influenceState: 'active', eligibleForVersion: false,
    eligibilityReason: 'task_identity_or_contract_changed', compatibilityReceiptId: null,
    targetWorkflowVersionId: 'agent-version-13',
  };
  const payload = { ...ready, active: [activeRule] };
  const rendered = await render('agent-learnings-card.tsx', {
    canInspectOwnLearningInfluence: true, slug: 'video-agent', initialPayload: payload, initialSource: 'ready',
  }, { backend() { return payload; } });
  try {
    assert.match(rendered.text(), /Active · Not eligible for agent v13/i);
    assert.match(rendered.text(), /will not be frozen or supplied to runs of v13/i);
    assert.doesNotMatch(rendered.text(), /Active · Eligible for agent v13/i);
  } finally { rendered.cleanup(); }
});

test('low-evidence override never unlocks contradicted or scoped suggestions', async () => {
  const blocked = [
    { ...oneRunSuggestion, id: 'contradicted', contradictionCount: 1 },
    { ...oneRunSuggestion, id: 'scoped', scope: { ...oneRunSuggestion.scope, toolIdentity: 'higgsfield.seedance' } },
  ];
  for (const item of blocked) {
    const payload = { ...ready, suggested: [item] };
    const rendered = await render('agent-learnings-card.tsx', {
      canInspectOwnLearningInfluence: true, slug: 'video-agent', initialPayload: payload, initialSource: 'ready',
    }, {
      backend() { return payload; },
    });
    try {
      const approve = Array.from(rendered.document.querySelectorAll('button'))
        .find((button) => button.textContent?.trim() === 'Approve') as HTMLButtonElement;
      assert.ok(approve);
      assert.equal(approve.disabled, true);
      assert.doesNotMatch(rendered.text(), /Approve anyway/);
    } finally { rendered.cleanup(); }
  }
});


test('customer and unknown author facts never fetch or expose the legacy rule panel', async () => {
  for (const fact of [false, null, undefined, 'true', 1]) {
    const r = await render('agent-learnings-card.tsx', {
      slug: 'video-agent', canInspectOwnLearningInfluence: fact, initialPayload: ready, initialSource: 'ready',
    }, { backend() { throw new Error('customer must not fetch author rules'); } });
    try {
      assert.equal(r.calls.backend.length, 0);
      assert.equal(r.text(), '');
      assert.equal(r.document.querySelector('button'), null);
    } finally { r.cleanup(); }
  }
});

test('changing to a customer unmounts author controls and does not fetch again', async () => {
  const r = await render('agent-learnings-card.tsx', {
    slug: 'video-agent', canInspectOwnLearningInfluence: true,
  }, { backend() { return ready; } });
  try {
    assert.ok(r.calls.backend.length > 0);
    const before = r.calls.backend.length;
    await r.rerender({ slug: 'video-agent', canInspectOwnLearningInfluence: false });
    assert.equal(r.text(), '');
    assert.equal(r.calls.backend.length, before);
  } finally { r.cleanup(); }
});

test('genuine author request failures remain unavailable rather than hidden', async () => {
  for (const status of [400, 503]) {
    const r = await render('agent-learnings-card.tsx', {
      slug: 'video-agent', canInspectOwnLearningInfluence: true,
    }, { backend() { throw new Error(`HTTP ${status}`); } });
    try {
      assert.ok(r.calls.backend.length > 0);
      assert.match(r.text(), /Learnings unavailable/);
      assert.equal((r.getByText('Actions disabled') as HTMLButtonElement).disabled, true);
    } finally { r.cleanup(); }
  }
});

test('a Coach link reveals the private rules panel only for the owner and exact anchor', async () => {
  for (const allowed of [true, false]) {
    const r = await render('agent-learnings-card.tsx',
      { slug: 'test-agent', canInspectOwnLearningInfluence: allowed }, { backend: () => ready });
    try {
      const panel = r.document.createElement('details');
      panel.id = 'agent-learnings';
      r.document.body.appendChild(panel);
      r.window.history.replaceState(null, '', '#other');
      r.window.dispatchEvent(new r.window.HashChangeEvent('hashchange'));
      assert.equal(panel.open, false);
      r.window.history.replaceState(null, '', '#agent-learnings');
      r.window.dispatchEvent(new r.window.HashChangeEvent('hashchange'));
      assert.equal(panel.open, allowed);
      if (!allowed) assert.equal(r.calls.backend.length, 0);
    } finally { r.cleanup(); }
  }
});
