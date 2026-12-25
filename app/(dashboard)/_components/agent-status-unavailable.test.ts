// node --test "app/(dashboard)/_components/agent-status-unavailable.test.ts"
//
// UNAVAILABLE MUST NOT RENDER AS HEALTHY.
//
// The agent-detail envelope reports the sections it could not read. Every one
// of those sections has an "empty" value that is indistinguishable from a good
// result — a null checklist, an empty warning list, no grade, an empty run
// list. Before this, the page consumed those values directly, so a failed read
// rendered as:
//   · an actionable "Activate" for an agent whose readiness nobody checked;
//   · no connection banner, i.e. "all your accounts are fine";
//   · "No runs yet", a factual claim about history we never read.
//
// Run the real page against captured responses, then mount its action props
// in the DOM so a hidden button cannot mask a live auto-open effect.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render } from '../../../lib/test/render.ts';
import { renderToStaticMarkup } from 'react-dom/server';
import { isValidElement, type ReactNode } from 'react';
import '../../../test/support/tsx-register.mjs';
import missing from '../../../lib/test/fixtures/training-owner-context/agent-detail-not-found.json' with { type: 'json' };
import failed from '../../../lib/test/fixtures/training-owner-context/agent-detail-unavailable.json' with { type: 'json' };
import fixture from '../../../lib/test/fixtures/coaching-run-inputs.json' with { type: 'json' };

const dir = import.meta.dirname;
const page = readFileSync(join(dir, '..', 'workflows', '[slug]', 'page.tsx'), 'utf8');
const supa = await import('../../../test/support/stubs/supabase-server.ts');
const agentPage = (await import('../workflows/[slug]/page.tsx')).default;
const AgentActions = (await import('./agent-actions.tsx')).default;
const { ActivationCard } = await import('./activation-card.tsx');
const accountId = '90000000-0000-4000-8000-000000000001';

async function readPage(detail: { status: number; body: unknown }, discovery = missing.status, run = '1') {
  const original = globalThis.fetch;
  supa.__reset();
  supa.__setSession({ id: accountId }, 'synthetic');
  supa.__setRow('users', { id: accountId, organization_id: 'fixture-org' });
  globalThis.fetch = async url => {
    const path = new URL(String(url)).pathname;
    if (path === '/api/v2/me/agents/owned/detail') return Response.json(detail.body, { status: detail.status });
    if (path === '/api/v2/agents/discovery/owned') return Response.json({}, { status: discovery });
    throw Error('Unexpected read ' + path);
  };
  try {
    return await agentPage({ params: { slug: 'owned' }, searchParams: { source: 'generated', tab: 'setup', run } });
  } finally { globalThis.fetch = original; }
}

test('a legacy result link opens Work only for a matching run in this agent’s history', async () => {
  const result = { id: 'run-a', skill_slug: 'owned', ran_at: '2026-12-01T12:00:00Z', status: 'completed' };
  const body = { ...fixture.detail, runs: { ...fixture.detail.runs, items: [result] } };
  const open = (run: string) => readPage({ status: 200, body }, 404, run);
  await assert.rejects(open('run-a'), /NEXT_REDIRECT:\/runs\/run-a$/);
  await assert.doesNotReject(open('unknown'));
  await assert.doesNotReject(open('1'));
});

test('a backend read failure is NOT rendered as a missing agent', async () => {
  for (const [detail, discovery] of [[failed, 404], [failed, 503], [missing, 503]] as const) {
    const html = renderToStaticMarkup(await readPage(detail, discovery));
    assert.match(html, /Agent status unavailable/);
    assert.match(html, /does not mean the agent\s+is gone/);
    assert.doesNotMatch(html, /No runs yet|>Activate<|>Run</);
    assert.ok(!supa.__queries().some(q => q.table === 'scheduled_skills'));
  }
  await assert.rejects(readPage(missing), /NEXT_NOT_FOUND/);
  assert.ok(supa.__queries().some(q => q.table === 'scheduled_skills'), 'a genuine absence still checks schedules');
});

