import { NextRequest, NextResponse } from 'next/server';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { desktopSignInBackendRequest } from '@/lib/desktop-signin-server';

const headers = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' };
const nativeProof = /^[a-f0-9]{64}$/;

async function receiveDesktopSignIn(desktopProof: string) {
  const signed = desktopSignInBackendRequest('desktop-sign-in', desktopProof);
  if (!signed) return null;
  const endpoint = new URL('/api/v2/cli-auth/desktop-browser-session', signed.origin);
  const response = await fetch(endpoint, {
    method: 'POST', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8000),
    headers: { 'Content-Type': 'application/json', ...signed.headers },
    body: JSON.stringify({ desktopProof }),
  });
  return response.ok ? response.json() : null;
}

export async function POST(request: NextRequest) {
  if (request.headers.get('x-tukido-desktop-signin') !== '1') {
    return new Response(null, { headers, status: 403 });
  }
  try {
    const body = await request.json();
    if (typeof body?.desktopProof !== 'string' || !nativeProof.test(body.desktopProof)) {
      return new Response(null, { headers, status: 400 });
    }
    const result = await receiveDesktopSignIn(body.desktopProof);
    if (['pending', 'denied', 'expired', 'consumed'].includes(result?.status)) {
      return NextResponse.json({ status: result.status }, { headers });
    }
    if (result?.status !== 'approved' || typeof result.userId !== 'string' || typeof result.apiKey !== 'string'
      || typeof result.email !== 'string' || typeof result.dashboardSession?.access_token !== 'string'
      || typeof result.dashboardSession?.refresh_token !== 'string') {
      return new Response(null, { headers, status: 503 });
    }

    const changes: { name: string; value: string; options: CookieOptions }[] = [];
    const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      cookieOptions: { secure: true, sameSite: 'lax', path: '/' },
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (updates: { name: string; value: string; options: CookieOptions }[]) => { changes.push(...updates); },
      },
    });
    const { data, error } = await supabase.auth.setSession({ access_token: result.dashboardSession.access_token,
      refresh_token: result.dashboardSession.refresh_token });
    if (error || !data.session || data.user?.id !== result.userId || !changes.length) {
      return new Response(null, { headers, status: 403 });
    }
    const response = NextResponse.json({ status: 'approved', apiKey: result.apiKey, email: result.email,
      userId: result.userId }, { headers });
    for (const { name, value, options } of changes) response.cookies.set(name, value, options);
    return response;
  } catch {
    return new Response(null, { headers, status: 503 });
  }
}
