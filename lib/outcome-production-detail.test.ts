// node --test lib/outcome-production-detail.test.ts
//
// The Dashboard's read side of the multi-agent Production contract. Same
// fail-closed discipline as outcome-production.ts: a drifted body comes back
// `null` so the page renders "we can't show this", never a confident page with
// an agent, a handoff, or an engine quietly missing.
//
// Plus the load path: ONE bounded server read for the whole page, a graceful
// degrade on a backend that predates the detail route, and a lineage read that
// can never break the run page it enriches.

import test from 'node:test';
import assert from 'node:assert/strict';
import fixture from '../test-fixtures/generated/outcome-orchestration.json' with { type: 'json' };
import { parseProduction } from './outcome-production.ts';
import {
  parseProductionDetail, parseLineage, parseLineageResponse,
  traceLabel, shouldPollDetail, nodeNeedsAttention,
} from './outcome-production-detail.ts';
import { loadOutcomeProductionDetail, loadProductionLineage } from './outcome-production-load.ts';

const RAW = fixture as unknown as Record<string, any>;
const ID = RAW.details.succeeded.id;

function parsed(name: string) {
  const raw = RAW.details[name];
  const production = parseProduction(raw);
  assert.ok(production, `${name} must parse as a production`);
  return { raw, production: production! };
}

function stubFetch(handler: (url: string) => { status: number; body: unknown }) {
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: unknown) => {
    const { status, body } = handler(String(url));
    return { ok: status >= 200 && status < 300, status, text: async () => JSON.stringify(body) };
  }) as typeof fetch;
  return () => { globalThis.fetch = original; };
}

// ── parsers ───────────────────────────────────────────────────────────

test('the producer\'s detail projection parses, whole', () => {
  for (const name of ['running', 'succeeded', 'partial', 'failed', 'cancelled']) {
    const { raw, production } = parsed(name);
    const detail = parseProductionDetail(raw, production);
    assert.ok(detail, `${name} must parse`);
    assert.equal(detail!.nodes.length, raw.nodes.length);
    assert.equal(detail!.handoffs.length, raw.handoffs.length);
    assert.equal(detail!.trace.length, raw.trace.length);
    // The monitor contract survives intact underneath the detail.
    assert.equal(detail!.id, production.id);
    assert.equal(detail!.settled, production.settled);
    assert.deepEqual(detail!.progress, production.progress);
  }
});

test('a node out of ordinal order is unreadable, not silently re-sorted', () => {
  const { raw, production } = parsed('succeeded');
  const drifted = structuredClone(raw);
  drifted.nodes.reverse();
  assert.equal(parseProductionDetail(drifted, production), null,
    'the page renders "Agent 1"/"Agent 2" from ordinals — a wrong order is a wrong page');
});

test('a saved specialist plan respects the same bounded size as its production', () => {
  const { production } = parsed('running');
  for (const count of [3, 4, 11, 12]) {
    const agents = Array.from({ length: count }, (_, ordinal) => `Agent ${ordinal + 1}`);
    const actual = parseProductionDetail({ nodes: [], handoffs: [], trace: [], traceTruncated: false,
      savedPlan: { agents, missingInputs: ['presenter_video'] } }, {
      ...production, state: 'ready', canCancel: true, progress: { completedNodes: 0, totalNodes: count },
    });
    if (count === 12) assert.equal(actual, null);
    else assert.deepEqual(actual?.savedPlan?.agents, agents);
  }
});

test('an unrecognised engine is refused rather than shown as an engine', () => {
  const { raw, production } = parsed('succeeded');
  const drifted = structuredClone(raw);
  drifted.nodes[1].execution.actualEngine = 'gpt-9';
  assert.equal(parseProductionDetail(drifted, production), null);
});

