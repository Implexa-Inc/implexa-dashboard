'use client';

/**
 * <RunStepChecklist /> — the live, per-step checklist for a chain/workflow run.
 *
 * Where the run page's free-text "Step trace" answers "what did it last say", this
 * answers the at-a-glance question while a run is IN FLIGHT: which of the chain's
 * steps are done, which one is executing now, which are still pending. It reads
 * skill_runs.steps_state (migration 0089) and, while the run is still running,
 * polls GET /api/v2/scheduled-skills/runs/:id so the list advances without a
 * reload (the backend returns the same step columns via getRunById).
 *
 * Seeded with the server-fetched steps so it paints instantly; polling only takes
 * over to keep it fresh. Stops polling the moment the run leaves 'running'.
 *
 * This component is now the LIVE half only — the list itself renders through
 * <RunStepsList>, which each Production node section uses too.
 */

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { callBackend } from '@/lib/api';
import { isWatchableRunState, parseRunProjectCheck, type RunProjectCheck, parseRunReviewActivity, runLiveness, type RunReviewActivity, type RunStep } from '@/lib/run-state';
import RunStepsList, {type ProgressPresentation} from './run-steps-list';

const POLL_MS = 6000;
const REVIEW_READ_MAX_AGE_MS = 30_000;

export default function RunStepChecklist({
  runId,
  initialSteps,
  initialCheckpointWaiting=false,
  savedThrough,
  initialRunState,
  presentation,
  initialNote,
  lastProgressAt,
  stoppedByUser:initiallyStoppedByUser = false,
  initialReviewActivity = null,
  initialProjectCheck = null,
  startedAt,
  endedAt,
  interruptedAt,
  expectedMs,
  initialNow=0,
}: {
  runId: string;
  initialSteps: RunStep[];
  initialCheckpointWaiting?: boolean;
  savedThrough?: number;
  /** Queue and execution are one live lifecycle; watch across that boundary. */
  initialRunState: string;
  presentation?: ProgressPresentation['state'];
  initialNote?: string | null;
  lastProgressAt?: string | null;
  stoppedByUser?: boolean;
  initialReviewActivity?: RunReviewActivity | null;
  initialProjectCheck?: RunProjectCheck | null;
  startedAt?: string | null;
  endedAt?: string | null;
  interruptedAt?: string | null;
  expectedMs?: number | null;
  initialNow?: number;
}) {
  const supabase = createClient();
  const router = useRouter();
  const [steps, setSteps] = useState<RunStep[]>(initialSteps);
  const [running, setRunning] = useState(initialRunState === 'running');
  const [note,setNote]=useState(initialNote);
  const [lastProgress,setLastProgress]=useState(lastProgressAt);
  const [stoppedByUser,setStoppedByUser]=useState(initiallyStoppedByUser);
  const [review, setReview] = useState({ activity: initialReviewActivity, project: initialProjectCheck, observedAt: initialNow });
  const [presentationState,setPresentationState]=useState(presentation);
  useEffect(()=>{setPresentationState(presentation);setSteps(initialSteps);setStoppedByUser(initiallyStoppedByUser);},[runId,presentation,initialSteps,initiallyStoppedByUser]);
  const [now,setNow]=useState(initialNow);
  useEffect(()=>{
    setNote(initialNote);
    setLastProgress(lastProgressAt);
  },[runId,initialNote,lastProgressAt]);
  useEffect(() => {
    setReview({ activity: initialReviewActivity, project: initialProjectCheck, observedAt: Date.now() });
  }, [runId, initialReviewActivity, initialProjectCheck]);
  useEffect(()=>{
    if(!startedAt && !review.project)return;
    setNow(Date.now());
    if(presentationState!=='running')return;
    const clock=setInterval(()=>setNow(Date.now()),1000);
    return()=>clearInterval(clock);
  },[runId,startedAt,presentationState,review.project]);

  useEffect(() => {
    if (!isWatchableRunState(initialRunState)) return;
    let stopped = false;
    let observedState = initialRunState;
    let observedCheckpoint = initialCheckpointWaiting;
    let observedReview = !!initialReviewActivity;
    let observedProject = initialProjectCheck;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (stopped) return;
        const res = await callBackend(`/api/v2/scheduled-skills/runs/${encodeURIComponent(runId)}?reviewActivity=1`, { jwt: session?.access_token });
        if (stopped) return;
        const item = res?.item;
        if (item) {
          let refreshedThisPoll = false;
          if (Array.isArray(item.steps_state)) setSteps(item.steps_state as RunStep[]);
          if(typeof item.progress?.current?.note==='string')setNote(item.progress.current.note);
          if(typeof item.last_progress_at==='string'||item.last_progress_at===null)setLastProgress(item.last_progress_at);
          const held = item.review_status === 'pending' || item.review_status === 'needs_input';
          if(presentation&&['queued','running','stalled','failed','completed'].includes(item.run_state))setPresentationState(held?'waiting':item.run_state);
          if(item.run_state==='failed'&&item.run_close_reason==='user_cancelled')setStoppedByUser(true);
          const stillRunning = item.run_state === 'running' && !held;
          const stillWatchable = isWatchableRunState(item.run_state) && !held;
          setRunning(stillRunning);
          const activity = stillRunning ? parseRunReviewActivity(item.reviewActivity) : null;
          const project = !held && !item.hold_kind && !activity && item.id === runId && (stillRunning || item.run_state === 'stalled')
            ? parseRunProjectCheck(item.projectCheck) : null;
          const projectChanged = project !== observedProject;
          observedProject = project;
          setReview({ activity, project, observedAt: Date.now() });
          const reviewChanged = observedReview !== !!activity;
          observedReview = !!activity;
          // The page can be opened while the reserved run is still queued. Keep
          // polling through queued -> running, and refresh the server-rendered
          // badge once at every observed lifecycle transition. Previously the
          // poller did not mount for queued runs, so the entire page stayed frozen
          // until a manual/browser refresh even while heartbeats were arriving.
          const boundaryChanged = typeof item.checkpointWaiting==='boolean' && observedCheckpoint!==item.checkpointWaiting;
          if (boundaryChanged) observedCheckpoint=item.checkpointWaiting;
          if (item.run_state !== observedState || reviewChanged || projectChanged || boundaryChanged) {
            observedState = item.run_state;
            refreshedThisPoll = true;
            router.refresh();
          }
          // The server finalizes the checklist on completion/hold/failure. Land
          // that final state, refresh the rest of the page, then stop polling.
          if (!stillWatchable) {
            stopped = true;
            if (!refreshedThisPoll) router.refresh();
          }
        }
      } catch { /* transient — keep the last good state, try again */ }
      if (!stopped) timer = setTimeout(poll, POLL_MS);
    }
    // Do not add a full polling interval to the already-visible queue handoff.
    timer = setTimeout(poll, 1_000);
    return () => { stopped = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runId, initialRunState]);

  if (!steps?.length&&!presentation) return null;
  // One renderer, shared with each Production node section: two implementations
  // of "which steps are done" is how the same run reads finished on one page
  // and stuck on the other.
  const start=Date.parse(startedAt||'');
  const end=Date.parse(endedAt||'');
  const clock=(presentationState==='completed'||presentationState==='failed')&&Number.isFinite(end)?end:now;
  const elapsedMs=clock>0&&Number.isFinite(start)?Math.max(0,clock-start):null;
  const reviewActivity = running && now - review.observedAt <= REVIEW_READ_MAX_AGE_MS ? review.activity : null;
  const projectCheck = (presentationState === 'stalled' || (running && now - review.observedAt <= REVIEW_READ_MAX_AGE_MS))
    ? review.project : null;
  const reviewUpdatedAgoMs = reviewActivity && now ? Math.max(0, now - Date.parse(reviewActivity.activityAt)) : null;
  const liveness=lastProgress!==undefined&&now?runLiveness({started_at:startedAt,last_progress_at:lastProgress},now).state:null;
  return <RunStepsList steps={steps} live={running} progress={presentation ? {
    state: presentationState || presentation, savedThrough, note, projectCheck, reviewActivity, reviewUpdatedAgoMs, stoppedByUser,
    quiet:!reviewActivity&&(liveness==='quiet'||liveness==='unborn')?liveness:undefined,
    elapsedMs, expectedMs, startedAt, endedAt, interruptedAt, lastProgressAt:lastProgress,
  } : undefined}/>;
}
