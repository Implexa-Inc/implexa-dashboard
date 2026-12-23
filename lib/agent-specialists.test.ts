import test from 'node:test';
import assert from 'node:assert/strict';
import { loadSpecialists, runWithSpecialists } from './agent-specialists.ts';
import { resolveOutcomeProductionAction } from './outcome-production-actions.ts';

const PRIMARY = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const MAP = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const PRODUCTION = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const DIGEST = 'd'.repeat(64);

test('connection requests carry only the signed-in agent IDs and requested action', () => {
  assert.deepEqual(resolveOutcomeProductionAction('connect_specialist', {
    primaryVersionId: PRIMARY, specialistId: MAP, connected: true, ownerId: 'forged',
  }), {
    path: `/api/v2/outcome-productions/specialists/${PRIMARY}`, method: 'POST',
    body: { specialistId: MAP, connected: true },
  });
});

test('a lost start response retries the same prepared production and digest', async t => {
  const calls: any[] = [];
  t.mock.method(globalThis, 'fetch', async (_target: string, request: RequestInit) => {
    calls.push(JSON.parse(String(request.body)));
    return calls.length === 1 ? new Response(null, { status: 503 })
      : Response.json({ ok: true, productionId: PRODUCTION });
  });
  const args = { primaryVersionId: PRIMARY, versions: [MAP], name: 'Raw Video Studio',
    inputKey: 'presenter_video', input: { artifactId: PRIMARY, sha256: DIGEST, displayName: 'source.mp4' },
    inputSessionId: MAP, idempotencyKey: PRIMARY, prepared: { productionId: PRODUCTION, digest: DIGEST },
    rememberPlan: () => assert.fail('retry should use the existing plan'),
  };
  await assert.rejects(runWithSpecialists(args), /Start could not be confirmed/);
  assert.equal(await runWithSpecialists(args), PRODUCTION);
  assert.deepEqual(calls, [0, 1].map(() => ({
    action: 'start', productionId: PRODUCTION, expected_plan_digest: DIGEST,
  })));
});

// Controller capture from Backend's optional editorial roles test.
import editorial from './test/fixtures/connected-editorial-options.json' with { type: 'json' };
test('incomplete specialist responses and changes of version are unavailable', async t => {
  const original = editorial.response;
  const reply = t.mock.method(globalThis, 'fetch', async () => Response.json(original));
  const read = () => loadSpecialists(original.primaryVersionId);
  assert.equal((await read()).terms[1]?.minWorkCredits, 3);
  reply.mock.mockImplementation(async () => Response.json({ ...original, primaryVersionId: original.options[0].versionId }));
  await assert.rejects(read(), /could not be checked/);
  reply.mock.mockImplementation(async () => Response.json({ ...original, options: [{ ...original.options[0], connected: null }] }));
  await assert.rejects(read(), /could not be checked/);
});

// Backend's generated sales editor + chart specialist and the Desktop CSV
// registration from the orchestration integration test. Production ID rebound.
import sales from './test/fixtures/connected-declared-source.json' with { type: 'json' };
import { specialistSource } from './agent-specialists.ts';
import { parseHandoffAgents, parsePlanResponse } from './outcome-production.ts';
import { CHECK_AGENT_INPUTS } from './outcome-production-actions.ts';
test('the picker shares one verified CSV across the exact two selected agents', async t => {
  const { prepared, input, inputContract } = sales;
  const agents = parseHandoffAgents(sales.agents)!;
  const [ref] = prepared.intent.input_references;
  const handoff = prepared.intent.agent_handoff;
  const source = specialistSource(inputContract as Parameters<typeof specialistSource>[0])!;
  assert.equal(source.key, ref.input_type);
  assert.equal(parsePlanResponse(prepared), null);
  assert.equal(parsePlanResponse(prepared, agents)?.kind, 'plan');
  const calls: string[] = [];
  const request = t.mock.method(globalThis, 'fetch', async (_target: string, options: RequestInit) => {
    const body = JSON.parse(String(options.body));
    calls.push(body.action);
    if (body.action === 'agent_handoffs') return Response.json(sales.agents);
    if (body.action === 'start') {
      assert.equal(body.expected_plan_digest, prepared.plan.digest);
      return Response.json({ ok: true, productionId: prepared.productionId });
    }
    assert.equal(body.action, 'prepare');
    assert.equal(body.input_references[0].input_type, source.key);
    assert.equal(resolveOutcomeProductionAction(body.action, body), CHECK_AGENT_INPUTS);
    assert.equal(typeof resolveOutcomeProductionAction(body.action, body, agents.slice(1)), 'string');
    assert.equal(typeof resolveOutcomeProductionAction(body.action, body, agents), 'object');
    return Response.json(prepared);
  });
  const run = (sha256 = input.sha256) => runWithSpecialists({
    primaryVersionId: handoff.consumer_version_id, versions: handoff.specialist_version_ids,
    inputKey: source.key, name: agents[1].name, input: { artifactId: ref.id, sha256, displayName: input.displayName },
    inputSessionId: input.inputSessionId, idempotencyKey: ref.id, rememberPlan: () => {},
  });
  assert.equal(await run(), prepared.productionId);
  assert.deepEqual(calls, ['agent_handoffs', 'prepare', 'start']);
  for (const node of prepared.plan.nodes) {
    const wrong = structuredClone(prepared);
    wrong.plan.nodes[node.ordinal].inputs[0].digest = 'a'.repeat(64);
    assert.equal(parsePlanResponse(wrong, agents), null);
  }
  await assert.rejects(run('b'.repeat(64)), /selected file/);
  assert.equal(calls.filter(action => action === 'start').length, 1);
  request.mock.restore();
});

test('the Run form checks the Desktop selection against live connected slots and rejects a changed pin', async t => {
  const { readFileSync } = await import('node:fs');
  const { readTeamSelection } = await import('./agent-specialists.ts');
  const { output, request, options } = JSON.parse(readFileSync(
    new URL('../test/fixtures/team-review.desktop.json', import.meta.url), 'utf8'));
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window');
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'window', original);
    else Reflect.deleteProperty(globalThis, 'window');
  });
  const target = { ...request, ownerId: PRIMARY };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { implexaDesktop: {
    readTeamDraft: async () => output,
  } } });
  assert.deepEqual(await readTeamSelection(target, options), { direction: output.direction, versionIds: output.versionIds });
  const originalDirection = output.direction;
  output.direction = 'A'.repeat(240) + ' MP4 and original audio required. Verify before delivery.';
  assert.equal((await readTeamSelection(target, options))?.direction, output.direction);
  output.direction = 'A'.repeat(2001);
  assert.equal(await readTeamSelection(target, options), null);
  output.direction = originalDirection;
  assert.equal(await readTeamSelection({ ...target, primaryVersionId: MAP }, options), null);
  assert.equal(await readTeamSelection(target, []), null);
  assert.equal(await readTeamSelection(target, options.map((o: object) => ({ ...o, connected: false }))), null);
  assert.equal(await readTeamSelection(target, options.map((o: object) => ({ ...o, slotKey: 'map_clip' }))), null);
  Reflect.deleteProperty(globalThis, 'window');
  assert.equal(await readTeamSelection(target, options), null);
});
