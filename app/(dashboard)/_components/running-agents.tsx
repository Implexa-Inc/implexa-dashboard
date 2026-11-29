'use client';

/**
 * <RunningAgents /> — the shared live-work reader and run controls.
 *
 * Polls GET /api/v2/scheduled-skills/live and keeps one row per run or request.
 * When a run exists, its row links to
 * /runs/[id] — the run page already does the right thing per status (Approve &
 * continue when held, retry when failed, step-trace when running, view when done),
 * which keeps with our principle: status here, action on the run page.
 *
 * Renders nothing when there's no live activity, so it's invisible at rest.
 */

import { useEffect, useReducer, useRef, useState, type ReactNode } from 'react';
import WorkItemRow from './work-item-row';
import LocalTime from './local-time';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { callBackend } from '@/lib/api';
import { parseLiveItems } from '@/lib/live-feed';
import {
  reduceLiveFeed,
  emptyContinuityState,
  cancellationTarget,
  resolveConfirmTarget,
  freshnessNotice,
  LIVE_IN_FLIGHT_STATUSES,
  type ContinuityState,
  type Freshness,
} from '@/lib/live-lifecycle-continuity';
import { queuedWaitNotice } from '@/lib/queued-wait-copy';
import { closeReasonMessage } from '@/lib/run-recovery-presentation';
import Modal from './modal';
import StuckRunButton from './stuck-run-button';
import { desktopBridge } from './run-attachments';

// The statuses worth a native desktop notification (yellow/red — they need you).
// action_available = a delivered run has a READY one-tap action (publish, etc.).
const NOTIFY: ReadonlySet<string> = new Set(['waiting_approval', 'needs_attention', 'fallback_blocked', 'start_failed', 'claim_expired', 'failed', 'action_available']);
// Statuses shown in the Home "Alerts" list — the notify set PLUS 'queued', so a
// run you just kicked off appears there for parity with Active Agents (but queued
// is NOT in NOTIFY, so it never fires a noisy desktop notification).
const ALERT_STATUSES: ReadonlySet<string> = new Set([...NOTIFY, 'queued']);

type LiveStatus = 'queued' | 'installing_media_support' | 'preparing_inputs' | 'selecting' | 'picked_up' | 'starting' | 'switching' | 'resuming' | 'fallback_blocked' | 'start_failed' | 'claim_expired' | 'waiting_approval' | 'needs_attention' | 'running' | 'verifying' | 'built' | 'failed' | 'finished' | 'action_available';
type LiveCard = {
  runId: string | null;
  /** Set on a 'queued' card (a pending run_request with no skill_run yet). */
  requestId?: string | null;
  scheduledSkillId: string | null;
  skillSlug: string;
  source: string | null;
  status: LiveStatus;
  runState?: string | null;
  /** Canonical request lifecycle for definition work without a run row. */
  lifecyclePhase?: 'queued' | 'installing_media_support' | 'preparing_inputs' | 'selecting_executor' | 'claimed' | 'starting' | 'switching_executor' | 'resuming' | 'fallback_blocked' | 'running' | 'verifying' | 'built' | 'start_failed' | 'claim_expired' | 'failed' | 'cancelled' | null;
  since: string | null;
  bytesRead?: number | null;
  totalBytes?: number | null;
  preparationCancelable?: boolean;
  /** When the run actually completed (null while running/queued). The Home linger
   *  and a finished card's "Nm ago" measure from THIS, not `since` (start time). */
  finishedAt?: string | null;
  /** Median duration of this agent's recent completed runs (ms), if known. */
  typicalMs?: number | null;
  /** Run IDENTITY — what THIS run is, from its own output. Primary card label. */
  headline?: string | null;
  /** Honest terminal cause for request-level failures (not the user's edit text). */
  failureReason?: string | null;
  fallbackReason?: string | null;
  fallbackFromAttemptId?: string | null;
  resumeStep?: number | null;
  /** Live per-step progress (0089) — drives "Step N/M · <label>" while running. */
  currentStepIndex?: number | null;
  totalSteps?: number | null;
  currentStepLabel?: string | null;
  /** action_available (0090): the primary ready action's label + how many open. */
  actionLabel?: string | null;
  actionCount?: number | null;
  /** A heartbeat gap is a quiet run, with its last confirmed state still live. */
  stuck?: boolean;
  liveness?: 'alive' | 'quiet' | 'unborn' | 'unknown' | null;
  /** The agent's own routine task id (for the stuck deep-link when scheduled). */
  claudeTaskId?: string | null;
  executor?: 'claude' | 'codex' | null;
  executorThreadId?: string | null;
  executorWorkspace?: string | null;
  /** What the Stalled Run Manager actually FOUND for this run, when it has
   *  diagnosed it. null = not diagnosed (yet, or pre-0125) — render that as
   *  "we don't know yet", NEVER as a guessed cause (2026-07-23 incident). */
  attention?: {
    status: string | null;
    summary: string | null;
    /** Only set when the Manager concluded a human is needed AND the blocker is
     *  actionable — 'none'/'unknown' arrive as null so no dead button is shown. */
    blockerType: string | null;
    blockerMessage: string | null;
    nextAction: string | null;
  } | null;
};

const POLL_MS = 15000;

/**
 * A card as RENDERED: the backend's item plus what the continuity cache knows
 * about it — the identity it is being followed under, and whether this is a
 * state we just confirmed or one we are holding through a gap.
 */
type RenderedCard = LiveCard & { continuityKey: string; freshness: Freshness };

// The phases in which cancelling a REQUEST is a coherent thing to offer. The
// backend's own `cancelable` narrows this further per request (a finalizing
// preparation is past the fence); both must agree before the button renders.
const CANCELLABLE_STATUSES: ReadonlySet<string> = new Set([
  'queued', 'installing_media_support', 'preparing_inputs', 'selecting',
  'picked_up', 'starting', 'switching', 'resuming',
]);

function visibleFailure(reason: string | null | undefined): string | null {
  if (!reason) return null;
  if (reason === 'desktop_preparation_not_started') return 'Your Desktop did not start checking the selected file. Select it again and retry.';
  if (reason === 'desktop_preparation_lease_expired') return 'File verification stopped before it finished. Select the file again and retry.';
  if (reason === 'run_enqueue_interrupted') return 'The file was checked, but the run could not be queued. Try again.';
  if (reason === 'desktop_media_runtime_unavailable') return 'Media support is required before this agent can start. Reopen Tukido and retry; setup will continue before file verification.';
  return reason;
}

