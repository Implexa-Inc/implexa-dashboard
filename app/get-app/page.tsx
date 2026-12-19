/**
 * /get-app — the app-first landing after signup (hard-gate target).
 *
 * The product can't run anything without a connected executor, so a brand-new
 * account lands HERE, not in the dashboard. This screen drives the one thing
 * that matters: get the macOS app onto their machine and opened. The dashboard
 * unlocks the moment we see their executor talk to the backend (status leaves
 * 'never'); until then every dashboard route redirects back here.
 *
 * An already-connected user goes to the state-aware default landing. A
 * selected Marketplace agent keeps its Open Tukido action in the browser.
 */

import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { readUserProfile } from '@/lib/profile-read';
import { computeSetupStatus, hasUsedSetupKey } from '@/lib/setup-status';
import { agentSharePath, isAgentShareId } from '@/lib/agent-share';
import { postAuthDestination } from '@/lib/navigation';
import { macDownloadUrl } from '@/lib/app-links';
import GetAppClient from './get-app-client';

export const dynamic = 'force-dynamic';

export default async function GetAppPage(props: { searchParams?: { agent?: string; fromApp?: string } }) {
  const searchParams = props?.searchParams;
  const agentId = isAgentShareId(searchParams?.agent) ? searchParams.agent : null;
  const agentDestination = agentId ? `${agentSharePath(agentId)}?open=1` : undefined;
  const nativeHandoff = !!agentId && searchParams?.fromApp === '1';
  const supabase = createClient();
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user) {
    const next = nativeHandoff && agentDestination ? agentDestination : agentId ? agentSharePath(agentId) : '/get-app';
    redirect(`/login?next=${encodeURIComponent(next)}`);
  }

  const profile = await readUserProfile(supabase
    .from('users').select('display_name, last_mcp_call_at, last_hook_event_at').eq('id', session.user.id));

  // Already connected → the dashboard is theirs; don't hold them on the door.
  const setup = computeSetupStatus(profile?.last_mcp_call_at, profile?.last_hook_event_at);
  const knownConnection = setup.status !== 'never' || await hasUsedSetupKey(supabase, session.user.id);
  if (knownConnection && (!agentDestination || nativeHandoff)) redirect(agentDestination || postAuthDestination());

  const firstName = (profile?.display_name || '').trim().split(/\s+/)[0] || null;
  return (
    <>
      <GetAppClient accountId={session.user.id} dmgUrl={macDownloadUrl()} firstName={firstName}
        destination={agentDestination} preferOpen={knownConnection} nativeHandoff={nativeHandoff} />
    </>
  );
}
