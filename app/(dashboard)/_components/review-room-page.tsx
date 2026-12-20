import Link from 'next/link';
import { redirect,notFound } from 'next/navigation';
import { ownedGeneratedWorkflow, readMyWorkflows } from '@/lib/workflow-catalog';
import { getAgentDetail } from '@/lib/agent-detail';
import { UUID } from '@/lib/trainer-questions';
import { trainingReviewSlug } from '@/lib/training-review-routing';
import { createClient } from '@/lib/supabase/server';
import { getMyAgents } from '@/lib/agents-home';
import { learningSourceNote, type LearningRuleSource, getReviewPacket, unavailableSources,reviewResultProvenance } from '@/lib/review';
import { isValidatedVideoOutput } from '@/lib/generation-entry-eligibility';
import { reviewableArtifacts } from '@/lib/segmented-review';
import { latestValidatedFinalOutput } from '@/lib/review-version-identity';
import ReviewRoom from './review-room';
import StageCompetenceProof from './stage-competence-proof';
import StageManagerProof from './stage-manager-proof';
import TasteFitReviewCard from './taste-fit-review';


/**
 * Review in Work edits the current result. Teaching starts in Training.
 *
 * Four DIFFERENT authorities are shown here and are never merged (spec Sec.2):
 *
 *   this page's issues  human opinion
 *   Judge               a machine's opinion, labelled as such
 *   Verified files      deterministic proof (a digest was checked)
 *   Agent health        operational, and deliberately NOT rendered as review work
 *
 * Accepting a result says a human accepted it. It does not mean Judge passed, and it
 * does not mean anything was verified.
 */
