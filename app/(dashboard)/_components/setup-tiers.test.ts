// node --test "app/(dashboard)/_components/setup-tiers.test.ts"
//
// Guards for the three seams the 2026-07-18 review found. The dashboard half of
// the tier split shipped with NO tests at all; these cover the exact failures.
//
//   P0 — the Save gate demanded every declared field, so a user who answered all
//        required questions but left one preference blank could not save AT ALL,
//        leaving Run blocked on answers they had already given. Optional was
//        optional in the data and required in the UI.
//   P1 — requirement satisfaction ignored the per-agent grant, so a brand-new
//        agent read "everything's set up", the row collapsed, and the only way to
//        authorize it was hidden. That is the dead end PR #63 removed, rebuilt.
//   P1 — the Run gate must read required-only, or the tier split is cosmetic.
//
// Use producer-backed renders for the interactive paths and source checks for
// server wiring and the independent synchronous guards.

import { render } from '../../../lib/test/render.ts';
import { apiKeyAccessReady, toolAccessReady } from '../../../lib/activation-core.ts';
import { buildRoster } from '../../../lib/agents-roster.ts';
import { parseAgentsBody } from '../../../lib/agents-feed-core.ts';
import { categorizeAgent } from '../../../lib/agent-category.ts';
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { openingElements, propValue } from '../../../lib/jsx-source.ts';

const read = (f: string) => readFileSync(join(import.meta.dirname, f), 'utf8');

