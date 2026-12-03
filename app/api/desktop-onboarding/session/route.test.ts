import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { buildSync } from 'esbuild';
import type { NextRequest as RequestType } from 'next/server';

const require = createRequire(import.meta.url);
const { NextRequest }: typeof import('next/server') = require('next/server');
const source = buildSync({ entryPoints: [new URL('./route.ts', import.meta.url).pathname], bundle: true,
  write: false, platform: 'node', format: 'cjs', packages: 'external' }).outputFiles[0].text;
const module = { exports: {} as { POST: (request: RequestType) => Promise<Response> } };
new Function('require', 'module', 'exports', source)(require, module, module.exports);
const { POST } = module.exports;

const owner = '11111111-1111-4111-8111-111111111111';
const proof = 'a'.repeat(64);
const secret = 'b'.repeat(64);

test('native pickup uses a signed server request and delivers only scoped browser cookies plus the integration key', async t => {
  const overrides = {
    DESKTOP_SIGN_IN_BFF_SECRET: secret,
    NEXT_PUBLIC_IMPLEXA_API_URL: 'https://backend.example.invalid',
    NEXT_PUBLIC_SUPABASE_URL: 'https://fixtureauth.example.invalid',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'fixture-anon-key',
  };
  const original = new Map(Object.keys(overrides).map(key => [key, process.env[key]]));
  Object.assign(process.env, overrides);
  t.after(() => {
    for (const [key, value] of original) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const jsonPart = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const accessToken = `${jsonPart({ alg: 'HS256' })}.${jsonPart({ exp: Math.floor(Date.now() / 1000) + 3600 })}.Zml4dHVyZQ`;
  const refresh = 'server-minted-refresh-fixture';
  let issuedUser = owner;
  let recordedServerRequests = 0;
  t.mock.method(global, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    if (url.origin === overrides.NEXT_PUBLIC_IMPLEXA_API_URL) {
      recordedServerRequests += 1;
      assert.equal(url.pathname, '/api/v2/cli-auth/desktop-browser-session');
      const headers = new Headers(init?.headers);
      const time = headers.get('x-tukido-desktop-time');
      assert.equal(headers.get('x-tukido-desktop-signature'), createHmac('sha256', Buffer.from(secret, 'hex'))
        .update(`tukido:desktop-sign-in:v1\n${time}\n${proof}`).digest('hex'));
      assert.deepEqual(JSON.parse(String(init?.body)), { desktopProof: proof });
      return Response.json({ status: 'approved', userId: owner, email: 'owner@example.invalid', apiKey: 'native-key-fixture',
        dashboardSession: { access_token: accessToken, refresh_token: refresh } });
    }
    assert.equal(url.origin, overrides.NEXT_PUBLIC_SUPABASE_URL);
    assert.equal(url.pathname, '/auth/v1/user');
    return Response.json({ id: issuedUser, email: 'owner@example.invalid' });
  });
  const request = (nativeHeaders = true) => new NextRequest('https://app.example.invalid/api/desktop-onboarding/session', {
    method: 'POST', body: JSON.stringify({ desktopProof: proof }),
    headers: nativeHeaders ? { 'x-tukido-desktop-signin': '1' } : {},
  });

  assert.equal((await POST(request(false))).status, 403);
  assert.equal(recordedServerRequests, 0);
  const response = await POST(request());
  assert.equal(response.status, 200);
  const cookies = response.headers.get('set-cookie') || '';
  assert.match(cookies, /sb-fixtureauth-auth-token=/);
  assert.match(cookies, /Path=\//i);
  assert.match(cookies, /Secure/i);
  assert.match(cookies, /SameSite=lax/i);
  assert.deepEqual(await response.json(), { status: 'approved', apiKey: 'native-key-fixture',
    userId: owner, email: 'owner@example.invalid' });
  assert.equal(response.headers.get('location'), null);

  issuedUser = '22222222-2222-4222-8222-222222222222';
  const mismatch = await POST(request());
  assert.equal(mismatch.status, 403);
  assert.equal(mismatch.headers.get('set-cookie'), null);
});