test('an unreadable schedule list withholds the editor instead of showing "no schedule"', () => {
  // ScheduleManager REPLACES any existing routine on save, so rendering its
  // empty state over a failed read invites overwriting a cadence the user was
  // never shown.
  assert.match(page, /schedulesUnavailable \? \(/,
    'the Schedule card must branch on the unavailable flag');
  const guardAt = page.indexOf('schedulesUnavailable ? (');
  const managerAt = page.indexOf('<ScheduleManager');
  assert.ok(guardAt > -1 && guardAt < managerAt, 'the guard must gate the editor, not follow it');
  assert.match(page, /editing is disabled to[\s\S]{0,60}replacing a schedule you cannot see/);
});

test('the page branches on isUnavailable, never on a section value being empty', () => {
  assert.match(page, /const activationUnavailable = detail!\.isUnavailable\('activation'\)/);
  assert.match(page, /const connectionsUnavailable = detail!\.isUnavailable\('connections'\)/);
  assert.match(page, /const actionsBlocked = activationUnavailable \|\| connectionsUnavailable/,
    'the run action depends on readiness AND reachability; either being unread must withhold it');
});

function actionProps(node: ReactNode, type: unknown): Record<string, unknown>[] {
  if (Array.isArray(node)) return node.flatMap(child => actionProps(child, type));
  if (!isValidElement<{ children?: ReactNode; panel?: ReactNode }>(node)) return [];
  if (node.type === type) return [node.props];
  return [...actionProps(node.props.children, type), ...actionProps(node.props.panel, type)];
}

test('both direct AgentActions and the ActivationCard nested action are blocked', async () => {
  for (const section of ['activation', 'connections', 'lifecycle', 'discovery', null]) {
    // Even a stale active checklist and an explicit ?run=1 must not make a
    // failed dependency actionable. Keep all other gates ready independently.
    const body = structuredClone(fixture.detail);
    Object.assign(body.checklist, { readyToRun: true, setupReadAvailable: true });
    if (section && section !== 'discovery') body.unavailable = [section];
    const load = () => readPage({ status: 200, body }, section === 'discovery' ? 503 : 404);
    const dock = await load();
    const [action] = actionProps(dock, AgentActions);
    assert.equal(action.statusUnavailable, !!section);
    assert.equal(action.openOnArrival, true);
    if (section) {
      assert.match(renderToStaticMarkup(dock), /Running is paused/);
      const direct = await render('agent-actions.tsx', action);
      try {
        assert.ok(direct.getByText('Status unavailable').matches(':disabled'));
        assert.equal(direct.document.querySelector('[role=dialog]'), null);
        assert.deepEqual(direct.calls.backend, []);
      } finally { direct.cleanup(); }
    } else assert.match(renderToStaticMarkup(dock), />Run</);

    // Managed Setup moves the sole Run button from the dock into ActivationCard.
    Object.assign(body.checklist, { managedRuntimeSetup: true, setupContext: {
      accountId, versionId: body.workflow.workflow_version_id, requiredRouteClass: 'headless',
      needsBrowser: false, needsComputerUse: false, requiredGroups: [], missingRequiredGroups: [],
    } });
    const setup = await load();
    assert.equal(actionProps(setup, AgentActions).length, 0);
    const [card] = actionProps(setup, ActivationCard);
    assert.equal(card.statusUnavailable, !!section);
    let starts = 0;
    const nested = await render('activation-card.tsx', card, { exportName: 'ActivationCard',
      bridge: { prepareInstalledAgentRuntime: async () => { starts++; return { ok: true }; } } });
    try {
      assert.equal(starts, section ? 0 : 1);
      assert.equal(!!nested.queryByText('Run'), !section);
      assert.equal(!!nested.queryByText('Setup status unavailable'), !!section);
      assert.deepEqual(nested.calls.backend, []);
    } finally { nested.cleanup(); }
  }
});

test('the unavailable notice names each section and says running is paused', () => {
  assert.match(page, /Some status could not be loaded/);
  assert.match(page, /Setup and readiness status unavailable/);
  assert.match(page, /Connection status unavailable/);
  assert.match(page, /Running is paused until this loads/);
});

test('an unread run history does not render as the "No runs yet" empty state', () => {
  assert.match(page, /const runsPanel = \(\) => runsUnavailable \?/,
    'the unavailable branch must come BEFORE the length check, or empty wins');
  assert.match(page, /Run history unavailable/);
  assert.match(page, /This is not the same as having none/);
});

// ── the button itself, rendered ──────────────────────────────────────────────

test('RENDERED: statusUnavailable withholds the primary action entirely', async () => {
  const blocked = await render('agent-actions.tsx', {
    slug: 'daily-brief', name: 'Daily Brief', isActive: true, statusUnavailable: true,
  }, { bridge: null });
  try {
    assert.ok(blocked.queryByText('Status unavailable'), 'the button says what is wrong');
    assert.equal(blocked.queryByText('▶ Run now'), null, 'no Run now on an unverified basis');
    assert.equal(blocked.queryByText('Activate'), null, 'and no Activate either');
  } finally { blocked.cleanup(); }
});

test('RENDERED: the same agent WITHOUT the flag still offers Run now', async () => {
  // The negative control — proves the assertion above is about the flag and
  // not about the harness failing to render a button at all.
  const healthy = await render('agent-actions.tsx', {
    slug: 'daily-brief', name: 'Daily Brief', isActive: true, statusUnavailable: false,
  }, { bridge: null });
  try {
    assert.ok(healthy.queryByText('▶ Run now'));
    assert.equal(healthy.queryByText('Status unavailable'), null);
  } finally { healthy.cleanup(); }
});

test('RENDERED: a blocked agent also loses the secondary "watch it run" path', async () => {
  const blocked = await render('agent-actions.tsx', {
    slug: 'daily-brief', name: 'Daily Brief', isActive: true, statusUnavailable: true,
  }, { bridge: null });
  try {
    assert.equal(blocked.queryByText(/watch/i), null,
      'withholding only the primary button would leave a second live way to start the same run');
  } finally { blocked.cleanup(); }
});
