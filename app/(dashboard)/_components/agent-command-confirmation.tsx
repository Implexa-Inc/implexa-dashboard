'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  commandApprovalAccountMatches, commandApprovalError, confirmAgentCommandApproval,
  readAgentCommandApproval, verifiedCommandSignInMessage, type CommandApproval,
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

export default function AgentCommandConfirmation({ accountId, onClose, onGranted, onAgentOnly, scopedOnly = false }: {
  accountId: string;
  onClose: () => void;
  onGranted: () => void;
  onAgentOnly?: () => void;
  scopedOnly?: boolean;
}) {
  const [allAgents, setAllAgents] = useState(true);
  const [account, setAccount] = useState<{ email?: string; approval: CommandApproval } | null>(null);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [readAttempt, setReadAttempt] = useState(0);
  const request = useRef<AbortController | null>(null);
  const accountWide = !scopedOnly && (!onAgentOnly || allAgents);

  // Fence both confirmation modes at teardown, before a delayed identity check can settle.
  useLayoutEffect(() => {
    setPending(false);
    setError('');
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [accountId, scopedOnly]);

  useEffect(() => {
    if (scopedOnly) return;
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
    return () => controller.abort();
  }, [accountId, readAttempt, scopedOnly]);

  async function confirmScoped() {
    if (!scopedOnly || !onAgentOnly || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setError('');
    try {
      await getCommandApprovalSession(accountId);
      if (!controller.signal.aborted) onAgentOnly();
    } catch {
      if (!controller.signal.aborted) setError('Check that Desktop and Dashboard are signed in to the same account.');
    } finally {
      if (request.current === controller) request.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  async function confirmAccountWide() {
    if (!accountWide || request.current || !account?.approval.available || account.approval.granted) return;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]);
    request.current = controller;
    setPending(true);
    setError('');
    try {
      const session = await getCommandApprovalSession(accountId);
      if (controller.signal.aborted) return;
      await confirmAgentCommandApproval(accountId, session.access_token, signal);
      if (!controller.signal.aborted) await getCommandApprovalSession(accountId);
      if (!controller.signal.aborted) onGranted();
    } catch (cause) {
      if (!controller.signal.aborted) setError(commandApprovalError(cause, 'Could not confirm command access. Try again.'));
    } finally {
      if (request.current === controller) request.current = null;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  return (
    <Modal open onClose={() => { if (!request.current) onClose(); }} title={onAgentOnly ? 'Allow command access' : 'Allow account-wide commands'}>
      {!scopedOnly && onAgentOnly && !account?.approval.granted && (
        <label className="flex items-start gap-2 text-ink-100">
          <input type="checkbox" className="mt-1" checked={allAgents} disabled={pending}
            onChange={event => setAllAgents(event.target.checked)} />
          Allow commands for all my Tukido agents
        </label>
      )}
      {accountWide ? <p className={onAgentOnly ? 'mt-2 text-ink-300' : 'text-ink-300'}>
        Confirming lets agents on {account?.email ? <strong>{account.email}</strong> : 'this Tukido account'} run the commands their work needs on linked computers.
        This applies to current and future agents. You can turn it off in Settings.
      </p> : <p className="mt-2 text-ink-300">Command access applies only to this agent’s runs until you revoke it.</p>}
      {(accountWide || scopedOnly) && error && <p className="mt-3 text-state-needs" role="alert">{error}</p>}
      {scopedOnly ? <div className="flex flex-wrap gap-3 mt-4">
        {/* The modal focuses its first non-close control. Enter must not grant by default. */}
        <button type="button" className="btn-outline" disabled={pending} onClick={onClose}>Cancel</button>
        <button type="button" className="btn btn-primary" disabled={pending || !onAgentOnly}
          onClick={() => void confirmScoped()}>Allow commands for this agent</button>
      </div> : !accountWide ? <button type="button" className="btn btn-primary mt-4" onClick={onAgentOnly}>Allow commands for this agent</button>
        : !account ? (error ? <button type="button" className="btn btn-primary mt-4" onClick={() => setReadAttempt(readAttempt + 1)}>Try again</button>
          : <p className="mt-3 text-secondary" role="status">Checking command access…</p>)
        : account.approval.granted ? <div className="mt-4">
          <p className="text-secondary text-ink-400">Already allowed for your account.</p>
          <button type="button" className="btn btn-primary mt-3" onClick={onGranted}>Done</button>
        </div>
        : account.approval.available ? (
          <button type="button" className="btn btn-primary mt-4" disabled={pending} onClick={() => void confirmAccountWide()}>
            {pending ? 'Confirming…' : 'Allow commands for all agents'}
          </button>
        ) : <p className="mt-3 text-state-needs" role="status">
          {account.approval.needsVerifiedSignIn ? verifiedCommandSignInMessage : 'Account-wide command access is unavailable.'}
        </p>}
    </Modal>
  );
}
