import test from 'node:test';
import assert from 'node:assert/strict';
import './support/tsx-register.mjs';
import cases from '../lib/test/fixtures/outcome-declared-inputs.json' with { type: 'json' };
import { parseHandoffAgents, parsePlanResponse } from '../lib/outcome-production.ts';
import { resolveOutcomeProductionAction } from '../lib/outcome-production-actions.ts';

// Synthetic raw.csv from Desktop 3a828fc pickAndRegisterRunInput (injected
// native dialog) and matching Desktop registration, Backend bb79fe4. Capture
// the actual agent-handoffs and prepare routes with the Create + hardening
// sales fixture, outcomeFlowDb using UUIDs and a stubbed learning readiness
// read. Only the cleaner and report declare reciprocal compatibility.
const { POST } = await import('@/app/api/outcome-productions/route.ts');
const auth = await import('./support/stubs/supabase-server.ts');
const agents = parseHandoffAgents(cases.options)!;
const { producer_machine_id, ...file } = cases.clean.intent.input_references[0];
const body = { ...cases.clean.intent, input_references: [file], idempotency_key: cases.clean.productionId };

test('one immutable cleaner crosses Desktop, the authenticated action and the named and automatic plans', () => {
  assert.equal(cases.picked.sha256, file.digest);
  for (const job of [cases.clean, cases.report, cases.deck, cases.automaticReport]) {
    const submit = { ...body, ...job.intent, input_references: [file] };
    assert.equal(typeof resolveOutcomeProductionAction('prepare', submit), 'string');
    const target = resolveOutcomeProductionAction('prepare', submit, agents);
    assert.notEqual(typeof target, 'string');
    const parsed = parsePlanResponse(job, agents);
    assert.ok(parsed?.kind === 'plan');
    assert.equal(parsed.plan.nodes[0].workflow_version_id, cases.clean.plan.nodes[0].workflow_version_id);
    assert.deepEqual(parsed.intent.input_references, [file]);
  }
});

test('a changed file, role, declaration or selected version cannot authorize the returned plan', () => {
  for (const prop of ['digest', 'input_session_id', 'input_type', 'id']) {
    const changed = structuredClone(cases.report);
    changed.plan.nodes[0].inputs[0][prop] = prop === 'digest' ? 'b'.repeat(64) : cases.deck.productionId;
    assert.equal(parsePlanResponse(changed, agents), null, prop);
  }
  assert.equal(parsePlanResponse(cases.clean, agents.slice(1)), null);
  for (const key of ['constructor', '__proto__', 'prototype', 'a'.repeat(65), '../a', 'Sales csv']) {
    const changed = structuredClone(cases.options);
    changed.agents[0].inputs[0].type = key;
    assert.equal(parseHandoffAgents(changed), null, key);
  }
});

test('the server checks current declarations under the session before forwarding any new role', async t => {
  t.after(auth.__reset);
  const paths: string[] = [];
  let catalog: unknown = null;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer synthetic');
    paths.push(new URL(url).pathname.split('/').at(-1)!);
    if (init.method === 'GET') return Response.json(catalog, { status: catalog === null ? 503 : 200 });
    const sent = JSON.parse(init.body);
    assert.deepEqual(sent.input_references, [file]);
    assert.ok(!('agents' in sent || 'allowedRoles' in sent));
    return Response.json(cases.clean);
  });
  const prepare = () => POST(new Request('https://local.invalid', {method:'POST',
    body: JSON.stringify({ action:'prepare', ...body, agents, allowedRoles:['source_csv'] })}));
  assert.equal((await prepare()).status, 401);
  assert.deepEqual(paths, []);
  auth.__setSession({ id: 'synthetic' }, 'synthetic');
  assert.equal((await prepare()).status, 503);
  catalog = { ok: true, agents: [{}] };
  assert.equal((await prepare()).status, 503);
  catalog = { ok: true, agents: [] };
  assert.equal((await prepare()).status, 400);
  assert.deepEqual(paths, Array(3).fill('agent-handoffs'));
  catalog = cases.options;
  assert.equal((await prepare()).status, 200);
  assert.deepEqual(paths.slice(3), ['agent-handoffs', 'prepare']);
});

