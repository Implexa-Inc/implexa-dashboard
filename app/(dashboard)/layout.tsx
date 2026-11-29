/**
 * Dashboard layout — shared sidebar + main content area for every authed page.
 *
 * Renders the sidebar with active-link highlighting (via usePathname inside a
 * client component). Fetches user + org context once at the layout level so
 * every child page can assume auth/profile is valid (or it redirects).
 *
 * Subtree includes:
 *   /skills, /skills/[slug]
 *   /integrations
 *   /pricing
 *   /install
 *   /roi
 *   /settings, /settings/billing, /settings/api-keys
 *
 * NOT included (each has its own minimal layout):
 *   /login, /signup, /onboarding/*, /s/[token]/*, /auth/*, /
 */

import { redirect } from 'next/navigation';
import { dashboardAccount } from '@/lib/dashboard-account';
import { computeSetupStatus } from '@/lib/setup-status';
import Sidebar, { MobileTopBar, RunningWorkShortcut, ShellNavigationProvider } from './_components/sidebar';
import UpdateBanner from './_components/update-banner';
import AutoUpdateToast from './_components/auto-update-toast';
import TukidoChat from './_components/tukido-chat';
import SkipLink from './_components/skip-link';
import {getMarketplaceSamples} from '@/lib/agent-marketplace-samples-server';
import {marketplacePilotEnabled} from '@/lib/agent-marketplace-samples';
import { themeMode } from '@/lib/theme';
import { MAIN_CONTENT_ID } from '@/lib/navigation';

export const dynamic = 'force-dynamic';

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const { supabase, session, profile } = await dashboardAccount();
  if (!session?.user) redirect('/login');

  // Pulling the new activity timestamps in the same query the layout
  // already runs — zero extra round-trips. Drives the setup-status chip
  // in the sidebar (Level 2 of the post-share-install gate work).
  if (!profile?.organization_id) redirect('/onboarding');

  const [{ data: org }, marketplaceSamples] = await Promise.all([
    supabase.from('organizations').select('plan').eq('id', profile.organization_id).maybeSingle(),
    getMarketplaceSamples(),
  ]);

  const setup = computeSetupStatus(profile.last_mcp_call_at, profile.last_hook_event_at);

  // ── App-first hard gate ───────────────────────────────────────────────────
  // The product does nothing without a connected executor (the desktop app, or
  // Claude/Codex via the curl install). A user who has NEVER connected anything
  // (status 'never' = both activity timestamps null) gets routed to /get-app —
  // Private Build drafts can be opened before connection. The planner still
  // waits for a connected executor before sending a message or building.
  const ALLOW_WHEN_DISCONNECTED = ['/install', '/settings', '/get-app'];
  let connected = setup.status !== 'never';
  if (setup.status === 'never') {
    // 'never' means no MCP/hook activity yet — but the desktop app's drainer
    // polls the backend with the API key every ~20s while it's OPEN, bumping
    // api_keys.last_used_at. Treat that as connected too, so simply opening the
    // app unlocks the dashboard within seconds (no first-run required). Only the
    // not-yet-connected pay this extra query; connected users skip the branch.
    const { data: keyUse } = await supabase
      .from('api_keys')
      .select('last_used_at')
      .eq('user_id', profile.id)
      .eq('status', 'active')
      .not('last_used_at', 'is', null)
      .limit(1);
    const appOpen = (keyUse || []).length > 0;
    connected = appOpen;
    if (!appOpen) {
      const { headers } = await import('next/headers');
      const pathname = headers().get('x-pathname') || '';
      const allowed = pathname === '/create' || ALLOW_WHEN_DISCONNECTED.some((p) => pathname.startsWith(p));
      if (!allowed) redirect('/get-app');
    }
  }

  // Admin check — drives the conditional Admin nav link in the sidebar.
  // NEXT_PUBLIC_ ENV exposes the allowlist to the client (the value is non-
  // sensitive — it's just emails). The actual admin endpoints are gated on
  // the backend independently against ADMIN_EMAILS (no NEXT_PUBLIC prefix).
  const adminEmails = (process.env.NEXT_PUBLIC_ADMIN_EMAILS || '')
    .split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  const isAdmin = adminEmails.includes((profile.email || '').toLowerCase());

  const userCtx = {
    themeClock: themeMode() === 'clock',
    // Background shell reads are scoped to this account.
    id:                profile.id,
    displayName:       profile.display_name,
    email:             profile.email,
    plan:              org?.plan || 'free',
    isFoundingCreator: !!profile.founding_creator_unlocked_at,
    setupStatus:       setup.status,
    lastSeenAt:        setup.lastSeenAt,
    isAdmin,
    marketplacePilot: marketplacePilotEnabled(marketplaceSamples),
  };

  return (
    <ShellNavigationProvider key={profile.id} userId={profile.id}><div className="app-dashboard-shell flex min-h-screen">
      {/* First focusable element on every authed page — see skip-link.tsx. */}
      <SkipLink />
      <Sidebar user={userCtx} showWorkBadge={false} />
      <TukidoChat ownerId={profile.id} connected={connected}>
        <MobileTopBar user={userCtx} showWorkBadge={false} />
        <RunningWorkShortcut />
        <UpdateBanner />
        {/* tabIndex={-1} so the skip link can actually move focus here; without
            it the browser scrolls but focus stays on the link. */}
        <main id={MAIN_CONTENT_ID} tabIndex={-1} className="flex-1 focus:outline-none">
          {children}
        </main>
      </TukidoChat>
      {/* Desktop-app auto-update toast (bottom-left, "Restart to update"). Renders
          nothing on plain web — the capability lives on window.implexaDesktop. */}
      <AutoUpdateToast />
    </div></ShellNavigationProvider>
  );
}
