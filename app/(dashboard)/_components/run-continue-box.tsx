'use client';

/**
 * <RunContinueBox /> — the UNIVERSAL "Continue / update this run with a prompt + files".
 *
 * Available on ANY run (held, needs-more-inputs, or finished). The user adds
 * instructions/feedback, optionally attaches files, and hits "Continue & re-run".
 * It queues a kind='continue' run-request (POST /api/v2/me/run-requests) carrying
 * the prompt + attached absolute paths in `note`. The always-on drainer loads the
 * prior deliverable (get_run), DOES WHAT THE PROMPT ASKS using it as the starting
 * point, and records an UPDATED result linked to the original — hands-off, landing
 * in the inbox. No Claude session to open.
 *
 * This unifies three cases:
 *   1. approve & ship a held deliverable (leave the prompt empty, or say "ship it"),
 *   2. supply the missing inputs a run needs to finish (e.g. a reel held for approval
 *      AND waiting on captured footage + 2 decisions — "approve" alone would wrongly
 *      ship an incomplete deliverable; here you attach the footage + state the calls),
 *   3. iterate on a finished run's output ("make the hook punchier, re-render").
 *
 * The file-attach affordance + note composition are shared with the run-setup
 * pop-up (./run-attachments, task_4efaa026's pickFile bridge).
 */

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { callBackend, BackendError } from '@/lib/api';
import { runRequestRefusalCopy, classifyRunRequestRefusal, type RunRequestRefusal } from '@/lib/run-request-refusal';
import ReviewContinuationRecovery from './review-continuation-recovery';
import type { WorkflowInputField } from '@/lib/workflow-input-contract';

export type FollowUpInput = Pick<WorkflowInputField, 'key' | 'label' | 'kind' | 'required' | 'cardinality'>;
import { desktopBridge, AttachFiles, composeNoteWithFiles, useRunAttachments } from './run-attachments';
import CapabilityCard, { type CapabilityCardData } from './capability-card';
import { SetupRequiredModal } from './setup-required-gate';
import { parseSetupRequired, type SetupRequiredCard as SetupRequiredCardData } from '@/lib/setup-required';
import Modal from './modal';
import { localInputRecoveryMessage, verifyContinuationSource } from '@/lib/continuation-local-input';
import {useTukidoChatDraft} from './tukido-chat-context';
import type { PlaybookGithubIssueTitle } from '@/lib/playbook-github-issue-title';
import { confirmedRunRequestId, notifyWorkQueued } from '@/lib/run-request-receipt';
import { WORK_RUNNING_HREF } from '@/lib/navigation';

