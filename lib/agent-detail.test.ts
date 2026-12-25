// node --test lib/agent-detail.test.ts
//
// The envelope reader behind /workflows/[slug]. What must hold:
//   - HONESTY: 'ready' / 'not_found' / 'unavailable' stay distinct — a dead
//     backend must never render as a missing agent (the old page collapsed
//     both into notFound; the new page keeps its schedule-only fallback for
//     both, but the reader itself must not lie).
//   - the mapped sections go through the SAME mappers the legacy reads used,
//     so the Runs tab's resolver-row filter and the checklist defaults are
//     identical to the pre-envelope page.
//   - exactly ONE fetch, bearer-authed, cache: 'no-store'.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getAgentDetail, agentActionContext } from './agent-detail.ts';
import { mapActivationChecklist, toolAccessReady } from './activation-core.ts';
import type { AgentRequirementsPayload } from './activation';

test('tool readiness needs a declared route, readable evidence and this agent’s actual grant', () => {
  const service: AgentRequirementsPayload['services'][number] = { key: 'runway', name: 'Runway', cost: '', url: '', alt: null,
    provider: 'runway', accessMode: 'api', keyOnMachine: true, keysReadable: true };
  assert.equal(toolAccessReady(service, null), false);
  assert.equal(toolAccessReady(service, { runway: false }), false);
  assert.equal(toolAccessReady(service, { runway: true }), true);
  assert.equal(toolAccessReady({ ...service, keysReadable: false }, { runway: true }), false);
  assert.equal(toolAccessReady({ ...service, accessMode: 'unknown' }, { runway: true }), false);
  assert.equal(toolAccessReady({ ...service, accessMode: 'unknown' }, { runway: true }, false), true, 'legacy setup retains its prior action path');
  const browser = { ...service, provider: null, accessMode: 'browser' as const, browserSession: { required: true, domain: 'veed.io', label: 'VEED', status: 'unknown' as const } };
  assert.equal(toolAccessReady(browser, { runway: true }), false);
  assert.equal(toolAccessReady({ ...browser, browserSession: { ...browser.browserSession, status: 'reachable' } }, null), true);
  assert.equal(toolAccessReady({ ...service, accessMode: 'api_and_browser' }, { runway: true }), false);
});

test('selected compiled local tools survive the checklist without becoming access grants', () => {
  const checklist = mapActivationChecklist({ ok: true, machineCapabilityContract: {
    contract_type: 'machine_capability_requirements', contract_version: 1, digest: 'c'.repeat(64),
    requirements: [
      { id: 'runtime', kind: 'managed_node_runtime', label: 'Node runtime', required: true, secret: 'never copied' },
      { id: 'ffmpeg', kind: 'media_tool', label: 'ffmpeg', required: true },
      { id: 'disk', kind: 'disk_capacity', label: 'Disk space', required: true },
      { id: 'cli_auth', kind: 'cli_auth', label: 'Higgsfield sign-in', required: true },
    ],
  }, requirements: { services: [], tools: [], source: 'machine_capability_contract' } }, 'video');
  assert.deepEqual(checklist?.machineTools, { digest: 'c'.repeat(64), requirements: [
    { id: 'runtime', kind: 'managed_node_runtime', label: 'Node runtime', required: true },
    { id: 'ffmpeg', kind: 'media_tool', label: 'ffmpeg', required: true },
    { id: 'cli_auth', kind: 'cli_auth', label: 'Higgsfield sign-in', required: true },
  ] });
  assert.deepEqual(checklist?.requirements?.services, []);
  assert.deepEqual(checklist?.steps, []);
  assert.equal(checklist?.canActivate, false);
  assert.doesNotMatch(JSON.stringify(checklist?.machineTools), /secret|granted|ready|veed/i);
});

