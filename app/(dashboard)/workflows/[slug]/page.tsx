/**
 * /workflows/[slug] - one agent's everything-page, split into tabs (the
 * 2-section redesign: Your Agents -> this page). Header carries the primary
 * actions (Activate / Run now / Pause). The depth lives in three tabs:
 *   Overview - the step chain, where it can run, what you get, schedule, changelog
 *   Runs     - this agent's runs as colored todos (output pop-up + feedback inline)
 *   Setup    - the config interview + connection health + "tell Claude to change it"
 *
 * EVERYTHING the page needs arrives in ONE authenticated envelope read
 * (lib/agent-detail.ts → GET /api/v2/me/agents/:slug/detail): workflow (with
 * owner-privacy and installed-version authority applied server-side),
 * checklist, this agent's connection warnings, the owner/private grade, judge
 * policy, schedules, the Runs-tab rows, and raw run/revise lifecycle rows.
 * This replaced a ~9-request serial waterfall (two of which computed the
 * caller's ENTIRE roster to extract one agent's slice). The page still derives
 * queued/running + revise-pending itself from the raw lifecycle rows, so no
 * truth moves server-side. The marketplace discovery probe runs in parallel
 * with the envelope; the schedule-only fallback (no visible workflow) keeps
 * its RLS reads.
 *
 * ?source=web-seed|generated selects the catalog source; ?tab= deep-links a tab.
 */

