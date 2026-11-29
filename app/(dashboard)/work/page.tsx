import {Suspense} from 'react';
import {redirect} from 'next/navigation';
import {createClient} from '@/lib/supabase/server';
import {dashboardAccount} from '@/lib/dashboard-account';
import {loadNeedsYou,type NeedsYou} from '@/lib/needs-you';
import {getMyAgents,type AgentsFeed} from '@/lib/agents-home';
import {listDismissedWorkflows,readMyWorkflows,type MyWorkflowsRead} from '@/lib/workflow-catalog';
import {getReviewQueue,reviewQueueWarning,versionSummary,unresolvedIssueLabel} from '@/lib/review';
import {resolveWorkView,AGENTS_MANAGE_HREF} from '@/lib/navigation';
import {settleWithin} from '@/lib/landing';
import {listOutcomeProductions,type OutcomeProductionListLoad} from '@/lib/outcome-production-load';
import PageHeader from '@/components/page-header';
import WorkFeed,{WorkSource} from './_components/work-feed';
import WorkStartAgents from './_components/work-start-agents';
import CoachOwnership from '../_components/coach-ownership';

export const dynamic='force-dynamic';
export default async function WorkPage({searchParams}:{searchParams?:Record<string,string|string[]|undefined>}) {
  const {session,profile}=await dashboardAccount();
  if(!session?.user)redirect('/login');
  if(!profile?.organization_id)redirect('/onboarding');
  const view=resolveWorkView(searchParams?.view);
  if(view==='agents')redirect(AGENTS_MANAGE_HREF);
  const previousRun=searchParams?.run;
  if(view==='delivered'&&typeof previousRun==='string'&&/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(previousRun)){
    redirect(`/runs/${previousRun}`);
  }

  const owned=readMyWorkflows(session.access_token);
  const agents=getMyAgents({getToken:async()=>session.access_token});
  const dismissed=view==='activity'?listDismissedWorkflows():Promise.resolve([]);
  const productions=listOutcomeProductions(session.access_token);
  return <div className="app-page work-page"><div className="app-content">
    <PageHeader title="Work"/>
    {view==='activity'&&<Suspense fallback={<WorkStartAgents agents={[]} loading/>}>
      <StartAgents agents={agents} owned={owned} dismissed={dismissed}/>
    </Suspense>}
    <WorkFeed view={view}>
      <Suspense fallback={null}><NeedsSource agents={agents}/></Suspense>
      <Suspense fallback={null}><ReviewSource owned={owned}/></Suspense>
      <Suspense fallback={null}><ProductionsSource productions={productions}/></Suspense>
    </WorkFeed>
    <Suspense fallback={null}><CoachOwnership owned={owned}/></Suspense>
  </div></div>;
}

async function StartAgents({agents,owned,dismissed}:{agents:Promise<AgentsFeed>;owned:Promise<MyWorkflowsRead>;
  dismissed:ReturnType<typeof listDismissedWorkflows>}){
  const [feed,library,archived]=await Promise.all([agents,owned,dismissed]);
  if(feed.status!=='ready')return <WorkStartAgents agents={[]} unavailable/>;
  const archivedSlugs=new Set(archived.map(agent=>agent.slug));
  const sources=new Map(library.status==='ready'?library.workflows.map(agent=>[agent.slug,agent.source]):[]);
  const available=[...new Map([...feed.active,...feed.needsActivation].map(agent=>[agent.slug,agent])).values()];
  return <WorkStartAgents agents={available.filter(agent=>!agent.isDraft&&!archivedSlugs.has(agent.slug)).map(agent=>({
    slug:agent.slug,name:agent.name,source:sources.get(agent.slug),ready:agent.state==='active',lastUsed:agent.lastRun?.ranAt,
  }))}/>;
}

async function NeedsSource({agents}:{agents:Promise<AgentsFeed>}){
  const read=await settleWithin<NeedsYou|null>(loadNeedsYou(createClient(),agents),10_000,null);
  const value:NeedsYou=read??{needGrant:[],missed:[],signIns:[],stalled:[],attentionItems:[],homeAttention:[],pendingReviews:0,homeCount:0,total:0,partial:true,truncated:false,unavailableSources:['needs_you_timeout']};
  return <WorkSource data={{kind:'needs',value}}/>;
}
async function ReviewSource({owned}:{owned:Promise<MyWorkflowsRead>}){
  const [read,library]=await Promise.all([settleWithin<Awaited<ReturnType<typeof getReviewQueue>>|null>(getReviewQueue(),10_000,null),owned]);
  const queue=read??{items:[],truncated:false,total:null,visibleCount:0,sources:{review_endpoint:'unavailable'},live:false} as const;
  return <WorkSource data={{kind:'review',value:{queue,
    names:Object.fromEntries(library.status==='ready'?library.workflows.map(agent=>[agent.slug,agent.name]):[]),
    warning:reviewQueueWarning(queue),
    reviewDetails:Object.fromEntries(queue.items.map(item=>[item.rootRunId,[versionSummary(item),unresolvedIssueLabel(item.unresolvedIssueCount)].filter(Boolean).join(' · ')])),
  }}}/>;
}
async function ProductionsSource({productions}:{productions:Promise<OutcomeProductionListLoad>}){
  return <WorkSource data={{kind:'productions',value:await productions}}/>;
}
