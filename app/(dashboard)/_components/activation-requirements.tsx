'use client';

/**
 * <ActivationRequirements /> — "What this agent needs": provisioning shown DURING
 * activation, collapsing once genuinely satisfied.
 *
 * This is the panel that used to live permanently on Overview, showing a cost
 * badge and a "Get it ↗" link beside a row already reading "key ready".
 *
 * SATISFIED = KEY ON MACHINE **AND** GRANTED TO THIS AGENT. Both halves, always.
 * The server can only see the first: per-agent grants live in the local vault ACL
 * (~/.implexa/key-grants.json) and never leave the user's Mac. The first cut of
 * this panel treated the server's `keyOnMachine` as satisfaction outright, which
 * recreated the exact dead end PR #63 existed to remove — a brand-new Runway agent
 * read "Everything's set up on this Mac", the row collapsed, and the "Use saved
 * key" action was hidden with no way to authorize it. A row stays ACTIONABLE until
 * the grant actually exists.
 *
 * Unknown is not satisfied: if the bridge is absent (plain web) or the grant read
 * fails, the row stays visible and actionable. Showing an extra row costs a click;
 * hiding the only control strands the user.
 */

import { useEffect, useState } from 'react';
import { InlineAddKeyButton, useDesktopBridge, useAgentKeyAccess, type AgentKeyAccess, type KeyItem } from './api-key-row';
import { ProviderBrowserSignIn, usesProviderBrowserSession } from './provider-browser-sign-in';
import type { AgentRequirementsPayload, AgentMachineTools, AgentSetupTarget, AgentMacAccess } from '@/lib/activation';
import { apiKeyAccessReady, toolAccessReady, managedToolConnection } from '@/lib/activation-core';

