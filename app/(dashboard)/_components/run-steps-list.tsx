/**
 * <RunStepsList /> — the presentational half of an agent's step checklist.
 *
 * WHY IT IS ITS OWN COMPONENT. This list is rendered on two surfaces now: the
 * run permalink, where <RunStepChecklist> polls the backend and feeds it, and
 * the Production page, where the server read model already carries each node's
 * steps. Two implementations of "which steps are done" is how the same run ends
 * up looking finished on one page and stuck on the other, so there is one
 * renderer and both surfaces hand it the SAME typed rows.
 *
 * The prop type is the intersection both models satisfy — skill_runs.steps_state
 * (migration 0089) and production.nodes[].execution.steps are the same fact from
 * the same column, projected twice.
 *
 * Pure and presentational: no polling, no fetching, no router. The Production
 * page passes `compact` for its per-node sections, which changes density only —
 * never which steps are shown or what they are called.
 */

import { currentRunStep, projectCheckMessage, type RunProjectCheck, type RunReviewActivity } from '@/lib/run-state';
import { workCaptureBlocker } from '@/lib/run-recovery-presentation';
import LocalTime from './local-time';

export type StepListStatus = 'pending' | 'running' | 'done' | 'failed';
export type StepListItem = { index: number; label?: string | null; status: StepListStatus };

// Per-status glyph + tint. Running uses a spinner in compact lists, done = check,
// failed = ✕, pending = hollow dot.
export function StepIcon({ status }: { status: StepListStatus }) {
  if (status === 'running') {
    return <span className="h-3.5 w-3.5 shrink-0 rounded-full border-2 border-sky-500/25 border-t-sky-500 motion-safe:animate-spin" aria-hidden="true" />;
  }
  if (status === 'done') {
    return <span className="h-3.5 w-3.5 shrink-0 rounded-full bg-emerald-500/15 text-state-ok grid place-items-center text-secondary font-bold" aria-hidden="true">✓</span>;
  }
  if (status === 'failed') {
    return <span className="h-3.5 w-3.5 shrink-0 rounded-full bg-rose-500/15 text-state-fail grid place-items-center text-secondary font-bold" aria-hidden="true">✕</span>;
  }
  return <span className="h-3.5 w-3.5 shrink-0 rounded-full border border-ink-700" aria-hidden="true" />;
}

export function stepSummary(steps: StepListItem[]): { done: number; total: number } {
  return { done: steps.filter((s) => s.status === 'done').length, total: steps.length };
}

export type ProgressPresentation = {
  savedThrough?: number;
  state: 'queued' | 'running' | 'waiting' | 'stalled' | 'failed' | 'completed';
  quiet?: 'quiet' | 'unborn';
  stoppedByUser?: boolean;
  note?: string | null;
  reviewActivity?: RunReviewActivity | null;
  projectCheck?: RunProjectCheck | null;
  reviewUpdatedAgoMs?: number | null;
  elapsedMs?: number | null;
  expectedMs?: number | null;
  startedAt?: string | null;
  endedAt?: string | null;
  interruptedAt?: string | null;
  lastProgressAt?: string | null;
};

