'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { releaseVersion } from '@/lib/versions';
import CopyText from '../../_components/copy-text';

type Bridge = {
  pluginMaintenance?: () => Promise<Record<string, string>>;
  pluginVersions?: () => Promise<Record<string, string | null>>;
  runUpdate?: (surface: string) => Promise<{ ok: boolean }>;
};

function bridge(): Bridge | null {
  if (typeof window === 'undefined') return null;
  return (window as unknown as { implexaDesktop?: Bridge }).implexaDesktop || null;
}

function cmpVersion(a: string, b: string): number {
  const left = a.split('.').map((value) => parseInt(value, 10) || 0);
  const right = b.split('.').map((value) => parseInt(value, 10) || 0);
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const difference = (left[index] || 0) - (right[index] || 0);
    if (difference !== 0) return difference < 0 ? -1 : 1;
  }
  return 0;
}

export default function PluginUpdateStatus({ latest, surfaces, updateCommand, notes, changelogUrl }: {
  latest: string | null;
  surfaces?: Record<string, string | null>;
  updateCommand: string;
  notes: string | null;
  changelogUrl: string | null;
}) {
  const [installed, setInstalled] = useState<Record<string, string | null> | null>(null);
  const [states, setStates] = useState<Record<string, string> | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [running, setRunning] = useState<string | null>(null);

  const refresh = async () => {
    const native = bridge();
    try {
      const local = native?.pluginVersions ? await native.pluginVersions() : null;
      setInstalled(local);
      setStates(local && native?.pluginMaintenance ? await native.pluginMaintenance().catch(() => null) : null);
      return local;
    } catch { setInstalled(null); setStates(null); return null; }
    finally { setChecked(true); }
  };

  useEffect(() => { void refresh(); }, []);
  const rows = (['claude', 'codex'] as const).map((surface) => {
    const current = releaseVersion(installed?.[surface]);
    const target = releaseVersion(surfaces === undefined && surface === 'claude' ? latest : surfaces?.[surface]);
    const behind = !!current && !!target && cmpVersion(current, target) < 0;
    return { surface, label: surface === 'claude' ? 'Claude' : 'Codex', current, target, behind };
  });
  const behind = rows.filter((row) => row.behind);
  const upToDate = rows.every(row => row.current && row.target && !row.behind && states?.[row.surface] !== 'action_required');

  const update = async (surface: string) => {
    const native = bridge();
    if (!native?.runUpdate) return;
    const row = rows.find(item => item.surface === surface);
    if (!row?.behind || running) return;
    setRunning(surface);
    setFailure(null);
    try {
      const result = await native.runUpdate(surface);
      const version = releaseVersion((await refresh())?.[surface]);
      if (!result.ok || !version || !row.target || cmpVersion(version, row.target) < 0) setFailure(row.label);
    } catch { setFailure(row.label); }
    finally { setRunning(null); }
  };

  return (
    <section className="card mb-4">
      <div className="flex flex-col items-start justify-between gap-3 sm:flex-row">
        <div className="flex items-start gap-3 min-w-0">
          <div className="text-2xl shrink-0" aria-hidden="true">⚡</div>
          <div className="min-w-0">
            <div className="font-medium text-ink-50">Tukido plugin</div>
            <div className="text-secondary text-ink-300 mt-0.5">{states ? 'Claude and Codex on this Mac' : 'Installed separately for Claude and Codex on each Mac.'}</div>
            {states ? <div className="text-secondary text-ink-300 mt-2">Tukido updates enabled plugins when this Mac is idle. If the connection check fails, Tukido restores the previous version.</div> : notes ? <div className="text-secondary text-ink-400 mt-2 leading-relaxed">{notes}</div> : null}
          </div>
        </div>
        {checked && upToDate && !failure ? (
          <span className="text-secondary whitespace-nowrap font-medium rounded px-2 py-1 bg-emerald-400/15 text-state-ok border border-emerald-400/30">Up to date</span>
        ) : checked && behind.length ? (
          <span className="text-secondary whitespace-nowrap font-medium rounded px-2 py-1 bg-amber-400/15 text-state-needs border border-amber-400/30">Update available</span>
        ) : null}
      </div>

      {failure ? <p role="alert" className="text-secondary text-state-needs mt-3">Couldn’t verify the {failure} plugin update. Check the connection and try again when idle.</p> : null}
      {!installed ? (
        <div className="mt-4 text-secondary text-ink-300">
          {checked && bridge()?.pluginVersions ? 'Plugin versions are unavailable on this Mac.' : checked ? 'Open this page in the Tukido desktop app to verify versions on this Mac.' : 'Checking versions on this Mac…'}
        </div>
      ) : null}
      <div className="mt-4 space-y-2">
        {rows.map((row) => <div key={row.surface} className="rounded-lg border border-ink-800 bg-ink-900/40 p-3 flex items-center justify-between gap-3">
          <div className="text-secondary">
            <span className="text-ink-100 font-medium">{row.label}</span>
            <span className="text-ink-400 ml-2">
              {installed ? (row.current ? `Installed v${row.current} · ` : 'Installed version unavailable · ') : null}
              {row.target ? `Latest release v${row.target}` : 'Latest release unavailable'}
            </span>
            {states?.[row.surface] === 'action_required' ? <div className="text-state-needs">Automatic update needs attention. Check this connection in AI engines.</div> : null}
            {states?.[row.surface] === 'deferred' && row.behind ? <div className="text-ink-300">Tukido will check again when idle.</div> : null}
          </div>
          {row.behind && states?.[row.surface] !== 'inactive' && bridge()?.runUpdate ? <button className="btn-primary text-ui px-3 py-1.5" disabled={!!running} onClick={() => void update(row.surface)}>{running === row.surface ? 'Updating…' : 'Update'}</button> : null}
        </div>)}
      </div>

      {!states && updateCommand ? <details className="mt-3 rounded-lg border border-ink-800 bg-ink-900/40 p-3">
        <summary className="text-secondary text-ink-300 cursor-pointer">Manual reinstall</summary>
        <div className="flex items-center justify-between gap-3">
          <code className="text-micro text-ink-100 font-mono truncate">{updateCommand}</code>
          <CopyText value={updateCommand} label="copy update command" />
        </div>
      </details> : null}
      <div className="mt-3 flex flex-wrap items-center gap-4 text-secondary">
        <Link href="/settings/engines" className="text-action-accent hover:underline">Manage AI engines →</Link>
        {changelogUrl ? <a href={changelogUrl} target="_blank" rel="noreferrer" className="text-ink-400 hover:underline">What changed →</a> : null}
      </div>
    </section>
  );
}
