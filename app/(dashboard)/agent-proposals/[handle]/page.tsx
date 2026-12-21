import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { callBackend } from '@/lib/api';
import { agentActionContext, getAgentDetail } from '@/lib/agent-detail';
import { getAgentResume } from '@/lib/agent-discovery';
import { workflowRunInputs } from '@/lib/workflow-catalog';
import { proposalFields, proposalInstallation, readProposal, validProposalHandle } from '@/lib/agent-proposal';
import AgentResume from '../../_components/agent-resume';
import { ActivationCard } from '../../_components/activation-card';
import DesktopReview from './desktop-review';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Review a run', referrer: 'no-referrer' as const };

export default async function ProposalPage({ params: { handle } }: { params: { handle: string } }) {
  if (handle === 'reopen') return <main className="mx-auto max-w-2xl space-y-5 px-6 py-10">
    <h1 className="text-xl font-medium">Reopen your proposal</h1>
    <p>Return to your assistant and open the original link in this browser. No run started here.</p>
  </main>;
  if (!validProposalHandle(handle)) notFound();
  const { data: { session } } = await createClient().auth.getSession();
  if (!session?.user) redirect('/login');
  const jwt = session.access_token;
  const response = await callBackend(`/api/v2/me/agent-proposals/${handle}`, {
    jwt, signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  const review = readProposal(response, handle, session.user.id);
  const notice = (title: string, detail: string) => <main className="mx-auto max-w-2xl space-y-5 px-6 py-10">
    <h1 className="text-xl font-medium">{title}</h1>
    <p role="status" className="text-reading text-ink-300">{detail}</p>
    <Link href="/work" className="btn-outline inline-flex">View Work</Link>
  </main>;
  if (review.state === 'submitted') {
    if (review.runId) redirect(`/runs/${review.runId}`);
    return notice('Request received', 'Check Work for progress or reopen this proposal to see the result. You don’t need to submit it again.');
  }
  if (review.state === 'failed' || review.state === 'cancelled') {
    return notice(review.state === 'failed' ? 'File preparation failed' : 'File preparation was cancelled',
      'No run started. Check Work for details. Ask your assistant for a new proposal if you want to try again.');
  }
  if (review.state === 'expired') return notice('This proposal expired', 'Ask your assistant for a new proposal before running.');
  if (review.state !== 'review') return notice('Proposal unavailable', 'Check that you’re signed in with the same account and reopen the original link.');
  const { pin, name, outputs } = review;
  const resume = await getAgentResume(pin.workflowId, jwt);
  const blocked = () => notice('Check setup', 'We couldn’t verify this version, its inputs or your access. Check the agent in Marketplace and reopen this proposal.');
  if (resume.status !== 'found') return blocked();
  const agent = resume.agent;
  const installation = proposalInstallation(pin, agent);
  if (installation === 'blocked') return blocked();
  const render = (content: React.ReactNode) => <main className="mx-auto max-w-3xl space-y-6 px-6 py-10">
    <header className="space-y-2">
      <p className="text-secondary text-ink-400">Tukido proposal · {agent.version.number}</p>
      <h1 className="text-2xl font-medium">{name}</h1>
      <p className="text-secondary text-ink-400">Review the agent and its requirements. This link alone can’t start a run or access your files.</p>
      <p className="text-reading text-ink-300">{agent.job}</p>
      {outputs.length > 0 && <p className="text-reading text-ink-200">{outputs.join(' · ')}</p>}
      <p className="text-secondary text-ink-400">Codex on this Mac · No rental fee · Paid media off</p>
      <p className="text-secondary text-ink-400">Your AI plan and Tukido Work credits may apply.</p>
    </header>
    <DesktopReview handle={handle}>{content}</DesktopReview>
  </main>;
  if (installation === 'acquire') return render(<AgentResume agent={agent} surface="proposal" proposalAccountId={pin.accountId} />);
  const detail = await getAgentDetail(pin.workflowSlug, jwt, { source: agent.marketplaceSource });
  if (detail.status !== 'ready') return blocked();
  const { workflow, checklist } = detail.detail;
  const ctx = agentActionContext(detail);
  if (!checklist || ctx.statusUnavailable || ctx.pendingUpdate || ctx.revisePending
    || workflow.id !== pin.workflowId || workflow.source !== agent.marketplaceSource
    || ctx.slug !== pin.workflowSlug || ctx.workflowVersionId !== pin.workflowVersionId
    || ctx.inputContractDigest !== pin.inputContractDigest || !proposalFields(ctx.inputContract, pin)
    || checklist.slug !== pin.workflowSlug || checklist.setupContext?.accountId !== pin.accountId
    || checklist.setupContext.versionId !== pin.workflowVersionId
    || checklist.setupContext.requiredRouteClass !== 'headless') return blocked();
  return render(<ActivationCard key={handle} surface="setup" consumerMarketplace proposal={pin}
    checklist={checklist} runInputs={workflowRunInputs(workflow)} inFlight={ctx.inFlight}
    statusUnavailable={ctx.statusUnavailable} revisePending={ctx.revisePending}/>);
}
