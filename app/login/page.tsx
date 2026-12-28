/**
 * /login — server component wrapper.
 *
 * Does a session check up front: if the visitor is already logged in, redirects
 * straight to `next` (when provided) or the state-aware default landing. This
 * is the standard pattern for SaaS login pages — users who navigate to /login
 * mid-session shouldn't see a login form they don't need.
 *
 * Critical for the device-auth flow: when someone hits /cli-auth?code=… while
 * already logged in (e.g. they ran the curl on the same machine they're signed
 * in on), this skips an unnecessary "click into the login form, see you're
 * already logged in, get bounced" round-trip.
 *
 * The actual form lives in ./login-form.tsx as a client component.
 */

import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { postAuthDestination, safeReturnPath } from '@/lib/navigation';
import LoginForm from './login-form';

export const dynamic = 'force-dynamic';

export default async function LoginPage({
  searchParams,
}: {
  searchParams?: { next?: string; error?: string; review?: string };
}) {
  const next  = safeReturnPath(searchParams?.next);
  // Never put instructions from a URL or identity provider beside a password field.
  const code = searchParams?.error;
  const error = code === 'email_confirmation_failed' ? 'Email confirmation failed. Request a new link from Tukido.'
    : code === 'same_browser_required' ? 'Open the verification link in the browser where you started, or sign in directly.'
    : code ? 'Tukido couldn’t sign you in. Please try again.' : null;

  const supabase = createClient();
  const { data: { session } } = await supabase.auth.getSession();
  // An app-linked session can view Work yet lack browser approval rights.
  // Offer an interactive sign-in for this exact return route without logout.
  const interactiveReview = searchParams?.review === '1' && /^\/approve\?resume=[a-f0-9-]{36}$/.test(next || '');
  if (session?.user && !interactiveReview) {
    // Already authenticated — skip the login UI entirely. Honor `next` so deep
    // links (cli-auth, install, etc.) land where the user expected; otherwise
    // resolve the state-aware default landing rather than picking a page here.
    redirect(postAuthDestination({ next }));
  }

  return <LoginForm xEnabled={process.env.MARKETPLACE_X_AUTH_READY === 'true'} initialError={error} initialNext={next} />;
}

export const metadata = {
  title: 'Sign in — Tukido',
};
