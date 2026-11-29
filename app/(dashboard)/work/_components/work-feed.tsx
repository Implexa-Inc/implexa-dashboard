'use client';
import { createContext, useContext, useEffect, useState, type ReactNode, type Dispatch, type SetStateAction } from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import LocalTime from '../../_components/local-time';
import {useShellActivityPublisher,WorkAttentionSync} from '../../_components/sidebar';
import {humanize} from '@/lib/inbox-items';
import type { NeedsYou } from '@/lib/needs-you';
import type { ReviewQueue } from '@/lib/review';
import {liveWorkNotifications,WORK_RUNNING_HREF, type WorkView, type ShellNotification} from '@/lib/navigation';
import {LIVE_IN_FLIGHT_STATUSES,LIVE_NEEDS_YOU_STATUSES} from '@/lib/live-lifecycle-continuity';
import RunningAgents, { type LiveWorkRow } from '../../_components/running-agents';
import WorkItemRow,{WorkDisplayNames} from '../../_components/work-item-row';
import JudgeReviewCard from '../../_components/judge-review-dialog';
import FixNowButton from '../../_components/fix-now-button';
import CompletedRunResults from '../../_components/completed-run-results';
import WorkFilterTabs from './work-filter-tabs';

export type WorkReviewData={queue:ReviewQueue;names:Record<string,string>;reviewDetails:Record<string,string>;warning:string|null};
type SourceState={needs:NeedsYou|null;review:WorkReviewData|null};
type WorkSourceData={kind:'needs';value:NeedsYou}|{kind:'review';value:WorkReviewData};
const SourceContext=createContext<Dispatch<SetStateAction<SourceState>>|null>(null);
const unreadNeeds:NeedsYou={needGrant:[],missed:[],signIns:[],stalled:[],attentionItems:[],homeAttention:[],pendingReviews:0,homeCount:0,total:0,partial:true,truncated:false,unavailableSources:[]};
const unreadQueue:ReviewQueue={items:[],truncated:false,total:null,visibleCount:0,sources:{},live:false};
const runningPreviewLimit=3;

function PublishWorkActivity({rows}:{rows:ShellNotification[]}){
  const publish=useShellActivityPublisher();
  const snapshot=JSON.stringify(rows);
  useEffect(()=>{publish?.('work',JSON.parse(snapshot) as ShellNotification[]);},[publish,snapshot]);
  return null;
}

/** Server sources stream independently into this list. This is presentation state, not another data reader. */
export function WorkSource({data}:{data:WorkSourceData}){
  const update=useContext(SourceContext);
  useEffect(()=>{update?.(previous=>({...previous,[data.kind]:data.value}));},[data,update]);
  return null;
}
export default function WorkFeed({view,children,delivered,productions}:{view:WorkView;children:ReactNode;delivered?:ReactNode;productions?:ReactNode}){
  const [sources,setSources]=useState<SourceState>({needs:null,review:null});
  return <SourceContext.Provider value={setSources}>{children}<WorkList view={view}
    needs={sources.needs??unreadNeeds} queue={sources.review?.queue??unreadQueue}
    names={sources.review?.names??{}} reviewDetails={sources.review?.reviewDetails??{}} warning={sources.review?.warning??null}
    loadingNeeds={sources.needs===null} loadingReview={sources.review===null}
    delivered={delivered} productions={productions}/></SourceContext.Provider>;
}

