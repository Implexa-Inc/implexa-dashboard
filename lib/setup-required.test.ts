// node --test lib/setup-required.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
class BackendError extends Error { status: number; body: unknown; constructor(m: string, status: number, body: unknown) { super(m); this.status = status; this.body = body; } }
import { parseSetupRequired, setupRequiredFromBody, setupReasonCopy, machineCopy, blockingItems, isExactMachineOfflineSetupRefusal, isManagedVideoToolsSetupRefusal, isProbeOnlySetupRefusal, machineSetupPath, appMachineSetupUrl, parseSetupScope, setupTargetFor,
  parseVersionContractRefusal, versionContractRefusalFromBody, VERSION_CONTRACT_REASON } from './setup-required.ts';
import fixture from '../test-fixtures/generated/capability-admission.v1.json' with { type: 'json' };

const scenario = (name: string) => (fixture as { scenarios: Record<string, { verdict: { ok: boolean; setupRequired?: unknown } }> }).scenarios[name];

test('the admission check identifies the workspace without assuming it also holds the tool cache', () => {
  const card = setupRequiredFromBody({ setupRequired: scenario('workspace_disk_short').verdict.setupRequired })!;
  assert.match(setupReasonCopy(card), /agent workspace/);
  const toolDrive = { ...card, items: card.items.map(item => item.id === 'disk_capacity'
    ? { ...item, reason: 'insufficient_disk_space' } : item) };
  assert.match(setupReasonCopy(toolDrive), /affected drive/);
  assert.doesNotMatch(setupReasonCopy(toolDrive), /workspace/);
});

test('a 409 with the typed card parses; any other error, status or body does not', () => {
  const card = scenario('required_cli_missing').verdict.setupRequired;
  const parsed = parseSetupRequired(new BackendError('Setup required', 409, { ok: false, setupRequired: card }));
  assert.ok(parsed);
  assert.equal(parsed!.title, 'Setup required before this agent can run.');
  assert.equal(parsed!.items.find((i) => i.id === 'higgsfield_cli')!.stateLabel, 'Not installed');
  assert.equal(parseSetupRequired(new BackendError('x', 400, { setupRequired: card })), null, 'only 409');
  assert.equal(parseSetupRequired(new BackendError('x', 409, { needsCapability: {} })), null, 'the capability card is a different refusal');
  assert.equal(parseSetupRequired(new Error('network')), null);
  assert.equal(setupRequiredFromBody({ setupRequired: { code: 'nope', items: [] } }), null, 'the discriminator is exact');
  assert.equal(setupRequiredFromBody({ setupRequired: { code: 'setup_required' } }), null, 'items must be an array');
});

test('the modal copy names WHICH computer is checked and why, from the backend’s closed reason set', () => {
  const missing = parseSetupRequired(new BackendError('x', 409, { setupRequired: scenario('required_cli_missing').verdict.setupRequired }))!;
  assert.equal(machineCopy(missing), 'Mac mini (studio)');
  assert.match(setupReasonCopy(missing), /Set them up, then Recheck to continue the same run/);
  const offline = parseSetupRequired(new BackendError('x', 409, { setupRequired: scenario('machine_offline').verdict.setupRequired }))!;
  assert.equal(machineCopy(offline), 'Mac mini (studio) (offline)');
  assert.match(setupReasonCopy(offline), /has not reported to Tukido/);
  const foreign = parseSetupRequired(new BackendError('x', 409, { setupRequired: scenario('cli_on_mac_a_selected_mac_b').verdict.setupRequired }))!;
  assert.equal(machineCopy(foreign), 'MacBook Pro', 'the SELECTED machine, not the one that happens to be ready');
  assert.match(setupReasonCopy(foreign), /belongs to a different computer/);
  const stale = parseSetupRequired(new BackendError('x', 409, { setupRequired: scenario('stale_attestation').verdict.setupRequired }))!;
  assert.match(setupReasonCopy(stale), /expired/);
  assert.match(setupReasonCopy({ ...offline, reason: 'execution_engine_unavailable', machine: { ...offline.machine, online: true } }), /no supported execution engine/);
  assert.match(setupReasonCopy({ ...offline, reason: 'execution_engine_unauthenticated', machine: { ...offline.machine, online: true } }), /not signed in/);
});

