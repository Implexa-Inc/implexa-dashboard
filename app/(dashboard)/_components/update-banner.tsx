'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

type Bridge = {
  reconnecting?: () => Promise<boolean | null>;
  pluginMaintenance?: () => Promise<Record<string, string>>;
};

const backend = (process.env.NEXT_PUBLIC_IMPLEXA_API_URL || 'https://core.implexa.ai').replace(/\/$/, '');

// Use the existing Desktop heartbeat. Browser online is only a hint, especially
// on a tethered Mac. Verify reachability after an interruption, including on
// older Desktops. Never reload the editor or repeat a submission here.
export default function UpdateBanner() {
  const [interrupted, setInterrupted] = useState(false);
  const [repair, setRepair] = useState<string[]>([]);

  useEffect(() => {
    const native = (window as unknown as { implexaDesktop?: Bridge }).implexaDesktop;
    let stopped = false;
    let timer: number | undefined;
    let pending: AbortController | undefined;
    let lost = false;
    let sequence = 0;
    let delay = 3000;
    const mark = (value: boolean) => {
      lost = value;
      setInterrupted(value);
    };
    const check = async () => {
      const id = ++sequence;
      window.clearTimeout(timer);
      pending?.abort();
      const current = () => !stopped && id === sequence;
      if (navigator.onLine === false) {
        mark(true);
        return; // The browser will signal when it has a network interface again.
      }
      let disconnected = false;
      try { disconnected = await native?.reconnecting?.() === true; } catch { /* no local reading */ }
      if (!current()) return;
      if (disconnected) {
        mark(true);
      } else if (lost || (native && !native.reconnecting)) {
        const probe = pending = new AbortController();
        const timeout = window.setTimeout(() => probe.abort(), 8000);
        try {
          const response = await fetch(backend + '/api/v2/versions', {
            cache: 'no-store', credentials: 'omit', redirect: 'error', signal: probe.signal,
          });
          const body = response.ok ? await response.json() : null;
          if (current()) mark(!body?.plugin?.surfaces);
        } catch { if (current()) mark(true); }
        finally { window.clearTimeout(timeout); }
      }
      if (!current()) return;
      if (!lost && native?.pluginMaintenance) {
        void native.pluginMaintenance().then((states) => {
          if (current()) setRepair(['Claude', 'Codex'].filter(label => states[label.toLowerCase()] === 'action_required'));
        }).catch(() => { /* retain last known state */ });
      }
      if (native || lost) {
        timer = window.setTimeout(check, lost ? delay : native?.reconnecting ? 5000 : 60000);
        delay = lost ? Math.min(30000, delay * 2) : 3000;
      }
    };
    const offline = () => {
      sequence++;
      pending?.abort();
      window.clearTimeout(timer);
      mark(true);
    };
    const online = () => { delay = 3000; void check(); };
    window.addEventListener('offline', offline);
    window.addEventListener('online', online);
    void check();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      pending?.abort();
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', online);
    };
  }, []);

  if (!interrupted && !repair.length) return null;
  return (
    <div role="status" aria-live="polite" aria-atomic="true"
      className="flex flex-wrap items-center justify-center gap-2 border-b border-ink-800 bg-ink-900 px-4 py-2 text-secondary text-ink-100">
      {interrupted ? (
        <>
          <span aria-hidden="true" className="size-3.5 rounded-full border-2 border-current border-r-transparent motion-safe:animate-spin" />
          Connection interrupted. Reconnecting…
        </>
      ) : (
        <>
          Check the Tukido connection for {repair.join(' and ')}.
          <Link href="/settings/updates" className="underline underline-offset-2">Review in Settings</Link>
        </>
      )}
    </div>
  );
}
