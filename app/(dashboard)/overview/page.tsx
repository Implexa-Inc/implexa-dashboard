import {redirect} from 'next/navigation';
import {legacyDestination, postAuthDestination} from '@/lib/navigation';
import {websiteBuildIdeaText} from '@/lib/website-build-idea';

export default function OverviewPage({searchParams}: {
  searchParams?: Record<string, string | string[] | undefined>;
}) {
  const incoming = searchParams?.intent;
  const idea = websiteBuildIdeaText(Array.isArray(incoming) ? incoming[0] : incoming);
  if (idea) redirect(postAuthDestination({intent:idea}));
  redirect(legacyDestination('/work', searchParams));
}