test('absent or malformed compiled declarations do not invent a local tool inventory', () => {
  for (const contract of [undefined, {}, { contract_type: 'machine_capability_requirements', contract_version: 1,
    digest: 'c'.repeat(64), requirements: [{ id: 'runtime', kind: 'media_tool', label: 'ffmpeg', required: null }] }]) {
    assert.equal(mapActivationChecklist({ ok: true, machineCapabilityContract: contract }, 'video')?.machineTools, null);
  }
});

const ENVELOPE = {
  ok: true,
  slug: 'daily-brief',
  workflow: {
    id: 'wf-1',
    source: 'generated',
    slug: 'daily-brief',
    name: 'Daily Brief',
    description: 'Morning digest. Extra sentence that should not ride the why.',
    primary_outcome: 'A morning digest in your inbox.',
    steps: [],
    versions: [{ version: 2, summary: null, source: 'revise', at: '2026-08-01T00:00:00Z' }],
    workflow_version_id: 'wv-2',
    input_contract: { version: 1, fields: [] },
    input_contract_digest: 'a'.repeat(64),
    run_input_version_source: 'installed',
    update_available: null,
    activity: { run_count: 4, apply_count: 0, scheduled_count: 1, last_run_at: null },
  },
  checklist: { ok: true, slug: 'daily-brief', name: 'Daily Brief', state: 'active', canActivate: true, stepsLeft: 0, steps: [], pendingQuestions: 2 },
  connections: {
    warnings: [
      { agent_slug: 'daily-brief', agent_name: 'Daily Brief', label: 'Gmail', account: 'gmail.com', domain: 'gmail.com', reason: 'never verified', detected_at: '2026-08-12T00:00:00Z' },
    ],
    needs: [], requiresBrowser: false, ok: false,
  },
  grade: { hasGrade: true, rate: 0.87, label: 'reliable', runs: 20, confidence: 0.66 },
  gradeVisibility: 'private',
  judgePolicy: 'observe',
  schedules: [
    { id: 'sch-1', skill_slug: 'daily-brief', schedule_nl: 'every morning', cron_expression: '0 9 * * *', status: 'active', last_run_at: null, run_count: 4, destination: { type: 'dashboard' }, claude_task_id: null, trigger_type: 'cron', fire_at: null },
  ],
  runs: {
    items: [
      { id: 'r1', skill_slug: 'daily-brief', source: 'scheduled', status: 'completed', ran_at: '2026-08-11T00:00:00Z', output_markdown: 'the digest', review_status: 'pending' },
      { id: 'r2', skill_slug: 'daily-brief', source: 'scheduled', status: 'completed', ran_at: '2026-08-10T00:00:00Z', output_markdown: 'Resolver row opened during continue', review_status: 'reviewed' },
    ],
    recommendations: { r1: [{ slug: 'next-agent', reason: 'pairs well' }] },
    judgments: { r1: { id: 'j1', verdict: 'delivered', summary: 'looks right', next_action: null } },
  },
  lifecycle: { requests: [{ status: 'pending', kind: 'run', created_at: '2026-08-11T23:00:00Z' }], runningRun: false },
  unavailable: [],
  timings: { total: 120 },
};

function fetchStub(status: number, body?: unknown) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => body,
    } as Response;
  }) as unknown as typeof fetch;
  return { impl, calls };
}

test('ready: one bearer-authed no-store fetch; sections map through the shared mappers', async () => {
  const { impl, calls } = fetchStub(200, ENVELOPE);
  const out = await getAgentDetail('daily-brief', 'jwt-123', { fetchImpl: impl });
  assert.equal(out.status, 'ready');
  assert.equal(calls.length, 1, 'exactly one request supplies the page');
  assert.match(calls[0].url, /\/api\/v2\/me\/agents\/daily-brief\/detail$/);
  assert.equal((calls[0].init.headers as Record<string, string>).authorization, 'Bearer jwt-123');
  assert.equal(calls[0].init.cache, 'no-store');

  if (out.status !== 'ready') return;
  const d = out.detail;
  assert.equal(d.workflow.slug, 'daily-brief');
  assert.equal(d.workflow.workflow_version_id, 'wv-2', 'installed version authority survives the mapping');
  assert.equal(d.checklist?.state, 'active');
  assert.equal(d.checklist?.pendingQuestions, 2);
  assert.equal(d.connectionWarnings.length, 1);
  assert.equal(d.connectionWarnings[0].agent_slug, 'daily-brief');
  assert.equal(d.grade?.rate, 0.87);
  assert.equal(d.judgePolicy, 'observe');
  assert.equal(d.routines.length, 1);
  assert.equal(d.lifecycle?.requests.length, 1);
  assert.equal(d.lifecycle?.runningRun, false);
});