test('a trace entry without a usable source is refused', () => {
  const { raw, production } = parsed('succeeded');
  for (const mutate of [
    (t: any) => { t.source = 'somewhere'; },
    (t: any) => { t.at = ''; },
    (t: any) => { t.detail = null; },
  ]) {
    const drifted = structuredClone(raw);
    mutate(drifted.trace[0]);
    assert.equal(parseProductionDetail(drifted, production), null,
      'an event that cannot say where it came from is not evidence');
  }
});

test('a trace entry attributed to a node this production lacks is refused', () => {
  const { raw, production } = parsed('succeeded');
  const drifted = structuredClone(raw);
  drifted.trace[3].ordinal = 9;
  assert.equal(parseProductionDetail(drifted, production), null);
});

test('a final deliverable missing its producing agent is refused', () => {
  const { raw, production } = parsed('succeeded');
  const drifted = structuredClone(raw);
  delete drifted.finalDeliverable.agentName;
  assert.equal(parseProductionDetail(drifted, production), null,
    'an unattributed deliverable is how a bundle gets credited to the wrong agent');
});

test('a handoff with an unknown state is refused', () => {
  const { raw, production } = parsed('succeeded');
  const drifted = structuredClone(raw);
  drifted.handoffs[0].state = 'probably_fine';
  assert.equal(parseProductionDetail(drifted, production), null);
});

// ── provenance, not just shape ────────────────────────────────────────
// Everything above proves a body is well-formed. None of it proves the
// evidence belongs to the agent it names — and a wrong-agent attribution here
// renders as a confident, checkable-looking claim: "digest verified",
// "produced by Visual Evidence & Remotion Compositor".

test('a final deliverable credited to the wrong agent is refused', () => {
  const { raw, production } = parsed('succeeded');
  const other = raw.nodes[0];

  // Agent 1's name over agent 2's file.
  const misnamed = structuredClone(raw);
  misnamed.finalDeliverable.agentName = other.agentName;
  assert.equal(parseProductionDetail(misnamed, production), null);

  // Agent 1's ordinal over agent 2's file.
  const misordinal = structuredClone(raw);
  misordinal.finalDeliverable.ordinal = 0;
  assert.equal(parseProductionDetail(misordinal, production), null);

  // The right agent, but a file that agent never produced.
  const misrun = structuredClone(raw);
  misrun.finalDeliverable.runId = other.execution.runId;
  assert.equal(parseProductionDetail(misrun, production), null);

  // The right agent and run, but a digest absent from its validated outputs.
  const misdigest = structuredClone(raw);
  misdigest.finalDeliverable.digest = 'f'.repeat(64);
  assert.equal(parseProductionDetail(misdigest, production), null);
});

test('a handoff carrying the CONSUMER\'s artifact is refused', () => {
  const { raw, production } = parsed('succeeded');
  const consumerArtifact = raw.nodes[1].execution.artifacts[0];

  // The finished video presented as what agent 1 handed over.
  const swapped = structuredClone(raw);
  swapped.handoffs[0].artifactId = consumerArtifact.id;
  swapped.handoffs[0].digest = consumerArtifact.digest;
  swapped.handoffs[0].digestPrefix = consumerArtifact.digest.slice(0, 12);
  swapped.handoffs[0].artifactName = consumerArtifact.name;
  assert.equal(parseProductionDetail(swapped, production), null,
    'the row would have rendered "digest verified" over a file agent 1 never made');

  // A digest whose displayed prefix does not belong to it.
  const lyingPrefix = structuredClone(raw);
  lyingPrefix.handoffs[0].digestPrefix = 'abcabcabcabc';
  assert.equal(parseProductionDetail(lyingPrefix, production), null);

  // Agent names that contradict the ordinals they sit on.
  const misnamed = structuredClone(raw);
  misnamed.handoffs[0].producerAgentName = raw.nodes[1].agentName;
  assert.equal(parseProductionDetail(misnamed, production), null);

  // A node handing off to itself is not a seam. The consumer NAME is fixed up
  // too, or the name check above rejects it first and this asserts nothing —
  // a mutation run caught exactly that: the guard was untested while the test
  // passed.
  const selfHandoff = structuredClone(raw);
  selfHandoff.handoffs[0].consumerOrdinal = 0;
  selfHandoff.handoffs[0].consumerAgentName = raw.nodes[0].agentName;
  assert.equal(parseProductionDetail(selfHandoff, production), null);
});

