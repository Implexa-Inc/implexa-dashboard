'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  commandApprovalAccountMatches, commandApprovalError, commandApprovalErrorCode, confirmAgentCommandApproval,
  readAgentCommandApproval, startAgentCommandConfirmation, type CommandApproval,
} from '@/lib/agent-command-approval';
import { createClient } from '@/lib/supabase/client';
import { BackendError } from '@/lib/api';
import Modal from './modal';

export async function getCommandApprovalSession(accountId: string) {
  const { data: { session } } = await createClient().auth.getSession();
  if (!session || session.user.id !== accountId || !await commandApprovalAccountMatches(accountId)) {
    throw new BackendError('Account changed', 409, { code: 'command_approval_account_changed' });
  }
  return session;
}

export default function AgentCommandConfirmation({ accountId, onClose, onGranted, onAgentOnly }: {
  accountId: string;
  onClose: () => void;
  onGranted: () => void;
  onAgentOnly?: () => void;
}) {
  const [allAgents, setAllAgents] = useState(true);
  const [account, setAccount] = useState<{ email?: string; approval: CommandApproval } | null>(null);
  const [challenge, setChallenge] = useState<{ challengeId: string; expiresAt: string } | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [expired, setExpired] = useState(false);
  const [pending, setPending] = useState<'send' | 'verify' | null>(null);
  const [readAttempt, setReadAttempt] = useState(0);
  const request = useRef<AbortController | null>(null);
  const codeInput = useRef<HTMLInputElement | null>(null);
  const accountWide = !onAgentOnly || allAgents;

  useEffect(() => {
    const controller = new AbortController();
    setAccount(null);
    setError('');
    void getCommandApprovalSession(accountId).then(async session => {
      const approval = await readAgentCommandApproval(session.access_token, AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]));
      if (!controller.signal.aborted) {
        if (approval) setAccount({ email: session.user.email, approval });
        else setError('Could not check command access. Try again.');
      }
    }).catch(cause => {
      if (!controller.signal.aborted) setError(commandApprovalError(cause, 'Could not check command access. Try again.'));
    });
    return () => { controller.abort(); request.current?.abort(); };
  }, [accountId, readAttempt]);

  useEffect(() => {
    if (!challenge || !accountWide) return;
    const remaining = Date.parse(challenge.expiresAt) - Date.now();
    if (remaining <= 0) {
      setExpired(true);
      return;
    }
    const timer = window.setTimeout(() => setExpired(true), remaining);
    codeInput.current?.focus();
    return () => window.clearTimeout(timer);
  }, [challenge, accountWide]);

  async function act(operation: 'send' | 'verify') {
    if (!accountWide || request.current || !account?.approval.available) return;
    if (operation === 'verify' && (!challenge || expired || !/^[0-9]{8}$/.test(code))) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]);
    request.current = controller;
    setPending(operation);
    setError('');
    try {
      const session = await getCommandApprovalSession(accountId);
      if (controller.signal.aborted) return;
      if (operation === 'verify' && challenge) {
        await confirmAgentCommandApproval(accountId, challenge.challengeId, code, session.access_token, signal);
        if (!controller.signal.aborted) await getCommandApprovalSession(accountId);
        if (!controller.signal.aborted) onGranted();
      } else {
        const next = await startAgentCommandConfirmation(accountId, session.access_token, signal);
        if (!controller.signal.aborted) {
          setExpired(false);
          setChallenge(next);
          setCode('');
        }
      }
    } catch (cause) {
      if (controller.signal.aborted) return;
      const reason = commandApprovalErrorCode(cause);
      if (reason === 'command_confirmation_expired' || reason === 'command_confirmation_required') setExpired(true);
      setError(commandApprovalError(cause, operation === 'send'
        ? 'Could not send a confirmation code. Try again.' : 'Could not confirm command access. Try again.'));
    } finally {
      if (request.current === controller) request.current = null;
      if (!controller.signal.aborted) setPending(null);
    }
  }

  function close() {
    if (pending !== 'verify') onClose();
  }

  function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void act('verify');
  }

  return (
    <Modal open onClose={close} title={onAgentOnly ? 'Allow command access' : 'Allow account-wide commands'}>
      {onAgentOnly && !account?.approval.granted && (
        <label className="flex items-start gap-2 text-ink-100">
          <input type="checkbox" className="mt-1" checked={allAgents} disabled={!!pending}
            onChange={event => setAllAgents(event.target.checked)} />
          Allow commands for all my Tukido agents
        </label>
      )}
      {accountWide ? <p className={onAgentOnly ? 'mt-2 text-ink-300' : 'text-ink-300'}>
        Confirming lets agents on {account?.email ? <strong>{account.email}</strong> : 'this Tukido account'} run the commands their work needs on linked computers.
        This applies to current and future agents. You can turn it off in Settings.
      </p> : <p className="mt-2 text-ink-300">Command access applies only to this agent’s runs until you revoke it.</p>}
      {accountWide && error && <p className="mt-3 text-state-needs" role="alert">{error}</p>}
      {!accountWide ? <button type="button" className="btn btn-primary mt-4" onClick={onAgentOnly}>Allow commands for this agent</button>
        : !account ? (error ? <button type="button" className="btn btn-primary mt-4" onClick={() => setReadAttempt(readAttempt + 1)}>Try again</button>
        : <p className="mt-3 text-secondary" role="status">Checking command access…</p>)
        : account.approval.granted ? <div className="mt-4">
          <p className="text-secondary text-ink-400">Already allowed for your account.</p>
          <button type="button" className="btn btn-primary mt-3" onClick={onGranted}>Done</button>
        </div>
        : !account.approval.available ? <p className="mt-3 text-state-needs" role="status">Account-wide command access is unavailable. Your agent’s individual permissions are shown in Setup.</p>
        : !challenge || expired ? (
          <div className="mt-4" aria-busy={!!pending}>
            <p className="text-secondary text-ink-400">{expired ? 'The last code expired. Send a new one to continue.' : 'We’ll send a confirmation code to your verified email.'}</p>
            <button className="btn btn-primary mt-3" type="button" disabled={!!pending} onClick={() => void act('send')}>
              {pending ? 'Sending…' : expired ? 'Send a new code' : 'Send confirmation code'}
            </button>
          </div>
        ) : (
          <form className="mt-4" aria-busy={!!pending} onSubmit={confirm}>
            <label className="block text-ink-100" htmlFor="agent-command-confirmation-code">Confirmation code</label>
            <p className="text-secondary text-ink-400" id="agent-command-confirmation-hint">Enter the eight digits sent to your verified email.</p>
            <input id="agent-command-confirmation-code" ref={codeInput} type="text" value={code} onChange={event => setCode(event.target.value.replace(/\D/g, '').slice(0, 8))}
              required maxLength={8} inputMode="numeric" autoComplete="one-time-code" aria-describedby="agent-command-confirmation-hint"
              className="mt-1 block w-full rounded border border-ink-700 bg-ink-900 px-3 py-2 text-ink-50" disabled={pending === 'verify'} />
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button type="submit" className="btn btn-primary" disabled={!!pending || code.length !== 8}>{pending === 'verify' ? 'Confirming…' : 'Allow commands for all agents'}</button>
              <button type="button" className="text-secondary underline" disabled={!!pending} onClick={() => void act('send')}>{pending === 'send' ? 'Sending…' : 'Send a new code'}</button>
            </div>
          </form>
        )}
    </Modal>
  );
}
