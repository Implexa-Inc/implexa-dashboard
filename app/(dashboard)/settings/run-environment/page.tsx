import PageHeader from '@/components/page-header';
/**
 * /settings/run-environment — Run From Anywhere (Phase 2, S2).
 *
 * Where you tell Implexa how to equip an on-demand run on this machine: the
 * workspace folder to cd into for agents that touch local files, and which
 * browser profile holds your logged-in accounts. run_agent_now reads this to
 * preflight a run (so it comes up equipped instead of discovering a missing
 * path/account mid-run). Per-user + private — never touches the shared agent.
 */

import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { readUserProfile } from '@/lib/profile-read';
import { callBackend } from '@/lib/api';
import { readAgentCommandApproval } from '@/lib/agent-command-approval';
import RunEnvForm from './run-env-form';
import ConnectTelegram from './connect-telegram';
import AgentCommandApproval from './agent-command-approval';

export const dynamic = 'force-dynamic';

export default async function RunEnvironmentPage({ searchParams }: { searchParams?: { reviewCommands?: string } }) {
  const supabase = createClient();
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user) redirect('/login');

  const profile = await readUserProfile(supabase
    .from('users').select('id, organization_id').eq('id', session.user.id));
  if (!profile?.organization_id) redirect('/onboarding');

  // Current run-env (default machine). Degrades to empty on any error so the
  // page always renders (the column/table may not be migrated yet).
  let current: { workspace_root?: string | null; chrome_profile?: string | null } = {};
  const approval = readAgentCommandApproval(session.access_token).catch(() => null);
  try {
    const res = await callBackend('/api/v2/me/run-env', { jwt: session.access_token });
    const def = (res?.machines || []).find((m: { machine_label?: string }) => m.machine_label === 'default') || (res?.machines || [])[0];
    if (def) current = def;
  } catch { /* none set yet */ }
  const commandApproval = await approval;

  return (
    <section className="settings-page">
      <div className="settings-page-content">

        <PageHeader title="Run permissions">
          <p className="text-reading app-page-description">
            Choose what agents can do on this computer. These settings are private to your account.
          </p>
        </PageHeader>

        <AgentCommandApproval key={session.user.id} initialApproval={commandApproval}
          accountId={session.user.id} openForReview={searchParams?.reviewCommands === '1'} />

        <details className="mb-6 rounded-lg border border-ink-700 p-4">
          <summary className="cursor-pointer font-medium text-ink-100">Working folder and browser</summary>
          <p className="my-3 text-reading text-ink-300">Tukido records these on your first run. Open these settings if you want to use a different folder or browser profile.</p>
          <RunEnvForm currentWorkspaceRoot={current.workspace_root || ''} currentChromeProfile={current.chrome_profile || ''} />
        </details>

        <div className="mt-6">
          <ConnectTelegram />
        </div>
      </div>
    </section>
  );
}

export const metadata = {
  title: 'Run permissions — Tukido',
};
