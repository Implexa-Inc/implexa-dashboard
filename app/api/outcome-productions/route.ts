import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { CHECK_AGENT_INPUTS, HANDOFF_AGENTS_PATH, resolveOutcomeProductionAction } from '@/lib/outcome-production-actions';
import { parseHandoffAgents } from '@/lib/outcome-production';

/**
 * POST /api/outcome-productions  { action, ... }
 *
 * The dashboard's plan/start/cancel path into the outcome-production API,
 * shaped exactly like /api/generation-proposals and for the same reason: one
 * route, an explicit action allowlist, no generic passthrough carrying the
 * user's JWT. The session token stays server-side. No provider secret, signed
 * URL, or authorization internal passes through here in either direction.
 */

const BACKEND = (process.env.NEXT_PUBLIC_IMPLEXA_API_URL || 'https://core.implexa.ai').replace(/\/$/, '');

export async function POST(request: Request) {
  const supabase = createClient();
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) {
    return NextResponse.json({ ok: false, error: 'not signed in' }, { status: 401 });
  }

  let body: Record<string, unknown> = {};
  try { body = (await request.json()) ?? {}; } catch { /* handled below */ }

  const action = String(body.action || '');
  let target = resolveOutcomeProductionAction(action, body);
  // Only the signed session can supply additional input roles. Never use a
  // browser-provided catalog or forward it to the production writer.
  if (target === CHECK_AGENT_INPUTS) {
    try {
      const res = await fetch(`${BACKEND}${HANDOFF_AGENTS_PATH}`, {
        method: 'GET', cache: 'no-store', signal: AbortSignal.timeout(15000),
        headers: { authorization: `Bearer ${session.access_token}` },
      });
      const agents = res.ok ? parseHandoffAgents(await res.json()) : null;
      if (!agents) throw new Error('input declarations unavailable');
      target = resolveOutcomeProductionAction(action, body, agents);
    } catch {
      return NextResponse.json({ok:false, error:'Agent inputs could not be checked.', unavailable:true}, {status:503});
    }
  }
  if (typeof target === 'string') {
    return NextResponse.json({ ok: false, error: target }, { status: 400 });
  }

  try {
    const res = await fetch(`${BACKEND}${target.path}`, {
      method: target.method,
      cache: 'no-store',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${session.access_token}`,
        ...(target.idempotencyKey ? { 'idempotency-key': target.idempotencyKey } : {}),
      },
      body: target.body === null ? undefined : JSON.stringify(target.body),
      signal: AbortSignal.timeout(15000),
    });
    const payload = await res.json().catch(() => ({ ok: false, error: 'unreadable_response' }));
    // Pass the upstream status THROUGH: 409 carries state-machine refusals
    // (stale_plan, plan_expired, budget_exhausted) the UI turns into honest
    // copy; 503 means a read/write we could not make.
    return NextResponse.json(payload, { status: res.status });
  } catch {
    return NextResponse.json(
      // "Nothing was changed" would overclaim: a timed-out start may have
      // landed. Retrying the same production + expected digest is the
      // backend-owned idempotent interaction; the browser never mints an id.
      { ok: false, error: 'unreachable', unavailable: true },
      { status: 503 },
    );
  }
}