export default async function ReviewRoomPage({ params, searchParams,trainingSlug }: {
  params: { runId: string };
  searchParams?: { artifact?: string; sha256?: string; editDraft?: string; revisionChat?: string };
  trainingSlug?:string;
}) {
  const supabase = createClient();
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user) redirect('/login');

  const [packet, myAgents,owned] = await Promise.all([getReviewPacket(params.runId), getMyAgents(),readMyWorkflows(session.access_token)]);
  const provenance=await reviewResultProvenance(packet,supabase,session.user.id);
  const runHref=`/runs/${encodeURIComponent(params.runId)}`;
  const hashQuery = searchParams?.sha256 === undefined ? '' : `&sha256=${encodeURIComponent(searchParams.sha256)}`;
  const reviewHref=`/review/${encodeURIComponent(params.runId)}${searchParams?.artifact?`?artifact=${encodeURIComponent(searchParams.artifact)}${hashQuery}`:''}`;
  if (trainingSlug && packet.live && packet.run?.slug !== trainingSlug) notFound();
  if (provenance === 'owner_export') {
    redirect(packet.run?.recoveredFeedbackArtifactId ? `${runHref}?feedback=1` : runHref);
  }
  if (packet.live && provenance === 'unavailable') return <main className="mx-auto max-w-3xl p-10">
    <h1>Review provenance unavailable</h1><p>We could not check how this result was recovered. Review actions are paused.</p>
    <Link href={runHref}>Open the private run page</Link>
  </main>;
  const ownerSlug=trainingReviewSlug(packet,owned);
  if(trainingSlug){
    if(packet.live&&owned.status==='ready'&&owned.workflows.some(a=>a.slug===trainingSlug&&a.source==='generated'))redirect(reviewHref);
    return <main className="mx-auto max-w-3xl p-10"><h1>Training review unavailable</h1><p>We could not verify this result belongs to an agent you train.</p><Link href="/training">Return to Training</Link><p><Link href={reviewHref}>Open run review</Link></p></main>;
  }

  if (!packet.live || !packet.run) {
    // Explicitly "we could not load it", never "it does not exist".
    return (
      <div className="mx-auto w-full max-w-3xl px-4 py-16 text-center">
        <h1 className="text-lg font-medium text-ink-100">We couldn&apos;t load this review.</h1>
        <p className="mt-2 text-reading text-ink-400">
          That doesn&apos;t mean the result is gone — its Review data could not be loaded or verified just now.
        </p>
        {packet.readFailure && <p className="mt-2 text-secondary text-ink-500">
          Read failure: {packet.readFailure}{packet.httpStatus ? ` (${packet.httpStatus})` : ''}.
        </p>}
        <Link href={runHref} className="mt-6 inline-block text-secondary text-state-running hover:underline">
          Back to run
        </Link>
      </div>
    );
  }

  // A production link identifies exact delivered bytes. Never open a sibling
  // by default if this target is stale or absent from the authorized packet.
  if (searchParams?.sha256 !== undefined) {
    const supporting = new Set(packet.reviewArtifacts.filter(item => item.purpose === 'supporting').map(item => item.artifactId));
    const matches = reviewableArtifacts(packet.artifacts, packet.production, supporting)
      .filter(file => file.id === searchParams.artifact);
    const target = matches[0];
    if (packet.sources.artifacts !== 'ready' || packet.sources.review_artifacts === 'unavailable'
      || packet.run.id !== params.runId || matches.length !== 1
      || target.runId !== params.runId || target.role !== 'final_output' || target.status !== 'validated'
      || !/^[a-f0-9]{64}$/.test(searchParams.sha256) || target.sha256 !== searchParams.sha256) {
      return <main className="mx-auto max-w-3xl p-10">
        <h1>Review file unavailable</h1>
        <p role="status">We couldn’t verify the selected file for this run. Return to Work to check the delivered files.</p>
        <Link href={runHref}>View run details</Link>
      </main>;
    }
  }

  const nameBySlug = new Map(
    [
      ...(myAgents.status === 'ready' ? myAgents.active : []),
      ...(myAgents.status === 'ready' ? myAgents.needsActivation : []),
      ...(myAgents.status === 'ready' ? myAgents.drafts : []),
    ].map((a) => [a.slug, a.name] as const),
  );
  const agentName = (packet.run.slug ? nameBySlug.get(packet.run.slug) : null) || packet.run.slug || 'Unnamed agent';
  const broken = unavailableSources(packet.sources);
  const isApprovalHold = packet.run.holdKind === 'approval_before_action';
  const slug = packet.run.slug;
  const rosterReady = !isApprovalHold && owned.status === 'ready' && !owned.unavailableEntries;
  const trainer = rosterReady && ownerSlug && ownedGeneratedWorkflow(owned, ownerSlug);
  const finalVideo = latestValidatedFinalOutput(packet.artifacts);
  const revisionWorkspaceEligible = packet.run.runState === 'completed'
    && !!trainer && !isApprovalHold && !!finalVideo && finalVideo.runId === packet.run.id && isValidatedVideoOutput(finalVideo)
    && (!searchParams?.artifact || searchParams.artifact === finalVideo.id);
  const wantsEdit = searchParams?.editDraft !== undefined;
  const videoEdit = wantsEdit && typeof searchParams.editDraft === 'string'
    && /^td_[A-HJ-NP-Z2-9]{12}$/.test(searchParams.editDraft) && typeof searchParams.artifact === 'string'
    && packet.run.id === params.runId && packet.run.runState === 'completed' && !isApprovalHold
    && !packet.run.recoveredFeedbackArtifactId && provenance === 'native'
    ? { reference: searchParams.editDraft, ownerId: session.user.id, runId: packet.run.id, artifactId: searchParams.artifact }
    : undefined;
  const useStandardReview = searchParams?.revisionChat === '0';
  const revisionChatPilot = revisionWorkspaceEligible && !useStandardReview;
  const standardReviewHref = `${reviewHref}${searchParams?.artifact ? '&' : '?'}revisionChat=0`;

  const versions = packet.lineage?.versions || [];
  const currentLabel = versions.find((v) => v.runId === packet.run!.id)?.label ?? null;
  type ReviewLearningProof = { id: string; launch_attempt_id: string; fencing_epoch: number; context_digest: string;
    owner_id: string; run_id: string; workflow_version_id: string;
    context: LearningRuleSource & { rules?: Array<{ id: string; version: number; versionDigest: string; instruction: string }> } };
  let reviewLearningProof: ReviewLearningProof | null = null;
  let reviewLearningHandling: Array<{ rule_version_id: string; handling: string; reason: string }> = [];
  let reviewLearningAvailable = true;
  try {
    const proof = await supabase.from('run_learning_attempt_contexts').select('*').eq('run_id', packet.run.id)
      .order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (proof.error) reviewLearningAvailable = false;
    else if (proof.data) {
      reviewLearningProof = proof.data as ReviewLearningProof;
      if (!Array.isArray(reviewLearningProof.context?.rules)
        || (reviewLearningProof.context.managerPolicy === 'stage_selected_private' && reviewLearningProof.context.rules.length > 0)) {
        reviewLearningAvailable = false;
      } else if (reviewLearningProof.context.rules.length) {
        const handling = await supabase.from('run_learning_handling_receipts')
          .select('rule_version_id,handling,reason').eq('attempt_context_id', proof.data.id).order('created_at', { ascending: true });
        if (handling.error || !Array.isArray(handling.data)) reviewLearningAvailable = false;
        else reviewLearningHandling = handling.data || [];
      }
    }
  } catch { reviewLearningAvailable = false; }

  // Hidden agents can be missing from the trainer's own roster. Only the
  // server's explicit non-owner result for the exact frozen version can
  // preserve the existing customer controls. Work separately checks the pin.
  let customer = false;
  if (rosterReady && slug && !owned.workflows.some(agent => agent.slug === slug)
    && reviewLearningProof?.owner_id === session.user.id && reviewLearningProof.run_id === packet.run.id
    && UUID.test(reviewLearningProof.workflow_version_id)) {
    const candidate = await getAgentDetail(slug, session.access_token, {source:'generated'});
    if (candidate.status === 'ready') {
      const { workflow, canInspectOwnLearningInfluence } = candidate.detail;
      customer = canInspectOwnLearningInfluence === false && workflow.slug === slug
        && ['generated','community'].includes(workflow.source) && UUID.test(workflow.id)
        && workflow.revision_contract?.workflow_id === workflow.id
        && workflow.revision_contract.workflow_version_id === reviewLearningProof.workflow_version_id;
    }
  }

  return (
    <div className="app-page" data-revision-workspace={revisionChatPilot ? '' : undefined}><div className="app-content">
      <div className="mb-4">
        <Link href={runHref} className="text-secondary text-ink-500 hover:text-ink-300">← Run result</Link>
        {revisionWorkspaceEligible && <Link href={useStandardReview ? reviewHref : standardReviewHref} className="ml-4 text-secondary text-ink-500 hover:underline">
          {useStandardReview ? 'Use revision workspace' : 'Use standard review'}
        </Link>}
      </div>

      <header className="app-page-head">
        <div className="min-w-0">
          {/* Agent name is the identity; the revision label is secondary context. */}
          <h1 className="text-ink-100">{isApprovalHold ? 'Review and approve' : 'Edit this result'}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-secondary text-ink-400">
            <span>{agentName}</span>
            {currentLabel && <span className="rounded bg-ink-800 px-1.5 py-0.5">{currentLabel}</span>}
            {packet.sources.judgment === 'unavailable' ? (
              <span className="text-state-needs">Judge state unavailable</span>
            ) : packet.judgment ? (
              <span>Judge: {packet.judgment.verdict}</span>
            ) : (
              <span className="text-ink-500">No Judge verdict</span>
            )}
            {packet.session?.state === 'accepted' && (
              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-state-ok">Accepted</span>
            )}
          </p>
        </div>
      </header>

      {broken.length > 0 && (
        <div role="status" className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-secondary text-state-needs">
          Some of this review couldn&apos;t be loaded ({broken.join(', ')}). What you see may be incomplete.
        </div>
      )}

      <nav aria-label="Output versions" className="mb-4 flex flex-wrap items-center gap-3 text-secondary text-ink-400">
        <span>Versions</span>
        {packet.sources.lineage==='unavailable'?<span className="text-state-needs">Version history unavailable</span>:versions.length?versions.map(v=>v.runId===packet.run!.id?<span key={v.runId} aria-current="page" className="rounded bg-ink-800 px-2 py-1 text-ink-100">{v.label}</span>:<Link key={v.runId} href={`/review/${encodeURIComponent(v.runId)}${useStandardReview ? '?revisionChat=0' : ''}`} className="hover:underline">{v.label}</Link>):<span>No revisions yet</span>}
      </nav>

      {wantsEdit && !videoEdit && <p role="alert" className="mb-3 text-reading text-state-needs">
        This edit couldn’t be opened. Return to the original video in Work to review it.
      </p>}
      <ReviewRoom
        key={session.user.id + '/' + packet.run.id + (hashQuery ? reviewHref : '')}
        videoEdit={videoEdit}
        runMarkup={!isApprovalHold}
        revisionChatPilot={revisionChatPilot}
        reviewLearning={trainer ? 'trainer' : customer ? 'private' : 'unavailable'}
        customerOwnerId={!ownerSlug && customer ? session.user.id : undefined}
        runId={packet.run.id}
        agentSlug={packet.run.slug}
        agentName={agentName}
        artifacts={packet.artifacts}
        historicalCandidates={packet.historicalCandidates}
        production={packet.production}
        issues={packet.issues}
        session={packet.session}
        reviewArtifacts={packet.reviewArtifacts}
        sources={packet.sources}
        isApprovalHold={isApprovalHold}
        // A generated-clip deep link (?artifact=) opens on that clip. The id is
        // honored only if the packet actually contains it.
        initialArtifactId={revisionChatPilot ? finalVideo!.id : typeof searchParams?.artifact === 'string' ? searchParams.artifact : null}
        versions={versions}
        currentVersionLabel={currentLabel}
      />

      <details className="proof-disclosure mt-8">
        <summary>How it was made, and proof</summary>
        <div className="mt-5">
      <StageCompetenceProof proof={packet.competenceProof} />

      <StageManagerProof proof={packet.managerProof} />

        <TasteFitReviewCard review={packet.tasteFit} />

      <section className="mb-5 rounded-lg border border-ink-800 bg-ink-950/40 p-4" aria-label="Learnings used">
        <h2 className="text-ui font-semibold text-ink-100">Learnings used</h2>
        {!reviewLearningAvailable ? (
          <p className="mt-2 text-secondary text-state-needs">Attempt-bound learning proof is unavailable. No handling state is inferred.</p>
        ) : !reviewLearningProof ? (
          <p className="mt-2 text-secondary text-ink-500">No learning context was frozen for this run.</p>
        ) : (
          <div className="mt-2">
            <p className="mt-1 text-secondary text-ink-400">{learningSourceNote(reviewLearningProof.context, packet.managerProof)}</p>
            <p className="text-reading text-ink-500">Attempt {reviewLearningProof.launch_attempt_id.slice(0, 12)} · fence {reviewLearningProof.fencing_epoch} · context {reviewLearningProof.context_digest.slice(0, 12)}</p>
            <ul className="mt-2 space-y-2">
              {(reviewLearningProof.context.rules || []).map((rule) => {
                const receipt = reviewLearningHandling.find((item) => item.rule_version_id === rule.id);
                return <li key={rule.id} className="rounded border border-ink-800 px-3 py-2 text-secondary text-ink-300">
                  <p className="text-reading">{rule.instruction}</p>
                  <p className="mt-1 text-ink-500">v{rule.version} · {rule.versionDigest.slice(0, 12)} · executor handling {receipt ? receipt.handling.replaceAll('_', ' ') : 'pending'}</p>
                  {receipt?.reason && <p className="mt-1 text-ink-500">Reason: {receipt.reason}</p>}
                  <p className="mt-1 text-ink-500">Applied is an executor report, not proof of causation or success.</p>
                </li>;
              })}
            </ul>
          </div>
        )}
      </section>

      {/* Distinct authorities, kept visually and semantically separate. */}
      <section className="mt-8 grid gap-4 md:grid-cols-2">
        <div className="rounded-lg border border-ink-800 bg-ink-900/40 p-4">
          <h2 className="text-ui font-medium text-ink-200">Judge</h2>
          <p className="mt-1 text-secondary text-ink-500">A machine&apos;s opinion. Not proof, and not your decision.</p>
          {packet.sources.judgment === 'unavailable' ? (
            <p className="mt-2 text-secondary text-state-needs">Unavailable — we couldn&apos;t read it.</p>
          ) : packet.judgment ? (
            <>
              <p className="mt-2 text-reading text-ink-200">{packet.judgment.verdict}</p>
              <p className="mt-1 text-secondary text-ink-400">{packet.judgment.summary}</p>
            </>
          ) : (
            <p className="mt-2 text-secondary text-ink-500">No verdict recorded.</p>
          )}
        </div>

        <div className="rounded-lg border border-ink-800 bg-ink-900/40 p-4">
          <h2 className="text-ui font-medium text-ink-200">Verified files</h2>
          <p className="mt-1 text-secondary text-ink-500">Deterministic checks. Independent of Judge and of your review.</p>
          {packet.sources.verification === 'unavailable' ? (
            <p className="mt-2 text-secondary text-state-needs">Unavailable — we couldn&apos;t read it.</p>
          ) : packet.verification.receipts.length ? (
            <ul className="mt-2 space-y-1 text-secondary text-ink-300">
              {packet.verification.receipts.map((r) => (
                <li key={r.id}>{r.adapterKind}: {r.status}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-secondary text-ink-500">No verification receipts.</p>
          )}
        </div>


      </section>
        </div>
      </details>
    </div>
    </div>
  );
}
