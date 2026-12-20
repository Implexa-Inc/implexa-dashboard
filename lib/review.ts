import { parseHistoricalCandidates } from './historical-review-candidate.ts';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  COMPETENCE_PROOF_UNAVAILABLE,
  stageSkillBindingKey,
  type FrozenStageSkill,
  type StageCompetenceProof,
} from './run-competence-proof.ts';
import {
  MANAGER_PROOF_UNAVAILABLE,
  type StageManagerProof,
} from './run-manager-proof.ts';

/**
 * lib/review.ts — the client for the Review Room API (backend §5.9).
 *
 * Mirrors lib/attention.ts deliberately: this returns a STATUS, never null, and a
 * failed read sets `live: false` with zero items. THE ONE RULE: unavailable is NOT
 * empty. The backend goes to real trouble to keep that distinction — every queue and
 * packet source is three-valued, an unreadable issue count comes back as `null` rather
 * than `0`, and a capped list says `truncated` — and all of it is undone by a client
 * that degrades to a calm "nothing to review".
 *
 * Shapes here were read off the LIVE deployed endpoint, not inferred from the spec.
 * That mattered: the first live call is what exposed `holds: "unavailable"` (a P0 the
 * spec could never have told us about).
 */

const BACKEND = (
  process.env.NEXT_PUBLIC_IMPLEXA_API_URL || 'https://core.implexa.ai'
).replace(/\/$/, '');

/**
 * Three-valued, per source. `disabled` is distinct from `unavailable` on purpose:
 * the delivered-output source is fail-closed until REVIEW_ROLLOUT_CUTOFF is set, and
 * "switched off" is a different fact from "we could not read it".
 */
export type SourceState = 'ready' | 'unavailable' | 'disabled';

/**
 * Why a run is in Review. PRECEDENCE IS THE BACKEND'S — the client must not
 * re-derive or collapse these. `judge_repair_unattended` in particular is a
 * distinct fact: the Judge asked for changes and NOTHING is acting on it (default
 * policy never enqueues a repair, or the enqueue failed). Folding it into `judge`
 * would hide the runs most in need of a human.
 */
export type ReviewReason =
  | 'new_result'
  | 'in_review'
  | 'judge'
  | 'judge_repair_unattended'
  | 'judge_repair_exhausted'
  | 'approval';

export type ReviewQueueItem = {
  rootRunId: string;
  latestRunId: string;
  slug: string | null;
  reason: ReviewReason;
  holdKind: string | null;
  judgeVerdict: string | null;
  repairExhausted?: boolean;
  repairUnattended?: boolean;
  judgeRepairRound?: number | null;
  sessionId?: string | null;
  sessionState?: string | null;
  /** NULL means "we could not count", NEVER "zero unresolved". */
  unresolvedIssueCount: number | null;
  versionCount: number | null;
  lineageAvailable: boolean;
  latestAt: string | null;
};

export type ReviewQueue = {
  items: ReviewQueueItem[];
  truncated: boolean;
  /** null when a per-source cap fired — the count was never observed. */
  total: number | null;
  visibleCount: number;
  sources: Record<string, SourceState>;
  /** false when the endpoint could not be reached at all. */
  live: boolean;
};

const QUEUE_UNAVAILABLE: ReviewQueue = {
  items: [], truncated: false, total: null, visibleCount: 0,
  sources: { review_endpoint: 'unavailable' }, live: false,
};

export type ReviewArtifact = {
  id: string;
  runId: string;
  relativePath: string;
  role: string | null;
  status: 'declared' | 'validated' | 'rejected' | string;
  sha256: string | null;
  sizeBytes: number | null;
  mtime: string | null;
  validatedAt: string | null;
  // NOTE: there is deliberately NO validatedPath. The browser cannot open a local
  // file and must never learn where one lives; only the desktop preview endpoint
  // (behind the desktop API key) returns that.
};

export type ReviewSessionArtifact = {
  artifactId: string;
  purpose: 'review_target' | 'supporting';
  displayName: string;
  createdAt: string;
};

export type ReviewIssue = {
  purpose?: 'revision' | 'training' | 'recovered_feedback';
  id: string;
  sessionId: string;
  runId: string;
  artifactId: string | null;
  kind: string;
  anchor: Record<string, unknown>;
  anchorDigest?: string | null;
  body: string;
  status: 'draft' | 'submitted' | 'resolved' | 'dismissed' | string;
  submittedRequestId: string | null;
  createdAt: string | null;
  reviewerResolution: null | {
    id: string;
    issueId: string;
    reviewSessionId: string;
    reviewSubmissionId: string | null;
    resolvedAt: string;
    actor: { kind: 'reviewer_dashboard_user'; userId: string; provenance: Record<string, unknown> };
  };
};

export type ReviewSession = {
  id: string;
  runId: string;
  selectedArtifactId: string | null;
  state: 'draft' | 'submitting' | 'submitted' | 'accepted' | 'dismissed' | string;
  submittedRequestId: string | null;
  submittedIssueIds: string[] | null;
  compiledBrief: string | null;
  previousSessionId?: string | null;
  carriedIssueIds?: string[];
  acceptedAt: string | null;
} | null;

export type ReviewProductionSegment = {
  id: string;
  label: string;
  ordinal: number;
  state: 'pending' | 'rendering' | 'qa_failed' | 'preview_ready';
  writableRange: { startFrame: number; endFrameExclusive: number };
  previewRange: { startFrame: number; endFrameExclusive: number } | null;
  writableOffsetFrames: number | null;
  artifact: ReviewArtifact | null;
};

export type ReviewProduction = {
  id: string;
  qualityMode: 'professional';
  planDigest: string;
  fps: number;
  totalFrames: number;
  finalRender: { ready: boolean; reasons: string[] };
  segments: ReviewProductionSegment[];
} | null;