test('runs map exactly like loadInboxItems did: resolver rows dropped, recs + judgments attached, name/why from THIS workflow', async () => {
  const { impl } = fetchStub(200, ENVELOPE);
  const out = await getAgentDetail('daily-brief', 'jwt-123', { fetchImpl: impl });
  assert.equal(out.status, 'ready');
  if (out.status !== 'ready') return;
  const runs = out.detail.runs;
  assert.equal(runs.length, 1, 'the "Resolver row opened…" bookkeeping row must be dropped');
  assert.equal(runs[0].id, 'r1');
  assert.equal(runs[0].name, 'Daily Brief');
  assert.equal(runs[0].why, 'A morning digest in your inbox.');
  assert.equal(runs[0].pending, true);
  assert.equal(runs[0].recommendations?.length, 1);
  assert.equal(runs[0].judgment?.verdict, 'delivered');
});

test('HONESTY: 404 is not_found, 5xx is unavailable, a network failure is unavailable — never conflated', async () => {
  assert.deepEqual(await getAgentDetail('x', 't', { fetchImpl: fetchStub(404).impl }), { status: 'not_found' });
  assert.deepEqual(await getAgentDetail('x', 't', { fetchImpl: fetchStub(503).impl }), { status: 'unavailable' });
  const throwing = (async () => { throw new Error('network down'); }) as unknown as typeof fetch;
  assert.deepEqual(await getAgentDetail('x', 't', { fetchImpl: throwing }), { status: 'unavailable' });
});

test('a 200 with a hollow body (no workflow) is unavailable, not an empty page', async () => {
  const { impl } = fetchStub(200, { ok: true });
  assert.deepEqual(await getAgentDetail('x', 't', { fetchImpl: impl }), { status: 'unavailable' });
});

test('a DEGRADED section is reported as unknown — its empty value must never be read as an answer', async () => {
  // This test previously asserted the opposite ("null checklist → the Activate
  // path, as before", "no connections read → no banner, as before"), which
  // pinned the fail-open: an unreadable check rendered as a passed one. The
  // values are unchanged — they are the calm defaults — but they are no longer
  // the whole story, and isUnavailable is what callers must branch on.
  const { impl } = fetchStub(200, {
    ...ENVELOPE,
    checklist: null,
    connections: null,
    grade: null,
    judgePolicy: null,
    lifecycle: null,
    runs: { items: [], recommendations: {}, judgments: {} },
    unavailable: ['activation', 'connections', 'grade', 'judge_policy', 'lifecycle'],
  });
  const out = await getAgentDetail('daily-brief', 'jwt-123', { fetchImpl: impl });
  assert.equal(out.status, 'ready');
  if (out.status !== 'ready') return;
  const d = out.detail;
  for (const section of ['activation', 'connections', 'grade', 'judge_policy', 'lifecycle'] as const) {
    assert.equal(d.isUnavailable(section), true, `${section} must report as unavailable, not merely empty`);
  }
  assert.equal(d.checklist, null, 'the value is still the calm default…');
  assert.equal(d.isUnavailable('activation'), true, '…but callers can tell it apart from "no checklist"');
  assert.deepEqual(d.connectionWarnings, [], 'no warnings…');
  assert.equal(d.isUnavailable('connections'), true, '…is NOT a clean bill of health here');
});

