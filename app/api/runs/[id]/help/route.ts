import { BackendError, callBackend } from '@/lib/api';
import { MAX_RUN_QUESTION_LENGTH, parseRunHelp, runHelpReference } from '@/lib/run-help';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' };

async function help(request: Request, { params }: { params: { id: string } }) {
  const ask = request.method === 'POST';
  if (ask && request.headers.get('origin') !== new URL(request.url).origin) {
    return Response.json({ help: { kind: 'unavailable' } }, { status: 403, headers });
  }
  if (!runHelpReference.test(params.id)) return new Response(null, { status: 404, headers });
  const { data: { session } } = await createClient().auth.getSession();
  if (!session?.access_token) return new Response(null, { status: 401, headers });
  let question: string | undefined;
  if (ask && request.body) {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)
      || Object.keys(body).some(key => key !== 'question')
      || (Object.hasOwn(body, 'question') && (typeof body.question !== 'string'
        || !body.question.trim() || body.question.trim().length > MAX_RUN_QUESTION_LENGTH))) {
      return Response.json({ help: { kind: 'unavailable' } }, { status: 400, headers });
    }
    question = body.question?.trim();
  }
  try {
    const answer = await callBackend(`/api/v2/runs/${encodeURIComponent(params.id)}/help`, {
      jwt: session.access_token, method: ask ? 'POST' : 'GET', signal: request.signal,
      ...(question ? { body: {question} } : {}),
    });
    return Response.json({ help: parseRunHelp(answer?.help) }, { headers });
  } catch (error) {
    const status = error instanceof BackendError && [401, 403, 404].includes(error.status) ? error.status : 503;
    return Response.json({ help: { kind: 'unavailable' } }, { status, headers });
  }
}

export const GET = help;
export const POST = help;