export type TasteFitReview = {
  status: 'ready' | 'unavailable'; preparationId: string | null;
  selection?: {reason:string;comparisonDigest:string|null;uncalibrated:true};
  assessment: null | { contractVersion: 'taste-fit-assessment.v1'; status: 'assessed' | 'unavailable';
    reason: string | null; fit: 'strong' | 'partial' | 'weak' | 'unassessed' | null;
    referenceSetDigest: string; artifactSha256: string | null; explanation: string;
    gaps: Array<{ timestampMs: number; observation: string; suggestion: string }> };
};
function parseTasteFitReview(value: unknown, artifacts: ReviewArtifact[]): TasteFitReview | null {
  const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).sort().join(',')===keys.sort().join(',');
  const text=(v:unknown,max:number)=>typeof v==='string' && v.trim().length>0 && v.length<=max;
  const sha=(v:unknown)=>typeof v==='string' && /^[a-f0-9]{64}$/.test(v);
  if(!isObject(value)||!exact(value,['status','preparationId','assessment',...(Object.hasOwn(value,'selection')?['selection']:[])]))return null;
  if(value.status==='unavailable')return value.preparationId===null&&value.assessment===null?value as TasteFitReview:null;
  if(Object.hasOwn(value,'selection')) {
    const s=value.selection;
    if(!isObject(s)||!exact(s,['reason','comparisonDigest','uncalibrated'])||s.uncalibrated!==true
      ||!(s.comparisonDigest===null||sha(s.comparisonDigest))
      ||!['strictly_better_without_regression','no_strict_improvement','dimension_regression','unassessed','grade_unavailable','revision_unavailable','insufficient_time',
        'pairwise_preferred_revision','pairwise_preferred_original','pairwise_tie','pairwise_uncertain','pairwise_reference_context_unavailable','pairwise_reference_set_empty',
        'pairwise_candidate_bytes_unavailable','pairwise_reference_bytes_unavailable','pairwise_reference_authority_unavailable','pairwise_judge_unavailable','pairwise_invalid_response','pairwise_time_reserve'].includes(String(s.reason))) return null;
  }
  const f=value.assessment;
  if(value.status!=='ready'||!isId(value.preparationId)||!isObject(f)
    ||!exact(f,['contractVersion','status','reason','fit','referenceSetDigest','artifactSha256','explanation','gaps'])
    ||f.contractVersion!=='taste-fit-assessment.v1'||!sha(f.referenceSetDigest)||!sha(f.artifactSha256)
    ||!artifacts.some(a=>a.role==='final_output'&&a.status==='validated'&&a.sha256===f.artifactSha256)
    ||!text(f.explanation,2000)||!Array.isArray(f.gaps)||f.gaps.length>12
    ||!f.gaps.every(g=>isObject(g)&&exact(g,['timestampMs','observation','suggestion'])&&Number.isSafeInteger(g.timestampMs)
      &&Number(g.timestampMs)>=0&&text(g.observation,1000)&&text(g.suggestion,1000)))return null;
  if(f.status==='assessed'?f.reason!==null||!['strong','partial','weak','unassessed'].includes(String(f.fit))
    :f.status!=='unavailable'||f.fit!==null||f.gaps.length!==0
      ||!['reference_context_unavailable','reference_set_empty','reference_bytes_unavailable','reference_authority_unavailable','judge_unavailable','invalid_response','time_reserve','technical_checks_failed'].includes(String(f.reason)))return null;
  return value as TasteFitReview;
}

export type ReviewPacket = {
  ok: boolean;
  run: {
    id: string; slug: string | null; runState: string | null; status: string | null;
    reviewStatus: string | null; holdKind: string | null; closeReason?: string | null; startedAt: string | null;
    recoveredFeedbackArtifactId?: string;
    recoveredRevisionAvailable?: true;
  } | null;
  lineage: { rootRunId: string | null; versions: Array<{
    runId: string; label: string; runState: string | null; startedAt: string | null;
    status?: string | null; ownerCancelled?: true;
  }> };
  artifacts: ReviewArtifact[];
  historicalCandidates: import('./historical-review-candidate').HistoricalReviewCandidate[];
  judgment: { id: string; verdict: string; summary: string; nextAction: string | null; createdAt: string | null } | null;
  verification: { receipts: Array<{ id: string; adapterKind: string; status: string; createdAt: string }> };
  competenceProof: StageCompetenceProof;
  managerProof: StageManagerProof;
  tasteFit?: TasteFitReview;
  production: ReviewProduction;
  session: ReviewSession;
  /** A draft can survive a refused submission. Only a ready, explicit null rules one out. */
  submissionAbsent?: true;
  reviewArtifacts: ReviewSessionArtifact[];
  issues: ReviewIssue[];
  sources: Record<string, SourceState>;
  live: boolean;
  readFailure?: 'session_unavailable' | 'http_refused' | 'response_unreadable'
    | 'contract_manager_proof' | 'contract_competence_proof' | 'contract_packet' | 'timeout' | 'transport';
  httpStatus?: number;
};

const PACKET_UNAVAILABLE: ReviewPacket = {
  ok: false, run: null, lineage: { rootRunId: null, versions: [] }, artifacts: [],
  judgment: null, verification: { receipts: [] }, competenceProof: COMPETENCE_PROOF_UNAVAILABLE,
  managerProof: MANAGER_PROOF_UNAVAILABLE,
  production: null, session: null, issues: [],
  reviewArtifacts: [],
  historicalCandidates: [],
  sources: { review_packet: 'unavailable' }, live: false,
};

async function sessionToken(): Promise<string | null> {
  const { createClient } = await import('@/lib/supabase/server');
  const supabase = createClient();
  const { data: { session } } = await supabase.auth.getSession();
  return session?.access_token ?? null;
}

// ── response parsers ────────────────────────────────────────────────────────
//
// A 200 IS NOT A CONTRACT. The readers below used to coerce whatever arrived into a
// valid-looking status: `items: null` became `[]`, a missing `sources` became `{}`.
// The result was the exact lie this whole surface exists to prevent — with no source
// keys there is nothing to report as unavailable, so `{ ok: true, items: null,
// sources: {} }` rendered a confident "Nothing is waiting for your review."
//
// So parsing is now REJECTION, not coercion: a response that does not carry the shape
// we contracted for is unavailable, and unavailable is loud. Extra keys are allowed —
// the backend must be free to add sources without breaking older clients — but every
// key we currently depend on must be present and three-valued.

const SOURCE_STATES = new Set<SourceState>(['ready', 'unavailable', 'disabled']);

/** Sources the queue is contracted to report. Extra keys are permitted. */
export const QUEUE_SOURCE_KEYS = ['holds', 'judgments', 'sessions', 'acceptance', 'issueCounts', 'deliveredOutputs'] as const;
/** Sources the packet is contracted to report. Extra keys are permitted. */
export const PACKET_SOURCE_KEYS = ['run', 'lineage', 'artifacts', 'judgment', 'verification', 'production', 'session', 'issues', 'reviewer_resolutions', 'review_artifacts'] as const;

function isObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

/**
 * Every contracted key present AND a legal three-valued state. An unknown state string
 * is rejected rather than passed through: a consumer testing `=== 'unavailable'` would
 * silently treat `"degraded"` as healthy.
 */
function parseSources(raw: unknown, required: readonly string[]): Record<string, SourceState> | null {
  if (!isObject(raw)) return null;
  for (const key of required) {
    if (!(key in raw)) return null;
  }
  const out: Record<string, SourceState> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!SOURCE_STATES.has(v as SourceState)) return null;
    out[k] = v as SourceState;
  }
  return out;
}

const KNOWN_REASONS = new Set<string>(['new_result', 'in_review', 'judge', 'judge_repair_unattended', 'judge_repair_exhausted', 'approval']);

