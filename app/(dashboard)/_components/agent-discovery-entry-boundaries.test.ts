import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import '../../../test/support/tsx-register.mjs';
import { anchors } from '../../../test/support/dom.mjs';
import generated from '../../../test-fixtures/generated/agent-marketplace-slice1.json' with { type: 'json' };
import work from '../../../test-fixtures/generated/outcome-orchestration.json' with { type: 'json' };

// Outside Next the server marker is inert and React 18 has no request cache.
registerHooks({ resolve(specifier, context, next) {
  if (specifier === 'server-only') return { url: 'data:text/javascript,', shortCircuit: true };
  if (specifier === 'react' && context.parentURL?.endsWith('/agent-marketplace-samples-server.ts'))
    return { url: 'data:text/javascript,export const cache=fn=>fn', shortCircuit: true };
  return next(specifier, context);
} });
const { renderToStaticMarkup: render } = await import('react-dom/server');
const React = await import('react');
const auth = await import('../../../test/support/stubs/supabase-server.ts');
const { default: Agents } = await import('../workflows/page.tsx');
const { default: Browse } = await import('../browse/page.tsx');
const { default: Build } = await import('../create/page.tsx');
const { default: Start } = await import('../work/start/page.tsx');
const { default: AgentHomeFrame } = await import('./agent-home-frame.tsx');

const links = anchors(render(React.createElement(AgentHomeFrame, { children: null })));
test('Build opens the agent plan canvas and returns to the originating workspace', () => {
  assert.equal(links.find(link => link.label === 'Build an agent')?.href, '/create');
  for (const [from, back] of [[undefined, '/workflows'], ['training', '/training']]) {
    const html = render(Build({ searchParams: { from } }));
    assert.match(html, /aria-label="Agent plan"/);
    assert.deepEqual(anchors(html).map(link => link.href), [back]);
  }
});

test('the Marketplace tab and old Browse links lead to the same signed-in discovery results', async t => {
  const catalog = links.find(link => link.label === 'Expert Agents Marketplace')?.href;
  assert.equal(catalog, '/workflows?tab=rent');
  assert.throws(Browse, { digest: `NEXT_REDIRECT;replace;${catalog};307;` });
  auth.__setSession({ id: 'buyer' }, 'synthetic');
  auth.__setRow('users', { id: 'buyer', organization_id: 'org' });
  t.after(auth.__reset);
  const sessions: string[] = [];
  let readable = true;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const { pathname } = new URL(url);
    // Captured agent-discovery GET and approvedListings envelopes on Backend
    // bb79fe4 with the generated catalog resume and no other listings.
    if (pathname === '/api/v2/agent-training/marketplace-listings') return Response.json({ ok: true, listings: [] });
    if (pathname !== '/api/v2/agents/discovery') return new Response(null, { status: 503 });
    sessions.push(new Headers(init.headers).get('authorization'));
    return readable ? Response.json({ ok: true, agents: [generated.available], ownShared: [], hiring: { status: 'ready', briefs: [] } })
      : new Response(null, { status: 503 });
  });
  async function marketplace() {
    const frame = await Agents({ searchParams: { tab: 'rent' } });
    // Resolve the server slots which Next streams inside the client frame.
    const children = await Promise.all(React.Children.toArray(frame.props.children).map(async slot => {
      const child = slot.props.children;
      return child.type(child.props);
    }));
    return render(React.cloneElement(frame, {}, ...children));
  }
  const html = await marketplace();
  assert.ok(anchors(html).some(link => link.href === `/workflows/${generated.available.slug}`));
  assert.doesNotMatch(html, /Some trained agents couldn’t be loaded/);
  readable = false;
  const outage = await marketplace();
  assert.match(outage, /Some trained agents couldn’t be loaded/);
  assert.doesNotMatch(outage, /No results/);
  assert.deepEqual(sessions, ['Bearer synthetic', 'Bearer synthetic']);
});

test('Your agents opens the existing planner only when planning is available', async t => {
  assert.equal(links.find(link => link.label === 'Plan multi-agent work')?.href, '/work/start');
  auth.__setSession({ id: 'buyer' }, 'synthetic');
  auth.__setRow('users', { id: 'buyer', organization_id: 'org' });
  t.after(auth.__reset);
  let status = 200;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(new URL(url).pathname, '/api/v2/outcome-productions');
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer synthetic');
    return status === 200 ? Response.json(work.responses.list) : new Response(null, { status });
  });
  const html = render(await Start());
  assert.match(html, /Show agent inputs/);
  assert.match(html, /Use two agents in order/);
  status = 503;
  const outage = render(await Start());
  assert.match(outage, /Couldn’t check whether planning is available/);
  assert.doesNotMatch(outage, /Plan this outcome/);
  status = 404;
  await assert.rejects(Start(), { digest: 'NEXT_REDIRECT;replace;/workflows;307;' });
});
