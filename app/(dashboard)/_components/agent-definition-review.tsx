'use client';

import { useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { callBackend } from '@/lib/api';
import type { AgentRevisionContract } from '../../../lib/workflow-catalog';
import Modal from './modal';

/** Read-only entry to definition review. This is not a Check invocation. */
export default function AgentDefinitionReview({ slug, definition, versionSource, updateAvailable, revisePending, statusUnavailable }: {
  slug?: string;
  definition: AgentRevisionContract | null;
  versionSource: 'live' | 'installed' | null;
  updateAvailable: boolean;
  revisePending: boolean;
  statusUnavailable: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [reviewMap, setReviewMap] = useState<{stages: Array<{order: number; learning: unknown;
    executionPolicyStatus: string; outputs: Array<{name: string; review: {kind: string; availability: string}}>}>} | null>(null);
  const [reviewStatus, setReviewStatus] = useState('Runtime review availability has not been checked.');
  async function refreshReviewMap() {
    if (!slug || !definition) return;
    try {
      const {data: {session}} = await createClient().auth.getSession();
      if (!session?.access_token) throw new Error('Sign in before reading the review map.');
      const data = await callBackend(`/api/v2/agents/${encodeURIComponent(slug)}/hardening`, {jwt: session.access_token});
        if (!data.ok || data.activeVersion?.id !== definition.workflow_version_id) {
          setReviewMap(null); setReviewStatus('Current version review map unavailable. Reload before using it.'); return;
        }
        setReviewMap(data.executionReviewMap || null);
        setReviewStatus(data.reviewReadiness?.error || (data.reviewReadiness?.required
          ? 'This version grades the finished result automatically in a separate review session.'
          : 'Optional quality review follows this agent’s settings.'));
    } catch { setReviewStatus('Runtime review availability could not be read.'); }
  }
  return <>
    <button type="button" className="text-ui underline underline-offset-2 text-ink-400 hover:text-ink-200" onClick={() => setOpen(true)}>
      Review definition
    </button>
    <Modal open={open} onClose={() => setOpen(false)} title="Agent definition" maxWidth="max-w-3xl">
      <div className="space-y-4 text-secondary text-ink-200">
        <p className="text-reading">Read-only snapshot from the authenticated agent page. Reload the page to refresh it. Opening this screen does not check, edit or run the agent.</p>
        {statusUnavailable && <p role="status">Edit status is unavailable. This snapshot cannot establish whether a revision is in progress.</p>}
        {revisePending && <p role="status">An edit is pending. The displayed version may be superseded when it lands.</p>}
        {!definition ? <p role="status">The exact versioned definition is unavailable. Display summaries are not a substitute.</p> : <>
          <div className="rounded border border-ink-700 p-3 space-y-2">
            <p>{versionSource === 'live' ? 'Live version at page load' : versionSource === 'installed' ? 'Installed version — not necessarily the latest published definition' : 'Version source unknown — currentness not established'}</p>
            <p className="break-all font-mono text-secondary">Base version: {definition.workflow_version_id}</p>
            {updateAvailable && <p>A newer version is available. This snapshot must not be treated as the current edit base.</p>}
          </div>
          <section aria-label="Learning and review map" className="rounded border border-ink-700 p-3 space-y-2">
            <h3 className="font-medium">Learning and review map</h3>
            {slug && <button type="button" className="btn-secondary text-ui" onClick={refreshReviewMap}>Read runtime review map</button>}
            <p className="text-secondary text-ink-400">{reviewStatus}</p>
            {reviewMap?.stages.map(stage => <details key={stage.order}>
              <summary>Stage {stage.order}: {stage.learning ? 'learning policy declared' : 'no learning policy declared'}</summary>
              {stage.outputs.map((output, i) => <p key={i} className="text-secondary mt-1">{output.name}: {output.review.kind} — {output.review.availability}</p>)}
              {!!stage.learning && <pre className="text-reading whitespace-pre-wrap break-words">{JSON.stringify(stage.learning, null, 2)}</pre>}
            </details>)}
          </section>
          {definition.steps.map((step) => <details key={step.order} className="rounded border border-ink-700 p-3">
            <summary className="cursor-pointer">Stage {step.order}</summary>
            <pre className="mt-3 whitespace-pre-wrap break-words text-reading">{step.label}</pre>
            <details className="mt-3"><summary className="cursor-pointer">Exact stage contract (including inputs and outputs)</summary>
              <pre className="mt-2 whitespace-pre-wrap break-words text-reading">{JSON.stringify(step, null, 2)}</pre>
            </details>
          </details>)}
          <details className="rounded border border-ink-700 p-3"><summary className="cursor-pointer">Full versioned definition</summary>
            <pre className="mt-3 whitespace-pre-wrap break-words text-reading">{JSON.stringify(definition, null, 2)}</pre>
          </details>
        </>}
        <section className="rounded border border-amber-500/30 p-3 space-y-2" aria-label="Check availability">
          <h3 className="font-medium">Read-only definition Check</h3>
          <p className="text-reading">Saved reports may be loaded below. No saved report does not mean no issues were found. Operator attestations are not system-verified independent reviews.</p>
          <p>Definition review is not execution verification.</p>
        </section>
        {slug && definition && <DefinitionCheckAction key={`${slug}:${definition.workflow_version_id}`} slug={slug} baseVersionId={definition.workflow_version_id} blocked={revisePending || statusUnavailable || updateAvailable || (versionSource !== 'live' && versionSource !== 'installed')} />}
        {slug && definition && <SavedDefinitionFindings key={`${slug}:${definition.workflow_version_id}:${revisePending}:${statusUnavailable}:${updateAvailable}`} slug={slug} baseVersionId={definition.workflow_version_id} previewBlocked={revisePending || statusUnavailable || updateAvailable || !['live', 'installed'].includes(versionSource || '')} />}
      </div>
    </Modal>
  </>;
}

export function DefinitionCheckAction({ slug, baseVersionId, blocked }: { slug: string; baseVersionId: string; blocked: boolean }) {
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [request, setRequest] = useState<{ requestId: string; state: string } | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const [message, setMessage] = useState('Check availability before requesting a report. Your updated Desktop must be online.');
  const storageKey = `definition-check:${slug}:${baseVersionId}`;
  const endpoint = `/api/agents/definition-review?action=check&slug=${encodeURIComponent(slug)}&baseVersionId=${encodeURIComponent(baseVersionId)}`;
  async function refresh() {
    setBusy(true);
    try {
      const retained = sessionStorage.getItem(storageKey);
      const response = await fetch(`${endpoint}${retained ? `&requestId=${encodeURIComponent(retained)}` : ''}`, { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error();
      // Installed is a source label, not proof of staleness. The owner-scoped
      // status read establishes exact-version currentness; enqueue rechecks it.
      setReady(data.requestBusReady === true && data.historical === false);
      setRequest(data.request);
      // A missing row after a lost reply is not proof that enqueue cannot still
      // arrive. An explicit resubmission reuses the retained UUID, never a new one.
      setUncertain(!!retained && !data.request);
      setMessage(data.request ? `Check ${data.request.state}. ${data.request.state === 'done' ? 'Load saved Check reports below; findings remain unreviewed.' : 'Refresh to read progress; this does not restart the Check.'}`
        : retained ? 'No confirmed request yet. Resubmit the same request identity or refresh; no automatic retry.'
        : data.historical === true ? 'This definition is no longer current. Reload the agent page.'
        : data.historical !== false ? 'Definition currentness is unavailable. No new request was sent.'
        : data.requestBusReady ? 'Ready to request a read-only report. No agent run or edit will be started.' : 'Check is unavailable until the backend update is installed.');
    } catch { setReady(false); setMessage('Check status unavailable. No new request was sent.'); }
    finally { setBusy(false); }
  }
  async function enqueue() {
    setBusy(true);
    try {
      const retained = sessionStorage.getItem(storageKey);
      const terminal = request && ['done','cancelled','failed'].includes(request.state);
      const requestId = terminal ? crypto.randomUUID() : retained || crypto.randomUUID();
      sessionStorage.setItem(storageKey, requestId); // before delivery; survive reload/uncertain reply
      setRequest({ requestId, state: 'unconfirmed' }); setUncertain(true);
      const response = await fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ baseVersionId, requestId }) });
      const data = await response.json();
      if (!data.ok && ['check_already_pending','stale_definition','not_found','invalid_check_input'].includes(data.reason)) {
        // These are confirmed refusals, not an uncertain write. A competing
        // tab's live Check can be discovered by the next owner-scoped refresh.
        sessionStorage.removeItem(storageKey); setUncertain(false); setRequest(null); setReady(false);
        setMessage(data.reason === 'check_already_pending' ? 'Another Check is already pending. Refresh to view that request.' : 'Check was refused. Reload the current agent page before trying again.');
        return;
      }
      if (!response.ok || !data.ok || data.requestId !== requestId) throw new Error();
      setRequest({ requestId, state: data.state }); setUncertain(false);
      setMessage('Check queued on your Desktop. Refresh status, then load its saved report below. Nothing was edited or executed by this Check.');
    } catch { setMessage('Request delivery is unconfirmed. Refresh status or explicitly resubmit the same request; do not start another Check.'); }
    finally { setBusy(false); }
  }
  const live = request && !['done','cancelled','failed'].includes(request.state);
  return <section aria-label="Request definition Check" className="space-y-2">
    <button type="button" className="btn-secondary" disabled={busy} onClick={refresh}>Refresh Check status</button>
    <button type="button" className="btn-secondary" disabled={busy || blocked || !ready || (!!live && !uncertain)} onClick={enqueue}>{uncertain ? 'Resubmit same Check request' : request ? 'Request another Check' : 'Check definition'}</button>
    <p role="status" className="text-reading">{message}</p>
    {request && <p className="text-secondary break-all">Request: {request.requestId} — {request.state}</p>}
    {blocked && <p>Reload a current, editable agent page before requesting Check.</p>}
  </section>;
}

