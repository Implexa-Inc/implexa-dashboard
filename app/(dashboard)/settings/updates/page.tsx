import PageHeader from '@/components/page-header';
/**
 * /settings/updates — keep Implexa current.
 *
 * One place to see the latest plugin + desktop versions and update in a click:
 * copy the plugin update command (runs inside Claude Code / Codex), and download
 * the desktop app when a build is published. Versions come from the backend
 * /api/v2/versions feed (single source of truth), so this page reflects new
 * releases without a redeploy.
 *
 * Installed versions are read from the local Desktop bridge. Account-wide MCP
 * telemetry is not used because one account can be active on several Macs.
 */

import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { macDownloadUrl } from '@/lib/app-links';
import { getLatestVersions } from '@/lib/versions';
import PluginUpdateStatus from './plugin-update-status';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Updates — Tukido',
};

export default async function UpdatesPage() {
  const supabase = createClient();
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.user) redirect('/login');

  const versions = await getLatestVersions();

  // Fallbacks keep the page useful even if the versions feed is unreachable.
  const plugin = versions?.plugin ?? {
    latest: null,
    update_command: '/plugin marketplace update implexa && /plugin update implexa@implexa',
    notes: null,
    changelog_url: null,
  };
  const desktop = versions?.desktop ?? { latest: null, download_url: null, notes: null };

  return (
    <section className="settings-page">
      <div className="settings-page-content">

        <PageHeader title="Updates">
          <p className="text-reading app-page-description">
            Keep your Tukido plugin and desktop app current. Updates ship new workflows, better recommendations, and fixes.
          </p>
        </PageHeader>

        <PluginUpdateStatus
          latest={plugin.latest}
          surfaces={plugin.surfaces}
          updateCommand={plugin.update_command}
          notes={plugin.notes}
          changelogUrl={plugin.changelog_url}
        />

        {/* Desktop */}
        <section className="card">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3 min-w-0">
              <div className="text-2xl shrink-0" aria-hidden="true">🖥️</div>
              <div className="min-w-0">
                <div className="font-medium text-ink-50">Tukido desktop app</div>
                <div className="text-secondary text-ink-300 mt-0.5">
                  Run agents on this Mac and get notifications when your files are ready.
                </div>
                {desktop.notes ? (
                  <div className="text-secondary text-ink-400 mt-2 leading-relaxed">{desktop.notes}</div>
                ) : null}
              </div>
            </div>
            <span className="flex-none text-micro font-mono text-ink-200 border border-ink-700 rounded px-2 py-1">
              {desktop.latest ? `Latest release v${desktop.latest}` : 'Latest release unavailable'}
            </span>
          </div>

          <div className="mt-4">
            <a
              href={desktop.download_url ?? macDownloadUrl()}
              className="inline-flex items-center gap-2 rounded-lg border border-brand-500/40 bg-brand-500/10 px-4 py-2 text-secondary font-medium text-action-accent hover:bg-brand-500/15 transition-colors"
            >
              Download for macOS →
            </a>
          </div>
        </section>
      </div>
    </section>
  );
}
