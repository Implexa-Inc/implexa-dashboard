'use client';

import {WORK_RUNNING_HREF} from '@/lib/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { localInputBridge, localInputRecoveryMessage, verifyContinuationSource } from '@/lib/continuation-local-input';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { callBackend } from '@/lib/api';
import { runRequestRefusalCopy } from '@/lib/run-request-refusal';
import { useSetupRequiredGate } from './setup-required-gate';

// This instruction is server-visible recovery intent, not a claim that any work
// completed. The managed continuation must verify the prior run's preserved
// artifacts before reusing them and must resume at the first unfinished step.
export const PRESERVED_WORK_CONTINUATION_NOTE = [
  'Continue this exact run from its Desktop-validated preserved work.',
  'Verify and reuse every completed artifact and completed step; do not repeat paid provider calls, dependency installation, or other completed production work.',
  'Resume at the first pending step, then finish normal artifact settlement, QA, Judge, and Manager proof.',
].join(' ');

type Engine = 'claude' | 'codex';
type Reason = 'update' | 'offline' | 'limited' | 'setup';
export type RetainedOffer = {choices?:{audio:("preserve"|"mix")[]};requiresLocalSource:boolean;stage:number; count:number; options:{engine:Engine;reason:Reason|null}[]};
const labels = {claude:'Claude',codex:'Codex'};
const blocks: Record<Reason,string> = {
  update:'Update Tukido to 0.4.334 or later on the original Mac, then reopen it.',
  offline:'Open Tukido on the original Mac and wait for it to connect.',
  limited:'Usage limit reached. Wait for the limit to reset.',
  setup:'Check the engine connection in Tukido Settings.',
};

