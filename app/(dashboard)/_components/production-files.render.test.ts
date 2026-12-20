import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { render } from '../../../lib/test/render.ts';
import '../../../test/support/tsx-register.mjs';
// getProductionDetail, getProductionReceipt and getReviewPacket captured after
// each real brokered settlement in the 0762 named handoff PostgreSQL test.
import fixtures from '../../../test/fixtures/production-files.json' with { type: 'json' };

// The server environment marker does no work in the isolated Next renderer.
const marker = registerHooks({
  resolve(name, context, next) {
    return name === 'server-only' ? { url: 'data:text/javascript,export{}', shortCircuit: true } : next(name, context);
  },
});
const auth = await import('../../../test/support/stubs/supabase-server.ts');
const { default: ProductionPage } = await import('../runs/productions/[id]/page.tsx');
const { default: Monitor } = await import('./outcome-production-monitor.tsx');
const { default: ReviewPage } = await import('../review/[runId]/page.tsx');
const { default: Room } = await import('./review-room.tsx');
const { renderToStaticMarkup } = await import('react-dom/server');
marker.deregister();

// Pass the actual server-selected client props through to the DOM renderer.
function propsFor(element: any, type: unknown): any {
  if (element?.type === type) return element.props;
  for (const child of [element?.props?.children].flat(Infinity)) {
    if (child && typeof child === 'object') {
      const match = propsFor(child, type);
      if (match) return match;
    }
  }
}

function connect(t: test.TestContext, sample: typeof fixtures[keyof typeof fixtures]) {
  auth.__setSession({ id: 'buyer' }, 'synthetic');
  t.after(auth.__reset);
  const id = sample.detail.production.id;
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    const { pathname } = new URL(url);
    if (pathname === `/api/v2/outcome-productions/${id}/detail`) return Response.json(sample.detail);
    if (pathname === `/api/v2/outcome-productions/${id}/receipt`) return Response.json(sample.receipt);
    if (pathname === `/api/v2/review/runs/${sample.review.run.id}`) return Response.json(sample.review);
    return new Response(null, { status: 503 });
  });
  return () => ProductionPage({ params: { id } });
}

