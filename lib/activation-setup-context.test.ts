import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapActivationChecklist, parseAgentSetupContext, managedToolConnection } from './activation-core.ts';
import type { AgentMacAccess, AgentSetupTarget } from './activation';

const context = { accountId: '11111111-1111-4111-8111-111111111111', versionId: 'installed-v1',
  requiredRouteClass: 'computer_use', requiredGroups: ['browser'], missingRequiredGroups: ['browser'],
  needsBrowser: true, needsComputerUse: true };

test('activation preserves version/account identity without inventing readiness', () => {
  const mapped = mapActivationChecklist({ ok: true, slug: 'video', setupContext: { ...context, ready: true } }, 'video');
  assert.deepEqual(mapped?.setupContext, context);
  assert.equal(Object.hasOwn(mapped!.setupContext!, 'ready'), false);
  assert.equal(mapActivationChecklist({ ok: true }, 'video')?.setupContext, null);
});

test('Setup hides the manual Judge switch only when the server declares required grading', () => {
  assert.equal(mapActivationChecklist({ ok: true, creativeReviewRequired: true }, 'video')?.creativeReviewRequired, true);
  for (const value of [false, undefined, 'true']) {
    assert.equal(mapActivationChecklist({ ok: true, creativeReviewRequired: value }, 'video')?.creativeReviewRequired, undefined);
  }
});

test('Setup distinguishes a definition requiring an edit from a temporary read outage', () => {
  for (const state of ['needs_edit', 'unavailable']) {
    const mapped = mapActivationChecklist({ ok: true, readyToRun: false, executionOutputReadiness: state }, 'brief');
    assert.equal(mapped?.readyToRun, false);
    assert.equal(mapped?.executionOutputReadiness, state);
  }
  for (const state of [undefined, null, 'future_state']) {
    assert.equal(mapActivationChecklist({ ok: true, executionOutputReadiness: state }, 'brief')?.executionOutputReadiness, undefined);
  }
});

test('missing or inconsistent setup identity remains unavailable', () => {
  for (const value of [null, {}, { ...context, accountId: '' }, { ...context, versionId: '' },
    { ...context, requiredRouteClass: 'native' }, { ...context, needsComputerUse: false },
    { ...context, missingRequiredGroups: ['shell'] }, { ...context, requiredGroups: 'browser' }]) {
    assert.equal(parseAgentSetupContext(value), null);
  }
});

test('optional tool badges require a current owner/version native read, not server or legacy reachability alone', () => {
  const target = { accountId: context.accountId, slug: 'video', versionId: context.versionId,
    requiredRouteClass: 'computer_use' } as AgentSetupTarget;
  const report = { ok: true, slug: 'video', context, toolConnections: {
    available: true, machineId: 'this-mac', versionId: target.versionId,
    services: [{ key: 'veed', required: false, domain: 'veed.io', status: 'reachable' }],
  } } as AgentMacAccess;
  assert.equal(managedToolConnection(report, target, 'veed.io')?.status, 'reachable');
  for (const invalid of [null, { ok: true }, { ...report, slug: 'other' },
    { ...report, context: { ...context, accountId: 'other-owner' } },
    { ...report, context: { ...context, versionId: 'newer-version' } },
    { ...report, toolConnections: { ...report.toolConnections, available: false } },
    { ...report, toolConnections: { ...report.toolConnections, versionId: 'old-version' } }]) {
    assert.equal(managedToolConnection(invalid as AgentMacAccess, target, 'veed.io'), null);
  }
  assert.equal(managedToolConnection(report, target, 'other.example'), null);
  assert.equal(managedToolConnection(report, null, 'veed.io'), null);
});
