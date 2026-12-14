'use client';

/**
 * New review + the local recordings library (spec §3.1, §3.2). NET NEW.
 *
 * Every Desktop interaction goes through `createReviewRecorderClient` — this file never
 * touches `window.implexaDesktop` and never handles a path: it sends recording ids and
 * the microphone choice, nothing else. The Desktop opens its own recorder window (picker,
 * countdown, control bar); this page only starts it and reflects its state.
 */

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Modal from '../../_components/modal';
import {TrainingInfo} from '../../training/[slug]/training-workspace';
import {
  ACTIVE_STATE_LABELS, RECORD_NOTICE, RECORDING_STATE_LABELS, createReviewRecorderClient, failureMessage,
  chatRecordingAvailability, formatBytes, formatRecordingDuration, recordingPlayerHref as playerHref, recorderAvailability, recorderErrorMessage,
  recoverAction, recorderStartFailureMessage,
  type ActiveRecording, type LibraryUsage, type RecorderAvailability, type RecordingSummary, type RecorderStartFailure,
} from '@/lib/review-recorder';



const STATE_BADGE: Record<RecordingSummary['state'], string> = {
  recording: 'bg-rose-500/15 text-state-fail',
  finalizing: 'bg-sky-500/15 text-state-running',
  ready: 'bg-emerald-500/15 text-state-ok',
  interrupted: 'bg-amber-500/15 text-state-needs',
  failed: 'bg-rose-500/15 text-state-fail',
};

export type RecorderComposerTools={recordScreen:React.ReactNode; recordingOptions:React.ReactNode; recordingStatus:React.ReactNode};

