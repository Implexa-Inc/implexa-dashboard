import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSync } from 'esbuild';
import { fileURLToPath } from 'node:url';

const routePath = fileURLToPath(new URL('./route.ts', import.meta.url));
const code = buildSync({
  entryPoints: [routePath], bundle: true, platform: 'node', format: 'cjs', write: false,
  external: ['@/lib/supabase/server'],
}).outputFiles[0].text;
const runId = '00000001-0002-0003-0004-000000000005';
const afterTitle = 'Approved `title` [link](https://fixture.invalid/)';
const action = {
  repository: 'fixture/private-sandbox', issueNumber: 2, beforeTitle: 'Before approval', afterTitle,
  approvalDigest: 'a'.repeat(64), state: 'verified',
  receipt: { eventId: 97, eventAt: '2026-12-01T00:00:12Z', title: afterTitle },
};
const run = { id: runId, runState: 'failed', playbookGithubIssueTitle: action };

function route(fixture = run, { owner = true, upstreamStatus = 200 } = {}) {
  const handler = { exports: {} };
  const calls: { url: string; method: string; bearer: string }[] = [];
  const require = (name: string) => {
    assert.equal(name, '@/lib/supabase/server');
    return { createClient: () => ({ auth: { getSession: async () => ({
      data: { session: owner ? { access_token: 'fixture-owner' } : null },
    }) } }) };
  };
  const fetch = async (url: string, init: RequestInit) => {
    calls.push({ url, method: init.method!, bearer: new Headers(init.headers).get('authorization')! });
    return Response.json({ run: fixture }, { status: upstreamStatus });
  };
  new Function('module', 'exports', 'require', 'fetch', code)(handler, handler.exports, require, fetch);
  const { GET } = handler.exports as { GET(request: Request, input: { params: { id: string } }): Promise<Response> };
  return { calls, run: () => GET(new Request(`https://work.invalid/api/runs/${runId}/github-summary`), { params: { id: runId } }) };
}

test('the original owner can download a private summary from the saved receipt without any write', async () => {
  const api = route();
  const response = await api.run();
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-disposition')!, /attachment; filename="github-title-summary.md"/);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  const summary = await response.text();
  assert.match(summary, /GitHub timeline event\*\* 97/);
  assert.match(summary, /fixture\/private-sandbox/);
  assert.ok(summary.includes('`` ' + afterTitle + ' ``'), 'provider text is fenced as literal Markdown');
  assert.match(summary, /worker’s delivery step failed/);
  assert.deepEqual(api.calls.map(call => ({ ...call, url: new URL(call.url).pathname + new URL(call.url).search })), [{
    url: `/api/v2/runs/${runId}?continuationMedia=1`, method: 'GET', bearer: 'Bearer fixture-owner',
  }]);
});

test('the summary refuses anonymous, foreign, unverified, or nonfailed results', async () => {
  const anonymous = route(run, { owner: false });
  assert.equal((await anonymous.run()).status, 401);
  assert.equal(anonymous.calls.length, 0);
  for (const unavailable of [
    route(run, { upstreamStatus: 404 }),
    route({ ...run, id: 'foreign-run' }),
    route({ ...run, runState: 'running' }),
    route({ ...run, runState: 'completed' }),
    route({ ...run, playbookGithubIssueTitle: { ...action, state: 'pending_verification' } }),
    route({ ...run, playbookGithubIssueTitle: { ...action, receipt: { ...action.receipt, title: 'Wrong title' } } }),
  ]) {
    const response = await unavailable.run();
    assert.equal(response.status, 404);
    assert.equal(await response.text(), '');
  }
});
