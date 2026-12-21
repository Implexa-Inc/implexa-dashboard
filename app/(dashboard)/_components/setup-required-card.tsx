'use client';

/**
 * <SetupRequiredCard /> — "Setup required before this agent can run." (backend 0346)
 *
 * Shown IMMEDIATELY at the Run click when the backend's admission call refuses.
 * Lists each requirement with its state ("Higgsfield CLI — Not installed"),
 * names WHICH computer was checked, and offers exactly three actions:
 *   • Open setup in Implexa — the in-app setup page FOR THAT COMPUTER (install/
 *     sign-in are the user's explicit clicks there; nothing is installed or
 *     captured silently);
 *   • Recheck — asks the Desktop (when this page runs inside it, on that same
 *     computer) to re-probe and re-attest, then asks the BACKEND for the
 *     decision again, for the SAME machine the card was raised for. On admission
 *     the SAME action continues, once (onAdmitted).
 *   • Cancel — nothing was queued; nothing to undo.
 * A measured storage shortage can also open the native storage review.
 *
 * The Dashboard never decides readiness: `recheck` is the backend's answer.
 */

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { callBackend } from '@/lib/api';
import { blockingItems, isMachineId, isStorageShortage, machineCopy, parseSetupRequired, parseVersionContractRefusal, setupReasonCopy, setupTargetFor, videoToolsStorageCard,
  VIDEO_TOOLS_STORAGE_REASON, type NativeVideoToolsResult, type SetupRequiredCard as Card } from '@/lib/setup-required';

type Bridge = {
  openStorageReview?: (machineId: string) => Promise<{ ok: boolean }>;
  recheckMachineCapabilities?: () => Promise<{ ok: boolean; reason?: string | null; machineId?: string | null }>;
  executionMachineId?: () => Promise<string>;
  prepareRunMediaTools?: (target: { slug: string; versionId: string; machineId: string }) => Promise<NativeVideoToolsResult>;
};
function bridge(): Bridge | null {
  if (typeof window === 'undefined') return null;
  return (window as unknown as { implexaDesktop?: Bridge }).implexaDesktop || null;
}

/** Opens a native review only. No list, paths or cleanup privileges cross the bridge. */
export function StorageRecovery({ machineId, shortfall, disabled = false }: {
  machineId: string | null | undefined; shortfall?: string; disabled?: boolean;
}) {
  const [opening, setOpening] = useState(false);
  const [status, setStatus] = useState('');
  const pending = useRef(false);
  async function review() {
    if (pending.current || disabled) return;
    pending.current = true;
    setOpening(true);
    setStatus('');
    try {
      const native = bridge();
      if (!native) {
        setStatus('On the selected Mac, open Tukido’s menu bar icon and choose Storage… → Show what would be removed.');
        return;
      }
      const here = await native.executionMachineId?.();
      // Only an explicitly local installed-runtime check has no machine target.
      const selected = machineId === undefined ? here : machineId;
      if (!isMachineId(selected) || here !== selected) {
        setStatus('Open Tukido on the Mac named above to review its storage.');
        return;
      }
      if (!native.openStorageReview) {
        setStatus('In the Mac menu bar, click the Tukido icon and choose Storage… → Show what would be removed.');
        return;
      }
      const result = await native.openStorageReview(selected);
      if (!result?.ok) throw new Error();
      setStatus('Review the list in Tukido Storage. Return here to check free space again.');
    } catch {
      setStatus('Couldn’t open the review. On the selected Mac, choose Storage… from Tukido’s menu bar icon.');
    } finally {
      pending.current = false;
      setOpening(false);
    }
  }
  return <div className="mt-3 min-w-0 text-secondary" data-testid="storage-recovery">
    {typeof shortfall === 'string' && /^[0-9]{1,10}(?:\.[0-9])? (?:GiB|MiB|KiB|B)$/.test(shortfall)
      && <p className="mb-2 font-medium text-ink-100">Free at least {shortfall} more on this drive.</p>}
    <div className="flex flex-wrap items-start gap-2">
      <button type="button" data-action="free_disk" className="btn-success max-w-full px-3 py-1.5 text-ui disabled:opacity-60" disabled={disabled || opening} onClick={review}>
        {opening ? 'Opening review…' : 'Find removable Tukido files'}
      </button>
      <details className="min-w-0 flex-1 basis-40">
        <summary className="cursor-pointer px-1 py-1.5 text-ui underline">Free space manually</summary>
        <p className="mt-1">On the selected Mac, open System Settings → General → Storage. Move large files you no longer need to another drive. If you delete files, review the Trash before emptying it.</p>
      </details>
    </div>
    <p className="mt-1 text-ink-400">Reviewing files won’t delete anything or start a run.</p>
    {status && <p role="status" className="mt-2 text-ink-200">{status}</p>}
  </div>;
}

