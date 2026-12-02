import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

const backend = (process.env.NEXT_PUBLIC_IMPLEXA_API_URL || 'https://core.implexa.ai').replace(/\/$/, '');
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const headers = { 'Cache-Control': 'private, no-store' };

async function forward(request: Request) {
  const origin = request.headers.get('origin');
  if (request.method !== 'GET' && origin && origin !== new URL(request.url).origin) {
    return NextResponse.json({ ok: false }, { status: 403, headers });
  }
  const { data: { session } } = await createClient().auth.getSession();
  if (!session?.access_token) return NextResponse.json({ ok: false }, { status: 401, headers });
  const params = new URL(request.url).searchParams;
  const agent = params.get('agent');
  const invitation = params.get('invitation');
  if ((!agent && !invitation) || (agent && !uuid.test(agent)) || (invitation && !uuid.test(invitation))
      || (request.method === 'DELETE' ? !agent || !invitation : !!agent && !!invitation)) {
    return NextResponse.json({ ok: false }, { status: 404, headers });
  }
  const path = agent ? `agent/${agent}/invitations${invitation ? `/${invitation}` : ''}` : `agent-invitation/${invitation}`;
  try {
    const response = await fetch(`${backend}/api/v2/share/${path}`, {
      method: request.method,
      headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
      ...(agent && request.method === 'POST' ? { body: JSON.stringify(await request.json()) } : {}),
      cache: 'no-store',
      signal: AbortSignal.timeout(12000),
    });
    return NextResponse.json(await response.json(), { status: response.status, headers });
  } catch {
    return NextResponse.json({ ok: false, reason: 'private_invitation_unavailable' }, { status: 503, headers });
  }
}

export const GET = forward;
export const POST = forward;
export const DELETE = forward;
