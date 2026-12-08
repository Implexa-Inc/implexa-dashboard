import test from 'node:test';
import assert from 'node:assert/strict';
import { runWithSpecialists } from './agent-specialists.ts';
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
    input: { artifactId: PRIMARY, sha256: DIGEST, displayName: 'source.mp4' },
    inputSessionId: MAP, idempotencyKey: PRIMARY, prepared: { productionId: PRODUCTION, digest: DIGEST },
    rememberPlan: () => assert.fail('retry should use the existing plan'),
  };
  await assert.rejects(runWithSpecialists(args), /Start could not be confirmed/);
  assert.equal(await runWithSpecialists(args), PRODUCTION);
  assert.deepEqual(calls, [0, 1].map(() => ({
    action: 'start', productionId: PRODUCTION, expected_plan_digest: DIGEST,
  })));
});
