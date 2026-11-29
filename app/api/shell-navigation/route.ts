import { NextResponse } from 'next/server';
import { unstable_cache } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { loadNeedsYou } from '@/lib/needs-you';
import { getAttention } from '@/lib/attention';
import { getLiveFeed } from '@/lib/live-feed-server';
import { readMyWorkflows } from '@/lib/workflow-catalog';
import { settleWithin, LIVE_IN_FLIGHT_STATUSES, LIVE_NEEDS_YOU_STATUSES } from '@/lib/landing';
import { liveWorkNotifications, workAttentionBadge, type ShellNavigationState } from '@/lib/navigation';

export const dynamic = 'force-dynamic';
class NoTrainableAgent extends Error {}

/** Background shell read only. No page waits for the roster or attention services. */
export async function GET(request: Request) {
  const supabase = createClient();
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) return NextResponse.json({ ok: false }, { status: 401 });
  // getSession's embedded user is an unverified cookie hint. A cache hit must
  // be scoped by the identity verified against Auth, never by that hint.
  const verified = await settleWithin(supabase.auth.getUser(session.access_token), 3500, null);
  if (!verified) return NextResponse.json({ ok: false }, { status: 503 });
  const { data: { user }, error } = verified;
  if (error || !user) return NextResponse.json({ ok: false }, { status: 401 });
  const activityOnly = new URL(request.url).searchParams.get('scope') === 'activity';
  const within = <T,>(read: Promise<T>) => settleWithin<T | null>(read, 8_000, null);
  // Cache positive ownership per verified account. Negative/failed reads are not
  // cached, so building a first agent never waits for a five-minute negative.
  const ownership = activityOnly ? null : unstable_cache(async () => {
    const result = await readMyWorkflows(session.access_token);
    if (result.status !== 'ready' || result.unavailableEntries) throw new Error('owner_roster_unavailable');
    if (!result.workflows.some((agent) => agent.source === 'generated')) throw new NoTrainableAgent();
    return true; // Cache a boolean only, never the caller's private roster.
  }, ['shell-coach-owner', user.id], { revalidate: 300 })()
    .catch((reason) => reason instanceof NoTrainableAgent ? false : null);
  const [needs, live, owned, attention] = await Promise.all([
    activityOnly ? null : within(loadNeedsYou(supabase)),
    within(getLiveFeed()),
    ownership ? within(ownership) : null,
    activityOnly ? within(getAttention()) : null,
  ]);
  const ownershipKnown = typeof owned === 'boolean';
  const canTrain = owned;
  const liveKnown = live?.status === 'ready' && live.items.every((item) => item && typeof item.status === 'string');
  const actionable = live?.status === 'ready' ? live.items.filter((item) => item && LIVE_NEEDS_YOU_STATUSES.has(String(item.status))) : [];
  const complete = !!needs && !needs.partial && !needs.truncated && liveKnown;
  const activityNeeds = { needGrant: [], missed: [], signIns: [],
    homeAttention: attention?.items.filter(item => item.sourceType === 'judge_block') ?? [] };
  const state: ShellNavigationState = {
    canTrain,
    running: live?.status === 'ready' && liveKnown
      ? live.items.filter(item => LIVE_IN_FLIGHT_STATUSES.has(String(item.status))).length : null,
    work: needs || live?.status === 'ready' || attention?.live
      ? workAttentionBadge(needs ?? activityNeeds, actionable, complete) : null,
    notifications: live?.status==='ready'
      ? liveWorkNotifications(live.items, LIVE_NEEDS_YOU_STATUSES, LIVE_IN_FLIGHT_STATUSES, Date.now()) : null,
  };
  const unavailableSources = [
    ...(activityOnly ? attention?.unavailableSources ?? ['needs_you_timeout'] : needs?.unavailableSources ?? ['needs_you_timeout']),
    ...(live?.status !== 'ready' ? ['live_runs'] : []),
    ...(!activityOnly && !ownershipKnown ? ['owner_roster'] : []),
  ];
  return NextResponse.json({ ok: true, ...state, unavailableSources, knownSetupCount: needs ? needs.needGrant.length + needs.missed.length + needs.signIns.length : null, knownJudgeCount: needs?.homeAttention.length ?? null, knownLiveAttentionCount: liveKnown ? actionable.length : null }, { headers: { 'Cache-Control': 'private, no-store' } });
}
