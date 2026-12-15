import PageHeader from '@/components/page-header';
/**
 * /settings/account — basic account self-service.
 *   - Change display name (instant — writes to public.users)
 *   - Change email (Supabase confirmation flow — sends email to NEW address)
 */

import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { readUserProfile } from '@/lib/profile-read';
import AccountForm from './account-form';

export const dynamic = 'force-dynamic';

export default async function AccountSettingsPage() {
  const supabase = createClient();
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user) redirect('/login');

  const profile = await readUserProfile(supabase
    .from('users').select('id, email, display_name, created_at').eq('id', session.user.id));
  if (!profile) redirect('/onboarding');
  const receipts = await supabase.rpc('my_marketplace_rental_receipts');

  return (
    <section className="settings-page">
      <div className="settings-page-content">

        <PageHeader title="Profile">
          <p className="app-page-description">
            Update your display name + email address. Joined {new Date(profile.created_at).toLocaleDateString()}.
          </p>
        </PageHeader>

        <a className="btn-secondary mb-4" href="/creator">Creator activity and earnings</a>
        {!!receipts.data?.length && <section className="card mb-4 space-y-2"><h2>Rental receipts</h2>
          {receipts.data.map((row: {run_id:string;name:string;cents:number}) => <p key={row.run_id}>
            <a className="underline" href={'/runs/'+row.run_id}>{row.name}</a> · ${(row.cents/100).toFixed(2)} owed on delivery
          </p>)}</section>}
        <AccountForm
          currentEmail={profile.email}
          currentDisplayName={profile.display_name || ''}
        />
      </div>
    </section>
  );
}

export const metadata = {
  title: 'Profile — Tukido',
};
