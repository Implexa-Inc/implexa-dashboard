// node --test "app/(dashboard)/runs/*/superseded-shell.test.ts"
//
// The run permalink's behaviour when the run belongs to an outcome production.
//
// THE INCIDENT. A two-agent production succeeded and both runs verified
// complete, but following the child link landed on a QUEUED EXECUTION SHELL
// left behind when the node was rerouted to another engine. The page announced
// "This run stalled" and offered "Run again" — inviting a duplicate of work the
// production had already finished and already paid for.
//
import { renderRunPage } from '../../../../test/support/render-run-page.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import fixture from '../../../../test-fixtures/generated/outcome-orchestration.json' with { type: 'json' };
import { parseLineageResponse } from '../../../../lib/outcome-production-detail.ts';
import { supersedesFailureNarrative } from '../../_components/production-lineage-narrative.ts';

const PAGE = readFileSync(join(process.cwd(), 'app', '(dashboard)', 'runs', '[id]', 'page.tsx'), 'utf8');
const RAW = fixture as unknown as Record<string, any>;

const superseded = parseLineageResponse(RAW.responses.lineageSupersededShell)!;
const authoritative = parseLineageResponse(RAW.responses.lineageAuthoritative)!;

test('the page asks the backend for lineage and renders the parent link', () => {
  assert.match(PAGE, /loadProductionLineage\(r\.id, session\.access_token\)/,
    'lineage is read for the run being displayed');
  assert.match(PAGE, /<ProductionLineageBanner lineage=\{productionLineage\}/,
    'a run inside a production always points at its parent');
});

test('a superseded shell demotes the page\'s own "this run stalled" conclusion', () => {
  assert.equal(supersedesFailureNarrative(superseded), true);
  assert.equal(supersedesFailureNarrative(authoritative), false);
  assert.equal(supersedesFailureNarrative(null), false);

  // The failure block's headline is conditional on it, and the superseded copy
  // is explicitly NOT a claim about the work.
  assert.match(PAGE, /supersededByRelated\s*$|supersededByRelated/m);
  assert.match(PAGE, /What this superseded attempt recorded before it was replaced/,
    'the stall becomes a footnote about an abandoned attempt');
  assert.match(PAGE, /\{supersededByRelated\s*\n?\s*\?\s*'What this superseded attempt/,
    'the headline itself is what changes, not just the styling');
});

test('a settled node offers no new run on either the abandoned shell or the completed authority', async () => {
  for (const [mode, lineage] of [['stalled', RAW.responses.lineageSupersededShell], ['completed', RAW.responses.lineageAuthoritative]]) {
    const { links, buttons } = await renderRunPage({ mode, lineage });
    assert.ok(links.some(link => link.href === `/runs/productions/${lineage.lineage.productionId}`));
    assert.ok(!links.some(link => link.label.startsWith('Run again')), mode);
    assert.ok(!buttons.some(label => label.startsWith('Open this task in')), mode);
    if (mode === 'completed') assert.ok(buttons.includes('Run again with these changes'), 'revision stays available');
  }
});

test('independent work can start again unless recovery already produced an answer', async () => {
  const finished = await renderRunPage();
  assert.ok(finished.links.some(link => link.href === '/workflows/studio?run=1'));
  const failed = await renderRunPage({ mode: 'failed' });
  assert.ok(failed.links.some(link => link.label === 'Run again'));
  assert.ok(failed.buttons.some(label => label.startsWith('Open this task in')));
  const recovered = await renderRunPage({ mode: 'recovered' });
  assert.ok(!recovered.links.some(link => link.label === 'Run again'));
  assert.ok(!recovered.buttons.some(label => label.startsWith('Open this task in')));
});

test('unavailable lineage keeps the result readable without suggesting a new run', async () => {
  for (const mode of ['completed', 'failed']) {
    const { text, links, buttons } = await renderRunPage({ mode, lineage: null });
    assert.match(text, /couldn’t check whether this run belongs to a production/);
    assert.ok(!links.some(link => link.label.startsWith('Run again')));
    assert.ok(!buttons.some(label => label.startsWith('Open this task in')));
    if (mode === 'completed') assert.match(text, /Finished result/);
  }
});

test('disabled production support only permits an independently verified direct request', async () => {
  for (const source of ['dashboard', 'desktop']) {
    const direct = await renderRunPage({ lineage: 'disabled', source });
    assert.ok(direct.links.some(link => link.href === '/workflows/studio?run=1'));
  }
  for (const options of [{}, { source: 'outcome_orchestration' }, { source: 'dashboard', lineage: null },
    ...['owner', 'context', 'malformed', 'grant', 'error'].map(conflict => ({ source: 'dashboard', conflict }))]) {
    const result = await renderRunPage({ lineage: 'disabled', ...options });
    assert.ok(!result.links.some(link => link.label.startsWith('Run again')));
    assert.match(result.text, /couldn’t check whether this run belongs to a production/);
  }
});

test('redirecting to the authoritative run is preferred, but only when nothing is lost', () => {
  assert.match(PAGE, /function safeToRedirectToAuthority\(/);
  // A shell that wrote something of its own is NOT redirected away from.
  assert.match(PAGE, /if \(ownOutput && ownOutput\.trim\(\)\) return null;/);
  // Nor is one whose "authority" has not actually completed.
  assert.match(PAGE, /authoritativeRunState !== 'completed'/);
  // The redirect discloses where it came from rather than moving silently…
  assert.match(PAGE, /redirect\(`\/runs\/\$\{authority\}\?superseded=\$\{encodeURIComponent\(r\.id\)\}`\)/);
  assert.match(PAGE, /You followed a link to an earlier execution attempt that was superseded/);
  // …and a reader who deliberately returns to the shell is not bounced again.
  assert.match(PAGE, /searchParams\?\.keep === '1'/);
  assert.match(PAGE, /\?keep=1/);
  // A run is never redirected to itself: the failure mode here is not a wrong
  // label, it is an infinite redirect that takes the page down.
  assert.match(PAGE, /if \(lineage\.authoritativeRunId === viewedRunId\) return null;/);
  assert.match(PAGE, /safeToRedirectToAuthority\(productionLineage, r\.output_markdown, r\.id\)/);
});

test('the production lineage supersedes the generic same-agent sibling hint', () => {
  // Continuation lineage and production lineage are both exact, but the
  // production parent names the authoritative run for the whole node. Do not
  // offer a second answer when that stronger relationship exists.
  assert.match(PAGE, /\{relatedRun && productionLineage === null && \(/);
});

test('the fixture\'s superseded shell is exactly the reference incident', () => {
  assert.equal(superseded.superseded, true);
  assert.equal(superseded.isAuthoritative, false);
  assert.equal(superseded.nodeOutcomeLabel, 'succeeded', 'the NODE succeeded — only this attempt did not');
  assert.equal(superseded.authoritativeRunState, 'completed');
  assert.notEqual(superseded.viewedRunId, superseded.authoritativeRunId);
});
