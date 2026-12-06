'use client';

import { useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { callBackend } from '@/lib/api';
import { createClient } from '@/lib/supabase/client';
import Modal from './modal';

const reasons = [
  ['unsafe_actions', 'Unsafe actions'],
  ['privacy', 'Privacy concern'],
  ['misleading_listing', 'Misleading listing'],
  ['other', 'Something else'],
] as const;

export default function MarketplaceReport({ familyId, versionId, runId, active = false }: {
  familyId: string; versionId: string; runId?: string; active?: boolean;
}) {
  const router = useRouter();
  const reasonId = useId();
  const stop = Boolean(runId && active);
  const inFlight = useRef(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  async function report() {
    if (inFlight.current || !reason) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const { data: { session } } = await createClient().auth.getSession();
      if (!session?.access_token) throw new Error('Sign in to report this agent.');
      const result = await callBackend(`/api/v2/agents/discovery/${encodeURIComponent(familyId)}/report`, {
        jwt: session.access_token, method: 'POST', body: { versionId, reason, ...(runId ? { runId, stop } : {}) },
      });
      if (result?.ok !== true) throw new Error('The report could not be saved.');
      setMessage(result.stop === 'unconfirmed'
        ? 'Agent blocked and reported. Tukido could not confirm that the run was stopped.'
        : result.stop === 'requested'
          ? 'Agent blocked and reported. The stop was requested.'
          : 'Agent blocked for you and reported to Tukido.');
      setOpen(false);
      router.refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The report could not be saved.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return <>
    {message ? <p role="status" className="text-secondary">{message}</p>
      : <button type="button" className="text-secondary underline" onClick={() => setOpen(true)}>
        {stop ? 'Stop and report' : 'Report this agent'}
      </button>}
    <Modal open={open} onClose={() => { if (!busy) setOpen(false); }} title={stop ? 'Stop and report this run?' : 'Report and block this agent?'}>
      <div className="space-y-4">
        <p className="text-reading text-ink-300">Tukido will review the report. This agent will be blocked for your account.</p>
        <label className="block text-secondary" htmlFor={reasonId}>Reason</label>
        <select id={reasonId} className="input" disabled={busy} value={reason} onChange={event => setReason(event.target.value)}>
          <option value="">Choose a reason</option>
          {reasons.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        {error && <p role="alert" className="text-state-needs">{error}</p>}
        <button type="button" className="btn-primary" onClick={() => void report()} disabled={busy || !reason}>
          {busy ? 'Sending…' : stop ? 'Stop, report and block' : 'Report and block'}
        </button>
      </div>
    </Modal>
  </>;
}
