'use client';

/**
 * <RunActions /> — the ONE action surface for a held run, replacing the old pile
 * of ~10 controls (Approve & finish, continue-in-Claude, Open-Routines, Mark as
 * done, the always-open changes box, Hide-from-alerts, Dismiss-approval, the
 * explainer banner). The founder counted them and asked for the bare minimum.
 *
 * Three intents, three controls:
 *   • PRIMARY (context-aware): the agent has a deferred ship step (post/publish/
 *     render) → "Approve & finish" (queues a kind='continue' so the drainer ships
 *     it hands-off). No ship step (a draft you use yourself) → "Mark as done"
 *     (just closes it, no run). A needs-input run → the changes box IS the primary
 *     ("Send & continue"), since there's nothing to approve.
 *   • SECONDARY: "Request changes" → reveals the note + attach inline (only when
 *     asked for), then Continue & re-run (kind='continue' with the note).
 *   • QUIET: "Dismiss" (close without acting) + a "⋯ More" disclosure for the
 *     power-user escape hatches (continue live in Claude, open the routine).
 *
 * All API calls are the SAME ones the old components used — this is consolidation,
 * not new behavior: approve = run-requests{kind:continue}; mark done / dismiss =
 * /runs/:id/review{approved|dismissed}; changes = run-requests{kind:continue,note}.
 */

import {WORK_RUNNING_HREF} from '@/lib/navigation';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { callBackend } from '@/lib/api';
import { runRequestRefusalCopy, classifyRunRequestRefusal, type RunRequestRefusal } from '@/lib/run-request-refusal';
import ReviewContinuationRecovery from './review-continuation-recovery';
import { AttachFiles, composeNoteWithFiles, useRunAttachments } from './run-attachments';
import { deriveHeldRunPrimaryAction } from '@/lib/held-run-action';
import { useSetupRequiredGate } from './setup-required-gate';
import type { RunStep } from '@/lib/run-state';
import type { ReviewAmendmentTarget } from '@/lib/review-amendment-target';
import { confirmedAgentRevisionRequestId, confirmedRunRequestId } from '@/lib/run-request-receipt';
import { localInputBridge, localInputRecoveryMessage, verifyContinuationSource } from '@/lib/continuation-local-input';

import {useTukidoChatDraft} from './tukido-chat-context';

const CLAUDE_CODE_MAX = 13000;