export default function SetupRequiredCard({ card: current, onUpdated, slug = null, workflowVersionId = null, preAdmit = false, onAdmitted, onCancel }: {
  card: Card;
  onUpdated: (next: Card) => void;
  /** The agent this surface acts on. Falls back to the agent the backend named on the card. */
  slug?: string | null;
  /** The FROZEN version (a continuation's run version). Falls back to the card's. */
  workflowVersionId?: string | null;
  /** Run only: ask /me/run-admission before retrying. A continuation retries its
   *  own request instead — the request re-runs admission for the run's frozen version. */
  preAdmit?: boolean;
  /** Continue the ORIGINAL action — same note, same inputs, on the SAME machine — exactly once. */
  onAdmitted: (machineId: string | null) => void | Promise<void>;
  onCancel: () => void;
}) {
  const [checking, setChecking] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  // Two refs, both SYNCHRONOUS (set before the first await): a second click
  // that lands while a check is in flight — React state has not re-rendered
  // the disabled button yet — must not start a second admission, and must
  // never continue the same action twice. `checking` (state) only drives the
  // label; `inFlightRef` is the guard.
  const inFlightRef = useRef(false);
  const admittedRef = useRef(false);
  const supabase = createClient();
  const router = useRouter();
  const inApp = !!bridge();
  const target = setupTargetFor(current, { slug, workflowVersionId });
  const storage = current.machine.online && ['required_capability_not_ready', VIDEO_TOOLS_STORAGE_REASON].includes(current.reason)
    ? blockingItems(current).find(isStorageShortage) : undefined;

  async function recheck() {
    if (inFlightRef.current || admittedRef.current) return;
    inFlightRef.current = true;
    setChecking(true);
    setNote(null);
    // THE machine this card was raised for. Recheck asks about it — not about
    // whichever computer is answering the bridge right now.
    const machineId: string | null = current.machine.id;
    const storageRecheck = preAdmit && current.reason === VIDEO_TOOLS_STORAGE_REASON;
    try {
      const native = bridge();
      if (storageRecheck) {
        const selected = await native?.executionMachineId?.().catch(() => null);
        if (!native?.prepareRunMediaTools || !native.recheckMachineCapabilities || !target?.workflowVersionId ||
            !machineId || selected !== machineId || current.agent?.slug !== target.slug ||
            current.agent.workflow_version_id !== target.workflowVersionId) {
          setNote('Open Tukido on the computer named here and recheck.');
          return;
        }
        const prepared = await native.prepareRunMediaTools({
          slug: target.slug, versionId: target.workflowVersionId, machineId,
        }).catch(() => ({ ok: false }));
        if (!prepared.ok) {
          const updated = videoToolsStorageCard(current, prepared);
          if (updated) onUpdated(updated);
          else setNote('Tukido could not prepare the video tools. Try rechecking again.');
          return;
        }
      }
      if (native?.recheckMachineCapabilities) {
        // Only this computer can re-probe itself: ask the bridge to re-probe
        // when it IS the selected machine (or the card named none).
        const bridgeMachine = native.executionMachineId ? await native.executionMachineId().catch(() => null) : null;
        if (storage && (!machineId || bridgeMachine !== machineId)) {
          setNote('Recheck in Tukido on the selected Mac so it can measure the drive again.');
          return;
        }
        if (!machineId || !bridgeMachine || bridgeMachine === machineId) {
          const r = await native.recheckMachineCapabilities().catch(() => ({ ok: false, reason: 'recheck_failed', machineId: null }));
          if (!r.ok || (storage && r.machineId !== machineId)) {
            setNote('The Tukido app could not re-check this computer. Make sure it is signed in, then try again.');
            if (storage) return;
          }
        } else {
          setNote(`This check is for ${machineCopy(current)}. Open Tukido on that computer to re-probe it; its last report is used here.`);
          if (storageRecheck) return;
        }
      }
      if (storage && !native?.recheckMachineCapabilities) {
        setNote('Open Tukido on the selected Mac to recheck its free space.');
        return;
      }
      if (admittedRef.current) return;
      if (!preAdmit || !target) {
        // A continuation (or an agent this surface cannot name): retry the
        // original action once; the backend re-runs admission for the frozen
        // version at request birth and answers 409 again if setup is still
        // incomplete, which lands back in this modal.
        admittedRef.current = true;
        await onAdmitted(machineId);
        return;
      }
      const { data: { session } } = await supabase.auth.getSession();
      const res = await callBackend('/api/v2/me/run-admission', {
        jwt: session?.access_token, method: 'POST',
        body: { workflowSlug: target.slug, ...(target.workflowVersionId ? { workflowVersionId: target.workflowVersionId } : {}), ...(machineId ? { executionMachineId: machineId } : {}) },
      });
      if (storage && res?.machine?.id !== machineId) {
        setNote('Couldn’t confirm free space on the selected Mac. Recheck there.');
        return;
      }
      if (admittedRef.current) return;
      if (res?.ok === true && res?.admitted === true) {
        admittedRef.current = true;
        await onAdmitted(machineId);
        return;
      }
      setNote('Tukido could not confirm readiness. Try again in a moment.');
    } catch (e) {
      const next = parseSetupRequired(e);
      if (next) { onUpdated(next); return; }
      // A Recheck can learn the VERSION is incomplete; say so, not the status code.
      const versionContract = parseVersionContractRefusal(e);
      setNote(versionContract ? versionContract.message : (e instanceof Error ? e.message : 'Recheck failed.'));
    } finally {
      inFlightRef.current = false;
      setChecking(false);
    }
  }

  function openSetup() {
    // The real agent, frozen version and selected machine — never a guessed
    // path. If nothing names the agent, say so instead of navigating.
    if (!target) {
      setNote('Tukido could not tell which agent this setup is for. Open the agent’s page and run it from there to see its setup.');
      return;
    }
    if (inApp) { router.push(target.path); return; }
    // Plain web: hand off to the app, which routes the same path in-app.
    window.location.href = target.appUrl;
  }

  const blocking = blockingItems(current);
  const optional = current.items.filter((item) => !item.required);
  const passed = storage ? current.items.filter(item => item.state === 'ready') : [];
  return (
    <div className="text-secondary" data-testid="setup-required-card">
      <p className="text-ink-100">{setupReasonCopy(current)}</p>
      <p className="mt-2 text-secondary text-ink-400" data-testid="setup-required-machine">Checking: <span className="text-ink-200">{machineCopy(current)}</span></p>
      <ul className="mt-3 flex flex-col gap-1.5" data-testid="setup-required-items">
        {current.items.filter(item => !storage || item.state !== 'ready').map((item) => {
          const ready = item.state === 'ready';
          const fallback = item.state === 'fallback';
          return (
            <li key={item.id} className="flex flex-wrap items-start justify-between gap-2 rounded-md border border-ink-800 px-3 py-2">
              <div className="min-w-0">
                <div className="text-ink-100">{item.label}{item.required ? '' : <span className="ml-1 text-secondary text-ink-500">optional</span>}</div>
                {!ready && !fallback && item.id !== 'disk_capacity' && item.setupTitle ? <div className="text-secondary text-ink-500">{item.setupTitle}</div> : null}
                {fallback && item.fallback ? <div className="text-secondary text-ink-500">Will use: {item.fallback} (reduced output)</div> : null}
              </div>
              <div className={`min-w-0 text-secondary ${ready ? 'text-success-600 dark:text-success-400' : fallback ? 'text-ink-400' : 'text-state-fail'}`}>
                {item.id === 'disk_capacity' ? item.stateLabel : `${item.label} — ${item.stateLabel}`}
              </div>
              {storage === item && <div className="basis-full"><StorageRecovery key={current.machine.id} machineId={current.machine.id}
                shortfall={item.diskShortfall} disabled={checking} /></div>}
            </li>
          );
        })}
      </ul>
      {passed.length > 0 && <details className="mt-3 text-ink-300">
        <summary className="cursor-pointer">{passed.length} other {passed.length === 1 ? 'check passed' : 'checks passed'}</summary>
        <ul className="mt-1 pl-4">{passed.map(item => <li key={item.id}>{item.label} — {item.stateLabel}</li>)}</ul>
      </details>}
      {blocking.length === 0 && optional.length ? (
        <p className="mt-2 text-secondary text-ink-500">Only optional items are limited; they use their declared fallback.</p>
      ) : null}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" className={storage ? 'text-ui underline px-1 py-1.5' : 'btn-success text-ui px-3 py-1.5'} onClick={openSetup}>Open setup in Tukido</button>
        <button type="button" disabled={checking} className="btn-outline text-ui px-3 py-1.5 disabled:opacity-60" onClick={recheck}>
          {checking ? 'Rechecking…' : 'Recheck'}
        </button>
        <button type="button" disabled={checking} className="text-ui text-ink-500 hover:underline disabled:opacity-60" onClick={onCancel}>Cancel</button>
      </div>
      <p className="mt-3 text-reading text-ink-500">{storage ? 'If the check passes, your original request will continue.' : 'Sign in directly with the provider if prompted.'}</p>
      {note ? <p className="mt-2 text-secondary text-state-fail">{note}</p> : null}
    </div>
  );
}