type Finding = { reportId: string; finding: { id: string; explanation: string; quotes: Array<{ location: string; text: string }>; plausibleCompliantInterpretation?: string; missingEvidence?: string[] }; assessmentId: string | null; assessment?: { rationale?: string } | null; provenance: string; classification: { status: string; draftEligible: boolean } };
type ReportSummary = { reportId: string; requestId: string | null; provenanceKind: string; findingCount: number; state: string };

export function SavedDefinitionFindings({ slug, baseVersionId, previewBlocked }: { slug: string; baseVersionId: string; previewBlocked: boolean }) {
  const [result, setResult] = useState<{ historical?: boolean; truncated?: boolean; state?: string; items?: Finding[]; reports?: ReportSummary[] } | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  async function load() {
    setBusy(true); setMessage(''); setResult(null);
    try {
      const r = await fetch(`/api/agents/definition-review?slug=${encodeURIComponent(slug)}&baseVersionId=${encodeURIComponent(baseVersionId)}`, { cache: 'no-store' });
      const data = await r.json();
      if (!r.ok || !data.ok || data.baseVersionId !== baseVersionId || !Array.isArray(data.items)) throw new Error();
      setResult(data);
    } catch { setMessage('Saved review unavailable. Nothing was checked or changed.'); }
    finally { setBusy(false); }
  }
  return <section className="space-y-3" aria-label="Saved definition findings">
    <button type="button" disabled={busy} className="btn-secondary" onClick={load}>{busy ? 'Loading…' : 'Load saved Check reports'}</button>
    {message && <p role="status" className="text-reading">{message}</p>}
    {result?.state === 'no_saved_report' && <p>No saved report for this exact version. This is not a passing Check.</p>}
    {result?.historical && <p>Historical definition — preview is disabled.</p>}
    {result?.truncated && <p>Showing the latest 20 reports. Older reports are not included.</p>}
    {result?.state === 'saved_reports' && result.items?.length === 0 && <p>The saved report contains no findings; this is not execution verification.</p>}
    {result?.reports?.map(report => <div key={report.reportId} className="text-secondary space-y-1">
      <p className="break-all">Report {report.reportId}: {report.findingCount} finding(s) — {report.state === 'stale' ? 'source binding changed' : report.provenanceKind === 'system_generated' ? 'automated Check, not certification' : 'operator import, not certification'}.</p>
      {report.requestId && <p className="break-all">Check request: {report.requestId}</p>}
    </div>)}
    {result?.items?.map((item, i) => <SavedFinding key={`${item.reportId}:${item.assessmentId}:${i}`} item={item} slug={slug} baseVersionId={baseVersionId} blocked={previewBlocked || result.historical !== false} />)}
  </section>;
}

