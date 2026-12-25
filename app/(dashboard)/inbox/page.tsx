/**
 * /inbox — legacy compatibility redirect.
 *
 * Preserve notification links to individual results when forwarding to Work.
 */

import { redirect } from 'next/navigation';
import { legacyDestination } from '@/lib/navigation';

export const dynamic = 'force-dynamic';

export default function InboxRedirect({
  searchParams,
}: {
  searchParams?: Record<string, string | string[] | undefined>;
}) {
  redirect(legacyDestination('/work?view=delivered', searchParams));
}
