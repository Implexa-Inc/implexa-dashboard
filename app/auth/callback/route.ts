/**
 * Auth callback — handles four entry points:
 *
 *   1. OAuth (Google / Microsoft) — receives ?code= (PKCE flow, same-browser)
 *   2. Magic link / email-password confirmation via token_hash — receives
 *      ?token_hash=&type= (token flow, cross-browser safe — recommended for
 *      email links since users often open them in a different browser)
 *   3. Magic link via PKCE — receives ?code= (legacy, requires same browser)
 *   4. Post-sign-in client redirect — no code or token, just session is set
 *
 * After authenticating, we route based on profile state:
 *   - profile exists with organization_id → `next`, else the state-aware
 *     default landing (postAuthDestination → /start)
 *   - profile missing → /onboarding (Plan A picker)
 */

import { NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { createClient } from '@/lib/supabase/server';
import { readUserProfile, ProfileReadUnavailableError } from '@/lib/profile-read';
import { postAuthDestination } from '@/lib/navigation';
import type { EmailOtpType } from '@supabase/supabase-js';
import { desktopSignInBackendRequest } from '@/lib/desktop-signin-server';

async function recordVerifiedEmailSignup(accessToken: string) {
  const signed = desktopSignInBackendRequest('verified-email-signup', createHash('sha256').update(accessToken).digest('hex'));
  if (!signed) return;
  try {
    await fetch(new URL('/api/v2/cli-auth/verified-email-signup-session', signed.origin), {
      method: 'POST', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(3500),
      headers: { Authorization: `Bearer ${accessToken}`, ...signed.headers },
    });
  } catch { /* Ordinary sign-in remains valid when optional desktop provenance is unavailable. */ }
}

// Safelist `next` redirects to internal paths only — prevents open-redirect
// abuse via `?next=https://evil.example`.
function sanitizeNext(next: string | null): string | null {
  if (!next) return null;
  if (!next.startsWith('/')) return null;
  if (next.startsWith('//')) return null;
  return next;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code       = url.searchParams.get('code');
  const tokenHash  = url.searchParams.get('token_hash');
  const otpType    = url.searchParams.get('type') as EmailOtpType | null;
  let next         = sanitizeNext(url.searchParams.get('next'));
  const supabase   = createClient();

  // ─── Path A — token_hash flow (cross-browser email verification) ──────
  // This is the recommended flow for email links because it doesn't depend
  // on the PKCE code_verifier cookie, which only exists in the originating
  // browser. Users routinely click email links in a different browser
  // (default mail app → default browser, etc.) — token_hash flow handles
  // that case gracefully.
  if (tokenHash && otpType) {
    const { data, error } = await supabase.auth.verifyOtp({
      type: otpType,
      token_hash: tokenHash,
    });
    if (error) {
      const loginUrl = new URL('/login', url.origin);
      loginUrl.searchParams.set('error', `Email confirmation failed: ${error.message}`);
      if (next) loginUrl.searchParams.set('next', next);
      return NextResponse.redirect(loginUrl);
    }
    // Supabase treats explicit signup and generic `email` differently. The
    // generic verifier also accepts recovery tokens and cannot prove sign-up.
    if (otpType === 'signup' && data.session?.access_token) await recordVerifiedEmailSignup(data.session.access_token);
  }

  // ─── Path B — PKCE code flow (OAuth + legacy email links) ──────────────
  // This requires the code_verifier cookie set when the auth was initiated.
  // OAuth (Google/Microsoft) uses this and works because the entire flow
  // happens in the same browser session.
  else if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (error) {
      // Special handling for the cross-browser PKCE failure: detect it
      // and give the user a useful message instead of the raw error.
      const isPkceMismatch = /PKCE code verifier not found/i.test(error.message);
      const loginUrl = new URL('/login', url.origin);
      if (isPkceMismatch) {
        loginUrl.searchParams.set(
          'error',
          'This verification link was opened in a different browser than where you signed up. Open the link in the same browser, or sign in with email + password directly.',
        );
      } else {
        loginUrl.searchParams.set('error', error.message);
      }
      if (next) loginUrl.searchParams.set('next', next);
      return NextResponse.redirect(loginUrl);
    }
  }

  // ─── After auth — check session + route by profile state ──────────────
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    const loginUrl = new URL('/login', url.origin);
    if (next) loginUrl.searchParams.set('next', next);
    return NextResponse.redirect(loginUrl);
  }

  // For GitHub sessions, refresh github_username / avatar_url / github_id
  // on the users row. First-time signups will get these written again by
  // /provision (from /onboarding/picker); this call covers the repeat-signin
  // case where /provision is never invoked. Fire-and-await — the redirect
  // is cheap and we'd rather the user land with their avatar populated.
  if (user.app_metadata?.provider === 'github') {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const accessToken = session?.access_token;
      const backend = (process.env.NEXT_PUBLIC_IMPLEXA_API_URL || 'http://localhost:8001').replace(/\/$/, '');
      if (accessToken) {
        await fetch(`${backend}/api/v2/auth/sync-profile`, {
          method:  'POST',
          headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
          cache:   'no-store',
        });
      }
    } catch (e) {
      // Sync is best-effort — never block signin on it. Logged so we can
      // diagnose if avatars stop updating.
      console.warn('[auth/callback] github sync-profile failed:', (e as Error).message);
    }
  }

  if (user.identities?.some(identity => identity.provider === 'x')) {
    const { data: credited } = await supabase.rpc('claim_my_marketplace_agents');
    if (!next && credited === true) next = '/creator';
  }

  let profile;
  try {
    profile = await readUserProfile(supabase
      .from('users').select('id, organization_id').eq('id', user.id));
  } catch (error) {
    if (!(error instanceof ProfileReadUnavailableError)) throw error;
    return NextResponse.json({ error: error.message, code: error.code }, {
      status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '5' },
    });
  }

  if (!profile || !profile.organization_id) {
    const onboardingUrl = new URL('/onboarding', url.origin);
    if (next) onboardingUrl.searchParams.set('next', next);
    return NextResponse.redirect(onboardingUrl);
  }

  // Default post-auth landing is the state-aware rule (/start), matching the
  // root redirect in app/page.tsx and the already-signed-in short circuits on
  // /login and /signup. `next` still wins for deep links.
  return NextResponse.redirect(`${url.origin}${postAuthDestination({ next })}`);
}