function SavedFinding({ item, slug, baseVersionId, blocked }: { item: Finding; slug: string; baseVersionId: string; blocked: boolean }) {
  const [quoteIndex, setQuoteIndex] = useState(0);
  const [after, setAfter] = useState('');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{ change: { before: string; after: string }; reviewRequired: boolean; previewDigest?: string } | null>(null);
  const [reviewed, setReviewed] = useState(false);
  const [applied, setApplied] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [message, setMessage] = useState('');
  const quote = item.finding.quotes[quoteIndex];
  async function showPreview() {
    setBusy(true); setPreview(null); setReviewed(false); setMessage('');
    try {
      const r = await fetch(`/api/agents/definition-review?slug=${encodeURIComponent(slug)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ baseVersionId, reportId: item.reportId, assessmentId: item.assessmentId, findingId: item.finding.id, edit: { location: quote.location, before: quote.text, after } }) });
      const data = await r.json();
      if (!r.ok || !data.ok || data.status !== 'preview' || data.baseVersionId !== baseVersionId || !data.change || data.reviewRequired !== true || data.applyAllowed !== false) {
        setMessage(data.reason === 'report_not_in_loaded_window' ? 'This report is not in the loaded latest-report window. Reload the saved reports.' : 'Preview refused or unavailable. Reload the report before trying again.'); return;
      }
      setPreview(data);
    } catch { setMessage('Preview unavailable. Nothing changed.'); }
    finally { setBusy(false); }
  }
  async function applyPreview() {
    if (!preview?.previewDigest || !reviewed || blocked || applied) return;
    setBusy(true); setMessage('');
    try {
      const r = await fetch(`/api/agents/definition-review?slug=${encodeURIComponent(slug)}&action=apply`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ baseVersionId, reportId: item.reportId, assessmentId: item.assessmentId,
          findingId: item.finding.id, edit: { location: quote.location, before: quote.text, after }, previewDigest: preview.previewDigest }),
      });
      const data = await r.json();
      if (data.ok === true && data.state === 'applied' && typeof data.versionId === 'string') {
        setApplied(true); setUncertain(false);
        setMessage(`Correction saved as version ${data.versionNumber ?? ''} (${data.versionId}). Your installed version pin is unchanged. Reload the agent to read the saved definition and any available update. No run was started.`);
      } else if (data.state === 'candidate_saved') {
        setApplied(true); setUncertain(false);
        setMessage(`Candidate saved (${data.versionId}); not applied: ${data.reason}. No run was started.`);
      } else if (r.status >= 500) {
        setUncertain(true); setMessage('Apply delivery is unconfirmed. Confirm the same Apply result; do not create another edit.');
      } else {
        setPreview(null); setReviewed(false); setUncertain(false);
        setMessage(`Apply refused: ${data.reason || 'unavailable'}. Reload the saved report and current definition.`);
      }
    } catch { setUncertain(true); setMessage('Apply delivery is unconfirmed. Confirm the same Apply result; do not create another edit.'); }
    finally { setBusy(false); }
  }
  return <article className="rounded border border-ink-700 p-3 space-y-3">
    <h4>{item.finding.id}: {item.classification.status}</h4>
    {item.classification.status === 'conflicting_assessments' && <p className="text-reading">Saved reviews disagree. An operator must import a new report and review it; adding another assessment here cannot clear the conflict.</p>}
    <p className="text-reading">{item.finding.explanation}</p><p className="text-secondary">{item.provenance}</p>
    {item.finding.plausibleCompliantInterpretation && <p>Possible compliant interpretation: {item.finding.plausibleCompliantInterpretation}</p>}
    {!!item.finding.missingEvidence?.length && <p>Evidence still needed: {item.finding.missingEvidence.join('; ')}</p>}
    {typeof item.assessment?.rationale === 'string' && <p>Assessment rationale: {item.assessment.rationale}</p>}
    {item.finding.quotes.map((q, i) => <blockquote key={i} className="whitespace-pre-wrap text-reading">{q.location}: {q.text}</blockquote>)}
    {!blocked && item.assessmentId && item.classification.draftEligible && quote && <>
      <label className="block">Quoted text to replace<select disabled={busy || applied || uncertain} className="block w-full" value={quoteIndex} onChange={e => { setQuoteIndex(Number(e.target.value)); setPreview(null); setReviewed(false); }}>{item.finding.quotes.map((q, i) => <option key={i} value={i}>{q.location} — quote {i + 1}</option>)}</select></label>
      <label className="block">Proposed replacement<textarea disabled={busy || applied || uncertain} className="block w-full" value={after} onChange={e => { setAfter(e.target.value); setPreview(null); setReviewed(false); }} /></label>
      <button type="button" disabled={busy || applied || uncertain || !after.trim()} onClick={showPreview} className="btn-secondary">{busy ? 'Working…' : 'Preview replacement'}</button>
    </>}
    {blocked && <p>Preview unavailable for this page/version state. Reload before editing.</p>}
    {message && <p role="status" className="text-reading">{message}</p>}
    {preview && <section aria-label="Unreviewed draft preview"><h5>{applied ? 'Saved correction' : 'Unreviewed draft — not applied'}</h5><pre className="whitespace-pre-wrap">Before: {preview.change.before}</pre><pre className="whitespace-pre-wrap">After: {preview.change.after}</pre><p>The replacement still needs review. Preview alone cannot apply or run the agent.</p>
      {preview.previewDigest && !blocked && !applied && <>
        <label><input type="checkbox" checked={reviewed} disabled={busy || uncertain} onChange={e => setReviewed(e.target.checked)} /> I reviewed this exact replacement.</label>
        <p className="text-reading">Apply creates a new version through the existing compiler gate. Other stages and the input, bundle, task, policy and permission contracts are preserved. Bases with unsupported additional authority refuse; this does not start a run or update your installed pin.</p>
        <button type="button" className="btn-primary" disabled={busy || !reviewed} onClick={applyPreview}>{uncertain ? 'Confirm same Apply result' : 'Apply exact correction'}</button>
      </>}
    </section>}
  </article>;
}
