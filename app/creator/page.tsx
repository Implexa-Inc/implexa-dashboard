import Link from 'next/link';
import {redirect} from 'next/navigation';
import {createClient} from '@/lib/supabase/server';
import LinkX from './link-x';

export const dynamic = 'force-dynamic';
type Activity = {agent_id: string; name: string; handle: string; completed_runs: number; specialist_uses: number; earned_cents: number};
const dollars = new Intl.NumberFormat('en-US', {style: 'currency',currency: 'USD'});

export default async function CreatorPage() {
  const db = createClient();
  const {data: {user}} = await db.auth.getUser();
  if (!user) redirect('/login?next=/creator');
  const claim = await db.rpc('claim_my_marketplace_agents');
  const activity = claim.error ? null : await db.rpc('my_marketplace_creator_activity');
  const rows: Activity[] = activity?.data ?? [];
  return <main className="mx-auto max-w-3xl space-y-6 px-6 py-12">
    <h1 className="text-3xl">Your creator activity</h1>
    {claim.error || activity?.error ? <p role="alert">Your activity couldn’t be loaded. <Link className="underline" href="/creator">Try again</Link></p>
      : rows.length ? <>
        <p>Completed work and rental earnings include activity from before you joined.</p>
        {rows.map(row => <article key={row.agent_id} className="card space-y-3">
          <h2 className="text-xl">{row.name}</h2><p>@{row.handle}</p>
          <dl className="flex flex-wrap gap-6">
            <div><dt>Completed runs</dt><dd>{row.completed_runs}</dd></div>
            <div><dt>Specialist contributions</dt><dd>{row.specialist_uses}</dd></div>
            <div><dt>Earned on verified rentals</dt><dd>{dollars.format(row.earned_cents/100)}</dd></div>
          </dl>
        </article>)}
        <p className="text-secondary">Rental earnings are amounts owed for verified deliveries. Collection and payouts are handled separately.</p>
      </> : user.identities?.some(identity => identity.provider === 'x')
        ? <p>No agents have been credited to this X account yet.</p>
        : process.env.MARKETPLACE_X_AUTH_READY !== 'true' ? <p>Creator claims through X are coming soon. Any earnings already recorded will be available when you connect.</p>
        : <><p>Connect the X account credited on your Tukido listings to see their usage and earnings.</p><LinkX/></>}
    <Link className="inline-block underline" href="/start">Continue to Tukido</Link>
  </main>;
}