import AgentDisplayMetrics from '../../_components/agent-display-metrics';
import Link from 'next/link';
import { BackendError, callBackend } from '@/lib/api';
import { publishedRunOption } from '@/lib/manager-training-run-preflight';
import { notFound, redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { readUserProfile } from '@/lib/profile-read';
import { listMyWorkflows, workflowRunInputs } from '@/lib/workflow-catalog';
import { getAgentDetail, agentActionContext, agentPageReadMode } from '@/lib/agent-detail';
import { remoteSafety } from '@/lib/remote-safety';
import { loadInboxItems } from '@/lib/inbox';
import { desktopAppLive, appActivateUrl } from '@/lib/app-links';
import { MarketplaceSpecialistConnections } from '../../_components/specialist-agents';
import AgentOverview,{AgentInputSummary} from '../../_components/agent-overview';
import AgentListingCover from '../../_components/agent-listing-cover';
import { isAgentShareId } from '@/lib/agent-share';
import ShareAgentButton from '../../_components/share-agent-button';
import AgentPageHeader from '../../_components/agent-page-header';
import AgentReadiness from '../../_components/agent-readiness';
import { missingRequiredApiKeys } from '@/lib/agent-readiness-requirements';
import AgentNameEditor from '../../_components/agent-name-editor';
import { RemoteSafetyBadge } from '../../_components/remote-safety-badge';
import { ConnectionAttentionBanner } from '../../_components/connection-attention-banner';
import AgentActions from '../../_components/agent-actions';
import AgentPauseToggle from '../../_components/agent-pause-toggle';
import NotInApp from '../../_components/not-in-app';
import AgentTabs, { type TabDef } from '../../_components/agent-tabs';
import InboxList from '../../inbox/inbox-list';
import BackLink from '../../_components/back-link';
import AgentSetupCard from '../../_components/agent-setup-card';
import ScheduleManager from '../../_components/schedule-manager';
import { ActivationCard } from '../../_components/activation-card';
import AgentLearningsCard from '../../_components/agent-learnings-card';
import AgentExecutorPreference from '../../_components/agent-executor-preference';
import { ImplexaJudgePolicy } from '../../_components/implexa-judge-policy';
import AgentFeedback from '../../_components/agent-feedback';
import AgentEditButton from '../../_components/agent-edit-button';
import AgentDefinitionReview from '../../_components/agent-definition-review';
import AgentUpdateGate, { ProposedAgentUpdateGate } from '../../_components/agent-update-gate';
import ReviseLandedPoller from '../../_components/revise-landed-poller';
import StepRow from '../../_components/step-row';
import ExtendChain from '../../_components/extend-chain';
import GradeBadge from '../../_components/grade-badge';
import { isPausableRoutine } from '@/lib/schedule-trigger';
import { getAgentResume, trainerDiscoveryStatus } from '@/lib/agent-discovery';
import AgentResume from '../../_components/agent-resume';
import MarketplaceReport from '../../_components/marketplace-report';
import {preparedTrainingTestQuery} from '@/lib/manager-training-run-preflight';
import ForkRunCta from '@/app/s/run/[token]/fork-run-cta';

export const dynamic = 'force-dynamic';

type Routine = {
  id: string;
  skill_slug: string;
  schedule_nl: string;
  cron_expression: string | null;
  trigger_type?: string | null;
  fire_at?: string | null;
  status: 'active' | 'paused' | 'failed';
  last_run_at: string | null;
  run_count: number;
  destination: { type: string; target?: string };
  /** Claude Code scheduled-task id — enables the "Open in Claude" deep link. */
  claude_task_id: string | null;
};

function rel(iso: string | null): string {
  if (!iso) return 'never';
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString();
}

export default async function WorkflowDetailPage({
  params,
  searchParams,
}: {
  params: { slug: string };
  searchParams: { followUp?: string; reviewVersion?: string; chatRun?: string; team?: string; checkPublished?: string; source?: string; shared?: string; run?:string; fromApp?: string; tab?: string; legacy?: string; trainingPreparationId?:string;trainingPreparationDigest?:string };
}) {
  if(searchParams.legacy){const query=new URLSearchParams(Object.entries(searchParams).filter(([key,value])=>key!=='legacy'&&typeof value==='string') as Array<[string,string]>);redirect(`/workflows/${encodeURIComponent(params.slug)}${query.size?'?'+query:''}`);}
  const supabase = createClient();
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user) redirect('/login');
  const trainingTest=preparedTrainingTestQuery(searchParams.trainingPreparationId,searchParams.trainingPreparationDigest);
  if(trainingTest.state==='invalid')return <main className="mx-auto max-w-3xl px-6 py-10"><h1 className="text-xl font-medium">Training test unavailable</h1><p role="alert" className="text-reading mt-3">This test link is incomplete. Return to Training and prepare the current private update again. Nothing has started.</p><Link href={`/training/${encodeURIComponent(params.slug)}`} className="mt-4 inline-block underline">Return to Training</Link></main>;
  const profile = await readUserProfile(supabase
    .from('users').select('id, organization_id').eq('id', session.user.id));
  if (!profile?.organization_id) redirect('/onboarding');

  // ONE ENVELOPE, OWNER-SCOPED AND ALWAYS FRESH (cache: 'no-store'). The
  // backend resolves the workflow with the same owner-first source preference
  // the old probe chain had (2026-07-18 founder report: a landed revise must
  // show immediately — the envelope read is never cached), applies the private-
  // workflow visibility gate, and pins the installed version authority. The
  // marketplace discovery probe used to be a SERIAL hop in front of everything;
  // it now runs in parallel with the envelope and simply wins when the agent is
  // a marketplace one.
  const sharedId = searchParams.shared;
  if (sharedId !== undefined && !isAgentShareId(sharedId)) notFound();
  const detailPromise = getAgentDetail(params.slug, session.access_token, { source: searchParams.source });
  const resume=trainingTest.state==='prepared'?null:await getAgentResume(sharedId || params.slug,session.access_token);
  const detailResult = await detailPromise;

  // A readable public/acquisition projection remains useful if the deeper detail is absent.
  const scopedDetail = sharedId && detailResult.status === 'ready'
    && (detailResult.detail.workflow.id !== sharedId || detailResult.detail.workflow.source !== searchParams.source)
    ? { status: 'not_found' as const }
    : detailResult;
  const readMode=agentPageReadMode(scopedDetail,resume);
  if (searchParams.checkPublished !== undefined && (searchParams.checkPublished !== '1'
      || searchParams.source !== 'generated' || sharedId !== undefined || searchParams.run !== undefined
      || searchParams.fromApp !== undefined || trainingTest.state === 'prepared'
      || readMode.mode !== 'detail' || (resume?.status === 'found' && resume.agent.blockedByBuyer))) {
    return <main className="app-page"><h1>Published version unavailable</h1>
      <p role="alert">Reopen the agent from Setup to check its published version. Nothing has started.</p>
      <BackLink fallback="/workflows" label="Back to your agents"/></main>;
  }
  if (resume?.status === 'found' && resume.agent.blockedByBuyer) {
    return <main className="app-page agent-resume-page"><h1>{resume.agent.name}</h1>
      <AgentResume agent={resume.agent}/><BackLink fallback="/workflows" label="Back to your agents"/>
    </main>;
  }
  if (readMode.mode === 'public') {
    if (sharedId && readMode.agent.id !== sharedId) notFound();
    return <AgentResume agent={readMode.agent} detailUnavailable/>;
  }
  // A FAILED READ IS NOT A MISSING AGENT. 'unavailable' used to fall through to
  // the schedule-only branch below, which calls notFound() when the agent has
  // no schedule row — so a backend blip told the owner their agent had been
  // deleted. The reader distinguishes not_found from unavailable precisely so
  // this branch can, and the schedule-only fallback stays reserved for its real
  // case: a scheduled SKILL that genuinely is not in the workflow catalog.
  if (readMode.mode === 'unavailable') {
    return (
      <main className="app-page agent-resume-page">
        <div className="mx-auto max-w-4xl rounded-md border border-amber-500/30 bg-amber-500/10 p-4">
          <h1 className="text-lg font-semibold text-ink-50">Agent status unavailable</h1>
          <p role="alert" className="mt-2 text-reading text-state-needs">
            We could not load <code className="font-mono">{params.slug}</code> right now. This does not mean the agent
            is gone — the read failed. Reload to try again.
          </p>
          <p className="mt-3 text-reading"><BackLink fallback="/workflows" label="Back to your agents" /></p>
        </div>
      </main>
    );
  }

  const detail = detailResult.status === 'ready' ? detailResult.detail : null;
  const workflow = detail?.workflow ?? null;
  if (sharedId && (workflow?.id !== sharedId || workflow.source !== searchParams.source)) notFound();

  // Not in the workflow catalog — but it may still be a scheduled SKILL the user
  // scheduled/paused (a skill isn't a "workflow", so the catalog read 404s). Open
  // a minimal agent page built from its schedule so Pause/Resume + runs still work,
  // instead of a dead 404 when someone clicks a paused agent.
  if (!workflow) {
    const [{ data: schedRows }, skillRuns] = await Promise.all([
      supabase
        .from('scheduled_skills')
        .select('id, skill_slug, schedule_nl, cron_expression, status, last_run_at, run_count, destination, claude_task_id, trigger_type, fire_at')
        .eq('skill_slug', params.slug)
        .order('created_at', { ascending: false }),
      loadInboxItems(supabase, 20, params.slug),
    ]);
    const sched = (schedRows as Routine[]) || [];
    if (sched.length === 0) notFound();
    if (searchParams.run && searchParams.run !== '1' && skillRuns.some(row => row.id === searchParams.run)) {
      redirect(`/runs/${encodeURIComponent(searchParams.run)}`);
    }
    const pausable = sched.find((r) => (r.status === 'active' || r.status === 'paused') && isPausableRoutine(r)) || null;
    const niceName = params.slug.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    return (
      <main className="app-page agent-resume-page">
        <div className="app-content">
          <nav className="text-secondary text-ink-500 mb-6"><BackLink fallback="/workflows" label="Back" /></nav>
          <header className="mb-6 flex items-start justify-between gap-4 flex-wrap">
            <div className="min-w-0">
              <h1 className="text-2xl font-semibold tracking-tight text-ink-50">{niceName}</h1>
              <code className="text-micro text-ink-500 font-mono block mt-2">{params.slug}</code>
            </div>
            {pausable && (
              <AgentPauseToggle routineId={pausable.id} initialStatus={pausable.status} />
            )}
          </header>

          <div className="card mb-6">
            <h2 className="text-ui font-medium uppercase tracking-wide text-ink-500 mb-3">Schedule</h2>
            <ul className="space-y-3 text-secondary">
              {sched.map((r) => (
                <li key={r.id}>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-ink-200">{r.schedule_nl}</span>
                    <span className={`text-secondary font-semibold uppercase tracking-wider px-2 py-0.5 rounded ${
                      r.status === 'active'
                        ? 'bg-emerald-500/15 text-state-ok'
                        : r.status === 'paused'
                          ? 'bg-amber-500/15 text-state-needs'
                          : 'bg-rose-500/15 text-state-fail'
                    }`}>{r.status}</span>
                  </div>
                  <div className="text-secondary text-ink-400 mt-0.5">
                    {r.run_count} run{r.run_count === 1 ? '' : 's'} · last {rel(r.last_run_at)}
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <h2 className="text-ui font-medium uppercase tracking-wide text-ink-500 mb-3">Runs</h2>
          {skillRuns.length === 0 ? (
            <p className="text-reading text-ink-500 italic">No runs yet.</p>
          ) : (
            <InboxList initialItems={skillRuns} heading={null} />
          )}
        </div>
      </main>
    );
  }

  // Schedules, this agent's runs (same colored-todo machinery as Home), and the
  // judge policy all arrived in the envelope — mapped through the SAME helpers
  // the old per-source reads used (buildInboxItems, mapActivationChecklist), so
  // each tab shows exactly what it showed before.
  const agentRuns = detail!.runs;
  // Bookmarked result links used ?run=<id>. Keep ?run=1 for the new-run form.
  if (searchParams.run && searchParams.run !== '1' && agentRuns.some(row => row.id === searchParams.run)) {
    redirect(`/runs/${encodeURIComponent(searchParams.run)}`);
  }
  const judgePolicy = detail!.judgePolicy;
  const routines: Routine[] = detail!.routines;
  // The routine to Pause/Resume from the header (the live one, if any).
  const pausableRoutine = routines.find((r) => (r.status === 'active' || r.status === 'paused') && isPausableRoutine(r)) || null;
  // The routine the inline ScheduleManager edits: the live clock if any (regardless
  // of status, so a 'failed' one is still editable), else null → on-demand agent.
  const scheduleRoutine = pausableRoutine || routines.find((r) => isPausableRoutine(r)) || null;

  // Connection health for THIS agent (envelope-scoped — the full-roster
  // /me/connections read is gone from this page).
  //
  // UNAVAILABLE IS NOT HEALTHY. An unreadable connection registry produces the
  // same empty warning list as a genuinely healthy agent, so silence here used
  // to mean "we checked and it's fine" when it actually meant "we never got to
  // look". The two now render differently and the unreadable one blocks the
  // run actions that depend on a reachable account.
  const connWarnings = detail!.connectionWarnings;
  const connectionsUnavailable = detail!.isUnavailable('connections');
  // Same problem, worse consequence: a checklist we could not read used to
  // fall through to `checklist === null`, which the Activate/Run controls treat
  // as "not in your library yet" and render as an actionable Activate button.
  // That offers to activate an agent whose readiness nobody verified.
  const activationUnavailable = detail!.isUnavailable('activation');
  const judgeUnavailable = detail!.isUnavailable('judge_policy');
  const gradeUnavailable = detail!.isUnavailable('grade');
  // Same class again: an unreadable run list renders as "No runs yet" and an
  // unreadable schedule list as "runs on demand". Both are assertions about
  // this agent that the failed read cannot support.
  const runsUnavailable = detail!.isUnavailable('runs');
  const schedulesUnavailable = detail!.isUnavailable('schedules');
  // A failed lifecycle read is not evidence that no run/edit is pending. Treat
  // it as an action-safety dependency: otherwise a transient backend/transport
  // failure hides the queued edit and offers both Run now and Edit Agent again.
  const lifecycleUnavailable = detail!.isUnavailable('lifecycle');
  // Any section whose failure makes the primary action unsafe to offer.
  const discoveryUnavailable=readMode.mode==='detail'&&readMode.discoveryUnavailable;
  const marketplaceAgent=resume?.status==='found'?resume.agent:null;
  const discoveryStatus=trainerDiscoveryStatus(marketplaceAgent);
  const actionsBlocked = activationUnavailable || connectionsUnavailable || lifecycleUnavailable||discoveryUnavailable;
  const safety = remoteSafety(workflow);
  const boundCount = workflow.steps.filter((s) => s.ref && !s.gap).length;

  // Activation state drives the primary action: Activate (not yet on) vs Run now
  // (queues a run-request that Claude Code picks up). Null (agent not in the
  // user's library yet) falls back to the Activate path.
  const checklist = detail!.checklist;
  const outputReadiness = checklist?.executionOutputReadiness;
  const isActive = checklist?.state === 'active';
  const canRunThroughNativeSetup = marketplaceAgent?.nativeFirstRun === true
    && marketplaceAgent.acquisition?.lifecycle === 'installed'
    && marketplaceAgent.acquisition.pinnedVersionId === workflow.workflow_version_id
    && (['Needs setup', 'Ready'].includes(marketplaceAgent.readiness.state)
      || (marketplaceAgent.readiness.state === 'Blocked' && marketplaceAgent.readiness.reason === 'desktop_readiness_not_proven'));
  const blockedByMarketplaceSetup = !!marketplaceAgent
    && marketplaceAgent.readiness.state !== 'Ready' && !canRunThroughNativeSetup;
  const pendingQuestions = checklist?.pendingQuestions ?? 0;
  // Required-only — the same predicate Run gates on, so Overview can never claim
  // "ready" while Run would stop you. Falls back to the total on an older backend
  // (before blockingQuestions existed), which is the pre-change behaviour.
  const blockingQuestions = checklist?.blockingQuestions ?? pendingQuestions;
  const optionalQuestions = checklist?.optionalQuestions ?? 0;
  // The ONE authoritative requirements list, server-computed (the dashboard used
  // to detect these itself from a hand-copied table that had already drifted).
  // Server-side we only know whether a KEY EXISTS on the machine, never whether
  // THIS agent is granted it (grants are local-only). So the Overview line reports
  // the weaker, honest claim; the per-agent truth is resolved client-side inside
  // the requirements panel, which keeps its row actionable until the grant lands.
  const reqServices = checklist?.requirements?.services ?? [];
  const missingServices = missingRequiredApiKeys(reqServices);
  // Setup-tab dot = the unanswered config questions you can clear in that tab.
  // (A signed-out account gets its own loud banner above the tabs.)
  const setupAttention = pendingQuestions > 0;

  // In-flight state for THIS agent, so the primary action reflects reality on
  // open (not always "Run now"): a queued run (pending run_request the drainer
  // hasn't picked up) → "Queued"; one it has picked up, or a live skill_run →
  // "Running". RLS-scoped; bounded to a 12h window so a stuck/abandoned request
  // doesn't pin the button forever. Best-effort — any error just falls back to
  // the normal Run-now button.
  const {inFlight,revisePending}=agentActionContext(detailResult);

  // ── tab panels (server-rendered, handed to the client tab shell) ──

  // What the user needs on their side before running (paid services + the free
  // tools we auto-install), derived from the agent's steps.

  // The proof-layer grade (run_outcome_ledger, 0091), from the envelope. The
  // backend applies the same owner/public visibility the /me/agents roster read
  // used to (private for roster agents, min-N-gated public otherwise) — for ONE
  // slug, without computing the roster. Null when there isn't a real grade yet —
  // the page still refuses to flatter a thin history.
  const grade = detail!.grade;

  // Chain detection + "add a step" candidates. A chain = ≥2 workflow-ref steps.
  // For one, offer to extend it (the cycle-checked path): the user's OTHER agents,
  // minus this chain and the agents already in it. Only fetched when it's a chain.
  const chainHopSlugs = new Set(
    workflow.steps.filter((s) => s.kind === 'workflow' && s.ref?.slug).map((s) => s.ref!.slug),
  );
  const isChain = chainHopSlugs.size >= 2;
  let chainCandidates: Array<{ slug: string; source: string; name: string }> = [];
  if (isChain) {
    // Chain-only extra read; passes the session token so the helper does not
    // re-run getSession().
    const mine = await listMyWorkflows(session.access_token);
    chainCandidates = mine
      .filter((w) => w.slug !== workflow.slug && !chainHopSlugs.has(w.slug))
      .map((w) => ({ slug: w.slug, source: w.source, name: w.name }));
  }

  // WHICH TAB — resolved server-side from ?tab= (deep links preserved), with a
  // safe fallback to Overview. Only this panel's tree is built and serialized;
  // the other two used to ride every page view even though one tab is visible.
  const tabKeys = ['overview', 'runs', 'setup'];
  const activeTab = searchParams.tab && tabKeys.includes(searchParams.tab) ? searchParams.tab : 'overview';
  const managedRuntimeSetup = checklist?.managedRuntimeSetup === true;
  const managedSetupContext = managedRuntimeSetup && checklist?.setupContext?.versionId === workflow.workflow_version_id
    ? checklist?.setupContext : null;
  const openRunForm = searchParams.run === '1'
    || (canRunThroughNativeSetup && searchParams.fromApp === '1' && sharedId === marketplaceAgent.id);
  const completingFirstRunSetup = canRunThroughNativeSetup && activeTab === 'setup'
    && openRunForm && !isActive;

  const canTrain = detail!.canInspectOwnLearningInfluence === true;
  const setupHref=`/workflows/${encodeURIComponent(workflow.slug)}?${new URLSearchParams({...(searchParams.source?{source:searchParams.source}:{}),tab:'setup'})}`;

  const canCheckPublication = canTrain && workflow.source === 'generated' && !!workflow.workflow_version_id
    && !workflow.recipient_private_install && (!marketplaceAgent || marketplaceAgent.ownership === 'Owned');
  if (searchParams.checkPublished === '1') {
    const publishedPage = (content: React.ReactNode) => <main className="app-page mx-auto max-w-3xl">
      <Link href={setupHref} className="text-reading text-ink-300 underline">Back to Setup</Link>
      <h1 className="mt-6 text-2xl font-medium">{workflow.name}</h1>
      <div className="card mt-5 space-y-4">{content}</div>
    </main>;
    if (!canCheckPublication) return publishedPage(<p role="alert">Only the publisher can check this version.</p>);
    if (actionsBlocked || runsUnavailable || judgeUnavailable || outputReadiness === 'unavailable' || !checklist) {
      return publishedPage(<p role="alert">Tukido couldn’t check setup and recent work. Refresh to try again.</p>);
    }
    if (inFlight || revisePending) return publishedPage(<p role="status">Wait for the current work or edit to finish before testing another version.</p>);
    if (!isActive || outputReadiness || blockingQuestions || missingServices.length
        || managedRuntimeSetup || workflow.update_available) {
      return publishedPage(<p role="alert">Check this agent’s setup and version before testing the published release. Nothing has started.</p>);
    }
    let option;
    try {
      const result = await callBackend(`/api/v2/agent-training/agents/${encodeURIComponent(workflow.slug)}?scope=published`,
        { jwt: session.access_token, signal: AbortSignal.timeout(30000) });
      option = publishedRunOption(result, workflow.id, workflow.workflow_version_id!);
    } catch (error) {
      if (error instanceof BackendError && error.status === 404 && error.body?.reason === 'not_found') {
        return publishedPage(<p role="status">There’s no separate published release eligible for this check.</p>);
      }
    }
    if (!option) return publishedPage(<p role="alert">Tukido couldn’t verify the published version. Refresh to try again. Nothing has started.</p>);
    return publishedPage(<>
      <h2 className="text-xl font-medium">Test published version {option.versionNumber}</h2>
      <p className="text-reading">This run uses the release available to customers. Your installed version {workflow.version} and its training stay in place.</p>
      <p className="text-reading text-ink-300">Choose fresh inputs. Existing agent permissions and standing instructions still apply. You’ll review the inputs before starting.</p>
      <AgentActions key={session.user.id + option.publishedRunCheck.snapshotDigest} align="start"
        slug={workflow.slug} name={workflow.name} source={workflow.source} isActive={isActive}
        presentation="dock" runLabel="Review inputs" requiresLocal={checklist.requiresLocal}
        pendingQuestions={pendingQuestions} blockingQuestions={blockingQuestions}
        workflowVersionId={option.publishedRunCheck.versionId} activeVersionNumber={option.versionNumber}
        inputContract={option.inputContract} inputContractDigest={option.inputContractDigest}
        publishedTarget={{ judgePolicy, accountId: session.user.id, agentFamilyId: option.agentFamilyId, pin: option.publishedRunCheck }}/>
    </>);
  }

  const hasTrackRecord=!!grade&&grade.runs>0||Number(workflow.build_evidence?.provenSteps)>0||Number(workflow.build_evidence?.verifiedSteps)>0;
  const trustDetails=<>      <details className="proof-disclosure mb-6"><summary><span>Run history and checks</span><span className="ml-3 inline-flex flex-wrap items-center gap-2 text-secondary font-normal text-ink-300">{grade && <span>Delivered {Math.round(grade.rate * 100)}% across {grade.runs} real run{grade.runs === 1 ? '' : 's'}</span>}<RemoteSafetyBadge safety={safety} size="xs" /></span></summary><div className="mt-5">
      {/* Build evidence — whether this agent was assembled from parts that
          have actually delivered in real runs, not merely from semantic matches. */}
      {workflow.build_evidence && workflow.build_evidence.status !== 'pending' && (
        <div className="card mb-6">
          <h2 className="text-ui font-medium uppercase tracking-wide text-ink-500 mb-1">Build evidence</h2>
          {Number(workflow.build_evidence.provenSteps || 0) > 0 ? (
            <p className="text-reading text-ink-200">
              Real-run evidence on <span className="font-semibold text-ink-50">{workflow.build_evidence.provenSteps}</span> step{workflow.build_evidence.provenSteps === 1 ? '' : 's'}
              {Number(workflow.build_evidence.verifiedSteps || 0) > 0 ? (
                <> · <span className="text-state-ok">{workflow.build_evidence.verifiedSteps} verified</span></>
              ) : null}
              {Number(workflow.build_evidence.patternSteps || 0) > 0 ? (
                <> · <span className="text-state-ok">{workflow.build_evidence.patternSteps} adapted from delivered agents</span></>
              ) : null}
              <span className="text-ink-500">. Unproven matches can still inspire steps, but they do not count as proof.</span>
            </p>
          ) : (
            <p className="text-reading text-ink-400">
              New agent — no proven run history yet. Tukido will learn from verified runs and feedback after this runs.
            </p>
          )}
        </div>
      )}

      {/* Track record — the proof-layer grade, graded on real runs (0091). */}
      {grade && (
        <div className="card mb-6 flex items-center justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <h2 className="text-ui font-medium uppercase tracking-wide text-ink-500 mb-1">Track record</h2>
            <p className="text-reading text-ink-200">
              Delivered <span className="font-semibold text-ink-50">{Math.round(grade.rate * 100)}%</span> across {grade.runs} real run{grade.runs === 1 ? '' : 's'}.
              <span className="text-ink-500"> Graded on what actually happened, not a benchmark.</span>
            </p>
          </div>
          <GradeBadge grade={grade} />
        </div>
      )}

      {/* Remote verdict explainer */}
      <div className="card mb-6">
        <div className="flex items-center justify-between gap-3 flex-wrap mb-2">
          <h2 className="text-ui font-medium uppercase tracking-wide text-ink-500">Where this can run</h2>
          <RemoteSafetyBadge safety={safety} size="xs" />
        </div>
        <p className="text-reading text-ink-200">{safety.reason}</p>
        {safety.estimated && (
          <p className="text-reading text-ink-500 mt-2">
            Estimated from the step chain. The authoritative verdict comes from the watchdog once this agent runs on a schedule.
          </p>
        )}
      </div>

      </div></details></>;

  const overviewPanel = () => <AgentOverview
    inputs={workflow.input_contract?.fields} output={workflow.primary_outcome||workflow.job||workflow.description} signals={workflow.signals}
    steps={workflow.steps.length?<>      {/* Steps */}
      <div className="card mb-6">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-ui font-medium uppercase tracking-wide text-ink-500">How it works</h2>
          <span className="text-secondary text-ink-500">
            {workflow.steps.length} steps
            {boundCount > 0 && (
              <span className="text-state-ok">
                {' '}· {Number(workflow.build_evidence?.provenSteps || 0) > 0
                  ? `${workflow.build_evidence?.provenSteps} from proven runs`
                  : `${boundCount} bound skills`}
              </span>
            )}
          </span>
        </div>
        {workflow.steps.length === 0 ? (
          <p className="text-reading text-ink-500 italic">No steps recorded.</p>
        ) : (
          <ul className="divide-y divide-ink-800">
            {workflow.steps.map((s) => (
              <StepRow
                key={`${s.order}-${s.label.slice(0, 16)}`}
                step={s}
                showBuildEvidence={Boolean(workflow.build_evidence && workflow.build_evidence.status !== 'pending')}
              />
            ))}
          </ul>
        )}
      </div>
</>:null}
    needs={!outputReadiness && <AgentReadiness
        slug={workflow.slug}
        setupHref={setupHref}
        isActive={isActive}
        blockingQuestions={blockingQuestions}
        optionalQuestions={optionalQuestions}
        requirementsSatisfied={missingServices.length === 0}
        missingServices={missingServices}
      />}
    limitations={workflow.caveat}
    trust={hasTrackRecord?trustDetails:undefined}
  >      {/* Changelog */}
      {workflow.versions.length > 0 && (
        <div id="agent-history" className="card mb-6">
          <div className="flex items-center gap-2 mb-3 flex-wrap">
            <h2 className="text-ui font-medium uppercase tracking-wide text-ink-500">Version history</h2>
            {workflow.proposed_count > 0 && (
              <span className="text-secondary uppercase tracking-wider px-2 py-0.5 rounded border border-amber-500/40 text-state-needs">
                {workflow.proposed_count} proposed
              </span>
            )}
            {workflow.proposed_count > 0 && workflow.workflow_version_id && !actionsBlocked && !revisePending && (
              <ProposedAgentUpdateGate key={`${workflow.slug}:${workflow.workflow_version_id}`} slug={workflow.slug} baseVersionId={workflow.workflow_version_id} />
            )}
          </div>
          <details><summary className="cursor-pointer text-ui text-ink-400">Version history</summary>
          <ol className="space-y-2 text-secondary">
            {workflow.versions.map((v) => (
              <li key={v.version} className="flex items-start gap-2">
                <span className="text-micro font-medium text-ink-300 tabular-nums flex-none">v{v.version}</span>
                <div className="min-w-0">
                  <span className="text-secondary uppercase tracking-wider px-1.5 py-0.5 rounded border border-ink-700 text-ink-400">{v.source}</span>
                  {v.summary && <p className="text-secondary text-ink-400 mt-0.5">{v.summary}</p>}
                </div>
              </li>
            ))}
          </ol>
          </details>
        </div>
      )}

      {/* Sources */}
      {workflow.sources.length > 0 && (
        <div className="card">
          <h2 className="text-ui font-medium uppercase tracking-wide text-ink-500 mb-3">Built from</h2>
          <ul className="space-y-2">
            {workflow.sources.map((src) => (
              <li key={src}>
                <a href={src} target="_blank" rel="noopener noreferrer nofollow" className="text-secondary text-action-accent hover:underline break-all">
                  {src}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
</AgentOverview>;

  const runsPanel = () => runsUnavailable ? (
    // NOT the empty state: we did not read the history, so we cannot say it is
    // empty. The old empty state ("No runs yet") is a factual claim.
    <div role="status" className="card p-6 text-center">
      <p className="text-ink-100 font-medium">Run history unavailable</p>
      <p className="text-ink-400 text-reading mt-1">
        We could not load this agent’s runs. This is not the same as having none — reload to try again.
      </p>
    </div>
  ) : agentRuns.length === 0 ? (
    <div className="card p-6 text-center">
      <div className="text-2xl mb-2" aria-hidden="true">✓</div>
      <p className="text-ink-100 font-medium">No runs yet.</p>
      <p className="text-ink-400 text-reading mt-1">
        Use Run now above, or put it on a schedule. Its output shows up here, newest first.
      </p>
    </div>
  ) : (
    <InboxList initialItems={agentRuns} heading={null} />
  );

  const chatRun = searchParams.chatRun !== undefined && activeTab === 'setup' ? {
    ownerId: session.user.id, reference: searchParams.chatRun, slug: workflow.slug, source: workflow.source || 'generated',
    versionId: workflow.workflow_version_id || '',
  } : undefined;
  const setupPanel = () => {
    const activation = checklist && <ActivationCard checklist={checklist} surface="setup" chatRun={chatRun} chatVersion={workflow.version} consumerMarketplace={canRunThroughNativeSetup} rentalCents={marketplaceAgent?.ownership==='Owned'?undefined:marketplaceAgent?.rentalCents} inFlight={inFlight}
      pendingUpdate={workflow.update_available ? { version: workflow.update_available.version, state: workflow.update_available.state } : null}
      setupBlockedReason={blockedByMarketplaceSetup ? 'Finish the marketplace setup or update above first.' : undefined}
      runInputs={workflowRunInputs(workflow)} statusUnavailable={actionsBlocked} revisePending={revisePending} />;
    const setupQuestions = <div id="agent-setup" className="mb-6 scroll-mt-20">
      <AgentSetupCard slug={workflow.slug} source={workflow.source} />
    </div>;
    if (chatRun) return <section className="agent-setup-column">
      {activation || <p role="alert">We couldn’t check this agent. Reload to resume your review. Nothing has started.</p>}
    </section>;
    if (completingFirstRunSetup) {
      return <section className="agent-setup-column">
        {activation || <p role="status" className="text-reading text-ink-400">Setup is temporarily unavailable. Reload this page to continue.</p>}
        {blockingQuestions > 0 && setupQuestions}
      </section>;
    }
    return <section className="agent-setup-column">
      {marketplaceAgent && <AgentResume agent={marketplaceAgent} surface="setup"/>}
      {activation}
      {setupQuestions}

      {!!workflow.input_contract?.fields.length&&<section className="card mb-6"><h2 className="mb-3">Each run</h2><p className="text-reading text-ink-400 mb-4">You provide these when you choose Run.</p><AgentInputSummary inputs={workflow.input_contract.fields}/></section>}

      {/* Schedule — edit / pause / make-on-demand inline, no navigating away. */}
      <div className="card mb-6">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-ui font-medium uppercase tracking-wide text-ink-500">Schedule</h2>
          {scheduleRoutine && (
            <span className="text-secondary text-ink-400">
              {scheduleRoutine.run_count} run{scheduleRoutine.run_count === 1 ? '' : 's'} · last {rel(scheduleRoutine.last_run_at)}
            </span>
          )}
        </div>
        {schedulesUnavailable ? (
          // NOT the on-demand state. ScheduleManager REPLACES any existing
          // routine on save, so offering the editor over an unread schedule
          // list invites the user to overwrite a cadence we failed to show
          // them. Say so and withhold the control instead.
          <p role="status" className="text-reading text-ink-300">
            Schedule unavailable — we could not read whether this agent runs on a clock, so editing is disabled to
            avoid replacing a schedule you cannot see. Reload to try again.
          </p>
        ) : (
          <ScheduleManager slug={workflow.slug} agentName={workflow.name} routine={scheduleRoutine} />
        )}
      </div>


      <details id="quality-review" open={judgePolicy === 'off' || judgeUnavailable} className="proof-disclosure agent-how-it-runs"><summary>AI engine and quality check</summary><AgentExecutorPreference slug={workflow.slug}/><ImplexaJudgePolicy slug={workflow.slug}/></details>
      {canCheckPublication && (workflow.version ?? 0) > 1 &&
        <Link className="block mb-5 text-reading underline"
          href={`/workflows/${encodeURIComponent(workflow.slug)}?source=generated&checkPublished=1`}>
          Check published version
        </Link>}
      <details className="proof-disclosure mb-6"><summary>Technical details</summary><code className="mt-3 block break-all">{workflow.slug}</code>{workflow.vertical&&<p>Category: {workflow.vertical}</p>}{workflow.cadence&&<p>Cadence: {workflow.cadence}</p>}</details>

      {!hasTrackRecord&&trustDetails}
      {/* Author-only Learning Influence v1 rule management. Selected publisher
          teachings and customer-private preferences use separate runtime paths. */}
      {detail!.canInspectOwnLearningInfluence === true && (
        <details id="agent-learnings" className="proof-disclosure mb-6 scroll-mt-20"><summary>Advanced learning rules</summary>
          <AgentLearningsCard slug={workflow.slug} canInspectOwnLearningInfluence={detail!.canInspectOwnLearningInfluence} />
        </details>
      )}

      {/* "Edit what the agent DOES" now lives in the header's Edit Agent pop-up
          (<AgentEditButton/>) instead of a card here — one place, opened right
          where the click happens, instead of a tab-switch-and-scroll. */}

      {/* "Or have feedback? Tell Claude to change it." */}
      <details className="proof-disclosure"><summary>Advanced edit handoff</summary><AgentFeedback slug={workflow.slug} name={workflow.name} statusUnavailable={lifecycleUnavailable} revisePending={revisePending}/></details>
    </section>;
  };

  const tabs: TabDef[] = [
    { key: 'overview', label: 'Overview' },
    { key: 'runs', label: agentRuns.length ? `My runs (${agentRuns.length})` : 'My runs' },
    ...(canTrain?[{key:'training',label:'Training',href:`/training/${encodeURIComponent(workflow.slug)}`}]:[]),
    { key: 'setup', label: 'Setup', attention: setupAttention },
  ];

  return (
    <main className="app-page agent-resume-page">
      <div className="app-content">
        <nav className="text-secondary text-ink-500 mb-6">
          <BackLink fallback="/workflows" label="Back" />
        </nav>

        {workflow.publisher_text_guidance_required&&<p className="mb-4 rounded-lg border border-amber-500/30 p-3 text-reading text-state-needs">The latest released training requires Codex and Tukido Desktop 0.4.160 or newer. Check this before installing or adopting it; Claude execution is not supported for this text guidance yet.</p>}

        <AgentPageHeader
          marketplace={marketplaceAgent ? { agent: marketplaceAgent, familyId: workflow.id, versionId: workflow.workflow_version_id } : undefined}
          title={<AgentNameEditor slug={workflow.slug} source={workflow.source} initialName={workflow.name} editable={true}/>}
          description={workflow.job || workflow.description}
          byline={<><span>{marketplaceAgent?.creatorHandle?'Creator @'+marketplaceAgent.creatorHandle:canTrain?'Built by you':marketplaceAgent?`Trained by ${marketplaceAgent.builder.name}`:checklist?.requiresLocal?'Runs on your computer':'Agent'}</span><span>·</span><span>{workflow.activity.run_count} recorded runs</span>{typeof workflow.version==='number'&&<><span>·</span><span data-testid="active-version">Version {workflow.version}</span></>}{!judgeUnavailable && judgePolicy === 'off' && <><span>·</span><span>Previous review opt-out</span></>}{!judgeUnavailable && judgePolicy === 'every_run' && <><span>·</span><span title="Tukido may rerun the agent using your subscription">Automatic repairs allowed</span></>}{workflow.unproven&&<><span>·</span><span>Not proven by runs yet</span></>}</>}
          actions={workflow.recipient_private_install ? null : <ShareAgentButton key={workflow.id} id={workflow.id} slug={workflow.slug}
            canPublish={canTrain && workflow.source === 'generated'} invitationVersionId={workflow.private_invitation_version_id}/>}
          more={<>
            {activeTab!=='setup'&&marketplaceAgent?.discovery&&marketplaceAgent.ownership!=='Owned'&&
              <MarketplaceReport familyId={marketplaceAgent.id} versionId={marketplaceAgent.version.id}/>}
            <Link href={setupHref.replace('tab=setup','tab=overview')+'#agent-history'}>Version history</Link>
            <AgentDefinitionReview definition={workflow.revision_contract ?? null} versionSource={workflow.definition_version_source ?? null} updateAvailable={!!workflow.update_available} revisePending={revisePending} statusUnavailable={lifecycleUnavailable} slug={workflow.slug}/>
            {!workflow.recipient_private_install && <AgentEditButton slug={workflow.slug} statusUnavailable={lifecycleUnavailable} revisePending={revisePending} chainEditor={isChain?<ExtendChain slug={workflow.slug} candidates={chainCandidates}/>:undefined}/>}
            {!workflow.recipient_private_install && workflow.run_input_version_source==='installed'&&<ForkRunCta skillSlug={workflow.slug} source={workflow.source} versionId={workflow.workflow_version_id}/>}
            {pausableRoutine&&<AgentPauseToggle routineId={pausableRoutine.id} initialStatus={pausableRoutine.status}/>}
              {/* Desktop-first: open this agent in the app (gated until the app
                  ships; web actions above remain the fallback). */}
              {desktopAppLive() && (
                <NotInApp>
                  <a href={appActivateUrl(workflow.slug)} className="text-secondary text-action-accent hover:underline">
                    Open in the Tukido app ↗
                  </a>
                </NotInApp>
              )}
          </>}
        >
          {discoveryStatus&&<p role="status" className="agent-page-notice">{discoveryStatus}</p>}
          {revisePending&&<div role="status" className="agent-page-notice">Your edit is being prepared. Running is paused until it is ready.{<ReviseLandedPoller revisePending={revisePending}/>}</div>}
          {workflow.update_available?.input_contract_digest&&<AgentUpdateGate workflowId={workflow.id} update={{...workflow.update_available,input_contract_digest:workflow.update_available.input_contract_digest}}/>}
        </AgentPageHeader>
        {activeTab === 'overview' && ['coach','improve'].includes(searchParams.followUp || '') &&
          <section id="agent-follow-up" className="scroll-mt-20 mb-5">
            {!searchParams.reviewVersion || searchParams.reviewVersion !== workflow.workflow_version_id
              || searchParams.source !== workflow.source || lifecycleUnavailable || revisePending || workflow.update_available
              ? <p role="alert">Check the current agent version before continuing. No change was submitted.</p>
              : searchParams.followUp === 'coach'
                ? <AgentSetupCard key={session.user.id+workflow.id+searchParams.reviewVersion}
                    slug={workflow.slug} source={workflow.source} reviewVersion={searchParams.reviewVersion}/>
                : canTrain && !workflow.recipient_private_install
                  ? <AgentEditButton slug={workflow.slug} label="Review a change to this agent"/>
                  : <p role="status">Only the author can change this agent. No edit was submitted.</p>}
          </section>}
        {activeTab==='overview'&&<>
          {!!marketplaceAgent?.specialistMatches?.length && <MarketplaceSpecialistConnections
            matches={marketplaceAgent.specialistMatches} specialistId={marketplaceAgent.id}
            installed={marketplaceAgent.acquisition?.lifecycle === 'installed' && marketplaceAgent.acquisition.activeVersionId === marketplaceAgent.version.id}
          />}
        <AgentListingCover key={`${session.user.id}:${workflow.id}`} familyId={workflow.id}/>
        <AgentDisplayMetrics key={`${session.user.id}:${workflow.id}:${workflow.source}`} slug={workflow.slug} source={workflow.source} familyId={workflow.id} delivered={gradeUnavailable?'Unavailable':grade?`${Math.round(grade.rate*100)}% · ${grade.runs} checked runs`:'Not measured yet'}/>
        </>}


        {/* Connection warning - an account this agent needs is signed out. Loud,
         * above the tabs, with a one-tap sign-in. Renders nothing when healthy. */}
        {connWarnings.length > 0 && (
          <ConnectionAttentionBanner warnings={connWarnings} scope="agent" className="mb-6" />
        )}

        {/* A section we could not read says so, in the place its answer would
         * have gone. Silence here is what made an unread check look like a
         * passed one. */}
        {(actionsBlocked || judgeUnavailable || gradeUnavailable || runsUnavailable || schedulesUnavailable) && (
          <div role="status" className="mb-6 rounded-lg border border-amber-500/40 bg-amber-500/[0.06] px-4 py-3">
            <div className="text-secondary font-semibold text-ink-100">Some status could not be loaded</div>
            <ul className="mt-1 space-y-0.5 text-secondary text-ink-300">
              {activationUnavailable && (
                <li>Setup and readiness status unavailable — we could not check what this agent still needs.</li>
              )}
              {connectionsUnavailable && (
                <li>Connection status unavailable — we could not check whether its accounts are signed in.</li>
              )}
              {lifecycleUnavailable && (
                <li>Run and edit status unavailable — a queued edit may still exist, so another run or edit is paused.</li>
              )}
              {judgeUnavailable && <li>Review and repair settings are unavailable.</li>}
              {gradeUnavailable && <li>Track record unavailable — this is not the same as having no runs.</li>}
              {runsUnavailable && <li>Run history unavailable — the Runs tab is not showing an empty history, it is showing none.</li>}
              {schedulesUnavailable && <li>Schedule unavailable — we could not read whether this agent runs on a clock.</li>}
            </ul>
            <p className="mt-2 text-secondary text-ink-400">
              {actionsBlocked
                ? 'Running is paused until this loads, because starting a run depends on it. Reload to try again.'
                : 'Reload to try again.'}
            </p>
          </div>
        )}

        {discoveryUnavailable&&<p role="status">Marketplace setup could not be checked. Running is paused until it loads.</p>}
        <AgentTabs
          tabs={tabs}
          active={activeTab}
          panel={activeTab === 'runs' ? runsPanel() : activeTab === 'setup' ? setupPanel() : overviewPanel()}
        />
        <div className="agent-action-bar" aria-label="Agent actions">
          <div className="min-w-0"><p className="truncate text-reading font-medium text-ink-100">{actionsBlocked || outputReadiness==='unavailable' ? 'Setup status unavailable' : outputReadiness==='needs_edit' ? 'Agent needs an edit before running' : blockingQuestions>0||missingServices.length?'Finish the required setup':managedRuntimeSetup?'Runs on your Mac':isActive?'Ready for your next run':'Finish the required setup'}</p>{typeof workflow.version==='number'&&<p className="text-secondary text-ink-400">Version {workflow.version}{canTrain?' · built by you':''}</p>}</div>
          <div className="flex flex-wrap items-center justify-end gap-3">
              {outputReadiness==='needs_edit' && !actionsBlocked
                ? canTrain ? <AgentEditButton slug={workflow.slug} revisePending={revisePending} /> : null
                : chatRun || completingFirstRunSetup || (managedRuntimeSetup && activeTab === 'setup') ? null
                : marketplaceAgent&&blockedByMarketplaceSetup&&!outputReadiness?<AgentResume agent={marketplaceAgent} surface="action"/>:<AgentActions
                runLabel="Run" presentation="dock"
                consumerMarketplace={canRunThroughNativeSetup} rentalCents={marketplaceAgent?.ownership==='Owned'?undefined:marketplaceAgent?.rentalCents}
                managedRuntimeTarget={managedSetupContext
                  ? { slug: workflow.slug, accountId: managedSetupContext.accountId, versionId: managedSetupContext.versionId } : null}
                teamReview={searchParams.team !== undefined
                  ? { reference: searchParams.team, ownerId: session.user.id } : undefined}
                openOnArrival={openRunForm && (!canRunThroughNativeSetup || isActive)}
                trainingTest={trainingTest.state==='prepared'?trainingTest.binding:null}
                slug={workflow.slug}
                name={workflow.name}
                isActive={isActive}
                requiresLocal={checklist?.requiresLocal}
                source={workflow.source}
                nextRunAt={checklist?.nextRunAt}
                pendingQuestions={checklist?.pendingQuestions}
                blockingQuestions={checklist?.blockingQuestions}
                claudeTaskId={pausableRoutine?.claude_task_id}
                inFlight={inFlight}
                revisePending={revisePending}
                statusUnavailable={actionsBlocked || !!outputReadiness || (managedRuntimeSetup && !managedSetupContext)}
                workflowVersionId={workflow.workflow_version_id}
                activeVersionNumber={workflow.version}
                inputContract={workflow.input_contract}
                inputContractDigest={workflow.input_contract_digest}
                pendingUpdate={workflow.update_available ? { version: workflow.update_available.version, state: workflow.update_available.state } : null}
              />}

          </div>
        </div>
      </div>
    </main>
  );
}
