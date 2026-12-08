export type InstalledRuntimeTarget = { slug: string; accountId: string; versionId: string; machineId?: string };
export type InstalledRuntimeSetupResult = { ok: true } | { ok: false; reason: string; diskShortfall?: string };

type DesktopBridge = {
  prepareInstalledAgentRuntime?: (target: InstalledRuntimeTarget, mode: 'prepare' | 'check')
    => Promise<InstalledRuntimeSetupResult>;
};

export async function prepareInstalledRuntime(target: InstalledRuntimeTarget, mode: 'prepare' | 'check',
  bridge = typeof window === 'undefined' ? undefined : (window as Window & { implexaDesktop?: DesktopBridge }).implexaDesktop,
): Promise<InstalledRuntimeSetupResult> {
  if (!bridge) return { ok: false, reason: 'desktop_required' };
  if (!bridge.prepareInstalledAgentRuntime) return { ok: false, reason: 'desktop_update_required' };
  try {
    const result = await bridge.prepareInstalledAgentRuntime(target, mode);
    if (result?.ok === true) return { ok: true };
    if (result?.ok === false && typeof result.reason === 'string') {
      const shortfall = result.diskShortfall;
      return { ok: false, reason: result.reason,
        ...(typeof shortfall === 'string' && /^\d{1,10} MiB$/.test(shortfall) ? { diskShortfall: shortfall } : {}) };
    }
  } catch { /* Use a bounded UI message for an unavailable IPC. */ }
  return { ok: false, reason: 'setup_verification_unavailable' };
}

export function installedRuntimeSetupHref(target: Pick<InstalledRuntimeTarget, 'slug'>) {
  return `/workflows/${encodeURIComponent(target.slug)}/setup`;
}
