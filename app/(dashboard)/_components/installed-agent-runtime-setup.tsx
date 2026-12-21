'use client';

import { useEffect, useState } from 'react';
import { appDeepLink } from '@/lib/desktop';
import { StorageRecovery } from './setup-required-card';
import {
  installedRuntimeSetupHref, prepareInstalledRuntime,
  type InstalledRuntimeSetupResult, type InstalledRuntimeTarget,
} from '@/lib/installed-agent-runtime';

export function useInstalledRuntimeSetup(target: InstalledRuntimeTarget | null) {
  const [retry, setRetry] = useState(0);
  const [settled, setSettled] = useState<{ key: string; result: InstalledRuntimeSetupResult } | null>(null);
  const { accountId, slug, versionId } = target ?? {};
  const key = JSON.stringify([accountId, slug, versionId, retry]);
  useEffect(() => {
    if (!accountId || !slug || !versionId) return;
    let current = true;
    void prepareInstalledRuntime({ accountId, slug, versionId }, 'prepare').then(result => {
      if (current) setSettled({ key, result });
    });
    return () => { current = false; };
  }, [accountId, key, slug, versionId]);
  return {
    result: target && settled?.key === key ? settled.result : null,
    recheck: () => setRetry(attempt => attempt + 1),
    report: (result: InstalledRuntimeSetupResult) => setSettled({ key, result }),
  };
}

export function InstalledAgentRuntimeSetup({ target, result, recheck }: {
  target: InstalledRuntimeTarget; result: InstalledRuntimeSetupResult | null; recheck: () => void;
}) {
  if (!result || result.ok) return <p role="status" className="text-reading text-ink-300">
    {result ? 'Tools ready on this Mac.' : 'Preparing this agent’s tools on this Mac…'}
  </p>;

  const message = (() => {
    switch (result.reason) {
      case 'desktop_required': return 'Open Setup in Tukido to prepare the tools on the Mac you’ll use.';
      case 'desktop_update_required': return 'Update Tukido and reopen Setup to prepare this agent’s tools.';
      case 'account_mismatch':
      case 'account_changed':
      case 'account_unavailable': return 'Sign in to the same account in Tukido to prepare these tools.';
      case 'platform_unsupported': return 'This version of the agent needs a Mac that supports its local tools.';
      case 'disk_space_required': return result.diskShortfall
        ? `Free at least ${result.diskShortfall} on this Mac, then check again.`
        : 'Free some space on this Mac for this agent’s tools, then check again.';
      case 'disk_space_unverified': return 'Tukido couldn’t check the free space on this Mac.';
      case 'tools_need_preparation': return 'These tools need to be prepared again before this agent can run.';
      default: return 'Tukido couldn’t finish preparing these tools. Check your connection and try again.';
    }
  })();
  return <div className="my-3 text-reading text-ink-300">
    <p role="status">{message}</p>
    {result.reason === 'disk_space_required' && <StorageRecovery machineId={target.machineId} />}
    {result.reason === 'desktop_required'
      ? <a className="btn-primary mt-3 inline-flex" href={appDeepLink(installedRuntimeSetupHref(target))}>Open Setup in Tukido</a>
      : !['platform_unsupported', 'desktop_update_required'].includes(result.reason)
        ? <button type="button" onClick={recheck} className="btn-outline mt-3">Check again</button> : null}
  </div>;
}