const isId = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
/** A real SHA-256. `sha256: ""` is a string, and it anchors nothing. */
const SHA256_RE = /^[a-f0-9]{64}$/i;
const isDigest = (v: unknown): v is string => typeof v === 'string' && SHA256_RE.test(v);
const isNullableString = (v: unknown) => v === null || v === undefined || typeof v === 'string';
const isNullableNumber = (v: unknown) => v === null || typeof v === 'number';

/**
 * A queue ROW must carry the fields the row actually uses. `items: [{}]` passed the
 * old Array.isArray check and rendered an agent called "undefined" linking to
 * /review/undefined — a dead row that looks like real review work.
 *
 * `reason` is required but NOT restricted to the known set: the backend must stay free
 * to add a classification without breaking older clients. Unknown values are surfaced
 * honestly by reasonLabel rather than silently downgraded to "New result".
 */
function isValidQueueItem(v: unknown): v is ReviewQueueItem {
  if (!isObject(v)) return false;
  // links
  if (!isId(v.rootRunId) || !isId(v.latestRunId)) return false;
  // classification
  if (typeof v.reason !== 'string' || !v.reason) return false;
  if (!isNullableString(v.slug) || !isNullableString(v.holdKind) || !isNullableString(v.judgeVerdict)) return false;
  // counts and lineage — null is meaningful ("we could not count"), undefined is not
  if (!isNullableNumber(v.unresolvedIssueCount)) return false;
  if (!isNullableNumber(v.versionCount)) return false;
  if (typeof v.lineageAvailable !== 'boolean') return false;
  if (!isNullableString(v.latestAt)) return false;
  return true;
}

/** An artifact must carry what the preview and the anchor digest need. */
function isValidArtifact(v: unknown, runId: string): boolean {
  if (!isObject(v)) return false;
  if (!isId(v.id) || !isId(v.runId)) return false;
  // BOUND TO THIS RUN. An artifact carrying another run's id would render under this
  // run's heading and be anchored against as if it were this run's deliverable.
  if (v.runId !== runId) return false;
  if (typeof v.relativePath !== 'string' || !v.relativePath) return false;
  if (typeof v.status !== 'string' || !v.status) return false;
  if (!isNullableString(v.role)) return false;
  // A VALIDATED artifact must carry a REAL digest. `sha256: ""` is a string and passes
  // a typeof check, but it anchors nothing: every issue made against it would compare
  // equal to an empty digest and never register as stale.
  if (v.status === 'validated') {
    if (!isDigest(v.sha256)) return false;
  } else if (!(v.sha256 === null || v.sha256 === undefined || isDigest(v.sha256))) {
    return false;
  }
  return true;
}

const SEGMENT_STATES = new Set(['pending', 'rendering', 'qa_failed', 'preview_ready']);

function isValidFrameRange(v: unknown): v is { startFrame: number; endFrameExclusive: number } {
  return isObject(v)
    && Number.isInteger(v.startFrame)
    && Number.isInteger(v.endFrameExclusive)
    && Number(v.startFrame) >= 0
    && Number(v.endFrameExclusive) > Number(v.startFrame);
}

function isValidProxyArtifact(v: unknown): v is ReviewArtifact {
  if (!isObject(v) || !isId(v.id) || !isId(v.runId)) return false;
  if (typeof v.relativePath !== 'string' || !v.relativePath) return false;
  return v.role === 'review_proxy' && v.status === 'validated' && isDigest(v.sha256);
}

function isValidProduction(v: unknown): v is NonNullable<ReviewProduction> {
  if (!isObject(v) || !isId(v.id) || v.qualityMode !== 'professional' || !isDigest(v.planDigest)) return false;
  if (!(typeof v.fps === 'number' && Number.isFinite(v.fps) && v.fps > 0)) return false;
  if (!(Number.isInteger(v.totalFrames) && Number(v.totalFrames) > 0)) return false;
  if (!isObject(v.finalRender) || typeof v.finalRender.ready !== 'boolean') return false;
  if (!Array.isArray(v.finalRender.reasons) || !v.finalRender.reasons.every((r) => typeof r === 'string' && r.length > 0)) return false;
  if (!Array.isArray(v.segments) || v.segments.length === 0) return false;

  const ids = new Set<string>();
  const ordinals = new Set<number>();
  for (const segment of v.segments) {
    if (!isObject(segment) || !isId(segment.id) || typeof segment.label !== 'string' || !segment.label) return false;
    if (!Number.isInteger(segment.ordinal) || Number(segment.ordinal) < 0) return false;
    if (ids.has(segment.id) || ordinals.has(Number(segment.ordinal))) return false;
    ids.add(segment.id);
    ordinals.add(Number(segment.ordinal));
    if (!SEGMENT_STATES.has(String(segment.state)) || !isValidFrameRange(segment.writableRange)) return false;

    if (segment.state === 'pending') {
      if (segment.previewRange !== null || segment.writableOffsetFrames !== null || segment.artifact !== null) return false;
    } else {
      if (!isValidFrameRange(segment.previewRange) || !Number.isInteger(segment.writableOffsetFrames)) return false;
      if (Number(segment.writableOffsetFrames) < 0) return false;
      const writable = segment.writableRange;
      const preview = segment.previewRange;
      if (preview.startFrame > writable.startFrame || preview.endFrameExclusive < writable.endFrameExclusive) return false;
      if (Number(segment.writableOffsetFrames) !== writable.startFrame - preview.startFrame) return false;
      if (segment.state === 'preview_ready') {
        if (!isValidProxyArtifact(segment.artifact)) return false;
      } else if (segment.artifact !== null) return false;
    }
  }
  return true;
}

/** An issue must carry what the rail renders and what an edit/dismiss targets. */
function isValidIssue(v: unknown, runId: string, sessionId: string | null): boolean {
  if (!isObject(v)) return false;
  if (!isId(v.id) || !isId(v.sessionId) || !isId(v.runId)) return false;
  // BOUND. An issue from another run — or another session of this run — would appear in
  // this rail, and editing or dismissing it would mutate feedback the user never wrote
  // here. A packet with no session cannot legitimately carry issues at all.
  if (v.runId !== runId) return false;
  if (sessionId === null) return false;
  if (typeof v.kind !== 'string' || !v.kind) return false;
  if (typeof v.body !== 'string') return false;
  if (typeof v.status !== 'string' || !v.status) return false;
  // the anchor drives seeking and staleness; an absent one is not "no location"
  if (!isObject(v.anchor)) return false;
  if (!Object.prototype.hasOwnProperty.call(v, 'reviewerResolution')) return false;
  if (v.reviewerResolution !== null) {
    const rr = v.reviewerResolution;
    if (!isObject(rr) || !isId(rr.id) || !isId(rr.issueId) || rr.issueId !== v.id || !isId(rr.reviewSessionId)
        || !isNullableString(rr.reviewSubmissionId) || typeof rr.resolvedAt !== 'string'
        || !isObject(rr.actor) || rr.actor.kind !== 'reviewer_dashboard_user'
        || !isId(rr.actor.userId) || !isObject(rr.actor.provenance)) return false;
  }
  return true;
}