// Active states (green/amber) show a clean spinner — they're still working or
// waiting on you. Done states (red/grey) stay a static dot. Every card opens the
// run page, so there's no per-status button label — just a chevron.
//
// `chip` is a short state word ("Queued" / "Running" / "Approval needed" / …)
// rendered as a small colored badge next to the run identity — a static
// "Running" buried in small grey subtitle text (esp. with no per-step detail,
// e.g. a plain "Run now" with no heartbeat) read as if the status indicator had
// disappeared (founder: "that's gone now"). The badge makes the state
// unmissable at a glance regardless of whether step detail is present.
const STATUS: Record<LiveStatus, { spin: boolean; spinCls: string; dotCls: string; label: string; chip: string; chipCls: string }> = {
  queued:           { spin: true,  spinCls: 'border-sky-500/25 border-t-sky-500',         dotCls: 'bg-sky-500',                 label: 'Waiting to be picked up by your AI engine', chip: 'Queued',          chipCls: 'bg-sky-500/10 text-state-running border-sky-500/30' },
  installing_media_support: { spin: true, spinCls: 'border-amber-500/25 border-t-amber-500', dotCls: 'bg-amber-500', label: 'Installing one-time media support before checking the file', chip: 'Setting up media', chipCls: 'bg-amber-500/10 text-state-needs border-amber-500/30' },
  preparing_inputs: { spin: true,  spinCls: 'border-amber-500/25 border-t-amber-500',     dotCls: 'bg-amber-500',               label: 'Hashing and verifying the selected file',   chip: 'Preparing file',  chipCls: 'bg-amber-500/10 text-state-needs border-amber-500/30' },
  selecting:        { spin: true,  spinCls: 'border-sky-500/25 border-t-sky-500',         dotCls: 'bg-sky-500',                 label: 'Selecting executor',                         chip: 'Selecting',       chipCls: 'bg-sky-500/10 text-state-running border-sky-500/30' },
  picked_up:        { spin: true,  spinCls: 'border-cyan-500/25 border-t-cyan-500',       dotCls: 'bg-cyan-500',                label: 'A worker picked this up and is starting',    chip: 'Picked up',       chipCls: 'bg-cyan-500/10 text-state-running border-cyan-500/30' },
  starting:         { spin: true,  spinCls: 'border-cyan-500/25 border-t-cyan-500',       dotCls: 'bg-cyan-500',                label: 'Starting the selected executor',             chip: 'Starting',         chipCls: 'bg-cyan-500/10 text-state-running border-cyan-500/30' },
  switching:        { spin: true,  spinCls: 'border-violet-500/25 border-t-violet-500',   dotCls: 'bg-violet-500',              label: 'Switching executor after a fenced failure',  chip: 'Switching',       chipCls: 'bg-violet-500/10 text-state-review border-violet-500/30' },
  resuming:         { spin: true,  spinCls: 'border-violet-500/25 border-t-violet-500',   dotCls: 'bg-violet-500',              label: 'Resuming from the last safe step',           chip: 'Resuming',        chipCls: 'bg-violet-500/10 text-state-review border-violet-500/30' },
  fallback_blocked: { spin: false, spinCls: '',                                           dotCls: 'bg-amber-500',               label: 'Fallback blocked: consequential state uncertain', chip: 'Needs attention', chipCls: 'bg-amber-500/10 text-state-needs border-amber-500/30' },
  start_failed:     { spin: false, spinCls: '',                                           dotCls: 'bg-rose-500',                label: 'The executor could not start',                chip: 'Start failed',     chipCls: 'bg-rose-500/10 text-state-fail border-rose-500/30' },
  claim_expired:    { spin: false, spinCls: '',                                           dotCls: 'bg-amber-500',               label: 'The worker did not confirm startup in time',  chip: 'Claim expired',    chipCls: 'bg-amber-500/10 text-state-needs border-amber-500/30' },
  running:          { spin: true,  spinCls: 'border-sky-500/25 border-t-sky-500', dotCls: 'bg-sky-500',             label: 'Running',                                    chip: 'Running',         chipCls: 'bg-sky-500/10 text-state-running border-sky-500/30' },
  verifying:        { spin: true,  spinCls: 'border-violet-500/25 border-t-violet-500',   dotCls: 'bg-violet-500',              label: 'Verifying the saved agent revision',         chip: 'Verifying',       chipCls: 'bg-violet-500/10 text-state-review border-violet-500/30' },
  built:            { spin: false, spinCls: '',                                           dotCls: 'bg-emerald-500',             label: 'Your updated agent is ready',                 chip: 'Built',           chipCls: 'bg-emerald-500/10 text-state-ok border-emerald-500/30' },
  waiting_approval: { spin: true,  spinCls: 'border-amber-500/30 border-t-amber-500',     dotCls: 'bg-amber-500',               label: 'Waiting for approval',                       chip: 'Approval needed', chipCls: 'bg-amber-500/10 text-state-needs border-amber-500/30' },
  action_available: { spin: false, spinCls: '',                                           dotCls: 'bg-brand-500',               label: 'Action available',                           chip: 'Action ready',    chipCls: 'bg-brand-500/10 text-action-accent border-brand-500/30' },
  needs_attention:  { spin: true,  spinCls: 'border-amber-500/30 border-t-amber-500',     dotCls: 'bg-amber-500',               label: 'Needs attention',                            chip: 'Needs attention', chipCls: 'bg-amber-500/10 text-state-needs border-amber-500/30' },
  failed:           { spin: false, spinCls: '',                                           dotCls: 'bg-rose-500',                label: 'Failed',                                     chip: 'Failed',          chipCls: 'bg-rose-500/10 text-state-fail border-rose-500/30' },
  finished:         { spin: false, spinCls: '',                                           dotCls: 'bg-ink-500 dark:bg-ink-400', label: 'Finished',                                   chip: 'Finished',        chipCls: 'bg-ink-500/10 text-ink-400 border-ink-500/30' },
};

function statusFromLifecycle(card: LiveCard): LiveStatus {
  switch (card.lifecyclePhase) {
    case 'queued': return 'queued';
    case 'installing_media_support': return 'installing_media_support';
    case 'preparing_inputs': return 'preparing_inputs';
    case 'selecting_executor': return 'selecting';
    case 'claimed': return 'picked_up';
    case 'starting': return 'starting';
    case 'switching_executor': return 'switching';
    case 'resuming': return 'resuming';
    case 'fallback_blocked': return 'fallback_blocked';
    case 'running': return 'running';
    case 'verifying': return 'verifying';
    case 'built': return 'built';
    case 'failed': return 'failed';
    case 'start_failed': return 'start_failed';
    case 'claim_expired': return 'claim_expired';
    // Cancelled requests are omitted from Active Agents. Preserve an older
    // backend's explicit card status if one nevertheless appears.
    default: return card.status;
  }
}

function humanize(slug: string): string {
  return slug.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}
function rel(iso: string | null): string {
  if (!iso) return '';
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}
function fmtDur(ms: number): string {
  const m = Math.round(ms / 60000);
  if (m < 1) return '<1m';
  if (m < 60) return `${m}m`;
  return `${Math.round(m / 60)}h`;
}
function elapsedMs(iso: string | null): number {
  return iso ? Math.max(0, Date.now() - new Date(iso).getTime()) : 0;
}

/**
 * What the live read currently KNOWS. Three-valued on purpose: a parent that
 * gates an all-clear on this must be able to tell "there is nothing live" from
 * "we don't know yet" and from "we couldn't find out" — collapsing those into a
 * count of 0 is how a false "Nothing needs you" gets rendered over real work.
 */
