'use client';

/**
 * <KeyRow /> / <KeysList /> — the LOCAL KEY VAULT's "add your API key" UI
 * (LOCAL_KEY_VAULT_SPEC §3.1). Shared between every surface that lists an
 * agent's provider-key needs: the activation card's "API keys" step, and the
 * Overview tab's "What you'll need" panel (2026-07-18 founder ask: "we've
 * already built the design for it, reuse it" — this file IS that reuse, so a
 * third surface never re-implements this from scratch a third time).
 *
 * CRITICAL (2026-07-17 review, unchanged here): this remote page NEVER handles
 * a key value. Every path opens the packaged LOCAL key-entry window
 * (window.implexaDesktop.openKeySetup) where the user types the key; only a
 * masked boolean (keysConfigured) ever comes back to this page.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type { AgentSetupTarget, AgentMacAccess } from '@/lib/activation';
import type { OwnerBridge } from '@/lib/managed-browser-owner-declaration';

export type DesktopBridge = OwnerBridge & {
  agentSetupReadiness?: (target: AgentSetupTarget) => Promise<AgentMacAccess>;
  registeredBrowserReadSetup?: true;
  connectAgentTool?: (target: AgentSetupTarget, domain: string, toolKey?: string) => Promise<{ ok: boolean; reason?: string; message?: string }>;
  checkAgentToolConnections?: (target: AgentSetupTarget, domain?: string, toolKey?: string) => Promise<{ ok: boolean; reason?: string; reportVerified?: boolean }>;
  openAgentSetup?: (target: AgentSetupTarget) => Promise<{ ok: boolean; reason?: string }>;

  openSetup?: () => Promise<{ ok: boolean; reason?: string }>;
  openAccountSetup?: () => Promise<{ ok: boolean; reason?: string }>;
  computerUsePermissionsStatus?: () => Promise<{
    supported: boolean;
    screenRecording: string;
    accessibility: string;
    ready: boolean;
  }>;
  checkComputerUseHealth?: (options?: { targetApp?: string }) => Promise<{
    supported: boolean;
    status: 'ready' | 'permission_missing' | 'helper_unhealthy' | 'capture_unavailable' | 'target_app_unavailable' | 'unavailable';
    failureCode: string | null;
    checkedAt: string;
    latencyMs: number;
    repairAttempted: boolean;
    repairSucceeded: boolean;
    features: {
      checkHealth: boolean;
      restartIfIdle: boolean;
      openPermissions: boolean;
      managedRuntime: boolean;
    };
  }>;
  restartComputerUse?: () => Promise<{
    ok: boolean;
    code?: string | null;
    status: string;
    repairAttempted: boolean;
    repairSucceeded: boolean;
  }>;
  openComputerUsePermissions?: (pane: 'screenRecording' | 'accessibility') => Promise<{ ok: boolean; code?: string }>;
  inspectProviderBrowserSession?: (domain: string) => Promise<{ ok: boolean; sessionConfirmed?: boolean; message?: string }>;
  connectAccount?: (domain: string) => Promise<{ ok: boolean; message?: string }>;
  verifyAccount?: (domain: string, expectedEmail?: string) => Promise<{ ok: boolean; reachable?: boolean; identity?: string | null; accountMatched?: boolean; message?: string }>;
  checkTool?: (key: string) => Promise<{ ok: boolean; installed?: boolean }>;
  installTool?: (key: string) => Promise<{ ok: boolean; installed?: boolean; alreadyInstalled?: boolean; message?: string }>;
  grantLocalPermissions?: (tools: string[]) => Promise<{ ok: boolean; added?: string[]; addedDirs?: string[]; error?: string }>;
  openKeySetup?: (provider: string, agentSlug?: string) => Promise<{ ok: boolean; error?: string }>;
  keysConfigured?: () => Promise<Record<string, boolean>>;
  // ── Vault settings surface (/settings/local-vault) — all optional: feature-
  // detect each one (absent = older app, calm fallback; REJECTED = real failure,
  // never render "ready"/"saved" off it). Reads are masked metadata only; the
  // two request* calls are DE-PRIVILEGING actions decided in a NATIVE dialog
  // owned by the desktop's main process — the page can ask, never perform.
  keysAvailable?: () => Promise<boolean>;
  keyProviders?: () => Promise<Record<string, { label: string; envVar?: string; scope?: string }>>;
  listKeys?: () => Promise<Array<{
    provider: string; label: string; envVar?: string | null; scope?: string | null;
    configuredAt: string | null; lastUsedAt?: string | null;
    grantedAgents: string[];
    grants?: Array<{ agentSlug: string; grantedAt: string | null; lastUsedAt: string | null }>;
  }>>;
  requestRevokeGrant?: (provider: string, agentSlug: string) => Promise<{ ok: boolean; cancelled?: boolean; error?: string }>;
  requestDeleteKey?: (provider: string) => Promise<{ ok: boolean; cancelled?: boolean; error?: string }>;
  // PER-AGENT grant booleans. keysConfigured is per-PROVIDER and therefore
  // cannot answer "may THIS agent use the saved key".
  keysGrantedFor?: (agentSlug: string) => Promise<Record<string, boolean>>;
  onKeysChanged?: (cb: (info: { provider: string }) => void) => () => void;
};

export function desktopBridge(): DesktopBridge | null {
  if (typeof window === 'undefined') return null;
  return (window as Window & { implexaDesktop?: DesktopBridge }).implexaDesktop ?? null;
}

// Bridge detection AFTER mount only. Reading the bridge during render makes the
// server HTML (no bridge) disagree with the desktop webview's first client
// render (bridge present) — a hydration mismatch that crashes the page with
// React's production "client-side exception" (the founder hit it clicking into
// an activation card). First paint always matches the server; the app-only
// buttons appear right after mount.
export function useDesktopBridge(): DesktopBridge | null {
  const [bridge, setBridge] = useState<DesktopBridge | null>(null);
  useEffect(() => { setBridge(desktopBridge()); }, []);
  return bridge;
}

export type KeyItem = { provider: string; label: string; scope?: string; envVar?: string | null; createUrl?: string | null; required?: boolean };

// THE WAITING STATE MUST NEVER TRAP (2026-07-18 founder report; the same P1 the
// #56 reviewer raised and I then reproduced here). Clicking "Add key" opens the
// LOCAL key-entry window and flips `awaiting` — but if the user closes that
// window WITHOUT saving, the desktop bridge sends no cancellation event, so
// nothing ever cleared `awaiting`: the button vanished and the row sat on
// "Waiting for save…" forever, with a full page reload the only way out.
//
// The real fix is a bridge-level cancel event, which needs a desktop release.
// These two rules fix it with the CURRENT installed app and stay correct once
// that event exists:
//   1. The action stays CLICKABLE while awaiting (re-opens the window) — the
//      user is never left without the control that got them here.
//   2. The wait self-expires, so a walked-away-from row returns to normal on
//      its own rather than lying about a save that is never coming.
const KEY_WAIT_TIMEOUT_MS = 90 * 1000;

type KeyFlags = Record<string, boolean>;

async function readFlags(read: () => Promise<KeyFlags> | undefined) {
  try {
    const flags = await read();
    return flags && typeof flags === 'object' && !Array.isArray(flags) ? flags : null;
  } catch { return null; }
}

// The checklist is a snapshot from the last reporting Mac. Both the API keys
// step and Tools must reflect the same current, agent-scoped native read. A
// keys:changed event only invalidates that read, never proves a grant.
export function useAgentKeyAccess(slug: string, target: string, enabled: boolean) {
  const bridge = useDesktopBridge();
  const scope = JSON.stringify([slug, target]);
  const revision = useRef(0);
  const [report, setReport] = useState<{
    scope: string; saved: KeyFlags | null; grants: KeyFlags | null;
  } | null>(null);
  const refresh = useCallback(async () => {
    const request = ++revision.current;
    setReport(null);
    if (!bridge || !enabled) return;
    const [saved, grants] = await Promise.all([
      readFlags(() => bridge.keysConfigured?.()),
      readFlags(() => bridge.keysGrantedFor?.(slug)),
    ]);
    if (request === revision.current) setReport({ scope, saved, grants });
  }, [bridge, enabled, scope, slug]);

  useEffect(() => {
    if (!enabled || !bridge) { setReport(null); return; }
    const unsubscribe = bridge.onKeysChanged?.(refresh);
    void refresh();
    return () => { ++revision.current; unsubscribe?.(); };
  }, [bridge, enabled, refresh]);

  const current = enabled && report?.scope === scope ? report : null;
  return {
    bridge, slug, scope, refresh,
    checking: enabled && !!bridge && !current,
    grants: current?.grants ?? null,
    saved(provider: string) {
      const value = current?.saved?.[provider];
      // A grant without a configured key is inconsistent. Do not suggest
      // buying a replacement based on two reads that disagree.
      if (value === false && current?.grants?.[provider] === true) return null;
      return typeof value === 'boolean' ? value : null;
    },
    ready(provider: string) {
      return current?.saved?.[provider] === true && current.grants?.[provider] === true;
    },
  };
}

export type AgentKeyAccess = ReturnType<typeof useAgentKeyAccess>;

// Only the packaged local window can authorize this agent. Keep the action
// available after a cancelled window, and poll only during the bounded wait.
function useKeyWindow(access: AgentKeyAccess, provider: string, onChanged?: () => void) {
  const { bridge, refresh, slug } = access;
  const ready = access.ready(provider);
  const [awaiting, setAwaiting] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const openLocal = async () => {
    if (!bridge?.openKeySetup) return;
    setNote(null);
    try {
      const r = await bridge.openKeySetup(provider, slug);
      if (r?.ok === true) { setAwaiting(true); return; }
      setNote(r?.error === 'vault_unavailable' ? 'Keychain unavailable on this Mac.' : 'Could not open key entry.');
    } catch { setNote('Could not open key entry.'); }
  };

  useEffect(() => {
    if (!awaiting || !ready) return;
    setAwaiting(false);
    onChanged?.();
  }, [awaiting, ready, onChanged]);

  useEffect(() => {
    if (!awaiting || ready) return;
    const interval = setInterval(refresh, 3000);
    const expiry = setTimeout(() => setAwaiting(false), KEY_WAIT_TIMEOUT_MS);
    return () => { clearInterval(interval); clearTimeout(expiry); };
  }, [awaiting, ready, refresh]);

  return { awaiting, note, openLocal };
}

export function KeyRow({ item, access, onChanged }: { item: KeyItem; access: AgentKeyAccess; onChanged: () => void }) {
  const { bridge, grants, checking, refresh } = access;
  const saved = access.saved(item.provider);
  const ready = access.ready(item.provider);
  const unknown = saved === null || (saved && typeof grants?.[item.provider] !== 'boolean');
  const { awaiting, note, openLocal } = useKeyWindow(access, item.provider, onChanged);
  return (
    <li>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-secondary text-ink-100">{item.label} API key{item.scope ? ` (${item.scope} only)` : ''}</span>
            {ready
              ? <span className="text-secondary text-state-ok">ready for this agent</span>
              : <span className="text-secondary text-state-needs">{checking ? 'Checking access…'
                : unknown ? (saved ? 'saved — couldn’t check this agent’s access' : 'Key status unavailable')
                : saved ? 'saved — not allowed for this agent yet' : 'not set'}</span>}
          </div>
          {note && <p role="status" className="text-secondary text-ink-500 mt-0.5 leading-snug">{note}</p>}
          {unknown && !checking && !awaiting && bridge?.keysGrantedFor && (
            <button type="button" onClick={refresh} className="text-action-accent hover:underline">Check again</button>
          )}
          {awaiting && <p className="text-secondary text-ink-500 mt-0.5 leading-snug">Waiting for you to confirm in the Tukido window — closed it? Hit Reopen.</p>}
        </div>
        {!ready && (
          <div className="flex-none flex items-center gap-1.5">
            {item.createUrl && saved === false && (
              <a href={item.createUrl} target="_blank" rel="noopener noreferrer" className="btn-outline text-secondary px-2.5 py-1">Create one</a>
            )}
            {bridge?.openKeySetup
              ? (
                <button type="button" onClick={openLocal} className="btn-outline text-ui px-2.5 py-1">
                  {awaiting ? 'Reopen' : saved === null ? 'Check key access' : saved ? 'Use saved key' : 'Add key'}
                </button>
              )
              : <span className="text-secondary text-ink-500">Check in the Tukido app</span>}
          </div>
        )}
      </div>
    </li>
  );
}

export function KeysList({ items, access, trustLine, onChanged }: { items: KeyItem[]; access: AgentKeyAccess; trustLine?: string; onChanged: () => void }) {
  return (
    <div className="mt-3 rounded-lg border border-ink-800 bg-ink-950/40 p-3">
      {trustLine && <p className="text-secondary text-ink-300 mb-2 leading-snug">🔒 {trustLine}</p>}
      <ul className="space-y-3">
        {items.map((it) => <KeyRow key={JSON.stringify([access.scope, it.provider])} item={it} access={access} onChanged={onChanged} />)}
      </ul>
      {!access.bridge?.openKeySetup && (
        <p className="text-reading text-ink-500 mt-2 ">
          Keys are stored locally on your Mac by the Tukido desktop app — open the app to add one. The agent still activates now; a key-dependent step will pause until it’s set.
        </p>
      )}
    </div>
  );
}

// The requirements panel owns readiness and only renders this action while
// access is missing or unknown. Never show a second, independent verdict.
export function InlineAddKeyButton({ provider, access }: { provider: string; access: AgentKeyAccess }) {
  const { awaiting, note, openLocal } = useKeyWindow(access, provider);
  if (!access.bridge?.openKeySetup) return null;
  const saved = access.saved(provider);
  const label = awaiting ? 'Waiting… — reopen'
    : saved === null ? 'Check key access' : saved ? 'Allow saved key' : 'Add API key';
  return (
    <>
      {note && <span role="status" className="text-secondary text-state-needs">{note}</span>}
      <button type="button" onClick={openLocal}
        title={awaiting ? 'Waiting for you to confirm in the Tukido window. Closed it? Click to reopen.' : undefined}
        className={`btn-outline flex-none text-ui whitespace-nowrap px-2.5 py-1 ${awaiting ? 'text-ink-500' : 'text-action-accent'}`}
      >
        {label}
      </button>
    </>
  );
}
