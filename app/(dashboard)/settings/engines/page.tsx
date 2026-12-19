import PageHeader from '@/components/page-header';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import EnginesClient, { type EngineReport } from './engines-client';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'AI engines — Tukido' };

export default async function EnginesPage() {
  const supabase = createClient();
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user) redirect('/login');

  let reports: EngineReport[] | null = null;
  try {
    const { data, error } = await supabase.from('user_execution_engines').select('*')
      .eq('user_id', session.user.id).order('last_seen_at', { ascending: false });
    if (!error && Array.isArray(data)) reports = data as EngineReport[];
  } catch { /* Desktop can still read this Mac's status independently. */ }

  return (
    <section className="settings-page">
      <div className="settings-page-content">
        <PageHeader title="AI engines">
          <p className="text-reading app-page-description">
            Connect Claude or Codex. Pick an engine in each agent’s Setup tab or let Tukido choose.
          </p>
        </PageHeader>
        <EnginesClient reports={reports} />
      </div>
    </section>
  );
}