export type LiveState = { status: 'loading' | 'ready' | 'unavailable'; count: number };

export type LiveWorkRow = { key: string; href: string | null; title: string; agentName: string; flightLabel: string; step: string | null; runId: string | null; at: string | null; orderAt: number; status: string; freshness: Freshness; needsYou: boolean; interrupted: boolean; executing: boolean; actions: ReactNode; details: ReactNode; node: ReactNode };

export default function RunningAgents({ alertsOnly = false, bare = false, onState, compact = false, onFinished, pollMs = POLL_MS, renderList, agentNames = {} }: {
  alertsOnly?: boolean;
  agentNames?:Record<string,string>;
  /** Presentation seam only: the same poller, continuity and action handlers own every row. */
  renderList?: (rows: LiveWorkRow[], state: LiveState['status'], retryRead: () => void) => ReactNode;
  /** Compact Run rows reuse this same lifecycle, polling and action controls. */
  compact?: boolean;
  onFinished?: () => void;
  /** Nested inside a parent that owns the heading (see TodayFeed). */
  bare?: boolean;
  /** Reports what the live read knows, so the parent can own the all-clear honestly. */
  onState?: (s: LiveState) => void;
  /**
   * Poll cadence. Overridable for ONE reason: the continuity behaviour this
   * component exists to get right — a card surviving a successful response that
   * omits it — only appears ACROSS polls, and a rendered test that cannot reach
   * the second poll can only ever grade the first. The pure rules are covered in
   * lib/live-lifecycle-continuity; this seam is what lets a real DOM grade the
   * WIRING of those rules. Production never passes it.
   */
  pollMs?: number;
} = {}) {
  const supabase = createClient();
  const [cards, setCards] = useState<RenderedCard[] | null>(null);
  /**
   * THE CONTINUITY CACHE. Held in a ref, never persisted: a reload starts from
   * nothing and converges on whatever the backend says, which is the only way
   * a local cache can be a gap-filler rather than a second source of truth.
   */
  const continuity = useRef<ContinuityState<LiveCard>>(emptyContinuityState<LiveCard>());
  /** The live read failed. Distinct from "no cards" — see the catch in load(). */
  const [failed, setFailed] = useState(false);
  const [readRevision, retryRead] = useReducer((revision: number) => revision + 1, 0);
  const [showAll, setShowAll] = useState(false);
  // Cards the user cleared — shared key with the run detail page's "Hide from
  // alerts". Keyed by runId so a fresh run of the same agent re-appears. A ✕ on
  // FINISHED cards (terminal, safe) dismisses inline; held/failed alerts go
  // through the deliberate detail-page action instead.
  const [dismissed, setDismissed] = useState<Set<string>>(() => {
    if (typeof window === 'undefined') return new Set();
    try { return new Set(JSON.parse(localStorage.getItem('implexa:live-cleared') || '[]')); } catch { return new Set(); }
  });
  function dismiss(runId: string) {
    setDismissed((prev) => {
      const next = new Set(prev); next.add(runId);
      try { localStorage.setItem('implexa:live-cleared', JSON.stringify([...next])); } catch { /* noop */ }
      return next;
    });
  }
  // A STALLED / held alert (incl. the "An Agent" permission-stall phantoms) had no
  // way to clear it from here — the ✕ only showed on finished/failed. This removes
  // it for REAL: mark the run reviewed=dismissed on the backend so it can't
  // resurface, then hide the card. Optimistic: hide first, fire the call.
  async function dismissHeld(runId: string) {
    dismiss(runId);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      await callBackend(`/api/v2/runs/${encodeURIComponent(runId)}/review`, {
        jwt: session?.access_token, method: 'POST', body: { status: 'dismissed' },
      });
    } catch { /* hidden locally already; backend retry on next interaction */ }
  }

  // Cancel a run. TWO cases:
  //  • QUEUED (a pending run_request not yet picked up) — the cheap catch-before-
  //    it-spends case: flip the request to 'cancelled' so the drainer/Claude never
  //    picks it up, and hide the card.
  //  • RUNNING (already in flight) — the kill case: POST /runs/:id/cancel sets a
  //    flag the executor watches; the headless drainer SIGKILLs its child, an
  //    attended run aborts at its next step. We can't un-spend what's already gone,
  //    so the card flips to "Stopping…" (not hidden) until the executor confirms.
  /**
   * The dialog is bound to an IDENTITY, not to a card object.
   *
   * Storing the card meant storing a snapshot: the user opens "Cancel this
   * run?", a poll lands while they read it, and confirming then fired at a state
   * that had already moved on — a finalizing preparation past its fence, a run
   * that had already failed, a card we were only holding through a gap. The
   * current card for this key is resolved at confirm time instead, so the
   * authority rule grades what is true NOW.
   */
  const [confirmCancelKey, setConfirmCancelKey] = useState<string | null>(null);
  const [cancelBusy, setCancelBusy] = useState(false);
  const [cancelledReqIds, setCancelledReqIds] = useState<Set<string>>(new Set());
  const [stoppingRunIds, setStoppingRunIds] = useState<Set<string>>(new Set());
  // A run-plane kill is as destructive as a request cancellation, so it obeys the
  // same rule: only a state we are CURRENTLY confirming may be acted on. Without
  // the freshness term this path bypassed cancellationTarget entirely — open the
  // dialog on a fresh card, let a poll turn it into a held one while the user
  // reads, confirm, and the kill fired at a state we were no longer confirming.
  const isRunningCancel = (c: RenderedCard | null) =>
    !!c && c.status === 'running' && c.freshness === 'fresh' && !!(c.runId || c.requestId);
  async function doCancel(card: RenderedCard) {
    if (cancelBusy) return;
    // CANCEL NAMES ONE EXACT REQUEST. Resolving the target through the shared
    // rule — rather than reading `card.requestId` here — is what keeps a card
    // we are only HOLDING through a gap, a phase the backend has closed, or a
    // terminal state from firing a destructive call at work whose current state
    // we are not confirming. The running case is the run plane's, keyed by run.
    // Insurance, not the fence. The dialog withdraws this action entirely when no
    // target exists, so this cannot fire today — it is here so a future caller
    // that skips the dialog cannot fire a destructive call at a state nothing is
    // confirming.
    const target = cancellationTarget(card);
    if (!isRunningCancel(card) && !target) return;
    setCancelBusy(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (isRunningCancel(card) && card.runId) {
        await callBackend(`/api/v2/runs/${encodeURIComponent(card.runId!)}/cancel`, {
          jwt: session?.access_token, method: 'POST',
        });
        setStoppingRunIds((p) => { const n = new Set(p); n.add(card.runId!); return n; });
      } else if (target && (card.status === 'preparing_inputs' || card.status === 'installing_media_support')) {
        await callBackend(`/api/v2/me/run-input-preparations/${encodeURIComponent(target.requestId)}/cancel`, {
          jwt: session?.access_token, method: 'POST',
        });
        await desktopBridge()?.cancelRunInputPreparation?.(target.requestId).catch(() => null);
        setCancelledReqIds((p) => { const n = new Set(p); n.add(target.requestId); return n; });
      } else if (target) {
        await callBackend(`/api/v2/me/run-requests/${encodeURIComponent(target.requestId)}`, {
          jwt: session?.access_token, method: 'PATCH', body: { status: 'cancelled' },
        });
        setCancelledReqIds((p) => { const n = new Set(p); n.add(target.requestId); return n; });
      }
      setConfirmCancelKey(null);
    } catch { /* leave the card; the user can retry */ }
    finally { setCancelBusy(false); }
  }
  // Native desktop notifications fire from here (the dashboard runs inside the
  // Electron webview, so the Notification API reaches the OS). We seed on the first
  // poll so pre-existing states don't storm, then notify only on NEW transitions.
  const onStateRef = useRef<((s: LiveState) => void) | undefined>(undefined);
  const onFinishedRef = useRef(onFinished);
  onFinishedRef.current = onFinished;
  const finishedSeen = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!cards || failed || !onFinishedRef.current) return;
    const ids = cards.filter(c => (c.status === 'finished' || c.status === 'action_available') && c.runId).map(c => c.runId!);
    const previous = finishedSeen.current;
    if (previous && ids.some(id => !previous.has(id))) onFinishedRef.current?.();
    finishedSeen.current = new Set([...(previous ?? []), ...ids]);
  }, [cards, failed]);
  const notified = useRef<Set<string>>(new Set());
  const seeded = useRef(false);

  function maybeNotify(items: RenderedCard[]) {
    if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') return;
    const first = !seeded.current;
    seeded.current = true;
    for (const c of items) {
      // A card we are HOLDING through a gap is not a new transition — it is the
      // same state we already knew. Notifying on it would fire an OS alert for
      // something that has not changed.
      if (c.freshness !== 'fresh') continue;
      if (!NOTIFY.has(c.status) || (!c.runId && !c.requestId)) continue;
      const identity = c.runId || c.requestId!;
      const key = `${identity}:${c.status}`;
      if (notified.current.has(key)) continue;
      notified.current.add(key);
      if (first) continue; // seed only on the first poll — don't notify for what's already there
      try {
        const n = new Notification(c.headline || humanize(c.skillSlug), {
          body: `${humanize(c.skillSlug)} · ${(STATUS[c.status] ?? STATUS.running).label} — tap to open`,
          tag: key,
        });
        n.onclick = () => {
          try { window.focus(); } catch { /* noop */ }
          window.location.href = c.runId
            ? `/runs/${encodeURIComponent(c.runId)}`
            : `/workflows/${encodeURIComponent(c.skillSlug)}?tab=runs`;
        };
      } catch { /* notifications unavailable */ }
    }
  }

  useEffect(() => {
    let alive = true;
    /**
     * Fold one poll into the continuity cache and return what to render.
     *
     * THIS USED TO BE `setCards(items)`. The rendered list was therefore only
     * ever the last response, so a SUCCESSFUL response that happened to omit a
     * request in flight erased it — which is exactly what the user watched
     * happen to "Preparing local input — 97% verified" (preparation 5b3c1755-…):
     * the card vanished, an unrelated older failure floated to the top, and the
     * same work came back minutes later as "Selecting".
     *
     * Folding keeps a known nonterminal request on screen across a lifecycle
     * handoff, says so honestly while it does, and lets it go on a bound. The
     * rules — identity, monotonicity, the grace window, terminal retirement —
     * live in lib/live-lifecycle-continuity, pure and clock-injected.
     */
    function fold(input: Parameters<typeof reduceLiveFeed<LiveCard>>[1]): RenderedCard[] {
      const result = reduceLiveFeed<LiveCard>(continuity.current, input, Date.now());
      continuity.current = result.state;
      return result.cards as RenderedCard[];
    }
    async function load() {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const res = await callBackend('/api/v2/scheduled-skills/live', { jwt: session?.access_token });
        if (!alive) return;
        // A 2xx is NOT proof we understood the answer. callBackend only throws on
        // a non-2xx status, so an empty/non-JSON body, a dropped `items` field, or
        // a shape change all arrive here as "success" — and the old
        // `Array.isArray(...) ? ... : []` turned every one of them into a
        // confident empty list, which is exactly what the all-clear reads.
        // Unreadable is unavailable, not empty. (See lib/live-feed.)
        const items = parseLiveItems<LiveCard>(res);
        if (items === null) {
          const held = fold({ kind: 'unreadable' });
          if (!alive) return;
          setFailed(true);
          if (held.length) setCards(held);
          return;
        }
        const normalized = items.map((card) => ({ ...card, status: statusFromLifecycle(card) }));
        const merged = fold({ kind: 'items', items: normalized });
        setCards(merged);
        setFailed(false);
        maybeNotify(merged);
      } catch {
        // UNAVAILABLE IS NOT EMPTY. This used to `setCards([])`, which made a
        // failed read indistinguishable from "nothing is live" — and a parent
        // counting cards would then report a confident 0. Flag the failure and
        // republish the last known cards, marked stale so the surface can say
        // what it is showing. A first-load failure still leaves cards null →
        // nothing rendered, and the parent's warning is the only thing that shows.
        const held = fold({ kind: 'unreadable' });
        if (!alive) return;
        setFailed(true);
        if (held.length) setCards(held);
      }
    }
    load();
    const t = setInterval(load, pollMs);
    return () => { alive = false; clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pollMs, readRevision]);

  // On Home we show only the cards that need you (yellow/red); on the Agents page
  // we show everything live. On Home (alertsOnly) we ALSO keep a just-FINISHED run
  // around for ~30 min as a "Done — view result" receipt, so a run you kicked off
  // doesn't vanish the instant it completes (founder: "it ran and immediately went
  // out of my agents, so I had to dig in Runs to find it"). After the window it ages
  // out of Home; the full Agents page still shows finished runs for the backend's 3h.
  const RECENT_DONE_MS = 30 * 60 * 1000;
  // Anchor the linger to COMPLETION (finishedAt), falling back to `since` only when an
  // older card predates the finishedAt field. Measuring from start time made a long
  // run age out almost as soon as it finished (founder: "disappeared before 30 min").
  const doneAt = (c: LiveCard) => c.finishedAt || c.since;
  const recentlyDone = (c: LiveCard) =>
    (c.status === 'finished' || c.status === 'built') && !!doneAt(c) && (Date.now() - new Date(doneAt(c)!).getTime()) < RECENT_DONE_MS;
  // Computed from `cards ?? []` BEFORE the early returns so the state effect below
  // is never skipped by a conditional hook. The COUNT here is only meaningful
  // alongside `liveStatus` — while cards is null it is 0 because there is nothing
  // to show YET, which is emphatically not the same fact as "there is nothing".
  const list = (alertsOnly ? (cards ?? []).filter((c) => ALERT_STATUSES.has(c.status) || recentlyDone(c)) : (cards ?? []))
    .filter((c) => !(compact && c.status === 'finished'))
    .filter((c) => !(c.runId && dismissed.has(c.runId)))
    // A cancel we fired locally hides the card optimistically — but ONLY while the
    // request never became a run. Now that a run card carries its request's
    // identity, an unqualified filter would hide work that started anyway
    // (a cancel that lost the race), leaving the user with no card and no Stop
    // for a run that is genuinely executing. If a run exists, the cancel did not
    // take, and the honest thing is to show it.
    .filter((c) => !(c.requestId && !c.runId && cancelledReqIds.has(c.requestId)));

  // The card the confirm dialog is CURRENTLY about. Resolved from the live list
  // every render, so a state change while the dialog is open is graded by the
  // authority rule rather than by a snapshot taken when it opened. If the item
  // leaves the feed entirely the dialog closes with it — there is nothing left
  // to confirm.
  const confirmCancel = resolveConfirmTarget(list, confirmCancelKey);
  /**
   * The dialog has a card but NO destructive action available for it.
   *
   * Derived from the same two authority rules the action itself uses, rather
   * than re-deriving "is it held" — a duplicated check drifts, and drifts
   * silently: while the dialog kept its own copy, removing the freshness term
   * from isRunningCancel changed nothing observable, so nothing could catch it.
   */
  const confirmHeld = !!confirmCancel
    && !isRunningCancel(confirmCancel)
    && !cancellationTarget(confirmCancel);
  // A DIALOG THE USER DID NOT REOPEN MUST NOT REOPEN. The key outlived the card
  // it named: open Stop, let the item drop out of the feed (the dialog closes
  // with it), and when the same request came back the key still matched — so a
  // live "Stop run" confirm appeared on its own, unasked. Retire the key with
  // the card.
  useEffect(() => {
    if (confirmCancelKey && !confirmCancel) setConfirmCancelKey(null);
  }, [confirmCancelKey, confirmCancel]);

  // Report what the live read KNOWS, so a parent that owns the all-clear
  // (TodayFeed) can distinguish nothing-live from not-known-yet from
  // couldn't-check. Reporting a bare number let "unknown" masquerade as "zero" —
  // the same unavailable-is-not-empty collapse lib/attention.ts exists to
  // prevent, and the reason a false "Nothing needs you" could render during the
  // first poll or after a failed one. Held in a ref so an unmemoized parent
  // callback can't loop the effect.
  const liveStatus: LiveState['status'] = failed ? 'unavailable' : cards === null ? 'loading' : 'ready';
  onStateRef.current = onState;
  useEffect(() => {
    onStateRef.current?.({ status: liveStatus, count: list.length });
  }, [liveStatus, list.length]);

  if (!renderList) {
    if (!cards) return null;
    if (list.length === 0) return null; // invisible at rest
  }
  const visibleLimit = compact ? 3 : 5;
  const shown = renderList || showAll ? list : list.slice(0, visibleLimit);

  const renderedRows: LiveWorkRow[] = shown.map((c) => {

          const s = STATUS[c.status] ?? STATUS.running;
          // Where the card opens. With a real run row -> the run page (status-aware
          // step-trace / approve / retry). A queued or just-picked-up card has no
          // skill_run yet (it's a pending/consumed run_request, runId null), but the
          // user still wants IN — fall back to the agent page so they can see the
          // chain's steps while it spins up. (Founder hit a running chain card that
          // was dead because the run row wasn't logged yet.)
          // With a real run row → the run page (status-aware step-trace / approve /
          // retry). Without one (a queued/picked-up request, or a chain whose legs
          // record under their own leaf slugs), fall back to the agent's RUNS TAB —
          // never the marketing Overview (founder landed there from a running card and
          // saw no steps). The Runs tab lists this agent's runs/requests, one click
          // from the step-trace.
          const href = c.runId
            ? `/runs/${encodeURIComponent(c.runId)}`
            : (c.skillSlug ? `/workflows/${encodeURIComponent(c.skillSlug)}?tab=runs` : null);
          const linkable = !!href;
          const canDismiss = !!c.runId && ['finished', 'built', 'failed'].includes(c.status);
          const canDismissHeld = !!c.runId && ['needs_attention', 'waiting_approval'].includes(c.status);
          const canCancel = Boolean(CANCELLABLE_STATUSES.has(c.status) && !c.runId
            && c.preparationCancelable !== false && cancellationTarget(c));
          const canStop = Boolean(c.status === 'running' && c.freshness === 'fresh' && (c.runId || c.requestId)
            && !(c.runId && stoppingRunIds.has(c.runId)));
          const controls = (canDismiss || canDismissHeld || canCancel || canStop) ? <>
              {canDismiss && (
                <button
                  type="button"
                  onClick={(e) => { e.preventDefault(); e.stopPropagation(); dismiss(c.runId!); }}
                  title="Dismiss from alerts"
                  aria-label="Dismiss this run from alerts"
                  className={renderList ? 'btn-outline' : 'shrink-0 text-ink-500 hover:text-ink-200 opacity-0 group-hover:opacity-100 transition-opacity text-ui leading-none px-1'}
                >
                  {renderList ? 'Dismiss alert' : '✕'}
                </button>
              )}
              {/* STALLED / held alerts (incl. the "An Agent" permission-stall phantoms)
                  were un-clearable — give them a ✕ that REMOVES them for good
                  (backend reviewed=dismissed), so a dead stall can't sit forever. */}
              {canDismissHeld && (
                <button
                  type="button"
                  onClick={(e) => { e.preventDefault(); e.stopPropagation(); dismissHeld(c.runId!); }}
                  title="Dismiss this alert"
                  aria-label="Dismiss this alert"
                  className={renderList ? 'btn-outline' : 'shrink-0 text-ink-500 hover:text-ink-200 opacity-0 group-hover:opacity-100 transition-opacity text-ui leading-none px-1'}
                >
                  {renderList ? 'Dismiss alert' : '✕'}
                </button>
              )}
              {/* Cancel a QUEUED run before it's picked up (catch it before it
                  spends). Opens a confirm; stops the drainer/Claude from running it. */}
              {canCancel && (
                <button
                  type="button"
                  onClick={(e) => { e.preventDefault(); e.stopPropagation(); setConfirmCancelKey(c.continuityKey); }}
                  title="Cancel this request"
                  aria-label="Cancel this request"
                  className="shrink-0 text-ui font-medium text-state-fail hover:text-state-fail px-2 py-1 rounded border border-rose-500/30"
                >
                  Cancel request
                </button>
              )}
              {/* Kill a RUNNING run that's already in flight. The × stays after the
                  flag is set (shows "Stopping…") until the executor confirms the kill. */}
              {canStop && (
                <button
                  type="button"
                  onClick={(e) => { e.preventDefault(); e.stopPropagation(); setConfirmCancelKey(c.continuityKey); }}
                  title="Stop this run"
                  aria-label="Stop this run"
                  className="shrink-0 text-ui font-medium text-state-fail hover:text-state-fail px-2 py-1 rounded border border-rose-500/30"
                >
                  Stop run
                </button>
              )}
          </> : null;
          const body = (
            <>
              {s.spin ? (
                <span className={`h-3.5 w-3.5 shrink-0 rounded-full border-2 ${s.spinCls} animate-spin`} aria-hidden="true" />
              ) : (
                <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${s.dotCls}`} aria-hidden="true" />
              )}
              <div className="min-w-0 flex-1">
                {/* Run IDENTITY first (what THIS run is); agent name drops to the
                    secondary line so two runs of one agent read distinctly. The
                    status CHIP is a small colored badge, not just inline text, so
                    the state is unmissable even while it's a static "Running" with
                    no per-step detail yet. */}
                <div className="flex items-center gap-2 min-w-0">
                  <div className="text-secondary text-ink-100 truncate">{compact ? humanize(c.skillSlug) || 'Agent' : c.headline || humanize(c.skillSlug)}</div>
                  <span className={`shrink-0 text-secondary font-medium uppercase tracking-wide px-1.5 py-0.5 rounded border ${s.chipCls}`}>
                    {s.chip}
                  </span>
                </div>
                {compact&&c.headline&&<div className="text-secondary text-ink-500 truncate">{c.headline}</div>}
                <div className="text-secondary text-ink-500 truncate">
                  {!compact && c.headline ? `${humanize(c.skillSlug)} · ` : ''}
                  {/* HONEST ABOUT WHAT WE ACTUALLY KNOW. A card being held across
                      a lifecycle handoff, or through a read we couldn't make,
                      says so instead of presenting a stale state as current —
                      the card stays, the certainty doesn't. */}
                  {c.freshness !== 'fresh'
                    ? <span className="text-ink-400">{freshnessNotice(c.freshness)}</span>
                    : c.runId && stoppingRunIds.has(c.runId)
                    ? <span className="text-state-fail">Stopping… your Claude wraps up at its next step</span>
                    : c.status === 'action_available' && c.actionLabel
                    ? <span className="text-action-accent">{c.actionLabel}{c.actionCount && c.actionCount > 1 ? ` (+${c.actionCount - 1} more)` : ''}</span>
                    : s.label}
                  {/* Finished/failed → "Nm ago" from completion; live cards from start. */}
                  {(() => { const t = (c.status === 'finished' || c.status === 'built' || c.status === 'failed') && c.finishedAt ? c.finishedAt : c.since; return t ? ` · ${rel(t)}` : ''; })()}
                  {c.status === 'running' && c.typicalMs ? (
                    elapsedMs(c.since) > c.typicalMs * 1.5 ? (
                      <span className="text-state-needs"> · longer than usual (~{fmtDur(c.typicalMs)})</span>
                    ) : (
                      <span> · ~{fmtDur(c.typicalMs)} typical</span>
                    )
                  ) : null}
                </div>
                {/* Live per-step progress (0089): which step of how many is in
                    flight RIGHT NOW. Only for a running chain that reports it —
                    a plain run (no step state) shows just "Running" as before. */}
                {c.status === 'running' && c.totalSteps ? (
                  <div className="text-secondary font-medium text-state-ok truncate mt-0.5">
                    Step {Math.min(c.currentStepIndex || 1, c.totalSteps)}/{c.totalSteps}
                    {c.currentStepLabel ? ` · ${c.currentStepLabel}` : ''}
                  </div>
                ) : null}
                {c.status === 'preparing_inputs' && c.totalBytes && c.totalBytes > 0 ? (
                  <div className="text-secondary font-medium text-state-needs mt-0.5">
                    {Math.min(100, Math.floor((Number(c.bytesRead || 0) / c.totalBytes) * 100))}% verified
                  </div>
                ) : null}
                {(['failed', 'start_failed', 'claim_expired'] as LiveStatus[]).includes(c.status) && c.failureReason ? (
                  <div className="mt-1 text-secondary text-state-fail leading-snug line-clamp-2">
                    {visibleFailure(c.failureReason)}
                  </div>
                ) : null}
                {(['switching', 'resuming', 'fallback_blocked'] as LiveStatus[]).includes(c.status) && c.fallbackReason ? (
                  <div className="mt-1 text-secondary text-state-needs leading-snug line-clamp-2">
                    {c.fallbackReason}{c.status === 'resuming' && c.resumeStep != null ? ` · Resuming from step ${c.resumeStep}` : ''}
                  </div>
                ) : null}
              </div>
              {controls}
              {linkable && (
                <span className="shrink-0 text-lg leading-none text-ink-500 group-hover:text-ink-200 transition-colors" aria-hidden="true">›</span>
              )}
            </>
          );
          // THE DOM IDENTITY IS THE CONTINUITY IDENTITY. This used to fall back
          // to `skillSlug`, so two live requests for one agent shared a React
          // key — which is how one request could inherit the other's rendered
          // card, and with it the Cancel button bound to that card.
          const key = c.continuityKey;
          const cls = compact ? 'group flex items-center gap-3 border-b border-ink-800 px-1 py-4' : 'group flex items-center gap-3 rounded-lg border border-ink-800 bg-ink-950/40 px-4 py-3';
          const hardStall = c.status === 'needs_attention' && c.runState === 'stalled';
          const quietRun = c.status === 'running' && c.stuck && c.liveness !== 'unknown';
          const showStuck = c.status === 'needs_attention' || quietRun;
          // A queued run that's sat unclaimed for a while isn't "broken" — but it is
          // ALSO not "waiting for Claude". This box used to say exactly that for every
          // queued run, including the auto-routed ones that are the default: it named
          // an engine nothing had pinned, blamed a 5-hour cap nothing had measured, and
          // told the user to wait it out while a healthy Codex sat idle. What we may
          // honestly say lives in lib/queued-wait-copy (pure + tested).
          const queuedWait = queuedWaitNotice({
            status: c.status,
            since: c.since,
            nowMs: Date.now(),
            // Only the backend's OWN diagnosis counts as a block. null = not diagnosed.
            declaredBlock: c.attention?.blockerMessage ?? null,
          });
          // The one action a terminal startup failure has. It lived INSIDE `body`,
          // i.e. inside the card's own <Link> whenever the card was linkable — and
          // the HTML parser closes an open <a> the instant it meets another one, so
          // the DOM never contained the nesting the JSX described and the retry's
          // click target was whatever the parser reconstructed. Same rule as the
          // stuck box below: a link that must be clickable renders as a SIBLING of
          // the card, never within it. (No stopPropagation needed out here — there
          // is no longer an ancestor navigation to swallow.)
          const showRetry = (c.status === 'start_failed' || c.status === 'claim_expired') && !!c.skillSlug;
          const showPreparationRetry = c.status === 'failed' && !c.runId && !!c.requestId
            && (String(c.failureReason || '').startsWith('desktop_preparation_')
              || c.failureReason === 'run_enqueue_interrupted');
          const failureDetail = c.status === 'failed' && c.runId
            ? closeReasonMessage(c.failureReason) : visibleFailure(c.failureReason);
          const plainStatus = hardStall
            ? c.attention?.blockerMessage || 'The run stopped reporting progress. Open it to check recovery.'
            : c.status==='needs_attention' ? 'Open this run to see what needs attention.'
            : c.status==='waiting_approval' ? 'Approve the next action before your agent continues.'
            : c.status==='action_available' ? c.actionLabel||'A prepared action is ready for your review.'
            : c.status==='fallback_blocked' ? 'Check the previous attempt before your agent continues.'
            : ['failed','start_failed','claim_expired'].includes(c.status) ? (failureDetail || 'This run could not finish. Open it to check recovery.')
            : c.status==='built' ? 'Your updated agent is ready to review.'
            : c.status==='finished' ? 'Delivered · open to review'
            : c.status==='verifying' ? 'Checking the result.'
            : quietRun ? (c.liveness === 'unborn' ? 'Waiting for the first progress update.' : 'No recent progress reported.')
            : c.status==='running' ? 'Working on your request.' : 'Getting ready to start.';
          // Runtime status prose is diagnostic detail, not the name of the work.
          const statusHeadline = !!c.headline && /^(?:needs? (?:you|attention|input|approval)|waiting (?:for|on)|(?:run |build |start )?failed|error|approval (?:needed|required))\s*[:—-]/i.test(c.headline);
          const workHeadline = statusHeadline ? null : c.headline;
          const agentName = agentNames[c.skillSlug] || humanize(c.skillSlug) || 'Agent';
          const rowTitle = workHeadline || agentName;
          const flightLabel = c.freshness === 'stale' ? 'Last seen'
            : c.freshness === 'retained' ? 'Updating status'
            : c.runId && stoppingRunIds.has(c.runId) ? 'Stopping'
            : quietRun ? (c.liveness === 'unborn' ? 'Waiting for progress' : 'No recent progress reported')
            : s.chip;
          const inFlight = LIVE_IN_FLIGHT_STATUSES.has(c.status);
          const step = c.freshness === 'fresh' && c.currentStepIndex != null && c.totalSteps
            ? `Step ${Math.min(c.currentStepIndex || 1,c.totalSteps)} of ${c.totalSteps}${c.currentStepLabel ? ` · ${c.currentStepLabel}` : ''}` : null;
          const card = renderList ? (
            <WorkItemRow agentSlug={workHeadline?undefined:c.skillSlug} title={rowTitle}
              state={c.status === 'waiting_approval' || c.status === 'action_available' ? 'Needs approval'
                : hardStall ? 'Stalled'
                : c.status === 'needs_attention' || c.status === 'fallback_blocked' ? (c.attention?.blockerMessage ? 'Needs input' : 'Needs attention')
                : NOTIFY.has(c.status) ? 'Failed'
                : c.status === 'finished' ? 'Delivered' : c.status === 'built' ? 'Ready for review' : 'Running'}
              stateLabel={inFlight ? flightLabel : undefined}
              detail={<>{workHeadline && workHeadline !== agentName ? `${agentName} · ` : ''}{c.freshness !== 'fresh' ? freshnessNotice(c.freshness)
                : c.runId && stoppingRunIds.has(c.runId) ? 'Stopping…' : plainStatus}
                {step ? ` · ${step}` : ''}
                {c.freshness === 'fresh' && c.status === 'preparing_inputs' && c.bytesRead != null && c.totalBytes ? ` · ${Math.min(100,Math.floor(c.bytesRead / c.totalBytes * 100))}% verified` : ''}
                {c.status === 'running' && c.typicalMs ? ` · ${elapsedMs(c.since)>c.typicalMs*1.5?'Longer than usual · ':''}~${fmtDur(c.typicalMs)} typical` : ''}
                {c.status === 'resuming' && c.resumeStep != null ? ` · Resuming from step ${c.resumeStep}` : ''}
              </>}
              progress={c.freshness === 'fresh' && c.status === 'running' && c.currentStepIndex != null && c.totalSteps ? {value:Math.max(0,c.currentStepIndex-1),total:c.totalSteps} : undefined}
              when={c.finishedAt||c.since?<LocalTime iso={(c.finishedAt||c.since)!}/>:null}
              primary={href && <Link href={href} prefetch={false} className="btn-outline work-row-action">{c.status === 'waiting_approval' || c.status === 'action_available' ? 'Review approval' : NOTIFY.has(c.status) ? 'Check run' : !c.runId ? 'Agent runs' : c.status === 'finished' || c.status === 'built' ? 'Open run' : 'View progress'}</Link>}
              secondary={controls}/>
          ) : linkable ? (
            <Link href={href!} prefetch={compact ? false : undefined} className={`${cls} hover:border-ink-700 transition-colors`}>{body}</Link>
          ) : (
            <div className={cls}>{body}</div>
          );
          const recovery = (<>
              {showRetry && (
                <div className="mt-1.5 ml-7">
                  <Link
                    href={`/workflows/${encodeURIComponent(c.skillSlug!)}?tab=runs&retryRequest=${encodeURIComponent(c.requestId || '')}`}
                    className="inline-block text-secondary font-medium text-state-running hover:text-state-running px-2 py-1 rounded border border-sky-500/30"
                  >
                    Retry from agent
                  </Link>
                </div>
              )}
              {showPreparationRetry && (
                <div className="mt-1.5 ml-7">
                  <Link href={`/workflows/${encodeURIComponent(c.skillSlug)}`}
                    className="inline-block text-secondary font-medium text-state-running hover:text-state-running px-2 py-1 rounded border border-sky-500/30">
                    Select file and try again
                  </Link>
                </div>
              )}
              {showStuck && (
                <div className="mt-1.5 ml-7 rounded-md border border-amber-500/30 bg-amber-500/[0.07] px-3 py-2.5">
                  {/* A quiet heartbeat identifies no cause. Display a diagnosis
                      only when the run actually has one. */}
                  {c.status === 'needs_attention' ? (
                    <>
                      {/* SHOW what the Manager found, when it found something. The
                          previous pass stopped GUESSING a cause but still made the
                          user open the run to learn anything — the diagnosis existed
                          and simply wasn't carried. `attention` is null until the
                          Manager has diagnosed it, and that stays honestly unknown
                          rather than reverting to a guess. */}
                      {c.attention?.summary ? (
                        <>
                          <p className="text-reading font-medium text-state-needs ">
                            {c.attention.summary}
                          </p>
                          {c.attention.blockerMessage && (
                            <p className="mt-1 text-reading text-state-needs ">
                              Needs you: {c.attention.blockerMessage}
                            </p>
                          )}
                          {c.attention.nextAction && (
                            <p className="mt-1 text-reading text-ink-500 ">{c.attention.nextAction}</p>
                          )}
                        </>
                      ) : (
                        <p className="text-reading text-state-needs ">
                          This run stopped or needs attention. Open the run for its recorded status and recovery options.
                        </p>
                      )}
                      {c.runId && (
                        <Link
                          href={`/runs/${c.runId}`}
                          className="mt-2 inline-block rounded-md border border-amber-500/40 px-3 py-1.5 text-secondary font-medium text-state-needs hover:bg-amber-500/10 text-state-needs"
                        >
                          {c.attention?.summary ? 'Open the run' : 'See what it needs'}
                        </Link>
                      )}
                    </>
                  ) : (
                    <>
                      <p className="text-reading text-state-needs ">
                        Progress updates have been quiet. Check the run for its last recorded status.
                      </p>
                      {c.executor && (c.executorThreadId || (c.executor === 'claude' && c.claudeTaskId)) && <StuckRunButton
                        engine={c.executor}
                        threadId={c.executorThreadId}
                        workspace={c.executorWorkspace}
                        runId={c.runId}
                        claudeTaskId={c.claudeTaskId}
                        className="mt-2"
                      />}
                    </>
                  )}
                </div>
              )}
              {queuedWait && (
                <div className="mt-1.5 ml-7 rounded-md border border-sky-500/25 bg-sky-500/[0.06] px-3 py-2.5">
                  <p className="text-reading font-medium text-state-running ">
                    {queuedWait.headline}
                  </p>
                  {/* Only ever the backend's own declared block — never a guessed cause. */}
                  {queuedWait.block && (
                    <p className="mt-1 text-reading text-state-running ">
                      Blocked: {queuedWait.block}
                    </p>
                  )}
                  <p className="mt-1 text-reading text-ink-500 ">{queuedWait.detail}</p>
                </div>
              )}
          </>);
          const details = renderList ? (showRetry || showPreparationRetry || showStuck || queuedWait || c.failureReason || c.fallbackReason || statusHeadline
            ? <details className="work-row-details"><summary>Run details & recovery</summary>
                {statusHeadline && <p>{c.headline}</p>}
                {failureDetail && <p>{failureDetail}</p>}
                {c.fallbackReason && <p>{c.fallbackReason}{c.resumeStep != null ? ` · Resuming from step ${c.resumeStep}` : ''}</p>}
                {recovery}
              </details> : null) : recovery;
          const node = (
            // The continuity identity is both React's reconciliation key and a
            // DOM attribute. The attribute is not decoration: a React key is
            // invisible to a rendered test, so without it "this card belongs to
            // THIS request" is a claim no test can grade — and card identity is
            // exactly what the production defect got wrong.
            <div key={key} data-continuity-key={key}>
              {card}
              {details}
            </div>
          );
          return { key, href, title:rowTitle, agentName, flightLabel, step, runId:c.runId, at:c.finishedAt||c.since, status:c.status, freshness:c.freshness, needsYou:NOTIFY.has(c.status),
            orderAt:continuity.current.entries.get(key)?.firstRecordedAt??(Date.parse(c.since??'')||0),
            executing:c.freshness==='fresh'&&c.status==='running'&&c.liveness==='alive'&&!c.stuck&&!(c.runId&&stoppingRunIds.has(c.runId)),
            interrupted:c.freshness==='fresh'&&(c.status==='failed'||hardStall), actions:controls, details, node };
  });

  return (
    <section className={bare ? '' : 'mb-8'}>
      {/* `bare` (2026-07-24 Home redesign): nested inside <TodayFeed>, which owns
          the single "Today" heading. Home used to stack THREE headed sections
          (Alerts / Set up / Results) that each answered "what needs me?" with a
          different keying model — the page could even render its own "nothing
          needs you" all-clear while a section above it listed work. One heading,
          one answer. Standalone callers keep their own heading. */}
      {!bare && (
        <div className="flex items-baseline gap-2 mb-3">
          <h2 className="text-ui font-semibold text-ink-300 uppercase tracking-wide">{alertsOnly ? 'Alerts' : 'Active Agents'} ({list.length})</h2>
        </div>
      )}
      {renderList ? renderList(renderedRows, liveStatus, retryRead) : <div className="space-y-2">
        {renderedRows.map(row => row.node)}
      </div>}
      {!renderList && list.length > visibleLimit && (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="text-ui text-ink-500 hover:text-ink-300 mt-2"
        >
          {showAll ? 'Show less' : compact ? `More (${list.length - visibleLimit}) ↓` : `Load more (${list.length - 5})`}
        </button>
      )}

      <Modal
        open={!!confirmCancel}
        onClose={() => { if (!cancelBusy) setConfirmCancelKey(null); }}
        title={confirmHeld ? 'Checking on this run…'
          : isRunningCancel(confirmCancel) ? 'Stop this run?' : 'Cancel this run?'}
        maxWidth="max-w-sm"
      >
        {/* A DIALOG MUST NOT DESCRIBE A STATE IT IS NOT CONFIRMING. Both
            destructive paths refuse a held card — correctly — but the copy
            underneath fell through to "before an executor begins work" about a
            run that is executing, and offered an enabled red button that did
            nothing and said nothing. Say what is actually true, and disable the
            action rather than letting it silently no-op. */}
        {confirmHeld ? (
          <p className="text-reading text-ink-200 ">
            We&apos;ve lost sight of{' '}
            <span className="font-medium text-ink-50">{confirmCancel ? humanize(confirmCancel.skillSlug) : 'this run'}</span>{' '}
            for a moment and are re-checking its status. We won&apos;t stop a run whose
            current state we can&apos;t confirm — give it a few seconds and try again.
          </p>
        ) : isRunningCancel(confirmCancel) ? (
          <p className="text-reading text-ink-200 ">
            This will stop{' '}
            <span className="font-medium text-ink-50">{confirmCancel ? humanize(confirmCancel.skillSlug) : 'this run'}</span>{' '}
            while it&apos;s running — your Claude wraps up at its next step instead of finishing.
            Work already done (and any credits already spent) can&apos;t be undone. You can run it again anytime.
          </p>
        ) : (
          <p className="text-reading text-ink-200 ">
            This will cancel{' '}
            <span className="font-medium text-ink-50">{confirmCancel ? humanize(confirmCancel.skillSlug) : 'this run'}</span>{' '}
            before an executor begins work. If it was already claimed, this closes that claim without inventing a run. You can run it again anytime.
          </p>
        )}
        <div className="mt-5 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => setConfirmCancelKey(null)}
            disabled={cancelBusy}
            className="btn-outline text-ui px-4 py-2 disabled:opacity-50"
          >
            {confirmHeld ? 'Close' : 'Keep it'}
          </button>
          {!confirmHeld && (
            <button
              type="button"
              onClick={() => confirmCancel && doCancel(confirmCancel)}
              disabled={cancelBusy}
              className="text-ui px-4 py-2 rounded-lg bg-action-danger text-[var(--on-action-danger)] hover:bg-action-danger-hover font-medium disabled:opacity-50"
            >
              {cancelBusy ? (isRunningCancel(confirmCancel) ? 'Stopping…' : 'Cancelling…') : (isRunningCancel(confirmCancel) ? 'Stop run' : 'Cancel run')}
            </button>
          )}
        </div>
      </Modal>
    </section>
  );
}