/** A lineage version is a link target. */
function isValidVersion(v: unknown): boolean {
  return isObject(v) && isId(v.runId) && typeof v.label === 'string' && !!v.label;
}

/** A session drives every lifecycle action, so it needs an id and a state. */
function isValidSession(v: unknown, runId: string): boolean {
  if (!isObject(v) || !isId(v.id) || typeof v.state !== 'string' || !v.state) return false;
  // Every lifecycle action derives from this session; one belonging to another run
  // would submit or accept the wrong work.
  if (!isId(v.runId) || v.runId !== runId) return false;
  if (!(v.previousSessionId === undefined || v.previousSessionId === null || isId(v.previousSessionId))) return false;
  if (!(v.carriedIssueIds === undefined || (Array.isArray(v.carriedIssueIds) && v.carriedIssueIds.every(isId)
    && new Set(v.carriedIssueIds).size === v.carriedIssueIds.length))) return false;
  return true;
}

/**
 * The UI renders `Judge: {verdict}` and the summary beneath it. `judgment: {}` passed
 * the old isObject check and rendered "Judge: undefined".
 */
function isValidJudgment(v: unknown): boolean {
  if (!isObject(v)) return false;
  if (!isId(v.id)) return false;
  if (typeof v.verdict !== 'string' || !v.verdict) return false;
  if (typeof v.summary !== 'string') return false;
  if (!isNullableString(v.nextAction) || !isNullableString(v.createdAt)) return false;
  return true;
}

/** The UI renders `{adapterKind}: {status}`. `receipts: [{}]` rendered "undefined: undefined". */
function isValidReceipt(v: unknown): boolean {
  if (!isObject(v)) return false;
  if (!isId(v.id)) return false;
  if (typeof v.adapterKind !== 'string' || !v.adapterKind) return false;
  if (typeof v.status !== 'string' || !v.status) return false;
  return true;
}

const CONTEXT_STATUSES = new Set(['ready', 'none', 'unavailable']);
const SUPPLY_STATUSES = new Set(['supplied', 'not_recorded', 'unavailable', 'not_required']);
const HANDLING_STATUSES = new Set(['ready', 'not_recorded', 'incomplete', 'unavailable', 'not_required']);
const SKILL_HANDLING = new Set(['applied', 'skipped_inapplicable', 'unavailable', 'refused']);

function isStageList(v: unknown): v is number[] {
  return Array.isArray(v) && v.every((stage) => Number.isInteger(stage));
}

/** Parse the owner-scoped proof without ever promoting a frozen binding to execution. */
export function parseStageCompetenceProof(raw: unknown): StageCompetenceProof | null {
  if (!isObject(raw)) return null;
  if (!CONTEXT_STATUSES.has(String(raw.contextStatus))) return null;
  if (!SUPPLY_STATUSES.has(String(raw.supplyStatus))) return null;
  if (!HANDLING_STATUSES.has(String(raw.handlingStatus))) return null;
  if (!Array.isArray(raw.bindings) || !Array.isArray(raw.receipts)) return null;
  if (!(raw.attemptContextId === null || isId(raw.attemptContextId))) return null;
  if (!(raw.contextDigest === null || isDigest(raw.contextDigest))) return null;
  if (!(raw.workflowVersionId === null || isId(raw.workflowVersionId))) return null;
  if (!(raw.supplyUnavailableReason === undefined || isId(raw.supplyUnavailableReason))) return null;
  if (!(raw.handlingUnavailableReason === undefined || isId(raw.handlingUnavailableReason))) return null;

  for (const binding of raw.bindings) {
    if (!isObject(binding) || !isId(binding.skillId) || !isId(binding.source) || !isId(binding.slug)) return null;
    if (!isDigest(binding.contentDigest) || !isStageList(binding.stages)) return null;
  }
  for (const receipt of raw.receipts) {
    if (!isObject(receipt) || !isId(receipt.receiptId) || !isId(receipt.skillId)) return null;
    if (!isId(receipt.source) || !isId(receipt.slug) || !isDigest(receipt.contentDigest)) return null;
    if (!SKILL_HANDLING.has(String(receipt.handling)) || !isStageList(receipt.stages)) return null;
    if (!isId(receipt.reason) || !isObject(receipt.evidenceBinding)) return null;
    if (!isDigest(receipt.reportDigest) || receipt.causationClaim !== 'not_claimed' || !isId(receipt.createdAt)) return null;
  }

  const contextStatus = raw.contextStatus as StageCompetenceProof['contextStatus'];
  const bindings = raw.bindings as Array<Record<string, unknown>>;
  const receipts = raw.receipts as Array<Record<string, unknown>>;
  const bindingKey = (value: Record<string, unknown>) => stageSkillBindingKey(value as unknown as FrozenStageSkill);
  if (new Set(bindings.map(bindingKey)).size !== bindings.length) return null;
  if (new Set(receipts.map(bindingKey)).size !== receipts.length
      || new Set(receipts.map((receipt) => String(receipt.receiptId))).size !== receipts.length) return null;
  if (contextStatus !== 'ready' && raw.bindings.length > 0) return null;
  if (contextStatus === 'ready' && raw.bindings.length === 0) return null;
  if (raw.handlingStatus === 'unavailable' && raw.receipts.length > 0) return null;
  if (contextStatus === 'unavailable' && !['identity_missing', 'context_read_failed', 'context_malformed'].includes(String(raw.unavailableReason))) return null;
  if (contextStatus === 'ready' && (!isId(raw.attemptContextId) || !isDigest(raw.contextDigest))) return null;
  if (raw.supplyStatus === 'unavailable' && !isId(raw.supplyUnavailableReason)) return null;
  if (raw.handlingStatus === 'unavailable' && !isId(raw.handlingUnavailableReason)) return null;
  for (const receipt of receipts) {
    if (!bindings.some((candidate) => bindingKey(candidate) === bindingKey(receipt))) return null;
  }

  return raw as unknown as StageCompetenceProof;
}

const MANAGER_STAGES = new Set([
  'admission', 'planning', 'scene_contract', 'asset_selection', 'build',
  'preview', 'render', 'qa', 'revision',
]);
const MANAGER_PROOF_STATUSES = new Set(['ready', 'none', 'unavailable']);
const MANAGER_VERIFICATION_STATUSES = new Set(['passed', 'failed', 'needs_you', 'incomplete', 'not_required', 'unavailable']);
const MANAGER_STAGE_VERIFICATION_STATUSES = new Set(['passed', 'failed', 'needs_you', 'not_recorded', 'not_required', 'unavailable']);

function isCount(value: unknown, maximum = Number.MAX_SAFE_INTEGER): value is number {
  return Number.isInteger(value) && Number(value) >= 0 && Number(value) <= maximum;
}