test('blocking items are REQUIRED and not ready; optional fallbacks never block; states render as their customer-safe labels', () => {
  for (const [name, id, label] of [
    ['required_cli_missing', 'higgsfield_cli', 'Not installed'],
    ['cli_not_executable', 'higgsfield_cli', 'Installed but not runnable'],
    ['cli_unsupported_version', 'higgsfield_cli', 'Unsupported version'],
    ['cli_unauthenticated', 'higgsfield_auth', 'Not connected'],
    ['kling_model_unavailable', 'higgsfield_model_access', 'Required model access not verified'],
    ['registry_tls_neither_mode', 'npm_registry_tls', 'Secure connection failed'],
    ['node_env_var_present_but_unsupported', 'managed_node_runtime', 'Unsupported version'],
  ] as const) {
    const card = parseSetupRequired(new BackendError('x', 409, { setupRequired: scenario(name).verdict.setupRequired }))!;
    const blocking = blockingItems(card);
    assert.deepEqual(blocking.map((i) => i.id), [id], name);
    assert.equal(blocking[0].stateLabel, label, name);
  }
  assert.equal(scenario('optional_cache_fallback').verdict.ok, true, 'an optional capability with a fallback never raises the card');
  const mixed = parseSetupRequired(new BackendError('x', 409, { setupRequired: scenario('required_cli_missing').verdict.setupRequired }))!;
  mixed.items = mixed.items.map((i) => (i.id === 'dependency_cache' ? { ...i, required: false, state: 'degraded', stateLabel: 'Available with limits' } : i));
  assert.deepEqual(blockingItems(mixed).map((i) => i.id), ['higgsfield_cli'], 'an optional item that is not ready is listed but never blocks');
  assert.equal(scenario('registry_tls_bundled_passes_system_fails').verdict.ok, true, 'bundled trust passing means no modal, even though system trust failed');
});

test('automatic recovery is limited to a nonempty all-probe-failed required set on the named online machine', () => {
  const base = parseSetupRequired(new BackendError('x', 409, { setupRequired: scenario('required_cli_missing').verdict.setupRequired }))!;
  const withStates = (...states: string[]) => ({
    ...base,
    items: base.items.map((item, index) => item.required
      ? { ...item, state: states[index % states.length], stateLabel: states[index % states.length] }
      : item),
  });

  assert.equal(isProbeOnlySetupRefusal(withStates('probe_failed')), true, 'one or many inconclusive required probes are recoverable');
  for (const permanent of ['missing', 'unauthenticated', 'model_unavailable', 'tls_failed', 'probe_unsupported', 'stale']) {
    assert.equal(isProbeOnlySetupRefusal(withStates('probe_failed', permanent)), false, `mixed ${permanent} is never automatic`);
  }

  const optionalFailure = withStates('probe_failed');
  optionalFailure.items = optionalFailure.items.map((item) => item.required ? item : { ...item, state: 'missing', stateLabel: 'Not installed' });
  assert.equal(isProbeOnlySetupRefusal(optionalFailure), true, 'an optional limitation does not become a required blocker');
  assert.equal(isProbeOnlySetupRefusal({ ...withStates('ready'), items: base.items.map((item) => ({ ...item, state: 'ready' })) }), false, 'no blocker means no recovery');
  assert.equal(isProbeOnlySetupRefusal({ ...withStates('probe_failed'), machine: { ...base.machine, online: false } }), false, 'offline');
  assert.equal(isProbeOnlySetupRefusal({ ...withStates('probe_failed'), machine: { ...base.machine, id: null } }), false, 'unnamed machine');
  assert.equal(isProbeOnlySetupRefusal({ ...withStates('probe_failed'), reason: 'attestation_stale' }), false, 'wrong refusal reason');
  assert.equal(isProbeOnlySetupRefusal({ ...withStates('probe_failed'), actions: ['open_setup', 'cancel'] }), false, 'backend did not offer recheck');
});

