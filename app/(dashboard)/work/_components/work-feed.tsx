'use client';
import {createContext,useContext,useEffect,useRef,useState,type ReactNode,type Dispatch,type SetStateAction} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import LocalTime from '../../_components/local-time';
import {useShellActivityPublisher,WorkAttentionSync} from '../../_components/sidebar';
import {humanize} from '@/lib/inbox-items';
import type {NeedsYou} from '@/lib/needs-you';
import type {AttentionItem,RequiredAction} from '@/lib/attention';
import type {ReviewQueue} from '@/lib/review';
import {productionHold} from '@/lib/outcome-production';
import type {OutcomeProductionListLoad} from '@/lib/outcome-production-load';
import {liveWorkNotifications,workViewHref, type WorkView,type ShellNotification} from '@/lib/navigation';
import {LIVE_IN_FLIGHT_STATUSES,LIVE_NEEDS_YOU_STATUSES} from '@/lib/live-lifecycle-continuity';
import RunningAgents,{type LiveWorkRow} from '../../_components/running-agents';
import WorkItemRow, {type WorkRowStatus} from '../../_components/work-item-row';
import {useDeliveredRuns} from './use-delivered-runs';
import {coalesceUnstartedDrafts} from './outcome-productions-list';

export type WorkReviewData={queue:ReviewQueue;names:Record<string,string>;reviewDetails:Record<string,string>;warning:string|null};
type SourceState={needs:NeedsYou|null;review:WorkReviewData|null;productions:OutcomeProductionListLoad|null};
type WorkSourceData={kind:'needs';value:NeedsYou}|{kind:'review';value:WorkReviewData}|{kind:'productions';value:OutcomeProductionListLoad};
const SourceContext=createContext<Dispatch<SetStateAction<SourceState>>|null>(null);
const unreadNeeds:NeedsYou={needGrant:[],missed:[],signIns:[],stalled:[],attentionItems:[],homeAttention:[],pendingReviews:0,homeCount:0,total:0,partial:true,truncated:false,unavailableSources:[]};
const unreadQueue:ReviewQueue={items:[],truncated:false,total:null,visibleCount:0,sources:{},live:false};

function PublishWorkActivity({rows}:{rows:ShellNotification[]}){
  const publish=useShellActivityPublisher();
  const snapshot=JSON.stringify(rows);
  useEffect(()=>{publish?.('work',JSON.parse(snapshot) as ShellNotification[]);},[publish,snapshot]);
  return null;
}

/** The existing server sources stream independently into one list. */
export function WorkSource({data}:{data:WorkSourceData}){
  const update=useContext(SourceContext);
  useEffect(()=>{update?.(previous=>({...previous,[data.kind]:data.value}));},[data,update]);
  return null;
}

export default function WorkFeed({view,children}:{view:WorkView;children:ReactNode}){
  const [sources,setSources]=useState<SourceState>({needs:null,review:null,productions:null});
  return <SourceContext.Provider value={setSources}>{children}<WorkList view={view}
    needs={sources.needs??unreadNeeds} queue={sources.review?.queue??unreadQueue}
    names={sources.review?.names??{}} reviewDetails={sources.review?.reviewDetails??{}} warning={sources.review?.warning??null}
    productions={sources.productions??undefined} loadingProductions={sources.productions===null}
    loadingNeeds={sources.needs===null} loadingReview={sources.review===null}/></SourceContext.Provider>;
}

