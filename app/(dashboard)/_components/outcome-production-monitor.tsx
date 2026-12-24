'use client';

import { productionStartMessage } from './implexa-judge-policy';

/**
 * The production monitor: ONE parent, first — its state, budget, progress,
 * and blockers — with child activity expandable underneath and exactly one
 * stop control.
 *
 * The parent is the accountable unit (spec: "One parent production/Work item
 * owns plan, budget, status, artifacts, receipts, review, cancellation, and
 * final outcome"), so the page never leads with child runs, never renders an
 * "AI team" tableau, and never offers per-child stop buttons — stopping is a
 * parent decision that the backend propagates to every child grant.
 *
 * All figures are the backend's verbatim. While a production is unsettled the
 * monitor re-reads the backend projection while its worker reconciles progress.
 * The browser never derives or writes a child state itself.
 */

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import Modal from './modal';
import { ChatPageAction } from './tukido-chat-context';
import { PRODUCTION_REVIEW_NOTICE, productionHold, shouldPollProduction, startOutcomePlan, type Production } from '@/lib/outcome-production';
import type { FinalDeliverable, ProductionDocumentChoice, SavedOutcomePlan } from '@/lib/outcome-production-detail';
import VerifiedArtifacts, { type VerifiedArtifact } from './verified-artifacts';

/**
 * How often an unsettled production re-reads itself.
 *
 * Without this the page is a snapshot from load: the parent keeps saying
 * "Running · $19.00 spent · 1 of 2 steps" while children finish and real money
 * moves, and a user watching it would reasonably conclude the work is stuck.
 * router.refresh() re-runs the server component, so the JWT stays server-side
 * and there is no second client read path to keep honest.
 */
const REFRESH_MS = 10_000;

const STATE_LABELS: Record<string, string> = {
  planning: 'Planning',
  ready: 'Ready',
  running: 'Running',
  cancelled: 'Stopped',
  succeeded: 'Completed',
  partial: 'Partially delivered',
  failed: 'Failed',
};

function stateBadgeClass(state: string): string {
  if (state === 'running') return 'bg-brand-500/15 text-action-accent border-brand-500/30';
  if (state === 'planning' || state === 'ready') return 'bg-brand-500/15 text-action-accent border-brand-500/30';
  if (state === 'succeeded') return 'bg-emerald-500/15 text-state-ok border-emerald-500/30';
  if (state === 'failed' || state === 'partial') return 'bg-amber-500/15 text-state-needs border-amber-500/30';
  return 'bg-ink-800 text-ink-300 border-ink-700';
}

