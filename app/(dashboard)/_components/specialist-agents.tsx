'use client';

import Link from 'next/link';
import { PRODUCTION_REVIEW_NOTICE } from '@/lib/outcome-production';
import { useEffect, useState } from 'react';
import { SPECIALIST_WORK_LIMIT, setSpecialist, type SpecialistOption, type SpecialistWorkTerms } from '@/lib/agent-specialists';

export function RunSpecialists({ primaryVersionId, options, terms = [], selected, onSelect, onChangeConnection, disabled }: {
  terms?: SpecialistWorkTerms;
  primaryVersionId: string; options: SpecialistOption[]; selected: string[]; onSelect: (ids: string[]) => void;
  onChangeConnection: (option: SpecialistOption) => Promise<void>; disabled: boolean;
}) {
  const connected = options.filter((option): option is Extract<SpecialistOption, { available: true }> =>
    option.connected && option.available);
  const picked = connected.filter(option => selected.includes(option.versionId));
  const occupiedSlots = new Set(picked.map(option => option.slotKey));
  const canSelectAll = connected.length >= 2 && connected.length <= 10 && !options.some(option => option.connected && !option.available)
    && new Set(connected.map(option => option.slotKey)).size === connected.length;
  const fullTeamMinimum = terms[connected.length - 1]?.minWorkCredits;
  const minimum = terms[picked.length - 1]?.minWorkCredits;
  const available = options.filter(option => !option.connected);
  const unavailable = options.filter(option => option.connected && !option.available);
  const [managing, setManaging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function update(option: SpecialistOption) {
    setBusy(true);
    setError('');
    try {
      await onChangeConnection(option);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save this connection.');
    } finally {
      setBusy(false);
    }
  }

  return <>
    <details className="my-4 rounded-md border border-ink-800 px-3 py-2">
    <summary className="cursor-pointer text-ui font-medium">
      Specialist agents{selected.length ? ` · ${selected.length} selected` : ''}
    </summary>
    <div className="mt-3 space-y-3 text-secondary">
      {connected.length > 0 && <>
        <p className="text-ink-300">Each specialist receives the same source file and uses Work credits. To require every contribution, write “Use all selected specialists” in the direction below. Otherwise the lead may skip optional clips.</p>
        {!picked.length && <p>Leave all unchecked to use the lead agent.</p>}
        {canSelectAll && picked.length < connected.length && <div className="space-y-2">
          <p>For the full team, the limit is {SPECIALIST_WORK_LIMIT} Work credits and $0 for paid providers.
            {fullTeamMinimum && <> At least {fullTeamMinimum} Work credits if all {connected.length + 1} agents start.</>} The final charge is unknown.</p>
          <button type="button" className="btn-outline" disabled={disabled || busy}
            onClick={() => onSelect(connected.map(option => option.versionId))}>{connected.length === 2 ? 'Use both specialists' : `Select all ${connected.length} specialists`}</button>
        </div>}
        <fieldset disabled={disabled || busy} className="space-y-2">
          <legend className="sr-only">Specialists for this run</legend>
          {connected.map(option => {
            const checked = selected.includes(option.versionId);
            const conflicts = !checked && occupiedSlots.has(option.slotKey);
            return <label key={option.versionId} className="flex items-center gap-2 py-1">
            <input type="checkbox" checked={checked} disabled={conflicts} onChange={e => onSelect(
              e.target.checked ? [...selected, option.versionId] : selected.filter(id => id !== option.versionId),
            )}/>
            <span>{option.name} <span className="text-ink-400">· {option.slot}{conflicts && ' already selected'}</span></span>
          </label>;
          })}
        </fieldset>
      </>}
      <div className="flex flex-wrap items-center gap-4">
        <Link href={`/workflows?tab=rent&for=${encodeURIComponent(primaryVersionId)}`} className="text-action-accent underline">Find specialists</Link>
        {options.length > 0 && <button type="button" onClick={() => setManaging(!managing)} disabled={disabled}
          className="text-action-accent underline" aria-expanded={managing}>{managing ? 'Done' : 'Manage connections'}</button>}
      </div>
      {managing && <ul className="space-y-2" aria-label="Specialist connections">
        {[...connected, ...available, ...unavailable].map(option => <li key={option.agentId} className="flex items-center justify-between gap-3">
          <span>{option.name}{option.slot && <span className="text-ink-400"> · {option.slot}</span>}</span>
          <button type="button" className="btn-outline" disabled={disabled || busy} onClick={() => void update(option)}>
            {option.connected ? 'Remove' : 'Connect'}
          </button>
        </li>)}
      </ul>}
      {error && <p role="alert" className="text-state-fail">{error}</p>}
    </div>
    </details>
    {picked.length > 0 && <section aria-label="Your team for this run" className="my-3 space-y-2 text-secondary">
      <p className="font-medium">Your lead agent and {picked.length} {picked.length === 1 ? 'specialist' : 'specialists'}</p>
      <ul>{picked.map(option => <li key={option.versionId}>{option.name} · {option.slot}</li>)}</ul>
      <p>{PRODUCTION_REVIEW_NOTICE}</p>
      <p>Team limit of {SPECIALIST_WORK_LIMIT} Work credits and $0 for paid providers.
        {minimum && <> At least {minimum} Work credits if all selected agents start.</>} The final charge is unknown.</p>
      <button type="button" disabled={disabled || busy} className="underline" onClick={() => onSelect([])}>Use the lead agent only</button>
    </section>}
  </>;
}

export function MarketplaceSpecialistConnections({ matches, specialistId, installed }: {
  matches: Array<{ name: string; versionId: string; slot: string; connected?: boolean }>;
  specialistId: string; installed: boolean;
}) {
  const [target, setTarget] = useState(matches[0]?.versionId || '');
  const [added, setAdded] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!matches.some(match => match.versionId === target)) setTarget(matches[0]?.versionId || '');
  }, [matches, target]);
  if (!matches.length) return null;
  const current = matches.find(match => match.versionId === target);
  const connected = current?.connected || added.includes(target);
  async function connect() {
    if (!current || busy || connected) return;
    setError('');
    setBusy(true);
    try {
      await setSpecialist(current.versionId, specialistId, true);
      setAdded(previous => [...previous, current.versionId]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not connect this agent.');
    } finally {
      setBusy(false);
    }
  }
  return <section className="space-y-2 rounded-md border border-ink-800 p-3 text-secondary" aria-label="Agent compatibility">
    {current && <p>Works with your {current.name} <span className="text-ink-400">· {current.slot}</span></p>}
    {matches.length > 1 && <label className="flex items-center gap-2">
      <span>Connect to</span>
      <select className="input" value={target} onChange={e => setTarget(e.target.value)} disabled={busy}>
        {matches.map(match => <option key={match.versionId} value={match.versionId}>{match.name}</option>)}
      </select>
    </label>}
    {installed ? connected ? <p role="status">Connected. Choose it when you start a run.</p>
      : <button type="button" className="btn-outline" disabled={busy || !current} onClick={() => void connect()}>
        {busy ? 'Connecting…' : 'Add to agent'}
      </button>
      : <p className="text-ink-400">Add this agent to your account to connect it.</p>}
    {error && <p role="alert" className="text-state-fail">{error}</p>}
  </section>;
}
