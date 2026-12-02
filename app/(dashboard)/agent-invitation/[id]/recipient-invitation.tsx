'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

type Invitation = { id: string; name: string; slug: string; acceptedAt: string | null };

export default function RecipientInvitation({ id }: { id: string }) {
  const router = useRouter();
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'missing' | 'error'>('loading');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const url = `/api/agents/invitations?invitation=${id}`;
  useEffect(() => {
    const controller = new AbortController();
    fetch(url, { cache: 'no-store', signal: controller.signal }).then(async response => {
      if (response.status === 404) return setStatus('missing');
      const body = await response.json();
      if (!response.ok || !body.invitation?.slug) return setStatus('error');
      setInvitation(body.invitation);
      setStatus('ready');
    }).catch(() => { if (!controller.signal.aborted) setStatus('error'); });
    return () => controller.abort();
  }, [url]);

  async function install() {
    setBusy(true);
    setNotice('');
    try {
      const response = await fetch(url, { method: 'POST', cache: 'no-store' });
      const body = await response.json();
      if (!response.ok || !body.invitation?.slug) {
        if (response.status === 404) setStatus('missing');
        else setNotice(body.reason === 'installed_version_conflict' ? 'You already have a different version of this agent.' : 'Installation could not be confirmed. Try again.');
        return;
      }
      const slug = encodeURIComponent(body.invitation.slug);
      router.push(`/workflows/${slug}?source=generated&legacy=1&tab=setup`);
    } catch {
      setNotice('Installation could not be confirmed. Try again.');
    } finally { setBusy(false); }
  }

  return <main className="app-page"><div className="mx-auto max-w-xl space-y-4 rounded-lg border border-ink-800 p-6">
    <h1 className="text-xl font-semibold">{invitation?.name || 'Private agent invitation'}</h1>
    {status === 'loading' && <p role="status">Checking your invitation…</p>}
    {status === 'missing' && <p role="status">This invitation is unavailable for the signed-in account.</p>}
    {status === 'error' && <p role="alert">The invitation could not be checked. Reload to try again.</p>}
    {status === 'ready' && invitation && <>
      <p>This invites your account to install the trainer’s selected version. Setup will check the access it needs on your computer.</p>
      {invitation.acceptedAt
        ? <Link href={`/workflows/${encodeURIComponent(invitation.slug)}?source=generated&legacy=1&tab=setup`} className="btn-primary inline-flex">Open agent</Link>
        : <button type="button" className="btn-primary" disabled={busy} onClick={() => void install()}>{busy ? 'Installing…' : 'Install agent'}</button>}
    </>}
    {notice && <p role="alert">{notice}</p>}
  </div></main>;
}