type WorkRow={
  key:string; title:string; detail?:string; at?:string|null; href?:string|null; action:string;
  phase:'needs'|'running'|'delivered'|'stopped'; status:WorkRowStatus;
  timeStyle?:'queued'|'waiting'|'started'|'delivered'|'progress'; progress?:{value:number;total:number}; lastProgressAt?:string|null;
};
const actionCopy:Record<RequiredAction, {label:string; detail:string}>={
  provide_information:{label:'Choose',detail:'Your agent needs your input to continue.'},
  grant_permission:{label:'Approve',detail:'Approve the access your agent needs.'},
  open_service:{label:'Sign in',detail:'Sign in to the service your agent needs.'},
  continue_work:{label:'Open run',detail:'Your agent needs you to continue the work.'},
  review_result:{label:'Review',detail:'A result needs your decision.'},
};
const runHref=(id:string)=>`/runs/${encodeURIComponent(id)}`;
const runDecisionHref=(id:string,anchor:'decision'|'recovery')=>`${runHref(id)}?keep=1#run-${anchor}-${id}`;
function rowTime({at,timeStyle,lastProgressAt}:Pick<WorkRow,'at'|'timeStyle'|'lastProgressAt'>){
  if(timeStyle==='queued')return 'Starts next';
  if(timeStyle==='progress')return lastProgressAt&&<>Last update <LocalTime iso={lastProgressAt}/></>;
  return at?<LocalTime iso={at} mode={timeStyle}/>:null;
}
const newest=(a:WorkRow,b:WorkRow)=>(Date.parse(b.at||'')||0)-(Date.parse(a.at||'')||0)||a.key.localeCompare(b.key);

function WorkSection({id,title,count,rows,children}:{id:string;title:string;count?:string;rows:WorkRow[];children?:ReactNode}){
  const [heldOrder,setHeldOrder]=useState<string[]|null>(null);
  const pointerInside=useRef(false);
  if(!rows.length&&!children)return null;
  // Keep existing rows in place while someone is reaching for an action.
  // Results that leave this section still disappear, and new rows can still arrive.
  const positions=heldOrder?new Map(heldOrder.map((key,index)=>[key,index])):null;
  const ordered=positions?[...rows].sort((a,b)=>(positions.get(a.key)??positions.size)-(positions.get(b.key)??positions.size)):rows;
  const shown=ordered;
  const rememberOrder=()=>setHeldOrder(previous=>previous??shown.map(row=>row.key));
  return <section className="work-section" aria-labelledby={`work-${id}-heading`}>
    <header className="work-section-head"><h2 id={`work-${id}-heading`}>{title}{count&&<span>{count}</span>}</h2></header>
    {rows.length>0&&<ul className="work-rows" onFocus={rememberOrder} onBlur={event=>{
      if(!pointerInside.current&&!event.currentTarget.contains(event.relatedTarget))setHeldOrder(null);
    }} onPointerEnter={()=>{pointerInside.current=true;rememberOrder();}} onPointerLeave={event=>{
      pointerInside.current=false;
      if(!event.currentTarget.contains(document.activeElement))setHeldOrder(null);
    }}>{shown.map(({key,...row})=><li key={key} data-phase={row.phase}>
      <WorkItemRow {...row} when={rowTime(row)}/>
    </li>)}</ul>}
    {children}
  </section>;
}

