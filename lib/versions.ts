// GET /api/v2/versions checks each published release independently. The backend
// owns freshness. A missing target cannot establish whether a client is current.
const BACKEND = (
  process.env.NEXT_PUBLIC_IMPLEXA_API_URL || 'https://core.implexa.ai'
).replace(/\/$/, '');

export type PluginVersion = {
  latest: string | null;
  surfaces?: Record<string, string | null>;
  update_command: string;
  notes: string | null;
  changelog_url: string | null;
};

export type DesktopVersion = {
  latest: string | null;
  download_url: string | null;
  notes: string | null;
};

export type LatestVersions = {
  plugin: PluginVersion;
  desktop: DesktopVersion;
};

export function releaseVersion(value: unknown): string | null {
  return typeof value === 'string' && /^\d+\.\d+\.\d+$/.test(value) ? value : null;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value ? value : null;
}

export async function getLatestVersions(): Promise<LatestVersions | null> {
  try {
    const res = await fetch(`${BACKEND}/api/v2/versions`, {
      signal: AbortSignal.timeout(8000),
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const body = await res.json();
    if (body?.ok !== true) return null;
    const { plugin, desktop } = body;
    // Only a legacy feed without any surfaces used latest for Claude.
    const surfaces = plugin?.surfaces;
    const claude = releaseVersion(surfaces === undefined ? plugin?.latest : surfaces?.claude);
    return {
      plugin: {
        latest: claude,
        surfaces: { claude, codex: releaseVersion(surfaces?.codex), cursor: releaseVersion(surfaces?.cursor) },
        update_command: text(plugin?.update_command) ?? '',
        notes: text(plugin?.notes),
        changelog_url: text(plugin?.changelog_url),
      },
      desktop: {
        latest: releaseVersion(desktop?.latest),
        download_url: text(desktop?.download_url),
        notes: text(desktop?.notes),
      },
    };
  } catch {
    return null;
  }
}
