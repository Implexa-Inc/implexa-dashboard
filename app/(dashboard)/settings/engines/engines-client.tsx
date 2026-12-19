'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { macDownloadUrl } from '@/lib/app-links';

export type EngineReport = {
  engine: 'claude' | 'codex'; machine_id: string; app_installed: boolean; cli_installed: boolean;
  authenticated: boolean; plugin_connected: boolean; healthy: boolean | null; plugin_version?: string | null;
  latest_plugin_version?: string | null; plan_type?: string | null; capabilities?: Record<string, boolean>;
  usage_snapshot?: { primary?: { usedPercent?: number; windowMinutes?: number; resetsAt?: string }; secondary?: { usedPercent?: number; windowMinutes?: number; resetsAt?: string }; recentRunCount?: number; estimatedRuntimeMinutes?: number };
  usage_confidence?: 'authoritative' | 'estimated' | 'unknown'; last_connection_at?: string | null;
  last_successful_run_at?: string | null; last_seen_at?: string | null;
};

type DesktopBridge = {
  runUpdate?: (engine: string) => unknown; openEngine?: (engine: string) => unknown;
  openEnginePermissions?: (engine: string, capability?: string) => unknown;
  openEngineAutomations?: (engine: string) => unknown;
  openRecommendationSettings?: () => Promise<{ ok: boolean }>;
  handoffAgent?: (prompt: string, engine: string, target: string) => unknown;
  engineStatus?: () => Promise<Array<Record<string, unknown>>>;
};
function bridge(): DesktopBridge | null {
  if (typeof window === 'undefined') return null;
  return (window as unknown as { implexaDesktop?: DesktopBridge }).implexaDesktop || null;
}
function newestByEngine(reports: EngineReport[]) {
  const out = new Map<string, EngineReport>();
  for (const report of reports) if (!out.has(report.engine)) out.set(report.engine, report);
  return out;
}
function when(value?: string | null) {
  if (!value) return 'Never';
  const d = new Date(value); return Number.isNaN(d.getTime()) ? 'Unknown' : d.toLocaleString();
}
function Badge({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return <span className={`text-secondary rounded-full border px-2 py-0.5 ${ok ? 'border-emerald-500/30 bg-emerald-500/10 text-state-ok' : 'border-ink-700 text-ink-400'}`}>{ok ? '✓ ' : ''}{children}</span>;
}

function ExpertRecommendations({ native }: { native: DesktopBridge | null | undefined }) {
  const [state, setState] = useState<'idle' | 'opening' | 'error'>('idle');

  async function manage() {
    if (state === 'opening' || !native?.openRecommendationSettings) return;
    setState('opening');
    try {
      // Only the trusted Desktop window can display or change consent.
      const opened = await native.openRecommendationSettings();
      setState(opened?.ok === true ? 'idle' : 'error');
    } catch {
      setState('error');
    }
  }

  return (
    <section id="expert-recommendations" aria-labelledby="recommendations-title" className="card mb-5 scroll-mt-20">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex-1 basis-80">
          <h2 id="recommendations-title" className="text-lg font-semibold text-ink-50">Expert recommendations</h2>
          <p className="mt-1 text-reading text-ink-300">
            Let Claude and Codex suggest a trained agent when you ask for finished work.
            Review what gets shared and manage the optional Codex reminder.
          </p>
        </div>
        {native && (typeof native.openRecommendationSettings === 'function' ? (
          <button type="button" className="btn-primary" onClick={manage} disabled={state === 'opening'}>
            {state === 'opening' ? 'Opening…' : 'Manage on this Mac'}
          </button>
        ) : (
          <a href={macDownloadUrl()} className="btn-outline">Update Tukido for Mac</a>
        ))}
      </div>
      {native === null && <p className="mt-3 text-secondary text-ink-400">In Tukido Desktop on your Mac, open Settings → AI engines.</p>}
      {state === 'error' && <p role="alert" className="mt-3 text-secondary text-state-fail">Couldn’t open recommendation settings on this Mac. Try again.</p>}
    </section>
  );
}

export default function EnginesClient({ reports }: { reports: EngineReport[] | null }) {
  const [native, setNative] = useState<DesktopBridge | null>();
  const [localReports, setLocalReports] = useState<EngineReport[] | null>();
  const [revision, setRevision] = useState(0);
  const [updating, setUpdating] = useState<EngineReport['engine'] | null>(null);
  const [failed, setFailed] = useState<EngineReport['engine'] | null>(null);

  async function update(engine: EngineReport['engine']) {
    if (updating) return;
    if (!native) { window.location.href = `/install?surface=${engine}`; return; }
    setUpdating(engine);
    setFailed(null);
    try {
      const result = await native.runUpdate?.(engine) as { ok?: boolean } | undefined;
      if (result?.ok !== true) { setFailed(engine); return; }
      // The installer receipt is not a connection report. Read this Mac again.
      setLocalReports(undefined);
      setRevision(n => n + 1);
    } catch {
      setFailed(engine);
    } finally {
      setUpdating(null);
    }
  }

  useEffect(() => {
    const native = bridge();
    setNative(native);
    if (typeof native?.engineStatus !== 'function') { setLocalReports(null); return; }
    let live = true;
    void Promise.resolve().then(() => native.engineStatus?.()).then((items) => {
      if (!live) return;
      if (!Array.isArray(items)) { setLocalReports(null); return; }
      setLocalReports(items.map((item) => ({
        engine: item.engine as 'claude' | 'codex',
        machine_id: String(item.machineId || ''),
        app_installed: item.appInstalled === true,
        cli_installed: item.cliInstalled === true,
        authenticated: item.authenticated === true,
        plugin_connected: item.pluginConnected === true,
        healthy: typeof item.healthy === 'boolean' ? item.healthy : null,
        plugin_version: typeof item.pluginVersion === 'string' ? item.pluginVersion : null,
        latest_plugin_version: typeof item.latestPluginVersion === 'string' ? item.latestPluginVersion : null,
        plan_type: typeof item.planType === 'string' ? item.planType : null,
        capabilities: (item.capabilities && typeof item.capabilities === 'object')
          ? item.capabilities as Record<string, boolean> : {},
        usage_snapshot: (item.usageSnapshot && typeof item.usageSnapshot === 'object')
          ? item.usageSnapshot as EngineReport['usage_snapshot'] : undefined,
        usage_confidence: item.usageConfidence as EngineReport['usage_confidence'],
        last_connection_at: typeof item.lastConnectionAt === 'string' ? item.lastConnectionAt : null,
        last_successful_run_at: typeof item.lastSuccessfulRunAt === 'string' ? item.lastSuccessfulRunAt : null,
      })));
    }).catch(() => { if (live) setLocalReports(null); });
    return () => { live = false; };
  }, [revision]);
  // An account report can describe another computer. Never show it as this Mac's status.
  const effectiveReports = native === null ? reports : localReports;
  const rows = useMemo(() => newestByEngine(effectiveReports ?? []), [effectiveReports]);
  return <>
    <ExpertRecommendations native={native} />
    {effectiveReports === undefined ? <p role="status">Checking AI engines…</p>
      : effectiveReports === null ? <p role="status">AI engine status is unavailable. Refresh to try again.</p>
      : <div className="grid lg:grid-cols-2 gap-5">{(['claude', 'codex'] as const).map((engine) => <EngineCard key={engine} engine={engine} report={rows.get(engine) || null}
        update={update} updating={updating} updateFailed={failed === engine} />)}</div>}
  </>;
}

function EngineCard({ engine, report, update, updating, updateFailed }: {
  engine: EngineReport['engine']; report: EngineReport | null;
  update: (engine: EngineReport['engine']) => Promise<void>;
  updating: EngineReport['engine'] | null; updateFailed: boolean;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const name = engine === 'claude' ? 'Claude' : 'Codex';
  const healthy = report?.healthy;
  const status = !report ? 'No connection report yet' : typeof healthy !== 'boolean' ? 'Status unavailable'
    : healthy ? 'Ready to run Tukido agents' : 'Not fully connected';
  const caps = report?.capabilities || {};
  const usage = report?.usage_snapshot?.primary;
  const confidence = report?.usage_confidence || 'unknown';
  const act = async (key: string, fn: (b: DesktopBridge) => Promise<unknown> | unknown) => {
    const native = bridge();
    const fallback: DesktopBridge = {
      openEngine: () => { window.location.href = engine === 'codex' ? 'codex://threads/new' : 'claude://code/new'; },
      openEnginePermissions: () => {
        if (engine === 'codex') window.location.href = 'codex://settings/browser-use';
        else window.alert('Open Claude Settings, then Permissions or Capabilities, and enable Computer Use or browser control.');
      },
      openEngineAutomations: () => { window.location.href = engine === 'codex' ? 'codex://automations' : 'claude://claude.ai/claude-code-desktop/scheduled'; },
      handoffAgent: (prompt) => { window.location.href = engine === 'codex' ? `codex://threads/new?prompt=${encodeURIComponent(prompt)}` : `claude://code/new?q=${encodeURIComponent(prompt)}`; },
    };
    setBusy(key);
    try {
      const result = await fn(native || fallback) as { mode?: string } | undefined;
      if (key === 'permissions' && result?.mode === 'manual') {
        setNotice('Claude is open. In Claude, choose Settings → Permissions or Capabilities.');
      }
    } finally { setBusy(null); }
  };
  const testPrompt = `Test my Tukido connection in ${name}. Call get_pending_run_requests only to verify MCP access—do not execute pending work—then call report_execution_engine for ${engine} with the capabilities you actually have. Reply with one short status line.`;
  return (
    <section className={`card border ${report?.healthy ? 'border-emerald-500/30' : 'border-ink-800'}`}>
      <div className="flex items-start justify-between gap-3">
        <div><h2 className="text-lg font-semibold text-ink-50">{name}</h2><p className="text-secondary text-ink-400 mt-0.5">{status}</p></div>
        {typeof healthy === 'boolean' && <Badge ok={healthy}>{healthy ? 'Ready' : 'Setup needed'}</Badge>}
      </div>

      <div className="mt-5 grid grid-cols-2 gap-2">
        <Badge ok={!!report?.app_installed}>Desktop app</Badge><Badge ok={!!report?.cli_installed}>CLI</Badge>
        <Badge ok={!!report?.authenticated}>Authentication</Badge><Badge ok={!!report?.plugin_connected}>Tukido plugin</Badge>
      </div>

      <dl className="mt-5 space-y-2 text-secondary">
        <Row label="Plan" value={report?.plan_type || 'Unknown'} />
        <Row label="Plugin" value={`${report?.plugin_version ? `v${report.plugin_version}` : 'Unknown'}${report?.latest_plugin_version ? ` · latest v${report.latest_plugin_version}` : ''}`} />
        <Row label="Usage/headroom" value={usage?.usedPercent != null ? `${Math.max(0, 100 - usage.usedPercent)}% remaining (${confidence})` : confidence === 'estimated' ? `${report?.usage_snapshot?.recentRunCount || 0} Tukido runs in 5h (estimate)` : 'Unknown'} />
        <Row label="Usage source" value={confidence === 'authoritative' ? (engine === 'codex' ? 'Local Codex rate-limit event' : 'Vendor telemetry') : confidence === 'estimated' ? 'Recent Tukido-owned runs' : 'Not available'} />
        <Row label="Last connection" value={when(report?.last_connection_at)} />
        <Row label="Last successful run" value={when(report?.last_successful_run_at)} />
      </dl>

      <div className="mt-5 flex flex-wrap gap-2">
        {!report?.plugin_connected && <Link href={`/install?surface=${engine}`} className="btn-primary text-secondary px-3 py-1.5">Install</Link>}
        {report?.plugin_connected && report.latest_plugin_version && report.plugin_version !== report.latest_plugin_version && <button className="btn-primary text-ui px-3 py-1.5" disabled={!!busy || !!updating} onClick={() => update(engine)}>{updating === engine ? 'Updating…' : 'Update'}</button>}
        {/* "Test" read as optional/technical (Codex's design audit, 2026-07-01) —
            this is the step that actually finishes the connection. */}
        <button className="btn-outline text-ui px-3 py-1.5" onClick={() => act('test', (b) => b.handoffAgent?.(testPrompt, engine, 'code'))}>Finish setup in {name}</button>
        <button className="btn-outline text-ui px-3 py-1.5" onClick={() => act('reconnect', (b) => b.handoffAgent?.(testPrompt, engine, 'code'))}>Reconnect</button>
        <button className="btn-outline text-ui px-3 py-1.5" onClick={() => act('open', (b) => b.openEngine?.(engine))}>Open app</button>
        <button className="btn-outline text-ui px-3 py-1.5" onClick={() => act('permissions', (b) => b.openEnginePermissions?.(engine, caps.computerUse ? 'browser' : 'computerUse'))}>Permissions</button>
        {caps.automation && <button className="btn-outline text-ui px-3 py-1.5" onClick={() => act('automations', (b) => b.openEngineAutomations?.(engine))}>Automations</button>}
      </div>
      {updateFailed && <p role="alert" className="mt-3 text-secondary text-state-needs">Couldn’t verify the {name} plugin update. Check Updates on this Mac or try again.</p>}
      {notice && <p className="mt-3 text-secondary text-state-needs">{notice}</p>}

      <div className="mt-4 pt-4 border-t border-ink-800 flex flex-wrap gap-2 text-secondary text-ink-400">
        <span>Capabilities:</span>{['browser', 'computerUse', 'automation', 'headless'].map((cap) => <span key={cap} className={caps[cap] ? 'text-state-ok' : 'text-ink-500'}>{cap === 'computerUse' ? 'computer use' : cap}</span>)}
      </div>
    </section>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return <div className="flex justify-between gap-4"><dt className="text-ink-500">{label}</dt><dd className="text-ink-200 text-right">{value}</dd></div>;
}