test('existing built-in roles still go straight to preparation', async t => {
  auth.__setSession({ id: 'synthetic' }, 'synthetic');
  t.after(auth.__reset);
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async url => {
    calls.push(new URL(url).pathname);
    return Response.json({}, {status:422});
  });
  const response = await POST(new Request('https://local.invalid', { method: 'POST',
    body: JSON.stringify({ action:'prepare', ...body, input_references:[{...file,input_type:'document'}] }) }));
  assert.equal(response.status, 422);
  assert.deepEqual(calls, ['/api/v2/outcome-productions/prepare']);
});

test('the selected pair cannot borrow another role or accept the handoff from the picker', () => {
  const pair = { ...body, agent_handoff: cases.report.intent.agent_handoff };
  for (const input_references of [[file,file], [{...file,input_type:'clean_csv'}], [{...file,input_type:'unlisted'}]]) {
    assert.equal(typeof resolveOutcomeProductionAction('prepare', {...pair,input_references}, agents), 'string');
  }
  const wrong = structuredClone(cases.report);
  wrong.plan.nodes[1].inputs[0].expected_kind = 'unlisted';
  assert.equal(parsePlanResponse(wrong, agents), null);
  const moved = structuredClone(cases.report);
  moved.plan.nodes[0].workflow_version_id = cases.deck.plan.nodes[1].workflow_version_id;
  assert.equal(parsePlanResponse(moved, agents), null);
  assert.equal(parseHandoffAgents({...cases.options, agents: [...agents, agents[0]]}), null);
});

import team from '../lib/test/fixtures/owned-file-team-review.json' with { type: 'json' };
import { parseTeamReview } from '../lib/outcome-production.ts';

test('a team review sends only the exact selected handoff to the authenticated read', async t => {
  t.after(auth.__reset);
  const paths: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer synthetic');
    assert.equal(init.method, 'GET');
    assert.equal(init.body, undefined);
    const target = new URL(url);
    paths.push(target.pathname);
    assert.deepEqual(Object.fromEntries(target.searchParams), cases.report.intent.agent_handoff);
    return Response.json(team.pair);
  });
  const pair = cases.report.intent.agent_handoff;
  const read = (selected: object) => POST(new Request('https://local.invalid', { method: 'POST',
    body: JSON.stringify({ action: 'agent_handoffs', agent_handoff: selected, owner: 'forged', goal: 'private text' }) }));
  assert.equal((await read(pair)).status, 401);
  auth.__setSession({id:'synthetic'}, 'synthetic');
  assert.equal((await read({ ...pair, input_type: '../draft' })).status, 400);
  assert.equal((await read({ ...pair, credentials: 'forged' })).status, 400);
  assert.equal((await read({ ...pair, producer_version_id: pair.consumer_version_id })).status, 400);
  assert.deepEqual(paths, []);
  assert.deepEqual(await (await read(pair)).json(), team.pair);
  assert.deepEqual(paths, ['/api/v2/outcome-productions/agent-handoffs']);
  assert.equal(parseTeamReview(team.manual, cases.deck.intent.agent_handoff), 'unconfirmed');
  assert.equal(parseTeamReview(null, pair), 'unavailable');
  assert.equal(parseTeamReview(team.pair, cases.deck.intent.agent_handoff), 'unavailable');
  for (const changed of [{ rentalCents: 0 }, { costVerified: true }, { providerLimitMinor: 1 }, { checksPending: [] }]) {
    assert.equal(parseTeamReview({ ...team.pair, teamReview: { ...team.pair.teamReview, ...changed } }, pair), 'unavailable');
  }
});

// pairSetup is the exact advisory field returned by prepareOutcome on the
// compiler-produced clean → report test in outcome-orchestration.service.test.js.
test('a pair check never certifies private execution or changes plan authority', () => {
  const current = { ...cases.report, pairSetup: cases.pairSetup };
  const parsed = parsePlanResponse(current, agents);
  assert.ok(parsed?.kind === 'plan');
  assert.equal(parsed.plan.digest, current.plan.digest);
  assert.equal(parsed.plan.pairSetup?.resources, 'unclassified');
  for (const change of [{ ok: false }, { localProcessingVerified: true }, { resources: 'unavailable' },
    { runtimes: [] }, { commands: null }, { destinationReview: 'private' }]) {
    assert.equal(parsePlanResponse({ ...current, pairSetup: { ...current.pairSetup, ...change } }, agents), null);
  }
  assert.equal(parsePlanResponse({ ...cases.clean, pairSetup: current.pairSetup }, agents), null);
});