export default function PreservedWorkContinuation({ runId, slug = null, workflowVersionId = null, offer }: {
  offer?:RetainedOffer;
  runId: string;
  /** The run's agent and FROZEN version, for "Open setup" on a setup refusal. */
  slug?: string | null;
  workflowVersionId?: string | null;
}) {
  const router = useRouter();
  const supabase = createClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // MACHINE-CAPABILITY ADMISSION (backend 0346): a managed continuation re-runs
  // admission for the run's frozen version. Its typed setup_required refusal is
  // the shared modal — never this surface's error line, never a navigation.
  const setupGate = useSetupRequiredGate({ slug, workflowVersionId });

  const [chosen,setChosen]=useState<Engine|null>(null);
  const [audio,setAudio] = useState<'preserve'|'mix'|null>(null);
  const needsDecision = !!offer?.choices;
  const decisionReady = !needsDecision || !!(audio && offer?.choices?.audio?.includes(audio));
  useEffect(()=>{setAudio(null);},[runId,workflowVersionId,chosen]);
  const needsSource = !!offer && offer.requiresLocalSource !== false;
  const [source,setSource] = useState<'checking'|'missing'|'unavailable'|'ready'|'reconnecting'>('checking');
  const generation = useRef(0);
  const check = useCallback(async () => {
    const current = ++generation.current;
    const state = await Promise.resolve().then(()=>localInputBridge()?.localInputReauthorizationState?.(runId)).catch(()=>null);
    if (current !== generation.current) return false;
    const result = state?.ok === true && state.applicable === true && typeof state.required === 'boolean'
      ? state.required ? 'missing' : 'ready' : 'unavailable';
    setSource(result);
    if (result !== 'ready') setChosen(null);
    return result === 'ready';
  },[runId]);
  useEffect(()=>{
    if (!needsSource) return;
    setSource('checking');
    setChosen(null);
    const refresh = () => { void check(); };
    refresh();
    window.addEventListener('tukido-source-changed',refresh);
    return () => {
      generation.current++;
      window.removeEventListener('tukido-source-changed',refresh);
    };
  },[check,needsSource]);

  async function reconnect() {
    if (busy) return;
    setError(null);
    setBusy(true);
    setSource('reconnecting');
    const token = ++generation.current;
    try {
      const restored = await verifyContinuationSource(runId,undefined,{required:true});
      if (token !== generation.current) return;
      if (!restored.ok && !restored.canceled) setError(localInputRecoveryMessage(restored.error));
      // An event only triggers a fresh Desktop read. It never establishes access.
      if (restored.ok) window.dispatchEvent(new window.Event('tukido-continuation-reconnected'));
      await check();
    } finally { setBusy(false); }
  }
  async function queue() {
    if (!decisionReady) return;
    if (offer && !offer.options.some(o=>o.engine===chosen && o.reason===null)) return;
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const gated = await setupGate.guard(async ({ machineId }) => {
        // This closure also runs on a machine-setup retry. Never submit on
        // stale process memory or trust a successful file picker by itself.
        if (needsSource && !await check()) return false;
        await callBackend('/api/v2/me/run-requests', {
        jwt: session?.access_token,
        method: 'POST',
        body: offer ? {kind:'continue',source:'dashboard',runId,finishEngine:chosen,...(needsDecision ? {finishChoices:{audio}} : {})} : {
          kind: 'continue',
          runId,
          note: PRESERVED_WORK_CONTINUATION_NOTE,
          source: 'dashboard',
          ...(machineId ? { executionMachineId: machineId } : {}),
        },
        });
        return true;
      }, (submitted) => {
        if (!submitted) { setBusy(false); return; }
        // A managed continuation is drained hands-off. Show its queued/running row,
        // rather than leaving the user on the failed parent with a dead spinner.
        router.push(WORK_RUNNING_HREF);
        router.refresh();
      });
      if (!gated.ok) { setBusy(false); return; }
    } catch (cause) {
      setError(offer ? 'Could not confirm the continuation. Check Running in Work and refresh this page before trying again.'
        : runRequestRefusalCopy(cause, 'Could not continue the preserved work. Try again.'));
      setBusy(false);
    }
  }

  if (offer) return (
    <section className="mt-4 rounded-lg border border-ink-700 bg-ink-950/40 p-4" aria-label="Continue saved work">
      <h3 className="font-semibold text-ink-100">Continue from saved work</h3>
      <p className="my-2 text-reading text-ink-200">
        Tukido will check the original input, the first {offer.stage} steps and {offer.count} saved clips on this Mac.
        If they match, work continues at step {offer.stage+1}. Missing or changed clips stop the run.
      </p>
      <p className="mb-3 text-secondary text-ink-300">No new Higgsfield credits. Your original run stays in Work.</p>
      {needsSource && source !== 'ready' ? <div role="status">
        {source === 'checking' ? 'Checking access to the original file…'
          : source === 'reconnecting' ? 'Verifying the original file on this Mac…'
          : source === 'missing' ? <>
            <p>Reconnect the original file on this Mac before choosing an engine. Your saved clips will stay in place.</p>
            <button type="button" className="btn-outline mt-2" disabled={busy} onClick={reconnect}>Reconnect original source</button>
          </> : <>
            <p>Open this run in Tukido Desktop on the original Mac to check file access. Nothing has been queued.</p>
            <button type="button" className="btn-outline mt-2" disabled={busy} onClick={()=>{setSource('checking');void check();}}>Check file access again</button>
          </>}
      </div> : chosen ? <>
        <p className="mb-2 text-reading text-ink-100">Use {labels[chosen]} only for this continuation? Your default engine stays the same.</p>
        {needsDecision && <fieldset className="mb-3 space-y-2 text-reading" disabled={busy}>
          <legend>How should this run finish the audio?</legend>
          <label className="block"><input type="radio" name={'audio-'+runId} checked={audio==='preserve'}
            onChange={()=>setAudio('preserve')} /> Keep the original audio. Leave out any planned effects.</label>
          <label className="block"><input type="radio" name={'audio-'+runId} checked={audio==='mix'}
            onChange={()=>setAudio('mix')} /> Mix available effects under the narration and re-encode audio. No new downloads or spending.</label>
        </fieldset>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-success px-4 py-2" disabled={busy || !decisionReady} onClick={queue}>
            {busy ? 'Checking saved work…' : `Confirm and continue with ${labels[chosen]}`}
          </button>
          <button type="button" className="btn-outline px-3 py-2" disabled={busy} onClick={()=>setChosen(null)}>Back</button>
        </div>
      </> : <div className="flex flex-wrap gap-2">{offer.options.map(({engine,reason})=>(
        reason ? <p key={engine} className="text-secondary text-ink-300">{labels[engine]} · {blocks[reason]}</p>
        : <button type="button" className="btn-outline px-4 py-2" key={engine}
            onClick={()=>setChosen(engine)}>Continue with {labels[engine]}</button>
      ))}</div>}
      {offer.options.some(o=>o.reason) && <a className="mt-2 inline-block underline" href={`/runs/${runId}`}>Check again</a>}
      {error && <p role="alert" className="mt-2 text-secondary text-state-fail">{error}</p>}
      {setupGate.modal}
    </section>
  );

  return (
    <div className="mt-3">
      <button
        type="button"
        onClick={queue}
        disabled={busy}
        className="btn-success text-ui px-4 py-2 disabled:opacity-60"
      >
        {busy ? 'Queuing continuation…' : 'Continue preserved work'}
      </button>
      <p className="mt-2 text-reading text-ink-400 ">
        Starts a managed continuation with the same frozen inputs. It verifies and reuses completed work, then resumes at the first unfinished step.
      </p>
      {error && <p role="alert" className="mt-2 text-secondary text-state-fail">{error}</p>}
      {setupGate.modal}
    </div>
  );
}
