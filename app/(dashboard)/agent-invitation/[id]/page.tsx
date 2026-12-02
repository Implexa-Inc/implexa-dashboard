import { redirect, notFound } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import RecipientInvitation from './recipient-invitation';

export default async function AgentInvitationPage({ params }: { params: { id: string } }) {
  const { id } = params;
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)) notFound();
  const { data: { session } } = await createClient().auth.getSession();
  if (!session?.user) redirect(`/login?next=${encodeURIComponent(`/agent-invitation/${id}`)}`);
  return <RecipientInvitation id={id}/>;
}