export default function OutcomeProductionMonitor({
  production,
  finalDeliverable = null,
  receiptFileIds,
  lateVideoRunId,
  savedPlan,
  documentChoice,
  /**
   * The flat child list. The canonical Production page renders a full section
   * per agent instead, and two renderings of the same children — one detailed,
   * one a bare state word — is exactly the ambiguity this work removes. So the
   * page turns this off; every other caller keeps the summary.
   */
  showChildActivity = true,
}: {
  production: Production;
  finalDeliverable?: FinalDeliverable | null;
  receiptFileIds?: string[];
  lateVideoRunId?: string;
  savedPlan?: SavedOutcomePlan;
  documentChoice?: ProductionDocumentChoice;
  showChildActivity?: boolean;
}) {
  const router = useRouter();
  const finalFiles = finalDeliverable ? [finalDeliverable, ...(finalDeliverable.otherOutputs ?? [])] : [];
  const openable: VerifiedArtifact[] = finalFiles.flatMap(file => file.relativePath && file.validatedPath ? [{
    artifactId: file.id,
    artifactRunId: file.runId,
    relativePath: file.relativePath,
    validatedPath: file.validatedPath,
    role: file.role,
    sizeBytes: file.sizeBytes,
    production: {
      digest: file.digest,
      outsideReceipt: !!receiptFileIds && (!file.id || !receiptFileIds.includes(file.id)),
    },
  }] : []);
  const [confirmStop, setConfirmStop] = useState(false);
  const [stopping, setStopping] = useState(false);
  const startInFlight=useRef(false);
  const [starting,setStarting]=useState(false);
  const [startError,setStartError]=useState<React.ReactNode>(null);
  const [stopError, setStopError] = useState<string | null>(null);
  const choiceInFlight = useRef(false);
  const [selectedDocumentId, setSelectedDocumentId] = useState('');
  const [savingChoice, setSavingChoice] = useState(false);
  const [choiceRecorded, setChoiceRecorded] = useState(false);
  const [choiceError, setChoiceError] = useState<string | null>(null);
  const selectedDocument = documentChoice?.options.find((option) => option.artifactId === selectedDocumentId);

  async function useDocument() {
    if (!documentChoice || !selectedDocument || choiceInFlight.current || choiceRecorded) return;
    choiceInFlight.current = true;
    setSavingChoice(true);
    setChoiceError(null);
    try {
      const response = await fetch('/api/outcome-productions', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'choose_document', productionId: production.id, runId: documentChoice.runId,
          artifactId: selectedDocument.artifactId, sha256: selectedDocument.sha256,
        }),
      });
      const result = await response.json();
      if (!response.ok || result?.ok !== true || result.documentChoiceRecorded !== true) {
        setChoiceError(response.status === 409 ? 'This choice changed or expired. Refresh to see the current options.'
          : 'Couldn’t confirm the choice. You can retry with the same file.');
        return;
      }
      setChoiceRecorded(true);
      router.refresh();
    } catch { setChoiceError('Couldn’t confirm the choice. You can retry with the same file.'); }
    finally { choiceInFlight.current = false; setSavingChoice(false); }
  }


  const poll = shouldPollProduction(production);
  useEffect(() => {
    if (!poll) return undefined;
    const timer = setInterval(() => router.refresh(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [poll, router]);

  async function stopProduction() {
    setStopping(true);
    setStopError(null);
    try {
      const res = await fetch('/api/outcome-productions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'cancel', productionId: production.id }),
      });
      const body = await res.json().catch(() => null);
      if (res.ok && body && body.ok === true) {
        setConfirmStop(false);
        router.refresh();
      } else {
        setStopError('We couldn’t confirm the stop. Refresh to see the production’s actual state.');
      }
    } catch {
      setStopError('We couldn’t confirm the stop. Refresh to see the production’s actual state.');
    } finally {
      setStopping(false);
    }
  }

  async function startSavedPlan() {
    if (startInFlight.current || production.state!=='ready' || !production.planDigest
      || !savedPlan || savedPlan.missingInputs.length || !production.canCancel) return;
    startInFlight.current=true;setStarting(true);setStartError(null);
    try {
      const result=await startOutcomePlan(production.id,production.planDigest);
      if (result.confirmed) router.refresh();
      else if (result.stale) {setStartError('The saved plan changed. Refresh to see the current plan.');router.refresh();}
      else setStartError(result.refusal||'Couldn’t confirm the start. You can retry this saved plan.');
    } catch (error) {setStartError(productionStartMessage(error, 'Couldn’t confirm the start. You can retry this saved plan.'));}
    finally {startInFlight.current=false;setStarting(false);}
  }

  const { budget, progress } = production;
  const terminalWithIncompleteOutcome = production.settled && production.state !== 'succeeded';
  const hold = productionHold(production);
  const judging = hold && hold.reasonCode.startsWith('work_judge_');
  const holdLabel = hold?.label ?? 'Needs you';
  const blockerHeading = lateVideoRunId ? 'Original production status' : production.settled ? 'Production error'
    : holdLabel === 'Needs you' ? 'Waiting on you' : holdLabel;
  const needsAttention = Boolean(hold || (documentChoice && !choiceRecorded));
  const holdAction = judging && hold.runId
    ? { label: 'Open step in Work', href: `/runs/${encodeURIComponent(hold.runId)}` }
    : hold?.agentSlug && (hold.reasonCode === 'work_training_required'
    ? { label: 'Open Coach', href: `/training/${encodeURIComponent(hold.agentSlug)}` }
    : ['work_agent_setup_required', 'work_agent_version_changed'].includes(hold.reasonCode)
      ? { label: 'Open Setup', href: `/workflows/${encodeURIComponent(hold.agentSlug)}?tab=setup` } : null);
  const blockers = production.blockers.filter((blocker) => !documentChoice || blocker.reasonCode !== 'document_choice_required');

  return (
    <section aria-label="Production" className="card p-6">
      {/* Parent first — always. */}
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <span className={`inline-block rounded-full border px-2.5 py-0.5 text-secondary font-medium ${stateBadgeClass(needsAttention ? 'partial' : production.state)}`}>
              {needsAttention ? holdLabel : STATE_LABELS[production.state] || production.state}
            </span>
            {production.planDigest && <span className="text-secondary text-ink-500">plan {production.planDigest.slice(0, 12)}</span>}
          </div>
          <h2 className="text-lg font-semibold text-ink-50 mt-2">{production.goal}</h2>
        </div>
        {production.canCancel && (
          <button
            type="button"
            aria-label="Stop this production"
            disabled={starting}
            onClick={() => setConfirmStop(true)}
            className="flex-none rounded-lg border border-red-500/40 text-state-fail px-4 py-2 text-ui hover:bg-red-500/10 transition-colors"
          >
            Stop
          </button>
        )}
      </div>

      {production.state==='ready' && savedPlan && <section className="mt-4 space-y-3" aria-label="Saved plan">
        <ol className="list-decimal pl-5 text-reading">{savedPlan.agents.map((agent,index)=><li key={index}>{agent}</li>)}</ol>
        {production.reviewRequired === true && <p className="text-secondary text-ink-300">{PRODUCTION_REVIEW_NOTICE}</p>}
        {production.reviewRequired === undefined && <p className="text-secondary text-state-needs">Review requirements for this saved plan are unavailable.</p>}
        {savedPlan.missingInputs.length>0
          ? <p role="status">Needs {savedPlan.missingInputs.map(input=>input.replaceAll('_',' ')).join(', ')} before it can start.</p>
          : <button type="button" className="btn-primary" disabled={starting||stopping||confirmStop} onClick={()=>void startSavedPlan()}>
            {starting?'Starting…':'Start saved plan'}
          </button>}
        {startError&&<p role="alert" className="text-state-fail">{startError}</p>}
      </section>}
      {documentChoice && (
        <section className="mt-5 space-y-3" aria-labelledby="production-document-choice">
          <h3 id="production-document-choice" className="text-ui font-semibold">{choiceRecorded?'Choice saved':selectedDocument?.name||'Choose a file to continue'}</h3>
          {!choiceRecorded&&<>
            {!selectedDocument&&<p className="text-secondary text-ink-400">Select a file in the run decision.</p>}
            <Link className="text-secondary underline" href={selectedDocument
              ? `/review/${documentChoice.runId}?artifact=${encodeURIComponent(selectedDocument.artifactId)}`
              : `/runs/${documentChoice.runId}`}>{selectedDocument?'Open preview':'View files'}</Link>
            <ChatPageAction section="Work" label={production.goal} action="Choose a file" pending={1}>
              <section className="chat-action-block" aria-label="Choose a file to continue">
                <strong>Choose a file to continue</strong>
                {documentChoice.options.length<=6?<fieldset className="choice-options" disabled={savingChoice}>
                  <legend className="sr-only">File for the next step</legend>
                  {documentChoice.options.map(item=><label className="choice-option" key={item.artifactId}>
                    <input type="radio" name={`production-choice-${production.id}`} value={item.artifactId}
                      checked={selectedDocumentId===item.artifactId} onChange={()=>setSelectedDocumentId(item.artifactId)}/>
                    {item.name}
                  </label>)}
                </fieldset>:<label className="block space-y-1">
                  <span className="text-secondary">File for the next step</span>
                  <select className="input" value={selectedDocumentId} disabled={savingChoice}
                    onChange={(event) => setSelectedDocumentId(event.target.value)}>
                    <option value="">Select a file</option>
                    {documentChoice.options.map((item) => <option key={item.artifactId} value={item.artifactId}>{item.name}</option>)}
                  </select>
                </label>}
                {selectedDocument&&<button type="button" className="btn-primary" disabled={savingChoice||stopping||confirmStop}
                  onClick={()=>void useDocument()}>{savingChoice?'Saving…':'Use selected'}</button>}
                {choiceError&&<p role="alert" className="text-state-fail">{choiceError}</p>}
              </section>
            </ChatPageAction>
          </>}
        </section>
      )}
      <dl className="mt-5 grid sm:grid-cols-3 gap-4">
        <div>
          <dt className="text-secondary uppercase tracking-wide text-ink-500">Budget</dt>
          <dd className="text-secondary text-ink-100 mt-1">
            {budget.spentCredits.toLocaleString()} credits spent
            <span className="block text-secondary text-ink-400">
              of {budget.reservedCredits.toLocaleString()} reserved · max {budget.maxBudgetCredits.toLocaleString()}
            </span>
          </dd>
        </div>
        <div>
          <dt className="text-secondary uppercase tracking-wide text-ink-500">Progress</dt>
          <dd className="text-secondary text-ink-100 mt-1">
            {progress.completedNodes} of {progress.totalNodes} steps {terminalWithIncompleteOutcome || judging ? 'settled' : 'complete'}
          </dd>
        </div>
        <div>
          <dt className="text-secondary uppercase tracking-wide text-ink-500">Quality</dt>
          <dd className="text-secondary text-ink-100 mt-1 capitalize">{production.quality}</dd>
        </div>
      </dl>

      {lateVideoRunId && (
        <div role="status" aria-label="Video delivered after timeout" className="mt-5 rounded-lg border border-emerald-500/40 bg-emerald-500/[0.06] p-4">
          <p className="text-reading font-medium text-state-ok">Your video finished after the production timed out</p>
          <p className="mt-1.5 text-secondary text-ink-300">
            The original receipt still shows partial delivery. You can open the video without running the agents again.
          </p>
          <Link className="btn-primary mt-3 inline-flex" href={`/runs/${encodeURIComponent(lateVideoRunId)}`}>View finished video</Link>
        </div>
      )}

      {finalDeliverable && (
        <div aria-label={judging ? 'Files awaiting review' : 'Final deliverable'}
          className={`mt-5 rounded-lg border p-4 ${judging ? 'border-amber-500/40' : 'border-emerald-500/40 bg-emerald-500/[0.06]'}`}>
          <h2 className={`text-reading font-medium ${judging ? 'text-state-needs' : 'text-state-ok'}`}>
            {finalDeliverable.filesTruncated ? 'Showing ' : ''}{finalFiles.length} {judging ? 'unapproved' : 'final'} {finalFiles.length === 1 ? 'output' : 'outputs'}
          </h2>
          <p className="text-secondary text-ink-400 mt-1">
            Produced by {finalDeliverable.agentName} (agent {finalDeliverable.ordinal + 1})
          </p>
          {finalDeliverable.filesTruncated && <p role="status">This file list may be incomplete.</p>}
          {openable.length > 0 && <VerifiedArtifacts artifacts={openable} />}
          {finalFiles.filter(file => !file.relativePath || !file.validatedPath).map(file => (
            <p key={file.id ?? file.digest} className="mt-2 text-secondary text-ink-400">
              {file.name ?? 'Validated output'} · Local file location unavailable
            </p>
          ))}
        </div>
      )}

      {blockers.length > 0 && (
        <div
          role="status"
          aria-label={production.settled ? 'Production error' : 'Blockers'}
          className="mt-5 rounded-lg border border-amber-500/40 bg-amber-500/5 p-4"
        >
          <p className="text-reading font-medium text-state-needs">{blockerHeading}</p>
          <ul className="mt-1.5 space-y-1">
            {blockers.map((blocker, index) => (
              <li key={`${blocker.reasonCode}:${index}`} className="text-secondary text-ink-300">{blocker.detail}</li>
            ))}
          </ul>
          {holdAction && <Link className="btn-primary mt-3 inline-flex" href={holdAction.href}>{holdAction.label}</Link>}
        </div>
      )}

      {showChildActivity && (
      <details className="mt-6 group">
        <summary className="cursor-pointer text-ui text-ink-300 hover:text-ink-100 select-none">
          Activity ({production.children.length} {production.children.length === 1 ? 'step' : 'steps'})
        </summary>
        <ol className="mt-3 space-y-3">
          {production.children.map((child) => (
            <li key={child.requestId || `${child.agentVersionId}:${child.order}`} className="border border-ink-800 rounded-lg p-4">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-secondary text-ink-100">{child.order + 1}. {child.agentName}</span>
                <span className="text-secondary text-ink-400 capitalize">{judging && hold.runId === child.runId ? holdLabel : child.state}</span>
              </div>
              <p className="text-secondary text-ink-500 mt-1.5">
                {child.spentCredits.toLocaleString()} of {child.budgetAllocationCredits.toLocaleString()} credits allocated
              </p>
              {child.blocker && (
                <p className="text-secondary text-state-needs mt-1.5">{child.blocker.detail}</p>
              )}
            </li>
          ))}
        </ol>
      </details>
      )}

      {stopError && <p role="status" className="mt-4 text-reading text-state-fail">{stopError}</p>}

      <Modal
        open={confirmStop}
        onClose={() => setConfirmStop(false)}
        title="Stop this production?"
        subtitle={<span className="text-secondary text-ink-400">Every step stops, the reservation settles, and you keep whatever was already produced and verified.</span>}
      >
        <div className="flex gap-3 justify-end">
          <button
            type="button"
            onClick={() => setConfirmStop(false)}
            className="rounded-lg border border-ink-700 text-ink-300 px-4 py-2 text-ui hover:border-ink-500"
          >
            Keep running
          </button>
          <button
            type="button"
            onClick={stopProduction}
            disabled={stopping}
            className="rounded-lg bg-action-danger text-[var(--on-action-danger)] px-4 py-2 text-ui font-medium hover:bg-action-danger-hover disabled:opacity-50"
          >
            {stopping ? 'Stopping…' : 'Stop production'}
          </button>
        </div>
      </Modal>
    </section>
  );
}
