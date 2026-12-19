// Tests for lib/web-analytics.ts: no secret in an app URL reaches Vercel Web Analytics.
import { createRequire } from 'node:module';
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { scrubAnalyticsUrl } from './web-analytics.ts';

test('auth codes, reset tokens and fragment tokens are removed', () => {
  assert.equal(
    scrubAnalyticsUrl('https://app.implexa.ai/auth/callback?code=abc123&next=%2Fcoach'),
    'https://app.implexa.ai/auth/callback',
  );
  assert.equal(
    scrubAnalyticsUrl('https://app.implexa.ai/reset-password?token_hash=xyz&type=recovery'),
    'https://app.implexa.ai/reset-password',
  );
  assert.equal(
    scrubAnalyticsUrl('https://app.implexa.ai/login#access_token=secret&refresh_token=secret2'),
    'https://app.implexa.ai/login',
  );
});

test('marketing source parameters are kept', () => {
  assert.equal(
    scrubAnalyticsUrl('https://app.implexa.ai/signup?next=%2Fcoach&cta=tukido_experts&lp=%2F&utm_source=tukido.ai&utm_medium=site&utm_campaign=experts&email=a%40b.c'),
    'https://app.implexa.ai/signup?utm_source=tukido.ai&utm_medium=site&utm_campaign=experts&cta=tukido_experts&lp=%2F',
  );
});

test('share-link tokens are masked', () => {
  assert.equal(scrubAnalyticsUrl('https://app.implexa.ai/s/tok_123'), 'https://app.implexa.ai/s/[token]');
  assert.equal(scrubAnalyticsUrl('https://app.implexa.ai/s/tok_123/install?x=1'), 'https://app.implexa.ai/s/[token]/install');
  assert.equal(scrubAnalyticsUrl('https://app.implexa.ai/s/run/tok_456'), 'https://app.implexa.ai/s/run/[token]');
});

test('ordinary pages pass through and unparseable URLs are dropped', () => {
  assert.equal(scrubAnalyticsUrl('https://app.implexa.ai/coach'), 'https://app.implexa.ai/coach');
  assert.equal(scrubAnalyticsUrl('https://app.implexa.ai/session-review'), 'https://app.implexa.ai/session-review');
  assert.equal(scrubAnalyticsUrl('not a url'), null);
});

test('proposal links expose no opaque path, query or fragment to analytics or referrers', async () => {
  const handle = 'Private-A_b'.repeat(20);
  for (const suffix of ['', '/more', '?ref='+handle+'&utm_source='+handle+'#'+handle]) {
    assert.equal(scrubAnalyticsUrl('https://app.implexa.ai/agent-proposals/'+handle+suffix),
      'https://app.implexa.ai/agent-proposals/[handle]');
  }
  const config = createRequire(import.meta.url)('../next.config.js');
  const rules = await config.headers();
  assert.ok(rules.some((rule:any) => rule.source === '/agent-proposals/:path*'
    && rule.headers.some((header:any) => header.key === 'Referrer-Policy' && header.value === 'no-referrer')));
});

test('the deployed referrer policy cannot overwrite private routes with a global default', async () => {
  const load = createRequire(import.meta.url);
  const edge = load('../vercel.json');
  const rules = await load('../next.config.js').headers();
  type Rule = { source: string; headers: { key: string; value: string }[] };
  const referrers = (rule: Rule) => rule.headers.filter(header => header.key.toLowerCase() === 'referrer-policy');
  assert.deepEqual(edge.headers.flatMap(referrers), []);
  for (const path of ['/review/:path*', '/agent-proposals/:path*', '/login', '/cli-auth', '/auth/:path*', '/signup', '/get-app']) {
    const applied = rules.filter((rule: Rule) => rule.source === '/:path*' || rule.source === path).flatMap(referrers);
    assert.deepEqual(applied.map((header: { value: string }) => header.value), ['strict-origin-when-cross-origin', 'no-referrer']);
  }
});

test('Desktop edit references and file ids stay out of analytics', () => {
  assert.equal(scrubAnalyticsUrl('https://app.implexa.ai/review/run?artifact=file&editDraft=td_ABCDEFGHJKLM'),
    'https://app.implexa.ai/review/run');
});