test('a trace row naming one agent while carrying another\'s evidence is refused', () => {
  const { raw, production } = parsed('succeeded');
  const agentOneRun = raw.nodes[0].execution.runId;

  const wrongRun = structuredClone(raw);
  const settled = wrongRun.trace.find((e: any) => e.ordinal === 1 && e.detail?.runId);
  assert.ok(settled, 'the fixture has a node-scoped row carrying a run id');
  settled.detail.runId = agentOneRun;
  assert.equal(parseProductionDetail(wrongRun, production), null);

  const wrongDigest = structuredClone(raw);
  const validated = wrongDigest.trace.find((e: any) => e.type === 'child_artifact_validated' && e.ordinal === 1);
  assert.ok(validated);
  validated.detail.digestPrefix = raw.nodes[0].execution.artifacts[0].digest.slice(0, 12);
  assert.equal(parseProductionDetail(wrongDigest, production), null);
});

test('the honest fixture still parses — these checks reject drift, not real data', () => {
  for (const name of ['running', 'succeeded', 'partial', 'failed', 'cancelled', 'blocked']) {
    const { raw, production } = parsed(name);
    assert.ok(parseProductionDetail(raw, production), `${name} must still parse`);
  }
});

test('an incoherent lineage cannot become a self-redirect', () => {
  const base = RAW.lineages.supersededShell;

  // "Superseded" pointing at the run you are already on: the run page would
  // redirect to itself, forever.
  const selfSuperseded = { ...base, authoritativeRunId: base.viewedRunId };
  assert.equal(parseLineage(selfSuperseded), null);

  // Superseded with nothing better to point at.
  assert.equal(parseLineage({ ...base, authoritativeRunId: null }), null);

  // "Both the authority and superseded by one" needs no guard of its own: it
  // requires authoritativeRunId to simultaneously differ from and equal
  // viewedRunId, so the two checks below already make it unrepresentable.
  assert.equal(parseLineage({ ...base, isAuthoritative: true }), null);
  assert.equal(parseLineage({ ...RAW.lineages.authoritative, superseded: true }), null);

  // Claiming to be the authority while naming a different run.
  const authoritative = RAW.lineages.authoritative;
  assert.equal(parseLineage({ ...authoritative, authoritativeRunId: base.viewedRunId }), null);
  assert.ok(parseLineage(authoritative), 'the honest authoritative lineage still parses');
});

test('lineage parses, and null lineage is an ANSWER rather than a parse failure', () => {
  assert.ok(parseLineage(RAW.lineages.supersededShell));
  assert.equal(parseLineageResponse({ ok: true, lineage: null }), null);
  assert.equal(parseLineageResponse({ ok: true }), undefined);
  // Drift and a non-ok envelope are both "unreadable", which is `undefined`.
  assert.equal(parseLineageResponse({ ok: true, lineage: { productionId: 'x' } }), undefined);
  assert.equal(parseLineageResponse({ ok: false }), undefined);
  assert.equal(parseLineageResponse(null), undefined);
});

test('a lineage missing its superseded verdict is unreadable — never defaulted to false', () => {
  const drifted = structuredClone(RAW.lineages.supersededShell);
  delete (drifted as Record<string, unknown>).superseded;
  assert.equal(parseLineage(drifted), null,
    'defaulting it would silently restore "this run stalled" over a completed sibling');
});

test('display helpers name known events and pass unknown ones through', () => {
  assert.equal(traceLabel({ at: '', type: 'child_engine_selected', source: 'run_execution_contexts', ordinal: 0, detail: {} }), 'Picked up');
  assert.equal(traceLabel({ at: '', type: 'a_new_event', source: 'outcome_production_events', ordinal: null, detail: {} }), 'a new event');
});

// ── load path ─────────────────────────────────────────────────────────