function duration(ms:number){
  const seconds=Math.max(0,Math.floor(ms/1000));
  if(seconds>=86400)return `${Math.floor(seconds/86400)}d ${Math.floor(seconds/3600)%24}h`;
  if(seconds>=3600)return `${Math.floor(seconds/3600)}h ${Math.floor(seconds/60)%60}m`;
  return `${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;
}

export default function RunStepsList({steps,live=false,compact=false,heading='Steps',action=null,progress}:{
  steps:StepListItem[];live?:boolean;compact?:boolean;heading?:string|null;action?:React.ReactNode;progress?:ProgressPresentation;
}){
  const {done,total}=stepSummary(steps||[]);
  // Production nodes retain their compact checklist and the same source rows.
  if(compact){
    if(!total)return null;
    return <div>{heading!==null&&<div className="flex items-center gap-4 mb-4"><div className="min-w-0 flex-1"><p className="text-reading font-medium text-ink-100">{live?'Working on your result':heading}</p><p className="mt-1 text-secondary text-ink-400">{done} of {total} steps complete</p>{live&&<p className="mt-1 text-reading text-state-running">{steps.find(s=>s.status==='running')?.label||'Waiting for the next step'}</p>}</div>{action}</div>}<ol className="space-y-1.5">{steps.map(s=><li key={s.index} className="flex items-center gap-2.5 text-secondary"><StepIcon status={s.status}/><span className="text-micro font-mono text-ink-500 shrink-0">{s.index}/{total}</span><span className={s.status==='pending'?'text-ink-500 truncate':'text-ink-100 truncate'}>{s.label||`Step ${s.index}`}</span></li>)}</ol></div>;
  }
  if(!total&&!progress)return null;
  const state=progress?.state||(live?'running':steps.some(s=>s.status==='failed')?'failed':done===total?'completed':'queued');
  const current=state==='queued'||state==='completed'?undefined:currentRunStep(steps);
  const currentPosition=current?steps.indexOf(current):0;
  const paused=state==='waiting',interrupted=state==='stalled',failed=state==='failed';
  const ownerStopped=failed&&progress?.stoppedByUser===true;
  const review = state==='running' ? progress?.reviewActivity : null;
  const quiet = state==='running'&&!review ? progress?.quiet : undefined;
  const project = !review && (interrupted || state === 'running') ? progress?.projectCheck : null;
  const refused = project === 'dependency_changed' || project === 'unverified';
  const projectNote = refused || interrupted || quiet ? projectCheckMessage(project) : null;
  const moving=state==='running'&&!quiet&&!refused;
  const tone=ownerStopped?'stopped':(quiet||refused)&&!interrupted?'quiet':state;
  const stepPosition=`step ${currentPosition+1} of ${total}`;
  const failedAt=current?.status==='pending'?'before':'at';
  const saved = progress?.savedThrough ?? 0;
  const resuming = saved > 0 && !project && !review && !quiet && (state==='running'||state==='queued')
    && (!total || (saved < total && steps.every((s,i)=>s.index===i+1)));
  const checking = resuming && !steps.slice(0,saved).every(s=>s.status==='done') && (!current || current.index<=saved);
  const preparing = resuming && (!total || (checking && current?.status!=='running'));
  const countingChecks = checking && !preparing;
  const dialTotal = countingChecks ? saved : total;
  const dialDone = countingChecks ? steps.slice(0,saved).filter(s=>s.status==='done').length : done;
  const dialUnit = countingChecks ? 'checked' : 'done';
  const label=preparing ? 'Continuing from saved work' : countingChecks ? `Checking saved work · step ${currentPosition+1} of ${saved}`
    :resuming && current ? `Continuing · step ${currentPosition+1} of ${total}` :current?(ownerStopped?`Stopped ${failedAt} ${stepPosition}`:failed?`Failed ${failedAt} ${stepPosition}`
    :interrupted?`Interrupted · ${stepPosition}`:paused?`Needs you · ${stepPosition}`
    :quiet||refused?`Last reported · ${stepPosition}`:`Step ${currentPosition+1} of ${total}`):null;
  const title=preparing?(state==='queued'?'Waiting to start':'Preparing to check saved work'):current?(current.label||`Step ${current.index}`):refused?'Project check failed':state==='completed'?'Run complete'
    :state==='queued'?'Waiting to start':ownerStopped?'Run stopped':failed?'Run failed':interrupted?'Progress interrupted'
    :paused?'Waiting for you':quiet==='unborn'?'Waiting for first progress update'
    :quiet?'No recent progress reported':'Working on your result';
  const elapsed=progress?.elapsedMs;
  const estimate=progress?.expectedMs;
  const isStopped=interrupted||failed;
  const validDate=(value:string|null|undefined)=>typeof value==='string'&&Number.isFinite(Date.parse(value));
  const stoppedAt=state==='stalled'&&validDate(progress?.interruptedAt)?progress!.interruptedAt:validDate(progress?.endedAt)?progress!.endedAt:null;
  const recordedAt=stoppedAt||(validDate(progress?.startedAt)?progress!.startedAt:null);
  const remaining=typeof elapsed==='number'&&typeof estimate==='number'&&estimate>0?estimate-elapsed:null;
  const note = ownerStopped?'You stopped this run before it finished.'
    :failed?workCaptureBlocker(progress?.note)?.message ?? progress?.note:progress?.note;
  const timestamps = paused || isStopped || state==='completed';
  const reviewMinutesAgo = typeof progress?.reviewUpdatedAgoMs === 'number'
    ? Math.floor(progress.reviewUpdatedAgoMs / 60_000) : null;
  const lastProgressAt=quiet==='quiet'&&validDate(progress?.lastProgressAt)?progress?.lastProgressAt:null;
  return <section className={`run-progress-panel is-${tone}`} aria-label="Run progress">
    <div className="run-progress-top">
      {!preparing&&dialTotal>0&&<div className="run-progress-ring"><svg viewBox="0 0 100 100" role="img" aria-label={`${dialDone} of ${dialTotal} ${countingChecks?'saved steps checked':'steps complete'}`}>
        <circle className="run-progress-track" cx="50" cy="50" r="40"/>
        {dialDone>0&&<circle className="run-progress-done" cx="50" cy="50" r="40" pathLength="100" strokeDasharray={`${dialDone/dialTotal*96} 100`} transform="rotate(-90 50 50)"/>}
        {current&&<circle className="run-progress-current" cx="50" cy="50" r="40" pathLength="100" strokeDasharray={`${Math.max(.5,96/dialTotal-1.2)} 100`} strokeDashoffset={-currentPosition*96/dialTotal-.6} transform="rotate(-90 50 50)"/>}
        {moving&&current&&<g className="run-progress-orbit"><circle cx="50" cy="10" r="3.2"/></g>}
      </svg><div className="run-progress-middle" aria-hidden="true"><b>{dialDone}</b><span>of {dialTotal} {dialUnit}</span></div></div>}
      <div className="run-progress-copy">{label&&<p className="run-progress-label">{label}</p>}<h2>{title}</h2>
        {(preparing||checking)&&<p className="run-progress-note" role="status">
          {moving&&preparing&&<i aria-hidden="true"/>}
          {saved===1?'Step 1 is saved.':`Steps 1–${saved} are saved.`} Tukido will recheck the saved work before continuing at step {saved+1}.
        </p>}
        {projectNote ? <p className="run-progress-note" role="status">{projectNote}</p>
          : review ? <p className="run-progress-note" role="status"><i aria-hidden="true"/>
          {review.phase === 'checking' ? 'Checking the result before delivery' : 'Independent review is in progress'}
        </p> : quiet ? <p className="run-progress-note" role="status">{current&&(quiet==='unborn'?'Waiting for the first progress update. ':'No recent progress reported. ')}Tukido is still checking this run.</p>
          : state!=='completed'&&note&&<p className="run-progress-note">{note}</p>}
        <div className="run-progress-times">
          {review ? review.phase === 'reviewing' && reviewMinutesAgo !== null && <div>
            <b><time dateTime={review.activityAt}>{reviewMinutesAgo ? `${reviewMinutesAgo} min ago` : 'Just now'}</time></b>
            <span>Last review update</span>
          </div> : moving&&remaining!==null?<div><b>{remaining>0?`About ${Math.max(1,Math.ceil(remaining/60000))} min left`:'Taking longer than estimated'}</b><span>Based on this run’s estimate</span></div>:null}
          {lastProgressAt&&<div><b><LocalTime iso={lastProgressAt}/></b><span>Last progress update</span></div>}
          {timestamps?recordedAt&&<div><b><time dateTime={recordedAt} title={recordedAt}>{new Date(recordedAt).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'})}</time></b><span>{stoppedAt?interrupted?'Interrupted':paused?'Paused':ownerStopped?'Stopped':failed?'Failed':'Finished':'Started'}</span></div>:moving&&typeof elapsed==='number'&&Number.isFinite(elapsed)&&<div><b>{duration(elapsed)}</b><span>Elapsed</span></div>}
        </div>
      </div>{action}
    </div>
    {!!total&&<ol className="run-progress-steps">{steps.map(s=>{
      const active=s===current;
      const status=active?(ownerStopped?'Stopped':failed?'Failed':interrupted?'Interrupted':paused?'Needs you':quiet||refused?'Last reported':countingChecks?'Checking':preparing?'Waiting':'In progress'):null;
      const rowTone=active?(ownerStopped?'stopped':failed?'failed':interrupted?'stalled':paused?'waiting':quiet||refused?'quiet':'running'):s.status;
      return <li key={s.index} className={`is-${rowTone}`} aria-current={active&&moving?'step':undefined}>
        <span className="run-progress-marker" aria-hidden="true">{s.status==='done'?'✓':rowTone==='failed'?'×':rowTone==='stalled'?'!':rowTone==='waiting'?'Ⅱ':rowTone==='stopped'?'■':active&&moving?<i/>:s.index}</span>
        <b>{s.label||`Step ${s.index}`}</b>
        {status?<small>{status}</small>:s.status==='done'?<span className="sr-only">Completed</span>:null}
      </li>;
    })}</ol>}
  </section>;
}
