'use client';

// Keep the optional terminal flow inspectable. Both installers use the
// existing browser device approval, with no account secret in the URL.
export default function HeroInstall({
  hasKey, keyPrefix, installName, lastConnected,
}: {
  hasKey: boolean;
  keyPrefix: string | null;
  installName: string | null;
  lastConnected: string | null;
}) {
  return (
    <section className="space-y-4 text-reading text-ink-300">
      {hasKey && <ConnectionActiveBanner installName={installName} keyPrefix={keyPrefix} lastConnected={lastConnected} />}
      <h2 className="font-semibold text-ink-50">Optional terminal setup</h2>
      <p>These Bash scripts from Implexa Inc. install the Tukido plugin and configure its connection on this computer. They can install dependencies and add hooks to your AI tools.</p>
      <ul className="space-y-2 text-action-accent">
        <li><a className="underline" href="https://core.implexa.ai/install.sh">Claude Code installer (.sh)</a></li>
        <li><a className="underline" href="https://core.implexa.ai/install-for-codex.sh">Codex installer (.sh)</a></li>
      </ul>
      <p>Save the script for your tool and review it in a text editor. Run the local file with Bash only if you understand and agree to its changes.</p>
      <p>For account access, approve only a code that matches your own terminal on app.implexa.ai. Never share a code or password.</p>
      <p>Restart your AI tool after installation. You can review or revoke connections in Settings.</p>
    </section>
  );
}

function ConnectionActiveBanner({
  installName,
  keyPrefix,
  lastConnected,
}: {
  installName:   string | null;
  keyPrefix:     string | null;
  lastConnected: string | null;
}) {
  const lastConnectedDisplay = lastConnected ? timeSince(new Date(lastConnected)) : null;

  return (
    <div className="card !p-5 mb-6 !bg-gradient-to-r !from-success-400/15 !to-brand-500/5 !border-success-400/40">
      <div className="flex items-start gap-3">
        <div className="w-8 h-8 rounded-full bg-success-400/20 border border-success-400/50 flex items-center justify-center text-success-700 dark:text-success-400 text-secondary font-bold shrink-0">
          ✓
        </div>
        <div className="flex-1 min-w-0">
          <h2 className="text-lg font-semibold text-ink-50 leading-tight">
            Existing Tukido connection
          </h2>
          <div className="text-secondary text-ink-300 mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5">
            {installName && <span>Install: <strong className="text-ink-100">{installName}</strong></span>}
            {lastConnectedDisplay && <span>Last active {lastConnectedDisplay}</span>}
            {keyPrefix && <span className="font-mono text-ink-400">imp_live_{keyPrefix}…</span>}
          </div>
          <p className="text-reading text-ink-300 mt-3 ">
            See more installation options below — install on another device, install on Codex, or wire up Cowork / Chat / the Desktop UI.
          </p>
        </div>
      </div>
    </div>
  );
}

function timeSince(d: Date) {
  const ms = Date.now() - d.getTime();
  const min = Math.floor(ms / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const days = Math.floor(hr / 24);
  if (days < 30) return `${days}d ago`;
  return d.toLocaleDateString();
}
