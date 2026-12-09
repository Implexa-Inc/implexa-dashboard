'use client';

/**
 * Offer the next device step and advance automatically after the already
 * authorized executor connects to this account.
 */

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Logo } from '@/components/logo';
import { createClient } from '@/lib/supabase/client';
import { DEFAULT_LANDING_ROUTE } from '@/lib/navigation';
import { computeSetupStatus, hasUsedSetupKey } from '@/lib/setup-status';

const CONNECT_CURL = 'curl -fsSL https://core.implexa.ai/install.sh | bash';
const POLL_MS = 4000;
const MAC_INSTALLER_VOLUME_NAME = 'Implexa';

type Platform = 'mac' | 'computer' | 'mobile';
function detectPlatform(): Platform {
  const ua = navigator.userAgent || '';
  const platform = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform || navigator.platform || '';
  if (/iphone|ipad|android|mobile/i.test(ua) || (platform==='MacIntel' && navigator.maxTouchPoints>1)) return 'mobile';
  return /mac|darwin/i.test(platform || ua) ? 'mac' : 'computer';
}

export default function GetAppClient({ accountId, dmgUrl, firstName, destination, preferOpen = false, nativeHandoff = false }: {
  accountId: string; dmgUrl: string; firstName: string | null; destination?: string; preferOpen?: boolean; nativeHandoff?: boolean;
}) {
  const router = useRouter();
  const sharedAgent = /^\/s\/agent\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\?open=1$/.exec(destination || '');
  const openApp = sharedAgent ? `implexa://s/agent/${sharedAgent[1]}?browser=1` : 'implexa://start?browser=1';
  const hasSelectedAgent = sharedAgent !== null;
  const [platform, setPlatform] = useState<Platform | null>(null);
  const [downloaded, setDownloaded] = useState(false);
  const [connected, setConnected] = useState(false);
  const [connectionSlow, setConnectionSlow] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showCommand, setShowCommand] = useState(false);
  const alternateSetup = useRef<HTMLDetailsElement>(null);

  useEffect(() => { setPlatform(detectPlatform()); }, []);
  useEffect(() => {
    if (!nativeHandoff || connected) return;
    const hint = setTimeout(() => setConnectionSlow(true), 25_000);
    return () => clearTimeout(hint);
  }, [nativeHandoff, connected]);

  // Poll connection status. The dashboard is gated on the same signal, so the
  // moment the app/plugin talks to the backend we advance them straight in.
  useEffect(() => {
    // A selected Marketplace agent belongs in the native workspace, even
    // when this account has previously connected a computer.
    if (hasSelectedAgent && !nativeHandoff && (!platform || platform === 'mac')) return;
    const supabase = createClient();
    let alive = true;
    let checking = false;
    let advancing = false;
    let navigation: ReturnType<typeof setTimeout> | undefined;
    async function check() {
      if (checking || advancing || document.visibilityState === 'hidden') return;
      checking = true;
      try {
        const [{ data: activity }, usedKey] = await Promise.all([
          supabase.from('users').select('last_mcp_call_at, last_hook_event_at').eq('id', accountId).maybeSingle(),
          hasUsedSetupKey(supabase, accountId),
        ]);
        if (!alive) return;
        const connectedNow = usedKey || computeSetupStatus(activity?.last_mcp_call_at, activity?.last_hook_event_at).status !== 'never';
        if (connectedNow) {
          advancing = true;
          setConnected(true);
          navigation = setTimeout(() => { if (alive) router.replace(destination || DEFAULT_LANDING_ROUTE); }, 400);
        }
      } catch { /* keep polling */ }
      finally { checking = false; }
    }
    void check();
    const timer = setInterval(check, POLL_MS);
    document.addEventListener('visibilitychange', check);
    return () => { alive = false; clearInterval(timer); clearTimeout(navigation); document.removeEventListener('visibilitychange', check); };
  }, [accountId, destination, hasSelectedAgent, nativeHandoff, platform, router]);

  async function copyCurl() {
    try {
      await navigator.clipboard.writeText(CONNECT_CURL);
      setCopied(true);
    } catch {
      setShowCommand(true);
      if (alternateSetup.current) alternateSetup.current.open = true;
    }
  }

  if (connected || nativeHandoff) {
    return (
      <main className="min-h-screen flex items-center justify-center px-6 bg-ink-950">
        <div className="text-center">
          {connected ? <div className="mx-auto mb-5 h-14 w-14 rounded-full bg-success-500/15 flex items-center justify-center">
            <svg viewBox="0 0 24 24" className="h-7 w-7 text-success-400" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M20 6 9 17l-5-5" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </div> : <div aria-hidden className="mx-auto mb-5 h-8 w-8 animate-spin rounded-full border-2 border-ink-700 border-t-ink-200" />}
          <h1 className="text-xl font-semibold text-ink-50">{connected ? 'You’re connected' : 'Connecting Tukido'}</h1>
          <p className="mt-2 text-ink-400" role="status">{connected ? 'Opening your workspace…' : 'Your agent will open when Tukido checks in.'}</p>
          {connectionSlow && !connected && <p className="mt-3 text-reading text-ink-400">Still waiting. Keep Tukido open and check that Claude or Codex is signed in.</p>}
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-ink-950 text-ink-100 px-6 py-12 sm:py-16">
      <div className="mx-auto max-w-xl">
        <div className="mb-8">
          <Logo height={25} />
        </div>

        <h1 className="text-2xl sm:text-3xl font-semibold text-ink-50">
          {platform==='mobile' ? 'Continue on a computer' : firstName ? `${firstName}, set up Tukido` : 'Set up Tukido'}
        </h1>
        <p className="text-reading mt-3 text-ink-400">
          {platform==='mobile' ? 'Sign in to Tukido with this account from the computer where your agents will run.'
            : 'Your agents run through Claude or Codex on your computer.'}
        </p>

        {platform==='mac' && <div className="mt-7 space-y-4">
          {downloaded || preferOpen
            ? <a href={openApp} className="btn-primary inline-flex">Open Tukido</a>
            : <a href={dmgUrl} onClick={()=>setDownloaded(true)} className="btn-primary inline-flex">Download Tukido for Mac</a>}
          {preferOpen
            ? <p className="text-reading text-ink-400">Need the app on this Mac? <a className="underline" href={dmgUrl}>Download Tukido</a>.</p>
            : downloaded
            ? <p className="text-reading text-ink-400">Open the downloaded disk image, which may appear as <strong>{MAC_INSTALLER_VOLUME_NAME}</strong> in Finder. Drag <strong>Tukido</strong> into Applications, then choose <strong>Open Tukido</strong> to continue with this account.</p>
            : <p className="text-reading text-ink-400">Already installed? <a className="underline" href={openApp}>Open Tukido</a>.</p>}
          {!downloaded && <p className="text-secondary text-ink-400">macOS 12 or later. Signed and notarized by Apple. The installer may appear as <strong>{MAC_INSTALLER_VOLUME_NAME}</strong> in Finder.</p>}
          <p className="text-secondary text-ink-400" role="status">{sharedAgent ? 'Open Tukido to continue with the agent you selected.' : 'Tukido will open your workspace when this computer connects.'}</p>
        </div>}
        {platform==='computer' && <div className="mt-7">
          <p className="mb-2 text-reading text-ink-400">The desktop app runs on a Mac. You can set up a connection from your terminal.</p>
          <button type="button" className="btn-primary" onClick={copyCurl}>{copied ? 'Copied' : 'Copy setup command'}</button>
          <p className="mt-2 text-reading text-ink-400">Paste the command into your terminal. Tukido will continue when your connection is ready.</p>
        </div>}
        {platform && platform!=='mobile' && <details ref={alternateSetup} className="mt-7">
          <summary className="cursor-pointer text-ui text-ink-400">Other setup options</summary>
          <div className="mt-3 flex flex-col items-start gap-3">
            {platform==='mac' && downloaded && <a href={dmgUrl} className="underline">Download again</a>}
            {showCommand && <p role="status" className="text-secondary text-ink-400">Select and copy the command below.</p>}
            <code className="break-all text-secondary">{CONNECT_CURL}</code>
            {platform==='mac' && <button type="button" className="btn-outline" onClick={copyCurl}>{copied?'Copied':'Copy setup command'}</button>}
            <a href="/install" className="underline">See installation options</a>
          </div>
        </details>}
      </div>
    </main>
  );
}
