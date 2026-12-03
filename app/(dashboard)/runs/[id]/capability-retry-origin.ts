import type { SupabaseClient } from '@supabase/supabase-js';

export async function readCapabilityRetryOrigin(db: SupabaseClient, userId: string, runId: string, closeReason: string | null) {
  if (!closeReason || !/^capability_setup_required(?::[a-z0-9_]+)?$/.test(closeReason)) return null;

  // Fallback may move the request pointer to a Needs-you placeholder. The
  // execution context preserves the original run link even after supersession.
  const { data: contexts, count, error: contextError } = await db.from('run_execution_contexts')
    .select('request_id', { count: 'exact' }).eq('run_id', runId).eq('user_id', userId).limit(8);
  if (contextError || !contexts?.length || count !== contexts.length) return null;
  const requestId = contexts[0].request_id;
  if (!requestId || contexts.some(context => context.request_id !== requestId)) return null;

  const { data: request, error: requestError } = await db.from('run_requests')
    .select('id, run_id, fallback_reason')
    .eq('id', requestId).eq('user_id', userId).eq('status', 'done').eq('lifecycle_state', 'failed')
    .not('fallback_from_attempt_id', 'is', null).maybeSingle();
  if (requestError || !request || !/^capability_setup_required:[a-z0-9_]+$/.test(request.fallback_reason || '')
      || (closeReason !== 'capability_setup_required' && request.fallback_reason !== closeReason)) return null;
  // The existing owner grant endpoint proves the latest fence and no work.
  return { requestId: request.id, sourceCheckRunId: request.run_id || runId };
}