export default function RunActions({
  runId,
  agentName,
  reviewStatus,
  holdKind,
  hasShipStep,
  stepsState,
  claudeTaskId,
  skillSlug,
  approvalRecovery = false,
  nonPaidApprovalVerified = false,
  reviewAmendment = null,
  workflowVersionId = null,
  inChat = false,
}: {
  runId: string;
  agentName: string;
  /** 'pending' = approve-ready hold · 'needs_input' = blocked on a question. */
  reviewStatus: 'pending' | 'needs_input';
  /** Persisted backend contract for what this hold authorizes; absent for legacy runs. */
  holdKind?: 'approval_before_action' | 'review_delivered_result' | 'needs_input' | null;
  /** Approving triggers a consequential step (post/publish/render) vs deliver-only. */
  hasShipStep: boolean;
  /** Canonical checklist. Any pending/running step means approval resumes agent work. */
  stepsState?: RunStep[] | null;
  claudeTaskId?: string | null;
  /** The agent's slug — enables the "also edit the agent for future runs" opt-in
   *  on the changes box (a permanent revise alongside the one-off continue). */
  skillSlug?: string | null;
  /** Historical brokered approval hold; requests the server-owned no-redo continuation. */
  approvalRecovery?: boolean;
  /** Backend proved that this approval_before_action has no paid-action authority. */
  nonPaidApprovalVerified?: boolean;
  /** The run's FROZEN workflow version — where setup for a continuation must point. */
  workflowVersionId?: string | null;
  /** Exact owner-scoped original Review, resolved on the server from this child. */
  reviewAmendment?: ReviewAmendmentTarget;
  inChat?: boolean;
}) {
  const router = useRouter();
  const supabase = createClient();
  // MACHINE-CAPABILITY ADMISSION (backend 0346): every continuation here creates
  // a run request, so every one can be refused with the typed setup_required
  // card. The gate turns that into the modal (Recheck retries the same action
  // once); it is never an error sentence and never followed by navigation.
  const setupGate = useSetupRequiredGate({ slug: skillSlug || null, workflowVersionId });
  const needsInput = reviewStatus === 'needs_input';
  const primaryAction = deriveHeldRunPrimaryAction({
    reviewStatus,
    holdKind,
    stepsState,
    hasDeferredWorkSignal: hasShipStep,
  });
  const resumesWork = primaryAction === 'continue' || primaryAction === 'approve_finish';
  // Opt-in: bake the requested change into the agent (kind='revise') so it holds
  // for every future run, not just this re-run. Default off.
  const [editAgent, setEditAgent] = useState(false);

  // needs-input runs open the changes box by default (it IS the action); a normal
  // approve-ready hold keeps it collapsed behind "Request changes".
  const [showChanges, setShowChanges] = useState(needsInput);
  const [showMore, setShowMore] = useState(false);
  const [confirmDismiss, setConfirmDismiss] = useState(false);
  const [busy, setBusy] = useState<null | string>(null);
  const [replyQueued, setReplyQueued] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // A Review Room revision that could not be queued is a STATE with an action,
  // not an error string. Keeping the typed refusal is what lets the recovery
  // panel offer "restart Codex, then retry" instead of a dead end.
  const [refusal, setRefusal] = useState<RunRequestRefusal | null>(null);
  const [note, setNote] = useTukidoChatDraft(`held:${runId}:${workflowVersionId ?? ''}`);
  const [localRecovery, setLocalRecovery] = useState<'checking' | 'required' | 'verified' | 'ready' | 'unavailable'>(
    needsInput ? 'checking' : 'unavailable',
  );
  const [localRecoveryLabel, setLocalRecoveryLabel] = useState('original local file');
  const [verificationPercent, setVerificationPercent] = useState<number | null>(null);
  const localRecoveryGeneration = useRef(0);
  const { files, canAttach, canAttachFolder, attachFile, attachFolder, removeFile, error: attachError } = useRunAttachments();

  useEffect(() => {
    if (!needsInput || reviewAmendment) return;
    let live = true;
    const bridge = localInputBridge();
    if (!bridge?.localInputReauthorizationState) { setLocalRecovery('unavailable'); return; }
    const refreshLocalRecovery = () => {
      if (!live || document.visibilityState === 'hidden') return;
      const observedGeneration = ++localRecoveryGeneration.current;
      bridge.localInputReauthorizationState!(runId).then((result) => {
        if (!live || observedGeneration !== localRecoveryGeneration.current) return;
        if (result.ok && result.applicable && result.required) {
          setLocalRecoveryLabel(result.label || 'original local file'); setLocalRecovery('required');
        } else if (result.ok && result.applicable) {
          setLocalRecovery((current) => current === 'verified' ? 'verified' : 'ready');
        }
        else setLocalRecovery('unavailable');
      }).catch(() => {
        if (live && observedGeneration === localRecoveryGeneration.current) setLocalRecovery('unavailable');
      });
    };
    refreshLocalRecovery();
    window.addEventListener('focus', refreshLocalRecovery);
    document.addEventListener('visibilitychange', refreshLocalRecovery);
    return () => {
      live = false;
      localRecoveryGeneration.current += 1;
      window.removeEventListener('focus', refreshLocalRecovery);
      document.removeEventListener('visibilitychange', refreshLocalRecovery);
    };
  }, [needsInput, runId, reviewAmendment]);

  async function jwt() {
    const { data: { session } } = await supabase.auth.getSession();
    return session?.access_token;
  }

  // PRIMARY for a ship agent: approve + let the drainer finish/ship hands-off.
  async function approveFinish() {
    if (busy) return;
    setBusy('approve'); setErr(null);
    try {
      const gated = await setupGate.guard(async ({ machineId }) => callBackend('/api/v2/me/run-requests', {
        jwt: await jwt(), method: 'POST',
        body: {
          kind: 'continue', runId, source: 'dashboard',
          ...(approvalRecovery ? { approvalRecovery: true } : {}),
          ...(machineId ? { executionMachineId: machineId } : {}),
        },
      }), () => {
        // Land the user on Active Agents so they SEE the new task spin up (parity
        // with Run-now) instead of a static "done" line they have to interpret.
        router.push(WORK_RUNNING_HREF); router.refresh();
      });
      if (!gated.ok) { setBusy(null); return; }
    } catch {
      setErr('Could not approve. Try again.');
      setBusy(null);
    }
  }

  // PRIMARY for a deliver-only agent (or "Mark done" in More): just close it.
  async function markDone() {
    if (busy) return;
    setBusy('done'); setErr(null);
    try {
      await callBackend(`/api/v2/runs/${encodeURIComponent(runId)}/review`, {
        jwt: await jwt(), method: 'POST', body: { status: 'approved' },
      });
      router.push('/work'); router.refresh();
    } catch {
      setErr('Could not close it. Try again.'); setBusy(null);
    }
  }

  // SECONDARY: continue with the user's changes / missing inputs.
  async function continueWithChanges() {
    const composed = composeNoteWithFiles(note, files);
    if (busy || (!note.trim() && files.length === 0)) return;
    setBusy('changes'); setErr(null); setRefusal(null);
    try {
      const source = await verifyContinuationSource(runId);
      if (!source.ok) {
        if (!source.canceled) setErr(localInputRecoveryMessage(source.error));
        setBusy(null); return;
      }
      const gated = await setupGate.guard(async ({ machineId }) => callBackend('/api/v2/me/run-requests', {
        jwt: await jwt(), method: 'POST',
        body: { kind: 'continue', runId, note: composed, source: 'dashboard', ...(machineId ? { executionMachineId: machineId } : {}) },
      }), async (result) => {
        if (inChat && !confirmedRunRequestId(result)) throw new Error('The continuation could not be confirmed.');
        // Opt-in: also bake the change into the agent (kind='revise') so future runs
        // do it too, not just this re-run. Best-effort — the continue is already
        // queued, so a revise hiccup never loses the re-run.
        if (editAgent && skillSlug && note.trim()) {
          try {
            const response = await fetch('/api/agents/revise', {
              method: 'POST', headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ slug: skillSlug, note: note.trim() }),
            });
            const body = await response.json().catch(() => null);
            if (!confirmedAgentRevisionRequestId(response.ok, body)) {
              setErr('The continuation was queued, but the permanent agent edit was not confirmed. Retry that part from Edit Agent.');
              setBusy(null);
              return;
            }
          } catch {
            setErr('The continuation was queued, but the permanent agent edit was not confirmed. Retry that part from Edit Agent.');
            setBusy(null);
            return;
          }
        }
        setNote('');
        if (inChat) { setReplyQueued(true); return; }
        // Land on Active Agents so the new run's loader is visible (parity with Run).
        router.push(WORK_RUNNING_HREF); router.refresh();
      });
      // The note stays exactly as typed behind the setup modal.
      if (!gated.ok) { setBusy(null); return; }
    } catch (error) {
      const classified = classifyRunRequestRefusal(error);
      // Hand a recoverable refusal to the panel, which owns both the copy and
      // the action. The note stays in state untouched — a refusal must never
      // cost the user their feedback.
      if (classified?.recoverable) { setRefusal(classified); setErr(null); setBusy(null); return; }
      setErr(runRequestRefusalCopy(error, 'Could not queue the changes. Try again.')); setBusy(null);
    }
  }

  async function reconnectAndContinue() {
    if (busy) return;
    const bridge = localInputBridge();
    if (!bridge?.reauthorizeRunInputs) return;
    setBusy('reconnect'); setErr(null); setRefusal(null); setVerificationPercent(null);
    localRecoveryGeneration.current += 1;
    const unsubscribe = bridge.onRunInputProgress?.((progress) => {
      const read = Number(progress.bytesRead || 0); const total = Number(progress.totalBytes || 0);
      if (total > 0) setVerificationPercent(Math.min(100, Math.floor((read / total) * 100)));
    });
    try {
      if (localRecovery !== 'verified') {
        const recovered = await bridge.reauthorizeRunInputs(runId);
        if (!recovered.ok) {
          if (!recovered.canceled) setErr(localInputRecoveryMessage(recovered.error));
          setBusy(null); return;
        }
        // A transient queue refusal must not make an 8GB source hash again.
        // The exact authority now lives in Desktop memory until app exit.
        localRecoveryGeneration.current += 1;
        setLocalRecovery('verified');
      }
      const gated = await setupGate.guard(async ({ machineId }) => callBackend('/api/v2/me/run-requests', {
        jwt: await jwt(), method: 'POST',
        body: {
          kind: 'continue', runId, source: 'dashboard',
          note: 'The original typed local input has been reauthorized on Desktop. Preserve every completed step and the approved plan; continue from the first pending step.',
          ...(machineId ? { executionMachineId: machineId } : {}),
        },
      }), (result) => {
        if (inChat) {
          if (!confirmedRunRequestId(result)) throw new Error('The continuation could not be confirmed.');
          setReplyQueued(true);
          return;
        }
        router.push(WORK_RUNNING_HREF); router.refresh();
      });
      // The verified local input stays verified; the setup modal owns the retry.
      if (!gated.ok) { setBusy(null); return; }
    } catch (error) {
      const classified = classifyRunRequestRefusal(error);
      if (classified?.recoverable) setRefusal(classified);
      else setErr('The file was verified, but the continuation could not be queued. Try again.');
      setBusy(null);
    } finally { unsubscribe?.(); }
  }

  // QUIET: dismiss — close without acting (the gated step won't run).
  async function dismiss() {
    setBusy('dismiss'); setErr(null);
    try {
      await callBackend(`/api/v2/runs/${encodeURIComponent(runId)}/review`, {
        jwt: await jwt(), method: 'POST', body: { status: 'dismissed' },
      });
      router.push('/work'); router.refresh();
    } catch {
      setErr('Could not dismiss. Try again.'); setBusy(null);
    }
  }

  function continueInClaude() {
    const prompt =
      `Continue my Implexa agent "${agentName}". Its latest run (${runId}) produced a deliverable I've approved. ` +
      `Pick up where it paused at the human-approval gate: execute only the steps held behind my approval (e.g. publish/ship the approved option), don't redo the whole job.`;
    window.location.href = `claude://code/new?q=${encodeURIComponent(prompt.slice(0, CLAUDE_CODE_MAX))}`;
  }

  // A paid-action hold must display and authorize the immutable provider batch.
  // This component has neither the manifest nor that authority, so even an
  // accidental future caller fails closed instead of restoring generic Continue.
  if (holdKind === 'approval_before_action' && !nonPaidApprovalVerified) {
    return (
      <section className="rounded-lg border border-amber-500/30 bg-ink-950/40 p-4">
        <p className="text-reading text-ink-200">Review the exact paid provider batch before continuing.</p>
        <a href={`/runs/${encodeURIComponent(runId)}`} className="btn-primary mt-3 inline-flex px-4 py-2 text-secondary">
          Review exact paid batch
        </a>
      </section>
    );
  }

  const cutPlanApproval = nonPaidApprovalVerified
    && stepsState?.some((step) => /\bcut[- ]plan\b/i.test(step.label || ''));
  const primaryLabel = primaryAction === 'answer'
    ? 'Answer & continue'
    : cutPlanApproval
      ? 'Approve cut plan'
    : primaryAction === 'continue'
      ? 'Continue the work'
      : primaryAction === 'approve_finish'
        ? 'Approve & finish'
        : 'Mark as done';

  if (reviewAmendment) {
    return (
      <section className="rounded-lg border border-amber-500/30 bg-ink-950/40 p-4">
        <p className="text-reading text-ink-200">{reviewAmendment.state === 'ready'
          ? 'This revision uses frozen Review Room feedback.'
          : 'The continuation route could not be verified.'}</p>
        {reviewAmendment.state === 'ready' ? (
          <>
            <p className="mt-1 text-reading text-ink-400">
              To answer its question or change a correction, open the original Review Room and choose
              “Add more feedback”. Earlier feedback stays in the history; review the remaining changes before sending a new revision.
              Opening Review Room does not start a run.
            </p>
            <a href={reviewAmendment.href} className="btn-success mt-3 inline-flex px-4 py-2 text-secondary">
              Update feedback in Review Room
            </a>
          </>
        ) : (
          <>
            <p className="mt-1 text-secondary text-ink-400">The original Review Room could not be verified. No continuation will be sent from here.</p>
            <button type="button" onClick={() => router.refresh()} className="btn-outline mt-3 px-4 py-2 text-ui">
              Reload run details
            </button>
          </>
        )}
      </section>
    );
  }

  if (replyQueued) return <div role="status" className="space-y-2">
    <p>Your input was sent. The continuation is queued.</p>
    <a href={WORK_RUNNING_HREF} className="underline">Follow in Work</a>
  </div>;

  return (
    <section className={inChat ? 'space-y-2' : 'rounded-lg border border-ink-800 bg-ink-950/40 p-4'}>
      {setupGate.modal}
      {/* One-line context, not a paragraph. */}
      {!inChat && <p className="text-reading text-ink-200">
        {needsInput
          ? <>This run <span className="text-ink-50 font-medium">needs your input</span> to finish.</>
          : resumesWork
            ? <>Ready for your approval. <span className="text-ink-400">Continuing resumes the remaining work hands-off — nothing happens until you do.</span></>
            : <>Ready. <span className="text-ink-400">Use it as you like, then mark it done.</span></>}
      </p>}

      {/* Actions row */}
      <div className="mt-3 flex items-center gap-3 flex-wrap">
        {/* PRIMARY */}
        {needsInput ? !inChat && (
          // needs-input: the changes box below is the action; the primary lives there.
          <span className="text-secondary text-ink-500">
            {localRecovery === 'required' || localRecovery === 'verified'
              ? 'Reconnect the original input below ↓' : 'Add what it needs below ↓'}
          </span>
        ) : resumesWork ? (
          <button type="button" onClick={approveFinish} disabled={!!busy}
            className="btn-success text-ui px-4 py-2 disabled:opacity-60">
            {busy === 'approve' ? 'Approving…' : primaryLabel}
          </button>
        ) : (
          <button type="button" onClick={markDone} disabled={!!busy}
            className="btn-success text-ui px-4 py-2 disabled:opacity-60">
            {busy === 'done' ? 'Closing…' : primaryLabel}
          </button>
        )}

        {/* SECONDARY: request changes (hidden until asked, and not needed when the
            changes box is already the primary for needs-input). */}
        {!needsInput && (
          <button type="button" onClick={() => setShowChanges((v) => !v)} disabled={!!busy}
            className="btn-outline text-ui px-3.5 py-2 disabled:opacity-60">
            {showChanges ? 'Hide changes' : 'Request changes'}
          </button>
        )}

        {/* QUIET: dismiss + more */}
        <span className="ml-auto inline-flex items-center gap-4 text-secondary">
          {confirmDismiss ? (
            <span className="inline-flex items-center gap-2 text-ink-400">
              {resumesWork ? "Dismiss without finishing?" : 'Dismiss this?'}
              <button type="button" onClick={dismiss} disabled={!!busy}
                className="font-medium text-state-fail hover:underline disabled:opacity-50">
                {busy === 'dismiss' ? 'Dismissing…' : 'Yes'}
              </button>
              <button type="button" onClick={() => setConfirmDismiss(false)} className="text-ink-500 hover:text-ink-300">No</button>
            </span>
          ) : (
            <button type="button" onClick={() => setConfirmDismiss(true)} disabled={!!busy}
              className="text-ink-500 hover:text-ink-200 transition-colors">
              Dismiss
            </button>
          )}
          <button type="button" onClick={() => setShowMore((v) => !v)}
            className="text-ink-500 hover:text-ink-200 transition-colors" aria-label="More options">⋯</button>
        </span>
      </div>

      {needsInput && localRecovery === 'checking' && (
        <p className="mt-3 text-secondary text-ink-500">Checking the original local input…</p>
      )}
      {needsInput && (localRecovery === 'required' || localRecovery === 'verified') && (
        <div className="mt-3 rounded-md border border-amber-700/50 bg-amber-950/20 p-3">
          <p className="text-reading text-ink-100">Reconnect the original file to continue from the approved plan.</p>
          <p className="mt-1 text-secondary text-ink-400">Tukido verifies the exact bytes locally. It does not upload or copy the source.</p>
          <button type="button" onClick={reconnectAndContinue} disabled={!!busy}
            className="btn-success mt-3 text-ui px-4 py-2 disabled:opacity-50">
            {busy === 'reconnect'
              ? localRecovery === 'verified' ? 'Continuing…'
                : `Verifying${verificationPercent === null ? '…' : `… ${verificationPercent}%`}`
              : localRecovery === 'verified' ? 'Continue from approved plan'
                : `Reconnect ${localRecoveryLabel} & continue`}
          </button>
        </div>
      )}

      {/* CHANGES box (revealed). A missing broker authority owns the primary
          surface; generic attachments cannot restore a typed local binding. */}
      {showChanges && localRecovery !== 'checking' && localRecovery !== 'required' && localRecovery !== 'verified' && (
        <div className="mt-3">
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            autoFocus={!inChat}
            aria-label={inChat ? 'Reply to this run' : undefined}
            placeholder={inChat ? 'Write a reply…' : needsInput ? 'Answer its question or add the missing inputs…' : 'What should it change? (e.g. punch up the hook)'}
            className="w-full bg-ink-900 border border-ink-700 rounded-md text-ui px-3 py-2 text-ink-100 placeholder:text-ink-500 focus:border-brand-500/60 focus:outline-none resize-y"
          />
          <AttachFiles files={files} canAttach={canAttach} canAttachFolder={canAttachFolder}
            onAttach={attachFile} onAttachFolder={attachFolder} onRemove={removeFile} error={attachError}
            hint="A screenshot, the captured footage, a doc — the run reads it as input." />
          {/* Permanent-edit opt-in: by default this re-runs THIS run with the change;
              check to also bake it into the agent so every future run does it. */}
          {skillSlug && note.trim() && (
            <label className="mt-2.5 flex items-start gap-2.5 cursor-pointer">
              <input type="checkbox" checked={editAgent} onChange={(e) => setEditAgent(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-brand-500 cursor-pointer" />
              <span className="text-secondary text-ink-200 leading-snug">
                Also apply this to <span className="font-medium text-ink-50">future runs</span> — edit the agent so it does this every time
              </span>
            </label>
          )}
          <div className="mt-2">
            <button type="button" onClick={continueWithChanges}
              disabled={!!busy || (!note.trim() && files.length === 0)}
              className="btn-success text-ui px-4 py-2 disabled:opacity-50">
              {busy === 'changes' ? 'Queuing…' : (needsInput ? 'Send & continue' : 'Continue & re-run')}
            </button>
          </div>
        </div>
      )}

      {/* MORE (power-user escape hatches) */}
      {showMore && (
        <div className="mt-3 pt-3 border-t border-ink-800 flex flex-col gap-2 text-secondary">
          <button type="button" onClick={continueInClaude} className="text-action-accent hover:underline text-left w-fit">
            Continue live in Claude ↗
          </button>
          {claudeTaskId && (
            <a href={`claude://claude.ai/claude-code-desktop/scheduled/${encodeURIComponent(claudeTaskId)}`}
              className="text-action-accent hover:underline w-fit">Open the routine in Claude ↗</a>
          )}
          {resumesWork && (
            <button type="button" onClick={markDone} disabled={!!busy} className="text-ink-400 hover:text-ink-200 text-left w-fit">
              Mark done without finishing (I&apos;ll use it myself)
            </button>
          )}
        </div>
      )}

      {err && <p className="mt-2 text-secondary text-state-fail">{err}</p>}
      {refusal?.recoverable && refusal.requestId && (
        <ReviewContinuationRecovery
          requestId={refusal.requestId}
          refusal={refusal}
          note={composeNoteWithFiles(note, files)}
        />
      )}
    </section>
  );
}