test('a section that is genuinely empty is NOT reported unavailable', async () => {
  // The other half of the discrimination: a healthy agent with no warnings and
  // no grade yet must not light up the unavailable notice.
  const { impl } = fetchStub(200, {
    ...ENVELOPE,
    connections: { warnings: [], needs: [], requiresBrowser: false, ok: true },
    grade: null,
    unavailable: [],
  });
  const out = await getAgentDetail('daily-brief', 'jwt-123', { fetchImpl: impl });
  assert.equal(out.status, 'ready');
  if (out.status !== 'ready') return;
  assert.deepEqual(out.detail.connectionWarnings, []);
  assert.equal(out.detail.isUnavailable('connections'), false);
  assert.equal(out.detail.grade, null);
  assert.equal(out.detail.isUnavailable('grade'), false);
});

test('a malformed unavailable list cannot smuggle a section in as "available"', async () => {
  const { impl } = fetchStub(200, { ...ENVELOPE, unavailable: ['activation', 42, null, 'connections'] });
  const out = await getAgentDetail('daily-brief', 'jwt-123', { fetchImpl: impl });
  assert.equal(out.status, 'ready');
  if (out.status !== 'ready') return;
  assert.equal(out.detail.isUnavailable('activation'), true);
  assert.equal(out.detail.isUnavailable('connections'), true);
  assert.deepEqual(out.detail.unavailable, ['activation', 'connections'], 'non-strings dropped, real names kept');
});

test('missing, null, or malformed lifecycle fails closed even when the unavailable marker is missing', async () => {
  for (const lifecycle of [
    undefined,
    null,
    {},
    { requests: [], runningRun: 'false' },
    { requests: [{ status: 'pending', kind: 'revise' }], runningRun: false },
    { requests: [{ status: '', kind: 'revise', created_at: '2026-08-11T23:00:00Z' }], runningRun: false },
    { requests: [{ status: 'queued', kind: 'revise', created_at: '2026-08-11T23:00:00Z' }], runningRun: false },
    { requests: [{ status: 'pending', kind: '', created_at: '2026-08-11T23:00:00Z' }], runningRun: false },
    { requests: [{ status: 'pending', kind: 'build', created_at: '2026-08-11T23:00:00Z' }], runningRun: false },
    { requests: [{ status: 'pending', kind: 'revise', created_at: 'not-a-date' }], runningRun: false },
  ]) {
    const envelope = { ...ENVELOPE, unavailable: [] } as Record<string, unknown>;
    if (lifecycle === undefined) delete envelope.lifecycle;
    else envelope.lifecycle = lifecycle;
    const out = await getAgentDetail('daily-brief', 'jwt-123', { fetchImpl: fetchStub(200, envelope).impl });
    assert.equal(out.status, 'ready');
    if (out.status !== 'ready') continue;
    assert.equal(out.detail.lifecycle, null);
    assert.equal(out.detail.isUnavailable('lifecycle'), true);
    assert.ok(out.detail.unavailable.includes('lifecycle'));
  }
});

test('an explicit empty lifecycle is the only healthy no-work state', async () => {
  const out = await getAgentDetail('daily-brief', 'jwt-123', {
    fetchImpl: fetchStub(200, {
      ...ENVELOPE,
      lifecycle: { requests: [], runningRun: false },
      unavailable: [],
    }).impl,
  });
  assert.equal(out.status, 'ready');
  if (out.status !== 'ready') return;
  assert.deepEqual(out.detail.lifecycle, { requests: [], runningRun: false });
  assert.equal(out.detail.isUnavailable('lifecycle'), false);
});

test('?source= rides the query string', async () => {
  const { impl, calls } = fetchStub(200, ENVELOPE);
  await getAgentDetail('daily-brief', 'jwt-123', { source: 'community', fetchImpl: impl });
  assert.match(calls[0].url, /\?source=community$/);
});


