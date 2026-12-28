/**
 * /runs/[id] — clean permalink for ONE run's deliverable.
 *
 * Where Implexa's "ready to review" links land (record_scheduled_run →
 * implexa://runs/<id>, web fallback https://app.implexa.ai/runs/<id>). Unlike
 * the Results overlay (which only knows the recent feed), this RLS-fetches ANY
 * run by id, so a deep link to an older run still resolves. Renders the
 * deliverable as MARKDOWN (the overlay's look), not a raw <pre> dump — the old
 * page showed the slug + raw source, which is the "ugly page" the founder hit.
 *
 * RLS-scoped: a run that isn't the caller's resolves to null and renders a
 * friendly not-found rather than leaking.
 */

import {getAttention} from '@/lib/attention';
import JudgeReviewCard from '../../_components/judge-review-dialog';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/server';
import { readUserProfile } from '@/lib/profile-read';
import { BackendError, callBackend } from '@/lib/api';
import { getWorkspaceRoot } from '@/lib/run-env';
import RunMarkdown from '../../_components/run-markdown';
import { desktopAppLive, appRunUrl } from '@/lib/app-links';
import { getWorkflow, getMyWorkflow } from '@/lib/workflow-catalog';
import { deriveRunState, isApprovalContinuationRecovery, parseRunProjectCheck, projectCheckMessage, parseRunReviewActivity, runLiveness, shouldShowRunProblem, type RunRow, type RunProgress, type RunReviewActivity, type RunStep } from '@/lib/run-state';
import RunStepChecklist from '../../_components/run-step-checklist';
import StepTraceRefresh from '../../_components/step-trace-refresh';
import RunStepTrace from '../../_components/run-step-trace';
import ProductionLineageBanner from '../../_components/production-lineage-banner';
import { supersedesFailureNarrative } from '../../_components/production-lineage-narrative';
import { isSettledTeamRecipient, loadProductionLineage, teamFileContinuation } from '@/lib/outcome-production-load';
import { RunStateBadge } from '../../_components/run-state-badge';
import ControlPlaneRetry from '../../_components/control-plane-retry';
import { readCapabilityRetryOrigin } from './capability-retry-origin';
import { RunVerificationBadge, type VerificationStatus } from '../../_components/run-verification-badge';
import BackLink from '../../_components/back-link';
import OpenInAppPrompt from '../../_components/open-in-app-prompt';
import NotInApp from '../../_components/not-in-app';
import RunActions from '../../_components/run-actions';
import PaidActionApproval from '../../_components/paid-action-approval';
import StagePreviewReview from '../../_components/stage-preview-review';
import { parseStagePreviewRead, type StagePreviewRead } from '@/lib/review-preview';
import { resultRowChoices } from '@/lib/result-row-choices';
import RunContinueBox, { type FollowUpInput } from '../../_components/run-continue-box';
import { parsePlaybookGithubIssueTitle, recoverGithubIssueTitleSummary, type PlaybookGithubIssueTitle } from '@/lib/playbook-github-issue-title';
import CheckpointSavedEdit, {CheckpointEngineChoice} from '../../_components/checkpoint-saved-edit';
import RunActionItems, { isRetryableApprovalAction, type RunActionItem } from '../../_components/run-action-items';
import FinishRunButton from '../../_components/finish-run-button';
import GrantPermissionsButton from '../../_components/grant-permissions-button';
import StuckRunButton from '../../_components/stuck-run-button';
import AskTukidoRun, {type RunHelpPrompt} from '../../_components/ask-tukido-run';
import RunStopControl from '../../_components/run-stop-control';
import MarketplaceReport from '../../_components/marketplace-report';
import { getMarketplaceReportTarget } from '@/lib/agent-discovery';
import RunShareButton from '../../_components/run-share-button';
import ClearAlertButton from '../../_components/clear-alert-button';
import NextAgentCards, { type Recommendation } from '../../_components/next-agent-cards';
import RunFeedback, { type FeedbackQuestion } from '../../_components/run-feedback';
import MakeRecurring from '../../_components/make-recurring';
import RunChainSuggestions from '../../_components/run-chain-suggestions';
import { EngineOverrideBanner } from '../../_components/engine-override-banner';
import { FinalizeRecoveredButton } from '../../_components/finalize-recovered-button';
import PreservedWorkContinuation, {type RetainedOffer} from '../../_components/preserved-work-continuation';
import { deriveRecoveredWork } from '@/lib/run-recovery';
import { RUN_ARTIFACT_COLUMNS, projectRunArtifacts, withOwnerExportProvenance, resultSurface, type RecoveryArtifactView } from '@/lib/run-artifact-projection';
import {WorkPageAction} from '../../_components/tukido-chat-context';
import { RunJudgmentCard, type JudgeRepairRequest, type RunJudgment } from '../../_components/run-judgment-card';
import { ReviewLessons } from '../../_components/customer-feedback-sharing';
import { RunJudgmentPending } from '../../_components/run-judgment-pending';
import { canRetryJudgeReview, readJudgeReviewAge } from '@/lib/judge-repair-state';
import VerifiedArtifacts, { OwnerRecoveredExport, type VerifiedArtifact } from '../../_components/verified-artifacts';
import { isValidatedVideoOutput } from '@/lib/generation-entry-eligibility';
import StageCompetenceProof from '../../_components/stage-competence-proof';
import StageManagerProof from '../../_components/stage-manager-proof';
import TasteFitReviewCard from '../../_components/taste-fit-review';
import { closeReasonMessage, planningTimeoutIncident, recoveredResultWarning, runProblemHeadline, stoppedRunMessage, suppressDuplicateRetry, unroutableRunHelp, workCaptureBlocker } from '@/lib/run-recovery-presentation';
import ReviewRoom from '../../_components/review-room';
import RecoveredExportFeedback from '../../_components/recovered-export-feedback';
import type {ReactNode} from 'react';
import { learningSourceNote, type LearningRuleSource, getReviewPacket } from '@/lib/review';
import { loadReviewAmendmentTarget } from '@/lib/review-amendment-target';
import { classifyHeldApprovalSurface, parsePaidActionApprovalRead, type PaidActionApprovalView } from '@/lib/paid-action-approval';
import CheckpointedContinuationHistoryCard, { type CheckpointedContinuationHistory } from '../../_components/checkpointed-continuation-history';
import { readHumanReview, humanReviewLabels, type HumanReview, type AttemptHumanReview } from './human-review-read';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// A legacy held deliverable that names a step the AGENT runs ON APPROVAL
// (render/publish/deploy) → continue it. Structured `steps_state` takes precedence
// below: a pending checklist step is authoritative evidence that work remains.
// Phrasings that mean "this run is HELD before a consequential/costly step it runs
// ON APPROVAL" → show "Approve & finish" (fire the step), not "Mark as done" (which
// would discard it). Tested against markdown with emphasis stripped (see below), so
// "held *before*" / "approve to **fire**" still match. Kept specific to approval-gated
// ACTIONS (not delivery destinations) so a deliver-only draft never false-matches.
const SHIP_STEP_RE = /\b(to ship|on approval|approve to (?:render|publish|post|deploy|fire|generate|assemble|send|spend|run)|approve (?:&|and) (?:ship|finish|render|fire)|approve before|held before|before (?:any )?(?:runway|heygen)\b|ready[- ]to[- ]fire|then \(expensive\)|final approval)/i;

// A run that stopped MID-PIPELINE leaves the remaining steps in its own notes — a
// "What happens next / To finish / blocked on …" heading, or explicit "remaining /
// still to do / blocked on" phrasing. When a DELIVERED (not-held) run looks like
// this, we offer a one-tap "Finish this run" (founder: "I have no clue how to
// continue"). Markdown emphasis stripped so "**blocked**" still matches.
const PARTIAL_RUN_RE = /(^|\n)#{0,4}\s*[^\n]*\b(what happens next|to finish|to complete|remaining steps?|still (?:to do|needed|left)|blocked on|drops? (?:straight )?into step|the moment the .* (?:exists|is ready))\b/i;

// The agent was caught needing browser / computer-use access it doesn't have on
// this Mac — the pre-flight check (backend prompts) records this exact-style
// message instead of letting the run hang on an ungranted-permission dialog. We
// detect it and offer a one-click "Grant browser access" that opens Claude with
// a grant-only prompt (NOT a trip to onboarding).
const NEEDS_BROWSER_GRANT_RE = /Needs browser access on this Mac|grant Computer Use|Screen Recording \+ Accessibility|the browser is unavailable/i;

