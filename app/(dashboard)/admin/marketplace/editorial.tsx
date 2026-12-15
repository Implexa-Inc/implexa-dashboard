'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';

type Brief = { id: string; title: string; category: string; description: string };
type SafetyReport = { report_id: string; version_id: string; submission_id: string; agent_name: string; reason: string; created_at: string };

const emptyBrief = { title: '', category: '', description: '' };
const reasons: Record<string, string> = {
  unsafe_actions: 'Unsafe actions',
  privacy: 'Privacy concern',
  misleading_listing: 'Misleading listing',
  other: 'Something else',
};

async function editorialRequest(section: string, body?: object) {
  const response = await fetch(`/api/admin/marketplace-editorial/${section}`, {
    cache: 'no-store',
    ...(body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
  const result = await response.json();
  if (!response.ok || result.ok !== true) throw new Error(result.error || 'Marketplace controls are unavailable.');
  return result;
}

export function CreatorCredit({submissionId,initialHandle,onSaved}: {submissionId: string; initialHandle?:string; onSaved:(handle:string)=>void}) {
  const [handle, setHandle] = useState(initialHandle || '');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await editorialRequest('creator', {submissionId, handle});
      onSaved(result.handle);
      setMessage('Credited to @' + result.handle + '. They can see activity when they sign in with X.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not save creator.');
    } finally { setBusy(false); }
  }
  return <details className="proof-disclosure"><summary>{initialHandle ? 'Creator @'+initialHandle : 'Credit an X creator'}</summary>
    <form className="mt-3 space-y-3" onSubmit={save}>
      <label className="block">Creator’s X handle <input className="input" value={handle} required
        placeholder="@creator" pattern="@?[A-Za-z0-9_]{1,15}" onChange={e => setHandle(e.target.value)}/></label>
      <button className="btn-secondary" disabled={busy}>Assign creator</button>
      {message && <p role="status">{message}</p>}
    </form>
  </details>;
}

export function FeaturedPlacement({ versionId }: { versionId: string }) {
  const [position, setPosition] = useState('1');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  async function save(nextPosition: number | null) {
    setBusy(true);
    setMessage('');
    setError('');
    try {
      await editorialRequest('featured', { versionId, position: nextPosition });
      setMessage(nextPosition === null ? 'Removed from Featured agents.' : 'Featured placement saved.');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Featured placement could not be saved.');
    } finally {
      setBusy(false);
    }
  }

  return <details className="proof-disclosure">
    <summary>Featured placement</summary>
    <form className="mt-3 space-y-3" onSubmit={event => { event.preventDefault(); void save(Number(position)); }}>
      <label className="block">Position <input className="input ml-2 w-24" type="number" min="1" max="100" required
        value={position} onChange={event => setPosition(event.target.value)}/></label>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn-primary" disabled={busy}>Feature release</button>
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => void save(null)}>Remove placement</button>
      </div>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert" className="text-state-needs">{error}</p>}
    </form>
  </details>;
}

export default function MarketplaceEditorial() {
  const [briefs, setBriefs] = useState<Brief[] | null>(null);
  const [draft, setDraft] = useState<Omit<Brief, 'id'> & { id?: string }>(emptyBrief);
  const [reports, setReports] = useState<SafetyReport[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function perform(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await action();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Marketplace controls are unavailable.');
    } finally {
      setBusy(false);
    }
  }

  async function loadBriefs() {
    const result = await editorialRequest('hiring');
    setBriefs(result.briefs);
  }

  function saveBrief(event: FormEvent) {
    event.preventDefault();
    void perform(async () => {
      await editorialRequest('hiring', { ...draft, open: true });
      setDraft(emptyBrief);
      setMessage('Hiring brief published.');
      await loadBriefs();
    });
  }

  return <section className="mt-8 space-y-4" aria-label="Marketplace controls">
    {error && <p role="alert" className="text-state-needs">{error}</p>}
    {message && <p role="status">{message}</p>}
    <details className="proof-disclosure">
      <summary>Hiring briefs</summary>
      <div className="mt-3 space-y-3">
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => void perform(loadBriefs)}>Load open briefs</button>
        {briefs?.length === 0 && <p>No open hiring briefs.</p>}
        {briefs?.map(brief => <div key={brief.id} className="flex flex-wrap items-center gap-3">
          <span>{brief.title} · {brief.category}</span>
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => setDraft(brief)}>Edit</button>
          <button type="button" className="btn-secondary" disabled={busy} onClick={() => void perform(async () => {
            await editorialRequest('hiring', { ...brief, open: false });
            if (draft.id === brief.id) setDraft(emptyBrief);
            setMessage('Hiring brief closed.');
            await loadBriefs();
          })}>Close brief</button>
        </div>)}
        <form onSubmit={saveBrief} className="grid max-w-lg gap-3">
          <label>Title<input className="input mt-1 w-full" maxLength={100} required value={draft.title}
            onChange={event => setDraft({ ...draft, title: event.target.value })}/></label>
          <label>Category<input className="input mt-1 w-full" maxLength={60} required value={draft.category}
            onChange={event => setDraft({ ...draft, category: event.target.value })}/></label>
          <label>Description<textarea className="input mt-1 w-full" maxLength={500} required value={draft.description}
            onChange={event => setDraft({ ...draft, description: event.target.value })}/></label>
          <div className="flex gap-2">
            <button className="btn-primary" type="submit" disabled={busy}>{draft.id ? 'Save brief' : 'Publish brief'}</button>
            {draft.id && <button className="btn-secondary" type="button" onClick={() => setDraft(emptyBrief)}>New brief</button>}
          </div>
        </form>
      </div>
    </details>
    <details className="proof-disclosure">
      <summary>Safety reports</summary>
      <div className="mt-3 space-y-3">
        <button className="btn-secondary" type="button" disabled={busy} onClick={() => void perform(async () => {
          const result = await editorialRequest('safety-reports');
          setReports(result.reports);
        })}>Load recent reports</button>
        {reports?.length === 0 && <p>No safety reports.</p>}
        {reports?.map(report => <article key={report.report_id} className="rounded-lg border border-ink-700 p-3">
          <p><strong>{report.agent_name}</strong> · {reasons[report.reason] || 'Safety concern'}</p>
          <p className="text-secondary">{new Date(report.created_at).toLocaleDateString()}</p>
          <Link className="text-secondary underline" href={`/admin/marketplace?submission=${encodeURIComponent(report.submission_id)}`}>Open listing review</Link>
        </article>)}
      </div>
    </details>
  </section>;
}
