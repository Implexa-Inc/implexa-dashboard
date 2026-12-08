import { redirect } from 'next/navigation';

export default function AgentSetupEntry({ params }: { params: { slug: string } }) {
  redirect(`/workflows/${encodeURIComponent(params.slug)}?tab=setup`);
}