function humanize(slug: string): string {
  return slug.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

function rel(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString();
}

/**
 * Is it SAFE to send the reader straight to the run that actually carried this
 * production node?
 *
 * Redirecting is preferred — landing on a superseded shell is how a succeeded
 * production reads as stalled — but it silently changes the page the user asked
 * for, so it is only done when nothing is lost: the shell recorded no
 * deliverable of its own, and the authoritative run genuinely completed. A
 * shell that wrote something, or an authority that is itself unfinished, keeps
 * the explicit "superseded" label instead, where the reader chooses.
 */
function safeToRedirectToAuthority(
  lineage: { superseded: boolean; authoritativeRunId: string | null; authoritativeRunState: string | null; authoritativeRunStatus: string | null } | null | undefined,
  ownOutput: string | null | undefined,
  viewedRunId: string,
): string | null {
  if (!lineage?.superseded || !lineage.authoritativeRunId) return null;
  // Never redirect a run to ITSELF. The parser already refuses an incoherent
  // lineage, and the backend cannot currently emit one — but this is the site
  // that turns the field into navigation, and the failure mode here is not a
  // wrong label, it is an infinite redirect that takes the page down. Cheap
  // guard, unbounded downside.
  if (lineage.authoritativeRunId === viewedRunId) return null;
  if (ownOutput && ownOutput.trim()) return null;
  if (lineage.authoritativeRunState !== 'completed' || lineage.authoritativeRunStatus === 'failed') return null;
  return lineage.authoritativeRunId;
}

export default async function RunDetailPage({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams?: { superseded?: string; keep?: string; feedback?: string; attention?: string; action?: string };
}) {
  const supabase = createClient();
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user) redirect('/login');

  const profile = await readUserProfile(supabase
    .from('users').select('id, organization_id, email').eq('id', session.user.id));
  if (!profile?.organization_id) redirect('/onboarding');

  const { data: primaryRun, error: runReadError } = await supabase
    .from('skill_runs')
    .select('id, scheduled_skill_id, orchestration_id, continued_from_run_id, skill_slug, source, output_markdown, status, duration_ms, delivery, review_status, ran_at, run_state, started_at, last_progress_at, completed_at, expected_duration_ms, stalled_at, cancel_requested_at, run_close_reason')
    .eq('id', params.id)
    .maybeSingle();
  let run = primaryRun as RunRow | null;
  // Exact schema-compatibility fallback only; a failed read never establishes
  // native result provenance. Current schemas keep the reason on the spine.
  if (runReadError && ['42703','PGRST204'].includes(runReadError.code)) {
    const legacy = await supabase.from('skill_runs')
      .select('id, scheduled_skill_id, orchestration_id, continued_from_run_id, skill_slug, source, output_markdown, status, duration_ms, delivery, review_status, ran_at, run_state, started_at, last_progress_at, completed_at, expected_duration_ms, stalled_at, cancel_requested_at')
      .eq('id',params.id).maybeSingle();
    run = legacy.data as RunRow | null;
  }

  const r = run as RunRow | null;

  if (!r) {
    // RLS didn't return it. Ask the backend (privacy-safe) whether it exists at
    // all: if it does, it's under a DIFFERENT Implexa account than the one
    // signed in (the cross-account footgun: agents run under whichever account
    // is connected in your Claude, which may not be the one you're browsing as).
    let existsElsewhere = false;
    try {
      const res = await callBackend(`/api/v2/runs/${encodeURIComponent(params.id)}/exists`, { jwt: session.access_token });
      existsElsewhere = !!res?.exists && !res?.mine;
    } catch { /* fall back to the generic message */ }

    return (
      <main className="app-page">
        <div className="app-content">
          <BackLink fallback="/work" label="Work" className="text-secondary text-ink-500 hover:text-ink-200 inline-flex items-center gap-1.5" />
          {existsElsewhere ? (
            <div className="card mt-4 text-secondary text-ink-300">
              <p className="font-medium text-ink-100 mb-1">This run is in a different Tukido account.</p>
              <p className="text-reading leading-relaxed">
                You&apos;re signed in as <span className="text-ink-100">{profile.email}</span>, but this run lives under another account.
                Your agents and their runs belong to whichever account is connected to your Claude or Codex, so open the dashboard signed in with that account to see it.
              </p>
              <form action="/auth/signout" method="POST" className="mt-3">
                <button className="text-ui font-medium rounded-md px-3.5 py-2 bg-brand-500/15 text-action-accent hover:bg-brand-500/25 transition-colors">
                  Sign out to switch account
                </button>
              </form>
            </div>
          ) : (
            <div className="card mt-4 text-secondary text-ink-300">
              <p className="font-medium text-ink-100 mb-1">Run not found.</p>
              <p>This run doesn&apos;t exist (it may have been deleted). See your{' '}
                <Link href="/work" className="text-action-accent hover:underline">Work</Link>.</p>
            </div>
          )}
        </div>
      </main>
    );
  }

  // Judge and recovery providers receive a durable, fenced execution identity
  // before spawn. Older records used a skill_runs shell for that identity even
  // though the manager reviews/recovers another run and owns no result itself.
  // Resolve old notifications and bookmarks to that canonical target instead
  // of rendering a permanently blank "queued" shell.
  const { data: managerRequest } = await supabase
    .from('run_requests')
    .select('kind, judge_target_run_id, recovery_target_run_id')
    .eq('run_id', r.id)
    .in('kind', ['judge', 'recover'])
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  const managerTarget = managerRequest?.kind === 'judge'
    ? managerRequest.judge_target_run_id
    : managerRequest?.kind === 'recover'
      ? managerRequest.recovery_target_run_id
      : null;
  if (managerTarget && managerTarget !== r.id) redirect(`/runs/${encodeURIComponent(managerTarget)}`);

  // Competence handling receipts are service-owned proof, not authenticated-table
  // data. Read the same owner-scoped contract as Review Room; an unavailable packet
  // stays visibly unavailable and is never reinterpreted as "no skills".
  const competencePacket = await getReviewPacket(r.id);

  let checkpointedContinuations: CheckpointedContinuationHistory = {
    status: 'unavailable', reason: 'continuation_history_unavailable',
  };
  let planningIncident: ReturnType<typeof planningTimeoutIncident> = null;
  let reviewActivity: RunReviewActivity | null = null;
  let projectCheck: ReturnType<typeof parseRunProjectCheck> = null;
  let stagePreview: StagePreviewRead = { state: 'unavailable' };
  let followUp: FollowUpInput[] | null = null;
  let followUpVersionId: string | null = null;
  let playbookCheckpointFollowUp = false;
  let playbookCheckpoint: { id: string; question: string; requiresFollowUp: boolean; files: {id:string; name:string}[];
    connectorAction: PlaybookGithubIssueTitle | null } | { unavailable: true } | null = null;
  let githubIssueTitle: PlaybookGithubIssueTitle | null = null;
  let recoveredGithubSummary = false;
  let supportsAudioRevision = false;
  let requiresCreativeReview = false;
  let revisionCreditChoices: number[] = [];
  try {
    const response = await callBackend(`/api/v2/runs/${encodeURIComponent(r.id)}?continuationMedia=1&reviewActivity=1`, { jwt: session.access_token });
    // Owner continuation clears the approval hold, not its retained Preview.
    // Reuse this existing owner-scoped read; readiness still comes from its summary.
    stagePreview = parseStagePreviewRead(response, r.id);
    const history = response?.run?.checkpointedContinuations;
    if (history?.status === 'available' && Array.isArray(history.items)) checkpointedContinuations = history;
    else if (history?.status === 'unavailable' && typeof history.reason === 'string') checkpointedContinuations = history;
    if (response?.run?.id === r.id) {
      planningIncident = planningTimeoutIncident(response.run.productIncident);
      if (r.run_state === 'running' && response.run.runState === 'running') {
        reviewActivity = parseRunReviewActivity(response.run.reviewActivity);
      }
      if (!reviewActivity && (r.run_state === 'running' || r.run_state === 'stalled') && response.run.runState === r.run_state) {
        projectCheck = parseRunProjectCheck(response.run.projectCheck);
      }
      if (Array.isArray(response.run.followUpInputs)) followUp = response.run.followUpInputs;
      if (typeof response.run.followUpVersionId === 'string') followUpVersionId = response.run.followUpVersionId;
      playbookCheckpointFollowUp = response.run.playbookCheckpointFollowUp === true;
      githubIssueTitle = parsePlaybookGithubIssueTitle(response.run.playbookGithubIssueTitle);
      recoveredGithubSummary = r.run_state === 'failed'
        && !!recoverGithubIssueTitleSummary(response.run.runState, githubIssueTitle);
      const gate = response.run.playbookCheckpoint;
      if (gate?.unavailable === true) playbookCheckpoint = { unavailable:true };
      else if (typeof gate?.id==='string' && typeof gate.question==='string'
          && typeof gate.requiresFollowUp==='boolean' && Array.isArray(gate.files)
          && gate.files.every((file: {id?:unknown;name?:unknown})=>typeof file?.id==='string'&&typeof file.name==='string')) {
        const connectorAction = parsePlaybookGithubIssueTitle(gate.connectorAction);
        playbookCheckpoint = gate.connectorAction != null && connectorAction?.state !== 'pending'
          ? { unavailable: true } : { ...gate, connectorAction };
      }
      const media = response.run.continuationMedia;
      supportsAudioRevision = media?.audioEdits === true;
      requiresCreativeReview = media?.requiresCreativeReview === true;
      const choices = media?.higgsfieldCreditChoices;
      if (Array.isArray(choices)) revisionCreditChoices = [0, 25, 50, 100, 250].filter(value => choices.includes(value));
    }
  } catch { /* unavailable is rendered honestly below, never normalized to an empty history */ }

  // 0139 is additive. Read the explicit hold contract separately so a dashboard
  // deploy before its migration still renders the legacy-safe action rather than
  // making the whole run page disappear on an unknown-column error.
  let holdKind: RunRow['hold_kind'] = null;
  try {
    const { data } = await supabase.from('skill_runs').select('hold_kind').eq('id', r.id).maybeSingle();
    if (data?.hold_kind === 'approval_before_action' || data?.hold_kind === 'review_delivered_result' || data?.hold_kind === 'needs_input') {
      holdKind = data.hold_kind;
    }
  } catch { /* pre-0139: fall back to the legacy compatibility classifier */ }

  let executionContext: { executor?: 'claude' | 'codex'; thread_id?: string | null; workspace?: string | null; request_id?: string | null } | null = null;
  let contextReadSucceeded = false;
  try {
    const { data, error } = await supabase.from('run_execution_contexts')
      .select('executor, thread_id, workspace, request_id').eq('run_id', r.id).is('superseded_at', null).maybeSingle();
    contextReadSucceeded = !error && (data === null || typeof data?.request_id === 'string');
    executionContext = data || null;
  } catch { /* pre-migration run: use the legacy Claude recovery path */ }

  // A path written in output_markdown is only a worker claim. This separate,
  // owner-scoped read exposes files only after the desktop resolved the declared
  // workspace, rejected escapes/symlinks, and hashed the result. The absolute
  // validated path is passed to the desktop bridge for Open/Finder; the UI shows
  // the relative name so a local home path is not treated as deliverable prose.
  // The run's FROZEN workflow version: every continuation's setup refusal must
  // point at it (its requirements can differ from the agent's current version).
  // Best-effort and separate, so a schema without the column never breaks the page.
  let runWorkflowVersionId: string | null = null;
  try {
    const { data: frozen, error: frozenError } = await supabase.from('skill_runs')
      .select('workflow_version_id').eq('id', r.id).maybeSingle();
    if (!frozenError && frozen && typeof frozen.workflow_version_id === 'string') runWorkflowVersionId = frozen.workflow_version_id;
  } catch { /* the backend card still names the version */ }
  const marketplaceReportTarget = runWorkflowVersionId ? getMarketplaceReportTarget(r.id, session.access_token) : null;
  let verifiedArtifacts: VerifiedArtifact[] = [];
  let finalReviewArtifactSha256: string | null = null;
  // The recovery derivation needs identity + integrity (id, sha256, status),
  // which the display list does not carry — ONE projection serves both.
  let recoveryArtifacts: RecoveryArtifactView[] = [];
  try {
    const { data, error } = await supabase.from('run_artifacts')
      .select(RUN_ARTIFACT_COLUMNS)
      .eq('run_id', r.id)
      .eq('status', 'validated')
      .order('validated_at', { ascending: true }).order('id', { ascending: true });
    if (!error && Array.isArray(data)) {
      const projected = projectRunArtifacts(data, artifactRolePriority);
      verifiedArtifacts = projected.verified;
      recoveryArtifacts = projected.recovery;
      const latestFinal = data.filter(artifact => artifact.role === 'final_output').at(-1);
      finalReviewArtifactSha256 = typeof latestFinal?.sha256 === 'string' ? latestFinal.sha256 : null;
    }
  } catch { /* Layer 2 is additive; an unavailable table must never break the run page. */ }

  // ── THE REVISED RESULT (2026-08-23) ──────────────────────────────────────
  //
  // A Review Room revision produces a CHILD run. Its deliverable — nine artifacts
  // and a final MP4, in the incident — is registered against that child, so this
  // page, keyed by the run in the URL, correctly found nothing and said "No
  // deliverable recorded for this run". True about this row, and the opposite of
  // what the user needed to know: the work they asked for exists, one link away.
  //
  // Deliberately NOT merged into verifiedArtifacts. Those files belong to the
  // child and listing them here would attribute another run's output to this one —
  // the same parent/child confusion, wearing the opposite face. This names the
  // child and lets the user go there.
  let revisedResult: { runId: string; artifactCount: number | null; completedAt: string | null } | null = null;
  try {
    const { data, error } = await supabase.from('skill_runs')
      .select('id, run_state, completed_at, ran_at')
      .eq('continued_from_run_id', r.id)
      .eq('run_state', 'completed')
      .order('ran_at', { ascending: false })
      .limit(1);
    const child = !error && Array.isArray(data) ? data[0] : null;
    if (child?.id) {
      const { count } = await supabase.from('run_artifacts')
        .select('id', { count: 'exact', head: true })
        .eq('run_id', child.id).eq('status', 'validated');
      revisedResult = {
        runId: child.id,
        artifactCount: typeof count === 'number' ? count : null,
        completedAt: child.completed_at || child.ran_at || null,
      };
    }
  } catch { /* additive; a run page must never fail because a child could not be read */ }

  // Engine-pin override disclosure (2026-07-18 review, Stage C #3 — deterministic,
  // not a model instruction). original_preference (migration 0119) and
  // selected_executor live on the run_requests row this run was claimed from, not
  // on skill_runs itself — joined by run_id. Best-effort: 0118/0119 may not be
  // applied yet (same class as 0116/0117), or this run predates the whole reroute
  // mechanism (no run_requests row at all, e.g. a manual/legacy insert) — the
  // banner component itself renders nothing when the fields are absent, so a
  // degraded fetch here is silently safe, never a broken page.
  let savedThrough: number | undefined;
  let engineRouting: { id?:string; original_preference?: string | null; selected_executor?: string | null; selection_reason?: string | null; failure_reason?: string | null; launch_failure_reason?: string | null; launch_acknowledged_at?: string | null; lifecycle_state?: string | null; brokered_local_input_manifest?: unknown; learning_context?: { rules?: Array<{ id: string; version: number; versionDigest: string; ruleClass: string; instruction: string }> } | null } | null = null;
  let directRequestId: string | null = null;
  let teamBindings: unknown = null;
  let learningSourceAvailable = true;
  try {
    const routingFields = 'id, kind, source, user_id, organization_id, run_id, original_preference, selected_executor, selection_reason, failure_reason, launch_failure_reason, learning_context, launch_acknowledged_at, lifecycle_state, brokered_local_input_manifest, savedThrough:retained_finish->>stageIndex, savedParent:retained_finish->>sourceRunId, savedEngine:retained_finish->>engine';
    const brokered = r.run_close_reason === 'brokered_input_settlement_verified';
    const requests = supabase.from('run_requests');
    const routing = brokered ? requests.select(`${routingFields}, status, input_bindings`) : requests.select(routingFields);
    const { data, error } = await routing.eq('run_id', r.id).maybeSingle();
    if (error) {
      learningSourceAvailable = false;
      // Preserve the pre-0190 routing disclosure while making the learning
      // source failure explicit. A missing additive column must not erase an
      // otherwise valid engine-override explanation.
      const legacy = await supabase.from('run_requests')
        .select('original_preference, selected_executor, selection_reason').eq('run_id', r.id).maybeSingle();
      engineRouting = legacy.data || null;
    } else {
      engineRouting = data || null;
      // Only the retained finish on this exact child establishes a saved prefix.
      // Ordinary revisions also have a parent and must keep their normal progress.
      if (data?.kind === 'continue' && data.run_id === r.id && data.user_id === session.user.id
        && data.organization_id === profile.organization_id && r.continued_from_run_id
        && data.savedParent === r.continued_from_run_id && data.savedEngine === data.selected_executor
        && (data.selected_executor === 'claude' || data.selected_executor === 'codex')
        && typeof data.savedThrough === 'string' && /^[1-9]\d*$/.test(data.savedThrough)
        && Number.isSafeInteger(Number(data.savedThrough))) savedThrough = Number(data.savedThrough);
      if (data?.kind === 'run'
        && data.run_id === r.id && data.user_id === session.user.id && data.organization_id === profile.organization_id
        && typeof data.id === 'string' && UUID_RE.test(data.id)
        && contextReadSucceeded && (!executionContext || executionContext.request_id === data.id)) {
        if (data.source === 'dashboard' || data.source === 'desktop') directRequestId = data.id;
        if (brokered && data.source === 'outcome_orchestration' && 'input_bindings' in data && 'status' in data && data.status === 'done'
          && data.lifecycle_state === 'succeeded' && Array.isArray(data.brokered_local_input_manifest)
          && data.brokered_local_input_manifest.length === 0) teamBindings = data.input_bindings;
      }
      // A manual/legacy run with no request row has no authoritative prepared
      // learning source. Treat that as unavailable, never as a proven empty set.
      if (!data) learningSourceAvailable = false;
    }
  } catch { learningSourceAvailable = false; }

  type FrozenRule = { id: string; version: number; versionDigest: string; ruleClass: string; instruction: string };
  type HandlingReceipt = { rule_version_id: string; handling: string; reason: string; evidence_binding: unknown; causation_claim: string };
  type LearningProof = { id: string; launch_attempt_id: string; fencing_epoch: number; context_digest: string;
    context: LearningRuleSource & { rules?: FrozenRule[]; trainingProvenance?: Record<string, string> } };
  let learningProof: LearningProof | null = null;
  let learningHandling: HandlingReceipt[] = [];
  let humanReview: HumanReview = 'unavailable';
  let associatedHumanReview: AttemptHumanReview = 'unavailable';
  let learningProofUnavailable = false;
  try {
    const proofResult = await supabase.from('run_learning_attempt_contexts').select('*')
      .eq('run_id', r.id).order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (proofResult.error) learningProofUnavailable = true;
    else if (proofResult.data) {
      learningProof = proofResult.data as LearningProof;
      if (!Array.isArray(learningProof.context?.rules)
        || (learningProof.context.managerPolicy === 'stage_selected_private' && learningProof.context.rules.length > 0)) {
        learningProofUnavailable = true;
      } else if (learningProof.context.rules.length) {
        const handlingResult = await supabase.from('run_learning_handling_receipts')
          .select('rule_version_id,handling,reason,evidence_binding,causation_claim')
          .eq('attempt_context_id', proofResult.data.id).order('created_at', { ascending: true });
        if (handlingResult.error || !Array.isArray(handlingResult.data)) learningProofUnavailable = true;
        else learningHandling = (handlingResult.data || []) as HandlingReceipt[];
      }
      ({ humanReview, associatedHumanReview } = await readHumanReview(supabase, session.user.id, r.id, learningProof.id));
    }
  } catch { learningProofUnavailable = true; }

  // Resolve the agent this run belongs to. Used to have been a .find() over the
  // full listWorkflows() catalog — but that catalog is heavily cached (1h) and,
  // more importantly, is the PUBLIC-ish list; a private/unproven/just-generated
  // agent (the founder's own tax-return agent, minutes old) never appears in it,
  // so `wf` silently came back undefined and the run title fell back to plain
  // (non-clickable) text — the exact bug the founder hit. Mirrors the agent
  // page's own resolution: try the public read first, then the caller's OWN
  // (private) workflows, same as workflows/[slug]/page.tsx does.
  let wf: Awaited<ReturnType<typeof getWorkflow>> = null;
  try {
    wf = (await getWorkflow(r.skill_slug)) || (await getMyWorkflow(r.skill_slug));
  } catch { /* best-effort — title/agent-link simply falls back to plain text */ }
  const name = wf?.name || humanize(r.skill_slug);
  // Live step trace (migration 0080): each entry is a note the run reported at a
  // step boundary. For a stalled run, the last entry is WHERE it got stuck.
  // Fetched defensively in its OWN query so a pre-migration schema (no progress
  // column) can never turn the whole run fetch into a 42703 error — this page
  // hard-fails to "not found" on a select error, and we must not regress that.
  let progress: RunProgress | null = null;
  try {
    const { data: pr } = await supabase
      .from('skill_runs').select('progress').eq('id', params.id).maybeSingle();
    progress = ((pr as { progress?: RunProgress } | null)?.progress) ?? null;
  } catch { /* column not present yet — trace simply doesn't render */ }
  const steps = progress?.history ?? [];

  // Live per-step checklist (migration 0089): the canonical done/running/pending
  // list for a chain/workflow run, distinct from the free-text trace above. Same
  // defensive own-query pattern as `progress` — a pre-migration schema (no
  // steps_state column) must never 42703 the whole page.
  let stepsState: RunStep[] = [];
  try {
    const { data: ss } = await supabase
      .from('skill_runs').select('steps_state').eq('id', params.id).maybeSingle();
    const raw = (ss as { steps_state?: RunStep[] } | null)?.steps_state;
    if (Array.isArray(raw)) stepsState = raw as RunStep[];
  } catch { /* column not present yet — checklist simply doesn't render */ }

  // Completion Controller verdict and terminal-close provenance are fetched
  // before approval recovery is derived. Keep this in its own defensive query:
  // older schemas may not have the additive columns, but a current failed run
  // must not be classified with an undefined close reason and lose its exact
  // Desktop approval continuation control.
  let verificationStatus: VerificationStatus = null;
  let closeReason: string | null = r.run_close_reason ?? null;
  let artifactProvenanceAvailable = Object.hasOwn(r, 'run_close_reason');
  try {
    const { data: vr, error: provenanceError } = await supabase
      .from('skill_runs').select('verification_status, run_close_reason').eq('id', params.id).maybeSingle();
    const row = vr as { verification_status?: VerificationStatus; run_close_reason?: string | null } | null;
    verificationStatus = row?.verification_status ?? null;
    if (!artifactProvenanceAvailable && !provenanceError && row) {
      closeReason = row.run_close_reason ?? null; artifactProvenanceAvailable = true;
    }
  } catch { /* columns not present yet — badge/reason simply don't render */ }
  verifiedArtifacts = withOwnerExportProvenance(verifiedArtifacts, closeReason, artifactProvenanceAvailable);

  const localApprovalContinuationRecovery = isApprovalContinuationRecovery({
    runState: r.run_state,
    reviewStatus: r.review_status,
    outputMarkdown: r.output_markdown,
    steps: stepsState,
    progress,
    closeReason,
    // Manager L1 compositor runs can stop before the portable delivery manifest
    // exists.  Their validated scene execution contract is the earlier,
    // run-specific authority for the exact render being approved; do not require
    // the later step-17 manifest to recover a step-6 Desktop approval hold.
    hasReviewEvidence: verifiedArtifacts.some((artifact) =>
      artifact.role === 'manifest'
      || artifact.relativePath === 'scene-execution-contract.json'
      || artifact.relativePath.endsWith('/scene-execution-contract.json')
      || artifact.relativePath === 'clean-cut-review-plan.json'
      || artifact.relativePath.endsWith('/clean-cut-review-plan.json')),
    hasFinalOutput: verifiedArtifacts.some((artifact) => artifact.role === 'final_output'),
  });
  // The backend owns the exact eligibility decision, including immutable
  // workflow-version and Desktop input authority checks unavailable to this
  // direct Supabase page. Keep the local classifier only as a deploy-order and
  // connectivity fallback; the click is independently rechecked server-side.
  let approvalContinuationRecovery = localApprovalContinuationRecovery;
  try {
    const disposition = await callBackend(
      `/api/v2/me/run-requests/approval-recovery/${encodeURIComponent(r.id)}`,
      { jwt: session.access_token },
    );
    if (disposition?.ok === true && typeof disposition.available === 'boolean') {
      approvalContinuationRecovery = disposition.available;
    }
  } catch (error) {
    // A brief dashboard-before-backend deploy may still use the exact local
    // compatibility classifier. Any other failure is an authority outage, not
    // permission to advertise a continuation the server could not verify.
    if (!(error instanceof BackendError && error.status === 404)) {
      approvalContinuationRecovery = false;
    }
  }

  const pending = r.review_status === 'pending' || approvalContinuationRecovery;
  const needsInput = r.review_status === 'needs_input';
  const reviewAmendment = (pending || needsInput)
    ? await loadReviewAmendmentTarget(supabase, session.user.id, r.id, r.continued_from_run_id ?? null)
    : null;
  const held = pending || needsInput;
  const effectiveHoldKind = approvalContinuationRecovery ? 'approval_before_action' : holdKind;
  // A paid approval is its own immutable authority. The generic held-run action
  // can queue an unconstrained continuation, so it must never appear for this
  // hold kind. Read the complete, owner-scoped manifest summary and fail closed
  // when the backend is old, unavailable, or returns anything malformed.
  let paidActionApproval: PaidActionApprovalView = { state: 'unavailable', reason: 'missing' };
  if (held && holdKind === 'approval_before_action') {
    try {
      const detail = await callBackend(`/api/v2/runs/${encodeURIComponent(r.id)}`, { jwt: session.access_token });
      paidActionApproval = parsePaidActionApprovalRead(detail, r.id);
      stagePreview = parseStagePreviewRead(detail, r.id);
    } catch {
      paidActionApproval = { state: 'unavailable', reason: 'request_failed' };
    }
  }
  const heldApprovalSurface = classifyHeldApprovalSurface({
    held,
    pending,
    holdKind: holdKind ?? null,
    approvalRecovery: approvalContinuationRecovery,
    paidActionApproval,
  });
  // Has a DIFFERENT automatic recovery already delivered the real answer for
  // this run? (2026-07-24 fix.) A successfully-recovered run's PARENT row stays
  // stalled/failed with an empty output_markdown forever — its heartbeat is
  // refused once superseded — so without this check it would look perpetually
  // "recoverable" here even though the continuation already did the real work.
  // Same defensive own-query pattern as progress/stepsState above.
  type RecoveryAttempt = { id: string; status: string; summary: string | null; next_action: string | null; recover_request_id: string | null };
  let alreadyRecoveredElsewhere = false;
  let recoveryAttempt: RecoveryAttempt | null = null;
  try {
    const { data: rec } = await supabase
      .from('run_recovery_attempts')
      .select('id,status,summary,next_action,recover_request_id').eq('target_run_id', params.id).eq('status', 'recovered')
      .order('created_at', { ascending: false }).limit(1).maybeSingle();
    alreadyRecoveredElsewhere = !!rec;
    recoveryAttempt = rec as RecoveryAttempt | null;
  } catch { /* table not present yet — nothing to gate on, the server re-checks anyway */ }

  // Salvage affordance: this run may have DONE the work and died before reporting
  // it (the founder's Remotion render, twice). The server re-checks this AND the
  // already-recovered-elsewhere fact under lock; see lib/run-recovery.ts on why
  // the mirror stays optimistic.
  // A deliverable, not a transcript (2026-09-10): the affordance requires a
  // Desktop-VALIDATED final artifact. Heartbeat/step counts never qualify.
  const recovered = alreadyRecoveredElsewhere
    ? { recoverable: false, looksComplete: false, lastNote: null, stepCount: 0, transcriptOnly: false, deliverable: null, reason: 'not_recoverable_state' as const }
    : deriveRecoveredWork({ runState: r.run_state, outputMarkdown: r.output_markdown, progress, stepsState, validatedArtifacts: recoveryArtifacts });
  const recoveredFinalArtifact = verifiedArtifacts.find((artifact) => artifact.role === 'final_output') ?? null;
  const recoveryPresentation = {
    hasValidatedFinalOutput: !!recoveredFinalArtifact,
    runState: r.run_state,
    // An incomplete heartbeat trace is preserved evidence, not a deterministic
    // continuation. Calling it one produced the contradictory UI where a run
    // stopped before Remotion/QA offered only "Mark as done". The manual salvage
    // lane is deterministic only when the trace itself looks complete; otherwise
    // a product-specific continuation must be supplied by the backend.
    hasDeterministicContinuation: approvalContinuationRecovery
      || (recovered.recoverable && recovered.looksComplete)
      || alreadyRecoveredElsewhere,
  };

  // Next-agent recommendations (recommendation engine v1, RECOMMENDATION_ENGINE_PLAN
  // §1.5). Fetched defensively in its OWN query — the skill_runs.recommendations
  // jsonb column may not be live yet, and a 42703 here must never break the page
  // (same precedent as `progress` above). Absent column ⇒ no cards.
  let recommendations: Recommendation[] = [];
  try {
    const { data: rec } = await supabase
      .from('skill_runs').select('recommendations').eq('id', params.id).maybeSingle();
    const raw = (rec as { recommendations?: unknown } | null)?.recommendations;
    if (Array.isArray(raw)) recommendations = raw as Recommendation[];
  } catch { /* column not present yet — cards simply don't render */ }

  // Improvement-loop feedback (migration 0074), the same columns lib/inbox.ts
  // loads for the Results overlay. Fetched defensively in its OWN query so a
  // pre-migration schema (no feedback_* columns) can never 42703 the page —
  // absent columns just mean we fall back to the GENERIC_FEEDBACK questions in
  // <RunFeedback>, so every run stays rateable from this permalink too.
  let feedbackQuestions: FeedbackQuestion[] | null = null;
  let feedbackAnswers: Record<string, string> | null = null;
  let feedbackAt: string | null = null;
  try {
    const { data: fb } = await supabase
      .from('skill_runs')
      .select('feedback_questions, feedback_answers, feedback_at')
      .eq('id', params.id)
      .maybeSingle();
    const row = fb as {
      feedback_questions?: FeedbackQuestion[] | null;
      feedback_answers?: Record<string, string> | null;
      feedback_at?: string | null;
    } | null;
    feedbackQuestions = row?.feedback_questions ?? null;
    feedbackAnswers = row?.feedback_answers ?? null;
    feedbackAt = row?.feedback_at ?? null;
  } catch { /* columns not present yet — RunFeedback uses its generic fallback */ }

  // Proposed follow-up actions for this run (run_actions, migration 0090). The
  // structured version of the deliverable's "Holds / Next steps" — surfaced as
  // one-tap buttons at the TOP of the run. Defensive own-query: a pre-migration
  // schema (no run_actions table) must never 42703 the page — absent ⇒ no buttons.
  let runActions: RunActionItem[] = [];
  try {
    const { data: ra } = await supabase
      .from('run_actions')
      .select('id, kind, label, summary, preset_prompt, fulfillment, confirmation_label, readiness, blocker, confidence, status, request_id')
      .eq('run_id', params.id)
      .in('status', ['open', 'acting', 'done'])
      .order('rank', { ascending: true });
    if (Array.isArray(ra)) {
      runActions = ra as RunActionItem[];
      // `acting` normally means queued. The two exact terminal refusal shapes
      // the backend can retry are the exception: the original fallback fence,
      // and server-owned stale-broker convergence refusing revalidation. The UI
      // must not strand either as a permanent green Queued/done receipt. Read
      // failure stays fail-closed as queued.
      const requestIds = runActions.map((a) => a.request_id).filter((id): id is string => !!id);
      if (requestIds.length) {
        const { data: requests } = await supabase
          .from('run_requests')
          .select('id, status, lifecycle_state, failure_reason')
          .in('id', requestIds);
        const byId = new Map((requests || []).map((request) => [request.id, request]));
        runActions = runActions.map((action) => {
          const linked = action.request_id ? byId.get(action.request_id) : null;
          return linked ? {
            ...action,
            linked_request_status: linked.status as RunActionItem['linked_request_status'],
            linked_request_lifecycle: linked.lifecycle_state,
            linked_request_failure_reason: linked.failure_reason,
          } : action;
        });
      }
      // Completed actions normally stay off this live-action shelf. Retain only
      // the one exact completed shape the backend can safely recover: an
      // approve-render action still linked to an exactly retryable terminal
      // request. This also repairs rows falsely marked done by convergence or
      // the old adoption path without resurfacing historical completed actions.
      runActions = runActions.filter((action) => action.status !== 'done' || isRetryableApprovalAction(action));
    }
  } catch { /* table not present yet — action buttons simply don't render */ }

  // Completion Controller verdict (migration 0102, skill_runs.verification_status)
  // — did this run actually PRODUCE its deliverable, and with what confidence?
  // Deterministic evidence, not an AI opinion. Same query also grabs
  // run_close_reason (mig 0101) — HOW a run with no output actually ended (a real
  // exit-code failure vs A0's silence-ceiling force-close), so a run that closed
  // with nothing to show can say WHY instead of a dead-end "No deliverable
  // recorded" (founder testing hit this on a watchdog force-close). Defensive
  // own-query: a pre-0101/0102 schema must never 42703 the whole page.
  // The independent Judge and the delivery checks have separate evidence.
  let judgment: RunJudgment | null = null;
  let judgmentReadUnavailable = false;
  let judgmentPending = false;
  let repairRequest: JudgeRepairRequest | null = null;
  let repairReadUnavailable = false;
  try {
    const { data: jr, error: judgmentError } = await supabase.from('run_judgments')
      .select('id, verdict, summary, criteria_results, evidence_refs, paths_taken, next_action, repair_prompt, repair_round, repair_limit, worker_executor, worker_model, judge_executor, judge_model, deterministic_verification, created_at, feedback')
      .eq('run_id', params.id).order('created_at', { ascending: false }).limit(1).maybeSingle();
    judgmentReadUnavailable = !!judgmentError;
    if (!judgmentError) judgment = (jr as RunJudgment | null) || null;
  } catch { judgmentReadUnavailable = true; }
  // Read the additive grade separately: a partial rollout must not erase the
  // existing technical judgment card when the new column is unavailable.
  if (judgment?.id) {
    try {
      const {data: gradeRow, error: gradeError} = await supabase.from('run_judgments').select('creative_grade')
        .eq('id', judgment.id).maybeSingle();
      if (!gradeError) judgment.creative_grade = gradeRow?.creative_grade || null;
    } catch { /* Existing judgment remains visible; missing grade is explicit below. */ }
  }
  if (judgment?.id && judgment.verdict === 'repair') {
    try {
      const { data: rr, error } = await supabase.from('run_requests')
        .select('id, status, lifecycle_state, run_id, created_at').eq('judge_origin_judgment_id', judgment.id).limit(1).maybeSingle();
      if (error) repairReadUnavailable = true;
      else repairRequest = (rr as JudgeRepairRequest | null) || null;
    } catch { repairReadUnavailable = true; }
  }
  // 'cancelled' is included alongside pending/consumed so the client can tell a
  // request that is genuinely still in flight apart from one that will NEVER
  // produce a verdict — without this, a cancelled request looked identical to
  // an active one and the page had no way to stop showing "reviewing".
  let judgeRequestStatus: 'pending' | 'consumed' | 'cancelled' | null = null;
  let judgeRequestCreatedAt: string | null = null;
  let failedJudgeRetry: { requestId: string; runId: string } | null = null;
  if ((!judgment || canRetryJudgeReview(judgment)) && !judgmentReadUnavailable) {
    try {
      // Preserve the bounded polling deadline, measuring a recovered review
      // from its successful requeue rather than this request's old birth.
      let activeReviewQuery = supabase.from('run_requests')
        .select('id, status, created_at, bootstrap_retry_epoch').eq('judge_target_run_id', params.id)
        .in('status', ['pending', 'consumed', 'cancelled'])
        .order('created_at', { ascending: false });
      if (judgment) activeReviewQuery = activeReviewQuery.neq('status', 'cancelled');
      if (judgment?.created_at) activeReviewQuery = activeReviewQuery.gt('created_at', judgment.created_at);
      const { data: jq, error: requestError } = await activeReviewQuery.limit(1).maybeSingle();
      if (requestError) throw new Error('judge_request_unavailable');
      judgmentPending = !!jq;
      judgeRequestStatus = (jq && jq.status) || null;
      judgeRequestCreatedAt = jq && jq.status !== 'cancelled' ? await readJudgeReviewAge(supabase, session.user.id, jq) : (jq?.created_at || null);
      if (!judgmentPending && !judgment) {
        // Preserve the unfiltered active-review read above, including Manager QA.
        // Only an ordinary Judge can expose this retained prelaunch recovery.
        const { data: ordinary, error: ordinaryError } = await supabase.from('run_requests')
          .select('id, status, lifecycle_state, run_id, created_at, bootstrap_retry_epoch').eq('judge_target_run_id', params.id)
          .eq('user_id', session.user.id).eq('kind', 'judge').eq('source', 'implexa-judge')
          .is('manager_verification_request_id', null)
          .in('status', ['pending', 'consumed', 'cancelled', 'done']).order('created_at', { ascending: false }).limit(1).maybeSingle();
        if (ordinaryError) throw new Error('judge_recovery_read_unavailable');
        // A new ordinary review may have appeared between these reads.
        if (ordinary && ordinary.status !== 'done') {
          judgmentPending = true;
          judgeRequestStatus = ordinary.status;
          judgeRequestCreatedAt = ordinary.status !== 'cancelled' ? await readJudgeReviewAge(supabase, session.user.id, ordinary) : ordinary.created_at;
        } else if (ordinary?.status === 'done' && ordinary.lifecycle_state === 'failed' && ordinary.run_id && ordinary.run_id !== params.id) {
          failedJudgeRetry = { requestId: ordinary.id, runId: ordinary.run_id };
        }
      }
    } catch { judgmentReadUnavailable = true; judgmentPending = false; failedJudgeRetry = null; }
  }

  let creativeGradeNotice: string | null = null;
  let creativeGradePlainNotice: string | null = null;
  if (requiresCreativeReview && !judgment?.creative_grade) {
    creativeGradeNotice = judgmentReadUnavailable ? 'Tukido could not check the creative grade.'
      : judgmentPending ? 'The creative grade is pending. You can already open the result.'
        : 'A creative grade is unavailable for this result.';
    creativeGradePlainNotice = judgmentReadUnavailable ? 'Tukido could not check the quality review.'
      : judgmentPending ? 'The quality review is in progress.' : 'A visual quality score is unavailable for this result.';
  }

  const agentHref = wf
    ? `/workflows/${encodeURIComponent(r.skill_slug)}?source=${encodeURIComponent(wf.source)}`
    : `/workflows/${encodeURIComponent(r.skill_slug)}`;
  let preferenceInstallationId: string | null = null;
  let preferenceCheckFailed = false;
  // The editor accepts local files. A verified video can be the entire
  // delivery, even when this run has no accompanying markdown.
  const hasPreferenceResult = r.output_markdown || (r.run_state === 'completed' && verifiedArtifacts.some(isValidatedVideoOutput));
  if (runWorkflowVersionId && hasPreferenceResult && !held) {
    try {
      const context = await callBackend(`/api/v2/agent-training/versions/${runWorkflowVersionId}/installation-preferences`, {jwt: session.access_token});
      if (context?.ok === true && typeof context.scope?.installationId === 'string' && UUID_RE.test(context.scope.installationId)
        && context.scope?.agent?.slug === r.skill_slug && context.scope?.agent?.currentVersionId === runWorkflowVersionId) {
        preferenceInstallationId = context.scope.installationId;
      } else preferenceCheckFailed = true;
    } catch (error) {
      // 404 is the ordinary refusal for an owner or a version with no eligible pin.
      preferenceCheckFailed = !(error instanceof BackendError && error.status === 404 && error.body?.reason === 'installation_preference_unavailable');
    }
  }

  // The routine's Claude task id (when this agent has a live schedule) powers the
  // "Open the routine in Claude" deep link + the "Continue in Claude" handoff that
  // lets the user actually resume a run paused at a human-approval gate. We also
  // read the routine's STATUS so a paused routine's leftover running/stalled row
  // renders as a quiet "Paused" rather than a loud "This run stalled" card.
  // Prefer the run's own parent routine (scheduled_skill_id); fall back to the
  // agent's schedule by slug for legacy rows that predate scheduled_skill_id.
  const schedQuery = supabase
    .from('scheduled_skills')
    .select('claude_task_id, status, destination, post_run_action')
    .limit(1);
  const { data: schedRows } = r.scheduled_skill_id
    ? await schedQuery.eq('id', r.scheduled_skill_id)
    : await schedQuery.eq('skill_slug', r.skill_slug);
  const claudeTaskId = schedRows?.[0]?.claude_task_id || null;
  const routinePaused = schedRows?.[0]?.status === 'paused';

  // Does APPROVING trigger DEFERRED AGENT WORK it does itself (render/publish/deploy
  // on approval) vs is it DELIVER-ONLY (a draft/brief the human acts on — "posted by
  // hand")? Drives the held-run primary: "Approve & finish" (queue a continue so the
  // agent does that work) vs "Mark as done" (just close — no pointless "all done"
  // run). DEFAULT deliver-only; flip to ship ONLY on a strong signal — an auto
  // post_run_action, or the deliverable explicitly naming a step it runs ON APPROVAL.
  // (A delivery destination like email/dashboard/slack is NOT a ship step — it just
  // sends you the result; treating it as ship made HN drafts queue a dead continue.)
  const hasShipStep =
    !!schedRows?.[0]?.post_run_action ||
    (!!r.output_markdown && SHIP_STEP_RE.test(r.output_markdown.replace(/[*_`]/g, '')));

  // On-demand detection for the "make it recurring" nudge: does this agent have
  // ANY recurring (cron) schedule on the books (active or paused)? If not, it
  // only ever runs when the user kicks it off — so once a run finishes cleanly
  // we offer to put it on a clock. Defensive own-query (pre-cron-column schemas
  // must never 42703 the page); on any error we simply don't show the nudge.
  let isOnDemand = false;
  try {
    const { data: cronRows } = await supabase
      .from('scheduled_skills')
      .select('id')
      .eq('skill_slug', r.skill_slug)
      .not('cron_expression', 'is', null)
      .neq('status', 'deleted')
      .limit(1);
    isOnDemand = (cronRows?.length ?? 0) === 0;
  } catch { /* can't tell → don't nudge */ }

  const info = deriveRunState({
    ...r,
    run_close_reason: closeReason,
    review_status: approvalContinuationRecovery ? 'pending' : r.review_status,
    routine_paused: routinePaused,
    reviewActivity,
  });
  if (held || routinePaused || (info.state !== 'running' && info.state !== 'stalled')) projectCheck = null;
  const projectProblem = projectCheck !== 'unavailable' ? projectCheckMessage(projectCheck) : null;
  const quietRun = r.run_state === 'running' && !reviewActivity && !projectProblem
    && (info.label === 'Not started' || runLiveness(r).state === 'quiet');
  // `run_close_reason` also records successful settlement provenance (for
  // example brokered_input_settlement_verified). Only a reason that actually
  // maps to failure copy may create the terminal problem panel; treating every
  // non-null close reason as failure produced the contradictory live card
  // "This run stalled — Finished and delivered a result."
  const coachingPrelaunchReason = engineRouting?.failure_reason === 'input_authority_never_issued'
    && !engineRouting.launch_acknowledged_at
    && engineRouting.launch_failure_reason === 'manager_prelaunch_evidence_unavailable'
    ? engineRouting.launch_failure_reason : null;
  const closeReasonExplanation = closeReasonMessage(coachingPrelaunchReason ?? closeReason);
  const showRunProblem = shouldShowRunProblem(info, closeReasonExplanation);
  const recordedProgressNote = progress?.current?.note || steps.at(-1)?.note;
  const stoppedMessage = showRunProblem ? projectProblem ?? stoppedRunMessage({
    explanation: closeReasonExplanation, steps: stepsState, note: recordedProgressNote,
  }) : null;

  // This run has NOTHING to show. A continuation may still have an exact,
  // durable related run with the explanation: its `continued_from_run_id`
  // parent, or (when viewing the parent) a child that points back to it.
  //
  // Never guess this relationship from scheduled_skill_id or skill_slug. Two
  // unrelated attempts of the same Agent can be months apart and concern
  // different source files; presenting one as the reason for the other is both
  // misleading and a cross-run custody error. If exact lineage has no useful
  // output, render no link and keep the honest local failure narrative.
  // Defensive own-query; never regress the page to "not found" on error.
  type RelatedRun = { id: string; review_status: string | null; run_state: string | null };
  let relatedRun: RelatedRun | null = null;
  if (showRunProblem && !r.output_markdown) {
    try {
      if (r.continued_from_run_id) {
        const { data: parent } = await supabase
          .from('skill_runs')
          .select('id, review_status, run_state')
          .eq('id', r.continued_from_run_id)
          .not('output_markdown', 'is', null)
          .maybeSingle();
        relatedRun = parent as RelatedRun | null;
      } else {
        const { data: children } = await supabase
          .from('skill_runs')
          .select('id, review_status, run_state')
          .eq('continued_from_run_id', r.id)
          .not('output_markdown', 'is', null)
          .order('ran_at', { ascending: false })
          .limit(1);
        relatedRun = (children?.[0] as RelatedRun | undefined) ?? null;
      }
    } catch { /* defensive — link simply doesn't render */ }
  }

  // The run's workspace root powers clickable file paths in the deliverable
  // (resolve a relative `reels/day-18/` to an absolute path the desktop bridge
  // can open / Finder can reveal). Unknown → <FilePathCode> copies the relative
  // path instead. Best-effort; never blocks the page.
  const workspaceRoot = await getWorkspaceRoot(session.access_token);

  // "Retry safely — no work started previously" (backend 0335). A request whose
  // Codex child never attached Implexa's control tools is surfaced as a
  // Needs-You placeholder run that points back at the request. Defensive own
  // query: absent column/row ⇒ no control. The backend decides eligibility; the
  // page only finds the request this run was surfaced for.
  let controlPlaneRetryRequestId: string | null = null;
  let controlPlaneRetrySourceRunId = r.id;
  let requiredTrainingHold = false;
  try {
    const { data: surfaced } = await supabase
      .from('run_requests')
      .select('id, status, lifecycle_state, needs_attention_reason')
      .eq('run_id', r.id)
      .eq('user_id', session.user.id)
      .eq('status', 'done')
      .in('lifecycle_state', ['failed', 'fallback_blocked'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (surfaced?.id && surfaced.lifecycle_state === 'failed') controlPlaneRetryRequestId = surfaced.id as string;
    requiredTrainingHold = surfaced?.lifecycle_state === 'fallback_blocked'
      && surfaced.needs_attention_reason === 'manager_required_reference_training_missing';
    if (!surfaced && showRunProblem) {
      const origin = await readCapabilityRetryOrigin(supabase, session.user.id, r.id, closeReason);
      if (origin) {
        controlPlaneRetryRequestId = origin.requestId;
        controlPlaneRetrySourceRunId = origin.sourceCheckRunId;
      }
    }
  } catch { /* pre-migration schema or unreadable → no control */ }
  // A submitted/uncertain subscription shot is consequential work, so the
  // no-action retry is inappropriate. Reuse the existing managed Continue CTA;
  // request birth still validates the exact frozen inputs and lineage budget.
  let hasRetainedCreditOperation: boolean | null = false;
  if (controlPlaneRetryRequestId && runWorkflowVersionId && !run?.cancel_requested_at) {
    try {
      const { data, error } = await supabase.from('higgsfield_credit_operations')
        .select('id').eq('owner_id', session.user.id)
        .eq('root_request_id', controlPlaneRetryRequestId)
        .in('state', ['submitting', 'uncertain', 'submitted']).limit(1);
      hasRetainedCreditOperation = error ? null : !!data?.length;
    } catch { hasRetainedCreditOperation = null; }
  }
  const lineageRead = await loadProductionLineage(r.id, session.access_token);
  let productionLineage = lineageRead === 'disabled' ? undefined : lineageRead;
  // A disabled server can still hold historical grants. Only a directly bound
  // request with no owner grant for either identity can stand on its own.
  if (lineageRead === 'disabled' && directRequestId && UUID_RE.test(r.id)) {
    try {
      const { data, error } = await supabase.from('outcome_child_grants').select('id')
        .eq('user_id', session.user.id).or(`child_run_id.eq.${r.id},reserved_request_id.eq.${directRequestId}`).limit(1);
      if (!error && Array.isArray(data) && data.length === 0) productionLineage = null;
    } catch { /* unknown lineage keeps Run again unavailable */ }
  }
  // A completed related run must never leave the user with a primary "this run
  // stalled" conclusion. When another run is the authority for this production
  // node, the stall below is a fact about an abandoned attempt, so it is
  // demoted from headline to footnote and the banner carries the real answer.
  const supersededByRelated = supersedesFailureNarrative(productionLineage ?? null);
  let retainedOffer: RetainedOffer | null | undefined = null;
  if (showRunProblem && r.run_state==='failed' && !supersededByRelated && !r.cancel_requested_at && runWorkflowVersionId) {
    try {
      const result=await callBackend(`/api/v2/me/run-requests/retained-finish/${encodeURIComponent(r.id)}`,{jwt:session.access_token});
      retainedOffer=result?.ok===true ? result.offer : undefined;
    } catch { retainedOffer=undefined; }
  }
  const canRunAgain = retainedOffer===null && productionLineage !== undefined && !supersededByRelated && !productionLineage?.suppressRunAgain;
  // Prefer sending the reader to the run that actually did the work — but only
  // when the shell has nothing of its own to lose. The destination discloses
  // where it came from rather than moving the user silently.
  // `?keep=1` is the escape hatch: a reader who deliberately came back to
  // inspect the superseded attempt must not be bounced away from it again.
  const authority = searchParams?.keep === '1'
    ? null : safeToRedirectToAuthority(productionLineage, r.output_markdown, r.id);
  if (authority) redirect(`/runs/${authority}?superseded=${encodeURIComponent(r.id)}`);
  const arrivedFromSupersededShell = typeof searchParams?.superseded === 'string'
    && UUID_RE.test(searchParams.superseded) ? searchParams.superseded : null;

  const attention = searchParams?.attention==='1' || judgment?.verdict==='blocked'
    ? await getAttention() : null;
  const judgeDecision = attention?.items.find(item=>item.sourceType==='judge_block'&&item.runId===r.id&&!item.resolvedAt);
  const showRequestedRunAction = searchParams?.action==='1' && artifactProvenanceAvailable
    && !held && !approvalContinuationRecovery && runActions.length>0;

  const showProgressLayout = info.state !== 'completed' || held || showRunProblem;
  const surface = resultSurface({ runId:r.id, completed:!showProgressLayout, closeReason, provenanceAvailable:artifactProvenanceAvailable, reviewLive:competencePacket.live, reviewRunId:competencePacket.run?.id });
  const showFinishedReview = surface === 'review';
  const teamInput = showFinishedReview && closeReason === 'brokered_input_settlement_verified'
    && teamFileContinuation(r.id, productionLineage, competencePacket, teamBindings);
  // An unreadable Review can hide a pending revision or saved notes. Keep
  // Retry review visible without offering the standalone composer in its place.
  const teamReviewUnavailable = !competencePacket.live && closeReason === 'brokered_input_settlement_verified'
    && isSettledTeamRecipient(r.id, productionLineage);
  const showRecoveredResult = surface === 'owner_export';
  const packetRun = competencePacket.run;
  const recoveredArtifact = showRecoveredResult && competencePacket.live
    && packetRun?.id === r.id && packetRun.closeReason === 'owner_verified_export'
    ? competencePacket.artifacts.find(file => file.id === packetRun.recoveredFeedbackArtifactId
      && file.runId === r.id && file.status === 'validated')
    : undefined;
  const feedbackSession = competencePacket.session;
  const recoveredFeedbackReady = !!recoveredArtifact && competencePacket.sources.issues === 'ready'
    && competencePacket.sources.session === 'ready'
    && (!feedbackSession || (['draft','submitting','submitted'].includes(feedbackSession.state)
      && feedbackSession.selectedArtifactId === recoveredArtifact.id));
  const recoveredIssues = recoveredFeedbackReady
    ? competencePacket.issues.filter(issue => issue.artifactId === recoveredArtifact?.id && issue.purpose === 'recovered_feedback')
    : [];
  const canReviseRecoveredExport = recoveredFeedbackReady && packetRun?.recoveredRevisionAvailable === true;
  const runHref = `/runs/${encodeURIComponent(r.id)}`;
  if (showRecoveredResult && searchParams?.feedback === '1') {
    return <main className="app-page workspace-page"><div className="app-content">
      <Link href={runHref} className="text-secondary text-ink-500">← Run result</Link>
      <h1 className="mt-4 text-2xl font-semibold text-ink-50">Feedback on saved video</h1>
      {recoveredFeedbackReady && recoveredArtifact
        ? <WorkPageAction anchor={`recovered-feedback-${r.id}`} label={name} action="Open video feedback">
          <RecoveredExportFeedback artifact={recoveredArtifact} agentName={name} agentSlug={packetRun?.slug}
            session={feedbackSession} canRevise={canReviseRecoveredExport} issues={recoveredIssues} />
        </WorkPageAction>
        : <p role="alert">We couldn’t verify the saved video or load its feedback. Refresh to try again.</p>}
    </div></main>;
  }
  const heldInputCheckpoint = playbookCheckpoint && 'id' in playbookCheckpoint ? playbookCheckpoint : null;
  const replyInChat = needsInput && !pending && !judgeDecision && !recoveredGithubSummary
    && heldApprovalSurface === 'generic' && effectiveHoldKind !== 'approval_before_action'
    && stagePreview.state === 'not_applicable' && !reviewAmendment
    && (playbookCheckpoint
      ? !!heldInputCheckpoint?.requiresFollowUp && !heldInputCheckpoint.connectorAction && !!followUp?.length && !!followUpVersionId
      : !playbookCheckpointFollowUp || !!followUp?.length && !!followUpVersionId);
  const heldRunDecision = heldApprovalSurface !== 'none' || stagePreview.state === 'ready'
    ? <>
        {/* The ONE action surface for a held run — context-aware primary (Approve &
            finish / Mark as done / Answer & continue), Request-changes on demand, a
            quiet Dismiss, and power-user escapes under "⋯". Replaces the old banner +
            Approve & finish + Mark done + always-open Continue box + Hide/Dismiss pile. */}
        {heldApprovalSurface === 'paid_action' && (
          <div className="mb-6">
            <PaidActionApproval runId={r.id} view={paidActionApproval} />
          </div>
        )}
        {stagePreview.state === 'ready' && <div className="mb-6"><StagePreviewReview summary={stagePreview.summary} /></div>}
        {(heldApprovalSurface === 'unavailable' || heldApprovalSurface === 'generic' && effectiveHoldKind === 'approval_before_action' && stagePreview.state === 'unavailable') && (
          <div className="mb-6 rounded-lg border border-amber-500/40 bg-amber-500/[0.08] p-5" role="alert">
            <p className="text-reading font-semibold text-ink-100">Approval details unavailable</p>
            <p className="mt-2 text-reading text-state-needs">
              Tukido could not verify what this pending approval authorizes. No continuation is available until the exact hold details can be loaded.
            </p>
            <a href={`/runs/${encodeURIComponent(r.id)}`} className="btn-outline mt-3 inline-flex px-4 py-2 text-secondary">Reload approval details</a>
          </div>
        )}
        {heldApprovalSurface === 'generic' && playbookCheckpoint && (
          <div className="mb-6">
            {'id' in playbookCheckpoint && (!playbookCheckpoint.requiresFollowUp || (followUp?.length && followUpVersionId))
              ? <RunContinueBox key={playbookCheckpoint.id} runId={r.id} agentName={name} slug={r.skill_slug} pending
                  checkpoint={playbookCheckpoint} workflowVersionId={followUpVersionId}
                  followUp={playbookCheckpoint.requiresFollowUp ? followUp ?? [] : []} inChat={replyInChat} />
              : <p role="alert">The saved decision could not be loaded. Refresh to try again.</p>}
          </div>
        )}
        {heldApprovalSurface === 'generic' && (effectiveHoldKind !== 'approval_before_action' || stagePreview.state === 'not_applicable') && !playbookCheckpoint && (
          <div className="mb-6">
            {playbookCheckpointFollowUp ? (followUp?.length && followUpVersionId
              ? <RunContinueBox runId={r.id} agentName={name} slug={r.skill_slug} pending checkpoint={{}}
                  workflowVersionId={followUpVersionId} followUp={followUp} inChat={replyInChat} />
              : <p role="alert">The questions for this checkpoint could not be loaded. Refresh to try again.</p>)
            : <RunActions
              runId={r.id}
              agentName={name}
              reviewStatus={pending ? 'pending' : 'needs_input'}
              holdKind={effectiveHoldKind}
              hasShipStep={hasShipStep}
              stepsState={stepsState}
              claudeTaskId={claudeTaskId}
              skillSlug={r.skill_slug}
              workflowVersionId={runWorkflowVersionId}
              approvalRecovery={approvalContinuationRecovery}
              nonPaidApprovalVerified={paidActionApproval.state === 'not_applicable'}
              reviewAmendment={reviewAmendment}
              inChat={replyInChat}
            />}
          </div>
        )}

      </> : null;
  const heldRunControls = heldRunDecision && <WorkPageAction
    key={`decision:${r.id}:${runWorkflowVersionId ?? 'historical'}`} anchor={`run-decision-${r.id}`} label={name}
    action="Open run decision" shortcut={false}>
    {replyInChat ? <p className="sr-only">Reply to this run in Work chat.</p> : heldRunDecision}
  </WorkPageAction>;
  const runProblem = <>
        {showRunProblem ? (
          // A run can stop after writing a partial result. Show recovery
          // alongside that material and keep the two states distinct.
          <div className={`rounded-lg border p-5 ${
            supersededByRelated || info.label==='Stopped' ? 'border-ink-800 bg-ink-950/40' : 'border-amber-500/40 bg-amber-500/[0.06]'
          }`}>
            {/* When a related run is the authority for this production node,
                the stall is a fact about an ABANDONED ATTEMPT, not about the
                work — the banner above already says what actually happened. So
                this stops being the page's conclusion and becomes a footnote.
                Leading with "This run stalled" over a completed sibling is the
                exact reading that made a successful production look broken. */}
            <div className={`text-secondary mb-1 ${supersededByRelated ? 'text-ink-300' : 'font-semibold text-ink-50'}`}>
              {supersededByRelated
                ? 'What this superseded attempt recorded before it was replaced'
                : info.label==='Stopped'&&!recoveredFinalArtifact ? 'Run stopped'
                : planningIncident && !recoveredFinalArtifact ? 'Planning couldn’t finish' : runProblemHeadline(recoveryPresentation, info.label === 'Failed')}
            </div>
            <p className="text-reading text-ink-300 ">{planningIncident && !recoveredFinalArtifact
              ? (planningIncident.savedStageIndex !== null
                ? `Tukido stopped while checking this agent’s coaching. Step ${planningIncident.savedStageIndex} was saved. Open Ask Tukido to see the available recovery.`
                : 'Tukido stopped while checking this agent’s coaching. Open Ask Tukido to see what was reported.')
              : stoppedMessage ?? (info.label === 'Failed' && !info.permissionBlocked ? 'The run ended in error.' : info.reason)}</p>
            {info.permissionBlocked && (
              <p className="text-reading text-state-needs mt-2 ">
                It was blocked on a permission it could not auto-approve (often a file write or a tool outside the
                pre-approved set). Open the agent, grant it on the setup card, then run it again.
              </p>
            )}
            {relatedRun && productionLineage === null && (
              <div className="mt-3 rounded-md border border-emerald-500/40 bg-emerald-500/[0.07] px-3 py-2.5 text-secondary">
                {/* Honest lead-in: only call it "good news" when the sibling is an
                    actual clean success. A held run (needs_input/pending) or a
                    sibling that's ALSO failed but wrote a real explanation (the
                    founder's exact confusion — one silent timeout next to another
                    run of the same agent that self-explained why it stopped) gets
                    neutral framing instead of a false "finished" claim. */}
                <span className="text-ink-200">
                  {relatedRun.review_status === 'needs_input' || relatedRun.review_status === 'pending'
                    ? 'This agent has a related run waiting on you — it explains what happened. '
                    : relatedRun.run_state === 'failed'
                      ? 'This agent has a related run with more detail on what happened. '
                      : 'Good news — this agent already has a finished run. '}
                </span>
                <Link
                  href={`/runs/${relatedRun.id}`}
                  className="font-medium text-state-ok hover:underline inline-flex items-center gap-1"
                >
                  View the run to see the reason{relatedRun.review_status === 'needs_input' || relatedRun.review_status === 'pending' ? ' (needs you)' : ''} →
                </Link>
              </div>
            )}
            {/* The run may have finished its work and died before reporting it —
                the trace above (or the step checklist) is the evidence. Never
                auto-promoted: the user reads it and decides. Withheld entirely
                when a DIFFERENT automatic recovery already delivered the real
                answer for this run (alreadyRecoveredElsewhere) — the server would
                refuse it anyway, but showing the button over a stale trace when
                the real result already exists elsewhere is worse than showing
                nothing. */}
            {retainedOffer === undefined
              ? <p role="alert" className="mt-3">Couldn’t check saved work. <a className="underline" href={`/runs/${r.id}`}>Check again</a></p>
              : retainedOffer && <PreservedWorkContinuation runId={r.id} slug={r.skill_slug} workflowVersionId={runWorkflowVersionId} offer={retainedOffer} />}
            {retainedOffer===null && recovered.recoverable && (recovered.looksComplete ? (
              <div className="mt-3 rounded-md border border-emerald-500/40 bg-emerald-500/[0.07] px-3 py-3">
                <div className="text-secondary font-semibold text-ink-100 mb-0.5">Work recovered — review and finalize</div>
                <p className="text-reading text-ink-300 ">
                  A validated deliverable ({recovered.deliverable?.relativePath}) exists for this run, which stopped
                  without recording a result{recovered.stepCount ? ` after ${recovered.stepCount} step${recovered.stepCount === 1 ? '' : 's'}` : ''}.
                  The trace indicates the work finished; review it before marking the run recovered — marking it done records the validated artifact as the result, never the trace.
                </p>
                <div className="mt-3">
                  <FinalizeRecoveredButton runId={r.id} looksComplete />
                </div>
              </div>
            ) : (
              <div className="mt-3 rounded-md border border-amber-500/40 bg-amber-500/[0.07] px-3 py-3">
                <div className="text-secondary font-semibold text-ink-100 mb-0.5">Partial work is preserved — continuation required</div>
                <p className="text-reading text-ink-300 ">
                  A validated deliverable ({recovered.deliverable?.relativePath}) exists, but this run reported {recovered.stepCount} progress update{recovered.stepCount === 1 ? '' : 's'} and stopped before the trace showed completion.
                  Tukido will not offer “Mark as done.” Continue only through a typed recovery action that verifies and reuses the preserved work.
                </p>
                <PreservedWorkContinuation runId={r.id} slug={r.skill_slug} workflowVersionId={runWorkflowVersionId} />
              </div>
            ))}
            {/* Transcript-only evidence is explained, never offered as "done": a
                step trace is not a deliverable, and nothing validated was recovered. */}
            {!recovered.recoverable && recovered.transcriptOnly && (
              <div className="mt-3 rounded-md border border-ink-800 px-3 py-3" data-testid="transcript-only-notice">
                <div className="text-secondary font-semibold text-ink-100 mb-0.5">No deliverable was recovered</div>
                <p className="text-reading text-ink-300 ">
                  This run reported {recovered.stepCount} progress update{recovered.stepCount === 1 ? '' : 's'} and stopped without a verified deliverable.
                </p>
              </div>
            )}
            {/* Distinct from "Run again" below: same request, frozen inputs,
                new fenced generation — and only when the backend proves no work
                started. The component hides itself for every other failure. */}
            {retainedOffer===null && controlPlaneRetryRequestId && !supersededByRelated && !(recovered.recoverable && !recovered.looksComplete) && (
              hasRetainedCreditOperation === null
                ? <p role="alert" className="mt-3 text-reading text-ink-400">Saved media could not be checked. <a href={`/runs/${r.id}`} className="underline">Check again</a></p>
                : hasRetainedCreditOperation
                ? <PreservedWorkContinuation runId={r.id} slug={r.skill_slug} workflowVersionId={runWorkflowVersionId} />
                : <ControlPlaneRetry requestId={controlPlaneRetryRequestId} runId={controlPlaneRetrySourceRunId} />
            )}
            <div className="mt-4 flex flex-wrap gap-3">
              {/* Restarting a superseded attempt would race the run that is
                  actually carrying this production node. */}
              {canRunAgain
                && !planningIncident
                && executionContext?.executor && (executionContext.thread_id || (executionContext.executor === 'claude' && claudeTaskId))
                && !(recovered.recoverable && !recovered.looksComplete)
                && !suppressDuplicateRetry(recoveryPresentation) && (
                <StuckRunButton
                  engine={executionContext.executor}
                  threadId={executionContext.thread_id}
                  workspace={executionContext.workspace}
                  runId={r.id}
                  claudeTaskId={claudeTaskId}
                  permissionCapability={info.permissionBlocked ? (NEEDS_BROWSER_GRANT_RE.test(r.output_markdown || '') ? 'computerUse' : 'browser') : null}
                />
              )}
              {/* "Run again" is withheld once the parent has SETTLED this node
                  as a success: it would duplicate work the production already
                  finished and already paid for. More work is ordered from the
                  production, not from a diagnostic page for one of its steps. */}
              {canRunAgain && !planningIncident && !suppressDuplicateRetry(recoveryPresentation) && (
                <Link href={agentHref} className="btn-outline text-secondary px-4 py-2">Run again</Link>
              )}
              {productionLineage && (
                <Link href={`/runs/productions/${productionLineage.productionId}`} className="btn-outline text-secondary px-4 py-2">
                  Open the production
                </Link>
              )}
              <Link href="/work" className="btn-outline text-secondary px-4 py-2">Back to Work</Link>
            </div>
          </div>
        ) : quietRun ? (
          // A RUNNING run with no deliverable used to fall through to the bare
          // "No deliverable recorded" line below — which is true and useless. The
          // founder sat on this exact page for 20 minutes watching a spinner while
          // the row's own last_progress_at had never moved off started_at (run
          // ec42bac6). We knew. We just didn't say. Say it.
          <div className="rounded-lg border border-ink-800 bg-ink-950/60 p-5">
            <div className="text-secondary font-semibold text-ink-50 mb-1">{info.label === 'Not started' ? 'This run has not actually started' : 'No progress reported recently'}</div>
            <p className="text-reading text-ink-300 ">{info.reason}</p>
          </div>
        ) : !reviewActivity && !projectProblem && !r.output_markdown && (
          <p className="text-reading text-ink-400 italic">
            {approvalContinuationRecovery
              ? 'The review plan is ready; the final deliverable will be created after approval.'
              // "No deliverable recorded" is true of THIS row and, on a run that
              // was revised, the most misleading true sentence on the page. The
              // pointer above says where the result is; this stops contradicting it.
              : revisedResult
                ? 'No written summary on this run — open the revision linked above to see the newer result.'
                : 'No deliverable recorded for this run.'}
          </p>
        )}

  </>;
  const runChecklist = <>
        {showProgressLayout && !held && !routinePaused && engineRouting?.lifecycle_state==='resuming'
          && engineRouting.id && UUID_RE.test(engineRouting.id)
          && <CheckpointEngineChoice key={engineRouting.id} runId={r.id} requestId={engineRouting.id}/> }
        {/* Live per-step checklist: which of the chain's steps are done / running
            / pending, updating on poll while in flight. Only when the run reported
            structured step state (a chain/workflow via record_run_heartbeat). */}
        {(stepsState.length > 0 || showProgressLayout) && (
          <RunStepChecklist runId={r.id} initialCheckpointWaiting={engineRouting?.lifecycle_state==='resuming'} savedThrough={savedThrough} initialSteps={stepsState} initialRunState={info.state}
            presentation={held?'waiting':info.state} initialNote={recordedProgressNote}
            initialReviewActivity={reviewActivity} initialProjectCheck={projectCheck}
            lastProgressAt={r.last_progress_at}
            stoppedByUser={info.label==='Stopped'}
            startedAt={r.started_at} endedAt={r.completed_at} interruptedAt={r.stalled_at} expectedMs={r.expected_duration_ms} initialNow={Date.now()}/>
        )}

  </>;
  const reservedStopAvailable = closeReason === 'launch_identity_reserved' && !!engineRouting?.launch_acknowledged_at
    && engineRouting.lifecycle_state === 'running' && Array.isArray(engineRouting.brokered_local_input_manifest)
    && engineRouting.brokered_local_input_manifest.length === 0;
  const reportTarget = await marketplaceReportTarget;
  const reportControl = reportTarget ? <MarketplaceReport {...reportTarget} runId={r.id}/> : null;
  const cancellation = <RunStopControl key={r.id} runId={r.id} runState={r.run_state ?? null}
    cancelRequestedAt={run?.cancel_requested_at} reservedStopAvailable={reservedStopAvailable} compact />;

  const continueBox = followUp === null ? <p role="status">The inputs for this version could not be loaded. Refresh to continue.</p> : (<WorkPageAction key={`revision:${r.id}:${runWorkflowVersionId ?? 'historical'}`} anchor={`request-changes-${r.id}`} label={name} action="Ask for changes"><RunContinueBox presentation={showFinishedReview?'finished':undefined} runId={r.id}
              agentName={name}
              followUp={followUp}
              resultRows={followUp.some(f=>f.kind==='text') && r.output_markdown ? resultRowChoices(r.output_markdown) : []}
              slug={r.skill_slug}
              workflowVersionId={runWorkflowVersionId || followUpVersionId}
              pending={false}
              audioEdits={supportsAudioRevision}
              higgsfieldCreditChoices={revisionCreditChoices}
              initialNote={judgment?.verdict === 'repair' ? (judgment.repair_prompt || judgment.next_action || '') : ''}
            /></WorkPageAction>);
  const judgmentPanel = <section className="finished-checks" aria-label="Checked before it reached you">{showFinishedReview&&<><h2 className="finished-checks-title">Checked before it reached you</h2>{(competencePacket.sources.verification!=='ready'||competencePacket.verification.receipts.length>0)&&<p className="finished-check-count">{competencePacket.sources.verification!=='ready'?'Recorded checks could not be loaded.':competencePacket.verification.receipts.length?competencePacket.verification.receipts.every(receipt=>['pass','fail'].includes(receipt.status))?`${competencePacket.verification.receipts.filter(receipt=>receipt.status==='pass').length} of ${competencePacket.verification.receipts.length} recorded checks passed`:`${competencePacket.verification.receipts.length} checks recorded`:'No checks recorded for this result.'}</p>}</>}{creativeGradeNotice && <p role="status" className="mb-4 text-reading text-state-needs">{showFinishedReview?creativeGradePlainNotice:creativeGradeNotice}</p>}
        <RunJudgmentCard presentation={showFinishedReview?'finished':undefined} judgment={judgment} repairRequest={repairRequest} repairReadUnavailable={repairReadUnavailable} currentRunId={r.id}
          finalOutputSha256={finalReviewArtifactSha256} reviewPending={judgmentPending} />
        {judgmentPending && <RunJudgmentPending requestStatus={judgeRequestStatus} createdAt={judgeRequestCreatedAt} />}
        {showFinishedReview && !judgment && !judgmentPending && !judgmentReadUnavailable && !failedJudgeRetry && !creativeGradeNotice &&
          <p className="text-reading text-ink-400">No final Judge verdict has been recorded for this result.</p>}
        {judgmentReadUnavailable && <p className="text-reading text-state-needs">Final review status is unavailable. Refresh to check it again.</p>}
        {failedJudgeRetry && (
          <section className="card border-amber-500/30" aria-label="Final review recovery">
            <h2 className="font-medium text-ink-100">Final review is incomplete</h2>
            <p className="mt-1 text-reading text-ink-300">Your delivered work is unchanged.</p>
            <ControlPlaneRetry requestId={failedJudgeRetry.requestId} runId={failedJudgeRetry.runId} />
          </section>
        )}
        {judgment?.verdict === 'repair' && ['pending', 'consumed'].includes(repairRequest?.status || '') && (
          <RunJudgmentPending phase="repair" requestStatus={(repairRequest?.status as 'pending' | 'consumed') || null} createdAt={repairRequest?.created_at || null} />
        )}</section>;
  const brollAction = <>
        {/* First quality-mode entry point: only offer B-roll generation beside a
            desktop-validated video deliverable. A markdown path is a worker claim,
            not evidence that there is a video to build from. The proposal itself
            is still no-spend; the next page requires an explicit approval. */}
        {r.output_markdown && verifiedArtifacts.some(isValidatedVideoOutput) && (
          <div className="mb-6 rounded-lg border border-sky-500/30 bg-sky-500/[0.07] p-4">
            <p className="text-reading font-medium text-ink-100">Add a B-roll moment</p>
            <p className="mt-1 text-reading text-ink-400">
              Name one 2–10 second window, compare Quick, Professional, and Production, then review the exact maximum before approving anything paid.
            </p>
            <Link href={`/runs/${encodeURIComponent(r.id)}/generate-broll`} className="mt-3 inline-flex btn-primary px-4 py-2 text-secondary">
              Generate B-roll
            </Link>
          </div>
        )}

        {!showProgressLayout&&heldRunControls}

  </>;
  const suggestedActions = <>
        {/* Proposed follow-up actions (run_actions, 0090) — the one-tap "what's
            next" for a DELIVERED run (publish / approve render / …). Held runs use
            RunActions above; this is for the delivered-with-next-steps case the
            founder flagged (a run that shipped real follow-ups but went silent). */}
        {!held && !approvalContinuationRecovery && runActions.length > 0 && (
          <div className="mb-6" id={`run-action-${r.id}`}>
            <RunActionItems runId={r.id} actions={runActions} />
          </div>
        )}

        {/* "Finish this run" — a DELIVERED run that clearly stopped mid-pipeline
            (its notes list remaining/blocked steps) gets a one-tap finish, so the
            user never has to read prose to figure out how to continue. Suppressed
            when the run already surfaced granular run_actions (no double CTA). */}
        {!held && r.run_state === 'completed' && !!r.output_markdown &&
          runActions.length === 0 &&
          PARTIAL_RUN_RE.test(r.output_markdown.replace(/[*_`]/g, '')) && (
          <div className="mb-6">
            <FinishRunButton runId={r.id} slug={r.skill_slug} workflowVersionId={runWorkflowVersionId} />
          </div>
        )}

  </>;
  const laterActions = <>
        {preferenceInstallationId && <p className="mt-5 text-reading">
          <Link className="text-action-accent hover:underline" href={`/training/${encodeURIComponent(r.skill_slug)}?installationId=${preferenceInstallationId}`}>Remember preferences just for me</Link>
          <span className="block text-secondary text-ink-400">A revision changes this result only. Save or manage private preferences separately for future runs of this version.</span>
        </p>}
        {preferenceCheckFailed && <p role="status" className="mt-5 text-reading text-state-needs">Tukido couldn’t check private preferences. Refresh Work to check again.</p>}
        {/* Per-run feedback — the same form the Results overlay shows, so a run
            opened from an Active-Agents card / email / Telegram / the calendar is
            rateable right here instead of forcing a detour through the Runs tab.
            Only when there's a deliverable to rate (matches the overlay). */}
        {r.output_markdown && (
          <div className="mt-5 rounded-lg border border-ink-800 bg-ink-900/40 p-4">
            <RunFeedback
              runId={r.id}
              feedbackQuestions={feedbackQuestions}
              feedbackAnswers={feedbackAnswers}
              feedbackAt={feedbackAt}
              heading
              agentSlug={r.skill_slug}
            />
          </div>
        )}

        {/* Make it recurring — once an ON-DEMAND agent delivers a clean result,
            offer to put it on a schedule so it runs hands-off from now on (the
            whole point of Implexa). Only when there's a real deliverable and the
            agent has no recurring schedule yet. */}
        {r.output_markdown && isOnDemand && (
          <MakeRecurring slug={r.skill_slug} agentName={name} />
        )}

        {/* Chain this agent — "this agent's output feeds your weekly SEO agent".
            One tap composes them into a pipeline. Renders nothing when this
            agent isn't part of any suggested chain. */}
        {r.output_markdown && <RunChainSuggestions slug={r.skill_slug} />}

        {/* Next agents to build — the run's own recommendations, right under its
            output (recommendation engine v1). Renders nothing when there are none. */}
        <NextAgentCards runId={r.id} recommendations={recommendations} />
  </>;
  // Keep the child link next to the files, outside collapsed execution details.
  // A completed child alone proves neither its grade nor a verified delivery.
  const revisionLink = revisedResult && (
    <div className="mb-6 rounded-lg border border-emerald-500/40 bg-emerald-500/[0.07] p-4">
      <p className="text-reading font-semibold text-ink-50">A revision is available</p>
      <p className="mt-1 text-reading text-ink-300 ">
        The revised result is on its own run
        {revisedResult.artifactCount !== null && revisedResult.artifactCount > 0
          ? `, with ${revisedResult.artifactCount} validated file${revisedResult.artifactCount === 1 ? '' : 's'}`
          : ''}. Files on this page belong to the original version shown here.
      </p>
      <div className="mt-3 flex flex-wrap gap-3">
        <Link href={`/review/${encodeURIComponent(revisedResult.runId)}`} className="btn-success text-secondary px-4 py-2">
          Open the revised result
        </Link>
        <Link href={`/runs/${encodeURIComponent(revisedResult.runId)}`} className="btn-outline text-secondary px-4 py-2">
          View revision in Work
        </Link>
      </div>
    </div>
  );
  const finishedView = showRecoveredResult ? <ReviewRoom runId={r.id} agentName={name} agentSlug={r.skill_slug}
    artifacts={recoveredArtifact ? [recoveredArtifact] : []} initialArtifactId={recoveredArtifact?.id}
    production={null} issues={recoveredIssues} session={recoveredFeedbackReady ? feedbackSession : null}
    reviewArtifacts={[]} sources={competencePacket.sources} isApprovalHold={false}
    recoveredFeedback canReviseRecoveredExport={canReviseRecoveredExport} versions={competencePacket.lineage.versions}
    finishedView={{kind:'recovered',reviewHref:recoveredFeedbackReady ? `${runHref}?feedback=1` : null,
      fallbackResult:<p role="status">The video preview could not be loaded. Check the saved files below.</p>,
      afterResult:<>
        <OwnerRecoveredExport artifacts={verifiedArtifacts} runId={r.id}>
          {r.output_markdown && <RunMarkdown markdown={r.output_markdown} workspaceRoot={workspaceRoot}/>}
        </OwnerRecoveredExport>
        {steps.length>0&&<details className="proof-disclosure mt-4"><summary>Interrupted execution history</summary>
          <RunStepTrace entries={steps} live={false} attention={false} stalled={false}/>
        </details>}
      </>}}/> : showFinishedReview ? <ReviewRoom runId={r.id} agentName={name} agentSlug={r.skill_slug}
    reviewLearning={preferenceInstallationId ? 'private' : 'unavailable'}
    customerOwnerId={r.output_markdown && preferenceInstallationId ? session.user.id : undefined} artifacts={competencePacket.artifacts}
    historicalCandidates={competencePacket.historicalCandidates} production={competencePacket.production} issues={competencePacket.issues}
    session={competencePacket.session} reviewArtifacts={competencePacket.reviewArtifacts} sources={competencePacket.sources}
    isApprovalHold={false} versions={competencePacket.lineage.versions}
    finishedView={{reviewHref:`/review/${encodeURIComponent(r.id)}`,teamInput,changes:continueBox,checks:judgmentPanel,
      fallbackResult:r.output_markdown?<div className="prose prose-sm max-w-none"><RunMarkdown markdown={r.output_markdown} workspaceRoot={workspaceRoot}/></div>:undefined,
      afterResult:<VerifiedArtifacts artifacts={verifiedArtifacts} runId={r.id} finished/>}}/> : null;
  const recoveryWarning = artifactProvenanceAvailable && r.run_state === 'completed'
    ? recoveredResultWarning(closeReason, stepsState) : null;
  const hasRunDecision = !recoveredGithubSummary && (!!heldRunControls || showRunProblem);
  const showAskTukido = !recoveredGithubSummary && (showProgressLayout || !!judgeDecision);
  const planningCandidates = planningIncident?.savedStageIndex != null && checkpointedContinuations.status === 'available'
    ? checkpointedContinuations.items.filter(item => !item.kind && item.continuationAttemptId
      && item.attemptLifecycleState === 'attempt_opened' && item.materializationState === 'verified'
      && item.lastCompletedStage === planningIncident.savedStageIndex && item.nextStage === planningIncident.planningStageIndex)
    : [];
  const planningRecovery = planningCandidates.length === 1 ? planningCandidates[0] : undefined;
  const helpAnchor = judgeDecision ? `run-attention-${r.id}` : heldRunControls ? `run-decision-${r.id}`
    : hasRunDecision ? `run-recovery-${r.id}` : `run-progress-${r.id}`;
  const inputLabels = replyInChat && (heldInputCheckpoint || playbookCheckpointFollowUp)
    ? (followUp ?? []).filter(field => field.required).slice(0, 3).map(field => field.label) : [];
  const unroutable = needsInput && !pending && r.run_state === 'failed'
    && closeReason === 'unroutable_no_engine';
  const agentSetupHref = r.skill_slug ? `${agentHref}${agentHref.includes('?') ? '&' : '?'}tab=setup` : null;
  const captureBlocker = workCaptureBlocker(recordedProgressNote);
  const captureSetup = captureBlocker?.openSetup && stoppedMessage?.includes(captureBlocker.message) ? agentSetupHref : null;
  const runHelpPrompt: RunHelpPrompt = judgeDecision
    ? {message: 'The review found something that needs your decision.', actionLabel: 'Review decision'}
    : unroutable
      ? unroutableRunHelp(r.output_markdown, agentSetupHref)
      : replyInChat
        ? {message: heldInputCheckpoint?.question?.trim()
            || (inputLabels.length ? `I need ${inputLabels.join(', ')} to continue this run.` : 'I need your input to continue this run. You can reply with a note or attach a file.'),
          actionLabel: 'Add input'}
        : heldRunControls
          ? {message: heldApprovalSurface === 'unavailable' ? 'I couldn’t load the approval details. Open the decision to try again.'
              : needsInput ? 'This run is waiting for your input. Open the pending decision to see what it needs.'
                : 'This run is waiting for you to review the next step.',
            actionLabel: needsInput ? 'Open input details' : 'Review next step'}
          : showRunProblem
            ? {message: stoppedMessage ?? 'This run stopped before delivery.',
              ...(captureSetup ? {actionLabel: 'Open agent setup', actionHref: captureSetup}
                : {actionLabel: 'View recovery options'})}
            : {message: projectProblem ?? (info.label === 'Not started' || info.state === 'queued' ? 'This run hasn’t started yet.'
              : quietRun ? 'This run hasn’t reported progress recently.' : 'This run is in progress.'),
              actionLabel: 'View run progress'};

  return (
    <main className="app-page workspace-page">
      <div className="app-content">
        <BackLink fallback="/work" label="Work" className="text-secondary text-ink-500 hover:text-ink-200 inline-flex items-center gap-1.5" />
        {requiredTrainingHold && <div role="status" className="mt-4 rounded-lg border border-amber-500/40 px-4 py-3 text-secondary text-ink-200">
          <p className="text-reading">Required reference training is missing. This run stopped before the worker started. Accept replacement training before starting a new run.</p>
          <Link href={`/training/${encodeURIComponent(r.skill_slug)}`} className="mt-2 inline-block underline">Open Training</Link>
        </div>}

        {/* A run inside an outcome production points at its parent FIRST: the
            production is the canonical account of the job, and this page is a
            diagnostic on one of its steps. */}
        {/* Arrived here from a superseded execution shell. Say so — a silent
            redirect that swaps the run out from under the reader is worse than
            the confusion it was meant to fix. */}
        {arrivedFromSupersededShell && (
          <p role="status" className="mt-4 rounded-lg border border-ink-800 bg-ink-950/40 px-3 py-2 text-reading text-ink-400 ">
            You followed a link to an earlier execution attempt that was superseded. This is the run that actually
            carried out that step.{' '}
            <Link href={`/runs/${arrivedFromSupersededShell}?keep=1`} className="text-ink-300 hover:underline">
              See the superseded attempt
            </Link>
          </p>
        )}

        <div className="mt-4">
          {productionLineage === undefined
            ? <p role="status">Tukido couldn’t check whether this run belongs to a production. Refresh before starting again.</p>
            : <ProductionLineageBanner lineage={productionLineage} />}
        </div>

        {/* web→app handoff: the https email link lands here; offer the bounce into
            the desktop app. Dormant until the app ships (desktopAppLive). */}
        {desktopAppLive() && (
          <NotInApp>
            <div className="mt-4">
              <OpenInAppPrompt runId={r.id} />
            </div>
          </NotInApp>
        )}

        <header className="app-page-head mt-4" data-work-run-id={r.id}><div className="run-detail-title">
          {/* The title itself is the primary way back to the agent now (founder
              ask: the small "open agent" text link below was too easy to miss).
              The Link lives INSIDE the h1 so the page keeps its heading landmark
              either way; only wrap it in a Link when we actually know the agent
              (wf) so we never link to a workflow we couldn't resolve. */}
          <h1 className="text-2xl font-semibold tracking-tight text-ink-50">
            {wf ? (
              <Link
                href={`/workflows/${encodeURIComponent(r.skill_slug)}?source=${encodeURIComponent(wf.source)}`}
                className="hover:underline"
              >
                {name}
              </Link>
            ) : name}
          </h1>
          <div className="flex items-center gap-2.5 mt-2 flex-wrap">
            {recoveredGithubSummary?<span className="finished-review-state">Summary recovered</span>:showRecoveredResult?<span className="finished-review-state">Recovered export · Ungraded</span>:showFinishedReview?<span className="finished-review-state">{competencePacket.sources.session!=='ready'?'Review status unavailable':competencePacket.session?.state==='accepted'?'Accepted':competencePacket.session?.state==='submitted'?'Changes requested':'Ready for your review'}</span>:<RunStateBadge info={info} size="xs" animated={!quietRun} />}
            {!showFinishedReview&&!showRecoveredResult&&!recoveredGithubSummary&&<RunVerificationBadge status={verificationStatus} size="xs" />}
            <span className="text-secondary text-ink-500">{rel(r.ran_at)}</span>

            {desktopAppLive() && (
              <NotInApp>
                <a href={appRunUrl(r.id)} className="text-secondary text-action-accent hover:underline">
                  open in the Tukido app ↗
                </a>
              </NotInApp>
            )}
          </div>
        </div>{showFinishedReview&&<details className="finished-more"><summary aria-label="More actions">⋯</summary><div><RunShareButton runId={r.id}/>{reportControl}{canRunAgain && <Link href={`${agentHref}${agentHref.includes('?')?'&':'?'}run=1`}>Run again from scratch →</Link>}</div></details>}</header>

        {replyInChat && heldRunControls}
        {showAskTukido && <AskTukidoRun key={r.id} runId={r.id} actionAnchor={helpAnchor}
          prompt={runHelpPrompt} reply={replyInChat ? heldRunDecision : undefined}
          inlineReply={!unroutable && !playbookCheckpoint && !playbookCheckpointFollowUp} planningRecovery={planningRecovery} />}
        {(judgeDecision||searchParams?.attention==='1')&&<section id={`run-attention-${r.id}`} tabIndex={-1} className="run-attention-anchor mt-4" aria-label="Run decision">
          {judgeDecision?<JudgeReviewCard item={judgeDecision}/>:<p role="status">{attention?.partial||!attention?.live
            ?'Couldn’t check this decision. Reload the run to try again.':'This decision no longer needs your attention.'}</p>}
        </section>}
        {recoveryWarning&&<section aria-label="Recovery warning" className="mt-4 rounded-lg border border-amber-500/40 bg-amber-500/[0.08] px-4 py-3">
          <h2 className="text-reading font-semibold text-state-needs">The original run was interrupted</h2>
          <p className="mt-1 text-reading text-ink-300">{recoveryWarning}</p>
        </section>}
        {engineRouting?.failure_reason && ['launch_attempt_open_failed', 'checkpoint_resume_executor_mismatch'].includes(engineRouting.failure_reason)
          && <CheckpointSavedEdit runId={r.id} />}
        {finishedView}
        {showFinishedReview && revisionLink}
        {showFinishedReview && !held && r.run_state === 'completed' && r.continued_from_run_id
          && verifiedArtifacts.some(file => file.role === 'final_output')
          && <ReviewLessons key={session.user.id + ':' + r.id} runId={r.id} />}
        {!showRecoveredResult&&<>
        <FinishedRunDetails collapsed={showFinishedReview && searchParams?.action!=='1'}>
        <div className={showProgressLayout&&hasRunDecision&&!replyInChat?'run-detail-layout':undefined} data-priority={held||showRunProblem||info.state==='stalled'?'true':undefined}>
        {showProgressLayout&&hasRunDecision&&!replyInChat&&<aside className="run-detail-rail" aria-label="Run actions">
          {heldRunControls || <WorkPageAction anchor={`run-recovery-${r.id}`} label={name} action="View recovery options" shortcut={!showAskTukido}>{runProblem}</WorkPageAction>}
        </aside>}
        <div className="run-detail-main">
        {githubIssueTitle && githubIssueTitle.state !== 'pending' && (
          <section aria-label="GitHub update" className="mb-6 rounded-lg border border-ink-800 p-4 text-reading">
            <h2 className="font-semibold">{githubIssueTitle.receipt ? 'GitHub confirmed the title change' : 'Waiting for GitHub confirmation'}</h2>
            <p>{githubIssueTitle.repository} #{githubIssueTitle.issueNumber} · {githubIssueTitle.afterTitle}</p>
            {githubIssueTitle.receipt && <p>GitHub timeline event {githubIssueTitle.receipt.eventId}</p>}
            {recoveredGithubSummary && <>
              <p className="mt-2"><strong>Previous title</strong> {githubIssueTitle.beforeTitle}</p>
              <p>The worker’s delivery step failed. Tukido recovered this summary from the verified GitHub receipt.</p>
              <a className="btn-primary mt-3 inline-flex" download href={`/api/runs/${encodeURIComponent(r.id)}/github-summary`}>Download summary</a>
            </>}
          </section>
        )}
        {showProgressLayout&&(hasRunDecision ? runChecklist : <WorkPageAction anchor={`run-progress-${r.id}`} label={name} action="View run progress" shortcut={!showAskTukido}>{runChecklist}</WorkPageAction>)}
        {showProgressLayout&&!recoveredGithubSummary&&heldRunControls&&runProblem}
        {showProgressLayout&&cancellation}
        {!showFinishedReview&&reportControl&&<div className="mb-4">{reportControl}</div>}
        {!showFinishedReview && !showProgressLayout && !competencePacket.live && <p role="status" className="mb-3 text-reading text-state-needs">Review couldn’t be loaded. <Link href={`/review/${r.id}`} className="underline">Retry review</Link></p>}
        {!showFinishedReview&&competencePacket.live&&r.run_state==='completed'&&verifiedArtifacts.some(artifact=>artifact.role==='final_output')&&<div className="mb-6"><Link href={`/review/${r.id}`} className="btn-primary">Open result</Link></div>}


        {!showProgressLayout&&cancellation}
        {!showFinishedReview&&<VerifiedArtifacts artifacts={verifiedArtifacts} runId={r.id} progress={showProgressLayout}/>}
        {!showFinishedReview && revisionLink}
        {r.output_markdown ? (verifiedArtifacts.length ? <details className="proof-disclosure mb-6"><summary>{artifactProvenanceAvailable ? 'Agent’s notes' : 'Result notes'}</summary><div className="prose prose-sm mt-4 max-w-none"><RunMarkdown markdown={r.output_markdown} workspaceRoot={workspaceRoot}/></div></details>:<div className="prose prose-sm mb-6 max-w-none rounded-lg border border-ink-700 bg-ink-900 p-5"><RunMarkdown markdown={r.output_markdown} workspaceRoot={workspaceRoot}/></div>) : null}

        {!showFinishedReview&&judgmentPanel}

        {/* Share — prominent on ANY completed run with a deliverable, so the owner
            can turn it into a public, forkable Run Card without hunting (founder
            ask). Amber + share icon. The detailed URL/copy state expands in place. */}
        {artifactProvenanceAvailable && !showFinishedReview && r.run_state === 'completed' && r.output_markdown && (
          <div className="mb-6">
            <RunShareButton runId={r.id} />
          </div>
        )}

        {/* Files are a first-class part of EVERY run, not an appendix to a final
            markdown answer. Keep this near the header for running, held, failed,
            partial and completed runs alike. The component stays present at zero
            so a tab opened before Desktop validation lands has an honest Refresh
            path instead of permanently looking as though the run made no files. */}
        <details className="proof-disclosure mb-6">
          <summary>How it was made, and proof</summary>
          <div className="mt-5 space-y-4">
        <EngineOverrideBanner
          originalPreference={engineRouting?.original_preference}
          selectedExecutor={engineRouting?.selected_executor}
          selectionReason={engineRouting?.selection_reason}
        />

        <StageCompetenceProof proof={competencePacket.competenceProof} />

        <StageManagerProof proof={competencePacket.managerProof} />

        <TasteFitReviewCard review={competencePacket.tasteFit} />

        <section className="mb-6 rounded-lg border border-ink-800 bg-ink-950/40 p-4" aria-label="Learnings used">
          <h2 className="text-ui font-semibold text-ink-100">Learnings used</h2>
          {learningProofUnavailable ? (
            <p className="mt-2 text-secondary text-state-needs">The attempt-bound learning proof is unavailable. No handling state is inferred.</p>
          ) : learningProof ? (
            <div className="mt-2">
              <p className="mt-1 text-secondary text-ink-400">{learningSourceNote(learningProof.context, competencePacket.managerProof)}</p>
              <p className="text-reading text-ink-500">Frozen for attempt {learningProof.launch_attempt_id.slice(0, 12)} at fence {learningProof.fencing_epoch} · context {learningProof.context_digest.slice(0, 12)}</p>
              <p className="text-reading text-ink-500">Human review: {humanReviewLabels[humanReview]}. This is separate from delivery and the Judge’s review.</p>
              <p className="text-reading text-ink-500">{associatedHumanReview === 'not_associated'
                ? 'No human outcome associated with this attempt.' : associatedHumanReview === 'unavailable'
                  ? 'Human outcome association unavailable.' : `Associated human review for this attempt: ${humanReviewLabels[associatedHumanReview]}.`}</p>
              <ul className="mt-2 space-y-2">
                {(learningProof.context.rules || []).map((rule) => {
                  const receipt = learningHandling.find((item) => item.rule_version_id === rule.id);
                  return <li key={rule.id} className="rounded-md border border-ink-800 px-3 py-2">
                    <p className="text-reading text-ink-100">{rule.instruction}</p>
                    <p className="mt-1 text-reading uppercase tracking-wide text-ink-500">{rule.ruleClass} · v{rule.version} · {rule.id.slice(0, 8)} · {rule.versionDigest.slice(0, 12)}</p>
                    <p className="mt-1 text-secondary text-ink-400">Executor handling: {receipt ? receipt.handling.replaceAll('_', ' ') : 'pending'}</p>
                    {receipt?.reason && <p className="mt-1 text-secondary text-ink-500">Reason: {receipt.reason}</p>}
                    <p className="mt-1 text-reading text-ink-500">Applied means the executor reported following the supplied rule. It does not prove causation or success.</p>
                  </li>;
                })}
              </ul>
            </div>
          ) : !learningSourceAvailable ? (
            <p className="mt-2 text-secondary text-state-needs">The frozen learning source is unavailable. This is not shown as an empty result.</p>
          ) : (engineRouting?.learning_context?.rules || []).length === 0 ? (
            <p className="mt-2 text-secondary text-ink-500">No learning context was frozen for this run.</p>
          ) : (
            <div className="mt-2"><p className="text-secondary text-ink-500">Legacy prepared context. This run predates attempt-bound handling receipts.</p><ul className="mt-2 space-y-2">
              {(engineRouting?.learning_context?.rules || []).map((rule) => (
                <li key={rule.id} className="rounded-md border border-ink-800 px-3 py-2">
                  <p className="text-reading text-ink-100">{rule.instruction}</p>
                  <p className="mt-1 text-reading uppercase tracking-wide text-ink-500">
                    {rule.ruleClass} · v{rule.version} · {rule.id.slice(0, 8)} · {rule.versionDigest.slice(0, 12)}
                  </p>
                </li>
              ))}
            </ul></div>
          )}
        </section>

          </div>
        </details>

        {recoveredFinalArtifact && (r.run_state === 'failed' || r.run_state === 'stalled') && (
          <div className="mb-6 rounded-lg border border-emerald-500/45 bg-emerald-500/[0.08] p-4" role="status">
            <p className="text-reading font-semibold text-ink-50">A validated final output was recovered from this run</p>
            <p className="mt-1 text-reading text-ink-300">
              The execution record is still {r.run_state}, but Tukido verified the final file on this Mac.
              Open it from Files &amp; artifacts above; no duplicate rerun is needed.
            </p>
            <p className="mt-2 truncate font-mono text-reading text-ink-500">{recoveredFinalArtifact.relativePath}</p>
          </div>
        )}

        {!recoveredFinalArtifact && recoveryPresentation.hasDeterministicContinuation && (
          <div className="mb-6 rounded-lg border border-sky-500/35 bg-sky-500/[0.07] p-4" role="status">
            <p className="text-reading font-semibold text-ink-50">
              {alreadyRecoveredElsewhere ? 'Automatic recovery already handled this run' : 'A deterministic recovery path is available'}
            </p>
            <p className="mt-1 text-reading text-ink-300">
              {recoveryAttempt?.summary
                || recoveryAttempt?.next_action
                || (approvalContinuationRecovery
                  ? 'Continue from the preserved approval gate below. Tukido reuses the same run identity and will not start a duplicate.'
                  : 'Review the recorded trace below, then use the recovery action shown with it. No completion is inferred from progress notes alone.')}
            </p>
            {recoveryAttempt?.recover_request_id && (
              <p className="mt-2 font-mono text-reading text-ink-500">Recovery request {recoveryAttempt.recover_request_id.slice(0, 12)}…</p>
            )}
          </div>
        )}

        <CheckpointedContinuationHistoryCard history={checkpointedContinuations} runId={r.id}
          planningStageIndex={planningIncident?.checkpointRecorded ? planningIncident.planningStageIndex : null}
          actionInChat={showAskTukido ? planningRecovery?.intentId : null} />

        {artifactProvenanceAvailable&&!showFinishedReview&&brollAction}

        {/* Caught needing browser / computer-use access → one-click "Grant browser
            access" that opens Claude with a grant-only prompt (it pops the macOS
            permission dialog + pairs Chrome), instead of bouncing to onboarding. */}
        {!!r.output_markdown && NEEDS_BROWSER_GRANT_RE.test(r.output_markdown) && (
          <div className="mb-6 rounded-lg border border-amber-500/40 bg-amber-500/[0.08] p-4">
            <p className="text-reading font-medium text-ink-100">This run needed browser or screen access it didn&apos;t have here</p>
            {/* Deliberately does NOT claim the Chrome extension is ungranted — it
                often IS connected (the run says so), and asserting otherwise
                misled the founder. The real gap is usually Computer Use, or the
                run happening unattended in the background. Offer BOTH fixes. */}
            <p className="text-reading mt-1 text-state-needs">
              A step here drives a browser or your screen, and that wasn&apos;t fully available in this run — usually
              because Computer Use (Screen Recording + Accessibility) isn&apos;t granted yet, or it ran unattended in the
              background. Grant it once and re-run, or run it from the app while you&apos;re at your desk. Tukido never
              sees your logins.
            </p>
            <div className="mt-3">
              <GrantPermissionsButton />
            </div>
            <p className="mt-2 text-reading text-state-needs">
              Click → Tukido opens Claude with a pre-filled prompt → press Enter → Claude asks for permissions →
              choose &quot;Always Allow&quot; (preferred). Or just re-run it attended from the agent page.
            </p>
          </div>
        )}

        {/* Non-held alert (stalled / failed) has no approval to act on — just the
            quiet "hide from alerts" (the retry CTA lives in the deliverable block). */}
        {!held && !recoveredGithubSummary && (info.attention || info.state === 'failed') && (
          <div className="mb-6">
            <ClearAlertButton runId={r.id} pending={false} />
          </div>
        )}

        {artifactProvenanceAvailable&&(!showFinishedReview||showRequestedRunAction)&&suggestedActions}
        {searchParams?.action==='1'&&!showRequestedRunAction&&<p id={`run-action-${r.id}`} role="status">
          {artifactProvenanceAvailable?'This action is no longer waiting for you.':'Couldn’t check this action. Reload the run to try again.'}
        </p>}

        {!showProgressLayout&&runChecklist}

        {/* Live step trace: where the run is / where it got stuck. Only when the
            run reported step notes (on-demand + long runs via record_run_heartbeat).
            Rendered through <RunStepTrace>, the same component each Production
            node section uses — one trace renderer, two surfaces. */}
        {steps.length > 0 && (
          <RunStepTrace
            entries={steps}
            live={info.state === 'running'}
            attention={info.attention}
            stalled={info.state === 'stalled'}
            /* The trace is server-rendered and doesn't auto-update mid-run —
               give a manual refresh so a long run isn't stuck on stale steps. */
            action={<StepTraceRefresh />}
          />
        )}

        {!showProgressLayout&&runProblem}

        {/* UNIVERSAL "Continue this run" — a FINISHED run must never dead-end.
            REGRESSION FIX (2026-07-18, founder hit this on a Done+Verified video
            assembly run): <RunActions> consolidated ~10 controls and its comment
            says it "replaces … the always-open Continue box" — but it only renders
            when `held`, so a cleanly-completed run lost EVERY path to iterate. The
            box itself (<RunContinueBox/>) still documented case 3, "iterate on a
            finished run's output", yet was rendered nowhere but the inbox — and the
            inbox only lists runs needing attention, so a finished run appeared in
            neither place. Held runs keep using <RunActions> above (it has its own
            continue); this is its non-held twin, sitting right under the deliverable
            you just read. Failed/stalled runs are already covered by "Run again" +
            <StuckRunButton> in the no-deliverable branch, so this stays scoped to a
            real deliverable and never stacks a second CTA on a failure. */}
        {artifactProvenanceAvailable && !held && !showRunProblem && r.output_markdown && !showFinishedReview && (
          !teamReviewUnavailable && <div className="mt-5">
            {continueBox}
          </div>
        )}

        {/* Jump to this agent's OTHER runs. A held run often references sibling
            runs ("Day 16/17 are still pending") — make it one click to go act on
            them, instead of Open agent → Runs → hunt for the run. */}
        <div className="mt-4 text-secondary">
          <Link
            href={`${agentHref}${agentHref.includes('?') ? '&' : '?'}tab=runs`}
            className="text-ink-400 hover:text-ink-200 inline-flex items-center gap-1.5"
          >
            <span aria-hidden>↩</span> See {name}&apos;s other runs — open one to continue it
          </Link>
        </div>

        {artifactProvenanceAvailable&&!showFinishedReview&&laterActions}

        </div>
        </div>
        </FinishedRunDetails>
        {showFinishedReview&&<details className="finished-what-next"><summary>What next</summary>{brollAction}{suggestedActions}{laterActions}</details>}
        </>}
      </div>
    </main>
  );
}

function artifactRolePriority(role: string | null): number {
  if (role === 'final_output') return 0;
  if (role === 'receipt') return 1;
  if (role === 'qa_report') return 2;
  if (role === 'source') return 3;
  return 4;
}

/** Existing recovery, proof and follow-up actions remain available without dominating a delivered result. */
function FinishedRunDetails({collapsed,children}:{collapsed:boolean;children:ReactNode}){
 return collapsed?<details id="run-details" className="finished-run-details"><summary>Delivery details and more actions</summary>{children}</details>:<>{children}</>;
}
