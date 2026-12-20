// node --test app/(dashboard)/_components/step-trace-refresh.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { render } from '../../../lib/test/render.ts';

const CMP = readFileSync(join(process.cwd(), 'app', '(dashboard)', '_components', 'step-trace-refresh.tsx'), 'utf8');
const PAGE = readFileSync(join(process.cwd(), 'app', '(dashboard)', 'runs', '[id]', 'page.tsx'), 'utf8');

test('the refresh control re-fetches the server component (router.refresh) inside a transition', async () => {
  assert.match(CMP, /'use client'/, 'must be a client component to have an onClick');
  assert.match(CMP, /router\.refresh\(\)/, 'refresh re-runs the server render, repainting the trace');
  assert.match(CMP, /useTransition/, 'wrapped in a transition so it can show a pending/spin state');
  assert.match(CMP, /animate-spin/, 'the icon spins while refetching');
  assert.match(CMP, /'Refresh'/, 'the control has a visible label, not an icon-only hit target');
  assert.doesNotMatch(CMP, /ml-auto/, 'refresh stays beside the trace status instead of being stranded at the far edge');
  const button = await render('step-trace-refresh.tsx', {});
  try {
    await button.click(button.getByText('Refresh'));
    assert.deepEqual(button.calls, { refresh: 1, push: [], replace: [], backend: [] });
  } finally { button.cleanup(); }
});

test('the Step trace header renders the refresh control', () => {
  assert.match(PAGE, /import StepTraceRefresh from/, 'the page imports it');
  // A separate interrupted-history trace is deliberately static.
  const live = PAGE.match(/<RunStepTrace\s+entries=\{steps\}\s+live=\{info\.state === 'running'\}[\s\S]*?\/>/g);
  assert.equal(live?.length, 1, 'locate the live trace independently of historical traces');
  assert.match(live[0], /action=\{<StepTraceRefresh \/>/, 'the control is handed to the live trace header');
});

test('the shared trace renders the refresh control in its own header', async () => {
  await import('../../../test/support/tsx-register.mjs');
  const { default: RunStepTrace } = await import('./run-step-trace.tsx');
  const { default: StepTraceRefresh } = await import('./step-trace-refresh.tsx');
  // Backend 0aa2eb9 recordRunHeartbeat → skill_runs.progress.history, using makeWorkflowDb.
  const entries = [{"at":"2026-12-20T13:15:15.784Z","note":"reading the brief","step":"1/2"}];
  const html = renderToStaticMarkup(createElement(RunStepTrace, {
    entries, live: true, action: createElement(StepTraceRefresh),
  }));
  assert.match(html, />Step trace<\/span>.*?>live<\/span><button[^>]+aria-label="Refresh step trace".*?<\/button><\/div><ol/);
  assert.match(html, /reading the brief/);
});
