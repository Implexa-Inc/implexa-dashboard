/** Work's shared list. Existing readers and source-specific actions remain authoritative. */
import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { dashboardAccount } from '@/lib/dashboard-account';
import { loadNeedsYou, type NeedsYou } from '@/lib/needs-you';
import { loadInboxItems } from '@/lib/inbox';
import { readMyWorkflows, type MyWorkflowsRead } from '@/lib/workflow-catalog';
import { getReviewQueue, reviewQueueWarning, versionSummary, unresolvedIssueLabel } from '@/lib/review';
import { resolveWorkView, AGENTS_MANAGE_HREF } from '@/lib/navigation';
import { settleWithin } from '@/lib/landing';
import { listOutcomeProductions, type OutcomeProductionListLoad } from '@/lib/outcome-production-load';
import PageHeader from '@/components/page-header';
import WorkFeed,{WorkSource} from './_components/work-feed';
import OutcomeProductionsList from './_components/outcome-productions-list';
import InboxList from '../inbox/inbox-list';
import CoachOwnership from '../_components/coach-ownership';

export const dynamic = 'force-dynamic';
export default async function WorkPage({searchParams}: {searchParams?:Record<string,string|string[]|undefined>}) {
  const {session,profile}=await dashboardAccount();
  if(!session?.user) redirect('/login');
  if(!profile?.organization_id) redirect('/onboarding');
  const view=resolveWorkView(searchParams?.view);
  if(view==='agents') redirect(AGENTS_MANAGE_HREF);
  const previousRun = searchParams?.run;
  if (view === 'delivered' && typeof previousRun === 'string' && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(previousRun)) {
    redirect(`/runs/${previousRun}`);
  }
  const owned = readMyWorkflows(session.access_token);
  const productions = listOutcomeProductions(session.access_token);
  return <div className="app-page work-page"><div className="app-content">
    <PageHeader title="Work" actions={<Link href="/work/start" prefetch={false} className="btn-primary"><svg className="h-4 w-4" aria-hidden="true"><use href="/brand/tukido-icons.svg#plus"/></svg>Start work</Link>}>
      <p className="app-page-description">What your agents are producing, and what needs you.</p>
    </PageHeader>
    <WorkFeed view={view}
      delivered={view==='delivered'?<Suspense fallback={<p role="status" className="work-list-notice">Loading delivered work…</p>}><DeliveredView/></Suspense>:null}
      productions={<Suspense fallback={<p role="status" className="work-list-notice">Checking other work…</p>}><OtherWork productions={productions}/></Suspense>}>
      <Suspense fallback={null}><NeedsSource/></Suspense>
      <Suspense fallback={null}><ReviewSource owned={owned}/></Suspense>
    </WorkFeed>
    <Suspense fallback={null}><CoachOwnership owned={owned}/></Suspense>
  </div></div>;
}

async function NeedsSource(){
  const read=await settleWithin<NeedsYou|null>(loadNeedsYou(createClient()),10_000,null);
  const value:NeedsYou=read??{needGrant:[],missed:[],signIns:[],stalled:[],attentionItems:[],homeAttention:[],pendingReviews:0,homeCount:0,total:0,partial:true,truncated:false,unavailableSources:['needs_you_timeout']};
  return <WorkSource data={{kind:'needs',value}}/>;
}
async function ReviewSource({owned}:{owned:Promise<MyWorkflowsRead>}){
  const [read,library]=await Promise.all([
    settleWithin<Awaited<ReturnType<typeof getReviewQueue>> | null>(getReviewQueue(),10_000,null),
    owned,
  ]);
  const queue=read??{items:[],truncated:false,total:null,visibleCount:0,sources:{review_endpoint:'unavailable'},live:false} as const;
  return <WorkSource data={{kind:'review',value:{queue,
    names:Object.fromEntries(library.status==='ready'?library.workflows.map(agent=>[agent.slug,agent.name]):[]),
    warning:reviewQueueWarning(queue),
    reviewDetails:Object.fromEntries(queue.items.map(item=>[item.rootRunId,`${versionSummary(item)} · ${unresolvedIssueLabel(item.unresolvedIssueCount)}`])),
  }}}/>;
}

async function DeliveredView() {
  try {
    const items=await loadInboxItems(createClient(),40,undefined,{onlyDelivered:true});
    if(items.length)return <InboxList initialItems={items} basePath="/work?view=delivered" heading={null} workRows/>;
    return <div className="work-empty"><h2>No results on this page yet</h2><p>Delivered work appears here after a run.</p><Link href="/workflows" className="btn-outline">Go to agents</Link></div>;
  } catch {
    return <p role="status" className="work-list-notice">Couldn’t load delivered work. <a href="/work?view=delivered" className="underline">Try again</a></p>;
  }
}
async function OtherWork({productions}:{productions:Promise<OutcomeProductionListLoad>}) {
  const load=await productions;
  if(load.status==='absent'||load.status==='ready'&&load.productions.length===0) return null;
  return <section className="mt-6 rounded-lg border border-ink-800 p-4" aria-label="Multi-agent work">
    <h2 className="mb-3 text-ui font-medium">Multi-agent work</h2>
    <OutcomeProductionsList load={load}/>
  </section>;
}