test('offline recovery is a separate exact typed class and never widens probe-only recovery', () => {
  const offline = parseSetupRequired(new BackendError('x', 409, { setupRequired: scenario('machine_offline').verdict.setupRequired }))!;
  assert.equal(isExactMachineOfflineSetupRefusal(offline), true);
  assert.equal(isProbeOnlySetupRefusal(offline), false, 'offline freshness is not a probe-only capability result');

  const raw = scenario('machine_offline').verdict.setupRequired as Record<string, unknown>;
  const malformed = setupRequiredFromBody({ setupRequired: { ...raw, machine: { id: offline.machine.id, label: offline.machine.label } } })!;
  assert.equal(isExactMachineOfflineSetupRefusal(malformed), false, 'missing presence evidence is not normalized into an offline proof');

  assert.equal(isExactMachineOfflineSetupRefusal({ ...offline, reason: 'machine_unavailable' }), false);
  assert.equal(isExactMachineOfflineSetupRefusal({ ...offline, reason: 'execution_engine_unavailable' }), false);
  assert.equal(isExactMachineOfflineSetupRefusal({ ...offline, reason: 'execution_engine_unauthenticated' }), false);
  assert.equal(isExactMachineOfflineSetupRefusal({ ...offline, machine: { ...offline.machine, id: null } }), false);
  assert.equal(isExactMachineOfflineSetupRefusal({ ...offline, machine: { ...offline.machine, online: true } }), false);
  assert.equal(isExactMachineOfflineSetupRefusal({ ...offline, actions: ['open_setup', 'cancel'] }), false);
  assert.equal(isExactMachineOfflineSetupRefusal({
    ...offline,
    items: offline.items.map((item) => item.required && item.id === 'ffmpeg'
      ? { ...item, state: 'missing', stateLabel: 'Not installed' }
      : item),
  }), false, 'a mixed/permanent card cannot inherit automatic offline recovery');
});

const VERSION = '33333333-3333-4333-8333-333333333333';

test('"Open setup in Implexa" routes by named path segments only — the app’s deep-link router drops query strings', () => {
  assert.equal(machineSetupPath('visual-evidence-remotion-compositor'), '/settings/machine-setup/visual-evidence-remotion-compositor');
  assert.equal(appMachineSetupUrl('a b'), 'implexa://settings/machine-setup/a%20b');
  assert.equal(machineSetupPath('slug', { machineId: 'mac-mini-a' }), '/settings/machine-setup/slug/machine/mac-mini-a');
  assert.equal(machineSetupPath('slug', { machineId: 'mac-mini-a', workflowVersionId: VERSION }), `/settings/machine-setup/slug/machine/mac-mini-a/version/${VERSION}`);
  assert.equal(appMachineSetupUrl('slug', { workflowVersionId: VERSION }), `implexa://settings/machine-setup/slug/version/${VERSION}`);
  assert.equal(machineSetupPath('slug', { machineId: 'mac mini/../a', workflowVersionId: 'v1' }), '/settings/machine-setup/slug', 'malformed scope is dropped, never encoded into a path');
});

test('the setup route parses exactly machine/<id> and version/<uuid>; anything else is a 404, never a guess', () => {
  assert.deepEqual(parseSetupScope(undefined), { machineId: null, workflowVersionId: null });
  assert.deepEqual(parseSetupScope(['machine', 'mac-mini-a']), { machineId: 'mac-mini-a', workflowVersionId: null });
  assert.deepEqual(parseSetupScope(['version', VERSION, 'machine', 'mac%3Amini']), { machineId: 'mac:mini', workflowVersionId: VERSION });
  for (const bad of [['mac-mini-a'], ['machine'], ['machine', 'a b'], ['version', 'not-a-uuid'], ['host', 'x'], ['machine', 'a', 'machine', 'b'], ['machine', 'a', 'version', VERSION, 'x', 'y']]) {
    assert.equal(parseSetupScope(bad), null, JSON.stringify(bad));
  }
});