export function DeclaredMachineTools({ tools, declarations = [] }: { tools?: AgentMachineTools | null; declarations?: AgentMachineTools['requirements'] }) {
  const rows = [...(tools?.requirements || []), ...declarations.filter(d => !tools?.requirements.some(t => t.label.toLowerCase() === d.label.toLowerCase()))];
  if (!rows.length) return null;
  return (
    <section className="rounded-lg border border-ink-800 p-4" aria-label="Declared local tools">
      <h2 className="text-ui font-medium text-ink-100">Declared local tools</h2>
      <p className="mt-1 text-secondary text-ink-500">Declared for this version.</p>
      <ul className="mt-3 space-y-2">
        {rows.map((tool) => (
          <li key={tool.id} className="flex items-center justify-between gap-3 text-secondary">
            <span className="text-ink-200">{tool.label}</span>
            <span className="text-secondary text-ink-500">{tool.kind === 'cli_auth' ? 'CLI sign-in · checked before run' : 'Local'}{tool.required ? '' : ' · optional'}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

type BrowserSession = NonNullable<AgentRequirementsPayload['services'][number]['browserSession']>;
type Service = AgentRequirementsPayload['services'][number];

function accessMode(s: Service) {
  return s.accessMode ?? (s.apiKeyRequired === false ? 'browser' : s.apiKeyRequired === true ? 'api' : 'unknown');
}

// Prefer the selected tool route. Older checklists may expose only the key step.
export function requiredApiKeyProviders(req: AgentRequirementsPayload | undefined, keys: KeyItem[]) {
  const services = req?.services ?? [];
  const required = services.flatMap(s => {
    const mode = accessMode(s);
    return s.provider && (mode === 'api' || mode === 'api_and_browser') && s.required !== false
      && s.apiKeyRequired !== false && (s.required || s.apiKeyRequired) ? [s.provider] : [];
  });
  for (const item of keys) {
    if (item.required && !services.some(s => s.provider === item.provider)) required.push(item.provider);
  }
  return required;
}

function reportLink(session: BrowserSession): string | null {
  const href = session.readRoute?.url;
  if (!href) return null;
  try {
    const url = new URL(href);
    return url.href === href && url.origin === `https://${session.domain}`
      && url.pathname !== '/' && !url.username && !url.password && !url.search && !url.hash ? href : null;
  } catch { return null; }
}

function BrowserSessionAccess({ session, target, managed = false, onVerified }: { session: BrowserSession; target?: AgentSetupTarget | null; managed?: boolean; onVerified: () => void | Promise<void> }) {
  const bridge = useDesktopBridge();
  const [opened, setOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  if (session.readRoute) {
    const href = reportLink(session);
    return href
      ? <a href={href} target="_blank" rel="noopener noreferrer" className="btn-outline text-ui px-2.5 py-1">Open report</a>
      : <p role="status" className="text-secondary text-state-needs">Report link unavailable. Open the report directly in your browser.</p>;
  }

  if (session.status === 'reachable' && (managed || !usesProviderBrowserSession(session.domain))) {
    return (
      <span className="text-secondary text-state-ok whitespace-nowrap">
        {managed ? '✓ Browser access ready' : `✓ signed in${session.identity ? ` as ${session.identity}` : ''}`}
      </span>
    );
  }
  if (!managed) return <ProviderBrowserSignIn key={session.domain} domain={session.domain} onVerified={onVerified} />;

  const openSignIn = async () => {
    if (!target || !bridge?.connectAgentTool) { setNote('Open the updated Tukido app to connect this tool.'); return; }
    setBusy(true); setNote(null);
    try {
      const out = await bridge.connectAgentTool(target, session.domain);
      if (!out?.ok) { setNote(out?.reason === 'desktop_busy' ? 'An agent is using this browser. Try when it finishes.'
        : 'Could not open this tool. Check setup and try again.'); return; }
      setOpened(true);
      setNote('Sign in, then select Verify in Tukido. You can leave the browser open.');
    } catch { setNote('Could not open the sign-in page.'); }
    finally { setBusy(false); }
  };
  const verify = async () => {
    if (!target || !bridge?.checkAgentToolConnections) { setNote('Check this tool from the updated Tukido app.'); return; }
    setBusy(true); setNote(null);
    try {
      const out = await bridge.checkAgentToolConnections(target);
      if (!out?.ok) { setNote(out?.reason === 'desktop_busy' ? 'An agent is using this browser. Try when it finishes.' : 'Connection not confirmed. Check the Tukido dialog.'); return; }
      await onVerified();
      setNote('Connection check finished.');
    } catch { setNote('Could not verify the account. Try again.'); }
    finally { setBusy(false); }
  };

  return (
    <div className="flex-none text-right">
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        <button type="button" onClick={openSignIn} disabled={busy} className="btn-outline text-ui px-2.5 py-1">
          {opened ? 'Reopen sign-in' : 'Use signed-in account'}
        </button>
        <button type="button" onClick={verify} disabled={busy} className="btn-outline text-ui px-2.5 py-1">Verify</button>
      </div>
      {note && <p role="status" className="text-secondary mt-1 max-w-56 leading-snug text-ink-500">{note}</p>}
    </div>
  );
}

export function ActivationRequirements({ req, slug, target, keyAccess, onBrowserVerified }: {
  req: AgentRequirementsPayload | undefined;
  slug: string;
  target?: AgentSetupTarget | null;
  keyAccess?: AgentKeyAccess;
  onBrowserVerified?: () => Promise<void>;
}) {
  const structured = ['machine_capability_contract', 'frozen_step_declarations'].includes(req?.source || '');
  const hasManagedOptionalTools = structured && !!req?.services.some(service => service.browserSession && (service.required === false || service.browserSession.required === false));
  const desktop = useDesktopBridge();
  const targetKey = target ? JSON.stringify([target.accountId, target.slug, target.versionId, target.requiredRouteClass]) : '';
  // Older checklists can declare a provider without an expandable API keys step.
  const standalone = useAgentKeyAccess(slug, targetKey, !keyAccess && !req?.unavailable &&
    !!req?.services?.some(s => s.provider && accessMode(s) !== 'browser' && (!structured || accessMode(s) !== 'unknown')));
  const access = keyAccess ?? standalone;
  const { grants } = access;
  const [toolReport, setToolReport] = useState<{ key: string; data: AgentMacAccess | null } | null>(null);
  useEffect(() => {
    let alive = true;
    if (!hasManagedOptionalTools || !target || !desktop?.agentSetupReadiness) { setToolReport(null); return; }
    desktop.agentSetupReadiness(target).then(data => { if (alive) setToolReport({ key: targetKey, data }); })
      .catch(() => { if (alive) setToolReport({ key: targetKey, data: null }); });
    return () => { alive = false; };
    // The key contains every target field; object identity must not retrigger reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [desktop, targetKey, hasManagedOptionalTools]);
  const refreshTools = async () => {
    if (target && desktop?.agentSetupReadiness) {
      try { setToolReport({ key: targetKey, data: await desktop.agentSetupReadiness(target) }); }
      catch { setToolReport({ key: targetKey, data: null }); }
    }
    await onBrowserVerified?.();
  };

  if (!req) return null;
  if (req.unavailable) return <p role="status" className="text-reading text-ink-500">Tool setup status is unavailable. Refresh to check again.</p>;
  const services = (req.services ?? []).map(original => {
    const saved = original.provider ? access.saved(original.provider) : null;
    const service = original.provider ? { ...original, keyOnMachine: saved === true, keysReadable: saved !== null } : original;
    if (!structured || !service.browserSession || service.browserSession.readRoute || (service.required !== false && service.browserSession.required !== false)) return service;
    const connection = managedToolConnection(toolReport?.key === targetKey ? toolReport.data : null, target, service.browserSession.domain);
    return { ...service, browserSession: { ...service.browserSession,
      status: connection?.status || 'unknown' as const, identity: connection?.identity || null, verifiedAt: connection?.verifiedAt || null } };
  });
  const tools = req.tools ?? [];
  if (!services.length && !tools.length) return null;

  // An API route needs BOTH halves. Browser-only providers use their separately
  // verified local-session route below, so a provider without a vault key can
  // still be ready without ever inventing an API-key requirement.
  const apiReady = (s: (typeof services)[number]) =>
    apiKeyAccessReady(s, grants);
  // New payloads say which route the workflow actually executes. Old payloads
  // retain the historical API-key behavior for a calm rolling upgrade.
  const satisfied = (s: (typeof services)[number]) => toolAccessReady(s, grants, structured);

  const outstanding = services.filter((s) => !satisfied(s));
  const ready = services.filter(satisfied);
  const reportsCheckedDuringRun = services.some(s => !!s.browserSession?.readRoute);
  const requiredOutstanding = outstanding.filter(s => s.required !== false && !s.browserSession?.readRoute);

  return (
    <div className="rounded-lg border border-ink-800 bg-ink-950/40 p-4">
      <div className="text-secondary font-semibold uppercase tracking-wide text-ink-500 mb-3">Tools</div>

      {requiredOutstanding.length === 0 && !reportsCheckedDuringRun && (
        <p className="text-reading text-state-ok mb-3">{outstanding.length ? 'Required service connections are ready. Unconnected optional tools will be skipped.' : 'Everything’s set up for this agent.'}</p>
      )}
      <ul className="space-y-3">
          {services.map((s) => {
            // The key exists but THIS agent isn't allowed it yet — a grant, not a
            // purchase. Never send the user off to buy a second key.
            const needsGrantOnly = !!s.provider && s.keysReadable !== false && s.keyOnMachine;
            const mode = accessMode(s);
            // A browser-route tool needs a signed-in session, not a key — whether
            // or not the backend registered a verifiable session for it. Veed (no
            // provider, no session widget) still belongs here: it must read
            // "uses your browser", never a cost badge + "Get it" link.
            const browserOnly = mode === 'browser';
            const unknownAccess = structured && mode === 'unknown';
            const keyReady = !browserOnly && !unknownAccess && apiReady(s);
            const unknownGrant = s.provider && needsGrantOnly && typeof grants?.[s.provider] !== 'boolean';
            const isReady = satisfied(s);
            const mixed = mode === 'api_and_browser' && s.required === true;
            const routeLabel = mixed && s.apiKeyRequired === false && s.browserSession?.required === true
              ? 'Browser sign-in required · API key optional'
              : mixed && s.apiKeyRequired === true && s.browserSession?.required === false
                ? 'API key required · Browser sign-in optional' : null;
            return (
              <li key={s.key} className={`flex items-start justify-between gap-3${s.browserSession?.readRoute ? ' flex-wrap' : ''}`}>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-secondary text-ink-100">{s.name}</span>
                    <span className="text-secondary text-ink-500">{routeLabel ?? (s.required === false ? 'Optional' : s.browserSession?.readRoute ? 'Required to run' : 'Required')}</span>
                    {/* Cost is only news if they still have to go get it. */}
                    {!isReady && !needsGrantOnly && !browserOnly && !unknownAccess && s.keysReadable !== false && (
                      <span className="text-secondary px-1.5 py-0.5 rounded bg-amber-500/10 text-state-needs uppercase tracking-wide">
                        {s.cost}
                      </span>
                    )}
                  </div>
                  {browserOnly ? (
                    <p className="text-secondary text-ink-500 mt-0.5">
                      {s.browserSession?.readRoute ? 'Stay signed in to this report in the browser you use with Tukido. Access is checked during each run.' : 'Uses your signed-in browser.'}
                    </p>
                  ) : unknownAccess ? (
                    <p className="text-secondary text-ink-500 mt-0.5">
                      This agent declares {s.name}, but its access route needs clarification in Edit Agent.
                    </p>
                  ) : s.keysReadable === false || unknownGrant ? (
                    <p role="status" className="text-secondary text-ink-500 mt-0.5">
                      {access.checking ? 'Checking key access…' : !access.bridge?.keysGrantedFor
                        ? 'Key access unverified. Open the updated Tukido app to check.'
                        : <>{unknownGrant ? 'Key saved. Couldn’t check this agent’s access.' : 'Key status unavailable.'}{' '}
                          <button type="button" onClick={access.refresh} className="text-action-accent hover:underline">Check again</button></>}
                    </p>
                  ) : keyReady ? (
                    <p className="text-secondary text-ink-500 mt-0.5">Key saved on this Mac and allowed for this agent.</p>
                  ) : needsGrantOnly ? (
                    <p className="text-secondary text-ink-500 mt-0.5">
                      Key already saved on this Mac. No paste needed — just allow this agent to use it.
                    </p>
                  ) : s.alsoCovers?.length ? (
                    <p className="text-secondary text-ink-500 mt-0.5">Also covers {s.alsoCovers.join(', ')}</p>
                  ) : s.alt ? (
                    <p className="text-secondary text-ink-500 mt-0.5">or use {s.alt} instead</p>
                  ) : null}
                  {!isReady && s.required === false && <p className="text-secondary text-ink-500 mt-0.5">If unavailable at run time, this optional tool is skipped. The agent will use its fallback.</p>}
                </div>
                <div className="flex-none flex items-center gap-1.5">
                  {s.browserSession && <BrowserSessionAccess key={`${target?.versionId}:${s.key}`} session={s.browserSession} target={target} managed={structured && (s.required === false || s.browserSession.required === false)} onVerified={refreshTools} />}
                  {s.provider && !browserOnly && !unknownAccess && !keyReady && (
                    <InlineAddKeyButton key={JSON.stringify([access.scope, s.provider])} provider={s.provider} access={access} />
                  )}
                  {keyReady && <span className="text-secondary text-state-ok whitespace-nowrap">✓ key allowed</span>}
                  {/* Suppress "Get it" once a key exists — that was the original
                      complaint: being invited to buy something you already own. */}
                  {!keyReady && !needsGrantOnly && !browserOnly && !unknownAccess && !(mixed && s.apiKeyRequired === false) && s.keysReadable !== false && s.url && (
                    <a href={s.url} target="_blank" rel="noopener noreferrer" className="btn-outline text-secondary px-2.5 py-1">Get it ↗</a>
                  )}
                </div>
              </li>
            );
          })}
        </ul>

      {ready.length > 0 && outstanding.length > 0 && (
        <p className="text-secondary text-state-ok mt-3">Ready: {ready.map((s) => s.name).join(', ')}</p>
      )}
      {tools.length > 0 && (
        <p className="text-secondary text-ink-500 mt-2">
          Installs for you on first run: {tools.map((t) => t.name).join(', ')}
        </p>
      )}
    </div>
  );
}
