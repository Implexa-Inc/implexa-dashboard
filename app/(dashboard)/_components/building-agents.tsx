'use client';

/**
 * Live build status at the top of the authenticated dashboard. A build is a kind='build' run_request the drainer picks up; this
 * polls GET /api/v2/me/build-status and renders one card per build with its
 * REAL lifecycle.
 *
 * What this used to show, and why it was wrong (founder, 2026-08-06): three
 * phases, queued → building → built, where "building" was derived from a
 * `consumed_at` stamp nothing ever wrote for a build. So every build sat on
 * "Queued" and then jumped straight to "Built" — the user could not tell a
 * claimed request from an untouched one, a running worker from a dead queue, or
 * (worst) a real build from one the drain gave up on, since the give-up path
 * closes the request `done` and `done` was rendered as success.
 *
 * The phase now comes from the server's canonical derivation
 * (implexa-backend lib/run-request-lifecycle) — six states, never re-derived
 * here — and every card carries its `lifecycle[]` so a build that flashes
 * through claimed/running in two seconds still SHOWS that it did, on first
 * render and after a reload. Fast is not the same as never happened.
 */

import { useEffect, useRef, useState } from 'react';
import {retrySavedBuild} from '@/lib/plan-review';
import Link from 'next/link';
import { createClient } from '@/lib/supabase/client';
import { callBackend } from '@/lib/api';
import type {ShellNotification} from '@/lib/navigation';
import {useShellActivityPublisher} from './sidebar';

/** Canonical vocabulary. Mirrors the CHECK in migration 0160 — do not extend locally. */
type Phase = 'queued' | 'claimed' | 'starting' | 'running' | 'verifying' | 'built' | 'start_failed' | 'claim_expired' | 'failed' | 'cancelled';

type LifecycleEvent = {
  event: Phase;
  at: string | null;
  actor: string | null;
  executor: string | null;
  detail: string | null;
};

type Build = {
  id: string;
  phase: Phase;
  intent: string;
  queuedAt: string | null;
  claimedAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  failedAt: string | null;
  failureReason: string | null;
  worker: string | null;
  executor: string | null;
  attempt: number;
  canRetry?: boolean;
  retryOf?: string | null;
  lifecycle: LifecycleEvent[];
  workflowSlug: string | null;
};

const POLL_MS = 4000;

/** Terminal phases stop the spinner and stop the elapsed clock. */
const TERMINAL: ReadonlySet<Phase> = new Set(['built', 'start_failed', 'claim_expired', 'failed', 'cancelled']);

