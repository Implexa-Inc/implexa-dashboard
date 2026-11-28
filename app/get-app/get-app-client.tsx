'use client';

/**
 * Offer the next device step and advance automatically after the already
 * authorized executor connects to this account.
 */

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { DEFAULT_LANDING_ROUTE } from '@/lib/navigation';

const CONNECT_CURL = 'curl -fsSL https://core.implexa.ai/install.sh | bash';
const POLL_MS = 4000;

type Platform = 'mac' | 'computer' | 'mobile';
function detectPlatform(): Platform {
  const ua = navigator.userAgent || '';
  const platform = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform || navigator.platform || '';
  if (/iphone|ipad|android|mobile/i.test(ua) || (platform==='MacIntel' && navigator.maxTouchPoints>1)) return 'mobile';
  return /mac|darwin/i.test(platform || ua) ? 'mac' : 'computer';
}

export default function GetAppClient({ dmgUrl, firstName, destination }: { dmgUrl: string; firstName: string | null; destination?: string }) {
  const router = useRouter();
  const [platform, setPlatform] = useState<Platform | null>(null);
  const [downloaded, setDownloaded] = useState(false);
  const [connected, setConnected] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showCommand, setShowCommand] = useState(false);
  const alternateSetup = useRef<HTMLDetailsElement>(null);

  useEffect(() => { setPlatform(detectPlatform()); }, []);

  // Poll connection status. The dashboard is gated on the same signal, so the
  // moment the app/plugin talks to the backend we advance them straight in.
  useEffect(() => {
    const supabase = createClient();
    let alive = true;
    let checking = false;
    let advancing = false;
    let navigation: ReturnType<typeof setTimeout> | undefined;
    async function check() {
      if (checking || advancing) return;
      checking = true;
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user || !alive) return;
        // Two signals, either unlocks: real MCP/hook activity (a run happened),
        // OR the app simply being open (its drainer bumps api_keys.last_used_at
        // every ~20s). The dashboard gate accepts the same pair.
        const [{ data: u }, { data: keys }] = await Promise.all([
          supabase.from('users').select('last_mcp_call_at, last_hook_event_at').eq('id', user.id).maybeSingle(),
          supabase.from('api_keys').select('last_used_at').eq('user_id', user.id).eq('status', 'active').not('last_used_at', 'is', null).limit(1),
        ]);
        if (!alive) return;
        const connectedNow = !!(u && (u.last_mcp_call_at || u.last_hook_event_at)) || ((keys || []).length > 0);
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
    return () => { alive = false; clearInterval(timer); clearTimeout(navigation); };
  }, [destination, router]);

  async function copyCurl() {
    try {
      await navigator.clipboard.writeText(CONNECT_CURL);
      setCopied(true);
    } catch {
      setShowCommand(true);
      if (alternateSetup.current) alternateSetup.current.open = true;
    }
  }

  if (connected) {
    return (
      <main className="min-h-screen flex items-center justify-center px-6 bg-ink-950">
        <div className="text-center">
          <div className="mx-auto mb-5 h-14 w-14 rounded-full bg-success-500/15 flex items-center justify-center">
            <svg viewBox="0 0 24 24" className="h-7 w-7 text-success-400" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M20 6 9 17l-5-5" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </div>
          <h1 className="text-xl font-semibold text-ink-50">You&apos;re connected</h1>
          <p className="mt-2 text-ink-400">Opening Tukido…</p>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-ink-950 text-ink-100 px-6 py-12 sm:py-16">
      <div className="mx-auto max-w-xl">
        <div className="mb-8">
          <span className="text-secondary font-semibold tracking-tight text-action-accent">Tukido</span>
        </div>

        <h1 className="text-2xl sm:text-3xl font-semibold text-ink-50">
          {platform==='mobile' ? 'Continue on a computer' : firstName ? `${firstName}, set up Tukido` : 'Set up Tukido'}
        </h1>
        <p className="text-reading mt-3 text-ink-400">
          {platform==='mobile' ? 'Sign in to Tukido with this account from the computer where your agents will run.'
            : 'Your agents run through Claude or Codex on your computer.'}
        </p>

        {platform==='mac' && <div className="mt-7 space-y-4">
          {downloaded
            ? <a href="implexa://start" className="btn-primary inline-flex">Open Tukido</a>
            : <a href={dmgUrl} onClick={()=>setDownloaded(true)} className="btn-primary inline-flex">Download Tukido for Mac</a>}
          {downloaded
            ? <p className="text-reading text-ink-400">Open the downloaded file, drag Tukido into Applications, then open it and sign in with this account.</p>
            : <p className="text-reading text-ink-400">Already installed? <a className="underline" href="implexa://start">Open Tukido</a>.</p>}
          {!downloaded && <p className="text-secondary text-ink-400">macOS 12 or later. Signed and notarized by Apple.</p>}
          <p className="text-secondary text-ink-400" role="status">This page continues automatically when Tukido connects.</p>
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