test('the whole page is ONE bounded read for an unsettled production', async () => {
  const seen: string[] = [];
  const restore = stubFetch((url) => {
    seen.push(url);
    return { status: 200, body: RAW.responses.detailRunning };
  });
  try {
    const load = await loadOutcomeProductionDetail(RAW.details.running.id, 'jwt');
    assert.equal(load.status, 'ok');
    assert.equal(seen.length, 1, 'no second read of the same production, no client waterfall');
    assert.match(seen[0], /\/detail$/);
    assert.ok(load.status === 'ok' && load.detail.nodes.length === 2);
    assert.equal(load.status === 'ok' && load.receiptStatus, 'none');
  } finally { restore(); }
});

test('a settled production reads its receipt exactly once more', async () => {
  const seen: string[] = [];
  const restore = stubFetch((url) => {
    seen.push(url);
    return url.endsWith('/receipt')
      ? { status: 200, body: RAW.responses.receiptSuccess }
      : { status: 200, body: RAW.responses.detailSucceeded };
  });
  try {
    const load = await loadOutcomeProductionDetail(ID, 'jwt');
    assert.equal(load.status, 'ok');
    assert.equal(load.status === 'ok' && load.receiptStatus, 'ready');
    assert.equal(seen.length, 2);
  } finally { restore(); }
});

test('production detail refuses a different production before reading its receipt', async () => {
  const seen: string[] = [];
  const restore = stubFetch(url => {
    seen.push(url);
    return { status: 200, body: RAW.responses.detailSucceeded };
  });
  try {
    assert.equal((await loadOutcomeProductionDetail(RAW.details.failed.id, 'jwt')).status, 'unavailable');
    assert.equal(seen.length, 1);
  } finally { restore(); }
});

async function readPair(production: any, receipt: any) {
  const restore = stubFetch(url => ({ status: 200, body: url.endsWith('/receipt')
    ? { ok: true, receipt } : { ok: true, production } }));
  try { return await loadOutcomeProductionDetail(production.id, 'jwt'); }
  finally { restore(); }
}

test('each terminal detail retains the issued receipt, including released children without runs', async () => {
  for (const state of ['succeeded', 'partial', 'failed', 'cancelled']) {
    const receipt = RAW.receipts[state === 'succeeded' ? 'success' : state];
    const load = await readPair(RAW.details[state], receipt);
    assert.ok(load.status === 'ok' && load.receiptStatus === 'ready', state);
    assert.deepEqual(load.receipt?.outcome, receipt.outcome);
    assert.deepEqual(load.receipt?.budget, receipt.budget);
    assert.deepEqual(load.receipt?.artifacts.map(a => a.runId), receipt.artifacts.map((a: any) => a.runId));
  }
});

test('a conflicting receipt cannot replace the proven detail with another cost, result or file', async () => {
  for (const mutate of [
    (_d: any, r: any) => Object.assign(r, RAW.receipts.failed),
    (_d: any, r: any) => { r.receiptDigest = RAW.receipts.failed.receiptDigest; },
    (_d: any, r: any) => { r.artifacts[0].id = RAW.receipts.partial.artifacts[0].id; },
    (_d: any, r: any) => { r.artifacts[0].name = r.artifacts[0].relativePath = 'other.zip'; },
    (_d: any, r: any) => { r.artifacts.reverse(); r.artifacts[0].runId = r.artifacts[1].runId; },
    (_d: any, r: any) => { r.artifacts[0].digest = r.childReceipts[0].artifactDigests[0] = r.artifacts[1].digest; },
    (d: any, r: any) => { r.childReceipts[1].requestId = d.children[1].requestId = RAW.receipts.failed.childReceipts[1].requestId; },
  ]) {
    const production = structuredClone(RAW.details.succeeded);
    const receipt = structuredClone(RAW.receipts.success);
    mutate(production, receipt);
    const load = await readPair(production, receipt);
    assert.ok(load.status === 'ok' && load.detail.finalDeliverable);
    assert.equal(load.receiptStatus, 'unavailable', String(mutate));
    assert.equal(load.receipt, null);
  }
});