function rel(iso: string | null): string {
  if (!iso) return '';
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${s % 60}s`;
}

function clock(iso: string | null): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' });
  } catch {
    return '';
  }
}

const COPY: Record<Phase, { title: string; sub: string }> = {
  queued:    { title: 'Queued',       sub: 'Waiting for a worker to pick it up' },
  claimed:   { title: 'Picked Up',    sub: 'A worker claimed it and is starting' },
  starting:  { title: 'Starting executor', sub: 'Waiting for the local process to acknowledge startup' },
  running:   { title: 'Building',     sub: 'The worker is composing the steps' },
  verifying: { title: 'Verifying',    sub: 'The build finished; checking the saved agent' },
  built:     { title: 'Built',        sub: 'Your agent is ready' },
  failed:    { title: 'Failed',       sub: 'The build did not finish' },
  start_failed: { title: 'Start failed', sub: 'The selected executor could not start' },
  claim_expired: { title: 'Claim expired', sub: 'No process acknowledged this claim before its deadline' },
  cancelled: { title: 'Cancelled',    sub: 'This build was cancelled' },
};

/** Short label for a completed stage in the history strip. */
const STEP_LABEL: Record<Phase, string> = {
  queued: 'Queued',
  claimed: 'Picked up',
  starting: 'Starting',
  running: 'Running',
  verifying: 'Verifying',
  built: 'Built',
  failed: 'Failed',
  start_failed: 'Start failed',
  claim_expired: 'Claim expired',
  cancelled: 'Cancelled',
};

function phaseDot(phase: Phase): string {
  if (phase === 'built') return 'bg-emerald-500';
  if (phase === 'failed' || phase === 'start_failed') return 'bg-rose-500';
  if (phase === 'claim_expired') return 'bg-amber-500';
  if (phase === 'cancelled') return 'bg-ink-600';
  return 'bg-amber-500';
}

/**
 * The elapsed-time suffix for the CURRENT phase. Anchored on that phase's own
 * stamp so "Picked Up · 12s" means 12s since the claim, not since the ask —
 * a claim that has been sitting for 4 minutes without starting is exactly the
 * thing the old UI could not tell you.
 */
function anchorFor(b: Build): string | null {
  if (b.phase === 'running') return b.startedAt;
  if (b.phase === 'claimed') return b.claimedAt;
  if (b.phase === 'starting') return b.claimedAt;
  if (b.phase === 'queued') return b.queuedAt;
  return null;
}

export default function BuildingAgents({embedded = false, onUpdate}: {
  embedded?: boolean; onUpdate?: () => void;
} = {}) {
  const supabase = createClient();
  const publishActivity=useShellActivityPublisher();
  const [builds, setBuilds] = useState<Build[] | null>(null);
  // Distinguish "the queue is empty" from "we could not read it". Rendering an
  // unavailable read as an empty list is how a broken surface passes for a calm
  // one — the backend now 503s rather than returning [] for the same reason.
  const [unavailable, setUnavailable] = useState(false);
  // Cards the user cleared, keyed by request id.
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  // Cards whose lifecycle history is expanded.
  const [open, setOpen] = useState<Set<string>>(new Set());
  const retrying = useRef(new Set<string>());
  const [retryStatus,setRetryStatus] = useState<Record<string,string>>({});
  const update = useRef(onUpdate);
  update.current = onUpdate;
  async function retry(build: Build) {
    if (retrying.current.has(build.id)) return;
    retrying.current.add(build.id);
    setRetryStatus(prev=>({...prev,[build.id]:'Queuing retry…'}));
    try {
      await retrySavedBuild(build.id);
      setRetryStatus(prev=>({...prev,[build.id]:'Retry queued'}));
    } catch {
      setRetryStatus(prev=>({...prev,[build.id]:'Could not confirm the retry. Check build status.'}));
    } finally {retrying.current.delete(build.id);}
  }

  useEffect(() => {
    let alive = true;
    let loading = false;
    let interval = POLL_MS;
    let timer: ReturnType<typeof setTimeout>;
    let previousPhases: Map<string, Phase> | null = null;
    function refresh() {
      clearTimeout(timer);
      if (!document.hidden) void load();
    }
    async function load() {
      if (loading) return;
      loading = true;
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const res = await callBackend('/api/v2/me/build-status', { jwt: session?.access_token });
        if (!alive) return;
        if (res && res.ok === false) { setUnavailable(true); return; }
        if (!Array.isArray(res?.builds)) { setUnavailable(true); return; }
        const nextBuilds: Build[] = res.builds;
        if (previousPhases && nextBuilds.some(build => TERMINAL.has(build.phase)
          && previousPhases?.get(build.id) !== build.phase)) update.current?.();
        previousPhases = new Map(nextBuilds.map(build => [build.id, build.phase]));
        setUnavailable(false);
        setBuilds(nextBuilds);
        interval = res.builds.some((b:Build)=>!TERMINAL.has(b.phase)) ? POLL_MS : 30000;
      } catch {
        // Keep the last known list rather than blanking it — a single failed
        // poll must not make in-flight builds appear to vanish.
        if (alive) setUnavailable(true);
      } finally {
        loading = false;
        if(alive && !document.hidden) timer = setTimeout(load,interval);
      }
    }
    load();
    window.addEventListener('agent-build-changed',refresh);
    document.addEventListener('visibilitychange',refresh);
    return () => {
      alive=false;clearTimeout(timer);
      document.removeEventListener('visibilitychange',refresh);
      window.removeEventListener('agent-build-changed',refresh);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(()=>{
    if(!builds)return;
    const recent=builds.filter(build=>!dismissed.has(build.id));
    const rows=recent.flatMap((build):ShellNotification[]=>{
      const phase=build.phase==='built'?'delivered':build.canRetry?'needs'
        :build.phase==='queued'?'queued':TERMINAL.has(build.phase)?null:'running';
      if(!phase)return [];
      const href=phase==='delivered'&&build.workflowSlug ? `/workflows/${encodeURIComponent(build.workflowSlug)}`
        : `/create#build-${encodeURIComponent(build.id)}`;
      const name=typeof build.intent==='string'&&build.intent.startsWith('Proposed agent name: ')
        ? build.intent.split('\n')[0].slice('Proposed agent name: '.length,135).trim() : '';
      return [{id:`build:${build.id}`,section:phase==='needs'?'needs':'activity',
        label:`${name||'Agent build'} · ${phase==='needs'?'Needs attention':phase==='queued'?'Queued':phase==='running'?'Building':'Ready'}`,phase,href}];
    });
    publishActivity?.('build',rows);
  },[builds,dismissed,publishActivity]);

  if (unavailable && !builds?.length) {
    return (
      <section className="mt-3">
        <div className="rounded-lg border border-ink-800 bg-ink-950/40 px-4 py-3 text-secondary text-ink-500">
          Couldn’t load build status. Retrying…
        </div>
      </section>
    );
  }
  if (!builds) return null;
  const retried=new Set(builds.map(b=>b.retryOf).filter(Boolean));
  const list = builds.filter(b=>!dismissed.has(b.id)&&!retried.has(b.id));
  if (list.length === 0) return null;

  return (
    <section aria-label="Agent builds" className={embedded ? 'tukido-chat-builds space-y-2' : 'mx-4 mt-3 space-y-2 lg:mx-10'}>
      {unavailable&&<p role="status">Build status is unavailable. Showing the last update.</p>}
      {list.map((b) => {
        const c = COPY[b.phase] || COPY.queued;
        const done = TERMINAL.has(b.phase);
        const anchor = anchorFor(b);
        // The history strip is the point: even a two-second build must be able
        // to show that it was queued, claimed, ran, and finished.
        const history = (b.lifecycle || []).filter((e) => e.at);
        const expanded = open.has(b.id);
        return (
          <div
            key={b.id}
            id={`build-${encodeURIComponent(b.id)}`}
            className="rounded-lg border border-ink-800 bg-ink-950/40 px-4 py-3"
          >
            <div className={embedded ? 'flex flex-wrap items-center gap-3' : 'flex items-center gap-3'}>
              {b.phase === 'built' ? (
                <span className="h-3.5 w-3.5 shrink-0 rounded-full bg-emerald-500 flex items-center justify-center text-secondary text-ink-950" aria-hidden="true">✓</span>
              ) : (b.phase === 'failed' || b.phase === 'start_failed') ? (
                <span className="h-3.5 w-3.5 shrink-0 rounded-full bg-rose-500 flex items-center justify-center text-secondary text-ink-950" aria-hidden="true">!</span>
              ) : b.phase === 'cancelled' ? (
                <span className="h-3.5 w-3.5 shrink-0 rounded-full bg-ink-600" aria-hidden="true" />
              ) : (
                <span className="h-3.5 w-3.5 shrink-0 rounded-full border-2 border-amber-500/30 border-t-amber-500 animate-spin" aria-hidden="true" />
              )}
              <div className="min-w-0 flex-1">
                <div className="text-secondary text-ink-100 truncate">
                  {c.title}{b.intent ? <span className="text-ink-400 font-normal">: {b.intent.startsWith('Proposed agent name: ')?b.intent.split('\n')[0].slice('Proposed agent name: '.length):b.intent}</span> : ''}
                </div>
                <div className="text-secondary text-ink-500">
                  {/* A failure states its reason. "Failed" with no actionable
                      next step is barely better than the false "Built" it
                      replaces. */}
                  {(b.phase === 'failed' || b.phase === 'start_failed' || b.phase === 'claim_expired') ? (b.failureReason || c.sub) : c.sub}
                  {anchor ? ` · ${rel(anchor)}` : ''}
                  {/* Name the worker once one exists, so "Picked Up" is a claim
                      the user can check rather than one they have to trust. */}
                  {b.executor && b.phase !== 'queued' ? ` · ${b.executor}` : ''}
                  {b.attempt > 1 ? ` · attempt ${b.attempt}` : ''}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {b.canRetry&&<button type="button" className="btn-outline" disabled={retryStatus[b.id]==='Queuing retry…'||retryStatus[b.id]==='Retry queued'} onClick={()=>void retry(b)}>Retry build</button>}
                {history.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setOpen((p) => {
                      const n = new Set(p);
                      if (n.has(b.id)) n.delete(b.id); else n.add(b.id);
                      return n;
                    })}
                    aria-expanded={expanded}
                    className="text-ui text-ink-500 hover:text-ink-200 px-1"
                  >
                    {expanded ? 'Hide steps' : 'Steps'}
                  </button>
                ) : null}
                {b.phase === 'built' ? (
                  <Link href={b.workflowSlug ? `/workflows/${encodeURIComponent(b.workflowSlug)}` : '/workflows'} className="btn-success text-secondary px-3 py-1.5">
                    {b.workflowSlug ? 'Review agent' : 'See your agents'}
                  </Link>
                ) : null}
                {done ? (
                  <button
                    type="button"
                    onClick={() => setDismissed((p) => new Set(p).add(b.id))}
                    aria-label="Dismiss"
                    className="text-ink-500 hover:text-ink-200 text-ui leading-none px-1"
                  >
                    ✕
                  </button>
                ) : null}
              </div>
            </div>

            {retryStatus[b.id]&&<p role="status" className="text-secondary">{retryStatus[b.id]}</p>}
            {expanded && history.length > 0 ? (
              <ol className="mt-3 border-t border-ink-800/70 pt-2 space-y-1">
                {history.map((e, i) => (
                  <li key={`${e.event}-${e.at}-${i}`} className="flex items-baseline gap-2 text-secondary">
                    <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${phaseDot(e.event)}`} aria-hidden="true" />
                    <span className="text-ink-300 w-20 shrink-0">{STEP_LABEL[e.event] || e.event}</span>
                    <span className="text-ink-500 tabular-nums">{clock(e.at)}</span>
                    {e.detail ? <span className="text-ink-500 truncate">— {e.detail}</span> : null}
                  </li>
                ))}
              </ol>
            ) : null}
          </div>
        );
      })}
    </section>
  );
}