test('Agent and Training share action-state derivation and preserve unknown readiness',async()=>{
 const raw=structuredClone(ENVELOPE);raw.lifecycle={requests:[{kind:'revise',status:'consumed',created_at:'2099-01-01T00:00:00Z'},{kind:'run',status:'pending',created_at:'2026-08-01T00:00:00Z'}],runningRun:false};
 const result=await getAgentDetail('daily-brief','jwt',{fetchImpl:fetchStub(200,raw).impl});
 const context=agentActionContext(result);assert.equal(context.inFlight,'queued');assert.equal(context.revisePending,true);assert.equal(context.slug,'daily-brief');
 assert.equal(agentActionContext({status:'unavailable'}).statusUnavailable,true);
 const missing=await getAgentDetail('daily-brief','jwt',{fetchImpl:fetchStub(200,{...raw,unavailable:['lifecycle']}).impl});assert.equal(agentActionContext(missing).statusUnavailable,true);
});


test('author panel fact accepts only literal booleans and unreadable ownership stays unknown', async () => {
  for (const [value, expected] of [[true, true], [false, false], [null, null], [undefined, null],
    ['true', null], [1, null], [{}, null]]) {
    const out = await getAgentDetail('daily-brief', 'jwt', { fetchImpl: fetchStub(200,
      { ...ENVELOPE, canInspectOwnLearningInfluence: value }).impl });
    assert.equal(out.status, 'ready');
    if (out.status === 'ready') assert.equal(out.detail.canInspectOwnLearningInfluence, expected);
  }
  const out = await getAgentDetail('daily-brief', 'jwt', { fetchImpl: fetchStub(200,
    { ...ENVELOPE, canInspectOwnLearningInfluence: true, unavailable: ['own_generated'] }).impl });
  assert.equal(out.status, 'ready');
  if (out.status === 'ready') assert.equal(out.detail.canInspectOwnLearningInfluence, null);
});


test('a version-bound optional CLI declaration stays visible without implying account readiness', () => {
  const plan = { contractVersion: 'agent-tool-execution.v1', tools: [
    { stepOrder: 4, tool: 'Higgsfield', access: 'local_tool', requiredness: 'optional', fallbacks: ['Continue with available media.'] },
    { stepOrder: 5, tool: 'Veed', access: 'browser_login', requiredness: 'optional', fallbacks: ['Keep the original background.'] },
  ] };
  const base = { ok: true, workflowVersionId: 'selected-version', executionToolPlan: plan };
  const c = mapActivationChecklist(base, 'video')!;
  assert.deepEqual(c.localToolDeclarations, [{ id: 'declared-step-4', kind: 'declared_local_tool', label: 'Higgsfield', required: false }]);
  assert.equal(c.machineTools, null);
  assert.equal(c.readyToRun, undefined);
  assert.deepEqual(mapActivationChecklist({ ...base, workflowVersionId: undefined }, 'video')?.localToolDeclarations, []);
  for (const patch of [{ access: 'mcp' }, { requiredness: 'optional', fallbacks: [] }, { tool: '' }]) {
    assert.deepEqual(mapActivationChecklist({ ...base, executionToolPlan: { ...plan, tools: [{ ...plan.tools[0], ...patch }] } }, 'video')?.localToolDeclarations, []);
  }
});

// Captured from getActivationChecklist after Builder compiled both access routes.
test('a required login can be ready without a key, and a required key still requires this agent’s grant',async()=>{
  const {readFileSync}=await import('node:fs');
  const service=(optional:string)=>JSON.parse(readFileSync(new URL('./test/fixtures/mixed-'+optional+'.json',import.meta.url),'utf8')).services[0];
  assert.equal(toolAccessReady(service('api_key'),null),true);
  const key=service('browser_login');
  assert.equal(toolAccessReady(key,{runway:true}),false);
  const configured={...key,keysReadable:true,keyOnMachine:true};
  assert.equal(toolAccessReady(configured,{runway:false}),false);
  assert.equal(toolAccessReady(configured,{runway:true}),true);
  assert.equal(toolAccessReady({...configured,apiKeyRequired:false},{runway:true}),false);
});
