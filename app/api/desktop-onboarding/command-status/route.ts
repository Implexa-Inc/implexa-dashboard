import { NextResponse } from 'next/server';
import { readAgentCommandApproval } from '@/lib/agent-command-approval';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'private, no-store' };

export async function GET() {
  const client = createClient();
  const { data: { session } } = await client.auth.getSession();
  if (!session?.access_token) return NextResponse.json({}, { status: 401, headers });

  // Both reads use the same bearer. Never bind the result to a user object from
  // session cookies. Desktop additionally checks the exact locally linked account.
  const [identity, approval] = await Promise.all([
    client.auth.getUser(session.access_token),
    readAgentCommandApproval(session.access_token, AbortSignal.timeout(4000)).catch(() => null),
  ]);
  if (identity.error || !identity.data.user?.id) return NextResponse.json({}, { status: 401, headers });
  if (!approval) return NextResponse.json({}, { status: 503, headers });
  return NextResponse.json({ accountId: identity.data.user.id, granted: approval.granted }, { headers });
}