/** Parse the aggregate-only Manager contract without exposing private decision material. */
export function parseStageManagerProof(raw: unknown): StageManagerProof | null {
  if (!isObject(raw) || !MANAGER_PROOF_STATUSES.has(String(raw.status))) return null;
  const rootKeys = new Set(['status', 'unavailableReason', 'stageCount', 'stages',
    'handlingStatus', 'verificationStatus', 'disclosure', 'capabilityProof', 'verificationRefusal']);
  if (Object.keys(raw).some((key) => !rootKeys.has(key))) return null;
  const capability = raw.capabilityProof;
  const token = (value: unknown): value is string => typeof value === 'string'
    && /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(value);
  const tokenList = (value: unknown): value is string[] => Array.isArray(value)
    && value.every(token) && new Set(value).size === value.length;
  if (capability !== undefined) {
    if (!isObject(capability) || capability.classified !== true || typeof capability.gap !== 'boolean') return null;
    const keys = new Set(['classified', 'gap', 'reason', 'missing', 'skipped', 'fallbacksUsed',
      'unavailable', 'pendingUsage', 'usageStatus', 'pendingRequirementIds']);
    if (Object.keys(capability).some((key) => !keys.has(key))) return null;
    if (!(capability.reason === null || token(capability.reason))
        || !tokenList(capability.missing) || !tokenList(capability.skipped)
        || !Array.isArray(capability.fallbacksUsed)) return null;
    if (!capability.fallbacksUsed.every((entry) => isObject(entry)
        && Object.keys(entry).length === 2 && token(entry.requirementId)
        && typeof entry.fallback === 'string' && entry.fallback.trim().length > 0
        && entry.fallback.length <= 240)) return null;
    if (capability.unavailable !== undefined && typeof capability.unavailable !== 'boolean') return null;
    if (capability.pendingUsage !== undefined && capability.pendingUsage !== false) return null;
    if (capability.usageStatus !== undefined) {
      if (capability.usageStatus !== 'pending' || capability.gap || capability.reason !== null
          || capability.unavailable || capability.missing.length || capability.skipped.length
          || !tokenList(capability.pendingRequirementIds)) return null;
    } else if (capability.pendingRequirementIds !== undefined) return null;
    if (capability.unavailable) {
      if (!capability.gap || !token(capability.reason) || raw.status !== 'unavailable'
          || raw.verificationRefusal !== undefined) return null;
    } else if (capability.gap) {
      if (raw.verificationStatus !== 'failed'
          || raw.verificationRefusal !== (capability.reason || 'required_capability_skipped')) return null;
    } else if (capability.missing.length || capability.skipped.length || raw.verificationRefusal !== undefined) return null;
  } else if (raw.verificationRefusal !== undefined) return null;
  if (!isCount(raw.stageCount, MANAGER_STAGES.size) || !Array.isArray(raw.stages)) return null;
  if (!MANAGER_VERIFICATION_STATUSES.has(String(raw.verificationStatus))) return null;

  if (raw.status === 'unavailable') {
    const expectedVerification = isObject(capability) && capability.gap && !capability.unavailable
      ? 'failed' : 'unavailable';
    if (raw.stageCount !== 0 || raw.stages.length !== 0 || raw.verificationStatus !== expectedVerification) return null;
    if (typeof raw.unavailableReason !== 'string' || !raw.unavailableReason.trim()) return null;
    return raw as unknown as StageManagerProof;
  }
  if (raw.status === 'none') {
    if (raw.stageCount !== 0 || raw.stages.length !== 0
        || raw.verificationStatus !== (isObject(capability) && capability.gap ? 'failed' : 'not_required')) return null;
    return raw as unknown as StageManagerProof;
  }

  if (raw.disclosure !== 'aggregate_stage_proof_only') return null;
  if (!['ready', 'incomplete'].includes(String(raw.handlingStatus))) return null;
  if (raw.stageCount !== raw.stages.length || raw.stages.length === 0) return null;

  // Existing v3 managed transport permits this bounded handling catalogue.
  // Aggregate counts are not limited to the eight legacy decision traces.
  const maximumHandlingItems = 4196;
  const stageNames = new Set<string>();
  for (const stage of raw.stages) {
    if (!isObject(stage) || !MANAGER_STAGES.has(String(stage.stage)) || stageNames.has(String(stage.stage))) return null;
    const stageKeys = new Set(['stage', 'decisionCount', 'handlingStatus', 'appliedCount',
      'exceptionCount', 'unavailableCount', 'refusedCount', 'causationClaim',
      'verificationStatus', 'requiredCriterionCount', 'verifiedCriterionCount', 'undisclosedReferenceCount']);
    if (Object.keys(stage).some((key) => !stageKeys.has(key))) return null;
    if (stage.undisclosedReferenceCount !== undefined && !isCount(stage.undisclosedReferenceCount, 16)) return null;
    stageNames.add(String(stage.stage));
    if (!isCount(stage.decisionCount, maximumHandlingItems) || !isCount(stage.appliedCount, maximumHandlingItems)
        || !isCount(stage.exceptionCount, maximumHandlingItems) || !isCount(stage.unavailableCount, maximumHandlingItems)
        || !isCount(stage.refusedCount, maximumHandlingItems)) return null;
    if (!['reported', 'not_recorded'].includes(String(stage.handlingStatus))) return null;
    const handled = Number(stage.appliedCount) + Number(stage.exceptionCount)
      + Number(stage.unavailableCount) + Number(stage.refusedCount);
    if (stage.handlingStatus === 'reported') {
      if (stage.causationClaim !== 'not_claimed' || handled !== stage.decisionCount) return null;
    } else if (handled !== 0 || stage.causationClaim !== undefined) return null;
    if (!MANAGER_STAGE_VERIFICATION_STATUSES.has(String(stage.verificationStatus))) return null;
    if (stage.verificationStatus === 'needs_you'
        && (stage.handlingStatus !== 'reported'
          || Number(stage.exceptionCount) + Number(stage.unavailableCount) + Number(stage.refusedCount) === 0)) return null;
    if (!isCount(stage.requiredCriterionCount) || !isCount(stage.verifiedCriterionCount)
        || Number(stage.verifiedCriterionCount) > Number(stage.requiredCriterionCount)) return null;
    if (stage.verificationStatus === 'passed'
        && (stage.requiredCriterionCount < 1 || stage.verifiedCriterionCount !== stage.requiredCriterionCount)) return null;
    if (['needs_you', 'not_required', 'not_recorded', 'unavailable'].includes(String(stage.verificationStatus))
        && (stage.requiredCriterionCount !== 0 || stage.verifiedCriterionCount !== 0)) return null;
  }

  const expectedHandling = raw.stages.every((stage) => stage.handlingStatus === 'reported') ? 'ready' : 'incomplete';
  if (raw.handlingStatus !== expectedHandling) return null;
  const required = raw.stages.filter((stage) => stage.verificationStatus !== 'not_required');
  const expectedVerification = required.length === 0 ? 'not_required'
    : required.some((stage) => stage.verificationStatus === 'needs_you') ? 'needs_you'
      : required.some((stage) => stage.verificationStatus === 'unavailable') ? 'unavailable'
      : required.some((stage) => stage.verificationStatus === 'failed') ? 'failed'
        : required.every((stage) => stage.verificationStatus === 'passed') ? 'passed' : 'incomplete';
  if (raw.verificationStatus !== (isObject(capability) && capability.gap ? 'failed' : expectedVerification)) return null;
  return raw as unknown as StageManagerProof;
}

