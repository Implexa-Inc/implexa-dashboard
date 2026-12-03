import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';

export async function POST(request: Request) {
  const supabase = createClient();
  const url = new URL(request.url);
  const type = request.headers.get('content-type')?.split(';')[0];
  if (type === 'application/x-www-form-urlencoded') {
    const code = (await request.formData()).get('desktopSignInCode');
    if (typeof code === 'string' && /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code)) {
      if (request.headers.get('origin') !== url.origin) return new Response(null, { status: 403 });
      await supabase.auth.signOut({ scope: 'local' });
      const login = new URL('/login', url);
      login.searchParams.set('next', `/cli-auth?code=${code}&source=app`);
      return NextResponse.redirect(login, { status: 303 });
    }
  }
  await supabase.auth.signOut({ scope: 'local' });
  // 303 See Other forces the browser to follow with GET, regardless of the
  // original request method. NextResponse.redirect() defaults to 307 which
  // preserves POST — that would land at /login as a POST, which has no
  // handler and returns 405 Method Not Allowed.
  return NextResponse.redirect(`${url.origin}/login`, { status: 303 });
}