test('GAP 5: setup is routed to the REAL agent and frozen version — the surface’s own, else the one the backend named on the card; never a guessed slug', () => {
  const card = parseSetupRequired(new BackendError('x', 409, { setupRequired: scenario('required_cli_missing').verdict.setupRequired }))!;
  assert.deepEqual(card.agent, { slug: 'visual-evidence-remotion-compositor', workflow_version_id: VERSION }, 'the backend names the agent + frozen version on every card');
  const fromCard = setupTargetFor(card, {});
  assert.equal(fromCard!.path, `/settings/machine-setup/visual-evidence-remotion-compositor/machine/mac-mini-a/version/${VERSION}`, 'a continuation with no slug of its own');
  const own = setupTargetFor({ ...card, agent: null }, { slug: 'my-agent', workflowVersionId: '44444444-4444-4444-8444-444444444444' });
  assert.equal(own!.path, '/settings/machine-setup/my-agent/machine/mac-mini-a/version/44444444-4444-4444-8444-444444444444');
  assert.equal(setupTargetFor({ ...card, agent: null }, {}), null, 'nothing names the agent → no target, never /this-agent');
  assert.equal(setupTargetFor({ ...card, agent: { slug: '../etc', workflow_version_id: null } }, {}), null);
  const hostile = setupRequiredFromBody({ setupRequired: { ...(scenario('required_cli_missing').verdict.setupRequired as object), agent: { slug: '../../x', workflow_version_id: 'zzz' } } })!;
  assert.equal(hostile.agent, null, 'a malformed identity is dropped at parse time');
});

// ── version-contract refusals (backend 0386) ────────────────────────────────

test('a version-contract refusal is recognised from the typed 409, and only from it', () => {
  const body = { ok: false, reason: VERSION_CONTRACT_REASON, cause: 'machine_capability_contract_missing', retrySafe: false,
    workflowVersionId: '33333333-3333-4333-8333-333333333333', error: 'This version of the agent was published without its machine requirements.' };
  const refused = parseVersionContractRefusal({ status: 409, body });
  assert.equal(refused?.title, 'This agent version is incomplete');
  assert.equal(refused?.message, body.error, 'the backend owns the per-cause sentence');
  assert.equal(refused?.cause, 'machine_capability_contract_missing');
  assert.equal(refused?.retrySafe, false);
  assert.equal(refused?.workflowVersionId, body.workflowVersionId);
  assert.equal(parseVersionContractRefusal({ status: 400, body }), null, 'only a 409');
  assert.equal(parseVersionContractRefusal({ status: 409, body: { ...body, reason: 'capability_admission_unavailable:version_read_failed' } }), null);
  assert.equal(parseVersionContractRefusal(new Error('boom')), null);
});

test('a setup card wins: a refusal about this computer is not a version refusal', () => {
  assert.equal(versionContractRefusalFromBody({ reason: VERSION_CONTRACT_REASON, setupRequired: { code: 'setup_required', items: [] } }), null);
});

test('an older backend body with only the reason never degrades to a status code', () => {
  const refused = versionContractRefusalFromBody({ ok: false, reason: VERSION_CONTRACT_REASON });
  assert.ok(refused);
  assert.doesNotMatch(refused!.message, /Request failed/);
  assert.match(refused!.message, /Its publisher needs/);
  assert.equal(refused!.cause, null);
  const retry = versionContractRefusalFromBody({ ok: false, reason: VERSION_CONTRACT_REASON, retrySafe: true });
  assert.equal(retry!.title, 'Couldn’t read this agent version');
  assert.match(retry!.message, /Try again/);
});

test('untrusted fields are shape-checked, not passed through', () => {
  const refused = versionContractRefusalFromBody({ reason: VERSION_CONTRACT_REASON, cause: '<script>', workflowVersionId: 'not-a-uuid', retrySafe: 'yes', error: '   ' });
  assert.equal(refused!.cause, null);
  assert.equal(refused!.workflowVersionId, null);
  assert.equal(refused!.retrySafe, false, 'only a literal true is retry-safe');
  assert.match(refused!.message, /Its publisher needs/, 'a blank sentence falls back');
});

test('automatic media setup accepts only the missing supported video tools on the named Mac', () => {
  const base = setupRequiredFromBody({ setupRequired: scenario('required_cli_missing').verdict.setupRequired })!;
  const video = { id: 'ffmpeg', label: 'Video tools', state: 'missing', required: true,
    stateLabel: 'Not installed', actions: ['install_media_tools'] };
  const missing = { ...base, items: [video, { ...video, id: 'ffprobe' }] };
  assert.equal(isManagedVideoToolsSetupRefusal(missing), true);
  assert.equal(isManagedVideoToolsSetupRefusal({ ...missing, machine: { ...missing.machine, online: false } }), false);
  assert.equal(isManagedVideoToolsSetupRefusal({ ...missing, items: [...missing.items, ...base.items] }), false);
  assert.equal(isManagedVideoToolsSetupRefusal({ ...missing, items: [{ ...video, state: 'not_executable' }] }), false);
});