/**
 * Parse a queue response. Returns null when the payload is not the shape we contracted
 * for, so the caller can return QUEUE_UNAVAILABLE rather than a live-looking empty.
 */
export function parseReviewQueueResponse(body: unknown): ReviewQueue | null {
  if (!isObject(body) || body.ok !== true) return null;
  // MANDATORY. `items: null` is malformed, not "no items".
  if (!Array.isArray(body.items)) return null;
  // ...and every ROW must be usable. One malformed row poisons the whole read rather
  // than being dropped: silently discarding it would under-report review work, which
  // is the same class of lie as an empty list.
  if (!body.items.every(isValidQueueItem)) return null;
  const sources = parseSources(body.sources, QUEUE_SOURCE_KEYS);
  if (!sources) return null;
  // `total` is legitimately null (a per-source cap fired and the count was never
  // observed), but it must be null or a number — never absent-and-guessed.
  if (!(body.total === null || typeof body.total === 'number')) return null;
  if (typeof body.visibleCount !== 'number') return null;
  if (typeof body.truncated !== 'boolean') return null;
  return {
    items: body.items as ReviewQueueItem[],
    truncated: body.truncated,
    total: body.total as number | null,
    visibleCount: body.visibleCount,
    sources,
    live: true,
  };
}

/**
 * Parse a packet response. Returns null on a malformed shape so the caller can return
 * PACKET_UNAVAILABLE — an "actionable empty review" (a real run id, no artifacts, no
 * issues, nothing marked unavailable) would tell the user their agent delivered
 * nothing, which is a different and much worse claim than "we could not load this".
 */
