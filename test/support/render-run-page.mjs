// The synthetic run is the completed authority from the outcome fixture. Backend
// 93c9e74 GET /runs/:id and getReviewPacket produced the other two reads with
// review-db.fixture. The paid variant used one request from the approval service
// test as the RPC input. Only reads are replayed, with every other route offline.
import './tsx-register.mjs';
import { renderToStaticMarkup } from 'react-dom/server';
import { anchors, findElements, textOf } from './dom.mjs';
import { __reset, __setSession, __setRow, __setError } from './stubs/supabase-server.ts';
import snapshot from '../../lib/test/fixtures/work-run-page.json' with {type: 'json'};
import fixture from '../../test-fixtures/generated/outcome-orchestration.json' with {type: 'json'};

const { default: RunDetailPage } = await import('@/app/(dashboard)/runs/[id]/page.tsx');

export async function renderRunPage({ mode = 'completed', sample = snapshot, lineage = sample.lineage ?? fixture.responses.lineageAbsent, source, conflict } = {}) {
  const { row, review, detail, paid } = sample;
  const id = mode === 'stalled' ? fixture.lineages.supersededShell.viewedRunId : row.id;
  const failed = ['failed','stalled','recovered'].includes(mode);
  const held = ['held','paid','unknown'].includes(mode);
  __reset();
  __setSession({ id: row.user_id }, 'synthetic');
  __setRow('users', { id: row.user_id, organization_id: row.organization_id });
  if (sample.request) __setRow('run_requests', sample.request);
  __setRow('skill_runs', { ...row, id,
    ...(failed && { status: 'failed', run_state: mode === 'stalled' ? mode : 'failed', output_markdown: null, completed_at: null }),
    ...(held && { review_status: 'pending', hold_kind: mode === 'held' ? 'review_delivered_result' : 'approval_before_action' }),
  });
  if (failed) __setRow('run_execution_contexts', { executor: 'codex', thread_id: 'original' });
  if (mode === 'recovered') __setRow('run_recovery_attempts', { status: 'recovered' });
  if (source) {
    const requestId = '00000020-0000-4000-8000-000000000003';
    __setRow('run_requests', { id: requestId, run_id: id, source, kind: 'run',
      organization_id: row.organization_id, user_id: conflict === 'owner' ? 'other' : row.user_id });
    __setRow('run_execution_contexts', conflict === 'malformed' ? {} : { request_id: conflict === 'context' ? 'other' : requestId });
    if (conflict === 'grant') __setRow('outcome_child_grants', { id: 'existing' });
    if (conflict === 'error') __setError('outcome_child_grants', { message: 'unavailable' });
  }

  const previous = globalThis.fetch;
  globalThis.fetch = async url => {
    const path = new URL(url).pathname;
    if (path === `/api/v2/outcome-productions/runs/${id}/lineage` && lineage) {
      return lineage === 'disabled' ? Response.json({
        error: 'outcome orchestration is not enabled on this server', reason: 'orchestration_unavailable',
      }, { status: 503 }) : Response.json(lineage);
    }
    if (path === `/api/v2/review/runs/${id}` && mode === 'completed') return Response.json(review);
    if (path === `/api/v2/runs/${id}` && !failed && mode !== 'unknown') return Response.json(mode === 'paid' ? paid : detail);
    return new Response(null, { status: 503 });
  };
  try {
    const html = renderToStaticMarkup(await RunDetailPage({ params: { id }, searchParams: { keep: '1' } }));
    return { text: textOf(html), links: anchors(html), buttons: findElements(html, 'button').map(el => textOf(el.inner)),
      summaries: findElements(html, 'summary').map(el => textOf(el.inner)) };
  } finally {
    globalThis.fetch = previous;
    __reset();
  }
}
