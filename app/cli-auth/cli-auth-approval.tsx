'use client';

import { useState } from 'react';
import Link from 'next/link';
import { BackendError, callBackend } from '@/lib/api';

type SessionInfo = { status: string; expiresAt: string; createdAt: string } | null;

export default function CliAuthApproval({
  verificationCode,
  email,
  displayName,
  sessionInfo,
  accessToken,
  isApp = false,
  inSystemBrowser = false,
}: {
  verificationCode: string;
  email:            string;
  displayName:      string;
  sessionInfo:      SessionInfo;
  accessToken:      string;
  isApp?:           boolean;
  inSystemBrowser?: boolean;
}) {
  // UI states:
  //   - idle:     showing the code + Approve/Deny buttons
  //   - approving / denying:  request in flight
  //   - approved: success screen, "return to terminal"
  //   - denied:   neutral confirmation, can close the tab
  //   - error:    show what went wrong + retry / dashboard links
  const [state, setState] = useState<'idle' | 'approving' | 'denying' | 'approved' | 'denied' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [ownerSignInRequired, setOwnerSignInRequired] = useState(false);

  // If the session doesn't exist at all on the backend, show a clear error.
  const sessionMissing = sessionInfo === null;

  if (sessionInfo?.status === 'used') {
    return (
      <div className="card text-center">
        <h1 className="text-xl font-semibold text-ink-50">This code was already used</h1>
        <p className="mt-3 text-reading text-ink-300">{isApp ? 'Return to Tukido to start again.' : 'Restart the install to get a new code.'}</p>
      </div>
    );
  }

  async function handleApprove() {
    setState('approving');
    setErrorMsg(null);
    try {
      await callBackend('/api/v2/cli-auth/approve', {
        jwt:    accessToken,
        method: 'POST',
        body:   { verificationCode },
      });
      setState('approved');
    } catch (err) {
      const ownerRequired = err instanceof BackendError && err.body?.code === 'desktop_owner_sign_in_required';
      setOwnerSignInRequired(ownerRequired);
      setErrorMsg(ownerRequired ? 'Sign in with your password or a connected provider to confirm this Mac.'
        : 'We couldn’t connect this sign-in. Please try again.');
      setState('error');
    }
  }

  async function handleDeny() {
    setState('denying');
    setErrorMsg(null);
    try {
      await callBackend('/api/v2/cli-auth/deny', {
        jwt:    accessToken,
        method: 'POST',
        body:   { verificationCode },
      });
      setState('denied');
    } catch (err: any) {
      setErrorMsg(err.message || 'Deny failed');
      setState('error');
    }
  }

  // ── State: approved (success) ─────────────────────────────────────
  if (state === 'approved' || (sessionInfo?.status === 'approved' && state === 'idle')) {
    return (
      <div className="card text-center">
        <div className="text-5xl mb-4" aria-hidden>✓</div>
        <h1 className="text-2xl font-semibold text-ink-50 mb-3">{isApp ? 'Approved' : 'You’re signed in'}</h1>
        <p className="text-ink-200 leading-relaxed mb-6">
          {inSystemBrowser ? 'Return to Tukido to finish connecting.' : isApp
            ? 'Tukido will close this window when the connection is ready.'
            : 'Return to your terminal — the install will continue automatically. You can close this tab.'}
        </p>
        {!isApp && <div className="text-secondary text-ink-400 border-t border-ink-700 pt-4 leading-relaxed">
          Signed in as <strong className="text-ink-200">{email}</strong>. We minted a fresh API key for this install — view or revoke it any time from{' '}
          <Link href="/settings/api-keys" className="text-action-accent hover:underline">Settings → API keys</Link>.
        </div>}
      </div>
    );
  }

  // ── State: denied ─────────────────────────────────────────────────
  if (state === 'denied' || sessionInfo?.status === 'denied') {
    return (
      <div className="card text-center">
        <div className="text-4xl mb-4" aria-hidden>✗</div>
        <h1 className="text-2xl font-semibold text-ink-50 mb-3">Login request denied.</h1>
        <p className="text-reading text-ink-200 leading-relaxed">
          {isApp ? 'Return to Tukido to start again.' : 'Return to your terminal and restart the install when you’re ready.'}
        </p>
      </div>
    );
  }

  // ── State: session not found / expired ────────────────────────────
  if (sessionMissing || sessionInfo?.status === 'expired') {
    return (
      <div className="card text-center">
        <h1 className="text-2xl font-semibold text-ink-50 mb-3">This login request expired.</h1>
        <p className="text-ink-200 leading-relaxed mb-6">
          {isApp ? 'Return to Tukido to start again.' : sessionInfo?.status === 'expired'
            ? (isApp ? 'Return to Tukido to start again.' : 'Restart the install to get a fresh verification code.')
            : 'We couldn\'t find this login session. It may have expired or the verification code might be wrong.'}
        </p>
        {!isApp && <code className="block text-micro bg-ink-900 border border-ink-700 rounded p-3 font-mono text-ink-200 mb-4 overflow-x-auto">
          curl -fsSL https://core.implexa.ai/install.sh | bash
        </code>}
        {!isApp && <p className="text-secondary text-ink-400">
          Or visit <Link href="/install" className="text-action-accent hover:underline">/install</Link> for the full guide.
        </p>}
      </div>
    );
  }

  // ── State: error ──────────────────────────────────────────────────
  if (state === 'error') {
    return (
      <div className="card">
        <h1 className="text-xl font-semibold text-ink-50 mb-3">Couldn&apos;t complete approval.</h1>
        <p className="text-state-fail text-reading mb-4">{errorMsg}</p>
        {ownerSignInRequired && <form action="/auth/signout" method="post">
          <input type="hidden" name="desktopSignInCode" value={verificationCode} />
          <button type="submit" className="btn-primary w-full">Sign in again</button>
        </form>}
        {!ownerSignInRequired && <p className="text-ink-300 text-reading mb-4 ">
          If you just signed up, you may need to{' '}
          <Link href="/onboarding" className="text-action-accent hover:underline">finish onboarding</Link>{' '}
          first (create or join an organization). Then come back here and click Approve again.
        </p>}
        {!ownerSignInRequired && <button
          type="button"
          onClick={() => { setState('idle'); setErrorMsg(null); }}
          className="btn-outline w-full"
        >
          Try again
        </button>}
      </div>
    );
  }

  if (isApp) {
    const accountName = displayName.trim() || email;
    return (
      <div className="card space-y-4">
        <h1 className="text-xl font-semibold text-ink-50">Continue to Tukido</h1>
        <p className="text-reading text-ink-300">Connect this Mac to <strong className="text-ink-100">{email}</strong>.</p>
        <p className="text-reading text-ink-400">Confirm the code shown in Tukido matches <strong>{verificationCode}</strong>.</p>
        <button type="button" className="btn-primary w-full" disabled={state !== 'idle'} onClick={handleApprove}>
          {state === 'approving' ? 'Connecting…' : `Continue as ${accountName}`}
        </button>
        <form action="/auth/signout" method="post">
          <input type="hidden" name="desktopSignInCode" value={verificationCode} />
          <button type="submit" className="btn-outline w-full" disabled={state !== 'idle'}>Use a different account</button>
        </form>
        {inSystemBrowser && <button type="button" className="btn-outline w-full" disabled={state !== 'idle'}
          onClick={handleDeny}>Cancel</button>}
      </div>
    );
  }

  return (
    <div className="card">
      <h1 className="text-xl font-semibold text-ink-50 mb-2">Authorize CLI install</h1>
      <p className="text-reading text-ink-300 mb-5">
        Your terminal is asking permission to log in to Tukido as <strong className="text-ink-100">{email}</strong>.
      </p>

      <div className="rounded-lg border border-ink-700 bg-ink-900 px-4 py-5 mb-4 text-center">
        <p className="text-secondary uppercase tracking-wider text-ink-400 mb-2">Verification code</p>
        <p className="text-3xl font-mono font-bold tracking-widest text-action-accent select-all">
          {verificationCode}
        </p>
        <p className="text-reading text-ink-400 mt-3 ">
          Make sure this matches the code shown in your terminal. If they don&apos;t match, click Deny — something&apos;s wrong.
        </p>
      </div>

      <div className="flex gap-3 mb-4">
        <button
          type="button"
          onClick={handleApprove}
          disabled={state !== 'idle'}
          className="btn-primary flex-1 disabled:opacity-60 disabled:cursor-wait"
        >
          {state === 'approving' ? 'Approving…' : 'Approve'}
        </button>
        <button
          type="button"
          onClick={handleDeny}
          disabled={state !== 'idle'}
          className="btn-outline flex-1 disabled:opacity-60 disabled:cursor-wait"
        >
          {state === 'denying' ? 'Denying…' : 'Deny'}
        </button>
      </div>

      <p className="text-reading text-ink-400 ">
        Approving will mint a fresh API key on your account — visible in{' '}
        <Link href="/settings/api-keys" className="text-action-accent hover:underline">Settings → API keys</Link>{' '}
        as <em>&ldquo;Install ({new Date().toISOString().slice(0, 10)})&rdquo;</em>. You can revoke it any time.
      </p>
    </div>
  );
}
