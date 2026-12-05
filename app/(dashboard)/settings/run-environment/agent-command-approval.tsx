'use client';

import { useEffect, useRef, useState } from 'react';
import { commandApprovalAccountMatches, commandApprovalError, revokeAgentCommandApproval, verifiedCommandSignInMessage, type CommandApproval } from '@/lib/agent-command-approval';
import AgentCommandConfirmation, { getCommandApprovalSession } from '../../_components/agent-command-confirmation';

export default function AgentCommandApproval({ initialApproval, accountId, openForReview = false }: {
  initialApproval: CommandApproval | null;
  accountId: string;
  openForReview?: boolean;
}) {
  const [approval, setApproval] = useState(initialApproval);
  const [saving, setSaving] = useState(false);
  const revokeInFlight = useRef(false);
  const [confirming, setConfirming] = useState(false);
  const [message, setMessage] = useState('');
  const reviewedFromSetup = useRef(false);
  const [accountMatches, setAccountMatches] = useState<boolean | null>(null);
  useEffect(() => {
    let current = true;
    const check = () => void commandApprovalAccountMatches(accountId)
      .then(matches => { if (current) setAccountMatches(matches); })
      .catch(() => { if (current) setAccountMatches(false); });
    check();
    window.addEventListener('focus', check);
    return () => { current = false; window.removeEventListener('focus', check); };
  }, [accountId]);

  useEffect(() => {
    if (!openForReview || reviewedFromSetup.current || accountMatches !== true
      || !approval?.available || approval.granted) return;
    reviewedFromSetup.current = true;
    setConfirming(true);
  }, [openForReview, accountMatches, approval]);

  async function revokeApproval() {
    if (!approval?.granted || revokeInFlight.current || accountMatches !== true) return;
    revokeInFlight.current = true;
    setSaving(true);
    setMessage('');
    try {
      const session = await getCommandApprovalSession(accountId);
      await revokeAgentCommandApproval(accountId, session.access_token);
      setApproval({ ...approval, granted: false, needsConfirmation: false });
      setMessage('Account-wide command access is off.');
    } catch (cause) {
      setMessage(commandApprovalError(cause, 'Could not turn off command access. Try again.'));
    } finally {
      revokeInFlight.current = false;
      setSaving(false);
    }
  }

  return (
    <section id="agent-commands" aria-labelledby="agent-command-title" className="card mb-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="agent-command-title" className="font-medium text-ink-50">Run commands on your computer</h2>
          <p className="mt-1 text-ink-400">
            You can allow agents on your account to run commands on your linked computers when their work requires them.
            Manage individual approvals in Agent Setup.
          </p>
        </div>
        {accountMatches === false ? <p role="status" className="text-state-needs">Use the same Tukido account in Desktop and Dashboard, or open Settings in your browser.</p>
          : approval === null ? <p role="status" className="text-state-needs">Could not check command access. Refresh to try again.</p>
          : approval.granted ? <button className="btn btn-sm btn-secondary" type="button" disabled={saving || accountMatches !== true} onClick={revokeApproval}>
            {saving ? 'Turning off…' : 'Turn off for my account'}
          </button>
          : approval.available ? <button className="btn btn-sm btn-secondary" type="button" disabled={accountMatches !== true}
            onClick={() => { setMessage(''); setConfirming(true); }}>
            {approval.needsConfirmation ? 'Confirm command access again' : 'Allow commands for my agents'}
          </button>
          : <p role="status" className="text-state-needs">{approval.needsVerifiedSignIn
            ? verifiedCommandSignInMessage : 'Account-wide command access is unavailable.'}</p>}
      </div>
      {approval?.needsConfirmation && <p className="mt-2 text-secondary text-ink-400" role="status">Your earlier approval is paused. Confirm once to use it for future runs.</p>}
      <p role="status" className="text-secondary mt-2">{message}</p>
      {confirming && <AgentCommandConfirmation accountId={accountId} onClose={() => setConfirming(false)} onGranted={() => {
        setApproval({ granted: true, available: true, needsConfirmation: false });
        setConfirming(false);
        setMessage('Account-wide command access is on.');
      }} />}
    </section>
  );
}