for (const kind of ['clean', 'report', 'deck'] as const) {
  test(`${kind} shows all final files with exact Open, Finder and Review targets`, async t => {
    const sample = fixtures[kind];
    const page = await connect(t, sample)();
    const props = propsFor(page, Monitor);
    assert.ok(props);
    const opened: string[] = [], revealed: string[] = [];
    const monitor = await render('outcome-production-monitor.tsx', props, { bridge: {
      openPath: async (value: string) => { opened.push(value); return { ok: true }; },
      revealPath: async (value: string) => { revealed.push(value); return { ok: true }; },
    } });
    try {
      const region = monitor.document.querySelector('[aria-label="Final deliverable"]')!;
      const rows = Array.from(region.querySelectorAll('li'));
      const node = sample.detail.production.nodes.at(-1)!;
      assert.equal(rows.length, kind === 'clean' ? 1 : 2);
      assert.ok(region.textContent!.includes(rows.length === 1 ? '1 final output' : '2 final outputs'));
      assert.doesNotMatch(region.textContent!, /Not listed|\/private\//);
      if (kind !== 'clean') assert.doesNotMatch(region.textContent!, /clean\.csv|1 final output/);
      for (const file of node.execution.artifacts) {
        const row = rows.find(item => item.textContent!.includes(file.name))!;
        assert.ok(row && row.textContent!.includes(file.digest.slice(0, 12)));
        const button = (name: string) => Array.from(row.querySelectorAll('button')).find(item => item.textContent === name)!;
        await monitor.click(button('Open'));
        await monitor.click(button('Finder'));
        assert.equal(opened.pop(), file.validatedPath);
        assert.equal(revealed.pop(), file.validatedPath);
        const link = new URL(row.querySelector('a')!.href);
        assert.equal(link.pathname, '/review/' + sample.review.run.id);
        assert.equal(file.runId, sample.review.run.id);
        const searchParams = Object.fromEntries(link.searchParams);
        assert.deepEqual(searchParams, { artifact: file.id, sha256: file.digest });
        assert.equal(link.hash, '');
        const review = await ReviewPage({ params: { runId: file.runId }, searchParams });
        const room = propsFor(review, Room);
        assert.equal(room.initialArtifactId, file.id);
        const view = await render('review-room.tsx', room);
        try {
          const identity = view.document.querySelector('[aria-label="Review version identity"]')!;
          if (rows.length > 1) {
            const selected = (target: typeof file) => {
              assert.ok(identity.closest('details')!.open);
              assert.match(identity.textContent!, /2 validated final files available/);
              assert.ok(identity.textContent!.includes('Selected file · ' + target.name));
              assert.ok(identity.textContent!.includes('sha256 ' + target.digest.slice(0, 12)));
              assert.doesNotMatch(view.text(), /latest validated|Review latest final|could not be identified/i);
            };
            const picker = view.document.querySelector('select')!;
            assert.equal(picker.value, file.id);
            selected(file);
            assert.ok(view.text().includes(file.digest.slice(0, 12)));
            const sibling = node.execution.artifacts.find(item => item.id !== file.id)!;
            await view.act(() => {
              picker.value = sibling.id;
              picker.dispatchEvent(new view.window.Event('change', { bubbles: true }));
            });
            await view.rerender(room);
            assert.equal(picker.value, sibling.id, 'an explicit initial target never locks the picker');
            selected(sibling);
            assert.ok(!identity.textContent!.includes(file.digest.slice(0, 12)));
          } else {
            assert.match(identity.textContent!, /Latest validated final output: clean\.csv/);
          }
        } finally { view.cleanup(); }
      }
    } finally { monitor.cleanup(); }
  });
}

test('an explicit production file must still match its run, artifact and digest in Review', async t => {
  const sample = structuredClone(fixtures.deck);
  connect(t, sample);
  const [deck, workbook] = sample.review.artifacts;
  const params = { runId: deck.runId };
  const target = { artifact: deck.id, sha256: deck.sha256 };
  async function unavailable(searchParams: typeof target) {
    const page = await ReviewPage({ params, searchParams });
    assert.equal(propsFor(page, Room), undefined);
    assert.match(renderToStaticMarkup(page), /Review file unavailable/);
  }
  await unavailable({ ...target, artifact: workbook.id });
  await unavailable({ ...target, sha256: workbook.sha256 });
  await unavailable({ ...target, artifact: sample.detail.production.nodes[0].execution.artifacts[0].id });
  sample.review.artifacts.shift();
  await unavailable(target);
  for (const searchParams of [{}, { artifact: deck.id }]) {
    const ordinary = await ReviewPage({ params, searchParams });
    assert.ok(propsFor(ordinary, Room), 'unbound links retain ordinary selection');
  }
  sample.review.sources.artifacts = 'unavailable';
  await unavailable({ artifact: workbook.id, sha256: workbook.sha256 });
});

test('a generic review distinguishes multiple files, withheld evidence and no proven final', async t => {
  const sample = structuredClone(fixtures.report);
  connect(t, sample);
  const params = { runId: sample.review.run.id };
  const read = async () => propsFor(await ReviewPage({ params }), Room);
  const [workbook, report] = sample.review.artifacts;
  // Different verification times do not turn two deliverables into revisions of one file.
  workbook.validatedAt = '2025-01-01T00:00:00Z';
  const view = await render('review-room.tsx', await read());
  const identity = () => view.document.querySelector('[aria-label="Review version identity"]')!.textContent!;
  try {
    assert.match(identity(), /2 validated final files available/);
    assert.doesNotMatch(identity(), /latest/i);
    sample.review.sources.artifacts = 'unavailable';
    await view.rerender(await read());
    assert.match(identity(), /Final file details are unavailable/);
    assert.doesNotMatch(identity(), /validated|Selected file|sha256|Review latest/);

    sample.review.sources.artifacts = 'ready';
    workbook.role = 'source';
    report.status = 'declared';
    await view.rerender(await read());
    assert.match(identity(), /could not be identified/);
    assert.doesNotMatch(identity(), /Selected file|sha256|Review latest/);
  } finally { view.cleanup(); }
});

test('a later verified file stays accessible without being credited to the earlier receipt', async t => {
  const sample = structuredClone(fixtures.report);
  const receipt = sample.receipt.receipt;
  const [workbook, report] = sample.detail.production.nodes[1].execution.artifacts;
  // Withhold the workbook from the earlier evidence only.
  receipt.artifacts = receipt.artifacts.filter(file => file.id !== workbook.id);
  receipt.childReceipts[1].artifactDigests = [report.digest];
  const page = await connect(t, sample)();
  const monitor = await render('outcome-production-monitor.tsx', propsFor(page, Monitor));
  try {
    const rows = Array.from(monitor.document.querySelectorAll('[aria-label="Final files"] li'));
    assert.equal(rows.length, 2);
    const message = /Not listed in the settlement receipt/;
    assert.match(rows.find(row => row.textContent!.includes(workbook.name))!.textContent!, message);
    assert.doesNotMatch(rows.find(row => row.textContent!.includes(report.name))!.textContent!, message);
    assert.equal(rows[0].querySelectorAll('button').length, 2);
  } finally { monitor.cleanup(); }
});

test('source roles and missing locations never grant file actions, and truncation is explicit', async t => {
  const sample = structuredClone(fixtures.report);
  const page = connect(t, sample);
  const node = sample.detail.production.nodes[1].execution;
  const report = node.artifacts[1];
  report.role = 'source';
  const source = await page();
  assert.match(renderToStaticMarkup(source), /Receipt unavailable/);
  const monitor = await render('outcome-production-monitor.tsx', propsFor(source, Monitor));
  try {
    const region = monitor.document.querySelector('[aria-label="Final deliverable"]')!;
    assert.doesNotMatch(region.textContent!, /report\.pdf|Not listed in the settlement receipt/);
    assert.equal(region.querySelectorAll('a').length, 1);
    report.role = 'final_output';
    report.validatedPath = null;
    node.truncated.push('artifacts');
    await monitor.rerender(propsFor(await page(), Monitor));
    assert.match(region.textContent!, /report\.pdf · Local file location unavailable/);
    assert.match(region.textContent!, /list may be incomplete/);
    assert.equal(region.querySelectorAll('a').length, 1);
    assert.equal(region.querySelectorAll('button').length, 2);
  } finally { monitor.cleanup(); }
});

test('cross-run, duplicate and mismatched path substitutions are unavailable', async t => {
  const sample = structuredClone(fixtures.report);
  const page = connect(t, sample);
  const original = fixtures.report.detail.production;
  for (const mutate of [
    (detail: typeof original) => { detail.nodes[1].execution.artifacts[1].runId = detail.nodes[0].execution.runId; },
    (detail: typeof original) => { detail.nodes[1].execution.artifacts[1].id = detail.finalDeliverable.id; },
    (detail: typeof original) => { Object.assign(detail.nodes[1].execution.artifacts[1], { status: 'declared' }); },
    (detail: typeof original) => { detail.finalDeliverable.validatedPath = detail.nodes[0].execution.artifacts[0].validatedPath; },
    (detail: typeof original) => { detail.children[1].runId = detail.children[0].runId; },
    (detail: typeof original) => {
      const cleaner = detail.nodes[0];
      detail.finalDeliverable = { ...cleaner.execution.artifacts[0], ordinal: cleaner.ordinal, agentName: cleaner.agentName };
    },
  ]) {
    sample.detail.production = structuredClone(original);
    mutate(sample.detail.production);
    const response = await page();
    assert.equal(propsFor(response, Monitor), undefined);
    assert.match(renderToStaticMarkup(response), /Production unavailable/);
  }
});
