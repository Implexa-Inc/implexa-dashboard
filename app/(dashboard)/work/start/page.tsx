import Link from 'next/link';
import {redirect} from 'next/navigation';
import PageHeader from '@/components/page-header';
import {dashboardAccount} from '@/lib/dashboard-account';
import {listOutcomeProductions} from '@/lib/outcome-production-load';
import OutcomeEntry from '../../_components/outcome-entry';
import {ChatPageAction} from '../../_components/tukido-chat-context';

export default async function StartWorkPage() {
  const {session,profile}=await dashboardAccount();
  if(!session?.user) redirect('/login');
  if(!profile?.organization_id) redirect('/onboarding');
  const readiness=await listOutcomeProductions(session.access_token);
  if(readiness.status==='absent') redirect('/workflows');

  return <div className="app-page"><div className="app-content">
    <Link href="/work" className="training-breadcrumb">← Work</Link>
    <PageHeader title="Start work" actions={<Link href="/workflows" className="btn-outline">Choose an agent</Link>}>
      <p className="app-page-description">Plan a job with the agents you already have.</p>
    </PageHeader>
    {readiness.status==='ready'
      ? <ChatPageAction section="Work" label="New work" action="Open work chat"><OutcomeEntry embedded/></ChatPageAction>
      : <p role="status">Couldn’t check whether planning is available. <Link href="/work/start" className="underline">Try again</Link></p>}
  </div></div>;
}
