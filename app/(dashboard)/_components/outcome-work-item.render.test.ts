// node --test "app/(dashboard)/_components/outcome-work-item.render.test.ts"
//
// The one Work item. What must hold:
//   1. The outcome is TYPED and rendered as the backend stated it — a partial
//      is "Partially delivered", never dressed up as success.
//   2. Artifacts carry their digests; provenance names the exact agent
//      versions and the versioned scorer; the plan receipt shows the
//      backend's settled figures verbatim.
//   3. Verification/judge states render as their own words — "not verified"
//      stays visible, never converted to a claim.

import test from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../../../lib/test/render.ts';
import fixture from '../../../test-fixtures/generated/outcome-orchestration.json' with { type: 'json' };

test('a delivered Work item shows artifacts with digests, provenance, and the plan receipt', async () => {
  const rendered = await render('outcome-work-item.tsx', { receipt: fixture.receipts.success });
  try {
    assert.ok(rendered.queryByText('Delivered'));
    assert.ok(rendered.document.querySelector('[aria-label="Work item"]'));

    // Artifacts, each with its digest prefix.
    assert.ok(rendered.queryByText('video_master.mp4'));
    assert.ok(rendered.queryByText('project-bundle.zip'));
    for (const artifact of fixture.receipts.success.artifacts) {
      assert.match(rendered.text(), new RegExp(artifact.digest.slice(0, 16)));
    }

    // Provenance: the exact selected path and the versioned scorer.
    assert.ok(rendered.queryByText(/1\. Cinematic Shot Generator/));
    assert.ok(rendered.queryByText(/2\. Visual Evidence & Remotion Compositor/));
    assert.match(rendered.text(), /outcome-scorer\.v1/);
    assert.match(rendered.text(), new RegExp(fixture.receipts.success.planDigest.slice(0, 12)));

    // The receipt's settled credit figures, verbatim.
    assert.match(rendered.text(), /35 credits/);
    assert.match(rendered.text(), /100 credits/);
    assert.ok(rendered.queryByText(/verification: verified complete/));
    assert.ok(rendered.queryByText(/Review:/));
  } finally { rendered.cleanup(); }
});

test('a partial outcome stays partial, with the typed reason and honest child states', async () => {
  const rendered = await render('outcome-work-item.tsx', { receipt: fixture.receipts.partial });
  try {
    assert.ok(rendered.queryByText('Partially delivered'));
    assert.equal(rendered.queryByText('Delivered'), null, 'a partial never renders the success badge');
    assert.match(rendered.text(), /One child did not complete/);
    assert.ok(rendered.queryByText(/verification: failed/), 'failure stays visible');
    assert.ok(rendered.queryByText(/judge: fail/));
    assert.equal(rendered.queryByText('video_master.mp4'), null, 'an unproduced artifact never renders');
  } finally { rendered.cleanup(); }
});

test('the absence of receipt-bound files makes no claim about later delivery', async () => {
  const rendered = await render('outcome-work-item.tsx', { receipt: fixture.receipts.failed });
  try {
    assert.ok(rendered.queryByText('No final files are listed in this receipt.'));
    assert.ok(rendered.queryByText('Not delivered'));
    assert.match(rendered.text(), /35 credits/);
  } finally { rendered.cleanup(); }
});

test('an unrelated receipt stays unavailable on both the detail page and its monitor fallback', async t => {
  await import('../../../test/support/tsx-register.mjs');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const auth = await import('../../../test/support/stubs/supabase-server.ts');
  const { default: ProductionPage } = await import('../runs/productions/[id]/page.tsx');
  auth.__setSession({ id: 'buyer' }, 'synthetic');
  t.after(auth.__reset);
  const { id } = fixture.productions.succeeded;
  let detailAvailable = true;
  let sameProduction = false;
  t.mock.method(globalThis, 'fetch', async url => {
    const path = new URL(url).pathname;
    if (path.endsWith('/detail')) return detailAvailable
      ? Response.json(fixture.responses.detailSucceeded) : new Response(null, { status: 404 });
    if (path.endsWith('/receipt')) return sameProduction
      ? Response.json(fixture.responses.receiptSuccess) : Response.json({ ok: true, receipt: fixture.receipts.cancelled });
    assert.equal(path, `/api/v2/outcome-productions/${id}`);
    return Response.json(fixture.responses.statusCompleted);
  });
  for (detailAvailable of [true, false]) {
    for (sameProduction of [false, true]) {
      const html = renderToStaticMarkup(await ProductionPage({ params: { id } }));
      assert.match(html, /35 credits spent/);
      assert.equal(html.includes('aria-label="Agent detail unavailable"'), !detailAvailable);
      assert.equal(html.includes('aria-label="Receipt unavailable"'), !sameProduction);
      assert.equal(html.includes('aria-label="Work item"'), sameProduction);
      assert.doesNotMatch(html, /Cancelled by owner/);
    }
  }
});
