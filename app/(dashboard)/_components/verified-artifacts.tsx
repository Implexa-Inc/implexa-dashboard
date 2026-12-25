'use client';

/**
 * Files in a worker's markdown are claims. These are different: each item came
 * from run_artifacts after the desktop or explicit owner-operator verified
 * the file. Preserve the different provenance. Keep the distinction visible in the UI so a user never has to copy
 * a relative path from prose just to reach a delivered file.
 */

import { type ReactNode, useCallback, useEffect, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { UUID } from '@/lib/trainer-questions';
import type { VerifiedArtifactView } from '@/lib/run-artifact-projection';

// A production may include files from multiple runs. Keep each file bound to
// its own run rather than using the currently selected node's latest run.
export type VerifiedArtifact = VerifiedArtifactView & {
  artifactRunId?: string;
  production?: { digest: string | null; outsideReceipt: boolean };
};

const isPage = (file: VerifiedArtifact) => file.role === 'final_output' && /\.html?$/i.test(file.validatedPath);

type DesktopBridge = {
  openVerifiedHtml?: (runId: string, artifactId: string) => Promise<{ ok: boolean; error?: string }>;
  openPath?: (path: string) => Promise<{ ok: boolean; error?: string }> | void;
  revealPath?: (path: string) => Promise<{ ok: boolean; error?: string }> | void;
  localInputReauthorizationState?: (runId: string) => Promise<{
    ok?: boolean;
    applicable?: boolean;
    required?: boolean;
    label?: string;
    error?: string;
  }>;
  reauthorizeRunInputs?: (runId: string) => Promise<{
    ok?: boolean;
    recovered?: number;
    canceled?: boolean;
    error?: string;
  }>;
};

function size(bytes: number | null): string | null {
  if (bytes == null || bytes < 0) return null;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes >= 100 * 1024 * 1024 ? 0 : 1)} MB`;
}

function roleLabel(role: string | null): string {
  if (role === 'final_output') return 'Final output';
  if (role === 'qa_report') return 'QA evidence';
  if (role === 'receipt') return 'Receipt';
  if (role === 'source') return 'Source';
  return 'Verified file';
}

export default function VerifiedArtifacts({ artifacts, runId, progress=false, finished=false }: { artifacts: VerifiedArtifact[]; runId?: string; progress?: boolean; finished?:boolean }) {
  const router = useRouter();
  const [expanded, setExpanded] = useState(progress || (!finished && artifacts.some(isPage)));
  const [pageSupported, setPageSupported] = useState(false);
  const [refreshing, refresh] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [sourceReconnect, setSourceReconnect] = useState<{ required: boolean; label?: string } | null>(null);
  const [reconnecting, setReconnecting] = useState(false);
  const sourceAuthorityGeneration = useRef(0);
  const flash = (text: string) => {
    setMessage(text);
    window.setTimeout(() => setMessage(null), 2200);
  };
  const bridge = () => (window as Window & { implexaDesktop?: DesktopBridge }).implexaDesktop;
  useEffect(() => { setPageSupported(typeof bridge()?.openVerifiedHtml === 'function'); }, []);
  const canOpenPage = (file: VerifiedArtifact) => pageSupported && file.artifactId && (file.artifactRunId ?? runId);

  useEffect(() => {
    const state = bridge()?.localInputReauthorizationState;
    if (!runId || typeof state !== 'function') return;
    let active = true;
    const refreshSourceAuthority = () => {
      if (!active || document.visibilityState === 'hidden') return;
      const observedGeneration = ++sourceAuthorityGeneration.current;
      void state(runId).then((result) => {
        if (!active || observedGeneration !== sourceAuthorityGeneration.current
            || !result?.ok || result.applicable === false) return;
        setSourceReconnect({ required: result.required === true, label: result.label });
      }).catch(() => { /* The files card remains useful when the native check is unavailable. */ });
    };
    refreshSourceAuthority();
    window.addEventListener('focus', refreshSourceAuthority);
    window.addEventListener('tukido-continuation-reconnected',refreshSourceAuthority);
    document.addEventListener('visibilitychange', refreshSourceAuthority);
    return () => {
      active = false;
      sourceAuthorityGeneration.current += 1;
      window.removeEventListener('focus', refreshSourceAuthority);
      window.removeEventListener('tukido-continuation-reconnected',refreshSourceAuthority);
      document.removeEventListener('visibilitychange', refreshSourceAuthority);
    };
  }, [runId]);

  const reconnectSource = useCallback(async () => {
    const reconnect = bridge()?.reauthorizeRunInputs;
    if (!runId || typeof reconnect !== 'function') return;
    setReconnecting(true);
    sourceAuthorityGeneration.current += 1;
    setMessage('Select the original file. Tukido will verify every byte before restoring access.');
    try {
      const result = await reconnect(runId);
      if (result?.ok) {
        sourceAuthorityGeneration.current += 1;
        setSourceReconnect({ required: false });
        window.dispatchEvent(new window.Event('tukido-source-changed'));
        flash('Original source connected for this Desktop session — queued work can continue');
        refresh(() => router.refresh());
      } else if (!result?.canceled) {
        flash(result?.error === 'input_digest_mismatch'
          ? 'That file does not match the original source'
          : 'Could not verify the original source');
      } else {
        setMessage(null);
      }
    } catch {
      flash('Could not verify the original source');
    } finally {
      setReconnecting(false);
    }
  }, [runId, router]);
  const copyPath = async (artifact: VerifiedArtifact) => {
    try {
      await navigator.clipboard.writeText(artifact.validatedPath);
      flash('Full path copied — paste into Finder with ⌘⇧G');
    } catch {
      flash("Couldn't copy the path");
    }
  };

  const open = useCallback(async (artifact: VerifiedArtifact) => {
    if (isPage(artifact)) {
      const openPage = bridge()?.openVerifiedHtml;
      const ownerRun = artifact.artifactRunId ?? runId;
      // Old Desktop can substitute another index.html when this one is
      // missing. Never send a delivered page through that fallback.
      if (!openPage || !ownerRun || !artifact.artifactId) return copyPath(artifact);
      try {
        const result = await openPage(ownerRun, artifact.artifactId);
        if (result.ok) { flash('Opening page…'); return; }
        if (result.error === 'changed_since_validation') {
          setMessage('This page has changed since delivery. Check the file in Finder.');
          return;
        }
        if (result.error === 'unavailable') {
          setMessage('This page is missing from its original location. Restore the file on the Mac that created it.');
          return;
        }
        if (result.error === 'open_failed') {
          setMessage('The page was verified but could not open. Use Finder to choose a browser.');
          return;
        }
      } catch { /* No fallback to a path-based launch. */ }
      setMessage('Could not verify and open this page. Try again on the Mac that created it.');
      return;
    }
    const fn = bridge()?.openPath;
    if (typeof fn === 'function') {
      try {
        const result = await fn(artifact.validatedPath);
        if (!result || result.ok) { flash('Opening…'); return; }
      } catch { /* copy fallback below */ }
    }
    await copyPath(artifact);
  }, [runId]);

  const reveal = useCallback(async (artifact: VerifiedArtifact) => {
    const fn = bridge()?.revealPath;
    if (typeof fn === 'function') {
      try {
        const result = await fn(artifact.validatedPath);
        if (!result || result.ok) { flash('Revealing in Finder…'); return; }
      } catch { /* copy fallback below */ }
    }
    await copyPath(artifact);
  }, []);

  const provenanceUnavailable = artifacts.some(artifact => artifact.provenance === 'unavailable');
  const ownerRecovered = artifacts.length > 0 && artifacts.every(artifact => artifact.provenance === 'owner_operator');
  const finalCount = artifacts.filter((artifact) => artifact.role === 'final_output').length;
  const splitFinishedFiles=finished&&finalCount>0&&artifacts.length>finalCount;
  const renderFile=(artifact:VerifiedArtifact)=>(
            <li key={artifact.artifactId ?? artifact.validatedPath} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
              <div className={artifact.production ? 'min-w-[10rem] flex-1' : 'min-w-0 flex-1'}>
                <div className="truncate text-secondary text-ink-100" title={artifact.relativePath}>{artifact.relativePath.split('/').at(-1)}</div>
                <div className="mt-0.5 truncate text-secondary text-ink-500" title={artifact.relativePath}>
                  {artifact.provenance === 'owner_operator' ? 'Owner-recovered export' : artifact.provenance === 'unavailable' ? 'Saved file' : roleLabel(artifact.role)}{size(artifact.sizeBytes) ? ` · ${size(artifact.sizeBytes)}` : ''}
                </div>
                {artifact.production?.digest && <div className="text-secondary text-ink-400">
                  SHA-256 {artifact.production.digest.slice(0, 12)}…
                  {artifact.production.outsideReceipt && <span> · Not listed in the settlement receipt</span>}
                </div>}
                {isPage(artifact) && !canOpenPage(artifact) && (
                  <p className="mt-1 text-secondary text-ink-400">On the Mac that made this page, press ⌘⇧G in Finder and paste the copied path.</p>
                )}
                {artifact.production && !artifact.relativePath.includes('/') ? null : progress||finished?<details className="mt-1 text-secondary text-ink-500"><summary>File details</summary><p className="break-all font-mono">{artifact.relativePath}</p></details>:<div className="mt-0.5 truncate font-mono text-micro text-ink-500" title={artifact.relativePath}>{artifact.relativePath}</div>}
              </div>
              <div className="flex items-center gap-2 text-secondary">
                {artifact.production?.digest && artifact.artifactId && UUID.test(artifact.artifactId)
                  && artifact.artifactRunId && UUID.test(artifact.artifactRunId) && (
                  <Link
                    href={`/review/${encodeURIComponent(artifact.artifactRunId)}?artifact=${encodeURIComponent(artifact.artifactId)}&sha256=${encodeURIComponent(artifact.production.digest)}`}
                    prefetch={false}
                    aria-label={`Review ${artifact.relativePath.split('/').at(-1)}`}
                    className="text-action-accent hover:underline"
                  >Review</Link>
                )}
                <button type="button" onClick={() => void open(artifact)} className="rounded border border-emerald-500/40 px-2.5 py-1 text-state-ok hover:bg-emerald-500/10 text-state-ok">{isPage(artifact) ? canOpenPage(artifact) ? 'Open page' : 'Copy path' : 'Open'}</button>
                {(!isPage(artifact) || pageSupported) && <button type="button" onClick={() => void reveal(artifact)} className="rounded border border-ink-700 px-2.5 py-1 text-ink-300 hover:bg-ink-800">Finder</button>}
              </div>
            </li>

  );
  // The production header already supplies the count and producer. Keep all
  // delivered files visible with the same verified Open and Finder actions.
  if (artifacts.length && artifacts.every(file => file.production)) return (
    <>
      <ul aria-label="Final files" className="mt-3 divide-y divide-emerald-500/15 rounded-md border border-emerald-500/20 bg-ink-950/30">
        {artifacts.map(renderFile)}
      </ul>
      {message && <p className="mt-2 text-secondary text-ink-300" role="status">{message}</p>}
    </>
  );
  return (
    <section className={progress||finished?'run-files-progress':'mb-6 rounded-lg border border-emerald-500/35 bg-emerald-500/[0.06] p-4'} aria-label={progress?'Files so far':'Files and artifacts'}>
      {splitFinishedFiles&&<ul className="finished-primary-files" aria-label="Finished files">{artifacts.filter(artifact=>artifact.role==='final_output').map(renderFile)}</ul>}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-ui font-semibold text-ink-50">{ownerRecovered?'Saved export':provenanceUnavailable?'Saved files':finished?(artifacts.length>finalCount?'Also made':'Your files'):progress?'Files so far':<>Files &amp; artifacts</>}</h2>
          <p className="mt-1 text-reading text-ink-400">
            {artifacts.length
              ? provenanceUnavailable?'File provenance could not be checked. Open shows the saved local file.':ownerRecovered?'Verified by an owner-authorized operator. The interrupted execution remains ungraded.':finished?`${splitFinishedFiles?artifacts.length-finalCount:artifacts.length} ${((splitFinishedFiles?artifacts.length-finalCount:artifacts.length)===1)?'file':'files'} ready to open or download.`:`Checked on this Mac by Tukido · ${finalCount} final ${finalCount === 1 ? 'output' : 'outputs'} · ${artifacts.length} total`
              : progress?'Your checked files will appear here as the agent makes them.':'No verified files yet. Refresh after this run creates or validates files.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => refresh(() => router.refresh())}
            disabled={refreshing}
            className="rounded border border-ink-700 px-2.5 py-1 text-ui text-ink-300 hover:bg-ink-800 disabled:opacity-60"
          >
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
          {artifacts.length > 0 && (!finished||splitFinishedFiles) && (
            <button
              type="button"
              onClick={() => setExpanded((value) => !value)}
              aria-expanded={expanded}
              aria-controls="run-artifact-list"
              className="rounded border border-emerald-500/40 px-2.5 py-1 text-ui text-state-ok hover:bg-emerald-500/10 text-state-ok"
            >
              {expanded ? 'Hide files' : `View files (${splitFinishedFiles?artifacts.length-finalCount:artifacts.length})`}
            </button>
          )}
        </div>
      </div>
      {sourceReconnect?.required && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-500/30 bg-amber-500/[0.07] px-3 py-2.5">
          <p className="min-w-0 flex-1 text-reading text-ink-300">
            Tukido forgot the private source path after restarting. Reconnect {sourceReconnect.label || 'the original source'} to verify its exact bytes; the file stays on this Mac.
          </p>
          <button
            type="button"
            onClick={() => void reconnectSource()}
            disabled={reconnecting}
            className="rounded border border-amber-500/45 px-3 py-1.5 text-ui font-medium text-state-needs hover:bg-amber-500/10 disabled:opacity-60 text-state-needs"
          >
            {reconnecting ? 'Verifying source…' : 'Reconnect original source'}
          </button>
        </div>
      )}
      {(expanded||(finished&&!splitFinishedFiles)) && artifacts.length > 0 && (
        <ul id="run-artifact-list" className="mt-3 max-h-[28rem] overflow-y-auto divide-y divide-emerald-500/15 rounded-md border border-emerald-500/20 bg-ink-950/30">
          {artifacts.filter(artifact=>!splitFinishedFiles||artifact.role!=='final_output').map(renderFile)}
        </ul>
      )}
      {message && <p className="mt-2 text-secondary text-ink-300" role="status">{message}</p>}
    </section>
  );
}


/** The files and recovery record beneath the recovered result player. */
export function OwnerRecoveredExport({artifacts,runId,children}:{artifacts:VerifiedArtifact[];runId:string;children?:ReactNode}){
  return <section aria-label="Owner-recovered export">
    <VerifiedArtifacts artifacts={artifacts} runId={runId} finished/>
    {children&&<details className="proof-disclosure mb-6"><summary>Recovery record</summary><div className="mt-4">{children}</div></details>}
  </section>;
}
