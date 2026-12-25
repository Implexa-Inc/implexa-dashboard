'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { callBackend } from '@/lib/api';
import { ProductionReviewRefusal } from '@/lib/outcome-production';

export function productionStartMessage(error: unknown, fallback: string) {
  if (!(error instanceof ProductionReviewRefusal)) return fallback;
  return <>{error.message}{error.setupHref && <> <a className="underline" href={error.setupHref}>Open agent Setup</a></>}</>;
}

type Preference = 'automatic' | 'off';

// Accept historical responses during rollout. Only a confirmed opt-out
// needs an action. An unreadable policy cannot establish consent.
function readMode(result: { ok?: boolean; unavailable?: boolean; mode?: string; updatedAt?: string | null } | null): Preference | null {
  if (result?.ok !== true || result.unavailable) return null;
  if (result.mode === 'off') {
    if (result.updatedAt === null) return 'automatic';
    return result.updatedAt && Number.isFinite(Date.parse(result.updatedAt)) ? 'off' : null;
  }
  return ['automatic', 'observe', 'every_run'].includes(result.mode || '') ? 'automatic' : null;
}

type Props = { slug: string; compact?: boolean };

export function ImplexaJudgePolicy(props: Props) {
  return <RepairPreference key={props.slug} {...props} />;
}

function RepairPreference({ slug, compact = false }: Props) {
  const router = useRouter();
  const [mode, setMode] = useState<Preference | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [read, setRead] = useState(0);
  const path = `/api/v2/agents/${encodeURIComponent(slug)}/judge-policy`;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data: { session } } = await createClient().auth.getSession();
        const result = await callBackend(path, { jwt: session?.access_token });
        if (!cancelled) setMode(readMode(result));
      } catch {
        if (!cancelled) setMode(null);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [path, read]);

  async function enableReview() {
    setSaving(true);
    try {
      const { data: { session } } = await createClient().auth.getSession();
      const result = await callBackend(path, {
        jwt: session?.access_token, method: 'POST', body: { mode: 'automatic' },
      });
      setMode(readMode(result) === 'automatic' ? 'automatic' : null);
    } catch {
      // A lost response may follow a successful write. Read back before
      // offering another change, and refresh the summary in the agent header.
      setMode(null);
    } finally {
      setSaving(false);
      router.refresh();
    }
  }

  return (
    <section className={compact ? 'rounded-lg border border-ink-800 bg-ink-900/30 px-3 py-3' : 'card max-w-2xl'} aria-label="Quality review">
      <h2 className={`${compact ? 'text-ui' : 'text-base'} font-semibold text-ink-50`}>Quality review</h2>
      <p className="text-secondary text-ink-400 mt-1 leading-relaxed">
        {mode === 'off' ? 'You previously turned off automatic review. Some versions still require grading. Turning review on lets the agent correct and recheck supported drafts using your subscription.'
          : mode === null ? 'Tukido Judge uses your connected subscription for a separate review of finished work.'
          : 'Tukido Judge automatically reviews finished work in a separate AI session using your connected subscription.'}
      </p>
      <details className="mt-2 text-secondary text-ink-500">
        <summary>How reviews work</summary>
        <p className="text-reading text-ink-400 mt-1 max-w-xl">
          Judge checks the result against your brief and feedback. While a draft is open, the agent can fix specific issues locally and submit the changes for another check. Text drafts get up to two repair passes. Other checks depend on the output.
        </p>
        <p className="text-reading text-ink-400 mt-1.5">
          Corrections use existing assets. Judge won’t start another paid run. Missing inputs, new permissions, approvals, and consequential actions come back to you. Review remaining issues in Work.
        </p>
        <p className="text-reading text-ink-400 mt-1.5">
          Your connected model can receive text you entered for this run and the contents of small text, Markdown, CSV, TSV and JSON results. Judge treats “about 100 words” as guidance. It checks a firm limit when you ask for one.
        </p>
        <p className="text-reading text-ink-500 mt-1.5">
          When both are available, Claude reviews Codex, or Codex reviews Claude. Otherwise, Tukido starts a new session on the same engine. Reviews and repairs use your own subscriptions.
        </p>
      </details>
      {loading ? <p role="status" className="mt-3 text-secondary text-ink-400">Checking review settings…</p>
        : mode === null ? <div role="status" className="mt-3 text-secondary text-state-needs">
          Couldn’t confirm your review and repair settings.{' '}
          <button type="button" className="underline" onClick={() => { setLoading(true); setRead(n => n + 1); }}>Check again</button>
        </div> : mode === 'off' ? (
          <button type="button" className="btn-outline mt-3" disabled={saving} onClick={enableReview}>
            {saving ? 'Saving…' : 'Turn on automatic review'}
          </button>
        ) : null}
    </section>
  );
}
