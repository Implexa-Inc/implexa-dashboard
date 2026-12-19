import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { render } from '../../../lib/test/render.ts';
// Captured from the Tukido Desktop 0.4.292 preload in Electron 33.4.11 with an isolated linked session.
import settingsOpened from '../../../test/fixtures/desktop-recommendation-settings-open.json' with { type: 'json' };

const banner = fs.readFileSync(new URL('./update-banner.tsx', import.meta.url), 'utf8');
const engines = fs.readFileSync(new URL('../settings/engines/engines-client.tsx', import.meta.url), 'utf8');
const updatesPage = fs.readFileSync(new URL('../settings/updates/page.tsx', import.meta.url), 'utf8');
const updateStatus = fs.readFileSync(new URL('../settings/updates/plugin-update-status.tsx', import.meta.url), 'utf8');
const layout = fs.readFileSync(new URL('../layout.tsx', import.meta.url), 'utf8');

test('the Desktop update banner waits for this machine and never paints account-wide versions', () => {
  assert.match(banner, /pluginVersions\?: \(\) => Promise/);
  assert.match(banner, /useState<BehindSurface\[]>\(\[\]\)/);
  assert.match(banner, /if \(!inDesktop \|\| !machineChecked\) return null/);
  assert.match(banner, /native\.pluginVersions\(\)/);
  assert.doesNotMatch(banner, /deriveBehind\(installed,/);
  assert.doesNotMatch(layout, /plugin_versions|computeBehind|getLatestVersions/);
});

const settings = '../settings/engines/engines-client.tsx';

test('a failed Mac engine read stays unavailable instead of showing an empty account snapshot', async () => {
  let checks = 0;
  const view = await render(settings, { reports: [] }, { bridge: {
    engineStatus: async () => { checks++; throw new Error('offline'); },
  } });
  try {
    assert.equal(checks, 1);
    assert.match(view.text(), /AI engine status is unavailable/);
    assert.doesNotMatch(view.text(), /Ready to run|Not fully connected|Setup needed|No connection report/);
    assert.equal(view.getByText('Update Tukido for Mac').getAttribute('href'), '/download/macos');
    assert.equal(view.queryByText('Manage on this Mac'), null);
  } finally { view.cleanup(); }
});

test('the browser explains where to manage recommendations and never offers a remote consent control', async () => {
  const view = await render(settings, { reports: null });
  try {
    const panel = view.document.getElementById('expert-recommendations')!;
    assert.match(panel.textContent!, /Tukido Desktop.*Settings → AI engines/);
    assert.equal(panel.querySelector('a, button, input, form'), null);
    assert.match(view.text(), /AI engine status is unavailable/);
    await view.rerender({ reports: [] });
    assert.match(view.text(), /No connection report yet/);
    assert.doesNotMatch(view.text(), /Not fully connected|Setup needed/);
  } finally { view.cleanup(); }
});

test('Manage on this Mac passes no payload and never treats a successful retry as consent', async () => {
  const calls: unknown[][] = [];
  let rejectOpen!: (error: Error) => void;
  const opening = new Promise<never>((_, reject) => { rejectOpen = reject; });
  let fetches = 0;
  const view = await render(settings, { reports: null }, {
    bridge: { openRecommendationSettings: async (...args: unknown[]) => {
      calls.push(args);
      return calls.length === 1 ? opening : settingsOpened;
    } },
    fetch: async () => { fetches++; throw new Error('unexpected request'); },
  });
  try {
    const panel = view.document.getElementById('expert-recommendations')!;
    const button = view.getByText('Manage on this Mac') as HTMLButtonElement;
    assert.equal(button.tagName, 'BUTTON');
    assert.deepEqual(calls, []);
    await view.click(button);
    assert.equal(button.disabled, true);
    await view.click(button);
    assert.deepEqual(calls, [[]]);
    await view.act(() => rejectOpen(new Error('private IPC diagnostic')));
    assert.equal(button.disabled, false);
    assert.match(panel.querySelector('[role=alert]')!.textContent!, /Couldn’t open recommendation settings/);
    assert.doesNotMatch(panel.textContent!, /private IPC diagnostic/);
    await view.click(button);
    assert.deepEqual(calls, [[], []]);
    assert.equal(button.disabled, false);
    assert.equal(panel.querySelector('[role=alert]'), null);
    assert.equal(panel.querySelector('input, form, [role=switch]'), null);
    assert.doesNotMatch(panel.textContent!, /✓|enabled|connected|granted/i);
    assert.deepEqual(view.calls.backend, []);
    assert.equal(fetches, 0);
  } finally { view.cleanup(); }
});

test('Claude permissions has instructions, not the removed deep link', () => {
  assert.doesNotMatch(engines, /claude:\/\/settings\/permissions/);
  assert.match(engines, /Open Claude Settings, then Permissions or Capabilities/);
});

test('the Updates page also uses this Mac and never the account-wide users row', () => {
  assert.doesNotMatch(updatesPage, /plugin_version|plugin_versions/);
  assert.match(updateStatus, /native\.pluginVersions\(\)/);
  assert.match(updateStatus, /Installed separately for Claude and Codex on each Mac/);
});

// Selected fields from Desktop 0.4.292 probeExecutionEngines and surfaceInstallationOutcome
// with isolated engine dependencies and the shipped Codex 0.29.8 and 0.29.9 manifests.
import pluginUpdate from '../../../test/fixtures/desktop-plugin-update.json' with { type: 'json' };

test('Update keeps the action busy, then reads this Mac again without leaving AI engines', async () => {
  let reads = 0;
  const updates: string[] = [];
  let finish!: () => void;
  const gate = new Promise<void>(resolve => { finish = resolve; });
  const view = await render(settings, { reports: null }, { bridge: {
    engineStatus: async () => ++reads === 1 ? pluginUpdate.before : pluginUpdate.after,
    runUpdate: async (engine: string) => { updates.push(engine); await gate; return pluginUpdate.updated; },
  } });
  try {
    const button = view.getByText(/^Update$/) as HTMLButtonElement;
    await view.click(button);
    assert.equal(button.disabled, true);
    await view.click(button);
    assert.equal(reads, 1);
    assert.deepEqual(updates, ['codex']);
    await view.act(finish);
    assert.equal(reads, 2);
    assert.match(view.text(), /v0\.29\.9 · latest v0\.29\.9/);
    assert.equal(Boolean(view.queryByText(/^Update$/)), false);
    assert.deepEqual(view.calls.backend, []);
  } finally { view.cleanup(); }
});

test('a failed update stays actionable and never exposes private diagnostics', async () => {
  let attempt = 0;
  const view = await render(settings, { reports: null }, { bridge: {
    engineStatus: async () => pluginUpdate.before,
    runUpdate: async () => {
      if (++attempt === 1) return pluginUpdate.behind;
      throw new Error('private installer diagnostic');
    },
  } });
  try {
    for (let i = 0; i < 2; i++) {
      await view.click(view.getByText(/^Update$/));
      assert.match(view.text(), /Couldn’t verify the Codex plugin update/);
      assert.match(view.text(), /v0\.29\.8 · latest v0\.29\.9/);
      assert.doesNotMatch(view.text(), /private installer diagnostic/);
    }
    assert.equal(attempt, 2);
  } finally { view.cleanup(); }
});

test('an unreadable follow-up check cannot pass on a successful installer receipt alone', async () => {
  let reads = 0;
  const view = await render(settings, { reports: [] }, { bridge: {
    engineStatus: async () => {
      if (++reads === 1) return pluginUpdate.before;
      throw new Error('unavailable');
    },
    runUpdate: async () => pluginUpdate.updated,
  } });
  try {
    await view.click(view.getByText(/^Update$/));
    assert.match(view.text(), /AI engine status is unavailable/);
    assert.doesNotMatch(view.text(), /No connection report|v0\.29\./);
  } finally { view.cleanup(); }
});