test('Save requires ONLY the required fields — a blank preference must not block saving', () => {
  const src = read('agent-setup-card.tsx');
  // The bug, verbatim: every() over the whole schema.
  assert.doesNotMatch(
    src,
    /const allFilled = setup\.schema\.every\(/,
    'gating Save on the FULL schema is what made optional preferences effectively required',
  );
  assert.match(src, /const requiredFields = setup\.schema\.filter\(\(f\) => !isOptional\(f\)\)/,
    'the card must separate the tiers');
  assert.match(src, /const allFilled = requiredFields\.every\(filled\)/,
    'Save unlocks on the REQUIRED fields alone');
  // A field carrying a default counts as optional here too, matching the backend
  // rule (normalizeConfigSchema): supplying a default implies optional.
  assert.match(src, /const isOptional = \(f: Field\) => !!f\.optional \|\| \(f\.default !== undefined/,
    'the client tier rule must match the server: a default implies optional');
});

test('preferences are visibly separated and individually escapable', () => {
  const src = read('agent-setup-card.tsx');
  assert.match(src, /Optional preferences/, 'the tiers must be visible, not just present in the data');
  assert.match(src, /These never block a run/, 'say so plainly — otherwise every field still reads as mandatory');
  assert.match(src, /\{isOptional\(f\) \? 'optional' : 'required'\}/,
    'required fields must be labelled too — otherwise an all-required agent still looks unclassified');
  // The two escapes, so a blank field is a decision rather than an unfinished form.
  assert.match(src, /Use default \(\{f\.default\}\)/, 'a defaulted preference needs a one-tap accept');
  assert.match(src, /Skipping is fine/, 'skipping must be stated as safe');
  assert.match(src, /\{isOptional\(f\) && !filled\(f\) && \(/, 'the affordances show only for an unanswered preference');
});

// Backend getActivationChecklist from activation-compositor-setup.test.js. The
// two-route variant declares both ElevenLabs routes on distinct frozen steps.
// Native booleans come from keysConfigured/grantsForAgent on an in-memory vault.
const runtime = JSON.parse(readFileSync(new URL('../../../lib/test/fixtures/setup-runtime.json', import.meta.url), 'utf8'));
const runSetup = JSON.parse(readFileSync(new URL('../../../lib/test/fixtures/run-setup.json', import.meta.url), 'utf8'));

test('requirement satisfaction requires the PER-AGENT grant for an API route, while a verified browser route can satisfy browser-only work', async () => {
  const { api, browser, reachable, both, bothReachable, unknown, allowed, denied } = runtime;
  const service = api.services[0];
  assert.ok(apiKeyAccessReady(service, allowed.grants));
  for (const grants of [null, {}, denied.grants]) assert.equal(apiKeyAccessReady(service, grants), false);
  assert.equal(apiKeyAccessReady({ ...service, keyOnMachine: false }, allowed.grants), false);
  assert.equal(apiKeyAccessReady({ ...service, keysReadable: false }, allowed.grants), false);
  for (const [requirements, grants, ready] of [
    [api, allowed.grants, true], [api, denied.grants, false],
    [browser, null, false], [reachable, null, true],
    [both, allowed.grants, false], [bothReachable, denied.grants, false],
    [bothReachable, allowed.grants, true], [unknown, allowed.grants, false],
  ]) assert.equal(toolAccessReady(requirements.services[0], grants), ready);
  // Legacy absence and explicit-null mirror values do not prove browser access.
  for (const mirror of [null, undefined]) {
    const legacy = { ...service, accessMode: undefined, apiKeyRequired: mirror };
    assert.equal(toolAccessReady(legacy, allowed.grants, true), false);
    assert.equal(toolAccessReady(legacy, denied.grants, false), false);
    assert.equal(toolAccessReady(legacy, allowed.grants, false), true);
  }
  const deniedRead = { keysConfigured: async () => allowed.saved, keysGrantedFor: async () => { throw Error('IPC'); } };
  for (const bridge of [null, deniedRead]) {
    const r = await render('activation-requirements.tsx', { slug: 'compositor', req: api },
      { exportName: 'ActivationRequirements', bridge });
    try {
      await r.act(() => {});
      assert.match(r.text(), /ElevenLabs/);
      assert.doesNotMatch(r.text(), /Everything’s set up|key allowed|key ready/);
    } finally { r.cleanup(); }
  }
});

test('a saved-but-ungranted row stays actionable and stops selling a second key', async t => {
  const opened: string[][] = [];
  const r = await render('activation-requirements.tsx', { slug: 'compositor', req: runtime.api }, {
    exportName: 'ActivationRequirements',
    bridge: {
      keysConfigured: async () => runtime.denied.saved,
      keysGrantedFor: async () => runtime.denied.grants,
      openKeySetup: async (...args: string[]) => { opened.push(args); return { ok: true }; },
    },
  });
  t.after(r.cleanup);
  await r.act(() => {});
  assert.match(r.text(), /No paste needed/);
  assert.doesNotMatch(r.text(), /Get it|Add API key|key allowed|key ready|Everything’s set up/);
  assert.equal(r.text().includes(runtime.api.services[0].cost), false);
  assert.equal(r.document.querySelector('a'), null);
  assert.deepEqual(opened, []);
  await r.click(r.getByText('Allow saved key'));
  assert.deepEqual(opened, [['elevenlabs', 'compositor']]);
  assert.doesNotMatch(r.text(), /key allowed|key ready/);
});

test('browser account setup is a reusable verified access method, never an unchecked claim', async t => {
  const src = read('activation-requirements.tsx');
  assert.match(src, /function BrowserSessionAccess/, 'browser sign-in is a reusable service-row component');
  assert.match(src, /<ProviderBrowserSignIn[^>]*domain=\{session\.domain\}/, 'legacy browser access uses the shared sign-in and verification flow');
  const browserSignIn = read('provider-browser-sign-in.tsx');
  assert.match(browserSignIn, /bridge\.connectAccount\(domain\)/, 'the provider opens only through the desktop bridge');
  assert.match(browserSignIn, /bridge\.inspectProviderBrowserSession\?\.\(domain\)/, 'the provider session is checked without typing an email');
  assert.match(src, /managed=\{structured && \(s\.required === false \|\| s\.browserSession\.required === false\)\}/, 'only declared optional tools use the shared route; legacy consumers stay unchanged');
  assert.match(src, /bridge\.connectAgentTool\(target, session\.domain\)/);
  assert.match(src, /bridge\.checkAgentToolConnections\(target\)/);
  assert.match(src, /managedToolConnection\(/, 'only the native current-machine read can show an optional tool connected');
  assert.match(browserSignIn, /result\.sessionConfirmed !== true/, 'the scoped native session proof gates confirmation');
  const r = await render('activation-requirements.tsx', { slug: 'compositor', req: runtime.browser },
    { exportName: 'ActivationRequirements' });
  t.after(r.cleanup);
  assert.match(r.text(), /Uses your signed-in browser/);
  assert.doesNotMatch(r.text(), /Get it|Add API key|✓ signed in|Everything’s set up/);
  await r.rerender({ slug: 'compositor', req: runtime.reachable });
  assert.match(r.text(), /✓ signed in/);
  assert.match(r.text(), /Everything’s set up/);
  await r.rerender({ slug: 'compositor', req: runtime.unknown });
  assert.match(r.text(), /access route needs clarification/);
  assert.doesNotMatch(r.text(), /Uses your signed-in browser|Add API key|✓ signed in|Everything’s set up/);
});

test('provider access remains visible in Setup and never hides behind the active-CTA branch', () => {
  const src = read('activation-card.tsx');
  const marker = '<div className="mt-5 flex items-start gap-3">';
  const split = src.indexOf(marker);
  assert.ok(split > 0, 'the lifecycle CTA branch must remain identifiable');
  const beforeCta = src.slice(0, split);
  const afterCta = src.slice(split);
  const [requirements] = openingElements(beforeCta, 'ActivationRequirements');
  assert.ok(requirements, 'requirements must render before the lifecycle CTA branches, including Setup for active agents');
  assert.equal(propValue(requirements, 'req'), 'checklist.requirements');
  assert.equal(propValue(requirements, 'slug'), 'checklist.slug');
  assert.equal(propValue(requirements, 'target'), 'setupTarget');
  assert.doesNotMatch(afterCta, /<ActivationRequirements req=/,
    'a second, branch-gated render would reproduce the hidden-Setup regression');
});

test('provider rows remain inspectable after they are ready', () => {
  const src = read('activation-requirements.tsx');
  assert.match(src, /\{services\.map\(\(s\) => \{/,
    'all provider rows must render; showing only outstanding rows hides the access method once it is ready');
  assert.match(src, /✓ signed in/, 'a verified browser route must identify itself rather than disappear into a generic all-set message');
  assert.match(src, /✓ key allowed/, 'a granted local API key must identify its scoped status');
});

test('the Run gate reads required-only, or the whole split is cosmetic', () => {
  const src = read('agent-actions.tsx');
  assert.match(src, /const blocking = blockingQuestions \?\? pendingQuestions;/,
    'one derived gate value, with an older-backend fallback to the total');
  assert.match(src, /if \(blocking > 0\) \{ surfaceQuestions\(\); return; \}/, 'the click gate uses it');
  assert.doesNotMatch(src, /if \(pendingQuestions > 0\) \{ surfaceQuestions\(\)/,
    'gating on the TOTAL would let an optional preference block Run');
});

test('send/post permission is labelled as autopost-only and excluded from stall nudges', () => {
  const src = read('activation-card.tsx');
  assert.match(src, /it\.group === 'send' \? 'autopost only' : 'optional'/,
    'send/post is an optional autopilot switch, not a recommended stall-prevention grant');
  assert.match(src, /const ungrantedOptional = tier2\.filter\(\(i\) => i\.optional && i\.group !== 'send' && !optIns\[i\.group\]\)/,
    'leaving send/post off means draft-and-hold, not "your run may stall"');
  assert.doesNotMatch(src, /const ungrantedOptional = tier2\.filter\(\(i\) => i\.optional && !optIns\[i\.group\]\)/,
    'the old optional-nudge predicate nagged for send/post and made it feel required');
});

test('connection workaround checkbox persists while the user moves around the agent page', () => {
  const src = read('activation-card.tsx');
  assert.match(src, /const workAroundStoreKey = `implexa:connection-workarounds:\$\{checklist\.slug\}`;/,
    'workaround state must be scoped to the agent, not one global checkbox');
  assert.match(src, /window\.localStorage\.getItem\(workAroundStoreKey\)/,
    'the checkbox should restore after navigation/refresh');
  assert.match(src, /window\.localStorage\.setItem\(workAroundStoreKey, JSON\.stringify\(\[\.\.\.next\]\)\)/,
    'ticking the checkbox should save immediately, not wait for Activate');
  assert.match(src, /window\.localStorage\.removeItem\(workAroundStoreKey\)/,
    'unticking all workarounds should clear the persisted state');
});

test('Overview reports readiness from the honest server claim', () => {
  const page = read('../workflows/[slug]/page.tsx');
  assert.match(page, /missingRequiredApiKeys\(reqServices\)/,
    'the page blocks only on positively required missing API keys');
  assert.match(page, /blockingQuestions=\{checklist\?\.blockingQuestions\}/, 'the gate is threaded to the actions');
  assert.doesNotMatch(page, /allSatisfied/, 'the server no longer claims satisfaction — nothing may read it');
});

test('the Overview readiness action opens Setup and focuses the missing required answer', () => {
  const readiness = read('agent-readiness.tsx');
  const setup = read('agent-setup-card.tsx');

  assert.match(readiness, /^'use client';/, 'the action must execute in the browser, not render as a dead same-page link');
  assert.match(readiness, /window\.dispatchEvent\(new CustomEvent\('implexa-open-tab', \{ detail: \{ key: 'setup' \} \}\)\)/,
    'the action explicitly mounts the client-owned Setup tab');
  assert.match(readiness, /onClick=\{openSetup\}/, 'the visible Answer action invokes the tab/focus behavior');
  assert.doesNotMatch(readiness, /href=\{blocked \|\| optionalQuestions > 0 \?/,
    'a same-page Link must not be reused for the unmounted Setup panel');
  assert.match(readiness, /\[data-setup-required="true"\]\[data-setup-missing="true"\] input/,
    'focus targets the first unanswered required field, not merely the top of the card');
  assert.match(setup, /data-setup-required=\{isOptional\(f\) \? 'false' : 'true'\}/,
    'each setup field exposes its required tier to the recovery action');
  assert.match(setup, /data-setup-missing=\{filled\(f\) \? 'false' : 'true'\}/,
    'each setup field exposes whether it still needs an answer');
});

// P0 (2026-07-18, second review): the tier split stopped at activation. The
// PRE-RUN dialog still fetched every schema field, knew nothing about
// optional/default, and disabled "Save & run" if ANY displayed field was blank —
// so a preference that was correctly skippable during activation became required
// again at the first Run click. The split was undone one surface later.
//
// It also HID all saved settings once the user ticked "skip the setup review",
// which is how an agent silently re-runs with stale inputs and produces duplicate
// work: the user could no longer see what it was about to use.
// The unversioned form retains the backend schema. A typed run instead
// replaces matching setup questions with the contract's single input.
async function runForm(t: TestContext, setup: any, collapsed = false, typed = false) {
  const { slug, source } = setup;
  const { preflight, inputContract } = runSetup;
  const r = await render('agent-actions.tsx', {
    slug, source, isActive: true, runLabel: 'Run', workflowVersionId: preflight.workflowVersionId,
    inputContract: typed ? inputContract : null, inputContractDigest: typed ? 'c'.repeat(64) : null,
  }, {
    initialStorage: collapsed ? { ['implexa:setup-collapsed:' + slug]: '1' } : {},
    backend: path => {
      if (path.startsWith('/api/v2/agent-training/agents/')) return preflight;
      if (path.includes('/setup?')) return setup;
      throw Error('Unexpected action');
    },
  });
  t.after(r.cleanup);
  await r.click(r.getByText(/^Run$/));
  return r;
}

test('the PRE-RUN dialog blocks on required fields only', async t => {
  const r = await runForm(t, runSetup.questions);
  const fields = Array.from(r.document.querySelectorAll<HTMLInputElement>('input[type=text]'));
  assert.equal(fields.length, 3);
  const submit = r.getByText('Save & run') as HTMLButtonElement;
  assert.equal(submit.disabled, true);
  assert.match(r.text(), /1 needed/);
  await r.click(submit);
  assert.equal(r.calls.backend.length, 2);
  const type = (value: string) => r.act(() => {
    Object.getOwnPropertyDescriptor(r.window.HTMLInputElement.prototype, 'value')!.set!.call(fields[0], value);
    fields[0].dispatchEvent(new r.window.Event('input', { bubbles: true }));
  });
  await type('   ');
  assert.equal(submit.disabled, true);
  await type('/synthetic/clip.mp4');
  assert.deepEqual(fields.slice(1).map(f => f.value), ['', '']);
  assert.equal(submit.disabled, false, 'blank optional answers cannot block Run');
  await type('');
  assert.equal(submit.disabled, true);

  // The button and synchronous handler must both keep all independent gates.
  const src = read('agent-actions.tsx');
  const [button] = openingElements(src, 'button').filter(el => propValue(el, 'onClick') === 'submitPreRun');
  const disabled = propValue(button, 'disabled') || '';
  const start = src.indexOf('async function submitPreRun()');
  const guard = src.slice(start, src.indexOf(') return;', start));
  for (const condition of ['blankRequired.length', 'missingRequiredForRun().length', 'revisionIssue',
    'pendingUpdate && !runInstalledVersionConfirmed', 'staleRunForm', '!workCaptureRuntimeReady', 'awaitingBrollBudget']) {
    for (const path of [disabled, guard]) assert.ok(path.includes(condition), 'missing Run gate ' + condition);
  }
  assert.match(disabled, /setupSaving \|\| reviewLocked \|\| Object\.keys\(preparingInputs\)\.length > 0/);
  assert.match(disabled, /betaTrial && \(!betaTrialExpiry \|\| Object\.keys\(deferredSelections\)\.length > 0\)/);
  assert.match(guard, /betaTrial && \(Object\.keys\(deferredSelections\)\.length > 0 \|\| !betaTrialExpiry \|\| preRunMode !== 'queue'\)/);
  assert.match(guard, /Object\.keys\(preparingInputRef\.current\)\.length/);
});

test('the pre-run dialog knows the tier contract and shows it', () => {
  const src = read('agent-actions.tsx');
  // Same rule as the server and the setup card — one definition of "optional".
  assert.match(src, /const isOptionalField = \(f: SetupField\) =>\s*\n?\s*!!f\.optional \|\| \(f\.default !== undefined/,
    'the dialog must use the same optional rule as normalizeConfigSchema');
  assert.match(src, /optional\?: boolean;/, 'SetupField must carry optional');
  assert.match(src, /default\?: string \| null;/, 'SetupField must carry default');
  assert.match(src, /\{isOptionalField\(f\) \? 'optional' : 'required'\}/, 'each field is labelled with its tier');
  assert.match(src, /Use default \(\{f\.default\}\)/, 'a defaulted preference offers one-tap accept');
  assert.match(src, /Skipping won’t block this run\./, 'skipping must be stated as safe');
});

test('saved settings are COLLAPSED, never hidden, before a run', async t => {
  const { watch, questions } = runSetup;
  const r = await runForm(t, watch.saved, true);
  const answer = watch.saved.answers.creative_brief;
  const toggle = () => r.getByText('Saved preferences').closest('button')!;
  assert.match(toggle().textContent || '', /Show/);
  assert.ok(r.text().includes(answer), 'the current value stays visible in the summary');
  assert.equal(r.document.querySelector('input[type=text]'), null);
  await r.click(toggle());
  assert.equal(r.document.querySelector<HTMLInputElement>('input[type=text]')?.value, answer);
  assert.match(r.text(), /Start with settings collapsed next time/);
  await r.click(toggle());
  assert.ok(r.text().includes(answer));
  const typed = await runForm(t, questions, false, true);
  assert.doesNotMatch(typed.text(), /Saved preferences|Start with settings collapsed/);
  assert.equal(typed.queryAllByText(/^Choose file$/).filter(element => element.tagName === 'BUTTON').length, 1);
  assert.ok(typed.text().includes(runSetup.inputContract.fields[0].label));
  assert.equal((typed.getByText('▶ Run now') as HTMLButtonElement).disabled, true);
});

test('saving setup answers refreshes the parent checklist and Run CTA', () => {
  const setup = read('agent-setup-card.tsx');
  assert.match(setup, /onSaved\?: \(\) => void;/,
    'the setup card must expose a save callback for parent state');
  assert.match(setup, /onSaved\?\.\(\);/,
    'the callback must fire after the backend accepts the saved answers');
  assert.match(setup, /import \{ useRouter \} from 'next\/navigation';/,
    'the setup card itself must be able to refresh server-derived CTA state');
  assert.match(setup, /const router = useRouter\(\);/,
    'saving answers must not rely only on parents remembering to pass a callback');
  assert.match(setup, /onSaved\?\.\(\);\s*\n[\s\S]{0,800}?router\.refresh\(\);/,
    'the route refresh must happen after the backend accepts saved answers so sibling Run CTAs update immediately');

  const activation = read('activation-card.tsx');
  assert.match(
    activation,
    /<AgentSetupCard slug=\{checklist\.slug\} source=\{checklist\.source\} onSaved=\{\(\) => router\.refresh\(\)\} \/>/,
    'the activation card must refresh its stale blockingQuestions prop after answers save',
  );
  assert.doesNotMatch(
    activation,
    /<AgentSetupCard slug=\{checklist\.slug\} source=\{checklist\.source\} \/>/,
    'leaving the parent unwired reproduces “✓ all set” above “Answer N questions to run”',
  );
});

// ── Duplicate-work backstop ──────────────────────────────────────────────────
// The founder's concern: per-run inputs look like durable settings, so a Run that
// reuses saved answers can silently redo work — a second paid render off the same
// files. Field-lifetime classification is the prevention layer; this is detection,
// shipped first because it needs no model judgement and protects agents that
// already exist.
test('the duplicate check runs BEFORE queueing, exactly once', () => {
  const src = read('agent-actions.tsx');
  assert.match(src, /if \(!opts\?\.force\) \{\s*\n\s*const pre = await precheckDuplicate\(note, runFiles, opts\?\.inputBindingsOverride \?\? inputBindings\);/,
    'the check must precede the queue call and fingerprint the same input bindings as the request');
  assert.match(src, /setDupe\(\{ message: d\.message, runId: d\.runId \?\? null, fingerprint \}\);\s*\n\s*return;/,
    'a hit must stop and ask — nothing queued yet');
  // force = the user already saw the warning. Re-asking would loop the confirm.
  assert.match(src, /doQueue\(lastNote\.current, \{ force: true, fingerprint: fp \}\)/,
    '"Run again anyway" must bypass the check and carry the fingerprint through');
});

test('the note survives the duplicate detour', () => {
  const src = read('agent-actions.tsx');
  const body = src.slice(src.indexOf('async function doQueue'), src.indexOf('async function doWatch'));
  const notePos = body.indexOf('lastNote.current = note;');
  const checkPos = body.indexOf('const pre = await precheckDuplicate');
  assert.ok(notePos !== -1 && checkPos !== -1);
  assert.ok(notePos < checkPos,
    'lastNote must be set BEFORE the early return, or "Run again anyway" replays with the note dropped');
});

test('the backstop fails OPEN — it can never block a run', () => {
  const src = read('agent-actions.tsx');
  assert.match(src, /\} catch \{ return \{ fingerprint: null, duplicate: null \}; \}/,
    'a failed precheck must return no-duplicate, never throw into the Run path');
});

test('the confirm asks rather than blocks, and points at the prior run', () => {
  const src = read('agent-actions.tsx');
  assert.match(src, /title="Run this again\?"/);
  assert.match(src, /Run again anyway/, 'the user must always be able to proceed');
  assert.match(src, /See what that run produced →/, 'let them check before deciding');
  assert.match(src, /will redo that work — and spend whatever it costs again/,
    'name the real cost; that is the whole reason to interrupt');
});

// P1 (2026-07-18, third review): a capability-card "Run anyway" retry LOST the
// fingerprint. The first doQueue() prechecks and computes it locally; if capability
// preflight 409s, CapabilityCard retries with { force: true } — and `force`
// deliberately skips the precheck so the confirm cannot loop, which means the retry
// has no other way to obtain one. The eventual request was stored unstamped and
// could never trigger a future duplicate warning: leaky in exactly the case where
// the user already hit friction and is most likely to re-run.
test('the fingerprint survives a capability-409 "Run anyway" retry', () => {
  const src = read('agent-actions.tsx');
  // It must be remembered across attempts, not just live inside one doQueue call.
  assert.match(src, /const lastFingerprint = useRef<string \| null>\(null\);/,
    'the prechecked fingerprint needs a ref alongside lastNote');
  assert.match(src, /lastFingerprint\.current = pre\.fingerprint;/,
    'every precheck must record it');
  // The capability retry must carry it through.
  assert.match(
    src,
    /onRetry=\{\(o\) => doQueue\(lastNote\.current, \{ \.\.\.o, fingerprint: lastFingerprint\.current \}\)\}/,
    'the capability card retry must pass the remembered fingerprint, or a forced run is stored unstamped',
  );
  assert.doesNotMatch(src, /onRetry=\{\(o\) => doQueue\(lastNote\.current, o\)\}/,
    'passing the opts through bare is exactly what dropped it');
  // And a forced call must fall back to the ref rather than to null.
  assert.match(src, /let fingerprint = opts\?\.fingerprint \?\? lastFingerprint\.current \?\? null;/,
    'force skips the precheck, so it must read the remembered value');
});

test('a NEW pre-run clears the remembered fingerprint', () => {
  // Otherwise a stale fingerprint could be stamped onto a run whose note or files
  // have since changed — a false duplicate match on genuinely different work.
  const src = read('agent-actions.tsx');
  const start = src.indexOf('async function openPreRun');
  const end = src.indexOf('setPreRunMode(mode)', start);
  assert.ok(start >= 0 && end > start);
  const open = src.slice(start, end);
  assert.match(open, /lastFingerprint\.current = null;/,
    'a fresh attempt must not inherit the previous attempt\'s fingerprint');
});

test('newly-built agents send the user to review steps before activation', async t => {
  const building = read('building-agents.tsx');
  assert.match(
    building,
    /href=\{b\.workflowSlug \? `\/workflows\/\$\{encodeURIComponent\(b\.workflowSlug\)\}` : '\/workflows'\}/,
    'the build-complete card must open the agent page, not the activation checklist',
  );
  assert.match(building, /Review agent/, 'the CTA should say review, not setup');
  assert.doesNotMatch(building, /Set up & activate/, 'activation copy would push users past the actual steps');

  const roster = buildRoster({ feed: parseAgentsBody(runtime.feed), mine: [runtime.draft], paused: [], categorize: categorizeAgent });
  assert.ok(roster.feedReady);
  const r = await render('agents-list.tsx', { agents: roster.agents, rosterKnown: roster.feedReady });
  t.after(r.cleanup);
  const turnOn = r.getByText(/^Turn on$/).closest('a');
  assert.equal(turnOn?.getAttribute('href'), '/workflows/second-renderer?source=generated');
  assert.equal(r.document.querySelector('a[href*="/workflows/second-renderer?source=generated&run=1"]'), null);
  assert.equal(r.calls.backend.length, 0);
});

test('the Setup tab keeps the permissions/access editor after activation', () => {
  const page = read('../workflows/[slug]/page.tsx');
  assert.match(page, /import \{ ActivationCard \} from '\.\.\/\.\.\/_components\/activation-card';/,
    'the reusable activation checklist must be available to the Setup tab');
  // Asserted on the two props this test is ABOUT (mounted, and mounted as the setup
  // surface) rather than on the exact prop list: the card also takes the run-input
  // contract now, and pinning the full attribute string here made an unrelated
  // correct change fail a test whose subject is "Setup still has the editor".
  // The run-input props have their own guard — lib/run-input-surface-parity.test.ts.
  //
  // Read with the brace-aware scanner, NOT a /<ActivationCard[^>]*>/ regex: a prop
  // value may contain '>' (an arrow function is enough), which truncates the match
  // mid-element and makes a present-prop assertion fail on correct code.
  const [card_] = openingElements(page, 'ActivationCard');
  assert.ok(card_, 'Setup must render the permissions/access checklist instead of losing it after activation');
  assert.equal(propValue(card_, 'checklist'), 'checklist', 'the card must be fed the checklist it edits');
  assert.equal(propValue(card_, 'surface'), '"setup"', 'and mounted as the reusable setup surface');
  assert.match(page, /const activation = checklist && <ActivationCard\b/,
    'still gated on having a checklist — an unread checklist must not render an empty editor');

  assert.match(page, /if \(completingFirstRunSetup\)[\s\S]*?\{activation \|\| <p role="status"/);
  assert.match(page, /\{marketplaceAgent && <AgentResume [^\n]*\n\s*\{activation\}\s*\{setupQuestions\}/,
    'the regular Setup tab keeps the same editor after activation');
  const card = read('activation-card.tsx');
  assert.match(card, /surface\?: 'activation' \| 'setup';/,
    'ActivationCard must have an explicit setup surface, not a second ad-hoc permissions UI');
  assert.match(card, /setupSurface \? 'Required setup' : checklist\.name/,
    'the setup surface should label the card as editable access, not as the activation page');
  assert.match(card, /setupSurface && isActive && allSavedGranted \? null : isActive && allSavedGranted/,
    'an active setup card should not duplicate Run/questions/feedback — only access controls');
});

test('engine metadata remains carried but is removed from collection rows', () => {
  const list=read('agents-list.tsx');
  assert.match(list,/executor\?: string \| null;/);assert.match(list,/model\?: string \| null;/);
  assert.doesNotMatch(list,/function engineLabel|Run details<\/summary>/);
  assert.match(list,/Last result/);assert.match(list,/lastRunHref=/);
  const home=read('agents-home.tsx');
  assert.match(home,/function engineLabel\(a: MyAgent\)/,'legacy non-collection surface remains unchanged');
});