export default function RunContinueBox({
  runId, agentName, pending = false, initialNote = '', slug = null, workflowVersionId = null,
  audioEdits = false, higgsfieldCreditChoices = [], presentation, followUp = [], resultRows = [], checkpoint, inChat = false,
}: {
  presentation?: 'finished';
  inChat?: boolean;
  followUp?: FollowUpInput[];
  resultRows?: string[];
  runId: string;
  agentName: string;
  /** The run's agent and FROZEN version, for "Open setup" on a setup refusal. */
  slug?: string | null;
  workflowVersionId?: string | null;
  /** Run is held at an approval gate — tunes only the copy (it's still a continue). */
  pending?: boolean;
  checkpoint?: { id?: string; question?: string; files?: { id: string; name: string }[]; connectorAction?: PlaybookGithubIssueTitle | null };
  /** Optional evidence-grounded repair prompt from Implexa Judge. User reviews it before queueing. */
  initialNote?: string;
  audioEdits?: boolean;
  higgsfieldCreditChoices?: number[];
}) {
  const router = useRouter();
  const [note, setNote] = useTukidoChatDraft(`revision:${runId}:${workflowVersionId}`, initialNote);
  const [preservePlannerIdentity, setPreservePlannerIdentity] = useState(false);
  const [completePointClaims, setCompletePointClaims] = useState(false);
  const [claimScope, setClaimScope] = useState('');
  const [mixSoundEffects, setMixSoundEffects] = useState(false);
  const [trimStart, setTrimStart] = useState('');
  const [trimEnd, setTrimEnd] = useState('');
  const [higgsfieldCredits, setHiggsfieldCredits] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const [sourcePhase, setSourcePhase] = useState<'checking' | 'reconnecting' | null>(null);
  const [done, setDone] = useState(false);
  const [msg, setMsg] = useState('');
  // The pre-run capability ask — a continue runs the agent just like a Run does, so
  // it hits the same gate and deserves the same actionable card rather than an error.
  const [capCard, setCapCard] = useState<CapabilityCardData | null>(null);
  // Machine-capability admission (backend 0346) applies to a Continue too: the
  // parent run's frozen version carries the same requirements.
  const [setupCard, setSetupCard] = useState<SetupRequiredCardData | null>(null);
  // A Review Room revision that could not be queued is not an error message —
  // it is a state with an action. Holding the typed refusal (rather than only
  // its sentence) is what lets the recovery panel below offer that action.
  const [refusal, setRefusal] = useState<RunRequestRefusal | null>(null);
  const { files, canAttach, canAttachFolder, attachFile, attachFolder, removeFile, error: attachError } = useRunAttachments();
  const supabase = createClient();

  const [answers,setAnswers]=useState<Record<string,string[]>>({});
  const [manualFields,setManualFields]=useState<string[]>([]);
  const [answering,setAnswering]=useState(followUp.length>0);
  const structured=(checkpoint||answering)&&followUp.length>0;
  const submittedAnswers=Object.fromEntries(followUp.map(field=>{
    const values=answers[field.key]||[];
    return [field.key, field.kind==='text'&&field.cardinality==='one'&&values.length ? [values.join('\n')] : values];
  }));
  const answersTooLong=Object.values(submittedAnswers).some(values=>values.length>8||values.some(v=>v.length>2000));
  const canSubmit=structured ? !answersTooLong && followUp.every(f=>!f.required||submittedAnswers[f.key].some(v=>v.trim()))
    : !!checkpoint?.id || !!note.trim() || files.length>0;
  async function pickAnswer(field:FollowUpInput) {
    const bridge=desktopBridge();
    if(!bridge?.pickFile){setMsg('Open this run in the desktop app to choose a file.');return;}
    try{
      const picked=await bridge.pickFile();
      if(picked?.ok&&picked.path){
        const path=picked.path;
        setAnswers(old=>({...old,[field.key]:field.cardinality==='one'?[path]:[...new Set([...(old[field.key]||[]),path])]}));
      }
    }catch{setMsg('The file picker could not open.');}
  }
  const showMedia = !pending && !preservePlannerIdentity && (audioEdits || higgsfieldCreditChoices.length > 0);

  async function previewCheckpointFile(snapshotId: string) {
    if (!checkpoint?.id) return;
    const bridge = desktopBridge();
    if (!bridge?.previewPlaybookCheckpoint) {
      setMsg('Open this run in Tukido on the Mac that prepared the file.');
      return;
    }
    setMsg('');
    const result = await bridge.previewPlaybookCheckpoint({runId,gateId:checkpoint.id,snapshotId}).catch(()=>null);
    if (!result?.ok) setMsg('The saved review file could not be opened on this Mac.');
  }

  async function submit(opts?: { force?: boolean; executionMachineId?: string | null }) {
    if (submitting.current || !canSubmit) return;
    submitting.current = true;
    setBusy(true);
    setMsg('');
    setCapCard(null);
    setSetupCard(null);
    setRefusal(null);
    try {
      // The prompt + any attached file PATHS, combined into the one-off note the
      // run-request carries (read back by the drainer from the request's `intent`).
      const feedback=structured ? {playbookFollowUp:submittedAnswers}
        : checkpoint?.id ? {} : {note:composeNoteWithFiles(note,files)};
      let revisionClaimScope;
      if (preservePlannerIdentity && completePointClaims) {
        try { revisionClaimScope = JSON.parse(claimScope); }
        catch { setMsg('Enter the named point IDs and refused-review binding as valid JSON.'); return; }
      }
      let videoEdit: { mixSoundEffects: boolean; trimStartMs: number | null; trimEndMs: number | null } | null = null;
      if (showMedia && audioEdits && (mixSoundEffects || trimStart || trimEnd)) {
        let trimStartMs = null;
        let trimEndMs = null;
        if (trimStart || trimEnd) {
          const validSeconds = /^\d{1,4}(?:\.\d{1,3})?$/;
          if (!validSeconds.test(trimStart) || !validSeconds.test(trimEnd)) {
            setMsg('Enter both trim times in seconds.');
            return;
          }
          trimStartMs = Math.round(Number(trimStart) * 1000);
          trimEndMs = Math.round(Number(trimEnd) * 1000);
          if (trimEndMs <= trimStartMs || trimEndMs - trimStartMs > 30000 || trimEndMs > 2700000) {
            setMsg('Choose a trim of up to 30 seconds within the first 45 minutes.');
            return;
          }
        }
        videoEdit = { mixSoundEffects, trimStartMs, trimEndMs };
      }
      if (!checkpoint?.id) {
        const source = await verifyContinuationSource(runId, setSourcePhase);
        setSourcePhase(null);
        if (!source.ok) {
          if (!source.canceled) setMsg(localInputRecoveryMessage(source.error));
          return;
        }
      }
      const { data: { session } } = await supabase.auth.getSession();
      const result = await callBackend('/api/v2/me/run-requests', {
        jwt: session?.access_token,
        method: 'POST',
        body: {
          kind: 'continue', runId, ...feedback, source: 'dashboard',
          ...(checkpoint?.id ? { playbookCheckpointGateId: checkpoint.id } : {}),
          ...(checkpoint?.connectorAction ? { connectorApprovalDigest: checkpoint.connectorAction.approvalDigest } : {}),
          ...(!structured && preservePlannerIdentity ? { revisionPreservation: completePointClaims
            ? 'planner-bundle-point-claim-revision.v1' : 'planner-bundle-identity-preservation.v1' } : {}),
          ...(preservePlannerIdentity && completePointClaims ? { revisionClaimScope } : {}),
          ...(!structured && showMedia ? { continuationMedia: { videoEdit,
            higgsfieldCredits: higgsfieldCredits === '' ? null : Number(higgsfieldCredits) } } : {}),
          ...(opts?.force ? { force: true } : {}),
          // On a Recheck-admitted retry: the machine the admission was proven on.
          ...(opts?.executionMachineId ? { executionMachineId: opts.executionMachineId } : {}),
        },
      });
      // `done` is set ONLY here, from a successful response. A refusal below
      // leaves the composer exactly as it was — including every character of the
      // user's note, which is the one thing they must never have to retype.
      // Checkpoint approval releases a held pending request (0699). Ordinary
      // Continue creates a row or requeues an existing Review submission.
      const confirmed = checkpoint?.id
        ? result?.ok === true && typeof result.requestId === 'string' && result.requestId.trim() && typeof result.replayed === 'boolean'
        : confirmedRunRequestId(result);
      if (!confirmed) {
        setMsg('Tukido couldn’t confirm this request. Check Work before submitting again.');
        return;
      }
      const retry = result.reviewRetry;
      const newlyPending = checkpoint?.id ? result.replayed === false
        : result.request.status === 'pending' && (retry === undefined
          ? result.request.kind === 'continue' && result.request.run_id === runId && result.request.source === 'dashboard'
          : retry?.requeued === true && retry.alreadyQueued === false && !retry.readbackPending);
      if (newlyPending && !result.idempotent && !result.alreadyQueued && !result.replayed && !result.recovered) notifyWorkQueued();
      setNote('');
      setDone(true);
      setMsg(inChat ? 'Your input was sent. The continuation is queued.'
        : checkpoint?.id ? 'Approved. This run will continue from the saved checkpoint.'
        : 'Queued — continuing this run hands-off; the updated result lands in your inbox.');
      if (checkpoint?.id && !inChat) router.refresh();
    } catch (e) {
      const cap = e instanceof BackendError && e.status === 409 ? e.body?.needsCapability : null;
      if (cap) { setCapCard(cap as CapabilityCardData); return; }
      const setup = parseSetupRequired(e);
      if (setup) { setSetupCard(setup); return; }
      const classified = classifyRunRequestRefusal(e);
      // A recoverable refusal hands off to the panel, which owns the copy AND
      // the action. Showing the sentence here as well would say the same thing
      // twice and still leave the user with nowhere to click.
      if (classified?.recoverable) { setRefusal(classified); setMsg(''); return; }
      setMsg(runRequestRefusalCopy(e, 'Could not queue the continue. Try again.'));
    } finally {
      setSourcePhase(null);
      setBusy(false);
      submitting.current = false;
    }
  }

  if (done) {
    if (inChat) return <div role="status" className="space-y-2">
      <p>{msg}</p>
      <a href={WORK_RUNNING_HREF} className="underline">Follow in Work</a>
    </div>;
    return <p className="text-secondary text-success-600 dark:text-success-400">{msg}</p>;
  }

  return (
    <div className={inChat ? 'space-y-2' : presentation==='finished'?'finished-continue':'rounded-lg border border-ink-800 bg-ink-900/40 p-4'}>
      {!inChat && <div className="text-secondary font-semibold text-ink-100">
        {checkpoint?.question ?? (checkpoint?'Your decision':presentation==='finished'?'Or ask for changes':pending ? 'Continue with changes or the missing inputs' : 'Continue this run')}
      </div>}
      {checkpoint?.connectorAction && (
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-reading">
          <dt>Private GitHub issue</dt><dd>{checkpoint.connectorAction.repository} #{checkpoint.connectorAction.issueNumber}</dd>
          <dt>Current title</dt><dd>{checkpoint.connectorAction.beforeTitle}</dd>
          <dt>New title</dt><dd>{checkpoint.connectorAction.afterTitle}</dd>
        </dl>
      )}
      {!!checkpoint?.files?.length && (
        <ul className="mt-2 space-y-1" aria-label="Files to review">
          {checkpoint.files.map(file=><li key={file.id}>
            <button type="button" className="underline" onClick={()=>void previewCheckpointFile(file.id)}>{file.name}</button>
          </li>)}
        </ul>
      )}
      {!checkpoint && !inChat && <p className={`text-reading text-ink-400 mt-0.5 ${presentation==='finished'?'sr-only':''}`}>
        Add instructions, feedback, or the inputs it still needs{canAttach ? ' (attach files too)' : ''} — it picks up
        from this run&apos;s output and produces an updated result for <span className="text-ink-200">{agentName}</span>, hands-off.
      </p>}
      {!checkpoint&&followUp.length>0&&<label className="block"><input type="checkbox" checked={answering} onChange={e=>setAnswering(e.target.checked)}/> Supply the requested follow-up inputs</label>}
      {structured&&answersTooLong&&<p role="status">Select fewer rows or shorten your answer.</p>}
      {structured ? followUp.map(field=><div key={field.key} className="mt-3">
        {field.kind==='file'?<>
          <button type="button" className="btn-outline" onClick={()=>void pickAnswer(field)}>Choose {field.label}</button>
          {(answers[field.key]||[]).map(path=><button type="button" key={path} aria-label={'Remove '+path.split('/').at(-1)} onClick={()=>setAnswers(old=>({...old,[field.key]:old[field.key].filter(p=>p!==path)}))}>{path.split('/').at(-1)} ×</button>)}
        </>:resultRows.length>0&&!manualFields.includes(field.key)?<fieldset className="space-y-2">
          <legend>{field.label}</legend>
          <div className="max-h-64 overflow-auto">{resultRows.map(row=>{
            const selected=answers[field.key]||[];
            return <label key={row} className="flex items-start gap-2 py-2"><input type="checkbox" checked={selected.includes(row)}
              onChange={e=>setAnswers(old=>({...old,[field.key]:e.target.checked?[...selected,row]:selected.filter(value=>value!==row)}))}/>{row}</label>;
          })}</div>
          <button type="button" className="underline" onClick={()=>{setManualFields(old=>[...old,field.key]);setAnswers(old=>({...old,[field.key]:[(old[field.key]||[]).join('\n')]}));}}>Type manually</button>
        </fieldset>:<label>{field.label}<textarea aria-label={field.label} value={answers[field.key]?.[0]||''} onChange={e=>setAnswers(old=>({...old,[field.key]:[e.target.value]}))}/></label>}
      </div>):checkpoint?.id ? null : <><textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={3}
        aria-label="What should change?"
        placeholder={presentation==='finished'?'Say what to change, in your own words…':'Add instructions, feedback, or the missing inputs…'}
        className="mt-3 w-full bg-ink-900 border border-ink-700 rounded-md text-ui px-3 py-2 text-ink-100 placeholder:text-ink-500 focus:border-brand-500/60 focus:outline-none resize-y"
      />
      <AttachFiles
        files={files}
        canAttach={canAttach}
        canAttachFolder={canAttachFolder}
        onAttach={attachFile}
        onAttachFolder={attachFolder}
        onRemove={removeFile}
        error={attachError}
        hint="A screenshot, the captured footage, a doc — the run reads it as input."
      />
      </>}
      {showMedia && !structured && <details className="mt-3 rounded-md border border-ink-800 px-3 py-2 text-secondary text-ink-300">
        <summary className="cursor-pointer font-medium text-ink-200">Sound, trimming and media budget</summary>
        {audioEdits && <div className="mt-3 space-y-2">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={mixSoundEffects} onChange={event => setMixSoundEffects(event.target.checked)} />
            Mix sound effects under the narration
          </label>
          <div className="flex flex-wrap gap-3">
            <label>Trim from (seconds)
              <input className="ml-2 w-24 rounded border border-ink-700 bg-ink-900 px-2 py-1"
                type="number" min="0" step="0.001" value={trimStart} onChange={event => setTrimStart(event.target.value)} />
            </label>
            <label>To (seconds)
              <input className="ml-2 w-24 rounded border border-ink-700 bg-ink-900 px-2 py-1"
                type="number" min="0" step="0.001" value={trimEnd} onChange={event => setTrimEnd(event.target.value)} />
            </label>
          </div>
          <p className="text-ink-400">Optional. Use timestamps from the source recording.</p>
        </div>}
        {higgsfieldCreditChoices.length > 0 && <div className="mt-3">
          <label className="flex flex-wrap items-center gap-2">Higgsfield credits
            <select className="rounded border border-ink-700 bg-ink-900 px-2 py-1"
              value={higgsfieldCredits} onChange={event => setHiggsfieldCredits(event.target.value)}>
              <option value="">Choose if needed</option>
              {higgsfieldCreditChoices.map(credits => <option key={credits} value={credits}>
                {credits === 0 ? 'No paid generation (0 credits)' : `${credits} credits`}
              </option>)}
            </select>
          </label>
          <p className="mt-1 text-ink-400">Set a limit for this revision. Without a selection, the agent can source free footage.</p>
        </div>}
      </details>}
      {!structured && !pending && <details className="revision-options"><summary>Advanced editing controls</summary>
      {!pending && <label className="mt-3 flex items-start gap-2 text-ui text-ink-400">
        <input type="checkbox" checked={preservePlannerIdentity}
          onChange={(e) => setPreservePlannerIdentity(e.target.checked)} />
        <span>Keep the same script, presenter and media. Only adjust timing or layout. Available for compatible projects.</span>
      </label>}
      {!pending && preservePlannerIdentity && <div className="mt-2 text-secondary text-ink-400">
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={completePointClaims} onChange={(e) => setCompletePointClaims(e.target.checked)} />
          <span>Also correct only named fragmented claims using adjacent transcript quotations. Original reveal anchors,
            point IDs, source media and factual content stay protected; no new media spending.</span>
        </label>
        {completePointClaims && <>
          <label htmlFor="revision-claim-scope" className="block mt-2">Named point scope and refused-review provenance (JSON)</label>
          <textarea id="revision-claim-scope" value={claimScope} onChange={(e) => setClaimScope(e.target.value)} rows={4}
            placeholder={'{"preparationId":"…","receiptDigest":"…","findingId":"…","pointIds":["…"]}'}
            className="mt-1 w-full bg-ink-900 border border-ink-700 rounded-md px-3 py-2 text-ink-100" />
        </>}
      </div>}
      </details>}
      <div className="mt-3 flex items-center gap-3 flex-wrap">
        <button
          type="button"
          // Arrow, not a bare `submit`: onClick passes the MouseEvent as the first
          // arg, which would land in `opts` and make `opts.force` a live tripwire.
          onClick={() => submit()}
          disabled={busy || !canSubmit}
          className="btn-success text-ui px-3 py-1.5 disabled:opacity-50"
        >
          {sourcePhase === 'checking' ? 'Checking original source…'
            : sourcePhase === 'reconnecting' ? 'Reconnect the original source…'
            : busy ? 'Queuing…' : inChat ? 'Send & continue' : checkpoint?.connectorAction ? 'Approve title change'
              : checkpoint?'Approve and continue':presentation==='finished'?'Run again with these changes':'Continue & re-run'}
        </button>
        {msg && <span className="text-secondary text-state-fail">{msg}</span>}
      </div>
      {/* The typed recovery surface. It renders only for a refusal that HAS a
          recovery path, and it never shows Queued unless the backend said so. */}
      {refusal?.recoverable && refusal.requestId && (
        <ReviewContinuationRecovery
          requestId={refusal.requestId}
          refusal={refusal}
          note={composeNoteWithFiles(note, files)}
          onQueued={() => {
            setDone(true);
            setMsg('Queued with your original review submission — the updated result lands in your inbox.');
          }}
        />
      )}
      {/* Modal, not inline — same call as agent-actions.tsx: a rare gate shouldn't
          push the surrounding layout around every time it fires. */}
      <Modal
        open={!!capCard}
        onClose={() => setCapCard(null)}
        title={capCard?.label ? `${capCard.label} needed` : 'One thing before this runs'}
      >
        {capCard && (
          <CapabilityCard
            card={capCard}
            onRetry={(o) => submit(o)}
          />
        )}
      </Modal>
      <SetupRequiredModal
        card={setupCard}
        slug={slug}
        workflowVersionId={workflowVersionId}
        onAdmitted={async (machineId) => { setSetupCard(null); await submit({ executionMachineId: machineId }); }}
        onCancel={() => setSetupCard(null)}
      />
    </div>
  );
}
