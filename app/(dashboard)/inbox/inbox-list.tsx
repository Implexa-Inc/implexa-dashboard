'use client';

// My runs and scheduled history share the full Work result and its approval checks.
import { useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import Modal from '../_components/modal';
import { RunStateBadge } from '../_components/run-state-badge';
import { RunVerificationBadge, type VerificationStatus } from '../_components/run-verification-badge';
import { categorizeAgent } from '@/lib/agent-category';
import type { RunStateInfo, RunStep } from '@/lib/run-state';
import type { Recommendation } from '../_components/next-agent-cards';
import RunFeedback, { type FeedbackQuestion } from '../_components/run-feedback';
// Re-exported so existing importers (lib/inbox.ts) keep their import path; the
// canonical definition now lives in the shared <RunFeedback> component.
export type { FeedbackQuestion };

export type InboxItem = {
  id:              string;
  slug:            string;
  source:          string;
  name:            string;
  why:             string | null;
  output_markdown: string | null;
  ran_at:          string;
  pending:         boolean;
  /** Canonical checklist, used to distinguish a held continuation from a final draft. */
  stepsState:       RunStep[] | null;
  /** Persisted server contract for a held run; absent only on legacy rows. */
  holdKind:         'approval_before_action' | 'review_delivered_result' | 'needs_input' | null;
  state:           RunStateInfo;
  /** Completion Controller verdict (0102): did the run produce its deliverable? */
  verification:    VerificationStatus;
  /** The run's own feedback questions about this output (improvement loop). */
  feedbackQuestions: FeedbackQuestion[] | null;
  feedbackAnswers:   Record<string, string> | null;
  feedbackAt:        string | null;
  /** Next-agent recommendations carried on this run's output (rec engine v1). */
  recommendations:   Recommendation[] | null;
  judgment: {
    id: string;
    verdict: 'pass' | 'repair' | 'blocked' | 'uncertain';
    summary: string | null;
    next_action: string | null;
  } | null;
};

// Traffic-light status so Results reads as a clear-it-to-zero todo list:
//   red    = the run needs action (failed / stalled / permission-blocked).
//   amber  = the run wants a DECISION (held for your review / approval).
//   green  = delivered + done. A successful run is Done by DEFAULT, even with no
//            feedback given. Feedback is an OPTIONAL "Rate it" affordance that
//            never turns a row amber or inflates the "needs you" count (audit #9:
//            don't train users to ignore the surface meant to flag real failures).
type Light = 'red' | 'amber' | 'green';
function lightOf(it: InboxItem): Light {
  if (it.state.attention) return 'red';
  if (it.pending) return 'amber';
  return 'green';
}
const LIGHT_DOT: Record<Light, string> = {
  red:   'bg-rose-500',
  amber: 'bg-amber-400',
  green: 'bg-emerald-500',
};
// The label next to the dot, so the colour isn't a guessing game (founder:
// "just a yellow dot is not intuitive — say Give Feedback").
const LIGHT_LABEL: Record<Light, string> = {
  red:   'Take action',
  amber: 'Review',
  green: 'Done',
};
const LIGHT_TEXT: Record<Light, string> = {
  red:   'text-state-fail',
  amber: 'text-state-needs',
  green: 'text-ink-500',
};

const runHref = (id: string) => `/runs/${encodeURIComponent(id)}`;

// Calendar-day grouping (in the viewer's local tz), so Results reads as a
// journal: "what did my agents do today / yesterday / Monday".
function dayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}
function dayLabel(iso: string): string {
  const d = new Date(iso);
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(new Date()) - start(d)) / 86400000);
  const date = d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  if (diff === 0) return `Today · ${date}`;
  if (diff === 1) return `Yesterday · ${date}`;
  return date;
}
function timeOf(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

// First readable line of a markdown deliverable, for the compact card. Strips
// heading/emphasis/link syntax; never tries to be a full renderer.
function snippet(md: string | null): string | null {
  if (!md) return null;
  const line = md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_`>]+/g, '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)[0] || '';
  if (!line) return null;
  return line.length > 180 ? `${line.slice(0, 177).trimEnd()}…` : line;
}

export default function InboxList({
  initialItems,
  heading = 'Inbox',
}: {
  initialItems: InboxItem[];
  /** Section header label (with a live count). Pass null to hide it — e.g. the
   *  agent page's Runs tab is already labeled, so a header there is noise. */
  heading?: string | null;
}) {
  const [items, setItems] = useState<InboxItem[]>(initialItems);
  const [feedbackId, setFeedbackId] = useState<string | null>(null);
  // When an agent ran multiple times in a day, the rows collapse into one and
  // "Ran N times" opens this run-picker to choose which output to view.
  const [pickerRuns, setPickerRuns] = useState<{ name: string; runs: InboxItem[] } | null>(null);
  // A run is "answered" once it has stored feedback (the optimistic submit below
  // stamps feedbackAt locally). Drives the row's optional "Rate" chip.
  const isAnswered = useCallback((it: InboxItem) => !!it.feedbackAt, []);

  // <RunFeedback> owns the form + the POST; this optimistically flips the row so
  // the "Rate" chip drops and a re-open shows the thank-you state.
  const markAnswered = useCallback((id: string) => {
    setItems((list) => list.map((x) => (x.id === id ? { ...x, feedbackAt: new Date().toISOString() } : x)));
  }, []);

  const feedbackItem = useMemo(() => items.find((it) => it.id === feedbackId) || null, [items, feedbackId]);

  // Only permission fixes and optional ratings have their own actions.
  function renderAction(it: InboxItem) {
    const light = lightOf(it);
    const dot = <span className={`inline-block size-2 rounded-full ${LIGHT_DOT[light]}`} aria-hidden />;
    const base = 'inline-flex items-center gap-1.5 text-secondary font-medium px-2.5 py-1.5 rounded-md border transition-colors';
    if (light === 'red') {
      if (it.state.permissionBlocked) {
        return (
          <Link
            href={`/workflows/${encodeURIComponent(it.slug)}/activate`}
            className={`${base} border-rose-500/40 text-state-fail hover:bg-rose-500/10`}
          >
            {dot} Fix
          </Link>
        );
      }
      return (
        <Link
          href={runHref(it.id)}
          prefetch={false}
          className={`${base} border-rose-500/40 text-state-fail hover:bg-rose-500/10`}
        >
          {dot} View
        </Link>
      );
    }
    if (light === 'amber') {
      // Held for the user's review/approval , a real decision.
      return (
        <Link
          href={runHref(it.id)}
          prefetch={false}
          className={`${base} border-amber-500/40 text-state-needs hover:bg-amber-500/10`}
        >
          {dot} Review
        </Link>
      );
    }
    // green = delivered + done. "View" is primary; "Rate" is an optional,
    // uncounted affordance (only while not yet rated and there's output to rate).
    return (
      <div className="inline-flex items-center gap-2">
        {it.output_markdown && !isAnswered(it) && (
          <button
            type="button"
            onClick={() => setFeedbackId(it.id)}
            className="text-ui text-ink-500 hover:text-ink-200"
          >
            Rate
          </button>
        )}
        <Link
          href={runHref(it.id)}
          prefetch={false}
          className={`${base} border-ink-700 text-ink-400 hover:text-ink-100 hover:border-ink-500`}
        >
          {dot} View
        </Link>
      </div>
    );
  }

  // Worst light across a set of runs (red beats amber beats green), for a
  // collapsed multi-run group's status.
  function worstLight(group: InboxItem[]): Light {
    if (group.some((i) => i.state.attention)) return 'red';
    if (group.some((i) => i.pending)) return 'amber';
    return 'green';
  }

  // One agent's single run (the normal row): body opens the output, chip does
  // the focused next-action.
  function renderSingle(item: InboxItem) {
    const line = snippet(item.output_markdown);
    const cat = categorizeAgent([item.name, item.why]);
    const scheduled = item.source === 'scheduled';
    return (
      <li key={item.id}>
        <div className="card hover:border-ink-600 transition-colors">
          <div className="flex items-start justify-between gap-3">
            <Link
              href={runHref(item.id)}
              prefetch={false}
              className="min-w-0 flex-1 text-left cursor-pointer"
            >
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-micro text-ink-500 tabular-nums">{timeOf(item.ran_at)}</span>
                <h3 className="text-ui font-medium text-ink-50 truncate">
                  <span aria-hidden className="mr-1">{cat.emoji}</span>{item.name}
                </h3>
                <span className="text-secondary uppercase tracking-wide text-ink-500">{scheduled ? 'scheduled' : 'manual'}</span>
              </div>
              {line ? (
                <p className="text-reading text-ink-400 mt-1 line-clamp-2">{line}</p>
              ) : item.why ? (
                <p className="text-reading text-ink-400 mt-1 line-clamp-2">{item.why}</p>
              ) : null}
            </Link>
            <div className="flex items-center gap-2 flex-none mt-0.5">
              {renderAction(item)}
              {item.state.attention && <RunStateBadge info={item.state} size="xs" />}
              <RunVerificationBadge status={item.verification} size="xs" />
            </div>
          </div>
        </div>
      </li>
    );
  }

  // Several runs of the SAME agent in one day collapse into one row: name +
  // "Ran N times" + the worst status; clicking opens a picker to choose a run.
  function renderGroup(group: InboxItem[]) {
    const latest = group[0]; // items are newest-first
    const cat = categorizeAgent([latest.name, latest.why]);
    const light = worstLight(group);
    const line = snippet(latest.output_markdown);
    const needN = group.filter((i) => lightOf(i) !== 'green').length;
    return (
      <li key={`grp-${latest.slug}`}>
        <button
          type="button"
          onClick={() => setPickerRuns({ name: latest.name, runs: group })}
          className="card w-full text-left hover:border-ink-600 transition-colors cursor-pointer"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-ui font-medium text-ink-50 truncate">
                  <span aria-hidden className="mr-1">{cat.emoji}</span>{latest.name}
                </h3>
                <span className="text-secondary font-medium px-1.5 py-0.5 rounded-full bg-ink-800 text-ink-300">
                  Ran {group.length} times today
                </span>
                {needN > 0 && (
                  <span className="text-secondary text-state-needs">{needN} need you</span>
                )}
              </div>
              {line && <p className="text-reading text-ink-400 mt-1 line-clamp-1">latest: {line}</p>}
            </div>
            <span className={`inline-flex items-center gap-1.5 text-secondary font-medium px-2.5 py-1.5 rounded-md border border-ink-700 text-ink-400 flex-none mt-0.5`}>
              <span className={`inline-block size-2 rounded-full ${LIGHT_DOT[light]}`} aria-hidden />
              View {group.length} →
            </span>
          </div>
        </button>
      </li>
    );
  }

  // Group items (already newest-first) by calendar day, with a per-day summary.
  const days = useMemo(() => {
    const out: { key: string; label: string; items: InboxItem[] }[] = [];
    for (const it of items) {
      const k = dayKey(it.ran_at);
      const last = out[out.length - 1];
      if (last && last.key === k) last.items.push(it);
      else out.push({ key: k, label: dayLabel(it.ran_at), items: [it] });
    }
    return out;
  }, [items]);

  const needYou = items.filter((it) => lightOf(it) !== 'green').length;

  return (
    <>
      {/* Section header: a clear label + live count. */}
      {heading !== null && (
        <div className="mb-5 flex items-baseline gap-2">
          <h2 className="text-ui font-semibold text-ink-300 uppercase tracking-wide">{heading} ({items.length})</h2>
          {needYou > 0 && (
            <span className="text-secondary text-state-needs">{needYou} need you</span>
          )}
        </div>
      )}

      <div className="space-y-8">
        {days.map((day) => {
          const delivered = day.items.filter((i) => i.output_markdown).length;
          const needYouDay = day.items.filter((i) => lightOf(i) !== 'green').length;
          return (
            <section key={day.key}>
              <div className="sticky top-0 z-10 -mx-1 px-1 py-2 bg-ink-950/85 backdrop-blur-sm flex items-baseline justify-between gap-3">
                <h2 className="text-ui font-semibold text-ink-200">{day.label}</h2>
                <span className="text-secondary text-ink-500">
                  {day.items.length} run{day.items.length === 1 ? '' : 's'} · {delivered} delivered
                  {needYouDay > 0 && <span className="text-state-needs"> · {needYouDay} need you</span>}
                </span>
              </div>
              <ul className="space-y-2 mt-2">
                {(() => {
                  // Collapse same-agent runs within the day into one group
                  // (newest-first order preserved). 1 run -> normal row; many ->
                  // a "Ran N times" row that opens a run-picker.
                  const groups: InboxItem[][] = [];
                  const idx = new Map<string, number>();
                  for (const it of day.items) {
                    const at = idx.get(it.slug);
                    if (at !== undefined) groups[at].push(it);
                    else { idx.set(it.slug, groups.length); groups.push([it]); }
                  }
                  return groups.map((g) => (g.length === 1 ? renderSingle(g[0]) : renderGroup(g)));
                })()}
              </ul>
            </section>
          );
        })}
      </div>

      <Modal
        open={!!feedbackItem}
        onClose={() => setFeedbackId(null)}
        title="How did this run do?"
        maxWidth="max-w-xl"
        subtitle={
          <span className="text-secondary text-ink-500">
            <span className="text-ink-300">{feedbackItem?.name}</span>
            {' · your answers ride into its next run'}
          </span>
        }
      >
        {feedbackItem && (
          <RunFeedback
            runId={feedbackItem.id}
            feedbackQuestions={feedbackItem.feedbackQuestions}
            feedbackAnswers={feedbackItem.feedbackAnswers}
            feedbackAt={feedbackItem.feedbackAt}
            onSubmitted={() => markAnswered(feedbackItem.id)}
          />
        )}
      </Modal>

      {/* Choose a specific run before navigating to Work. */}
      <Modal
        open={!!pickerRuns}
        onClose={() => setPickerRuns(null)}
        title={pickerRuns ? pickerRuns.name : 'Runs'}
        maxWidth="max-w-xl"
        subtitle={pickerRuns ? <span className="text-secondary text-ink-500">{pickerRuns.runs.length} runs. Pick one to view its output.</span> : undefined}
      >
        <ul className="space-y-2">
          {pickerRuns?.runs.map((it) => {
            const line = snippet(it.output_markdown);
            return (
              <li key={it.id}>
                <Link
                  href={runHref(it.id)}
                  prefetch={false}
                  className="block w-full text-left rounded-lg border border-ink-800 bg-ink-950/40 hover:border-ink-600 transition-colors p-3"
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-micro text-ink-100 tabular-nums">{timeOf(it.ran_at)}</span>
                    <div className="flex items-center gap-1.5">
                      <RunStateBadge info={it.state} size="xs" />
                      <RunVerificationBadge status={it.verification} size="xs" />
                    </div>
                  </div>
                  {line && <p className="text-secondary text-ink-400 mt-1 line-clamp-1">{line}</p>}
                </Link>
              </li>
            );
          })}
        </ul>
      </Modal>
    </>
  );
}
