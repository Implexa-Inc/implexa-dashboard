'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';

type Invitation = { id: string; email: string; acceptedAt: string | null };
const errors: Record<string, string> = {
  recipient_unavailable: 'Enter the email of a verified Tukido account.',
  agent_contains_private_data: 'Review the agent definition for private paths or secrets before sharing.',
  active_invitation_exists: 'Revoke the existing invitation before sharing a different version.',
  agent_version_changed: 'The agent changed. Reload this page to try again.',
  not_found: 'This version is unavailable for private invites.',
};

export default function PrivateAgentInvitations({ agentId, versionId }: { agentId: string; versionId: string }) {
  const [email, setEmail] = useState('');
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const url = `/api/agents/invitations?agent=${agentId}`;

  const load = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch(url, { cache: 'no-store', signal });
    const body = await response.json();
    if (!response.ok || !Array.isArray(body.invitations)) throw new Error('Invitation list unavailable');
    setInvitations(body.invitations);
  }, [url]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal).catch(() => {
      if (!controller.signal.aborted) setNotice('Private invitations could not be loaded.');
    });
    return () => controller.abort();
  }, [load]);

  async function create(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setNotice('');
    try {
      const response = await fetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recipientEmail: email, versionId, confirmed: true }),
      });
      const body = await response.json();
      if (!response.ok || !body.invitation?.id) {
        setNotice(errors[body.reason] || 'The invitation could not be created. Try again.');
        return;
      }
      const item = { ...body.invitation, email: email.trim() };
      setInvitations(previous => [item, ...previous.filter(invite => invite.id !== item.id)]);
      setEmail('');
      setNotice('Private link ready.');
    } catch {
      setNotice('The invitation could not be created. Try again.');
    } finally { setBusy(false); }
  }

  async function copy(id: string) {
    const path = new URL(`/agent-invitation/${id}`, window.location.origin).href;
    try {
      await navigator.clipboard.writeText(path);
      setNotice('Link copied.');
    } catch { setNotice(path); }
  }

  async function revoke(id: string) {
    setBusy(true);
    setNotice('');
    try {
      const response = await fetch(`${url}&invitation=${id}`, { method: 'DELETE' });
      const body = await response.json();
      if (!response.ok || body.revoked !== true) throw new Error('Revocation unavailable');
      setInvitations(previous => previous.filter(invite => invite.id !== id));
      setNotice('Access revoked for future runs.');
    } catch {
      setNotice('Revocation could not be confirmed. Try again.');
    } finally { setBusy(false); }
  }

  return <section className="space-y-3 border-b border-ink-700 pb-4" aria-label="Private invitations">
    <h3 className="text-reading font-semibold">Invite one account</h3>
    <p className="text-secondary">Share this version’s agent instructions with a verified Tukido account. Coaching and run files stay private.</p>
    <form onSubmit={create} className="flex flex-wrap items-end gap-2">
      <label className="min-w-0 flex-1 text-secondary">Recipient email
        <input className="mt-1 w-full rounded-lg border border-ink-700 bg-ink-900 px-3 py-2" type="email" required
          autoComplete="off" maxLength={254} value={email} onChange={event => setEmail(event.target.value)}/>
      </label>
      <button type="submit" className="btn-primary" disabled={busy || !email.trim()}>Create private link</button>
    </form>
    {invitations.length > 0 && <ul className="space-y-2">{invitations.map(invite =>
      <li key={invite.id} className="flex flex-wrap items-center gap-2 text-secondary">
        <span className="min-w-0 flex-1 break-all">{invite.email} · {invite.acceptedAt ? 'Installed' : 'Invited'}</span>
        <button type="button" className="btn-outline" onClick={() => void copy(invite.id)}>Copy link</button>
        <button type="button" className="btn-outline" disabled={busy} onClick={() => void revoke(invite.id)}>Revoke</button>
      </li>)}</ul>}
    {notice && <p role="status" className="break-all text-secondary">{notice}</p>}
  </section>;
}
