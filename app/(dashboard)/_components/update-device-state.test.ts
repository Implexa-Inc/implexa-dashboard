import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { render } from '../../../lib/test/render.ts';
// Captured from the Tukido Desktop 0.4.292 preload in Electron 33.4.11 with an isolated linked session.
import settingsOpened from '../../../test/fixtures/desktop-recommendation-settings-open.json' with { type: 'json' };

// Exact public versions route output from bb60d65d with both published plugin manifests.
import versions from '../../../test/fixtures/reconnect-versions.json' with { type: 'json' };

const banner = fs.readFileSync(new URL('./update-banner.tsx', import.meta.url), 'utf8');
const engines = fs.readFileSync(new URL('../settings/engines/engines-client.tsx', import.meta.url), 'utf8');
const updatesPage = fs.readFileSync(new URL('../settings/updates/page.tsx', import.meta.url), 'utf8');
const updateStatus = fs.readFileSync(new URL('../settings/updates/plugin-update-status.tsx', import.meta.url), 'utf8');
const layout = fs.readFileSync(new URL('../layout.tsx', import.meta.url), 'utf8');

test('an offline Mac shows one live notice until access is verified, without replaying work', async () => {
  let disconnected = false;
  const reads: string[] = [];
  const view = await render('./update-banner.tsx', {}, {
    bridge: { reconnecting: async () => disconnected },
    fetch: async (url, options) => {
      assert.equal(options?.method ?? 'GET', 'GET');
      reads.push(String(url));
      return reads.length === 1 ? new Response(null, { status: 503 }) : Response.json(versions);
    },
  });
  try {
    const signal = async (name: string) => view.act(() => { view.window.dispatchEvent(new view.window.Event(name)); });
    assert.equal(view.text(), '');
    await signal('offline');
    assert.match(view.document.querySelector('[role=status]')!.textContent!, /Connection interrupted. Reconnecting…/);
    disconnected = true;
    await signal('online');
    assert.equal(reads.length, 0);
    disconnected = false;
    await signal('online');
    assert.match(view.text(), /Reconnecting/);
    assert.equal(reads.length, 1);
    assert.match(reads[0], /\/api\/v2\/versions$/);
    await signal('online');
    assert.equal(view.text(), '');
    assert.equal(reads.length, 2);
    assert.doesNotMatch(banner, /runUpdate|location.reload|pluginVersions|copy command/);
    assert.doesNotMatch(layout, /plugin_versions|computeBehind|getLatestVersions/);
  } finally { view.cleanup(); }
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

test('a follow-up check on a broken connection cannot claim an update succeeded', async () => {
  let reads = 0;
  const view = await render('../settings/updates/plugin-update-status.tsx', {
    latest: versions.plugin.latest, surfaces: versions.plugin.surfaces, updateCommand: versions.plugin.update_command,
  }, { bridge: {
    pluginVersions: async () => {
      if (++reads > 1) throw Error('probe unavailable');
      return { codex: pluginUpdate.before[0].pluginVersion };
    },
    pluginMaintenance: async () => ({}),
    runUpdate: async () => pluginUpdate.updated,
  } });
  try {
    assert.match(view.text(), /updates enabled plugins when this Mac is idle/);
    await view.click(view.getByText(/^Update$/));
    assert.match(view.text(), /Couldn’t verify the Codex plugin update/);
    assert.match(view.text(), /versions are unavailable/);
    assert.doesNotMatch(view.text(), /Up to date|Not installed|updates enabled plugins when this Mac is idle/);
    assert.match(view.text(), /Latest release v0\.29\.9/);
    assert.match(view.text(), /Latest release v0\.36\.10/);
  } finally { view.cleanup(); }
});

// Real GET /versions responses and Desktop 0.4.303 surface:versions output
// with Claude 0.36.11, Codex 0.29.10 and the v0.4.303 release tag. In partial,
// the Claude manifest returned 429 and the desktop release lookup returned 503.
import releases from '../../../test/fixtures/release-availability.json' with { type: 'json' };

test('a missing target suppresses only its own comparison and the global current badge', async () => {
  const view = await render('../settings/updates/plugin-update-status.tsx', releases.partial.plugin, {
    bridge: { pluginVersions: async () => releases.installed },
  });
  try {
    assert.match(view.text(), /Installed v0\.36\.11 · Latest release unavailable/);
    assert.match(view.text(), /Installed v0\.29\.10 · Latest release v0\.29\.10/);
    assert.doesNotMatch(view.text(), /Up to date|Update available|Not installed/);
    await view.rerender(releases.healthy.plugin);
    assert.match(view.text(), /Up to date/);
  } finally { view.cleanup(); }
});

test('Codex can still offer an update with Claude offline and a missing local probe', async () => {
  const view = await render('../settings/updates/plugin-update-status.tsx', releases.partial.plugin, {
    bridge: {
      pluginVersions: async () => ({ claude: null, codex: pluginUpdate.after[0].pluginVersion }),
      runUpdate: async () => pluginUpdate.behind,
    },
  });
  try {
    assert.match(view.text(), /Installed version unavailable · Latest release unavailable/);
    assert.match(view.text(), /Installed v0\.29\.9 · Latest release v0\.29\.10/);
    assert.doesNotMatch(view.text(), /Up to date|Not installed/);
    await view.click(view.getByText(/^Update$/));
    assert.match(view.text(), /Couldn’t verify the Codex plugin update/);
  } finally { view.cleanup(); }
});

test('Settings labels the published desktop release and never infers publication from a failed check', async t => {
  await import('../../../test/support/tsx-register.mjs');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { textOf, anchors } = await import('../../../test/support/dom.mjs');
  const auth = await import('../../../test/support/stubs/supabase-server.ts');
  const { default: Page } = await import('../settings/updates/page.tsx');
  auth.__setSession({ id: 'buyer' }, 'synthetic');
  t.after(auth.__reset);
  let response: Response | null;
  const calls: [string, RequestInit & { next?: unknown }][] = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    calls.push([new URL(url).pathname, init]);
    if (!response) throw Error('connection interrupted');
    return response;
  });
  async function read(next: Response | null) {
    response = next;
    const html = renderToStaticMarkup(await Page());
    assert.equal(calls.length, 1);
    const [path, init] = calls.pop()!;
    assert.equal(path, '/api/v2/versions');
    assert.equal(init.cache, 'no-store');
    assert.equal(init.next, undefined);
    assert.ok(anchors(html).some(a => a.href.endsWith('/download/macos')));
    const text = textOf(html);
    assert.doesNotMatch(text, /not yet published|Not installed|Up to date|\[object Object\]/i);
    return text;
  }

  const full = await read(Response.json(releases.healthy));
  assert.match(full, /Tukido desktop app.*Latest release v0\.4\.303/);
  assert.doesNotMatch(full, /Installed v0\.4\.303/);
  const partial = await read(Response.json(releases.partial));
  assert.match(partial, /Latest release v0\.29\.10/);
  assert.equal(partial.match(/Latest release unavailable/g)?.length, 2);
  const pluginOnly = await read(Response.json(versions));
  assert.match(pluginOnly, /Latest release v0\.36\.10/);
  assert.match(pluginOnly, /Latest release v0\.29\.9/);
  assert.match(pluginOnly, /Tukido desktop app.*Latest release unavailable/);

  const broken = releases.healthy;
  const invalid = await read(Response.json({
    ...broken, plugin: { ...broken.plugin, surfaces: { ...broken.plugin.surfaces, claude: null } },
    desktop: { ...broken.desktop, latest: ['0.4.303'] },
  }));
  assert.doesNotMatch(invalid, /v0\.36\.11|v0\.4\.303/);
  assert.match(invalid, /Latest release v0\.29\.10/);
  for (const offline of [null, new Response(null, { status: 503 }), Response.json({ ...broken, ok: false })]) {
    const text = await read(offline);
    assert.equal(text.match(/Latest release unavailable/g)?.length, 3);
  }
});