export function WorkList({view,needs,queue,names,reviewDetails,warning,productions,loadingNeeds=false,loadingReview=false,loadingProductions=false}:{
  view:WorkView;needs:NeedsYou;queue:ReviewQueue;names:Record<string,string>;reviewDetails:Record<string,string>;warning:string|null;
  productions?:OutcomeProductionListLoad;loadingNeeds?:boolean;loadingReview?:boolean;loadingProductions?:boolean;
}){
  const router=useRouter();
  const [revision,setRevision]=useState(0);
  const overview=view==='activity';
  const runningOnly=view==='running';
  const delivered=useDeliveredRuns(overview||view==='delivered',revision);
  const displayNames={...names,...needs.agentNames};
  const agentName=(slug:string|null,fallback='Agent')=>slug?(displayNames[slug]||humanize(slug)):fallback;

  function handleFinished(){
    setRevision(value=>value+1);
    router.refresh();
  }

  return <RunningAgents bare agentNames={displayNames} onFinished={handleFinished} renderList={(rows,status,retryRead)=>{
    const byRun=new Map(rows.flatMap(row=>row.runId?[[row.runId,row] as const]:[]));
    const stoppedRows:WorkRow[]=rows.flatMap(row=>row.stoppedByUser&&row.runId?[{
      key:row.runId,title:row.title,detail:row.title===row.agentName?'Stopped by you':`${row.agentName} · Stopped by you`,
      at:row.at,href:row.href,action:'Open run',phase:'stopped',status:'stopped',
    }]:[]);
    const stoppedIds=new Set(stoppedRows.map(row=>row.key));
    const titleFor=(id:string,slug:string|null)=>byRun.get(id)?.title??agentName(slug,'Agent result');
    const knownLive=status==='ready';
    const reviewUnavailable=!loadingReview&&(!queue.live||Object.values(queue.sources).includes('unavailable'));
    const needsUnavailable=!loadingNeeds&&needs.partial;
    const productionsUnavailable=productions?.status==='unavailable';
    const attentionUnavailable=!runningOnly&&(reviewUnavailable||needsUnavailable);
    const historyUnavailable=!runningOnly&&delivered.failed;
    const unread=status==='unavailable'||productionsUnavailable||attentionUnavailable||historyUnavailable;
    // Running's empty state depends on live and multi-agent work, independently of older review history.
    const capped=(productions?.status==='ready'&&productions.truncated)
      ||(!runningOnly&&((!loadingReview&&queue.truncated)||(!loadingNeeds&&needs.truncated)));
    const loading=status==='loading'||loadingProductions||(!runningOnly&&(loadingNeeds||loadingReview));
    const setupHref=(slug:string)=>`/workflows/${encodeURIComponent(slug)}/activate`;

    // Prefer the exact typed decision or fresh interruption to a cached result.
    const approvals=queue.items.filter(item=>item.reason==='approval'||item.holdKind==='approval_before_action');
    const attentionByRun=new Map<string,AttentionItem>();
    for(const item of [...needs.homeAttention,...needs.attentionItems]){
      if(!item.runId||item.resolvedAt||attentionByRun.has(item.runId))continue;
      const current=byRun.get(item.runId);
      if(item.sourceType==='stalled_run'&&current?.freshness==='fresh'&&!current.needsYou)continue;
      if(item.sourceType==='held_run'&&item.requiredAction==='review_result'
          && !approvals.some(review=>review.latestRunId===item.runId)
          && !current?.needsYou)continue;
      attentionByRun.set(item.runId,item);
    }
    const needByKey=new Map<string,WorkRow>();
    function addNeed(row:Omit<WorkRow,'phase'|'status'> & {status?:'needs'|'failed'|'interrupted'}){
      if(!stoppedIds.has(row.key)&&!needByKey.has(row.key)){
        const rowStatus=row.status??'needs';
        needByKey.set(row.key,{...row,phase:'needs',status:rowStatus,timeStyle:rowStatus==='needs'?'waiting':undefined});
      }
    }
    for(const [id,item] of attentionByRun){
      const copy=actionCopy[item.requiredAction]??{label:'View',detail:'This run needs your attention.'};
      const href=item.sourceType==='judge_block'?`${runHref(id)}?keep=1&attention=1#run-attention-${id}`
        :runDecisionHref(id,item.sourceType==='stalled_run'?'recovery':'decision');
      const stopped = item.sourceType==='stalled_run';
      addNeed({key:id,title:titleFor(id,item.agentSlug),detail:`${agentName(item.agentSlug,item.agentName||'Agent')} · ${stopped?'No progress was confirmed before interruption.':copy.detail}`,
        at:item.createdAt,href,action:copy.label,status:stopped?'interrupted':undefined});
    }
    for(const item of approvals){
      const id=item.latestRunId;
      if(byRun.get(id)?.interrupted||byRun.get(id)?.needsInput)continue;
      addNeed({key:id,title:titleFor(id,item.slug),detail:`${agentName(item.slug)} · Waiting for approval`,at:item.latestAt,
        href:runDecisionHref(id,'decision'),action:'Approve'});
    }
    for(const row of rows.filter(item=>item.needsYou)){
      const href=row.runId&&row.status==='action_available'?`${runHref(row.runId)}?keep=1&action=1#run-action-${row.runId}`
        :row.runId?runDecisionHref(row.runId,row.interrupted?'recovery':'decision'):row.href;
      const rowStatus = row.freshness==='fresh'
        ? row.status==='failed'||row.status==='start_failed'||row.status==='claim_expired'?'failed':row.interrupted?'interrupted':undefined
        : undefined;
      const action=!row.runId?'Agent runs':row.interrupted?'Open run':row.needsInput?'Add input'
        :row.status==='waiting_approval'||row.status==='action_available'?'Approve':'View';
      addNeed({key:row.runId??row.key,title:row.title,detail:[row.title===row.agentName?null:row.agentName,row.detail].filter(Boolean).join(' · '),at:row.at,href,status:rowStatus,action});
    }
    if(!knownLive)for(const item of needs.stalled){
      addNeed({key:item.id,title:titleFor(item.id,item.slug),detail:'Last recorded as interrupted.',at:item.at,href:runDecisionHref(item.id,'recovery'),action:'Open run',status:'interrupted'});
    }
    for(const item of needs.needGrant)addNeed({key:`grant:${item.slug}`,title:agentName(item.slug,item.name),detail:'Approve the access this agent needs.',href:setupHref(item.slug),action:'Approve'});
    for(const item of needs.setupQuestions??[]){
      const existing=needByKey.get(`grant:${item.slug}`);
      const detail=`${item.count} setup ${item.count===1?'question needs':'questions need'} your answer.`;
      if(existing){existing.detail=`${existing.detail} ${detail}`;}
      else addNeed({key:`setup:${item.slug}`,title:agentName(item.slug,item.name),detail,
        href:`/workflows/${encodeURIComponent(item.slug)}?tab=setup#agent-setup`,action:'Answer'});
    }
    for(const item of needs.signIns)addNeed({key:`signin:${item.domain}`,title:`${item.label||item.domain} needs a sign-in`,detail:item.who,href:setupHref(item.fixSlug),action:'Sign in'});
    for(const item of needs.missed)addNeed({key:`schedule:${item.id}`,title:agentName(item.slug,item.name),detail:item.failed?'Its schedule didn’t run.':`Check the schedule for ${item.when}.`,href:setupHref(item.slug),action:'View'});

    const inFlight=rows.filter(row=>LIVE_IN_FLIGHT_STATUSES.has(row.status)&&!needByKey.has(row.runId??row.key));
    const runningRows:WorkRow[]=inFlight.map((row:LiveWorkRow)=>({
      key:row.key,title:row.title,detail:[row.title!==row.agentName?row.agentName:null,row.detail].filter(Boolean).join(' · '),
      href:row.runId?row.href:null,action:'View',progress:row.progress,at:row.at,phase:'running',
      status:row.freshness==='fresh'?(row.status==='queued'?'queued':row.quiet?'quiet':'running')
        :(row.status==='queued'?'lastSeenQueued':'lastSeenRunning'),
      // A queued item with a run link can be an unconfirmed start awaiting owner Stop.
      // Only a new request without a run belongs in the "Starts next" queue.
      timeStyle:row.freshness!=='fresh'?undefined
        :row.quiet?'progress'
        :row.status==='running'?'started'
        :row.status==='queued'?(row.runId?'waiting':'queued'):undefined,
      lastProgressAt:row.lastProgressAt,
    }));
    const runningIds=new Set(inFlight.map(row=>row.runId??row.key));
    const reviewById=new Map<string,WorkRow>();
    const reviewAliases=new Set<string>();
    for(const item of queue.items){
      const id=item.latestRunId;
      if(approvals.includes(item)||needByKey.has(id)||needByKey.has(item.rootRunId)||runningIds.has(id)||stoppedIds.has(id))continue;
      reviewAliases.add(item.rootRunId);reviewAliases.add(id);
      reviewById.set(id,{key:id,title:titleFor(id,item.slug),detail:[agentName(item.slug),reviewDetails[item.rootRunId]].filter(Boolean).join(' · '),
        at:item.latestAt,href:runHref(id),action:'Review',status:'review',phase:'delivered',timeStyle:'delivered'});
    }
    for(const row of rows){
      const id=row.runId;
      if(row.status==='built'&&id&&!reviewAliases.has(id)&&!needByKey.has(id)){
        reviewById.set(id,{key:id,title:row.title,detail:'Agent update',at:row.at,href:runHref(id),action:'Review',status:'review',phase:'delivered',timeStyle:'delivered'});
      }
    }
    const coveredByWork=(id:string)=>reviewAliases.has(id)||reviewById.has(id)||needByKey.has(id)||runningIds.has(id)||stoppedIds.has(id);
    const recent:WorkRow[]=delivered.rows.filter(row=>!coveredByWork(row.id)).map(row=>{
      const title=titleFor(row.id,row.skill_slug);
      const agent=agentName(row.skill_slug);
      return {
        key:row.id,title,detail:[title!==agent?agent:null,row.outputName,row.review_status==='approved'?'Accepted':null].filter(Boolean).join(' · '),
        at:row.delivered_at??row.ran_at,href:runHref(row.id),action:'Open',status:row.status==='partial'?'partial':'delivered',phase:'delivered',timeStyle:'delivered',
      };
    });

    for(const production of productions?.status==='ready'?coalesceUnstartedDrafts(productions.productions):[]){
      const at=production.activityAt??production.children.flatMap(child=>[child.finishedAt,child.startedAt])
        .reduce<string|null>((latest,value)=>value&&(!latest||Date.parse(value)>Date.parse(latest))?value:latest,null);
      const row={key:`production:${production.id}`,title:production.goal,href:`/runs/productions/${encodeURIComponent(production.id)}`,at};
      const choice=production.blockers.some(block=>block.reasonCode==='document_choice_required');
      const hold=productionHold(production);
      if(choice)addNeed({...row,detail:'Choose a file to continue',action:'Choose'});
      else if(hold?.automatic)runningRows.push({...row,detail:hold.detail,action:'View',phase:'running',status:'running'});
      else if(hold)addNeed({...row,detail:hold.detail,action:'View'});
      else if(production.state==='running'&&!production.settled)runningRows.push({...row,detail:'Multi-agent work',action:'View',phase:'running',status:'running',
        progress:{value:production.progress.completedNodes,total:production.progress.totalNodes}});
      else if(production.settled&&['succeeded','partial'].includes(production.state))
        recent.push({...row,detail:'Multi-agent work',action:'Open',status:production.state==='partial'?'partial':'delivered',phase:'delivered',timeStyle:'delivered'});
      else if(production.state==='failed')addNeed({...row,detail:'Multi-agent work stopped before delivery.',action:'View',status:'failed'});
    }

    const needRows=[...needByKey.values()].sort(newest);
    const reviewRows=[...reviewById.values()].sort(newest);
    const deliveredRows=view==='review'?reviewRows:[...reviewRows,...recent];
    const needsComplete=!loadingNeeds&&!loadingReview&&!loadingProductions&&!needs.partial&&!needs.truncated&&knownLive&&!warning&&!reviewUnavailable
      && !productionsUnavailable&&!(productions?.status==='ready'&&productions.truncated);
    const knownRunning=inFlight.filter(row=>row.freshness==='fresh');
    const visibleRows=(overview?[...needRows,...runningRows,...deliveredRows,...stoppedRows]
      :view==='needs'?needRows:view==='running'?runningRows:deliveredRows).sort(newest);
    const title=overview?'Recent work':view==='needs'?'Needs you':view==='running'?'Running':view==='review'?'To review':'Delivered';
    const emptyCopy=overview?'No work yet. Pick an agent to start.':view==='needs'?'Nothing needs you right now.'
      :view==='running'?'No work running right now.':view==='review'?'Nothing is waiting for review.':'No delivered work yet.';
    const waitingOnHistory=(overview||view==='delivered')&&delivered.loading;
    const bellLive=liveWorkNotifications(rows.filter(row=>row.freshness==='fresh'&&
      (row.status==='finished'||row.status==='built')&&!needByKey.has(row.runId??row.key))
      .map(row=>({status:row.status,runId:row.runId,continuityId:row.key,headline:row.title,finishedAt:row.at})),
      LIVE_NEEDS_YOU_STATUSES,LIVE_IN_FLIGHT_STATUSES,Date.now());
    const notices:ShellNotification[]=[
      ...needRows.map(row=>({id:`work:${row.key}`,section:'needs' as const,phase:'needs' as const,label:`${row.title} · Needs you`,href:row.href||workViewHref('needs')})),
      ...runningRows.filter(row=>!inFlight.some(item=>item.key===row.key&&item.freshness!=='fresh')).map(row=>({
        id:`work:${row.key}`,section:'activity' as const,phase:row.status==='queued'?'queued' as const:'running' as const,
        label:`${row.title} · ${row.status==='queued'?'Queued':'In progress'}`,href:row.href||workViewHref('running'),
      })),
      ...bellLive,
    ];
    const olderResults=(overview||view==='delivered')&&(delivered.loadMore||delivered.olderStatus)?<>
      {delivered.loadMore&&<button type="button" className="btn-outline work-load-more" disabled={delivered.loading}
        onClick={()=>void delivered.loadMore?.(coveredByWork)}>
        {delivered.olderStatus==='loading'?'Loading older results…':'Load older results'}
      </button>}
      {delivered.olderStatus==='covered_batch'&&<p role="status" className="work-list-notice">No additional results in this batch.</p>}
      {delivered.olderStatus==='end'&&<p role="status" className="work-list-notice">You’ve reached the end of your results.</p>}
    </>:null;
    return <>
      <WorkAttentionSync badge={!loadingNeeds?{count:needRows.length,complete:needsComplete}:undefined} running={status==='loading'?undefined:knownLive?knownRunning.length:null}/>
      {knownLive&&!loadingNeeds&&<PublishWorkActivity rows={notices}/>}
      {!overview&&<Link href="/work" className="work-back">← All work</Link>}
      {(loading||(waitingOnHistory&&delivered.olderStatus!=='loading'))&&<p role="status" className="work-list-notice">Checking work…</p>}
      {(unread||capped)&&<div role="status" className="work-read-warning">
        <svg aria-hidden="true"><use href="/brand/tukido-icons.svg#alert"/></svg>
        <div><strong>{unread?'Some work couldn’t be checked.':'Showing the most recent work.'}</strong>
          <p>{status==='unavailable'?'Live status is unavailable. ':''}{unread?'Known work stays visible.':'The full list is longer.'}</p></div>
        {unread&&<button type="button" className="btn-outline work-row-action" onClick={()=>{
          if(status==='unavailable')retryRead();
          if(historyUnavailable)void delivered.retry(coveredByWork);
          if(attentionUnavailable||productionsUnavailable)router.refresh();
        }}>Try again</button>}
      </div>}
      <WorkSection id={overview?'list':view} title={title} rows={visibleRows}
        count={view==='needs'&&needRows.length?`${needRows.length}${needsComplete?'':'+'}`:undefined}>
        {olderResults}
      </WorkSection>
      {!visibleRows.length&&!loading&&!waitingOnHistory&&!unread&&!capped&&<p className="work-empty-line">{emptyCopy}</p>}
    </>;
  }}/>;
}