test('later detail-only files and truncated history do not erase an earlier valid receipt', async () => {
  const detail = structuredClone(RAW.details.succeeded);
  const receipt = structuredClone(RAW.receipts.success);
  // An output was validated after the immutable receipt. Only detail can show it.
  receipt.artifacts.pop();
  receipt.childReceipts[1].artifactDigests = [];
  detail.trace = detail.trace.filter((entry: any) => entry.type !== 'receipt_recorded');
  detail.traceTruncated = true;
  const load = await readPair(detail, receipt);
  assert.ok(load.status === 'ok' && load.detail.finalDeliverable);
  assert.equal(load.receiptStatus, 'ready');
  assert.equal(load.receipt?.artifacts.length, 1);
});

test('a bounded agent file list can omit a receipt file but cannot contradict its digest', async () => {
  const detail = structuredClone(RAW.details.succeeded);
  const output = detail.nodes[1].execution;
  output.truncated.push('artifacts');
  detail.finalDeliverable = null;
  const artifact = output.artifacts.pop();
  const omitted = await readPair(detail, RAW.receipts.success);
  assert.ok(omitted.status === 'ok' && omitted.receiptStatus === 'ready');
  output.artifacts.push({ ...artifact, digest: RAW.receipts.success.artifacts[0].digest });
  const mismatch = await readPair(detail, RAW.receipts.success);
  assert.ok(mismatch.status === 'ok' && mismatch.receiptStatus === 'unavailable');
});

test('a backend without the detail route degrades to the monitor, and says which part is missing', async () => {
  const seen: string[] = [];
  const restore = stubFetch((url) => {
    seen.push(url);
    if (url.endsWith('/detail')) return { status: 404, body: { error: 'not found' } };
    if (url.endsWith('/receipt')) return { status: 200, body: RAW.responses.receiptSuccess };
    return { status: 200, body: RAW.responses.statusCompleted };
  });
  try {
    const load = await loadOutcomeProductionDetail(ID, 'jwt');
    assert.equal(load.status, 'absent', 'the parent still renders; only the breakdown is missing');
    assert.ok(load.status === 'absent' && load.production.children.length === 2);
    assert.equal(load.receiptStatus, 'ready');
    assert.ok(seen.some((url) => url.endsWith('/detail')));
  } finally { restore(); }
});

test('a 404 for a production that truly does not exist stays not_found', async () => {
  const restore = stubFetch(() => ({ status: 404, body: { error: 'not found' } }));
  try {
    assert.equal((await loadOutcomeProductionDetail(ID, 'jwt')).status, 'not_found');
  } finally { restore(); }
});

test('a 200 whose detail drifted is unavailable, never a page missing an agent', async () => {
  const drifted = structuredClone(RAW.responses.detailSucceeded);
  drifted.production.nodes[1].execution.actualEngine = 'not-an-engine';
  const restore = stubFetch(() => ({ status: 200, body: drifted }));
  try {
    const load = await loadOutcomeProductionDetail(ID, 'jwt');
    assert.equal(load.status, 'unavailable');
    assert.match(load.status === 'unavailable' ? load.reason : '', /detail did not match/);
  } finally { restore(); }
});

test('an unreadable receipt does not blank a production that read perfectly', async () => {
  const restore = stubFetch((url) => (url.endsWith('/receipt')
    ? { status: 500, body: { error: 'boom' } }
    : { status: 200, body: RAW.responses.detailSucceeded }));
  try {
    const load = await loadOutcomeProductionDetail(ID, 'jwt');
    assert.equal(load.status, 'ok');
    assert.equal(load.status === 'ok' && load.receiptStatus, 'unavailable');
  } finally { restore(); }
});