export default function NewReview({ownerId,trainingSlug,presentation='review',onTrainingUpload,uploadDisabled=false,uploadStatus,onRecordingReady,onRecordingStarted,renderTools,recordButtonRef,chatPurpose='Coach'}:{recordButtonRef?:React.RefObject<HTMLButtonElement>;renderTools?:(tools:RecorderComposerTools)=>React.ReactNode;ownerId:string;trainingSlug?:string;presentation?:'review'|'training';onTrainingUpload?:()=>void;onRecordingReady?:(recordingId:string)=>void;onRecordingStarted?:(recordingId:string)=>void;uploadDisabled?:boolean;uploadStatus?:string;chatPurpose?:'Build'|'Work'|'Coach'}) {
  const router = useRouter();
  const onReadyRef=useRef(onRecordingReady);onReadyRef.current=onRecordingReady;
  const recordingHref=(id:string)=>playerHref(id)+(trainingSlug?`?trainingSlug=${encodeURIComponent(trainingSlug)}`:'');
  // Through a ref, so the refresh callback (and the subscription keyed on it) stays
  // stable even where the router object is not.
  const routerRef = useRef(router);
  routerRef.current = router;
  const client = useMemo(() => createReviewRecorderClient(undefined,ownerId), [ownerId]);
  // Read after mount: the bridge exists only in the Desktop window, never during SSR.
  const [availability, setAvailability] = useState<RecorderAvailability | null>(null);
  const [recordings, setRecordings] = useState<RecordingSummary[] | null>(null);
  const [library, setLibrary] = useState<LibraryUsage | null>(null);
  const [active, setActive] = useState<ActiveRecording | null>(null);
  const [microphone, setMicrophone] = useState(true);
  // Per-operation busy keys ('record', 'upload', 'recover:<id>', 'delete:<id>'): a long
  // import must not lock Record or another row's buttons.
  const [inFlight, setInFlight] = useState<ReadonlySet<string>>(() => new Set());
  const inFlightRef = useRef(new Set<string>());
  const [unreadable, setUnreadable] = useState(0);
  const refreshSeq = useRef(0);
  const [error, setError] = useState<string | null>(null);
  const [startFailure, setStartFailure] = useState<RecorderStartFailure | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // The recording this page started: when it becomes ready, open it (spec §3.2 step 4).
  const startedRef = useRef<string | null>(null);
  const [trainingRecording,setTrainingRecording]=useState<RecordingSummary|null>(null);

  const refresh = useCallback(async () => {
    // Events, focus and actions all refresh; an older answer must not overwrite a newer one.
    const seq = ++refreshSeq.current;
    try {
      const [listed, status] = await Promise.all([client.list(), client.status()]);
      if (seq !== refreshSeq.current) return;
      setRecordings(listed.recordings);
      setUnreadable(listed.unreadable);
      setLibrary(listed.library);
      setActive(status.active);
      setLoadError(null);
      const started = startedRef.current;
      const result=started?listed.recordings.find(r=>r.recordingId===started):null;
      if(result&&presentation==='training'&&['ready','failed','interrupted'].includes(result.state)){
        startedRef.current=null;
        if(result.state==='ready'){
          if(chatPurpose==='Coach'){
            if(onReadyRef.current)onReadyRef.current(result.recordingId);else routerRef.current.push(recordingHref(result.recordingId));
          }
        }
        else setTrainingRecording(result);
      }else if(result?.state==='ready'){
        startedRef.current=null;routerRef.current.push(recordingHref(result.recordingId));
      }
    } catch (caught) {
      if (seq !== refreshSeq.current) return;
      setLoadError(recorderErrorMessage(caught) ?? 'Your recordings library could not be read just now.');
    }
  }, [client,trainingSlug,presentation,chatPurpose]);

  useEffect(() => {
    const a = chatPurpose==='Coach'?recorderAvailability():chatRecordingAvailability();
    setAvailability(a);
    if (a.state !== 'ready') return;
    void refresh();
    const off = client.subscribe((change) => {
      if (change.origin!=='voice_note' && change.state === 'start_failed' && change.failure) {
        startedRef.current = null;
        setStartFailure(change.failure);
      }
      void refresh();
    });
    const onFocus = () => { void refresh(); };
    window.addEventListener('focus', onFocus);
    return () => { off(); window.removeEventListener('focus', onFocus); };
  }, [client, refresh, chatPurpose]);

  async function work(key: string, fn: () => Promise<void>) {
    if (inFlightRef.current.has(key)) return;
    inFlightRef.current.add(key);
    setInFlight(new Set(inFlightRef.current)); setError(null);
    try { await fn(); }
    catch (caught) { setError(recorderErrorMessage(caught)); }
    finally { inFlightRef.current.delete(key); setInFlight(new Set(inFlightRef.current)); }
  }
  const busy = (key: string) => inFlight.has(key);

  const record = () => work('record', async () => {
    setTrainingRecording(null);
    const { recordingId } = await client.start(microphone);
    startedRef.current = recordingId;
    onRecordingStarted?.(recordingId);
    await refresh();
  });
  const upload = () => work('upload', async () => {
    const destination=onReadyRef.current;
    try {
      const { recordingId } = await client.importVideo();
      if(presentation==='training'&&destination)destination(recordingId);
      else router.push(recordingHref(recordingId));
    } finally {
      // A failed copy stays in the library (listed as failed), so show it.
      void refresh();
    }
  });
  const recover = (id: string) => work(`recover:${id}`, async () => { await client.recover(id); await refresh(); });
  const remove = (id: string) => work(`delete:${id}`, async () => { await client.remove(id); await refresh(); });

  const ready = availability?.state === 'ready';
  const recorderBusy = active !== null;
  const activeLabel=active?.origin==='voice_note'?(active.state==='recording'?'Recording voice note…':active.state==='finalizing'?'Saving voice note…':'Opening voice note…'):active?ACTIVE_STATE_LABELS[active.state]:'';

  const startFailureDialog=(<Modal open={startFailure !== null} onClose={() => setStartFailure(null)} title="Recording did not start">
        {startFailure && <>
          <p>{recorderStartFailureMessage(startFailure)}</p>
          <details className="mt-3 text-secondary text-ink-400">
            <summary>Diagnostic details</summary>
            <p>{startFailure.phase} / {startFailure.errorName} / {startFailure.reason}</p>
          </details>
        </>}
      </Modal>);
  if(presentation==='training'){
    const openingRecorder = busy('record');
    const needsPermission = active?.state === 'permission_required';
    const recordingScreen = active?.state === 'recording' && active.origin !== 'voice_note';
    const iconOnly = !!renderTools && !needsPermission;
    let recordLabel = renderTools ? 'Record screen' : '◉ Record';
    if (renderTools && recordingScreen) recordLabel = 'Screen recording in progress';
    if (needsPermission) recordLabel = 'Open permission setup';
    if (openingRecorder) recordLabel = 'Opening recorder…';
    const recordScreen = <button
      ref={recordButtonRef}
      type="button"
      aria-label={iconOnly ? recordLabel : undefined}
      title={iconOnly ? recordLabel : undefined}
      data-recording={iconOnly && recordingScreen ? '' : undefined}
      disabled={!ready || !ownerId || openingRecorder || (recorderBusy && (active?.origin === 'voice_note' || !needsPermission))}
      onClick={() => void record()}
      className={iconOnly ? 'chat-icon-button' : 'btn-outline disabled:opacity-40'}
    >
      {iconOnly ? <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="12" cy="12" r="3" />
      </svg> : recordLabel}
    </button>;
    const uploadControl=<button type="button" disabled={uploadDisabled||!!uploadStatus||busy('upload')||(!onTrainingUpload&&!ready)} onClick={()=>onTrainingUpload?onTrainingUpload():void upload()} className="inline-flex items-center gap-2 rounded-lg border border-ink-700 px-4 py-2.5 text-ui text-ink-200 hover:border-ink-500 disabled:opacity-40">{uploadStatus?`${uploadStatus}…`:busy('upload')?'Opening your example…':renderTools?'Upload a recording':'↑ Upload'}</button>;
    const savedRecordings=<details className="relative text-secondary text-ink-400"><summary className="cursor-pointer rounded-lg border border-ink-700 px-4 py-2.5 hover:border-ink-500">Saved recordings</summary><div className={renderTools?"p-2":"absolute left-0 top-full z-20 mt-2 w-72 max-w-[80vw] rounded-xl border border-ink-700 bg-ink-950 p-3 shadow-xl"}><ul className="max-h-64 space-y-1 overflow-y-auto">{recordings?.map(r=><li key={r.recordingId}><button type="button" className="w-full rounded-lg px-3 py-2 text-left hover:bg-ink-800/50" onClick={event=>{event.currentTarget.closest('details')?.removeAttribute('open');if(onRecordingReady)onRecordingReady(r.recordingId);else router.push(recordingHref(r.recordingId));}}><span className="block text-ink-200">{r.title||'Recording'}</span><span className="text-secondary text-ink-500">{formatRecordingDuration(r.durationMs)} · {r.state}</span></button></li>)}</ul>{recordings?.length===0&&<p className="px-3 py-2 text-secondary">No recordings yet.</p>}{loadError&&<p role="status" className="px-3 py-2 text-secondary text-state-needs">{loadError}</p>}</div></details>;
    const recordingStatus=<>
      {startFailureDialog}
    {renderTools&&<p className="text-secondary text-ink-500">Screen recording includes your microphone and stays on this Mac.</p>}
    {chatPurpose==='Coach'&&<TrainingInfo label="About recording and uploads"><span data-testid="record-notice">{RECORD_NOTICE}</span> Recording includes your microphone. The source stays on this Mac; selected feedback and evidence are used to propose training for your review.</TrainingInfo>}
    {availability&&availability.state!=='ready'&&<p className="basis-full text-secondary text-ink-400">{availability.message}</p>}
    {trainingRecording&&<div role="status" className="basis-full text-secondary text-ink-300"><p>{trainingRecording.state==='ready'?'Your recording is ready to annotate.':trainingRecording.state==='failed'?failureMessage(trainingRecording.failureReason):'Recording interrupted. Open it to recover the saved portion.'}</p><Link href={recordingHref(trainingRecording.recordingId)} className="mt-2 inline-block underline underline-offset-4">{trainingRecording.state==='ready'?'Annotate recording':'Open recording'}</Link></div>}
    {renderTools && openingRecorder && !active && <p role="status" className="text-secondary text-ink-400">Opening recorder…</p>}
    {active&&<p role="status" className="basis-full text-secondary text-ink-400">{activeLabel}</p>}
    {error&&<p role="alert" className="basis-full text-reading text-state-fail">{error}</p>}
    </>;
    if(renderTools)return renderTools({
      recordScreen:chatPurpose!=='Coach'&&!ready?null:recordScreen,
      recordingOptions:chatPurpose!=='Coach'&&!ready?null:<>{uploadControl}{savedRecordings}</>,
      recordingStatus,
    });
    return <section className="contents" aria-label="Record or upload training">
      {recordScreen}{uploadControl}{savedRecordings}{recordingStatus}
    </section>;
  }

  return (
    <div className="min-h-screen px-6 py-14 lg:px-12">
      {startFailureDialog}
      <div className="mx-auto max-w-3xl">
        <header className="mb-6">
          <h1 className="text-3xl font-semibold tracking-tight text-ink-50">{trainingSlug?'Training recordings':'New review'}</h1>
          <p className="mt-1 text-reading text-ink-300">{trainingSlug?'Choose a saved demonstration to annotate.':'Review an Agent result, or show your Agent what you mean with a video.'}</p>{trainingSlug&&<Link href={`/training/${encodeURIComponent(trainingSlug)}`} className="mt-2 inline-block text-secondary text-ink-400">← Back to Training</Link>}
        </header>

        {availability && availability.state !== 'ready' && (
          <div role="status" className="mb-5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-secondary text-state-needs">
            <p className="text-reading">{availability.message}</p>
            {availability.state === 'desktop_update_required' && (
              <a href="/get-app" className="mt-2 inline-block text-secondary text-state-needs underline">Get the update</a>
            )}
          </div>
        )}

        {error && (
          <p role="alert" className="mb-5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-reading text-state-fail">{error}</p>
        )}

        <div className={`grid gap-3 ${trainingSlug?'sm:grid-cols-2':'sm:grid-cols-3'}`}>
          {!trainingSlug&&<section className="rounded-lg border border-ink-800 bg-ink-900/40 p-4">
            <h2 className="text-base font-medium text-ink-100">Review a result</h2>
            <p className="mt-1 text-secondary text-ink-400">Pick something an Agent delivered and give it feedback.</p>
            <Link href="/work?view=review" className="mt-4 inline-block rounded-md bg-ink-100 px-3 py-1.5 text-secondary font-medium text-ink-950 hover:bg-white">
              Pick a result
            </Link>
          </section>}

          <section className="rounded-lg border border-ink-800 bg-ink-900/40 p-4">
            <h2 className="text-base font-medium text-ink-100">Upload a video</h2>
            <p className="mt-1 text-secondary text-ink-400">MP4, MOV, M4V or WebM. A copy is added to your recordings library.</p>
            <button
              type="button"
              disabled={!ready || busy('upload')}
              onClick={() => void upload()}
              className="mt-4 rounded-md bg-ink-100 px-3 py-1.5 text-ui font-medium text-ink-950 hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              {busy('upload') ? 'Adding…' : 'Choose a video'}
            </button>
          </section>

          <section className="rounded-lg border border-ink-800 bg-ink-900/40 p-4">
            <h2 className="text-base font-medium text-ink-100">Record a session</h2>
            <p className="mt-1 text-secondary text-ink-400">Record your screen, pointer and voice.</p>
            <label className="mt-3 flex items-center gap-2 text-ui text-ink-300">
              <input type="checkbox" checked={microphone} onChange={(e) => setMicrophone(e.target.checked)} disabled={!ready || recorderBusy} />
              Microphone
            </label>
            <button
              type="button"
              disabled={!ready || busy('record') || (recorderBusy && (active?.origin==='voice_note'||active?.state !== 'permission_required'))}
              onClick={() => void record()}
              className="mt-3 rounded-md bg-action-danger px-3 py-1.5 text-ui font-medium text-[var(--on-action-danger)] hover:bg-action-danger-hover disabled:cursor-not-allowed disabled:opacity-40"
            >
              {busy('record') ? 'Opening recorder…' : active?.state === 'permission_required' ? 'Open permission setup' : 'Record'}
            </button>
            <p className="mt-2 text-reading text-ink-500" data-testid="record-notice">{RECORD_NOTICE}</p>
          </section>
        </div>

        {active && (
          <p role="status" className="mt-4 rounded-lg border border-sky-500/30 bg-sky-500/10 px-4 py-3 text-reading text-state-running">
            {activeLabel}
          </p>
        )}

        {ready && (
          <section aria-label="Recordings library" className="mt-10">
            <div className="mb-3 flex items-baseline justify-between gap-3">
              <h2 className="text-lg font-medium text-ink-100">Recordings on this Mac</h2>
              {library && (
                <p className="text-secondary text-ink-400">{formatBytes(library.usedBytes)} of {formatBytes(library.limitBytes)} used</p>
              )}
            </div>
            {library && (
              <div className="mb-4 h-1.5 overflow-hidden rounded bg-ink-800" aria-hidden="true">
                <div className="h-full bg-sky-500" style={{ width: `${Math.min(100, (library.usedBytes / library.limitBytes) * 100)}%` }} />
              </div>
            )}

            {loadError && <p role="status" className="mb-3 text-reading text-state-needs">{loadError}</p>}
            {unreadable > 0 && (
              <p role="status" className="mb-3 text-reading text-state-needs">
                {unreadable === 1 ? '1 recording could not be read.' : `${unreadable} recordings could not be read.`} Updating Tukido Desktop may fix this.
              </p>
            )}
            {recordings === null && !loadError && <div className="h-20 animate-pulse rounded bg-ink-800/50" aria-label="Loading recordings" />}
            {recordings?.length === 0 && !busy('upload') && (
              <p className="rounded-lg border border-ink-800 bg-ink-900/40 px-4 py-8 text-center text-reading text-ink-400">
                No recordings yet. Record a session or upload a video to start.
              </p>
            )}

            <ul className="space-y-2">
              {busy('upload') && (
                <li className="rounded-lg border border-dashed border-ink-700 bg-ink-900/40 p-3 text-secondary text-ink-300" data-testid="import-placeholder">
                  Adding video… Long videos take a while to convert.
                </li>
              )}
              {recordings?.map((r) => {
                const isActive = active?.recordingId === r.recordingId;
                const rowBusy = busy(`recover:${r.recordingId}`) || busy(`delete:${r.recordingId}`);
                const recovery = recoverAction(r);
                return (
                  <li key={r.recordingId} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-ink-800 bg-ink-900/40 p-3">
                    <div className="min-w-0">
                      <p className="truncate text-reading font-medium text-ink-100">{r.title || 'Untitled recording'}</p>
                      <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-reading text-ink-400">
                        <span className={`rounded px-1.5 py-0.5 ${STATE_BADGE[r.state]}`}>{RECORDING_STATE_LABELS[r.state]}</span>
                        <span>{r.origin === 'imported' ? 'Uploaded' : 'Recorded'}</span>
                        <span aria-hidden>·</span>
                        <span>{formatRecordingDuration(r.durationMs)}</span>
                        <span aria-hidden>·</span>
                        <span>{formatBytes(r.sizeBytes)}</span>
                        <span aria-hidden>·</span>
                        <span>{new Date(r.createdAt).toLocaleString()}</span>
                        <span aria-hidden>·</span>
                        <span>{r.momentCount === 1 ? '1 moment' : `${r.momentCount} moments`}</span>
                      </p>
                      {r.state === 'failed' && <p className="mt-1 text-secondary text-state-fail">{failureMessage(r.failureReason)}</p>}
                      {r.state === 'interrupted' && <p className="mt-1 text-secondary text-state-needs">This recording stopped unexpectedly. Recover keeps what was saved before it stopped.</p>}
                    </div>
                    <div className="flex shrink-0 gap-2">
                      {r.state === 'ready' && (
                        <Link href={recordingHref(r.recordingId)} className="rounded-md bg-ink-100 px-3 py-1.5 text-secondary font-medium text-ink-950 hover:bg-white">Open</Link>
                      )}
                      {recovery && (
                        <button type="button" disabled={rowBusy} onClick={() => void recover(r.recordingId)}
                          className="rounded-md border border-amber-500/40 px-3 py-1.5 text-ui text-state-needs disabled:opacity-40">
                          {busy(`recover:${r.recordingId}`) ? 'Working…' : recovery.label}
                        </button>
                      )}
                      {!isActive && r.state !== 'recording' && r.state !== 'finalizing' && (
                        <button type="button" disabled={rowBusy} onClick={() => void remove(r.recordingId)}
                          className="rounded-md border border-ink-700 px-3 py-1.5 text-ui text-ink-300 hover:border-rose-500/50 hover:text-state-fail disabled:opacity-40">
                          {busy(`delete:${r.recordingId}`) ? 'Deleting…' : 'Delete'}
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
    </div>
  );
}
