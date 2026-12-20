import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import '../../../test/support/tsx-register.mjs';
import { anchors, textOf } from '../../../test/support/dom.mjs';
import fixture from '../../../test-fixtures/generated/marketplace-chain-offering.v1.json' with { type: 'json' };
import work from '../../../test-fixtures/generated/outcome-orchestration.json' with { type: 'json' };

const { renderToStaticMarkup: render } = await import('react-dom/server');
const auth = await import('../../../test/support/stubs/supabase-server.ts');
const { default: ChainPage } = await import('../workflows/chains/[slug]/page.tsx');
const { default: StartWorkPage } = await import('../work/start/page.tsx');
const offering = fixture.resumes.grantedBuyer;
const params = { slug: offering.slug };

const root = join(import.meta.dirname, '..', '..', '..');
const resume = readFileSync(join(import.meta.dirname, 'chain-offering-resume.tsx'), 'utf8');
const parser = readFileSync(join(root, 'lib', 'agent-chain-offerings.ts'), 'utf8');

test('an installed private preview links to the ordinary planner without selecting agents or starting work', async t => {
  assert.equal(existsSync(join(root, 'app', '(dashboard)', 'marketplace')), false);
  auth.__setSession({ id: 'buyer' }, 'synthetic');
  auth.__setRow('users', { id: 'buyer', organization_id: 'org' });
  t.after(auth.__reset);
  const reads: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const { pathname } = new URL(url);
    reads.push(`${init?.method ?? 'GET'} ${pathname}`);
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer synthetic');
    if (pathname === '/api/v2/outcome-productions') return Response.json(work.responses.list);
    assert.equal(pathname, `/api/v2/agents/discovery/chains/${offering.slug}`);
    // /chains/:slug envelope captured with the generated granted-buyer resume.
    return Response.json({ ok: true, offering });
  });
  const html = render(await ChainPage({ params }));
  assert.ok(html.includes(offering.name));
  for (const node of offering.orderedChain) assert.ok(textOf(html).includes(node.name));
  assert.ok(html.includes(offering.version.digest.slice(0, 12)));
  assert.equal(anchors(html).find(link => link.label === 'Plan multi-agent work')?.href, '/work/start');
  const planner = render(await StartWorkPage());
  assert.match(planner, /Work options/);
  assert.match(planner, /Use two agents in order/);
  assert.match(planner, /Plan this outcome/);
  assert.doesNotMatch(planner, /Start production/);
  assert.deepEqual(reads, [`GET /api/v2/agents/discovery/chains/${offering.slug}`, 'GET /api/v2/outcome-productions']);
});

test('a private chain is indistinguishable from a nonexistent chain outside its audience', async t => {
  t.after(auth.__reset);
  const paths: string[] = [];
  t.mock.method(globalThis, 'fetch', async url => {
    paths.push(new URL(url).pathname);
    return new Response(null, { status: 404 });
  });
  await assert.rejects(ChainPage({ params }), { digest: 'NEXT_REDIRECT;replace;/login;307;' });
  assert.deepEqual(paths, []);
  auth.__setSession({ id: 'other' }, 'synthetic');
  for (const slug of [offering.slug, 'nonexistent']) {
    await assert.rejects(ChainPage({ params: { slug } }), { message: 'NEXT_NOT_FOUND' });
  }
  assert.deepEqual(paths, [`/api/v2/agents/discovery/chains/${offering.slug}`, '/api/v2/agents/discovery/chains/nonexistent']);
});

test('an outage or unreadable component evidence disables the entire chain', async t => {
  auth.__setSession({ id: 'buyer' }, 'synthetic');
  t.after(auth.__reset);
  const broken = structuredClone(offering);
  Reflect.deleteProperty(broken.orderedChain[1], 'evidenceChannels');
  const replies = [new Response(null, { status: 503 }), Response.json({ ok: true, offering: broken })];
  t.mock.method(globalThis, 'fetch', async () => replies.shift());
  for (let i = 0; i < 2; i++) {
    const html = render(await ChainPage({ params }));
    assert.match(html, /role="alert"/);
    assert.match(html, /Nothing about this chain could be verified, so acquiring and running are disabled/);
    assert.doesNotMatch(html, /<button|<a |Plan multi-agent work|Use this chain/);
    assert.ok(!textOf(html).includes(offering.orderedChain[0].name));
  }
  assert.equal(replies.length, 0);
});

test('the parser refuses fabricated consequences and missing disclosures', () => {
  assert.match(parser, /zeroDefault !== \(ceiling\.maxProviderCalls === 0 && ceiling\.maxSpendMinor === 0\)/);
  assert.match(parser, /Local paths are never sent to the server/);
  assert.match(parser, /removes access, not history/);
  assert.match(parser, /orderedChain\.length !== 2/);
});

test('acquisition consents to the exact composition and cannot double-fire', () => {
  assert.match(resume, /offeringVersionId: offering\.version\.id, offeringDigest: offering\.version\.digest/);
  assert.match(resume, /if \(inFlight\.current\) return;/);
  assert.match(resume, /operationKeys\.current\.get\(fingerprint\)/);
  assert.match(resume, /disabled=\{busy \|\| !confirmUninstall\}/);
  assert.match(resume, /offering\.acquisition\?\.authority === 'exact'/);
  assert.match(resume, /offering\.acquisition\?\.authority === 'upgrade_required'/);
});

test('the chain resume preserves the no-blending and privacy language', () => {
  assert.match(resume, /Tukido does not combine them into a score, rating, or rank/);
  assert.match(resume, /stays private to your organization/);
  assert.match(resume, /If Step 1 does not succeed, Step 2 never runs/);
  assert.match(resume, /own connections and credentials/);
  assert.doesNotMatch(resume, /trust score|reliability|star rating|leaderboard/i);
});