export function parseReviewPacketResponse(body: unknown, expectedRunId?: string): ReviewPacket | null {
  if (!isObject(body) || body.ok !== true) return null;
  if (!isObject(body.run) || !isId(body.run.id)) return null;
  if (body.run.closeReason !== undefined && body.run.closeReason !== null
    && (typeof body.run.closeReason !== 'string' || body.run.closeReason.length > 200)) return null;
  // IDENTITY. A valid-looking packet for a DIFFERENT run is the worst shape here: the
  // page would render run B's artifacts, lineage and issues under run A's heading, and
  // every action the user then took would target the wrong run. Refuse rather than
  // display someone else's work as this one.
  if (expectedRunId && body.run.id !== expectedRunId) return null;
  const runId = body.run.id;

  // SESSION FIRST — every issue must belong to it, so it has to be resolved before
  // they can be checked.
  if (!(body.session === null || isValidSession(body.session, runId))) return null;
  const sessionId = body.session === null ? null : (body.session as Record<string, unknown>).id as string;

  if (!Array.isArray(body.artifacts) || !body.artifacts.every((a) => isValidArtifact(a, runId))) return null;
  const artifactIds = new Set((body.artifacts as Array<Record<string, unknown>>).map((a) => String(a.id)));
  const recoveredFeedbackArtifactId = body.run.recoveredFeedbackArtifactId;
  if (recoveredFeedbackArtifactId !== undefined && (
    body.run.closeReason !== 'owner_verified_export'
    || !isId(recoveredFeedbackArtifactId)
    || !(body.artifacts as ReviewArtifact[]).some(a => a.id === recoveredFeedbackArtifactId
      && a.role === 'other' && a.status === 'validated'
      && /\.mp4$/i.test(a.relativePath) && /^[0-9a-f]{64}$/.test(a.sha256 ?? ''))
  )) return null;
  if (body.run.recoveredRevisionAvailable !== undefined
      && (body.run.recoveredRevisionAvailable !== true || recoveredFeedbackArtifactId === undefined)) return null;

  const links = body.reviewArtifacts;
  if (!Array.isArray(links)) return null;
  const artifacts = body.artifacts as ReviewArtifact[];
  const selectedId = (body.session as Record<string, unknown> | null)?.selectedArtifactId;
  const selected = artifacts.find(a => a.id === selectedId);
  // Migration 0751 persists a verified ZIP and source together for an MP4
  // revision. These links are for display only. Never infer them from filenames.
  const pairedVideo = links.length === 2 && selected?.role === 'final_output' && selected.status === 'validated'
    && selected.relativePath.endsWith('.mp4') && links.some(link => isObject(link)
      && link.purpose === 'supporting' && artifacts.some(a => a.id === link.artifactId
        && a.role === 'source' && a.status === 'validated'));
  if (!links.every((entry) => {
    if (!isObject(entry) || !isId(entry.artifactId) || !isId(entry.displayName) || !isId(entry.createdAt)) return false;
    if (!['review_target', 'supporting'].includes(String(entry.purpose))) return false;
    if (!artifactIds.has(String(entry.artifactId))) return false;
    const artifact = artifacts.find(a => a.id === entry.artifactId);
    // These are authenticated, persisted session links, not inferred inventory.
    // Recovered Review binds its adopted plan/transcript as validated sources;
    // database 0288 governs that exception. Displaying a link grants no new
    // submission or execution authority, and does not turn it into a target.
    return entry.purpose === 'review_target'
      ? artifact?.role === 'review_input'
      : artifact?.role === 'review_attachment'
        || (artifact?.role === 'source' && artifact.status === 'validated')
        || (pairedVideo && artifact?.role === 'final_output' && artifact.status === 'validated'
          && artifact.relativePath.endsWith('.zip'));
  })) return null;
  const reviewArtifactIds = (body.reviewArtifacts as Array<Record<string, unknown>>).map((entry) => String(entry.artifactId));
  if (new Set(reviewArtifactIds).size !== reviewArtifactIds.length) return null;

  if (!Array.isArray(body.issues) || !body.issues.every((i) => isValidIssue(i, runId, sessionId))) return null;
  // REFERENTIAL INTEGRITY. An issue anchored to an artifact the packet does not contain
  // renders a rail entry that can never be seeked to or highlighted — a comment
  // pointing at nothing.
  for (const i of body.issues as Array<Record<string, unknown>>) {
    if (i.artifactId !== null && i.artifactId !== undefined && !artifactIds.has(String(i.artifactId))) return null;
    if (i.purpose === 'recovered_feedback' && (!recoveredFeedbackArtifactId || i.artifactId !== recoveredFeedbackArtifactId)) return null;
  }
  if (body.session !== null) {
    const sel = (body.session as Record<string, unknown>).selectedArtifactId;
    if (sel !== null && sel !== undefined && !artifactIds.has(String(sel))) return null;
  }

  // Sources first: the lineage rule below depends on whether lineage was READABLE.
  const sources = parseSources(body.sources, PACKET_SOURCE_KEYS);
  if (!sources) return null;
  if (body.session !== null) {
    const carried = (body.session as Record<string, unknown>).carriedIssueIds as string[] | undefined;
    const packetIssueIds = new Set((body.issues as Array<Record<string, unknown>>).map((issue) => String(issue.id)));
    if (sources.carry_membership === 'ready'
      && (!Array.isArray(carried) || carried.some((id) => !packetIssueIds.has(id)))) return null;
  }
  const historicalCandidates = parseHistoricalCandidates(body.historicalCandidates, sources.historical_candidates, body.artifacts as ReviewArtifact[]);
  if (!historicalCandidates) return null;
  // A non-ready source cannot truthfully supply rows. Accepting stale-looking rows
  // would make attachment controls appear authoritative over a read that failed.
  if (sources.review_artifacts !== 'ready' && reviewArtifactIds.length > 0) return null;

  if (!isObject(body.lineage)) return null;
  const versions = (body.lineage as Record<string, unknown>).versions;
  if (!Array.isArray(versions) || !versions.every(isValidVersion)) return null;
  const versionIds = (versions as Array<Record<string, unknown>>).map((v) => String(v.runId));
  // Duplicate ids would render two rows claiming to be the same version.
  if (new Set(versionIds).size !== versionIds.length) return null;
  // A SUCCESSFUL lineage always contains at least the run being viewed, as "Original".
  // So an EMPTY versions array is only honest when lineage was not readable — when the
  // source says `ready`, empty is malformed, and rendering it produced a confident
  // "No revisions yet." over a computation that actually failed or was mis-shaped.
  // (An empty array cannot include the run id, so this single check also rejects the
  // empty-while-ready case — no separate length guard, which would be decorative.)
  if (sources.lineage === 'ready') {
    if (!versionIds.includes(runId)) return null;
  } else if (versionIds.length > 0 && !versionIds.includes(runId)) {
    return null;
  }

  if (!isObject(body.verification)) return null;
  const receipts = (body.verification as Record<string, unknown>).receipts;
  if (!Array.isArray(receipts) || !receipts.every(isValidReceipt)) return null;

  // Additive during rollout: an older packet has no proof and must render loudly as
  // unavailable. If the backend sends the field, however, reject malformed proof
  // rather than turning it into a false claim about skill execution.
  const competenceProof = body.competenceProof === undefined
    ? COMPETENCE_PROOF_UNAVAILABLE
    : parseStageCompetenceProof(body.competenceProof);
  if (!competenceProof) return null;
  if (body.competenceProof !== undefined) {
    if (!('competence_context' in sources) || !('competence_handling' in sources)) return null;
    if ((sources.competence_context === 'unavailable') !== (competenceProof.contextStatus === 'unavailable')) return null;
    if ((sources.competence_handling === 'unavailable') !== (competenceProof.handlingStatus === 'unavailable')) return null;
  }

  // Manager proof is additive during rollout, but once present it is strict and
  // source-correlated. A malformed or unreadable proof must never become a calm
  // "not required" state or silently disappear behind the older Judge card.
  const managerProof = body.managerProof === undefined
    ? MANAGER_PROOF_UNAVAILABLE
    : parseStageManagerProof(body.managerProof);
  if (!managerProof) return null;
  if (body.managerProof !== undefined) {
    if (!('manager_context' in sources) || !('manager_handling' in sources)) return null;
    if ((sources.manager_context === 'unavailable') !== (managerProof.status === 'unavailable')) return null;
    if (sources.manager_handling === 'unavailable') return null;
  }

  const tasteFit=body.tasteFit===undefined?undefined:parseTasteFitReview(body.tasteFit,body.artifacts as ReviewArtifact[]);
  if(tasteFit===null)return null;

  // judgment is legitimately null; when present every field the UI renders must be there.
  if (!(body.judgment === null || isValidJudgment(body.judgment))) return null;
  if (!(body.production === null || isValidProduction(body.production))) return null;

  return {
    ok: true,
    run: body.run as ReviewPacket['run'],
    lineage: body.lineage as ReviewPacket['lineage'],
    artifacts: body.artifacts as ReviewArtifact[],
    historicalCandidates,
    judgment: body.judgment as ReviewPacket['judgment'],
    verification: body.verification as ReviewPacket['verification'],
    competenceProof,
    managerProof,
    ...(tasteFit?{tasteFit}:{}),
    production: body.production as ReviewProduction,
    session: body.session as ReviewSession,
    ...(sources.submission === 'ready' && body.submission === null && { submissionAbsent: true as const }),
    reviewArtifacts: body.reviewArtifacts as ReviewSessionArtifact[],
    issues: body.issues as ReviewIssue[],
    sources,
    live: true,
  };
}

