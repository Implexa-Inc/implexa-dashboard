import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

const base = (process.env.NEXT_PUBLIC_IMPLEXA_API_URL || 'https://core.implexa.ai').replace(/\/$/, '');
type Context = { params: { section: string } };

async function forward(request: Request, { params }: Context) {
  const { section } = params;
  const method = request.method;
  const allowed = section === 'hiring' || (['featured', 'creator'].includes(section) && method === 'POST') ||
    (section === 'safety-reports' && method === 'GET');
  if (!allowed) return NextResponse.json({ ok: false }, { status: 404 });
  const { data: { session } } = await createClient().auth.getSession();
  if (!session?.access_token) return NextResponse.json({ ok: false }, { status: 401 });
  try {
    const response = await fetch(`${base}/api/v2/admin/marketplace-${section}`, {
      method,
      headers: { authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
      ...(method === 'POST' ? { body: JSON.stringify(await request.json()) } : {}),
      cache: 'no-store',
      signal: AbortSignal.timeout(20000),
    });
    return NextResponse.json(await response.json(), { status: response.status, headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ ok: false, error: 'Marketplace controls are unavailable.' }, { status: 503 });
  }
}

export function GET(request: Request, context: Context) { return forward(request, context); }
export function POST(request: Request, context: Context) { return forward(request, context); }