test('unavailable, malformed and mismatched lineage stay distinct from confirmed independent runs', async () => {
  for (const reply of [
    { status: 404, body: { error: 'no route' } },
    { status: 500, body: { error: 'boom' } },
    { status: 200, body: { ok: true, lineage: { productionId: 'drifted' } } },
    { status: 200, body: { ok: true } },
    { status: 200, body: RAW.responses.lineageAuthoritative },
    { status: 200, body: 'not json at all' },
  ]) {
    const restore = stubFetch(() => reply);
    try {
      assert.equal(await loadProductionLineage(RAW.lineages.supersededShell.viewedRunId, 'jwt'), undefined);
    } finally { restore(); }
  }
});

test('a real superseded lineage comes back typed', async () => {
  const restore = stubFetch(() => ({ status: 200, body: RAW.responses.lineageSupersededShell }));
  try {
    const lineage = await loadProductionLineage(RAW.lineages.supersededShell.viewedRunId, 'jwt');
    assert.ok(lineage && lineage !== 'disabled');
    assert.equal(lineage.superseded, true);
    assert.equal(lineage.suppressRunAgain, true);
    assert.equal(lineage.authoritativeRunId, RAW.lineages.supersededShell.authoritativeRunId);
  } finally { restore(); }
});

// ── polling + attention ───────────────────────────────────────────────

test('polling follows settlement, and attention follows liveness', () => {
  const running = parseProductionDetail(RAW.details.running, parseProduction(RAW.details.running)!)!;
  const succeeded = parseProductionDetail(RAW.details.succeeded, parseProduction(RAW.details.succeeded)!)!;
  assert.equal(shouldPollDetail(running), true);
  assert.equal(shouldPollDetail(succeeded), false);
  assert.equal(nodeNeedsAttention(succeeded.nodes[0]), false);
  assert.equal(nodeNeedsAttention(running.nodes[1]), true);
});

test('a document choice names two validated final files from the same pending handoff', () => {
  const { raw, production } = parsed('running');
  const source = structuredClone(raw);
  const node = source.nodes[0];
  const first = node.execution.artifacts[0];
  const id = '3c1c0000-0000-4000-8000-000000000031';
  const second = { ...first, id, digest: 'd'.repeat(64), name: 'Script B.md', relativePath: 'work/Script B.md' };
  node.execution.artifacts.push(second);
  Object.assign(source.handoffs[0], {
    state: 'pending', artifactKind: 'document', artifactId: null, artifactName: null, digest: null,
    digestPrefix: null, validationStatus: 'not_reached', validatedAt: null, dispatchedAt: null,
  });
  source.documentChoice = { runId: node.execution.runId, expiresAt: '2026-11-29T01:00:00Z', options: [
    { artifactId: first.id, name: first.name, sha256: first.digest },
    { artifactId: second.id, name: second.name, sha256: second.digest },
  ] };
  const detail = parseProductionDetail(source, production);
  assert.deepEqual(detail?.documentChoice, source.documentChoice);
  source.documentChoice.options[1].sha256 = 'e'.repeat(64);
  assert.equal(parseProductionDetail(source, production), null);
});

test('late video links stay on the settled editor and leave the partial receipt intact', () => {
  const { raw, production } = parsed('partial');
  const late = structuredClone(raw);
  const runId = late.nodes[1].execution.runId;
  late.lateVideoRunId = runId;
  assert.equal(parseProductionDetail(late, production), null);
  late.nodes[1].execution.artifacts = structuredClone(RAW.details.succeeded.nodes[1].execution.artifacts);
  assert.equal(parseProductionDetail(late, production), null, 'another run cannot supply the result');
  late.nodes[1].execution.artifacts[0].runId = runId;
  const detail = parseProductionDetail(late, production);
  assert.equal(detail?.lateVideoRunId, runId);
  assert.equal(detail?.state, 'partial');
  assert.equal(detail?.finalDeliverable, null);
  assert.equal(parseProductionDetail(late, { ...production, state: 'cancelled' }), null);
  late.lateVideoRunId = late.nodes[0].execution.runId;
  assert.equal(parseProductionDetail(late, production), null);
});