export async function getReviewQueue(): Promise<ReviewQueue> {
  const jwt = await sessionToken();
  // Not signed in is not a failure to report: nothing can be awaiting review.
  if (!jwt) return { ...QUEUE_UNAVAILABLE, sources: {}, live: false };
  try {
    const res = await fetch(`${BACKEND}/api/v2/review`, {
      headers: { authorization: `Bearer ${jwt}` },
      cache: 'no-store',
      // The backend resolves independent lineage reads concurrently, but this is a
      // human-facing queue over several sources and can still encounter a cold DB.
      // Production took ~12s before that fix; keep enough margin that a transient cold
      // read does not turn valid review work into a false unavailable state.
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) return QUEUE_UNAVAILABLE;
    const body = await res.json();
    // Reject, do not coerce. A malformed 200 is a read we could not make.
    return parseReviewQueueResponse(body) ?? QUEUE_UNAVAILABLE;
  } catch {
    return QUEUE_UNAVAILABLE;
  }
}

/** Identify a refused projection without returning private packet fields or error text. */
export function reviewPacketContractFailure(body: unknown): NonNullable<ReviewPacket['readFailure']> {
  if (isObject(body) && body.ok === true) {
    if (body.managerProof !== undefined && !parseStageManagerProof(body.managerProof)) return 'contract_manager_proof';
    if (body.competenceProof !== undefined && !parseStageCompetenceProof(body.competenceProof)) return 'contract_competence_proof';
  }
  return 'contract_packet';
}

export async function getReviewPacket(runId: string): Promise<ReviewPacket> {
  const jwt = await sessionToken();
  if (!jwt) return { ...PACKET_UNAVAILABLE, readFailure: 'session_unavailable' };
  try {
    const res = await fetch(`${BACKEND}/api/v2/review/runs/${encodeURIComponent(runId)}`, {
      headers: { authorization: `Bearer ${jwt}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return { ...PACKET_UNAVAILABLE, readFailure: 'http_refused', httpStatus: res.status };
    let body: unknown;
    try { body = await res.json(); }
    catch { return { ...PACKET_UNAVAILABLE, readFailure: 'response_unreadable' }; }
    // Reject, do not coerce. Defaulting the missing pieces would render an
    // "actionable empty review" over a response we did not understand.
    return parseReviewPacketResponse(body, runId)
      ?? { ...PACKET_UNAVAILABLE, readFailure: reviewPacketContractFailure(body) };
  } catch (error) {
    return { ...PACKET_UNAVAILABLE, readFailure: error instanceof Error
      && ['TimeoutError', 'AbortError'].includes(error.name) ? 'timeout' : 'transport' };
  }
}

/** One provenance gate for Review pages and embedded Training readers. A
 * pre-field backend may omit closeReason; only an exact owner row can fill it.
 * A failed read never turns an operator export into native review material. */
export async function reviewResultProvenance(packet: ReviewPacket, db: Pick<SupabaseClient,'from'>,
  ownerId: string | undefined, signal?: AbortSignal): Promise<'native'|'owner_export'|'unavailable'> {
  if (!packet.live || !packet.run) return 'unavailable';
  let reason: string | null | undefined = packet.run.closeReason;
  if (!Object.hasOwn(packet.run,'closeReason')) {
    if (!ownerId) return 'unavailable';
    try {
      const {data,error}=await db.from('skill_runs').select('run_close_reason')
        .eq('id',packet.run.id).eq('user_id',ownerId)
        .abortSignal(signal ? AbortSignal.any([signal,AbortSignal.timeout(8000)]) : AbortSignal.timeout(8000)).maybeSingle();
      if (!error && data && (data.run_close_reason === null || typeof data.run_close_reason === 'string')) reason=data.run_close_reason;
    } catch { return 'unavailable'; }
  }
  return reason === undefined ? 'unavailable' : reason === 'owner_verified_export' ? 'owner_export' : 'native';
}

// ── honesty helpers ─────────────────────────────────────────────────────────

/** Sources that are genuinely broken. `disabled` is configuration, not failure. */
export function unavailableSources(sources: Record<string, SourceState>): string[] {
  return Object.entries(sources || {}).filter(([, v]) => v === 'unavailable').map(([k]) => k);
}

/**
 * One honest sentence whenever the list cannot be trusted as complete — and the
 * "may I say all-clear?" test. Returns null ONLY when the list is complete and every
 * source answered.
 */
export function reviewQueueWarning(q: Pick<ReviewQueue, 'sources' | 'truncated' | 'live'>): string | null {
  if (!q.live) return "We couldn't load your review queue just now. This list may be incomplete — try again shortly.";
  if (q.truncated) return 'There is more review work than we can show here. This list is not complete.';
  const bad = unavailableSources(q.sources);
  if (bad.length) return "We couldn't check every source just now, so something may be missing from this list.";
  return null;
}

/** True only when we can honestly claim there is nothing to review. */
export function canClaimAllClear(q: Pick<ReviewQueue, 'items' | 'sources' | 'truncated' | 'live'>): boolean {
  return q.items.length === 0 && reviewQueueWarning(q) === null;
}

/**
 * How to render the unresolved-issue count. `null` means the backend could not read
 * it — showing "0 issues" there tells the user their feedback is handled when we do
 * not know that.
 */
export function unresolvedIssueLabel(count: number | null | undefined): string {
  if (count === null || count === undefined) return 'Issue count unavailable';
  if (count === 0) return 'No open issues';
  return count === 1 ? '1 open issue' : `${count} open issues`;
}

/**
 * The headline classification. Distinct copy per reason — collapsing
 * judge_repair_unattended into judge would hide that nothing is acting on the run.
 */
export function reasonLabel(reason: ReviewReason | string): string {
  switch (reason) {
    case 'approval': return 'Approval needed';
    case 'judge_repair_exhausted': return 'Automatic fixes gave up';
    case 'judge_repair_unattended': return 'Needs changes — nothing is fixing it';
    case 'judge': return 'Judge flagged this';
    case 'in_review': return 'In review';
    case 'new_result': return 'New result';
    // An unknown classification from a newer backend must NOT be downgraded to
    // "New result" — that is the same silent demotion the backend's own precedence
    // rules exist to prevent. Say plainly that it needs a look.
    default: return 'Needs review';
  }
}

/**
 * The action a row may offer. An approval hold authorizes REMAINING WORK; it is not a
 * delivered result, so it must never render "Accept result" (spec §7.8).
 */
export function primaryActionLabel(item: Pick<ReviewQueueItem, 'reason' | 'holdKind'>): string {
  if (item.reason === 'approval' || item.holdKind === 'approval_before_action') return 'Approve next action';
  return 'Review result';
}

/** Human lineage summary. Never guesses when lineage could not be computed. */
export function versionSummary(item: Pick<ReviewQueueItem, 'versionCount' | 'lineageAvailable'>): string {
  if (!item.lineageAvailable || item.versionCount === null) return 'Version history unavailable';
  if (item.versionCount <= 1) return 'Original';
  return `${item.versionCount} versions`;
}

// ruleReferences covers private Work rules. Installation preferences follow
// the training path, and the stage projection aggregates multiple item types.
export type LearningRuleSource = {
  managerPolicy?: string;
  contractVersion?: number;
  ruleReferences?: unknown[];
};

export function learningSourceNote(context: LearningRuleSource & { rules?: unknown[] }, proof: StageManagerProof): string {
  if (context.managerPolicy !== 'stage_selected_private') {
    return context.rules?.length ? 'These rules were included in the plan at launch.' : 'No direct rules were included at launch.';
  }
  const refs = context.ruleReferences;
  const id = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
  const digest = /^[a-f0-9]{64}$/;
  function validReference(value: unknown) {
    if (!value || typeof value !== 'object') return false;
    const ref = value as Record<string, unknown>;
    return id.test(String(ref.id)) && id.test(String(ref.decisionTraceId))
      && digest.test(String(ref.versionDigest)) && digest.test(String(ref.decisionTraceDigest));
  }
  if (![4, 5].includes(context.contractVersion ?? 0) || !Array.isArray(refs)
    || refs.length > 8 || !refs.every(validReference)
    || !Array.isArray(context.rules) || context.rules.length > 0) {
    return 'The private rule list could not be verified.';
  }
  const count = refs.length === 1 ? 'one private rule' : `${refs.length || 'no'} private rules`;
  const usage = proof.status === 'unavailable' ? 'Stage handling could not be loaded.'
    : proof.status === 'none' ? 'No stage record is available to confirm use.'
      : proof.handlingStatus === 'incomplete' ? 'At least one stage is missing a handling report.'
        : 'Manager verification shows stage totals across all guidance. These totals cannot identify individual preferences.';
  return `The launch plan listed ${count} from Work. This count excludes private preferences saved for installed agents. ${usage}`;
}