/** One list over the existing readers; RunningAgents remains the only live poller. */
export function WorkList({view,needs,queue,names,reviewDetails,warning,delivered,productions,loadingNeeds=false,loadingReview=false}:{
  view:WorkView;needs:NeedsYou;queue:ReviewQueue;names:Record<string,string>;reviewDetails:Record<string,string>;warning:string|null;
  delivered?:ReactNode;productions?:ReactNode;loadingNeeds?:boolean;loadingReview?:boolean;
}){
  const router=useRouter();
  const [revision,setRevision]=useState(0);
  const judgeIds=new Set(needs.homeAttention.flatMap(item=>item.runId?[item.runId]:[]));
  const requiresApproval=(item:ReviewQueue['items'][number])=>item.reason==='approval'||item.holdKind==='approval_before_action';
  const renderReview=(item:ReviewQueue['items'][number], live?:LiveWorkRow)=><div key={item.rootRunId}><WorkItemRow agentSlug={item.slug||undefined}
    title={(item.slug&&names[item.slug])||(item.slug?humanize(item.slug):'Agent result')}
    detail={<>{reviewDetails[item.rootRunId]}{item.judgeVerdict ? ` · Judge: ${item.judgeVerdict}` : ''}</>}
    state={requiresApproval(item)?'Needs approval':'Ready for review'}
    when={item.latestAt ? <LocalTime iso={item.latestAt}/> : null}
    primary={<Link href={`/runs/${encodeURIComponent(item.latestRunId)}`} prefetch={false} className="btn-outline work-row-action">{requiresApproval(item)?'Review approval':'Open run'}</Link>}
    secondary={live?.actions}/>{live?.details}</div>;
  const displayNames={...names,...needs.agentNames};
  return <WorkDisplayNames names={displayNames}><RunningAgents bare agentNames={displayNames} onFinished={()=>setRevision(value=>value+1)} renderList={(rows,status,retryRead)=>{
    // Keep the source-specific review action unless the exact result has a
    // fresh interruption. A pending review snapshot must not hide that failure.
    const byRun=new Map(rows.filter(item=>item.runId).map(item=>[item.runId!,item]));
    const reviews=queue.items.filter(item=>!judgeIds.has(item.rootRunId)&&!judgeIds.has(item.latestRunId)&&!byRun.get(item.latestRunId)?.interrupted);
    const reviewedIds=new Set(reviews.flatMap(item=>[item.rootRunId,item.latestRunId]));
    const approvals=reviews.filter(requiresApproval);
    const results=reviews.filter(item=>!requiresApproval(item));
    const reviewLive=(item:ReviewQueue['items'][number])=>{
      const row=byRun.get(item.latestRunId)||byRun.get(item.rootRunId);
      return row?.interrupted?undefined:row;
    };
    const live=rows.filter(item=>!item.runId||!judgeIds.has(item.runId)&&(item.interrupted||!reviewedIds.has(item.runId)));
    const urgent=live.filter(item=>item.needsYou);
    const ready=live.filter(item=>!item.needsYou&&item.status==='built');
    const running=rows.filter(item=>LIVE_IN_FLIGHT_STATUSES.has(item.status)&&(!item.runId||!judgeIds.has(item.runId)))
      .sort((a,b)=>a.orderAt-b.orderAt||a.key.localeCompare(b.key));
    const runningIds=new Set(running.flatMap(item=>item.runId?[item.runId]:[]));
    const knownLive=status==='ready';
    const needsComplete=!loadingNeeds&&!loadingReview&&!needs.partial&&!needs.truncated&&knownLive&&!warning;
    // The live feed owns current lifecycle and exact supersession. Raw server
    // snapshots are useful only while the live read is unavailable.
    const stalled=knownLive?[]:needs.stalled.filter(item=>!judgeIds.has(item.id)&&!reviewedIds.has(item.id)&&!byRun.has(item.id));
    type DatedRow={key:string;at:string|null|undefined;node:ReactNode};
    const dated=(key:string,at:string|null|undefined,node:ReactNode):DatedRow=>({key,at,node});
    const newest=(items:DatedRow[])=>items.sort((a,b)=>(Date.parse(b.at||'')||0)-(Date.parse(a.at||'')||0));
    const needRows=newest([
      ...needs.homeAttention.map(item=>dated(`judge:${item.attentionId}`,item.createdAt,<JudgeReviewCard item={item} workRow extraActions={item.runId?byRun.get(item.runId)?.actions:undefined} extraDetails={item.runId?byRun.get(item.runId)?.details:undefined}/>)),
      ...needs.needGrant.map(item=>dated(`grant:${item.slug}`,null,<WorkItemRow agentSlug={item.slug} title={item.name===item.slug?humanize(item.slug):item.name} detail="Approve the access this agent needs before it can run." state="Needs approval" primary={<Link href={`/workflows/${encodeURIComponent(item.slug)}/activate`} className="btn-outline work-row-action">Grant access</Link>}/>)),
      ...needs.signIns.map(item=>dated(`signin:${item.domain}`,null,<WorkItemRow title={`${item.label||item.domain} needs a sign-in`} detail={`${item.who} ${item.count===1?'needs':'need'} this account. Sign in on the agent’s setup.`} state="Needs input" primary={<Link href={`/workflows/${encodeURIComponent(item.fixSlug)}/activate`} className="btn-outline work-row-action">Sign in to {item.label||item.domain}</Link>}/>)),
      ...needs.missed.map(item=>dated(`schedule:${item.id}`,null,<WorkItemRow agentSlug={item.slug} title={item.name===item.slug?humanize(item.slug):item.name} detail={item.neverArmed?`Scheduled for ${item.when}, but not started yet.`:item.failed?'Its schedule failed. Fix it to try again.':`Missed its schedule (${item.when}).`} state="Needs input" primary={<FixNowButton slug={item.slug} name={item.name} claudeTaskId={item.claudeTaskId} neverArmed={item.neverArmed}/>}/>)),
      ...stalled.map(item=>dated(`stalled:${item.id}`,item.at,<WorkItemRow agentSlug={item.slug} title={item.name===item.slug?humanize(item.slug):item.name} detail="Last recorded as stalled. Live status is being checked." state="Stalled" when={item.at?<LocalTime iso={item.at}/>:null} primary={<Link href={`/runs/${encodeURIComponent(item.id)}`} className="btn-outline work-row-action">Check run</Link>}/>)),
      ...urgent.map(item=>dated(item.key,item.at,item.node)),
      ...approvals.map(item=>dated(`review:${item.rootRunId}`,item.latestAt,renderReview(item,reviewLive(item)))),
    ]);
    const reviewRows=newest([...results.map(item=>dated(item.rootRunId,item.latestAt,renderReview(item,reviewLive(item)))),...ready.map(item=>dated(item.key,item.at,item.node))]);
    const needsCount=needRows.length;
    const reviewCount=reviewRows.length;
    const runningReviewRoots=new Set(results.filter(item=>runningIds.has(item.latestRunId)).map(item=>item.rootRunId));
    const activeReviewRows=reviewRows.filter(item=>!runningReviewRoots.has(item.key));
    const activeCount=needsCount+activeReviewRows.length+running.length;
    const runningCount=running.length;
    const confirmedRunning=running.filter(item=>item.freshness==='fresh');
    const workingNow=knownLive&&confirmedRunning.some(item=>item.executing);
    const fullRunning=view==='running';
    const previewRunning=running.slice(0,runningPreviewLimit);
    const sourceNeeds={count:needsCount,complete:needsComplete};
    const counts={
      needs:sourceNeeds,
      review:{count:reviewCount,complete:!loadingReview&&!warning&&knownLive},
      running:{count:runningCount,complete:knownLive&&runningCount===confirmedRunning.length},
      activity:{count:activeCount,complete:needsComplete},
    };
    const reviewUnavailable=!loadingReview && (!queue.live || Object.values(queue.sources).includes('unavailable'));
    const needsUnavailable=!loadingNeeds && needs.partial;
    const unread=status==='unavailable'||reviewUnavailable||needsUnavailable;
    const capped=(!loadingReview&&queue.truncated)||(!loadingNeeds&&needs.truncated);
    const showNeeds=view==='activity'||view==='needs',showReview=view==='activity'||view==='review';
    const shownNeeds=showNeeds?needRows:[];
    const shownReviews=showReview?(view==='activity'?activeReviewRows:reviewRows):[];
    const viewKnown=view==='running'?knownLive:view==='review'?knownLive&&!loadingReview&&!warning&&!queue.truncated:needsComplete;
    const visibleCount=view==='needs'?needsCount:view==='review'?reviewCount:view==='running'?running.length:activeCount;
    return <>
      <WorkAttentionSync badge={!loadingNeeds?sourceNeeds:undefined} running={status==='loading'?undefined:knownLive?confirmedRunning.length:null}/>
      {knownLive&&<PublishWorkActivity rows={liveWorkNotifications(rows.filter(row=>row.freshness==='fresh'
        &&(!LIVE_IN_FLIGHT_STATUSES.has(row.status)||!row.runId||!judgeIds.has(row.runId))).map(row=>({
        status:row.status,runId:row.runId,continuityId:row.key,headline:row.title,finishedAt:row.at,
      })),LIVE_NEEDS_YOU_STATUSES,LIVE_IN_FLIGHT_STATUSES,Date.now())}/>}
      <WorkFilterTabs current={view} counts={counts}/>
      {(status==='loading'||loadingNeeds||loadingReview)&&<p role="status" className="work-list-notice">{status==='loading'?'Checking active runs…':loadingNeeds&&loadingReview?'Checking actions and reviews…':loadingNeeds?'Checking actions…':'Checking reviews…'}</p>}
      {(unread || capped)&&<div role="status" className="work-read-warning">
        <svg aria-hidden="true"><use href="/brand/tukido-icons.svg#alert"/></svg>
        <div><strong>{unread?'Some work couldn’t be checked.':'Showing the most recent work.'}</strong><p>
          {status==='unavailable'?'Live status is unavailable. ':''}
          {needsUnavailable?'Some actions may be missing. ':''}
          {reviewUnavailable?'Some reviews couldn’t be checked. ':''}
          {capped?'The full list is longer. ':''}
          {unread?'Known work stays visible.':''}</p></div>
        {unread && <button type="button" className="btn-outline work-row-action" onClick={()=>{
          if(status==='unavailable')retryRead();
          if(needsUnavailable||reviewUnavailable)router.refresh();
        }}>Try again</button>}
      </div>}
      {runningCount>0 && <section id={fullRunning?'running-work':undefined} aria-labelledby="work-running-heading" className="work-running-summary">
        <header className="work-running-head">
          <div className="work-running-lead">
            {workingNow&&<span className="work-agent-at-desk" aria-hidden="true">
              <span className="work-agent-face"><span/><span/></span><span className="work-agent-paper"/>
            </span>}
            <div>
              <h2 id="work-running-heading">Running agents</h2>
              {(!knownLive||!confirmedRunning.length)&&<p>Last seen in progress</p>}
            </div>
          </div>
          {!fullRunning&&runningCount>previewRunning.length&&<Link href={WORK_RUNNING_HREF} prefetch={false} className="work-running-link">
            {`${runningCount-previewRunning.length} more`} <span aria-hidden="true">→</span>
          </Link>}
        </header>
        {fullRunning?<ul className="work-running-list work-running-list-full">{running.map(item=><li key={item.key}>{item.node}</li>)}</ul>
          :<ul className="work-running-list">{previewRunning.map(item=>{
            const summary=<>
              <div>
                <span className="work-running-name">{item.title}</span>
                {item.agentName!==item.title&&<p>{item.agentName}</p>}
              </div>
              {item.step&&<span className="work-running-step">{item.step}</span>}
              <div className="work-running-phase">
                <span>{item.flightLabel}</span>
                {item.at&&<LocalTime iso={item.at}/>}
              </div>
            </>;
            return <li key={item.key}>{item.runId&&item.href?<Link href={item.href} prefetch={false} className="work-running-preview">{summary}</Link>
              :<div className="work-running-preview">{summary}</div>}</li>;
          })}</ul>}
      </section>}
      {view==='delivered' ? delivered : <>
        {(shownNeeds.length>0||shownReviews.length>0)&&<div className="work-rows" aria-label="Work items">
          {[...shownNeeds,...shownReviews].map(item=><div key={item.key}>{item.node}</div>)}
        </div>}
        {visibleCount===0&&viewKnown&&<div className="work-empty"><h2>{view==='needs'?'Nothing needs you right now':view==='review'?'Nothing is waiting for review':view==='running'?'No work running right now':'No active agent runs right now'}</h2><p>{view==='needs'?'Anything that needs a decision will appear here.':'Start a run from one of your agents. Its progress will appear here.'}</p><Link href="/workflows" className="btn-outline">Go to agents</Link></div>}
      </>}
      {view==='review'&&<div className="mt-4 text-right"><Link href="/review/new" className="text-secondary underline">New review</Link></div>}
      {view==='activity'&&<CompletedRunResults revision={revision} names={displayNames}/>}
      {productions}
      <div className="work-history-link"><Link href="/runs">Full run history →</Link></div>
    </>;
  }}/></WorkDisplayNames>;
}
