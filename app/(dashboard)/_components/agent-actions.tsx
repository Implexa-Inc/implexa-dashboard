'use client';

import { productionStartMessage } from './implexa-judge-policy';

/**
 * <AgentActions /> — the agent detail page's primary actions, replacing the old
 * clipboard-only "copy run command" (which made the user do the journey by hand).
 *
 * The journey (boardroom/HANDOFF_PROCESS.md): Activate once → Run → it runs in
 * Claude Code on your computer → the result comes home.
 *
 * - Not activated → "Activate" → the guided activation page (which hands off to
 *   the Implexa app when installed).
 * - Activated → "Run now" → enqueues a run-request on the bus
 *   (POST /api/v2/me/run-requests, source 'dashboard'); the Implexa plugin picks
 *   it up in Claude Code and runs the agent there. Inside the desktop shell we
 *   also pop Claude open. Then we POLL the request (GET /me/run-requests/:id)
 *   so the page shows pending → running → done with a link to the result,
 *   instead of leaving the user to go find the inbox.
 */

import {useTukidoChat} from './tukido-chat-context';
import AgentExecutorPreference from './agent-executor-preference';
import { isProposalPreparation, proposalPost, proposalRefusal, type ProposalPin } from '@/lib/agent-proposal';
import {WORK_RUNNING_HREF, workViewHref} from '@/lib/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { subscribeLiveFeed, notifyRunActivity } from '@/lib/live-feed-poll';
import { callBackend, BackendError } from '@/lib/api';
import { projectBundleRefusal, type ProjectBundleRefusal } from '@/lib/project-bundle-refusal';
import { confirmedRunRequestId, notifyWorkQueued } from '@/lib/run-request-receipt';
import { mapActivationChecklist } from '@/lib/activation-core';
import { prepareInstalledRuntime, type InstalledRuntimeTarget, type InstalledRuntimeSetupResult } from '@/lib/installed-agent-runtime';
import { prepareOwnerTrial, submitOwnerTrial, type PreparedOwnerTrial } from '@/lib/managed-browser-owner-trial';
import Modal from './modal';
import WorkCaptureTargetPicker from './work-capture-target-picker';
import SetupChoiceField from './setup-choice-field';
import { firstRunPermsSeen, markFirstRunPermsSeen } from './first-run-permissions-note';
import { getAgentNoteDraft, clearAgentNoteDraft } from '@/lib/agent-note-draft';
import { AttachFiles, composeNoteWithFiles, desktopBridge, fileName, useRunAttachments,
  type DeferredRunInputSelection, readChatRun, type ChatRun } from './run-attachments';
import CapabilityCard, { type CapabilityCardData } from './capability-card';
import { SetupRequiredModal } from './setup-required-gate';
import { isExactMachineOfflineSetupRefusal, isManagedVideoToolsSetupRefusal, isProbeOnlySetupRefusal, parseSetupRequired, parseVersionContractRefusal, videoToolsStorageCard, type SetupRequiredCard as SetupRequiredCardData, type VersionContractRefusal } from '@/lib/setup-required';
import {
  acceptsDirectorySnapshot, bindInputValue, missingRequiredInputs, orderedInputFields, reusablePreferences,
  playbookFileSelected, WORK_CAPTURE_INPUT,
  resolvePickerResult, timeInputIssue, revisionAuthorityIssue, serializeArtifactBindings,
  type ArtifactBinding, type RunInputBindings, type WorkflowInputContract, type WorkflowInputField,
} from '@/lib/workflow-input-contract';
import { advanceInputRevision, inputRevisionIsCurrent, readInputRevision } from '@/lib/run-input-verification-order';
import {
  bindSavedArtifact, brollBudgetEstimate, displayedInputValue, inputOrigin, savedInputLabel,
  readSavedRunInputs, resolveEffectiveInputs, resolveSavedBindResult,
  type RunInputOverrides,
} from '@/lib/run-input-defaults';
import {
  prepareTrainingRun, type PublishedRunOption,
  trainingSuccessorAdoptionActionAvailable,
  type ManagerTrainingRunPreflight,
  type PreparedTrainingTest,
} from '@/lib/manager-training-run-preflight';
import {TrainingInfo} from '../training/[slug]/training-workspace';
import { trainingStageLabel } from '@/lib/training-local-ingress';
import { readTeamSelection, type TeamReview, specialistSource, loadSpecialists, runWithSpecialists, setSpecialist, type SpecialistOption, type SpecialistRunPlan, type SpecialistWorkTerms } from '@/lib/agent-specialists';
import { RunSpecialists } from './specialist-agents';

type RunState = 'idle' | 'queuing' | 'preparing' | 'queued' | 'running' | 'done' | 'error';
type SetupField = {
  key: string; question: string; kind: 'text' | 'choice' | 'file'; options?: string[];
  /** A PREFERENCE — must never block Run. */
  optional?: boolean;
  /** Used when unanswered. Its presence implies optional (same rule as the server). */
  default?: string | null;
};
// ONE tier rule, matching normalizeConfigSchema on the server: a field is optional
// when the author says so, or when it ships a usable default.
const isOptionalField = (f: SetupField) =>
  !!f.optional || (f.default !== undefined && f.default !== null && f.default !== '');

// COLLAPSE preference for the pre-run settings review (per-device, keyed by slug).
//
// This used to mean HIDE: once ticked, future Run clicks showed only the per-run
// note and the agent's saved answers vanished from the dialog. That is how a user
// ends up re-running with stale inputs and getting duplicate work — they could no
// longer see what the agent was about to use. Settings are now always PRESENT and
// only start collapsed, so the information is one click away instead of gone.
function setupCollapsed(slug: string): boolean {
  if (typeof window === 'undefined') return false;
  try { return localStorage.getItem(`implexa:setup-collapsed:${slug}`) === '1'; } catch { return false; }
}
function markSetupCollapsed(slug: string) {
  try { localStorage.setItem(`implexa:setup-collapsed:${slug}`, '1'); } catch { /* private mode / blocked */ }
}

// The PER-RUN note survives remounts and refreshes. Tab switches unmount the
// Setup panel's <AgentActions/>, and <ReviseLandedPoller/> re-runs the server
// render — neither may eat a half-typed note. sessionStorage (per-tab, gone on
// close) mirrors how the run-input overrides already persist.
function readRunNoteDraft(slug: string): string {
  if (typeof window === 'undefined') return '';
  try { return sessionStorage.getItem(`implexa:run-note:${slug}`) || ''; } catch { return ''; }
}
function writeRunNoteDraft(slug: string, note: string) {
  try {
    if (note) sessionStorage.setItem(`implexa:run-note:${slug}`, note);
    else sessionStorage.removeItem(`implexa:run-note:${slug}`);
  } catch { /* private mode / blocked */ }
}

const POLL_MS = 5000;
const POLL_MAX_MS = 5 * 60 * 1000; // stop after 5 min; the run still lands in the inbox

// The per-run note + attached file PATHS plumbing (the picker, the chips, the note
// composition) is shared with the universal "Continue this run" box — see
// ./run-attachments. The per-run note rides the run-request `note` (a one-off
// channel), never the saved standing note.

export default function AgentActions({ slug, name, isActive, requiresLocal, source = 'generated', nextRunAt, pendingQuestions = 0, blockingQuestions, claudeTaskId, align = 'end', inFlight = null, revisePending = false, statusUnavailable = false, workflowVersionId = null, setupRouteClass = null, activeVersionNumber = null, inputContract = null, inputContractDigest = null, pendingUpdate = null,trainingTest:initialTrainingTest=null,presentation='agent',trainingChoices,runRequest,onQueued,openOnArrival=false,teamReview,chatRun,chatSettingsSaved,confirmedChat,rentalCents,consumerMarketplace=false,managedRuntimeTarget=null,onManagedRuntimeNotReady,runLabel='▶ Run now',proposal,runButtonAppearance,publishedTarget }: {
  publishedTarget?: { judgePolicy: string | null; accountId: string; agentFamilyId: string; pin: PublishedRunOption['publishedRunCheck'] };
  /** Opens the existing input/review gate only; submission remains explicit. */
  openOnArrival?:boolean;
  teamReview?: TeamReview;
  chatRun?: ChatRun;
  confirmedChat?: { executor?:'claude'|'codex'; model?:string; defaults:string; finish:(state:string,id?:string)=>void };
  chatSettingsSaved?:boolean;
  consumerMarketplace?: boolean;
  rentalCents?: number;
  managedRuntimeTarget?: InstalledRuntimeTarget | null;
  onManagedRuntimeNotReady?: (result: InstalledRuntimeSetupResult) => void;
  slug: string;
  /** Display name quoted in the prefilled run command. */
  name?: string;
  isActive: boolean;
  requiresLocal?: boolean;
  /** Catalog source, to fetch the agent's saved config answers for the run prompt. */
  source?: string;
  /** ISO of the next scheduled fire — shown as grey "Next run: …" under Run now. */
  nextRunAt?: string | null;
  /** Unanswered config questions — shown as an amber chip that scrolls to the setup card. */
  pendingQuestions?: number;
  /** Required-only. Optional PREFERENCES must never block Run — that was the whole
   *  point of splitting the tiers. Absent (older backend) → fall back to the
   *  total, which is the pre-change behaviour. */
  blockingQuestions?: number;
  /** Claude routine id — lets "Running…" deep-link the routine's page in Claude. */
  claudeTaskId?: string | null;
  /** 'end' on the detail page header; 'start' inside the activation card. */
  align?: 'start' | 'end';
  /** Server-observed in-flight run for THIS agent (a queued run-request the drainer
   *  hasn't picked up, or a live run) — so opening the agent shows Queued/Running
   *  instead of always "Run now". Kept fresh by a live-feed poll below. */
  inFlight?: 'queued' | 'running' | null;
  /** A queued/in-progress EDIT (kind='revise') is rewriting this agent's steps.
   *  While true, Run now is disabled (running the OLD version mid-rewrite is a
   *  footgun) and relabelled "Updating…". Cleared server-side once the rewrite
   *  lands; we poll router.refresh() so the button frees up without a reload. */
  revisePending?: boolean;
  /** A section the run depends on (readiness / connection health) could not be
   *  READ. Distinct from "not ready": we do not know whether it is ready. The
   *  primary action is withheld rather than offered on an unverified basis. */
  statusUnavailable?: boolean;
  workflowVersionId?: string | null;
  /** The installed version number, stated on the Run form so the owner sees what will execute (§3.1). */
  activeVersionNumber?: number | null;
  /** Applied Setup context only; optional tools do not make this browser-required. */
  setupRouteClass?: 'headless' | 'browser' | 'computer_use' | null;
  inputContract?: WorkflowInputContract | null;
  inputContractDigest?: string | null;
  pendingUpdate?: { version: number; state: string } | null;
  trainingTest?:PreparedTrainingTest|null;
  presentation?:'agent'|'training'|'dock';
  runButtonAppearance?:'secondary';
  runLabel?:string;
  proposal?: ProposalPin;
  trainingChoices?:{pendingUnknown?:boolean;pending:boolean|null;canTest:boolean;delivered:boolean;savedAvailable:boolean;busy:boolean;onPending:()=>void;onSaved:()=>void};
  runRequest?:{nonce:string;binding:PreparedTrainingTest|null}|null;
  onQueued?:()=>void;
}) {
  const onQueuedRef=useRef(onQueued);onQueuedRef.current=onQueued;
  const runSurface = useRef<HTMLDivElement>(null);
  const runStatusUnavailable = useRef(statusUnavailable);
  runStatusUnavailable.current = statusUnavailable;
  const [acceptedTrainingTest,setAcceptedTrainingTest]=useState<PreparedTrainingTest|null>(null);
  const trainingTest=presentation==='training'?acceptedTrainingTest:initialTrainingTest;
  const [trainingOpening,setTrainingOpening]=useState(false);
  const trainingOpeningRef=useRef(false);
  const handledTrainingRequest=useRef<string|null>(null);
  // ONE gate expression. Optional preferences never stop a run.
  const blocking = blockingQuestions ?? pendingQuestions;
  const [state, setState] = useState<RunState>(inFlight ?? 'idle');
  const [msg, setMsg] = useState<React.ReactNode>(
    inFlight === 'running' ? 'Your agent is running…'
      : inFlight === 'queued' ? 'Queued. Waiting for the agent to start…'
      : '');
  const [showRunModal, setShowRunModal] = useState(false);
  const [bundleRefusal, setBundleRefusal] = useState<ProjectBundleRefusal | null>(null);
  const [bundleRechecking, setBundleRechecking] = useState(false);
  const bundleRecheckRef = useRef(false);
  const [betaTrial, setBetaTrial] = useState(false);
  const [betaTrialExpiry, setBetaTrialExpiry] = useState('');
  const [rentalReview, setRentalReview] = useState(false);
  const rentalReply = useRef<((accepted:boolean) => void) | null>(null);
  const [trialReview, setTrialReview] = useState<PreparedOwnerTrial | null>(null);
  const [trialReviewConfirmed, setTrialReviewConfirmed] = useState(false);
  const trialReply = useRef<((approved: boolean) => void) | null>(null);
  const trialEpoch = useRef(0);
  const trialTargetKey = JSON.stringify([slug, workflowVersionId, inputContractDigest, publishedTarget]);
  const trialTarget = useRef(trialTargetKey); trialTarget.current = trialTargetKey;
  // Consent belongs to one installed version and the update the user saw.
  // A new object also invalidates an earlier choice if an update disappears
  // and later returns while the form or a request check is still open.
  const installedKey = JSON.stringify([trialTargetKey, source, activeVersionNumber]);
  const runVersion = useMemo(() => ({ installedKey, update: pendingUpdate?.version }), [installedKey, pendingUpdate?.version]);
  const currentRunVersion = useRef(runVersion);
  currentRunVersion.current = runVersion;
  const openedVersion = useRef(runVersion);
  const [confirmedVersion, setConfirmedVersion] = useState<typeof runVersion | null>(null);
  const runInstalledVersionConfirmed = !!pendingUpdate && confirmedVersion === runVersion;
  // One-time permissions heads-up inside the run-triggered modal, shown on the
  // user's first queued run (shared SEEN flag with the Home note so it never
  // double-shows across surfaces).
  const [showPermsNote, setShowPermsNote] = useState(false);
  // Setup-review pop-up: shown the first time you run an agent that has setup
  // questions (prefilled), so you can confirm/change answers (e.g. swap a
  // reference video) before a hands-off run. Per-agent "don't show again".
  const [chatStatus,setChatStatus] = useState<'checking'|'ready'|'unavailable'|'closed'>(chatRun ? 'checking' : 'ready');
  const chatSubmitting = useRef(false);
  const [showSetupModal, setShowSetupModal] = useState(false);
  const [specialistOptions, setSpecialistOptions] = useState<SpecialistOption[]>([]);
  const [specialistTerms, setSpecialistTerms] = useState<SpecialistWorkTerms>([]);
  const [specialistLoad, setSpecialistLoad] = useState<'loading' | 'available' | 'error'>('loading');
  const [specialistCheck, setSpecialistCheck] = useState(0);
  const [selectedSpecialists, setSelectedSpecialists] = useState<string[]>([]);
  const [teamState, setTeamState] = useState<'pending' | 'unavailable' | 'applied' | 'manual'>(teamReview ? 'pending' : 'manual');
  const teamBlocked = teamState === 'pending' || teamState === 'unavailable';
  const specialistAttempt = useRef<{ identity: string; key: string; plan?: SpecialistRunPlan } | null>(null);
  const specialistStarting = useRef(false);
  const [setupFields, setSetupFields] = useState<SetupField[]>([]);
  const [setupValues, setSetupValues] = useState<Record<string, string>>({});
  const [setupSaving, setSetupSaving] = useState(false);
  const [dontShowAgain, setDontShowAgain] = useState(false);
  const [setupOpen, setSetupOpen] = useState(true);
  // Duplicate-work backstop: the prior run this one would repeat, if any.
  const [dupe, setDupe] = useState<{ message: string; runId: string | null; fingerprint: string | null } | null>(null);
  // Free-text note the user attaches to THIS run (a tweak/comment), rides into it.
  // Hydrated from the per-tab draft so remounts/refreshes can't eat a typed note.
  const [runNote, setRunNote] = useState(() => chatRun || proposal || publishedTarget ? '' : readRunNoteDraft(slug));
  useEffect(() => { if (!chatRun && !proposal && !publishedTarget) writeRunNoteDraft(slug, runNote); }, [slug, runNote, proposal, publishedTarget, chatRun]);
  // The agent's STANDING note ("Notes for this agent", honored every run). Shown in
  // the pop-up so it's visibly in effect and not lost when the user edits it in
  // Setup and hits Run before Save; saved on submit. Distinct from runNote above.
  const [standingNote, setStandingNote] = useState('');
  const [loadedStandingNote, setLoadedStandingNote] = useState('');
  // Per-run file attachments (absolute paths) via the native picker — shared with
  // the Continue box. Their paths are baked into the note so the hands-off run reads them.
  const { files: runFiles, setFiles: setRunFiles, canAttach, canAttachFolder, attachFile, attachFolder, removeFile, error: attachError } = useRunAttachments();
  // What the pre-run pop-up does on submit: queue it hands-off, or open a session
  // to watch (so the note is pushed into the live session you're watching).
  const [preRunMode, setPreRunMode] = useState<'queue' | 'watch'>('queue');
  const staleRunForm = openedVersion.current.installedKey !== installedKey
    || (preRunMode === 'watch' && (openedVersion.current !== runVersion || !!pendingUpdate));
  const specialistKey = specialistSource(inputContract)?.key;
  const specialistRunVersion = !publishedTarget && !proposal && !rentalCents && presentation !== 'training' && preRunMode === 'queue'
    && !trainingTest && specialistKey ? workflowVersionId : null;
  useEffect(() => {
    if (!showSetupModal || !specialistRunVersion) return;
    let current = true;
    setSpecialistLoad('loading');
    loadSpecialists(specialistRunVersion).then(({ options, terms }) => {
      if (!current) return;
      setSpecialistOptions(options);
      setSpecialistTerms(terms);
      setSpecialistLoad('available');
    }).catch(() => { if (current) setSpecialistLoad('error'); });
    return () => { current = false; };
  }, [showSetupModal, specialistRunVersion, specialistCheck]);

  useEffect(() => {
    if (!showSetupModal || !teamReview || teamState !== 'pending') return;
    if (!specialistRunVersion || pendingUpdate || betaTrial || specialistLoad === 'error') {
      setTeamState('unavailable');
      return;
    }
    if (specialistLoad !== 'available') return;
    let current = true;
    void readTeamSelection({ ...teamReview, slug, primaryVersionId: specialistRunVersion }, specialistOptions).then(selection => {
      if (!current) return;
      if (!selection) { setTeamState('unavailable'); return; }
      setSelectedSpecialists(selection.versionIds);
      setRunNote(selection.direction);
      setTeamState('applied');
    });
    return () => { current = false; };
  }, [showSetupModal, teamReview, teamState, slug, specialistRunVersion, specialistLoad, specialistOptions, pendingUpdate, betaTrial]);

  async function changeSpecialistConnection(option: SpecialistOption) {
    if (!specialistRunVersion) return;
    await setSpecialist(specialistRunVersion, option.agentId, !option.connected);
    setSpecialistOptions(previous => previous
      .filter(item => item.agentId !== option.agentId || item.available)
      .map(item => item.agentId === option.agentId ? { ...item, connected: !option.connected } : item));
    if (option.connected) setSelectedSpecialists(previous => previous.filter(id => id !== option.versionId));
  }

  // The pre-run capability ask (backend 409 + needsCapability): this agent needs
  // something the engine it would run on doesn't have. Not an error state — a choice
  // (switch engine / grant it / run anyway), so it renders as a card, not a failure.
  const [capCard, setCapCard] = useState<CapabilityCardData | null>(null);
  // MACHINE-CAPABILITY ADMISSION (backend 0346): the typed "Setup required"
  // refusal. Raised by POST /me/run-admission at the click, or by the request
  // itself; either way nothing was queued. Recheck continues the SAME Run.
  const [setupCard, setSetupCard] = useState<SetupRequiredCardData | null>(null);
  // A refusal about the AGENT VERSION rather than this computer (backend 0386).
  // Setup cannot fix it, so it is not the setup card.
  const [versionRefusal, setVersionRefusal] = useState<VersionContractRefusal | null>(null);
  // Checked before the Run form opens. A large local input must never be walked,
  // hashed or registered before this immutable version's training is eligible.
  const [trainingGate, setTrainingGate] = useState<Exclude<ManagerTrainingRunPreflight, { state: 'ready' }>
    | { state: 'setup_unavailable'; skipOptionalCarry: boolean } | null>(null);
  const [trainingChecking, setTrainingChecking] = useState(false);
  const trainingCheckingRef = useRef(false);
  const [adoptionError, setAdoptionError] = useState('');
  const typedFields = orderedInputFields(inputContract);
  const needsWorkCapture = typedFields.some(field => field.key === WORK_CAPTURE_INPUT);
  const workCaptureRuntimeReady = !needsWorkCapture || desktopBridge()?.workCaptureProtocolVersion === 1;
  const higgsfieldBudgetField = typedFields.find(field => field.key === 'higgsfield_credit_limit'
    && field.kind === 'choice' && field.cardinality === 'one' && !field.required && field.options?.includes('0'));
  // TWO LAYERS, kept apart on purpose (see lib/run-input-defaults).
  //   inputDefaults  — what the user SAVED in Setup. Reused on every run.
  //   inputOverrides — what they changed in THIS pop-up. This run only, and
  //                    never written back to the saved answer.
  // Merged (blanks dropped) into the bindings the run receives. Before this,
  // there was only the second layer and it started empty — so an agent whose
  // setup was complete still opened Run now with every control blank.
  const [inputDefaults, setInputDefaults] = useState<RunInputBindings>({});
  const [inputOverrides, setInputOverrides] = useState<RunInputOverrides>({});
  const [workCapturePickerRevision, setWorkCapturePickerRevision] = useState(0);
  const [allDeferredSelections, setDeferredSelections] = useState<Record<string, DeferredRunInputSelection>>({});
  const [presenterMinutes, setPresenterMinutes] = useState<{ fileId: string; value: string } | null>(null);
  /** The saved answers as text, for naming the source a file field starts from. */
  const [savedInputValues, setSavedInputValues] = useState<Record<string, string>>({});
  /** File keys whose saved path this machine is still verifying. */
  const [verifyingInputs, setVerifyingInputs] = useState<string[]>([]);
  // A native picker resolves only after Desktop has hashed the file or walked,
  // zipped, hashed and registered the selected directory. Keep that whole
  // boundary visible and single-flight per field: without it, a large folder
  // looks like a dead click and a second click can race the first result.
  const [preparingInputs, setPreparingInputs] = useState<Record<string, 'file' | 'directory'>>({});
  const preparingInputRef = useRef<Record<string, true>>({});
  const replaceableRunInputs = useRef(new Map<string, string>());
  const [inputSessionId, setInputSessionId] = useState<string | null>(null);
  // React state is not a synchronization primitive. Saved-file verification
  // and the manual picker can run concurrently, so both read/write this ref and
  // are bound to one session chosen before either async bridge call starts.
  const inputSessionRef = useRef<string | null>(null);
  // A saved source is verified automatically when the modal opens. That async
  // result must never overwrite a newer manual file/folder choice for the same
  // field. Keep a synchronous, per-field revision outside React state so the
  // promise continuation can tell whether it is stale before touching UI state.
  const inputRevisionRef = useRef<Record<string, number>>({});
  const inputBindings = resolveEffectiveInputs(inputContract, inputDefaults, inputOverrides);
  const deferredSelections = Object.fromEntries(Object.entries(allDeferredSelections)
    .filter(([key]) => playbookFileSelected(key, inputContract, inputBindings) !== false));
  const brollHeavy = !!higgsfieldBudgetField && inputBindings.creative_direction === 'Cinematic B-roll-heavy';
  const shared = specialistKey && inputBindings[specialistKey];
  const specialistFile = shared && typeof shared === 'object' && !Array.isArray(shared) ? shared : null;
  const presenter = inputBindings.presenter_video;
  const presenterFile = presenter && typeof presenter === 'object' && !Array.isArray(presenter) ? presenter : null;
  const hasDeferredInput = Object.keys(deferredSelections).length > 0;
  const deferredStartBusy = hasDeferredInput && (setupSaving || state === 'queuing');
  const presenterFileId = deferredSelections.presenter_video?.selectionId ?? presenterFile?.artifactId;
  const durationHintMs = deferredSelections.presenter_video?.durationHintMs ?? presenterFile?.durationHintMs;
  const enteredMinutes = presenterMinutes?.fileId === presenterFileId ? presenterMinutes?.value ?? '' : '';
  const brollEstimate = brollHeavy ? brollBudgetEstimate(durationHintMs ?? Math.round(Number(enteredMinutes) * 60_000),
    higgsfieldBudgetField?.options ?? []) : null;
  const awaitingBrollBudget = brollHeavy && !inputBindings.higgsfield_credit_limit;
  const revisionIssue = timeInputIssue(inputContract,inputBindings) || revisionAuthorityIssue(
    inputContract,
    inputBindings,
    new Set(Object.keys(deferredSelections)),
  );
  const missingRequiredForRun = () => missingRequiredInputs(inputContract, inputBindings)
    .filter((field) => !deferredSelections[field.key]);
  // Per-field picker/registration failures. Keyed by contract field key so the
  // message lands on the field the user was actually filling in.
  const [inputErrors, setInputErrors] = useState<Record<string, string>>({});
  function setInputError(key: string, message: string | null) {
    setInputErrors((previous) => {
      if (!message) {
        if (!(key in previous)) return previous;
        const next = { ...previous };
        delete next[key];
        return next;
      }
      return { ...previous, [key]: message };
    });
  }
  // The note the blocked attempt carried, so a retry after switching/granting keeps it.
  const lastNote = useRef<string | undefined>(undefined);
  // The fingerprint computed by the LAST precheck, kept alongside lastNote because
  // every retry path replays this run and must carry it. `force` deliberately skips
  // the precheck (so the confirm cannot loop), which means a forced retry has no
  // other way to obtain one — and a request stored without a fingerprint can never
  // trigger a future duplicate warning. Retries that silently drop it make the
  // backstop leaky in exactly the case where the user already hit friction.
  const lastFingerprint = useRef<string | null>(null);
  // React state is not a same-tick lock. A double submit must not open two
  // admission/request-birth chains (especially while one is doing its single
  // probe-only recovery).
  const queueInFlightRef = useRef(false);
  const [proposalUncertain, setProposalUncertain] = useState(false);
  const [reviewFix, setReviewFix] = useState<ReturnType<typeof proposalRefusal>>(null);
  const reviewLocked = proposalUncertain || reviewFix?.action === 'new';
  const requestId = useRef<string | null>(null);
  const pollStart = useRef(0);
  // Mirrors `state`, readable inside the mount-once external-poll effect below
  // without putting `state` in its dependency array (that would tear down and
  // restart the interval — and lose `misses` — on every status flip).
  const stateRef = useRef<RunState>(state);
  useEffect(() => { stateRef.current = state; }, [state]);
  // A feed-observed open attempt is not this form's submission lock. A new
  // request still uses the ordinary inputs, precheck and admission below.
  const observingOpenRun = !requestId.current && (state === 'queued' || state === 'running');
  const runActionBusy = state === 'queuing'
    || (!!requestId.current && (state === 'queued' || state === 'running'));
  const trainingEntryBusy=trainingOpening||trainingChecking||runActionBusy||state==='preparing'||showSetupModal||showRunModal||setupSaving||!!dupe||!!capCard||!!setupCard||!!versionRefusal||!!trainingGate||!!bundleRefusal;
  useEffect(()=>{
    if(presentation!=='training'||!runRequest||handledTrainingRequest.current===runRequest.nonce)return;
    handledTrainingRequest.current=runRequest.nonce;
    if(trainingOpeningRef.current||trainingEntryBusy||trainingChoices?.busy||statusUnavailable||!isActive||revisePending||blocking>0)return;
    trainingOpeningRef.current=true;setTrainingOpening(true);setAcceptedTrainingTest(runRequest.binding);
    void runNow(runRequest.binding).catch(error=>setMsg(error instanceof Error?error.message:'Could not open the run form.')).finally(()=>{trainingOpeningRef.current=false;setTrainingOpening(false);});
    // One explicit request, never an automatic launch on a readiness change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[runRequest?.nonce]);
  const supabase = createClient();
  const router = useRouter();
  const chat = useTukidoChat();
  const viewRunProgress = () => {
    if (proposal) { router.refresh(); return; }
    chat?.open('Work', false);
    router.push(WORK_RUNNING_HREF);
  };
  const arrivalHandled=useRef(false);
  const managedRuntimeTargetKey = JSON.stringify(managedRuntimeTarget);
  const currentManagedRuntimeTarget = useRef(managedRuntimeTargetKey);
  currentManagedRuntimeTarget.current = managedRuntimeTargetKey;
  // A delayed preflight must not open the form or verify a saved path on a
  // different agent, version or pin, even if the user navigates back again.
  const preflightEpoch = useRef(0);
  useEffect(() => {
    setTrainingGate(null);
    return () => { preflightEpoch.current++; };
  }, [trialTargetKey, source, managedRuntimeTargetKey, proposal?.handle, presentation,
    initialTrainingTest?.testPreparationId, initialTrainingTest?.preparationDigest,
    statusUnavailable, isActive, revisePending, blocking, runVersion, rentalCents]);
  useEffect(()=>{
    if(!openOnArrival||arrivalHandled.current||presentation==='training'||(chatRun && statusUnavailable))return;
    arrivalHandled.current=true;
    // Next's native-history integration updates the URL/search params without
    // re-fetching this agent page or leaving a replayable launch intent.
    const target=new URL(window.location.href);
    if(target.searchParams.get('run')==='1' || target.searchParams.get('fromApp')==='1'){
      target.searchParams.delete('run');
      target.searchParams.delete('fromApp');
      window.history.replaceState(null,'',target.pathname+target.search+target.hash);
    }
    void runNow().catch(error=>setMsg(error instanceof Error?error.message:'Could not open the run form.'));
    // Only an explicit collection navigation opens the form, never a later readiness change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[openOnArrival,chatRun && statusUnavailable]);
  useEffect(() => {
    const changed = () => { trialEpoch.current++; rentalReply.current?.(false); trialReply.current?.(false); trialReply.current = null; setTrialReview(null); };
    const subscription = supabase.auth.onAuthStateChange?.((event) => {
      if (['SIGNED_IN', 'SIGNED_OUT', 'USER_UPDATED'].includes(event)) changed();
    }).data.subscription;
    return () => { trialEpoch.current++; rentalReply.current?.(false); trialReply.current?.(false); trialReply.current = null; subscription?.unsubscribe(); };
  }, [supabase.auth, trialTargetKey]);

  // Preserve semantic identity across remount/back navigation. Only opaque ids,
  // digests, and display names are stored; local paths remain Desktop-local.
  //
  // OVERRIDES ONLY. The saved defaults are the server's to state and are reloaded
  // whenever the pop-up opens; keeping a copy here would let a stale one outlive
  // an edit made in Setup. What must survive a remount is the per-run change the
  // user made in this pop-up and would otherwise silently lose.
  useEffect(() => {
    if (chatRun || proposal || publishedTarget || !workflowVersionId || typeof window === 'undefined') return;
    const key = `implexa:run-inputs:${slug}:${workflowVersionId}`;
    try {
      const saved = JSON.parse(sessionStorage.getItem(key) || '{}');
      if (saved?.overrides && typeof saved.overrides === 'object') setInputOverrides(saved.overrides);
      if (typeof saved?.inputSessionId === 'string') {
        inputSessionRef.current = saved.inputSessionId;
        setInputSessionId(saved.inputSessionId);
      }
    } catch { /* malformed/stale browser state is ignored */ }
  }, [slug, workflowVersionId]);

  useEffect(() => {
    if (chatRun || proposal || publishedTarget || !workflowVersionId || typeof window === 'undefined') return;
    const key = `implexa:run-inputs:${slug}:${workflowVersionId}`;
    try { sessionStorage.setItem(key, JSON.stringify({ overrides: inputOverrides, inputSessionId })); } catch { /* private mode */ }
  }, [slug, workflowVersionId, inputOverrides, inputSessionId]);

  async function chooseTypedInput(field: WorkflowInputField, selection: 'file' | 'directory' = 'file') {
    const bridge = desktopBridge();
    if (!bridge?.pickRunInput) return;
    if (proposal && (!bridge.pickDeferredRunInput || selection !== 'file')) {
      setInputError(field.key, 'Choose the file in the updated Tukido Desktop app.');
      return;
    }
    if (preparingInputRef.current[field.key]) return;
    preparingInputRef.current[field.key] = true;
    setPreparingInputs((previous) => ({ ...previous, [field.key]: selection }));
    // Invalidate saved-source verification as soon as the user starts a manual
    // replacement, not minutes later when a directory ZIP finally exists. A
    // saved-source refusal that settles during snapshotting belongs to the old
    // value and must never be painted beside the new successful artifact.
    const manualRevision = advanceInputRevision(inputRevisionRef.current, field.key);
    setInputError(field.key, null);
    const sessionId = inputSessionRef.current || crypto.randomUUID();
    inputSessionRef.current = sessionId;
    setInputSessionId(sessionId);
    const current = inputBindings[field.key];
    const replaced = field.cardinality === 'one' && current && typeof current === 'object' && !Array.isArray(current)
      ? current as ArtifactBinding : null;
    const durationHint = higgsfieldBudgetField && field.key === 'presenter_video' ? { includeDurationHint: true } : {};
    try {
      // The v1 background receipt carries one retained selection per semantic
      // field. Cardinality-many keeps the existing append/register path until
      // the durable manifest models ordered arrays end to end; never silently
      // replace prior files or submit a scalar the backend must reject.
      if (!betaTrial && !selectedSpecialists.length && selection === 'file' && field.key !== 'project_bundle' && field.cardinality === 'one' && bridge.pickDeferredRunInput) {
        const raw: ({ ok: boolean; canceled?: boolean; error?: string } & Partial<DeferredRunInputSelection>) = await bridge.pickDeferredRunInput({ inputKey: field.key, inputSessionId: sessionId,
          ...durationHint,
          ...(field.accept ? { accept: field.accept } : {}) })
          .catch((error: unknown) => ({ ok: false, error: error instanceof Error ? error.message : 'bridge_unavailable' }));
        if (!inputRevisionIsCurrent(inputRevisionRef.current, field.key, manualRevision)) return;
        if (raw.canceled) return;
        if (!raw.ok || !raw.selectionId || !raw.inputSessionId || !raw.displayName
            || !Number.isSafeInteger(raw.sizeBytes) || !raw.mediaType || !raw.requiredMachineId
            || raw.inputKey !== field.key || raw.inputSessionId !== sessionId) {
          setInputError(field.key, raw.error || 'Desktop could not retain this file for background preparation.');
          return;
        }
        setInputError(field.key, null);
        setDeferredSelections((previous) => ({ ...previous, [field.key]: raw as DeferredRunInputSelection }));
        // A deferred selection supersedes any already-registered default for this run.
        setInputOverrides((previous) => ({ ...previous, [field.key]: '' }));
        return;
      }
      const result = await bridge.pickRunInput({
        inputKey: field.key,
        inputSessionId: sessionId,
        selection,
        ...durationHint,
        ...(replaced && replaceableRunInputs.current.get(field.key) === replaced.artifactId
          ? { replacesArtifactId: replaced.artifactId } : {}),
        ...(field.accept ? { accept: field.accept } : {}),
      }).catch((error: unknown) => ({ ok: false, error: error instanceof Error ? error.message : 'bridge_unavailable' }));
      // A newer operation owns this field. Its result is the only one allowed
      // to alter the binding or error, even if an older bridge call settles last.
      if (!inputRevisionIsCurrent(inputRevisionRef.current, field.key, manualRevision)) return;
      // The requested kind is passed through so a Desktop too old to freeze
      // folders — which ignores `selection` and returns a file from its FILE
      // dialog — fails honestly instead of binding what the user did not ask for.
      const outcome = resolvePickerResult(result, field, selection);
      // A cancel changes nothing: no error, and any file already bound to this
      // field stays bound. Re-run a saved-source verification invalidated when
      // this picker started, so cancel also restores the untouched default.
      if (outcome.kind === 'canceled') {
        void verifySavedFileInputs([field], sessionId);
        return;
      }
      if (outcome.kind === 'failed') { setInputError(field.key, outcome.message); return; }
      if (outcome.inputSessionId !== sessionId) {
        setInputError(field.key, 'The Desktop returned this file for a different run-input session. Please choose it again.');
        return;
      }
      // Verification may have failed while the native picker was open. A valid
      // manual result is authoritative and clears that older message.
      setInputError(field.key, null);
      inputSessionRef.current = sessionId;
      setInputSessionId(outcome.inputSessionId);
      if (field.cardinality === 'one') replaceableRunInputs.current.set(field.key, outcome.binding.artifactId);
      // A picked file is a change made HERE, so it lands in the override layer and
      // affects this run alone. The saved answer stays exactly as Setup left it.
      setInputOverrides((previous) => bindInputValue(previous, field, outcome.binding));
      setDeferredSelections((previous) => {
        if (!(field.key in previous)) return previous;
        const next = { ...previous }; delete next[field.key]; return next;
      });
    } finally {
      delete preparingInputRef.current[field.key];
      setPreparingInputs((previous) => {
        if (!(field.key in previous)) return previous;
        const next = { ...previous };
        delete next[field.key];
        return next;
      });
    }
  }

  /**
   * Turn the paths the user saved for file inputs into bindings this run can use.
   *
   * Verification, not trust: Desktop re-hashes the saved file and registers it
   * afresh, so the run receives a digest of the bytes on disk now rather than a
   * promise made when the path was typed. A browser has no way to do that, which
   * is why the saved path is still SHOWN there — a valid saved source must never
   * read as missing just because a native file control is empty.
   */
  async function verifySavedFileInputs(fields: WorkflowInputField[], sessionId: string) {
    const bridge = desktopBridge();
    if (!bridge?.bindSavedRunInput || !fields.length) return;
    setVerifyingInputs(fields.map((field) => field.key));
    for (const field of fields) {
      const revision = readInputRevision(inputRevisionRef.current, field.key);
      const result = await bridge.bindSavedRunInput({
        slug, source, inputKey: field.key,
        inputSessionId: sessionId,
        ...(higgsfieldBudgetField && field.key === 'presenter_video' ? { includeDurationHint: true } : {}),
        ...(field.accept ? { accept: field.accept } : {}),
      }).catch((error: unknown) => ({ ok: false, error: error instanceof Error ? error.message : 'bridge_unavailable' }));
      setVerifyingInputs((previous) => previous.filter((key) => key !== field.key));
      const outcome = resolveSavedBindResult(result, field);
      // The user successfully chose a replacement while this saved-source check
      // was in flight. Its result belongs to the old field value; applying either
      // its error or its binding would make the UI contradict the user's choice.
      if (!inputRevisionIsCurrent(inputRevisionRef.current, field.key, revision)) continue;
      // Say why. A saved source that silently fails to bind is the blank form
      // again, one layer down — an empty control and no reason for it.
      if (outcome.kind === 'failed') { setInputError(field.key, outcome.message); continue; }
      if (outcome.inputSessionId !== sessionId) {
        setInputError(field.key, 'The saved file was verified for a different run-input session. Choose it again for this run.');
        continue;
      }
      inputSessionRef.current = sessionId;
      setInputSessionId(sessionId);
      // A verified saved file is still the DEFAULT, not an override: the user
      // did not choose it in this pop-up, they saved it once in Setup.
      setInputDefaults((previous) => bindSavedArtifact(previous, field, outcome.binding));
    }
  }

  // Poll the queued request until the plugin marks it done (run_id linked).
  useEffect(() => {
    if (state !== 'queued' && state !== 'running' && !(presentation==='training'&&state==='preparing')) return;
    const t = setInterval(async () => {
      if (!requestId.current) return;
      if (Date.now() - pollStart.current > POLL_MAX_MS) {
        clearInterval(t);
        if(presentation==='training'){requestId.current=null;setMsg('Completion is not yet confirmed here. The run remains recorded in Work.');onQueuedRef.current?.();}
        else setMsg('Still queued. It runs the next time Claude Code is open; the result lands in your inbox.');
        return;
      }
      try {
        const { data: { session } } = await supabase.auth.getSession();
        const polledRequestId=requestId.current;
        if(state==='preparing'){
          const prepared=await callBackend(`/api/v2/me/run-input-preparations/${polledRequestId}`,{jwt:session?.access_token});
          if(requestId.current!==polledRequestId)return;
          const preparation=prepared?.preparation;
          if(preparation?.id!==polledRequestId)return;
          // The existing finalizer births requestId=preparation.id; never follow a substituted link.
          if(preparation.state==='completed'&&preparation.runRequestId===polledRequestId){setState('queued');setMsg('File verified. Waiting for the agent to start…');}
          else if(['failed','cancelled','expired'].includes(preparation.state)){clearInterval(t);requestId.current=null;setState('error');setMsg(preparation.state==='cancelled'?'File preparation was cancelled.':'File preparation needs attention. Its history is preserved.');onQueuedRef.current?.();}
          return;
        }
        const res = await callBackend(`/api/v2/me/run-requests/${polledRequestId}`, { jwt: session?.access_token });
        if(requestId.current!==polledRequestId)return;
        const status = res?.request?.status;
        if(presentation==='training'&&['done','cancelled','failed'].includes(status)){clearInterval(t);requestId.current=null;setState('idle');setMsg(status==='done'&&res?.request?.failure_reason?'The run needs attention. Its history is preserved.':status==='done'?'Run finished. Saved training status refreshed.':status==='failed'?'The run needs attention. Its history is preserved.':'The run was cancelled.');onQueuedRef.current?.();return;}
        if (status === 'consumed') { setState('running'); setMsg('Your agent is running…'); }
        else if (status === 'done') { clearInterval(t); setState('done'); setMsg(''); }
        else if (status === 'cancelled') { clearInterval(t); setState('error'); setMsg('The run was cancelled.'); }
      } catch { /* transient poll failure: keep trying until the cap */ }
    }, POLL_MS);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  // Externally-observed in-flight run: queued/running came from the SERVER (the
  // `inFlight` prop) OR from a run queued on a DIFFERENT surface in this same
  // session — most notably <RunContinueBox/> on the run detail page's "Continue
  // this run" (2026-07-18 founder report: queuing a continue, closing that
  // pop-up, and coming back to the agent page still showed "Run now" instead of
  // "Queued ✓"). Either way there's no requestId to poll (this component didn't
  // start the run), so track it via the live feed instead — polling UNCONDITIONALLY
  // from mount (not gated on state already being queued/running) is what lets it
  // DISCOVER a run that started elsewhere, not just follow one it already knew
  // about. So the button follows idle → queued → running → done without a reload.
  // The feed itself comes from the ONE shared poller (lib/live-feed-poll.ts):
  // however many <AgentActions/> are mounted (this page renders two — header +
  // Setup tab), there is a single timer and a single getSession() per tick,
  // idle-backed-off and paused while the tab is hidden or the user is typing.
  useEffect(() => {
    if (requestId.current) return;            // user-initiated runs use the poll above
    let alive = true;
    let misses = 0;
    const unsubscribe = subscribeLiveFeed((items) => {
      if (!alive) return;
      if (requestId.current) return;          // a run started from THIS component mid-poll — defer to its own poll
      const card = items.find((c) => c.skillSlug === slug && (c.status === 'queued' || c.status === 'running'));
      if (card) {
        misses = 0;
        setState(card.status as RunState);
        setMsg(card.status === 'running'
          ? 'Your agent is running…'
          : 'Queued. Waiting for the agent to start…');
      } else if (stateRef.current === 'queued' || stateRef.current === 'running') {
        // Only reset to idle once we'd SEEN a queued/running card and then lost
        // it twice in a row (finished) — never reset on a plain "still idle,
        // never found anything" tick, or a slow first poll could flash the button
        // back to "Run now" for a run that just hasn't shown up in the feed yet.
        if (++misses >= 2) {
          setState('idle');
          setMsg('');
          if(presentation==='training')onQueuedRef.current?.();
        }
      }
    });
    return () => { alive = false; unsubscribe(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // NOTE (revise refresh): the 20s router.refresh() loop that used to live here
  // duplicated <ReviseLandedPoller/> — the page-level banner poller that already
  // refreshes on its own backoff schedule while a revise is pending (and is the
  // only surface that passes revisePending). One refresh loop, not two.

  // Scroll the agent's questions into view and flash them. Used when Run is
  // pressed with unanswered questions, so they surface AT the run moment instead
  // of the run firing blind (founder: "I clicked Run and nothing happened").
  function surfaceQuestions() {
    // The questions live in the Setup TAB, which AgentTabs leaves unmounted
    // while another tab is active — so #agent-setup may not exist yet. Switch to
    // the Setup tab first (AgentTabs listens for this), THEN scroll + flash once
    // the panel has mounted. On surfaces without tabs (the activation card), the
    // open-tab event is a harmless no-op and #agent-setup is already present.
    try { window.dispatchEvent(new CustomEvent('implexa-open-tab', { detail: { key: 'setup' } })); } catch { /* best effort */ }
    const focusSetup = () => {
      const el = document.getElementById('agent-setup');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        try { window.dispatchEvent(new CustomEvent('implexa-flash-setup')); } catch { /* best effort */ }
        return true;
      }
      return false;
    };
    // Try immediately (no-tab surfaces), then keep trying while the Setup panel
    // arrives. It is now server-rendered on demand (AgentTabs navigates to
    // ?tab=setup), so it can land well after the two short retries this used to
    // do — those would fire before the panel existed and silently give up,
    // which is the same dead "I clicked Run and nothing happened" this function
    // exists to prevent. Bounded retry window, stops as soon as it lands.
    if (!focusSetup()) {
      let attempts = 0;
      const retry = setInterval(() => {
        if (focusSetup() || ++attempts > 20) clearInterval(retry);
      }, 120);
    }
  }

  async function runNow(requestedTest:PreparedTrainingTest|null=trainingTest) {
    if (runActionBusy||statusUnavailable||!isActive||revisePending) return;
    // Hard gate: never hand off a run that is missing required answers. Surface
    // the questions instead of producing a dead "nothing happened" run.
    if (blocking > 0) { surfaceQuestions(); return; }
    // Run now ALWAYS opens the pre-run pop-up so you can add a note for this run
    // (and review setup until you've dismissed it for this agent).
    await openPreRun('queue',false,requestedTest);
  }

  // "Open in a session to watch" also goes through the pop-up, so your note is
  // pushed into the live session you're about to supervise.
  async function openWatch() {
    if (needsWorkCapture || rentalCents) return;
    await openPreRun('watch');
  }

  // The ONE gate expression for the dialog. Optional preferences are excluded by
  // construction, so no later edit can accidentally re-require them.
  const blankRequired = setupFields.filter((f) => !isOptionalField(f) && (setupValues[f.key] ?? '').toString().trim() === '');

  async function openPreRun(mode: 'queue' | 'watch', skipOptionalCarry = false,requestedTest:PreparedTrainingTest|null=trainingTest) {
    if (chatRun && (mode !== 'queue' || chatStatus === 'closed' || chatSubmitting.current || proposal || publishedTarget || requestedTest)) return;
    if (trainingCheckingRef.current || runActionBusy || statusUnavailable || !isActive || revisePending || blocking > 0
      || (mode === 'watch' && (observingOpenRun || pendingUpdate || needsWorkCapture || rentalCents))) return;
    if (publishedTarget && (mode !== 'queue' || requestedTest || proposal || pendingUpdate
        || rentalCents || presentation !== 'dock' || workflowVersionId !== publishedTarget.pin.versionId
        || !inputContract || !inputContractDigest)) {
      setMsg('Reopen the published version from Setup to check these inputs.');
      return;
    }
    if(requestedTest&&mode==='watch'){setMsg('This prepared Training test must use Run now so its snapshot and result are recorded.');return;}
    lastFingerprint.current = null;
    setBetaTrial(false); setBetaTrialExpiry('');
    // Preserve which Run path the user chose even when readiness is temporarily
    // unavailable and they use Check again from the refusal dialog.
    setPreRunMode(mode);
    setTeamState(teamReview ? 'pending' : 'manual');
    setSelectedSpecialists([]);
    setSpecialistOptions([]);
    setSpecialistLoad('loading');
    const epoch = preflightEpoch.current;
    const current = () => !!runSurface.current && preflightEpoch.current === epoch && !runStatusUnavailable.current
      && trialTarget.current === trialTargetKey && currentManagedRuntimeTarget.current === managedRuntimeTargetKey;
    let setup: Awaited<ReturnType<typeof loadSetup>>;
    trainingCheckingRef.current = true;
    setTrainingChecking(true);
    try {
      if (managedRuntimeTarget) {
        const readiness = await prepareInstalledRuntime(managedRuntimeTarget, 'check');
        if (!current()) return;
        if (!readiness.ok) {
          if (onManagedRuntimeNotReady) {
            onManagedRuntimeNotReady(readiness);
            return;
          }
          const setup = new URLSearchParams(window.location.search);
          setup.set('tab', 'setup');
          setup.delete('run');
          setup.delete('fromApp');
          router.push(`/workflows/${encodeURIComponent(slug)}?${setup}`);
          return;
        }
      }
      const { data: { session } } = await supabase.auth.getSession();
      if (!current()) return;
      if (publishedTarget && session?.user?.id !== publishedTarget.accountId) throw Error('Publisher session changed');
      const runScope = workflowVersionId ? `?scope=run&versionId=${encodeURIComponent(workflowVersionId)}${publishedTarget ? `&publishedSnapshotDigest=${encodeURIComponent(publishedTarget.pin.snapshotDigest)}` : ''}${requestedTest?`&testPreparationId=${encodeURIComponent(requestedTest.testPreparationId)}&preparationDigest=${encodeURIComponent(requestedTest.preparationDigest)}`:''}` : '';
      const endpoint=`/api/v2/agent-training/agents/${encodeURIComponent(slug)}`;
      const {preflight,carryError}=await prepareTrainingRun({slug,workflowVersionId,trainingTest:requestedTest,skipOptionalCarry,
        publishedFamily: publishedTarget?.agentFamilyId,
        read:()=>callBackend(`${endpoint}${runScope}`,{jwt:session?.access_token,...(presentation==='training'?{signal:AbortSignal.timeout(45000)}:{})}),
        adopt:(body,key)=>callBackend(`${endpoint}/adopt-successor`,{jwt:session?.access_token,method:'POST',body,idempotencyKey:key})});
      if (!current()) return;
      setAdoptionError(carryError||'');
      if (preflight.state !== 'ready'
        && !(preflight.state === 'training_required' && preflight.optional && skipOptionalCarry)) {
        setTrainingGate(preflight);
        return;
      }
      setTrainingGate(null);
      // Hold the same click lock through setup. A failed read must never be
      // interpreted as consent to run without the user's saved settings.
      try {
        if (!session?.access_token) throw new Error('Missing session');
        setup = await loadSetup(session.access_token);
        const { data: { session: active } } = await supabase.auth.getSession();
        if (!active || (active.user?.id ?? active.access_token) !== (session.user?.id ?? session.access_token))
          throw new Error('Session changed');
      } catch {
        if (current()) setTrainingGate({ state: 'setup_unavailable', skipOptionalCarry });
        return;
      }
      if (!current()) return;
    } catch (error) {
      if (!current()) return;
      // Unavailable is not equivalent to eligible. Request creation still owns
      // the authoritative database gate, but input custody starts only after a
      // successful early read so late refusal cannot waste a large local hash.
      setAdoptionError('');
      setTrainingGate({ state: 'unavailable',...(error instanceof BackendError&&error.body?.reason==='training_served_snapshot_version_mismatch'
        ?{reason:'training_served_snapshot_version_mismatch' as const}:{}) });
      return;
    } finally {
      trainingCheckingRef.current = false;
      setTrainingChecking(false);
    }
    openedVersion.current = runVersion;
    setConfirmedVersion(null);
    setDontShowAgain(false);
    // ALWAYS load and keep the settings — before launching work the user must be
    // able to see and adjust what the agent will use. The preference only decides
    // whether the section starts collapsed.
    const { schema, answers, note, runInputDefaults } = setup;
    // Preferences only. A question this contract has superseded — by sharing its
    // key or by naming it in `replaces` — belongs to the Run Inputs section
    // below, and rendering it here too is how the form came to ask for the raw
    // video twice under two names.
    if (confirmedChat && confirmedChat.defaults !== JSON.stringify(runInputDefaults)) {
      confirmedChat.finish('version_changed');
      return;
    }
    const durableSetup = reusablePreferences(schema, inputContract);
    setSetupFields(proposal || publishedTarget ? [] : durableSetup);
    setSetupValues(Object.fromEntries(durableSetup.map((f) => [f.key, (answers[f.key] ?? '').toString()])));
    // …and the other half of that same split: the questions this contract DID
    // take over are answered here, from the answers the user already saved under
    // those very keys. Filtering them out of the section above without seeding
    // them here is what made the pop-up open blank on a fully-configured agent.
    const savedInputs = readSavedRunInputs(inputContract, publishedTarget ? {} : runInputDefaults);
    // Honor the selected access method before Desktop opens any saved path.
    let openingOverrides = inputOverrides;
    if (chatRun) {
      // Read only after normal runtime and training preflight. Block confirmation
      // until every selection, including ordered multi-file inputs, has resolved.
      setChatStatus('checking');
      setShowSetupModal(true);
      const draft = await readChatRun(chatRun, 'bind');
      // Returning from native consent triggers a Mac readiness probe. It may
      // block submit, but keep these inputs on the same mounted version.
      if (!runSurface.current || currentRunVersion.current !== runVersion ||
          currentManagedRuntimeTarget.current !== managedRuntimeTargetKey) return;
      try {
        if (!draft || chatRun.slug !== slug || chatRun.source !== source || chatRun.versionId !== workflowVersionId) throw Error();
        openingOverrides = {};
        const bound: Record<string,DeferredRunInputSelection> = {};
        for (const [key, value] of Object.entries(draft.values)) {
          const field = typedFields.find(f => f.key === key);
          const list = Array.isArray(value) ? value : [value];
          if (!field || (field.cardinality === 'many') !== Array.isArray(value)
              || list.some(v => typeof v !== 'string' || (field.kind === 'file' && v !== '')
                || (field.kind === 'choice' && v && !field.options?.includes(v)))) throw Error();
          openingOverrides[key] = value;
        }
        for (const [index,{key,selection}] of draft.attachments.entries()) {
          const field = typedFields.find(f => f.key === key);
          if (!field || field.kind !== 'file' || key !== draft.files[index] || !selection.ok
              || selection.inputSessionId !== draft.sessionId) throw Error();
          if (selection.selectionId) {
            if (field.cardinality !== 'one' || selection.inputKey !== key || bound[key]
                || !selection.displayName || !selection.mediaType || !selection.requiredMachineId
                || !Number.isSafeInteger(selection.sizeBytes)) throw Error();
            bound[key] = selection as DeferredRunInputSelection;
            openingOverrides[key] = '';
          } else {
            const accepted = resolvePickerResult(selection,field);
            if (accepted.kind !== 'bound') throw Error();
            openingOverrides = bindInputValue(openingOverrides,field,accepted.binding);
          }
        }
        const settings = Object.fromEntries(durableSetup.map(f => [f.key, String(answers[f.key] ?? '')]));
        for (const [key,value] of Object.entries(chatSettingsSaved ? {} : draft.preferences)) {
          if (!Object.hasOwn(settings,key) || typeof value !== 'string') throw Error();
          settings[key] = value;
        }
        setSetupValues(settings);
        setRunNote(draft.note);
        setDeferredSelections(bound);
        setInputOverrides(openingOverrides);
        inputSessionRef.current = draft.sessionId;
        setChatStatus('ready');
      } catch {
        setChatStatus('unavailable');
        return;
      }
    }
    const openingBindings = resolveEffectiveInputs(inputContract, savedInputs.bindable, openingOverrides);
    savedInputs.filesToVerify = savedInputs.filesToVerify.filter(field =>
      (!chatRun || !Object.hasOwn(openingOverrides, field.key)) &&
      playbookFileSelected(field.key, inputContract, openingBindings) !== false);
    setSavedInputValues(savedInputs.values);
    setInputDefaults(savedInputs.bindable);
    setInputErrors({});
    // Freeze one identity before either automatic verification or a user click
    // can start. Reuse a restored session only while its per-run overrides are
    // still alive; a successful queue clears both below.
    const modalInputSessionId = inputSessionRef.current || crypto.randomUUID();
    inputSessionRef.current = modalInputSessionId;
    setInputSessionId(modalInputSessionId);
    setSetupOpen(!!chatRun || !setupCollapsed(slug));
    // Seed the standing note: prefer the live (possibly unsaved) draft the Setup
    // card mirrored, so a note typed-but-not-saved before clicking Run is carried;
    // else the saved note. loadedStandingNote tracks the SAVED baseline for dirty
    // detection on submit.
    const draft = chatRun ? undefined : getAgentNoteDraft(slug);
    setLoadedStandingNote(note);
    setStandingNote(!proposal && !publishedTarget && draft !== undefined ? draft : note);
    // The per-run note + attachments are ONE-OFF (they ride the run-request, not the
    // saved standing note) — so they always start empty here, never pre-loaded from
    // the saved note. The standing note is edited in the Setup card, not this pop-up.
    if (!chatRun) setRunNote('');
    setRunFiles([]);
    // Only picks made in this unsubmitted form are safe to release. Restored
    // bindings may still be needed by a production or another native window.
    replaceableRunInputs.current.clear();
    setShowSetupModal(true);
    // Files are verified on the machine that holds them, so the pop-up opens
    // NOW and each saved source resolves into it. Blocking the dialog on a
    // several-hundred-megabyte hash would trade one bad Run click for another.
    void verifySavedFileInputs(savedInputs.filesToVerify, modalInputSessionId);
  }

  async function loadSetup(jwt: string): Promise<{
    schema: SetupField[]; answers: Record<string, string | number | boolean | null>; note: string;
    runInputDefaults: Record<string, string>;
  }> {
    const setup = await callBackend(`/api/v2/agents/${encodeURIComponent(slug)}/setup?source=${encodeURIComponent(source)}`,
      { jwt, signal: AbortSignal.timeout(30000) });
    const record = (value: unknown) => !!value && typeof value === 'object' && !Array.isArray(value);
    const validField = (field: SetupField) =>
      typeof field?.key === 'string' && field.key.trim() && typeof field.question === 'string' && field.question.trim()
      && ['text', 'file', 'choice'].includes(field.kind)
      && (field.optional === undefined || typeof field.optional === 'boolean')
      && (field.default == null || typeof field.default === 'string')
      && (field.options === undefined || (Array.isArray(field.options) && field.options.every(option => typeof option === 'string')));
    // Preserve a bare settings response. A tagged GET reply must identify
    // the exact requested agent. Either can carry unanswered questions.
    const tagged = setup?.ok !== undefined || setup?.slug !== undefined || setup?.source !== undefined;
    if (!record(setup) || setup.error || setup.reason
      || (tagged && (setup.ok !== true || setup.slug !== slug || setup.source !== source || setup.runInputDefaults === undefined))
      || !Array.isArray(setup.schema) || !setup.schema.every(validField)
      || !record(setup.answers) || Object.values(setup.answers).some(value => value !== null && typeof value === 'object')
      || typeof setup.note !== 'string'
      || (setup.runInputDefaults !== undefined && (!record(setup.runInputDefaults)
        || Object.values(setup.runInputDefaults).some(value => typeof value !== 'string'))))
      throw new Error('Setup unavailable');
    // A bare legacy response can omit defaults. Never derive them from raw
    // answers because the server excludes retired keys for this particular pin.
    const { schema, answers, note, runInputDefaults = {} } = setup;
    return { schema, answers, note, runInputDefaults };
  }

  function pauseIfManagedSetupChanged() {
    if (!managedRuntimeTarget) return false;
    if (!runSurface.current) return true;
    const sameTarget = currentManagedRuntimeTarget.current === managedRuntimeTargetKey;
    if (sameTarget && !runStatusUnavailable.current) return false;
    setState('idle');
    setMsg('');
    setShowSetupModal(sameTarget);
    return true;
  }

  // A version can change after a click, during setup, admission or a retry.
  // Watch has no versioned request envelope, so it cannot accept an update.
  function pauseIfVersionChanged() {
    if (runSurface.current && currentRunVersion.current === runVersion && !staleRunForm
      && (!pendingUpdate || runInstalledVersionConfirmed)) return false;
    setState('idle');
    setMsg('The agent version changed. Review the current version before starting a run.');
    return true;
  }

  // Submit the pop-up: save any reviewed setup (+ remember the dismissal), then
  // either queue it hands-off or open a session to watch — carrying the note.
  async function takeChatApproval() {
    if (!chatRun) return true;
    if (chatSubmitting.current || runStatusUnavailable.current || chatStatus !== 'ready') return false;
    chatSubmitting.current = true;
    const approval = await readChatRun(chatRun, 'consume', inputSessionRef.current || undefined);
    if (!approval || !runSurface.current || pauseIfVersionChanged() || runStatusUnavailable.current) {
      setChatStatus('unavailable');
      setMsg('This review could not be confirmed. Start a new review from chat. Nothing was queued.');
      return false;
    }
    setChatStatus('closed');
    return true;
  }

  async function submitPreRun() {
    // REQUIRED-ONLY. Blocking on every displayed field made an optional preference
    // — correctly skippable during activation — required again at the first Run
    // click, which silently undid the whole tier split one surface later.
    if (runStatusUnavailable.current || !workCaptureRuntimeReady || (needsWorkCapture && preRunMode !== 'queue')
        || staleRunForm || (pendingUpdate && !runInstalledVersionConfirmed)
        || blankRequired.length || missingRequiredForRun().length
        || awaitingBrollBudget
        || revisionIssue
        || betaTrial && (Object.keys(deferredSelections).length > 0 || !betaTrialExpiry || preRunMode !== 'queue')
        || Object.keys(preparingInputRef.current).length) return;
    if (chatSubmitting.current || chatStatus !== 'ready' || teamBlocked || specialistStarting.current || reviewLocked) return;
    if (publishedTarget && (preRunMode !== 'queue' || selectedSpecialists.length || pendingUpdate
        || proposal || betaTrial || rentalCents || trainingTest || workflowVersionId !== publishedTarget.pin.versionId)) {
      setMsg('Reopen the published version from Setup.');
      return;
    }
    if (proposal && (preRunMode !== 'queue' || selectedSpecialists.length || !hasDeferredInput
      || pendingUpdate || betaTrial || rentalCents || trainingTest || runNote || runFiles.length)) {
      setMsg('Review the proposal and choose a fresh file on this Mac.');
      return;
    }
    const usingSpecialists = selectedSpecialists.length > 0;
    if (usingSpecialists && runNote.trim().length > 2000) {
      setMsg('Shorten your creative direction to 2,000 characters or fewer.');
      return;
    }
    if (usingSpecialists && (!specialistRunVersion || betaTrial || pendingUpdate || !specialistKey || !specialistFile || !inputSessionId
        || Object.keys(deferredSelections).length || Object.keys(inputBindings).some(key => key !== specialistKey))) {
      setMsg(specialistFile && !Object.keys(deferredSelections).length
        ? 'For this specialist run, use one file with no other run inputs.'
        : 'Choose your file with the specialists selected so Tukido can verify the handoff.');
      return;
    }
    if (chatRun && (preRunMode !== 'queue' || chatRun.versionId !== workflowVersionId)) return;
    if (usingSpecialists) specialistStarting.current = true;
    // An uncertain delivery may commit after this tab loses its response.
    replaceableRunInputs.current.clear();
    setSetupSaving(true);
    setMsg('');
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (pauseIfVersionChanged()) return;
      if (chatRun && (session?.user.id !== chatRun.ownerId || !(await readChatRun(chatRun,'peek')) || pauseIfVersionChanged())) {
        setChatStatus('unavailable');
        return;
      }
      // The PER-RUN note: the user's one-off prose for THIS run + any attached file
      // PATHS, combined. It is one-off — it rides the run-request `note` (queue path)
      // or the prefilled prompt (watch path), and is NEVER written to the saved
      // standing note (__agent_note). The drainer reads it back from the request's
      // `intent` and passes it to run_agent_now, which combines it with the standing
      // note for the run. Net: the saved note stays clean; this applies to just this run.
      const perRunNote = typedFields.length ? runNote.trim() : composeNoteWithFiles(runNote, runFiles);
      // Persist reviewed setup answers AND the (explicit, clearly-labeled) standing
      // note — the ONE-OFF runNote above is still never written to the standing note.
      // Saving the standing note here is what stops a note typed in Setup (or edited
      // in this pop-up) from being lost when the user clicks Run before Save.
      const noteDirty = standingNote.trim() !== loadedStandingNote.trim();
      if (!publishedTarget && !proposal && (setupFields.length || noteDirty)) {
        const saved = await callBackend(`/api/v2/agents/${encodeURIComponent(slug)}/setup`, {
          jwt: session?.access_token,
          method: 'POST',
          body: { answers: { ...setupValues, __agent_note: standingNote.trim() }, source },
        });
        if ((preRunMode === 'watch' || confirmedChat) && saved?.ok !== true) {
          setMsg('Tukido couldn’t confirm your settings were saved. Try again before opening Claude.');
          return;
        }
        if (!chatRun) clearAgentNoteDraft(slug); // persisted — drop the cross-component draft
        if (dontShowAgain) markSetupCollapsed(slug);
      }
      if (pauseIfVersionChanged() || pauseIfManagedSetupChanged() || runStatusUnavailable.current) return;
      if (usingSpecialists && specialistRunVersion && specialistKey && specialistFile && inputSessionId) {
        const versions = [...selectedSpecialists].sort();
        const identity = JSON.stringify([specialistRunVersion, versions, specialistKey, specialistFile.artifactId, specialistFile.sha256, inputSessionId, perRunNote]);
        if (specialistAttempt.current?.identity !== identity) {
          specialistAttempt.current = { identity, key: crypto.randomUUID() };
        }
        const attempt = specialistAttempt.current;
        if (!attempt.plan) {
          for (const versionId of versions) {
            const option = specialistOptions.find(item => item.available && item.connected && item.versionId === versionId);
            if (!option?.available || !session) throw new Error('Check your selected specialists and try again.');
            const payload = await callBackend(`/api/v2/agents/${encodeURIComponent(option.slug)}/activation`,
              { jwt: session.access_token });
            const checklist = mapActivationChecklist(payload, option.slug);
            if (!checklist || checklist.setupContext?.versionId !== versionId
                || checklist.setupContext?.accountId !== session.user.id) {
              throw new Error(`Open ${option.name} in Setup to confirm the version and account.`);
            }
            const permissions = checklist.steps.find(step => step.id === 'permissions');
            if (permissions?.data?.items?.some(item => item.group === 'shell' && item.tier === 2
                && !item.optional && item.granted !== true)) {
              throw new Error(`Open ${option.name} in Setup and review “Run commands on your computer” for this specialist. Nothing has started.`);
            }
            if (checklist.managedRuntimeSetup) {
              const runtime = await prepareInstalledRuntime({ slug: option.slug, versionId, accountId: session.user.id }, 'prepare');
              if (!runtime.ok) {
                throw new Error(runtime.diskShortfall
                  ? `Free ${runtime.diskShortfall} on this Mac to prepare ${option.name}.`
                  : `Open ${option.name} in Setup to finish preparing its tools.`);
              }
            }
          }
        }
        if (pauseIfVersionChanged() || pauseIfManagedSetupChanged()) return;
        if (chatRun && !(await takeChatApproval())) return;
        const id = await runWithSpecialists({
          primaryVersionId: specialistRunVersion, versions, name: name || slug, input: specialistFile, inputKey: specialistKey, inputSessionId,
          note: perRunNote || undefined, idempotencyKey: attempt.key, prepared: attempt.plan,
          rememberPlan: plan => { attempt.plan = plan; },
        });
        specialistAttempt.current = null;
        if (!chatRun) writeRunNoteDraft(slug, '');
        setRunNote('');
        setInputOverrides({});
        setDeferredSelections({});
        inputSessionRef.current = null;
        setInputSessionId(null);
        try { if (!chatRun) sessionStorage.removeItem(`implexa:run-inputs:${slug}:${specialistRunVersion}`); } catch { /* private mode */ }
        setShowSetupModal(false);
        notifyRunActivity();
        router.push(`/runs/productions/${id}`);
        return;
      }
      // Keep a deferred picker in view until Desktop accepts the preparation or
      // Tukido can show a specific next action. A failed check keeps the input.
      if (!hasDeferredInput && !needsWorkCapture) setShowSetupModal(false);
      // Carry the per-run note into the run: the queue path sends it as the run-request
      // `note`; the watch path puts it (paths included) in the prefilled prompt of the
      // session you're about to supervise.
      if (preRunMode === 'watch' && !typedFields.length) {
        await doWatch(perRunNote || undefined);
        setConfirmedVersion(null);
      } else await doQueue(perRunNote || undefined);
    } catch (e) {
      setMsg(productionStartMessage(e, e instanceof Error ? e.message : 'Could not save your input. Try again.'));
    } finally {
      specialistStarting.current = false;
      setSetupSaving(false);
    }
  }

  // PRIMARY path: always queue. The drainer (or an open Claude session's hook)
  // runs it hands-off on the user's machine — same for every agent, so there's no
  // confusing split and no double-run. The result lands in the inbox.
  /**
   * Ask the server whether these exact inputs already ran. ADVISORY — it returns
   * the fingerprint to stamp on the request either way, and any failure returns
   * nothing, because a backstop that can block Run is worse than no backstop.
   */
  async function precheckDuplicate(note: string | undefined, files: string[], bindings:RunInputBindings) {
    // Deferred files have no content digest until Desktop completes registration.
    if(Object.keys(deferredSelections).length)return {fingerprint:null,duplicate:null};
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const r = await callBackend(`/api/v2/agents/${encodeURIComponent(slug)}/run-precheck`, {
        jwt: session?.access_token, method: 'POST',
        // Paths only for now — the desktop has no content-digest bridge yet, so the
        // server reports digestQuality:'weak' and phrases its warning accordingly
        // ("same file locations, contents not checked") rather than overclaiming.
        body: { source, note: note || '', files: files.map((path) => ({ path })),
          ...(typedFields.length ? {workflowVersionId,inputBindings:serializeArtifactBindings(bindings)} : {}) },
      });
      return { fingerprint: (r?.fingerprint as string) ?? null, duplicate: r?.duplicate ?? null };
    } catch { return { fingerprint: null, duplicate: null }; }
  }

  async function doQueue(note?: string, opts?: { force?: boolean; fingerprint?: string | null; admitted?: boolean; executionMachineId?: string | null; inputBindingsOverride?: RunInputBindings }) {
    if (queueInFlightRef.current || runActionBusy || runStatusUnavailable.current || pauseIfVersionChanged()) return;
    queueInFlightRef.current = true;
    try {
      await doQueueLocked(note, opts);
    } finally {
      queueInFlightRef.current = false;
    }
  }

  async function doQueueLocked(note?: string, opts?: { force?: boolean; fingerprint?: string | null; admitted?: boolean; executionMachineId?: string | null; inputBindingsOverride?: RunInputBindings }) {
    // Remember the note BEFORE the duplicate check can early-return, or "Run again
    // anyway" replays the run with the note dropped — silently different work.
    lastNote.current = note;
    // Check ONCE, before queuing. `force` is the user having already seen the
    // warning and said run anyway — never re-ask, or the confirm becomes a loop.
    // On a forced retry prefer the explicit value, then the remembered one — never
    // fall through to null just because this call skipped the precheck.
    let fingerprint = opts?.fingerprint ?? lastFingerprint.current ?? null;
    if (!opts?.force) {
      const pre = await precheckDuplicate(note, runFiles, opts?.inputBindingsOverride ?? inputBindings);
      if (pauseIfVersionChanged()) return;
      fingerprint = pre.fingerprint;
      lastFingerprint.current = pre.fingerprint;
      if (pre.duplicate) {
        const d = pre.duplicate as { message: string; runId: string | null };
        setDupe({ message: d.message, runId: d.runId ?? null, fingerprint });
        return; // wait for the user; nothing is queued
      }
    }
    setState('queuing');
    setMsg('');
    setCapCard(null);
    setSetupCard(null);
    setReviewFix(null);
    let proposalPosted = false;
    let proposalAccepted = false;
    let videoToolsRefusal: SetupRequiredCardData | null = null;
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (publishedTarget && session?.user?.id !== publishedTarget.accountId) {
        throw Error('The signed-in account changed. Reopen the published version from Setup.');
      }
      // The machine the Desktop bridge says it is — a NAME the backend resolves
      // against its own reports, never a readiness claim. Absent on plain web.
      // After a Recheck admission, THE machine the admission was proven on wins.
      const executionMachineId = opts?.executionMachineId ?? (await desktopBridge()?.executionMachineId?.().catch(() => null) ?? null);
      if (pauseIfVersionChanged()) return;
      // Readiness and a missing packaged dependency can be discovered on
      // successive reads of a fresh Mac. Give each task one attempt per click.
      let freshnessRefreshAvailable = true;
      let mediaPreparationAvailable = true;
      let automaticRecoveryError: unknown = null;
      const refreshExactLocalAdmissionEvidence = async (card: SetupRequiredCardData) => {
        const prepareTools = isManagedVideoToolsSetupRefusal(card);
        if (prepareTools ? !mediaPreparationAvailable
          : !freshnessRefreshAvailable || (!isExactMachineOfflineSetupRefusal(card) && !isProbeOnlySetupRefusal(card))) return false;
        if (!executionMachineId || card.machine.id !== executionMachineId) return false;
        const native = desktopBridge();
        if (!native?.executionMachineId || !native.recheckMachineCapabilities) return false;
        const bridgeMachine = await native.executionMachineId().catch(() => null);
        if (bridgeMachine !== executionMachineId) return false;
        if (prepareTools && (!workflowVersionId || !native.prepareRunMediaTools
            || card.agent?.workflow_version_id !== workflowVersionId || card.agent.slug !== slug)) return false;
        if (prepareTools && workflowVersionId && native.prepareRunMediaTools) {
          mediaPreparationAvailable = false;
          setMsg('Preparing video tools on this Mac…');
          const prepared = await native.prepareRunMediaTools({ slug, versionId: workflowVersionId, machineId: executionMachineId })
            .catch(() => ({ ok: false }));
          if (!prepared.ok) {
            videoToolsRefusal = videoToolsStorageCard(card, prepared);
            return false;
          }
        } else {
          freshnessRefreshAvailable = false;
        }
        setMsg('Rechecking this Mac…');
        const refreshed = await native.recheckMachineCapabilities().catch(() => ({ ok: false, machineId: null }));
        // The full Desktop transaction echoes the exact machine whose presence,
        // engine report, and capability attestation were renewed. An older or
        // ambiguous bridge response cannot authorize automatic recovery.
        return refreshed.ok === true
          && refreshed.machineId === executionMachineId;
      };
      const admissionBody = { workflowSlug: slug, ...(workflowVersionId ? { workflowVersionId } : {}), ...(executionMachineId ? { executionMachineId } : {}) };
      const readAdmission = () => callBackend('/api/v2/me/run-admission', {
          jwt: session?.access_token, method: 'POST', body: admissionBody,
      });
      const requireExactBackendReadmission = async (originalError: unknown) => {
        let refusal = originalError;
        while (true) {
          const setup = parseSetupRequired(refusal);
          if (!setup || !(await refreshExactLocalAdmissionEvidence(setup))) throw refusal;
          automaticRecoveryError ??= originalError;
          try {
            const admission = await readAdmission();
            if (!(admission?.ok === true && admission?.admitted === true
                && admission?.machine?.id === executionMachineId)) throw refusal;
            return admission;
          } catch (error) {
            if (error === refusal || !parseSetupRequired(error)) throw refusal;
            refusal = error;
          }
        }
      };
      // ADMISSION BEFORE CREATION (0346). Ask the backend whether the selected
      // machine can run this version before a request, run or launch exists.
      // The request itself re-runs the same decision, so this cannot be skipped
      // to gain anything; it exists so the modal appears IMMEDIATELY at the click.
      if (!opts?.admitted) {
        let admission;
        try {
          admission = await readAdmission();
        } catch (firstAdmissionError) {
          admission = await requireExactBackendReadmission(firstAdmissionError);
          setMsg('');
        }
        if (!(admission?.ok === true && admission?.admitted === true)) {
          throw new Error(admission?.reason ? `Tukido could not verify this computer’s readiness (${admission.reason}). Nothing was queued.` : 'Tukido could not verify this computer’s readiness. Nothing was queued.');
        }
      }
      if (pauseIfVersionChanged()) return;
      // Freeze the complete request before its first birth attempt. If that
      // authoritative boundary races a transient Desktop probe, the one allowed
      // replay below sends this exact object — never live/mutated form state.
      const needsFollowUpMachine = !!inputContract?.followUp?.length &&
        [...inputContract.fields,...inputContract.followUp].some(field=>field.kind==='file');
      if(needsFollowUpMachine&&!executionMachineId){
        throw new Error('Open this agent on the desktop that holds the inputs so the next step can continue there.');
      }
      if (proposal && (opts?.force || opts?.inputBindingsOverride || note || betaTrial || trainingTest || rentalCents
        || pendingUpdate || !hasDeferredInput || !desktopBridge()?.startRunInputPreparation))
        throw Error('Check this proposal again in Tukido Desktop.');
      let rentalOrderId: string | undefined;
      if (rentalCents && workflowVersionId) {
        if (!confirmedChat) {
          setRentalReview(true);
          const approved = await new Promise<boolean>(resolve => { rentalReply.current = resolve; });
          rentalReply.current = null;
          setRentalReview(false);
          if (!approved) { setState('idle'); return; }
        }
        const current = (await supabase.auth.getUser()).data.user;
        if (pauseIfVersionChanged()) return;
        if (!current || current.id !== session?.user.id) throw Error('Sign in again to confirm this rental.');
        // The review can expire while the price dialog is open. Consume
        // once before the first order write, never after accepting a price.
        if (chatRun && (current.id !== chatRun.ownerId || !(await takeChatApproval()))) {
          setState('idle');
          return;
        }
        const {data, error} = await supabase.rpc('confirm_marketplace_rental', {
          p_version: workflowVersionId, p_cents: rentalCents, p_confirmation: crypto.randomUUID(),
        });
        if (error || typeof data !== 'string') throw Error('This rental offer changed or is unavailable. Reopen the agent to check the price.');
        rentalOrderId = data;
      }
      const requestBody = proposal ? proposalPost(proposal, {
        accountId: session?.user.id, slug, versionId: workflowVersionId, digest: inputContractDigest,
        contract: inputContract, machineId: executionMachineId, sessionId: inputSessionId,
        bindings: inputBindings, selections: deferredSelections,
      }) : {
        ...(rentalOrderId ? {rentalOrderId, workflowVersionId} : {}),
        ...(needsFollowUpMachine ? {requiredMachineId:executionMachineId} : {}),
        workflowSlug: slug, source: confirmedChat?.executor ? 'chat_'+confirmedChat.executor : 'dashboard', kind: 'run',
        ...(confirmedChat?.model ? {chatModel:confirmedChat.model} : {}),
        ...(trainingTest?{trainingTest}:{}),
        ...(publishedTarget ? { publishedRunCheck: publishedTarget.pin } : {}),
        ...(note ? { note } : {}),
        // Stamp what these inputs hash to, so the NEXT identical ask is recognised.
        ...(fingerprint ? { inputFingerprint: fingerprint } : {}),
        // Carries the card's "Run anyway" through. We ask, we never forbid.
        ...(opts?.force ? { force: true } : {}),
        // An explicit empty contract still pins the version and digest. Field
        // count controls the form, not whether the backend requires an envelope.
        ...(inputContract && workflowVersionId && inputContractDigest ? {
          workflowVersionId,
          inputContractDigest,
          inputBindings: serializeArtifactBindings(opts?.inputBindingsOverride ?? inputBindings),
          inputSessionId,
          ...(Object.keys(deferredSelections).length ? {
            deferredInputManifest: Object.fromEntries(Object.entries(deferredSelections).map(([key, value]) => [key, {
              selectionId: value.selectionId, sizeBytes: value.sizeBytes, mediaType: value.mediaType,
              fileExtension: value.fileExtension,
            }])),
            requiredMachineId: Object.values(deferredSelections)[0]?.requiredMachineId,
          } : {}),
        } : {}),
        ...(pendingUpdate && runInstalledVersionConfirmed ? { allowSupersededInstalledVersion: true } : {}),
        ...(executionMachineId ? { executionMachineId } : {}),
      };
      let res;
      let preparedTrial: PreparedOwnerTrial | null = null;
      let trialContext: Parameters<typeof prepareOwnerTrial>[0] | null = null;
      if (betaTrial) {
        if (!session?.user.id || !workflowVersionId || trainingTest) throw Error('Sign in and review this exact Agent version.');
        const epoch = trialEpoch.current, key = trialTargetKey;
        trialContext = { target: { accountId: session.user.id, slug, versionId: workflowVersionId }, bridge: desktopBridge() || {},
          getSession: async () => (await supabase.auth.getSession()).data.session, callBackend,
          current: () => trialEpoch.current === epoch && trialTarget.current === key && queueInFlightRef.current };
        preparedTrial = await prepareOwnerTrial(trialContext, requestBody, new Date(betaTrialExpiry).toISOString());
        setTrialReviewConfirmed(false); setTrialReview(preparedTrial);
        const approved = await new Promise<boolean>(resolve => { trialReply.current = resolve; });
        trialReply.current = null; setTrialReview(null);
        if (!approved || !trialContext.current()) { setState('idle'); return; }
      }
      if (pauseIfVersionChanged() || pauseIfManagedSetupChanged()) return;
      try {
        if (chatRun && !rentalOrderId && (session?.user.id !== chatRun.ownerId || !(await takeChatApproval()))) {
          setState('idle');
          return;
        }
        proposalPosted = !!proposal;
        res = preparedTrial && trialContext ? await submitOwnerTrial(trialContext, preparedTrial) : await callBackend('/api/v2/me/run-requests', {
          jwt: session?.access_token, method: 'POST', body: requestBody,
        });
      } catch (firstError) {
        if (preparedTrial || proposal) throw firstError; // Recheck the durable receipt before submitting again.
        if (projectBundleRefusal(firstError)) throw firstError;
        const transient = parseSetupRequired(firstError);
        // Only typed no-birth refusals can use any remaining automatic setup.
        if (!transient) throw automaticRecoveryError ?? firstError;
        // The Desktop refresh is evidence, never an admission decision. Ask the
        // backend again for the exact frozen slug/version/machine before the
        // single immutable birth replay. Any non-typed or ambiguous response
        // retains the original no-birth card.
        try {
          await requireExactBackendReadmission(firstError);
        } catch (readmissionError) {
          throw parseSetupRequired(readmissionError) ? readmissionError : firstError;
        }
        setMsg('');
        // Exactly one replay. A second refusal, network ambiguity, or any other
        // result is handled normally and is never retried again here.
        if (pauseIfVersionChanged() || pauseIfManagedSetupChanged()) return;
        try {
          res = await callBackend('/api/v2/me/run-requests', {
            jwt: session?.access_token, method: 'POST', body: requestBody,
          });
        } catch (secondError) {
          if (projectBundleRefusal(secondError)) throw secondError;
          throw parseSetupRequired(secondError) ? secondError : firstError;
        }
      }
      if (proposal && !isProposalPreparation(res)) throw Error('Check this proposal for a confirmed file preparation.');
      if (res?.ok === true && res?.preparing === true && typeof res?.preparation?.id === 'string') {
        proposalAccepted = !!proposal;
        const preparationId = res.preparation.id as string;
        const bridge = desktopBridge();
        const selectionIds = Object.values(deferredSelections).map((value) => value.selectionId);
        try {
          if (!bridge?.startRunInputPreparation || !selectionIds.length) {
            throw new Error('This Desktop cannot prepare the selected file in the background. Update Tukido and try again.');
          }
          const started = await bridge.startRunInputPreparation({ preparationId, selectionIds });
          if (!started.ok) throw new Error(started.error || 'Desktop could not start input preparation.');
        } catch (error) {
          // The durable intent already exists. If Desktop cannot take ownership,
          // close it immediately so Active Agents never shows an immortal
          // "Preparing file" row with no local worker behind it.
          await callBackend(`/api/v2/me/run-input-preparations/${encodeURIComponent(preparationId)}/cancel`, {
            jwt: session?.access_token, method: 'POST',
          }).catch(() => null);
          throw error;
        }
        if (confirmedChat) {
          chatReceipt.current = true;
          return confirmedChat.finish('preparing',preparationId);
        }
        requestId.current = preparationId;
        pollStart.current = Date.now();
        setInputOverrides({});
        setDeferredSelections({});
        inputSessionRef.current = null;
        setInputSessionId(null);
        setState('preparing');
        notifyRunActivity();
        setMsg('Preparing your file in the background. You can leave this page; the agent will start automatically when verification finishes.');
        setShowRunModal(false);
        setShowSetupModal(false);
        setConfirmedVersion(null);
        if(presentation==='training')onQueuedRef.current?.();else viewRunProgress();
        return;
      }
      // A 2xx transport response is not a queue receipt.  Do not clear inputs,
      // redirect, or render Queued unless the server confirms the one request it
      // created.  This also protects against a proxy accidentally normalising a
      // typed refusal into HTTP 200 with {ok:false}.
      if (projectBundleRefusal(res)) throw new BackendError('Project bundle needs an updated Planner export', 409, res);
      const confirmedRequestId = confirmedRunRequestId(res);
      if (!confirmedRequestId) {
        if (automaticRecoveryError) throw automaticRecoveryError;
        throw new Error(res?.error || 'The server did not create a run request.');
      }
      if (confirmedChat) {
        chatReceipt.current = true;
        return confirmedChat.finish('queued',confirmedRequestId);
      }
      requestId.current = confirmedRequestId;
      pollStart.current = Date.now();
      if (hasDeferredInput || needsWorkCapture) setShowSetupModal(false);
      // The override belonged to the run that just went out. Keeping it would
      // make the NEXT Run open on a value the user chose for a different run and
      // never asked to keep — exactly the carried-over input a per-run contract
      // exists to prevent. The saved defaults stay; they are the standing answer.
      setInputOverrides({});
      inputSessionRef.current = null;
      setInputSessionId(null);
      setConfirmedVersion(null);
      setState('queued');
      // Other mounted surfaces (the second <AgentActions/>, Home) should see
      // this run promptly — snap the shared live-feed cadence back to base.
      notifyRunActivity();
      if (res.request.status === 'pending' && !res.idempotent && !res.alreadyQueued) notifyWorkQueued();
      setMsg('Queued. It runs hands-off on your computer (Claude open / Mac awake) — the result lands in your Tukido inbox, usually within a few minutes.');
      // Land the user where the run actually shows itself starting — the Active
      // Agents loader on /workflows (founder ask: "redirect to agent home so I can
      // see the loader starting"). EXCEPTION: on the very first queued run ever,
      // show the one-time permissions heads-up modal first, then redirect when they
      // acknowledge — so that crucial note isn't skipped past.
      if (!consumerMarketplace && !firstRunPermsSeen()) {
        setShowPermsNote(true);
        markFirstRunPermsSeen();
        setShowRunModal(true);
      } else if(presentation!=='training') {
        viewRunProgress();
      }
      if(presentation==='training'){setShowSetupModal(false);setShowRunModal(true);onQueuedRef.current?.();}
    } catch (e) {
      if (proposal) {
        const fix = !proposalAccepted && proposalRefusal(e, !!parseSetupRequired(e));
        if (fix) {
          setReviewFix(fix);
          setState('idle');
          setMsg(fix.message);
          return;
        }
        if (proposalPosted) {
          setState('error');
          setProposalUncertain(true);
          setMsg('Tukido couldn’t confirm the request. Reopen this proposal to check Work before trying again.');
          return;
        }
      }
      if (needsWorkCapture && e instanceof BackendError && [
        'work_capture_target_required','work_capture_target_not_delivered','work_capture_target_unavailable',
      ].includes(e.body?.reason)) {
        setInputOverrides(previous=>({...previous,[WORK_CAPTURE_INPUT]:''}));
        setWorkCapturePickerRevision(previous=>previous+1);
        setInputError(WORK_CAPTURE_INPUT,e.message);
        setState('idle');
        setMsg('');
        setShowSetupModal(true);
        return;
      }
      const bundle = projectBundleRefusal(e);
      if (bundle) {
        setState('idle'); setMsg(''); setBundleRefusal(bundle);
        setShowSetupModal(false);
        return;
      }
      // A capability refusal is NOT an error — it's a decision the user can make
      // right here (switch engine / grant it / run anyway), so it gets the card
      // rather than a red dead-end sentence.
      const cap = e instanceof BackendError && e.status === 409 ? e.body?.needsCapability : null;
      if (cap && !proposal) {
        setState('idle');
        setMsg('');
        setCapCard(cap as CapabilityCardData);
        return;
      }
      // "Setup required before this agent can run." — a decision, not an error.
      // The modal shows what is missing on WHICH computer; nothing was queued.
      if (e instanceof BackendError && e.body?.reason === 'managed_runtime_setup_required' && managedRuntimeTarget) {
        setState('idle');
        setMsg('Finish preparing this agent’s tools on this Mac, then try again.');
        return;
      }
      const setup = videoToolsRefusal || parseSetupRequired(e);
      if (setup) {
        setState('idle');
        setMsg('');
        setSetupCard(setup);
        return;
      }
      // "This agent version is incomplete" — the version, not this computer,
      // cannot be admitted. Production's Planner v26 fell through to the line
      // below and the owner read only "Request failed (409)".
      const versionContract = parseVersionContractRefusal(e);
      if (versionContract) {
        setState('idle');
        setMsg('');
        setVersionRefusal(versionContract);
        return;
      }
      setState('error');
      setMsg(e instanceof Error ? e.message : 'Could not queue the run. Try again.');
    }
  }

  // SECONDARY path: open Claude Code with the run PREFILLED so the user can watch
  // / supervise it live. Deliberately does NOT queue a run-request, so the drainer
  // won't also fire it (no double-run). The per-run note is pushed into the prompt
  // so it's part of the session you're watching.
  async function recheckProjectBundle() {
    if (bundleRecheckRef.current || queueInFlightRef.current) return;
    const binding = inputBindings.project_bundle;
    const field = typedFields.find(f => f.key === 'project_bundle');
    const bridge = desktopBridge();
    if (!bridge?.reinspectProjectBundle || !field || !binding || typeof binding !== 'object'
        || Array.isArray(binding) || !inputSessionId) {
      setBundleRefusal(null); setShowSetupModal(true);
      setInputError('project_bundle', 'Choose the updated Planner export to inspect it again.');
      return;
    }
    bundleRecheckRef.current = true; setBundleRechecking(true);
    try {
      const raw = await bridge.reinspectProjectBundle({ artifactId: binding.artifactId, sha256: binding.sha256, inputSessionId });
      const result = resolvePickerResult(raw, field, 'file');
      if (result.kind !== 'bound' || raw.inputSessionId !== inputSessionId) {
        setBundleRefusal({ title: 'Project bundle needs an updated Planner export', details: ['Reinspection could not verify this export. Choose the updated bundle and try again.'] });
        return;
      }
      const next = bindInputValue(inputBindings, field, result.binding);
      setInputOverrides(previous => bindInputValue(previous, field, result.binding));
      setBundleRefusal(null);
      await doQueue(runNote.trim() || undefined, { inputBindingsOverride: next });
    } catch {
      setBundleRefusal({ title: 'Project bundle needs an updated Planner export', details: ['Reinspection is unavailable. Your selected inputs are still here.'] });
    } finally { bundleRecheckRef.current = false; setBundleRechecking(false); }
  }

  async function doWatch(note?: string) {
    if(trainingTest){setMsg('Use Run now for the prepared Training test.');return;}
    if (pauseIfVersionChanged() || runStatusUnavailable.current) return;
    setMsg('');
    try {
      // Apply the current contract to the reviewed fields at handoff. A new
      // setup read could lose or replace the answers the user just saved.
      const schema = setupFields;
      const pairs = reusablePreferences(schema, inputContract)
        .filter(f => setupValues[f.key]?.trim())
        .map(f => `${f.question} ${setupValues[f.key]}`);
      const settings = pairs.length ? ` Use these saved answers, do not ask again: ${pairs.join('; ')}.` : '';
      const noteClause = note ? ` For THIS run specifically: ${note}` : '';
      const runCommand = `Run my Tukido agent "${name || slug}".${settings}${noteClause}`;
      try { await navigator.clipboard.writeText(runCommand); } catch { /* best-effort */ }
      if (pauseIfVersionChanged() || runStatusUnavailable.current) return;
      const bridge = typeof window !== 'undefined'
        ? (window as Window & { implexaDesktop?: {
            openAgent?: () => Promise<{ ok: boolean }>;
            handoffAgent?: (prompt: string, surface?: string, target?: string) => Promise<{ ok: boolean; mode?: string }>;
          } }).implexaDesktop
        : undefined;
      if (bridge?.handoffAgent) {
        const h = await bridge.handoffAgent(runCommand, undefined, 'code').catch(() => null);
        setMsg(h && h.ok && h.mode === 'deeplink'
          ? 'Opening Claude Code with the run prefilled — review it and hit enter.'
          : 'Opening Claude. Paste the command we copied and hit enter.');
      } else if (bridge?.openAgent) {
        await bridge.openAgent().catch(() => null);
        setMsg('Opening Claude. Paste the command we copied and hit enter.');
      } else {
        setMsg('Copied a run command to your clipboard — paste it into Claude and hit enter.');
      }
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Could not open a session.');
    }
  }

  const chatReceipt = useRef(false);
  const autoSubmitted = useRef(false);
  useEffect(() => {
    if (!confirmedChat || !chatRun || autoSubmitted.current || trainingChecking || setupSaving) return;
    if (trainingGate) return confirmedChat.finish(trainingGate.state==='setup_unavailable'
      ? 'setup_required' : trainingGate.state==='training_required' && !trainingGate.optional && !adoptionError
        ? 'training_required' : 'training_unavailable');
    if (chatStatus==='unavailable') return confirmedChat.finish('invalid_inputs');
    if (chatStatus!=='ready' || !showSetupModal || Object.keys(preparingInputs).length) return;
    autoSubmitted.current=true;
    if (statusUnavailable || deferredStartBusy || preRunMode!=='queue' || betaTrial || pendingUpdate || trainingTest || needsWorkCapture)
      return confirmedChat.finish('invalid_inputs');
    const failed = () => { if (!chatReceipt.current) confirmedChat.finish('preflight_failed'); };
    void submitPreRun().then(failed, failed);
  });

  return (
    <>
    <div ref={runSurface} className={`flex flex-col gap-1.5 ${align === 'end' ? 'items-end' : 'items-start'}`}>
      {trainingTest&&presentation!=='training'&&<p className="max-w-xs text-reading text-ink-400">Private Training test of a frozen update. Choose inputs, then Run now. This does not activate or publish the update.</p>}
      {statusUnavailable ? (
        // A section the action depends on could not be READ (setup/readiness,
        // connection health, or run/edit lifecycle). Its failure looks identical
        // to a clean result — null checklist, empty warnings/queue — so without
        // this the page offered a confident Activate/Run built on a check that
        // never happened.
        <button
          type="button"
          disabled
          className="btn-success text-ui px-4 py-2 opacity-60 cursor-not-allowed"
          title="We could not load this agent's setup, connection, or run/edit status, so running is paused. Reload to try again."
        >
          Status unavailable
        </button>
      ) : !isActive ? (
        <Link href={`/workflows/${encodeURIComponent(slug)}?legacy=1&tab=setup`} className="btn-success text-secondary px-4 py-2">
          Finish setup
        </Link>
      ) : revisePending ? (
        // A rewrite is in flight — block Run now so the OLD version can't fire
        // mid-edit. Auto-frees once the new version lands (poll above).
        <button
          type="button"
          disabled
          className="btn-success text-ui px-4 py-2 opacity-60 cursor-not-allowed"
          title="This agent is being rewritten with your edit — it'll be runnable once the new version lands."
        >
          ✎ Updating…
        </button>
      ) : state === 'done' && presentation!=='training' ? (
        <Link href={workViewHref('delivered')} className="btn-success text-secondary px-4 py-2">
          See delivered work
        </Link>
      ) : blocking > 0 && presentation==='training' ? (<Link href={`/workflows/${encodeURIComponent(slug)}?source=${encodeURIComponent(source)}&tab=setup`} className="text-secondary text-ink-300 underline">Complete required setup to run →</Link>) : blocking > 0 ? (
        // Unanswered questions: the primary action IS answering them. The button
        // surfaces + flashes the question card rather than firing a dead run.
        <button
          type="button"
          onClick={surfaceQuestions}
          className="text-ui px-4 py-2 rounded-md border border-amber-500/60 text-state-needs hover:bg-amber-500/10 font-medium"
        >
          Answer {blocking} question{blocking === 1 ? '' : 's'} to run ↑
        </button>
      ) : presentation==='training'&&trainingChoices ? (<div className="flex flex-wrap items-center gap-3">
        {trainingChoices.pending===true&&<><button type="button" className="btn-primary disabled:opacity-40" disabled={trainingEntryBusy||trainingChoices.busy||(!trainingChoices.delivered&&!trainingChoices.canTest)} onClick={trainingChoices.onPending}>{trainingChoices.delivered?'Review tested training':'Run with new training (pending)'}</button><TrainingInfo label="About pending training">Saved lessons can be applied directly or tested in a sample run before applying.</TrainingInfo></>}
        <button type="button" className="btn-success disabled:opacity-40" disabled={trainingEntryBusy||trainingChoices.busy||!trainingChoices.savedAvailable} onClick={trainingChoices.onSaved}>Run with active training</button>
        {trainingOpening&&<span role="status" className="basis-full text-secondary text-ink-300">Opening run setup…</span>}
        {trainingChoices.pending===null&&trainingChoices.pendingUnknown&&<span className="text-secondary text-ink-500">Pending training status unavailable.</span>}
        {!trainingChoices.savedAvailable&&<span className="text-secondary text-ink-500">Live training belongs to an earlier agent version. Review the pending update first.</span>}
      </div>) : (
        <button
          type="button"
          onClick={()=>void runNow()}
          disabled={trainingChecking || runActionBusy}
          className={`${runButtonAppearance==='secondary'?'btn-secondary':'btn-success'} text-ui px-4 py-2 disabled:opacity-60`}
        >
          {trainingChecking ? 'Checking readiness…'
            : state === 'queuing' ? 'Queuing…'
            : observingOpenRun ? 'Run another…'
            : state === 'running' ? 'Running…'
            : state === 'queued' ? 'Queued ✓'
            : runLabel}
        </button>
      )}
      {/* Secondary: supervise the run live instead of hands-off. Goes through the
          same pop-up (so the note rides into the watched session). Shown only
          before queuing so the paths stay mutually exclusive (no double-run). */}
      {presentation!=='training' && presentation!=='dock' && isActive && !statusUnavailable && !revisePending && !pendingUpdate && blocking === 0 && !trainingTest && !managedRuntimeTarget && !needsWorkCapture && !rentalCents && (state === 'idle' || state === 'error') && (
        <button
          type="button"
          onClick={openWatch}
          disabled={trainingChecking}
          className={`text-ui text-ink-400 hover:text-ink-200 underline-offset-2 hover:underline ${align === 'end' ? 'text-right' : 'text-left'}`}
        >
          Open in a session to watch ↗
        </button>
      )}
      {(presentation!=='dock'||msg||revisePending)&&<span className={`text-secondary text-ink-500 max-w-[320px] ${align === 'end' ? 'text-right' : 'text-left'}`}>
        {revisePending
          ? 'Being rewritten with your edit — runnable once the new version lands (usually a minute or two).'
          : (msg || (presentation==='training'?'':isActive
            ? (requiresLocal ? 'Runs in Claude Code, on your computer.' : 'Runs in your Claude.')
            : 'Activate once, then run it anytime.'))}
      </span>}
      {/* The pre-run capability ask. A MODAL, not inline: this is a rare, occasional
          gate (most agents never trip it), and an inline block shoved the whole card
          layout down every time it happened — the founder's own call after seeing it
          fire live (2026-07-14). Modal keeps the layout stable and reads as the
          one-off interruption it is. */}
      <Modal
        open={!!capCard}
        onClose={() => setCapCard(null)}
        title={capCard?.label ? `${capCard.label} needed` : 'One thing before this runs'}
      >
        {capCard && (
          <CapabilityCard
            card={capCard}
            // Carry the remembered fingerprint through the capability retry. Without
            // it, a run that hit a capability gate and was then forced through would
            // be stored unstamped and never recognised as a duplicate later.
            onRetry={(o) => doQueue(lastNote.current, { ...o, fingerprint: lastFingerprint.current })}
          />
        )}
      </Modal>
      {/* SETUP REQUIRED (backend 0346). Rendered the instant the backend refuses
          admission for the selected computer. Recheck re-asks the backend and,
          on admission, continues the SAME Run — same note, same inputs, exactly
          once (admitted:true skips the redundant pre-check; the request re-runs
          the decision server-side regardless). */}
      <Modal open={!!bundleRefusal} title={bundleRefusal?.title || 'Project bundle needs an updated Planner export'}
      onClose={() => { if (!bundleRechecking) { setBundleRefusal(null); setShowSetupModal(true); } }}>
      <p className="text-reading text-ink-300">Nothing was queued. Your selected inputs are preserved. Ask the Planner for a corrected export that retains the approved timeline.</p>
      <ul className="my-4 list-disc pl-5 text-secondary">{bundleRefusal?.details.map((detail, index) => <li key={index}>{detail}</li>)}</ul>
      <button className="mr-2 rounded-lg border border-ink-600 px-3 py-2 text-ui disabled:opacity-50" type="button" disabled={bundleRechecking} onClick={() => void recheckProjectBundle()}>
        {bundleRechecking ? 'Rechecking…' : 'Recheck and run'}
      </button>
      <button className="mr-2 rounded-lg border border-ink-600 px-3 py-2 text-ui disabled:opacity-50" type="button" disabled={bundleRechecking} onClick={() => { setBundleRefusal(null); setShowSetupModal(true); }}>Choose updated export</button>
    </Modal>
    <Modal open={rentalReview} title="Rent for one run" onClose={() => rentalReply.current?.(false)}>
      <p>{name || slug} costs ${((rentalCents || 0)/100).toFixed(2)} for one verified delivery. By confirming, you agree to pay that amount after delivery. Collection is separate.</p>
      <div className="mt-4 flex gap-3"><button className="btn-secondary" onClick={() => rentalReply.current?.(false)}>Cancel</button>
        <button className="btn-primary" onClick={() => rentalReply.current?.(true)}>Confirm rental and run</button></div>
    </Modal>
    <Modal open={!!trialReview} title="Confirm one beta browser trial" onClose={() => { trialReply.current?.(false); }}>
      {trialReview && <div className="space-y-3">
        <p className="text-reading text-ink-200">This browser path is unqualified. Use Codex for this run only; the Agent’s saved engine preference stays unchanged. No media purchases.</p>
        <p className="text-reading text-ink-300">{name || slug} · v{activeVersionNumber ?? trialReview.target.versionId} · {trialReview.origins.join(', ')}</p>
        <p className="text-secondary text-ink-400">App {trialReview.runtime.versions.app} · Codex {trialReview.runtime.versions.codex} · {trialReview.runtime.versions.browser}</p>
        <p className="text-reading text-ink-400">Expires {new Date(trialReview.decision.expiresAt).toLocaleString()}. One attempt, with corrections inside that run allowed. A preparation failure after claim uses the attempt; it will not retry automatically.</p>
        <p className="text-reading text-ink-400">Revoking browser permission blocks new browser actions; other work may continue. Use Cancel run to stop execution.</p>
        <details className="text-secondary text-ink-400"><summary>Exact test identity</summary><p className="break-all">Request {trialReview.decision.requestId}<br />Runtime {trialReview.runtime.runtimeIdentityDigest}</p></details>
        <label className="flex items-start gap-2 text-ui text-ink-200"><input type="checkbox" checked={trialReviewConfirmed} onChange={event => setTrialReviewConfirmed(event.target.checked)} />I approve this one unqualified Codex trial with the selected inputs.</label>
        <div className="flex justify-end gap-3"><button type="button" className="btn-outline text-ui" onClick={() => trialReply.current?.(false)}>Cancel</button>
          <button type="button" className="btn-primary text-ui" disabled={!trialReviewConfirmed} onClick={() => { if (trialReviewConfirmed) trialReply.current?.(true); }}>Start this trial</button></div>
      </div>}
    </Modal>
    <SetupRequiredModal
        card={setupCard}
        slug={slug}
        workflowVersionId={workflowVersionId}
        preAdmit
        onAdmitted={async (machineId) => { setSetupCard(null); await doQueue(lastNote.current, { fingerprint: lastFingerprint.current, admitted: true, executionMachineId: machineId }); }}
        onCancel={() => setSetupCard(null)}
      />
      {/* VERSION CONTRACT (backend 0386). A rare interruption, so a modal. It is
          about the agent VERSION, so it never offers Setup actions: an
          incomplete version is fixed by publishing a complete one, and only an
          unreadable read is worth retrying. */}
      <Modal open={versionRefusal !== null} onClose={() => setVersionRefusal(null)}
        title={versionRefusal?.title || 'This agent version is incomplete'}>
        {versionRefusal && (
          <div className="space-y-4 text-secondary text-ink-300" data-version-contract-cause={versionRefusal.cause || 'unknown'}>
            <p className="text-reading">{versionRefusal.message}</p>
            {!versionRefusal.retrySafe && (
              <p className="text-reading text-ink-400">This is an agent publishing issue, not a problem with your computer or input. The agent’s publisher needs to provide a complete version. Nothing was queued, and your inputs are preserved.</p>
            )}
            <div className="flex flex-wrap gap-2">
              {versionRefusal.retrySafe && (
                <button type="button" className="rounded-lg border border-ink-600 px-3 py-2 text-ui"
                  onClick={() => { setVersionRefusal(null); void doQueue(lastNote.current, { fingerprint: lastFingerprint.current }); }}>
                  Try again
                </button>
              )}
              <button type="button" className="rounded-lg border border-ink-600 px-3 py-2 text-ui" onClick={() => setVersionRefusal(null)}>
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>
      <Modal
        open={trainingGate !== null}
        onClose={() => setTrainingGate(null)}
        title={trainingGate?.state === 'setup_unavailable' ? 'Setup unavailable'
          : trainingGate?.state === 'training_required'
          ? (trainingGate.optional ? 'Carry your accepted training forward?' : 'Reference training needed before this run')
          : trainingGate?.state==='unavailable'&&trainingGate.reason==='training_served_snapshot_version_mismatch'?'Test your working update':'Training readiness unavailable'}
      >
        {trainingGate?.state === 'training_required' ? (
          <div className="space-y-4 text-secondary text-ink-300">
            {trainingGate.optional ? <p className="text-reading">
              This version can run without reference training, but accepted decisions from its earlier version are available to carry forward. They will not guide this version until you carry them forward explicitly.
            </p> : <><p className="text-reading">
              This active Agent version is missing {trainingGate.requirements.missingPairs.length} required Manager reference-training route{trainingGate.requirements.missingPairs.length === 1 ? '' : 's'}. No run inputs were selected, verified, or prepared.
            </p>
            <ul className="list-disc pl-5 space-y-1">
              {trainingGate.requirements.missingPairs.map((pair) => (
                <li key={`${pair.stage}:${pair.property}:${pair.relation}`}>
                  {trainingStageLabel(pair.stage)} · {pair.property.replaceAll('_', ' ')} · {pair.relation}
                </li>
              ))}
            </ul>
            <p>
              {trainingGate.hasEligiblePredecessor
                ? 'Accepted evidence on the earlier version stays immutable. Training will create an explicit successor draft for this version; review and accept each new digest separately.'
                : trainingGate.installedCustomer
                  ? 'The required examples are unavailable for your installed version. Ask the trainer for help, then check again. No run has started.'
                  : 'Add and accept the exact missing evidence for this immutable version before running it.'}
            </p>
            </>}
            {trainingSuccessorAdoptionActionAvailable(trainingGate.successorAdoption) && trainingGate.successorAdoption && (
              <section className="rounded-md border border-brand-500/50 bg-brand-500/5 p-3 space-y-3">
                <h3 className="font-semibold text-ink-100">{trainingGate.successorAdoption.contractVersion === 'manager-training-successor-adoption-preview.v2'
                  ? 'Bring your saved training forward' : 'Compatible training can be carried forward'}</h3>
                <p className="text-reading">
                  {trainingGate.successorAdoption.contractVersion === 'manager-training-successor-adoption-preview.v2'
                    ? <>Your training from earlier versions is available for this version. Carry {trainingGate.successorAdoption.newlyAdoptableRecordCount} saved lesson{trainingGate.successorAdoption.newlyAdoptableRecordCount === 1 ? '' : 's'} with their original examples. Earlier versions and runs stay unchanged.</>
                    : <>Tukido verified the same Agent task identity and unchanged Manager policy between these consecutive versions. You can carry {trainingGate.successorAdoption.newlyAdoptableRecordCount} accepted decision{trainingGate.successorAdoption.newlyAdoptableRecordCount === 1 ? '' : 's'} spanning {trainingGate.successorAdoption.eligibleRouteCount} compatible reference route{trainingGate.successorAdoption.eligibleRouteCount === 1 ? '' : 's'}.</>}
                </p>
                {trainingGate.successorAdoption.contractVersion === 'manager-training-successor-adoption-preview.v2' && (
                  <details className="text-secondary text-ink-400">
                    <summary>Transfer details</summary>
                    <p className="mt-2">Compatible versions: {trainingGate.successorAdoption.ancestorRecovery.versionIds.map(id => id.slice(0, 8)).join(' → ')}. Training is added only to the current version.</p>
                  </details>
                )}
                <p className="text-reading">Each decision keeps its original immutable evidence and receives a separate adoption receipt for version {trainingGate.successorAdoption.targetWorkflowVersionId.slice(0, 8)}. Nothing is copied, widened, or silently accepted.</p>
                <button type="button" className="btn-primary" disabled={trainingChecking}
                  onClick={() => {setTrainingGate(null);void openPreRun(preRunMode);}}>
                  {trainingChecking ? 'Checking training…' : 'Check and continue'}
                </button>
              </section>
            )}
            {adoptionError && <div role="alert" className="space-y-2 text-state-fail"><p>{adoptionError}</p>
              <button type="button" className="btn-outline" disabled={trainingChecking}
                onClick={() => { setTrainingGate(null); void openPreRun(preRunMode); }}>Refresh training</button>
            </div>}
            <div className="flex justify-end gap-3">
              <button type="button" className="btn-outline" onClick={() => setTrainingGate(null)}>Cancel</button>
              {trainingGate.optional && <button type="button" className="btn-outline" disabled={trainingChecking}
                onClick={() => { setTrainingGate(null); void openPreRun(preRunMode, true); }}>
                Continue without carrying
              </button>}
              {trainingGate.installedCustomer ? <button type="button" className="btn-primary"
                onClick={() => { setTrainingGate(null); void openPreRun(preRunMode); }}>Check again</button> : <Link href={`/training/${encodeURIComponent(slug)}`} className="btn-primary" onClick={() => setTrainingGate(null)}>
                {trainingGate.hasEligiblePredecessor
                  ? (trainingSuccessorAdoptionActionAvailable(trainingGate.successorAdoption) ? 'Use full successor training' : 'Open successor training')
                  : 'Open training for this version'}
              </Link>}
            </div>
          </div>
        ) : (
          <div className="space-y-4 text-secondary text-ink-300">
            {trainingGate?.state === 'setup_unavailable'
              ? <p role="alert" className="text-reading">Tukido couldn’t load this agent’s saved settings. No run was started.</p>
              : trainingGate?.state==='unavailable'&&trainingGate.reason==='training_served_snapshot_version_mismatch'?<>
              <p className="text-reading">This working definition differs from the version with your served training. Test the current private update in Training, then activate it when it delivers.</p>
              <Link href={`/training/${encodeURIComponent(slug)}`} className="btn-primary" onClick={()=>setTrainingGate(null)}>Test this working update in Training</Link>
            </>:<><p className="text-reading">Tukido could not verify Manager reference-training readiness for this exact active version. No run inputs were selected, verified, or prepared.</p>
            <p className="text-reading">Reload and try again after Dashboard and the backend are updated. Run creation remains blocked on an unverifiable basis.</p>
            {trainingTest&&<Link href={`/training/${encodeURIComponent(slug)}`} className="btn-primary" onClick={()=>setTrainingGate(null)}>Return to Training to prepare the current test</Link>}</>}
            <div className="flex justify-end gap-3">
              <button type="button" className="btn-outline" onClick={() => setTrainingGate(null)}>Close</button>
              <button type="button" className="btn-primary" disabled={trainingChecking}
                onClick={() => { setTrainingGate(null); void openPreRun(preRunMode, trainingGate?.state === 'setup_unavailable' && trainingGate.skipOptionalCarry); }}>Check again</button>
            </div>
          </div>
        )}
      </Modal>
      {/* An on-demand run has its own lifecycle in Work, separate from the agent's schedule. */}
      {presentation!=='training' && (state === 'queued' || state === 'running') && (
        <Link
          href={WORK_RUNNING_HREF}
          className={`text-secondary text-action-accent hover:underline ${align === 'end' ? 'text-right' : 'text-left'}`}
        >
          View progress in Work →
        </Link>
      )}
      {/* When does it run next (scheduled agents), grey + small. */}
      {isActive && !msg && nextRunAt && (
        <span className={`text-secondary text-ink-500 ${align === 'end' ? 'text-right' : 'text-left'}`}>
          Next run: {nextRunLabel(nextRunAt)}
        </span>
      )}
    </div>

    {/* Run-triggered confirmation for a scheduled agent — a clear pop-up instead
        of the barely-visible inline line. */}
    <Modal
      open={showRunModal}
      onClose={() => setShowRunModal(false)}
      title="Run triggered"
      maxWidth="max-w-md"
    >
      <p className="text-reading text-ink-200 ">
        Your agent’s run is queued. It fires the next time <strong>Claude Code is open</strong> on this
        computer to pick it up (usually a minute or two), and the result lands in your{' '}
        <Link href={workViewHref('delivered')} className="text-action-accent hover:underline" onClick={() => setShowRunModal(false)}>
          Delivered work
        </Link>
        {' '}like any scheduled run. Keep Claude open and you’ll see it come through.
      </p>
      {showPermsNote && (
        <div className="mt-4 rounded-md border border-amber-500/30 bg-amber-500/5 p-3">
          <p className="text-reading text-ink-200 ">
            <span className="font-medium text-ink-50">Heads up:</span> your first run may pause for a
            permission it needs you to approve. Check <strong>Needs you</strong> in Work or open the notification.
          </p>
        </div>
      )}
      <div className="mt-5 flex justify-end">
        <button
          type="button"
          onClick={() => { setShowRunModal(false); if(presentation==='training')onQueuedRef.current?.();else viewRunProgress(); }}
          className="btn-success text-ui px-5 py-2"
        >
          {presentation==='training'?'Back to Coach':'View progress in Work'}
        </button>
      </div>
    </Modal>

    {/* Duplicate-work confirm. Deliberately a QUESTION, never a block: repeating a
        run is often exactly what the user wants (a failed render, changed upstream
        data), and only they can tell. */}
    <Modal
      open={!!dupe}
      onClose={() => setDupe(null)}
      title="Run this again?"
      maxWidth="max-w-md"
    >
      <p className="text-reading text-ink-300 ">{dupe?.message}</p>
      <p className="text-reading text-ink-400 mt-2">
        Running it again will redo that work — and spend whatever it costs again.
      </p>
      {dupe?.runId && (
        <Link href={`/runs/${dupe.runId}`} className="inline-block text-secondary text-action-accent hover:underline mt-2">
          See what that run produced →
        </Link>
      )}

      <div className="mt-4 flex items-center justify-end gap-3">
        <button type="button" onClick={() => setDupe(null)} className="btn-outline text-ui px-4 py-2">
          Cancel
        </button>
        <button
          type="button"
          onClick={() => {
            const fp = dupe?.fingerprint ?? null;
            setDupe(null);
            // force: the user has seen the warning. Carry the fingerprint through so
            // the repeat is still stamped and a THIRD identical run is caught too.
            void doQueue(lastNote.current, { force: true, fingerprint: fp });
          }}
          className="btn-success text-ui px-5 py-2"
        >
          Run again anyway
        </button>
      </div>
    </Modal>

    {/* Setup-review pop-up: shown the first time you run an agent (prefilled), so
        you can confirm/change answers before a hands-off run. Dismissable. */}
    <Modal
      open={showSetupModal && !capCard && !setupCard && !versionRefusal}
      onClose={() => { if (!setupSaving && !deferredStartBusy) { setShowSetupModal(false); setConfirmedVersion(null); } }}
      title={chatRun ? 'Review your run' : publishedTarget ? 'Review published inputs' : proposal ? 'Review this run' : preRunMode === 'watch' ? 'Before it opens in Claude' : setupFields.length ? 'Before it runs' : 'Add a note for this run'}
      maxWidth="max-w-2xl"
    >
      {publishedTarget && <div className="mb-4 space-y-1 text-reading text-ink-200">
        <p>Testing published version {activeVersionNumber}. These inputs apply to this run only.</p>
        <p className="text-ink-300">
          {publishedTarget.judgePolicy === 'off'
            ? 'You previously turned off automatic review. This version may still require grading.'
            : ['automatic', 'observe', 'every_run'].includes(publishedTarget.judgePolicy || '')
              ? 'Tukido Judge automatically reviews finished work using your subscription. The agent can fix and recheck open drafts locally without new purchases.'
              : <span className="text-state-needs">Review and repair settings could not be verified.</span>}
        </p>
      </div>}
      {observingOpenRun && preRunMode === 'queue' && (
        <p className="text-reading text-state-needs mb-4">
          Another run of this agent is still open. Starting another runs separately;
          it does not stop, retry or change that run.{' '}
          <Link href={`/workflows/${encodeURIComponent(slug)}?tab=runs`} className="underline">View existing runs</Link>
        </p>
      )}
      {proposal ? <p className="text-reading text-ink-300 mb-4">Choose a local file and review your choice. This runs once with Codex on this Mac. No rental fee or paid media. Work credits may apply.</p> :
      <p className="text-reading text-ink-300 mb-4">
        {setupFields.length
          ? <>Confirm or change {setupFields.length === 1 ? 'this preference' : 'these preferences'} — kept and reused on every run{typedFields.length ? ', separate from the inputs this run needs fresh' : ''} — and add anything for just this run below.</>
          : <>Add anything you want this run to do differently (optional).</>}
        {' '}{preRunMode === 'watch'
          ? 'It opens in Claude Code with your note included, so you can watch.'
          : 'It runs hands-off; the result lands in your inbox.'}
      </p>}
      {hasDeferredInput || proposal ? (
        deferredStartBusy
          ? <p role="status" className="text-reading text-ink-300 mb-3">{msg || 'Checking this Mac before starting the run…'}</p>
          : msg && <p role="alert" className="text-reading text-state-needs mb-3">{msg}</p>
      ) : (selectedSpecialists.length > 0 || preRunMode === 'watch') && msg && <p role="alert" className="text-state-fail mb-3">{msg}</p>}
      {proposal && proposalUncertain && <button type="button" className="btn-outline mb-3" onClick={() => window.location.reload()}>Check proposal</button>}
      {proposal && reviewFix?.action === 'engines' && <Link href="/settings/engines"
        className="btn-outline inline-flex mb-3">Open AI engine settings</Link>}
      {proposal && reviewFix?.action === 'preference' && <details className="mb-3">
        <summary className="btn-outline inline-flex cursor-pointer">Open Setup</summary>
        <p className="my-2 text-secondary">Changing the engine saves it for future runs of this agent.</p>
        <AgentExecutorPreference slug={slug}/>
      </details>}
      {proposal && reviewFix?.action === 'setup' && <button type="button" className="btn-outline mb-3"
        onClick={() => { setShowSetupModal(false); router.refresh(); }}>Open Setup</button>}
      {chatRun && <div role={chatStatus === 'unavailable' ? 'alert' : 'status'} className="mb-4 rounded-lg border border-ink-700 p-3 text-reading">
        <strong>{name || slug}{activeVersionNumber ? ' · v' + activeVersionNumber : ''}</strong>
        <p>{chatStatus === 'checking' ? 'Checking your inputs from chat. Allow access to the listed files if prompted.'
          : chatStatus === 'unavailable' ? 'We couldn’t confirm the inputs or file access was declined. Try again or request a fresh review in chat.'
          : chatStatus === 'closed' ? 'You already confirmed this review. Check Work before starting another run.'
          : 'From chat · Check the inputs and any spending limits below. You can edit them before starting.'}</p>
      </div>}
      {chatRun && chatStatus === 'unavailable' && !chatSubmitting.current &&
        <button type="button" className="btn-outline mb-3" disabled={trainingChecking} onClick={()=>void runNow()}>Check inputs again</button>}
      {teamState === 'pending' && <p role="status">Checking your team from chat…</p>}
      {teamState === 'unavailable' && <div role="alert" className="mb-3">
        <p>We couldn't confirm the team from chat. Check the selected versions and connections or make a new selection.</p>
        <button type="button" className="btn-outline mt-2" onClick={() => setTeamState('manual')}>Choose manually</button>
      </div>}
      {teamState === 'applied' && <p role="status" className="mb-3">Review your choices from chat. You can still change the team and direction before running.</p>}
      <fieldset disabled={chatStatus !== 'ready' || teamBlocked || deferredStartBusy || reviewLocked || staleRunForm} className="min-w-0 border-0 p-0">
      {specialistRunVersion && !betaTrial && !pendingUpdate && (
        specialistLoad === 'loading' ? <p role="status" className="my-3 text-secondary">Checking connected specialists…</p>
          : specialistLoad === 'error' ? <p role="status" className="my-3 text-secondary">
            Tukido couldn’t check your specialists.{' '}
            <button type="button" className="underline" disabled={setupSaving} onClick={() => setSpecialistCheck(n => n + 1)}>Check specialists again</button>
          </p>
          : <RunSpecialists primaryVersionId={specialistRunVersion} options={specialistOptions} terms={specialistTerms}
            selected={selectedSpecialists} onSelect={setSelectedSpecialists}
            onChangeConnection={changeSpecialistConnection} disabled={setupSaving}/>
      )}
      {selectedSpecialists.length > 0 && (
        <label className="mb-4 block text-ui text-ink-200">
          Creative direction <span className="font-normal text-ink-500">(optional)</span>
          <span className="mt-1 block text-reading text-ink-400">
            Tell the lead agent what to include or leave out for this run. Leave the rest to its judgment.
          </span>
          <textarea
            value={runNote}
            onChange={event => setRunNote(event.target.value)}
            disabled={setupSaving}
            rows={3}
            placeholder="Use all selected specialists. Give each contribution a clear purpose."
            className="mt-2 block w-full resize-y rounded-md border border-ink-700 bg-ink-900 px-3 py-2 text-ui text-ink-100 placeholder:text-ink-500 focus:border-brand-500/60 focus:outline-none"
          />
        </label>
      )}
      {setupFields.length > 0 && (
        <div className="rounded-md border border-ink-800 bg-ink-950/40 px-3 py-2.5 mb-4">
          {/* A COLLAPSE toggle, never a hide. The settings are always here so the
              user can see what the agent is about to use — running with stale
              inputs they could not see is how duplicate work happens. */}
          <button
            type="button"
            onClick={() => setSetupOpen((o) => !o)}
            className="w-full flex items-center justify-between gap-2 text-left"
          >
            <span className="text-secondary font-semibold uppercase tracking-wide text-ink-400">
              Saved preferences
              {blankRequired.length > 0 && (
                <span className="ml-2 normal-case text-secondary text-state-needs">
                  {blankRequired.length} needed
                </span>
              )}
            </span>
            <span className="text-secondary text-ink-500">{setupOpen ? 'Hide' : 'Show'}</span>
          </button>
          {!setupOpen && (
            <p className="text-reading text-ink-500 mt-1 truncate">
              {setupFields.map((f) => `${f.question.replace(/\?$/, '')}: ${(setupValues[f.key] ?? '').toString().trim() || (f.default ? String(f.default) : '—')}`).join(' · ')}
            </p>
          )}
        </div>
      )}
      {!publishedTarget && preRunMode === 'queue' && !trainingTest && !needsWorkCapture && !rentalCents && setupRouteClass === 'browser' && workflowVersionId && desktopBridge()?.managedBrowserTrialRuntime && <details className="mt-3 rounded-md border border-ink-700 p-3">
        <summary className="cursor-pointer text-ui text-ink-500">Advanced beta browser diagnostics</summary>
        <label className="flex items-start gap-2 text-ui text-ink-300"><input type="checkbox" checked={betaTrial} onChange={event => setBetaTrial(event.target.checked)} />Review a one-run Codex beta browser trial (unqualified)</label>
        {betaTrial && <>
          <label className="mt-2 block text-ui text-ink-400">Authorization expires (local time, within 24 hours)<input type="datetime-local" required value={betaTrialExpiry} onChange={event => setBetaTrialExpiry(event.target.value)} className="mt-1 block w-full rounded border border-ink-700 bg-ink-950 p-2" /></label>
          {Object.keys(deferredSelections).length > 0 && <p className="mt-2 text-reading text-state-needs">Select the pending file again to register it before reviewing the trial. No request will be created during preparation.</p>}
          <p className="mt-2 text-secondary text-ink-400">First confirm the free-account statement in Setup. You will review this trial separately before it starts.</p>
        </>}
      </details>}
      {setupFields.length > 0 && setupOpen && (
        <div className="space-y-4">
          {setupFields.map((f) => (
            <div key={f.key}>
              <label className="block text-ui text-ink-200 mb-1.5">
                {f.question}
                <span className={isOptionalField(f) ? 'ml-1.5 text-secondary text-ink-500' : 'ml-1.5 text-secondary text-state-needs'}>
                  {isOptionalField(f) ? 'optional' : 'required'}
                </span>
              </label>
              {f.kind === 'choice' && f.options && f.options.length > 0 ? (
                // THE SAME control the Setup card uses (2026-07-24). This dialog
                // used to render ONLY the canned options — so a saved "Other"
                // answer matched nothing, showed blank, and on Run got POSTed back
                // over the user's real answer. One shared field, so it can't drift.
                <SetupChoiceField
                  value={setupValues[f.key] ?? ''}
                  options={f.options}
                allowOther={!/^playbook_access_[a-f0-9]{16}$/.test(f.key)}
                  onChange={(next) => setSetupValues((v) => ({ ...v, [f.key]: next }))}
                  ariaLabel={f.question}
                  selectClassName="w-full bg-ink-900 border border-ink-700 rounded-md text-ui px-3 py-2 text-ink-100 focus:border-brand-500/60 focus:outline-none"
                  inputClassName="w-full bg-ink-900 border border-ink-700 rounded-md text-ui px-3 py-2 text-ink-100 placeholder:text-ink-500 focus:border-brand-500/60 focus:outline-none"
                />
              ) : (
                <input
                  type="text"
                  value={setupValues[f.key] ?? ''}
                  onChange={(e) => setSetupValues((v) => ({ ...v, [f.key]: e.target.value }))}
                  placeholder={f.kind === 'file' ? 'Paste a file path or link' : 'Type your answer'}
                  className={`w-full bg-ink-900 border border-ink-700 rounded-md text-ui px-3 py-2 text-ink-100 placeholder:text-ink-500 focus:border-brand-500/60 focus:outline-none${f.kind === 'file' ? ' font-mono text-ui' : ''}`}
                />
              )}
              {/* An optional preference needs a visible way OUT, or a blank field
                  still reads as an unfinished form the user must clear. */}
              {isOptionalField(f) && (setupValues[f.key] ?? '').toString().trim() === '' && (
                <div className="flex items-center gap-3 mt-1.5">
                  {f.default ? (
                    <button
                      type="button"
                      onClick={() => setSetupValues((v) => ({ ...v, [f.key]: String(f.default) }))}
                      className="text-ui text-action-accent hover:underline"
                    >
                      Use default ({f.default})
                    </button>
                  ) : (
                    <span className="text-secondary text-ink-500">The agent will decide this itself.</span>
                  )}
                  <span className="text-secondary text-ink-500">Skipping won’t block this run.</span>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {typedFields.length > 0 && (
        <div className="mt-4 rounded-md border border-ink-700 bg-ink-950/50 p-3 space-y-3">
          <div>
            <p className="text-secondary font-semibold uppercase tracking-wide text-ink-300">Run inputs</p>
            <p className="text-reading text-ink-500 mt-1">
              {typedFields.every(f=>f.freshEachRun) ? 'Choose fresh inputs for this run.' : 'Saved inputs can be changed for this run.'}
            </p>
          </div>
          {typedFields.map((field) => {
            // Empty optional inputs are supplied by the production. Keep any existing
            // selection visible so the user can explicitly clear it.
            if (selectedSpecialists.length && !field.required && !inputBindings[field.key]
                && !deferredSelections[field.key] && !preparingInputs[field.key] && !inputErrors[field.key]) return null;
            const selectedFile = playbookFileSelected(field.key, inputContract, inputBindings);
            if (selectedFile === false) return null;
            const required = selectedFile ?? field.required;
            const value = displayedInputValue(field.key, inputDefaults, inputOverrides);
            const origin = inputOrigin(field.key, inputDefaults, inputOverrides);
            const artifact = value && !Array.isArray(value) && typeof value === 'object' ? value : null;
            const artifacts = Array.isArray(value) ? value.filter((entry): entry is ArtifactBinding => typeof entry === 'object') : artifact ? [artifact] : [];
            const scalar = typeof value === 'string' ? value : '';
            const scalarMany = Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];
            const savedPath = savedInputValues[field.key];
            const deferred = deferredSelections[field.key];
            const verifying = verifyingInputs.includes(field.key);
            const preparing = preparingInputs[field.key];
            // A change made here, in the override layer. Blank IS the clear: it
            // takes the saved value out of this run without touching what is saved.
            const override = (next: string | string[]) => setInputOverrides((previous) => ({ ...previous, [field.key]: next }));
            const useSaved = () => {
              setInputError(field.key, null);
              if (selectedFile === true && !inputDefaults[field.key] && !verifying && savedPath && inputSessionId) {
                void verifySavedFileInputs([field], inputSessionId);
              }
              setInputOverrides((previous) => {
                const next = { ...previous };
                delete next[field.key];
                return next;
              });
            };
            const brollBudget = brollHeavy && field === higgsfieldBudgetField;
            const repositoryDefault = field.key === 'project_repository_choice' && field.kind === 'choice'
              && field.freshEachRun && !field.required && field.cardinality === 'one' && field.options?.length === 2
              ? field.options[0] : null;
            return (
              <div key={field.key} className="rounded-md border border-ink-800 p-4">
                <div className="min-w-0">
                  <label className="text-ui font-medium text-ink-100">{field.label}</label>
                  <span className={required ? 'ml-2 text-secondary text-state-needs' : 'ml-2 text-secondary text-ink-500'}>
                    {required ? 'required' : 'optional'}
                  </span>
                  {/* WHICH LAYER this value came from. Without it, "kept from
                      your setup" and "changed for this run" look identical, and
                      the user cannot tell what the next run will use. */}
                  {origin === 'saved' && (
                    <span className="ml-2 text-secondary text-ink-400 border border-ink-700 rounded px-1.5 py-0.5">from your setup</span>
                  )}
                  {origin === 'override' && (
                    <span className="ml-2 text-secondary text-action-accent border border-brand-500/40 rounded px-1.5 py-0.5">this run only</span>
                  )}
                  {origin === 'cleared' && savedPath && (
                    <span className="ml-2 text-secondary text-ink-400 border border-ink-700 rounded px-1.5 py-0.5">cleared for this run</span>
                  )}
                  {field.kind==='choice'&&!brollBudget&&field.description.length>180?<details className="mt-1 text-secondary leading-relaxed text-ink-400"><summary className="cursor-pointer">About {field.label.toLowerCase()}</summary><p className="text-reading mt-2">{field.description}</p></details>:(
                  <p className="text-reading text-ink-400 mt-1 ">{brollBudget
                    ? brollEstimate
                      ? `Aim for ${brollEstimate.minClips === brollEstimate.maxClips ? brollEstimate.minClips : `${brollEstimate.minClips}–${brollEstimate.maxClips}`} B-roll clips at 2–3 per minute. Budget roughly ${brollEstimate.estimatedCredits} credits if generating them all. Actual costs vary by model and clip length.`
                      : presenterFileId ? 'Aim for 2–3 B-roll clips per minute. Enter the video length for a credit estimate.'
                      : 'Aim for 2–3 B-roll clips per minute. Choose a presenter video to estimate a credit cap.'
                    : field.description}</p>
                  )}
                  {brollBudget && presenterFileId && !durationHintMs && (
                    <label className="mt-2 flex items-center gap-2 text-ui text-ink-400">
                      Video length (minutes)
                      <input type="number" min="0.1" max="1440" step="any" value={enteredMinutes}
                        onChange={event => setPresenterMinutes({ fileId: presenterFileId, value: event.target.value })}
                        className="w-24 rounded-md border border-ink-700 bg-ink-900 px-2 py-1 text-ink-100" />
                    </label>
                  )}
                  {brollBudget && brollEstimate?.recommendedCap && (
                    <button type="button" className="btn-outline text-ui mt-2 px-3 py-1.5"
                      onClick={() => override(String(brollEstimate.recommendedCap))}>
                      {`Use ${brollEstimate.recommendedCap} credits${brollEstimate.recommendedCap < brollEstimate.estimatedCredits ? ' · agent maximum' : ' · suggested cap'}`}
                    </button>
                  )}
                  {brollBudget && brollEstimate?.recommendedCap && brollEstimate.recommendedCap < brollEstimate.estimatedCredits && (
                    <p className="mt-1 text-secondary text-ink-400">Use available footage for clips beyond the credit limit.</p>
                  )}
                  {field.kind === 'file' && <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void chooseTypedInput(field)}
                      disabled={!desktopBridge()?.pickRunInput || !!preparing}
                      className="btn-outline text-ui px-3 py-1.5 disabled:opacity-40"
                    >
                      {preparing === 'file' ? 'Choosing file…'
                        : field.cardinality === 'many' ? 'Add file' : (artifacts.length || deferred) ? 'Replace file' : 'Choose file'}
                    </button>
                    {acceptsDirectorySnapshot(field) && <button
                      type="button"
                      onClick={() => void chooseTypedInput(field, 'directory')}
                      disabled={!desktopBridge()?.pickRunInput || !!preparing}
                      className="btn-outline text-ui px-3 py-1.5 disabled:opacity-40"
                    >
                      {preparing === 'directory' ? 'Preparing ZIP…'
                        : field.cardinality === 'many' ? 'Add folder' : artifacts.length ? 'Replace with folder' : 'Choose folder'}
                    </button>}
                  </div>}
                  {preparing && <p className="text-reading text-state-needs mt-2" role="status" aria-live="polite">
                    {preparing === 'directory'
                      ? 'Preparing and verifying a ZIP from this folder… Large folders can take a moment.'
                      : 'Opening the file picker…'}
                  </p>}
                </div>
                {field.key === WORK_CAPTURE_INPUT ? (
                  <WorkCaptureTargetPicker key={workCapturePickerRevision} value={scalar} onChange={value=>{
                    setInputError(WORK_CAPTURE_INPUT,'');
                    override(value);
                  }}/>
                ) : field.kind === 'text' ? (
                  <input
                    aria-label={field.label}
                    inputMode={field.unit==='seconds'?'decimal':undefined}
                    placeholder={field.unit==='seconds'?'Seconds':undefined}
                    value={field.cardinality === 'many' ? scalarMany.join(', ') : scalar}
                    onChange={(event) => override(field.cardinality === 'many'
                      ? event.target.value.split(',').map((entry) => entry.trim()).filter(Boolean)
                      : event.target.value)}
                    className="mt-2 w-full bg-ink-900 border border-ink-700 rounded-md text-ui px-3 py-2 text-ink-100 focus:border-brand-500/60 focus:outline-none"
                  />
                ) : field.kind === 'choice' ? (
                  <select
                    aria-label={field.label}
                    value={field.cardinality === 'many' ? scalarMany : repositoryDefault && scalar === repositoryDefault ? '' : scalar}
                    multiple={field.cardinality === 'many'}
                    onChange={(event) => override(field.cardinality === 'many'
                      ? Array.from(event.target.selectedOptions, (option) => option.value).filter(Boolean)
                      : event.target.value)}
                    className="mt-2 w-full bg-ink-900 border border-ink-700 rounded-md text-ui px-3 py-2 text-ink-100 focus:border-brand-500/60 focus:outline-none"
                  >
                    <option value="">{repositoryDefault ? `${repositoryDefault} (default)` : brollBudget ? 'Choose a credit limit' : 'Select…'}</option>
                    {(field.options || []).filter(option => option !== repositoryDefault).map((option) => <option key={option} value={option}>{brollBudget && /^\d+$/.test(option)
                      ? option === '0' ? '0 credits · Use available footage' : `Optimize for B-roll within ${option} credits`
                      : option}</option>)}
                  </select>
                ) : deferred ? (
                  <div className="mt-2 flex items-center justify-between gap-2 text-secondary text-ink-300">
                    <span className="truncate min-w-0" title={deferred.displayName}>
                      <span className="text-state-ok">✓</span> {deferred.displayName}
                      {' '}<span className="text-ink-500">— selected; verification starts after you press Run</span>
                    </span>
                    <button type="button" onClick={() => setDeferredSelections((previous) => {
                      const next = { ...previous }; delete next[field.key]; return next;
                    })} className="text-ink-500 hover:text-state-fail shrink-0">Remove</button>
                  </div>
                ) : artifacts.length ? (
                  <div className="mt-2 space-y-1">
                    {artifacts.map((item) => <div key={item.artifactId} className="flex items-center justify-between gap-2 text-secondary text-ink-300">
                      <span className="truncate min-w-0" title={item.displayName}>
                        <span className="text-state-ok">✓</span> {item.displayName}
                        {' '}<span className="text-ink-500">
                          {/* WHERE IT CAME FROM. Without this, a folder the user
                              chose reads back as a .zip they never picked, and
                              there is nothing on screen to explain the rename. */}
                          — {item.origin === 'directory-snapshot' ? 'frozen from a folder' : 'file'}, verified, bound to {field.key}
                        </span>
                      </span>
                      <button type="button" onClick={() => {
                        setInputError(field.key, null);
                        // Removing a file is a decision about THIS run. The saved
                        // source is untouched and "Use saved file" brings it back.
                        if (field.cardinality === 'many') {
                          setInputOverrides((previous) => ({
                            ...previous,
                            [field.key]: artifacts.filter((candidate) => candidate.artifactId !== item.artifactId),
                          }));
                        } else override('');
                      }} className="text-ink-500 hover:text-state-fail shrink-0">Remove</button>
                    </div>)}
                  </div>
                ) : verifying ? (
                  <p className="text-reading text-ink-400 mt-2">
                    Checking the file you saved{savedPath ? <> — <span className="font-mono">{fileName(savedPath)}</span></> : null}…
                  </p>
                ) : field.kind === 'file' && savedPath && !desktopBridge()?.bindSavedRunInput ? (
                  // A valid saved source must never read as missing just because
                  // a native file control is empty. Name it, and say what has to
                  // happen for the run to use it.
                  <p className="text-reading text-ink-400 mt-2">
                    Saved source: <span className="font-mono text-ink-300">{fileName(savedPath)}</span>
                    {' '}<span className="text-state-needs">— open this agent in the Tukido desktop app to use it for a run.</span>
                  </p>
                ) : field.kind === 'file' && !desktopBridge()?.pickRunInput ? (
                  <p className="text-reading text-state-needs mt-2">Open this agent in the Tukido desktop app to choose a local file.</p>
                ) : null}
                {/* The way BACK, and the explicit way OUT. Without a route to the
                    saved value an override is a one-way door and a clear looks
                    like data loss; without a Clear, taking a saved value out of
                    one run means deleting it in Setup and typing it again. */}
                {savedPath && (
                  <div className="mt-2">
                    {origin === 'saved' ? (
                      <button
                        type="button"
                        onClick={() => { setInputError(field.key, null); override(''); }}
                        className="text-ui text-ink-500 hover:text-ink-300 hover:underline"
                      >
                        Clear for this run
                      </button>
                    ) : (
                      <button type="button" onClick={useSaved} className="text-ui text-action-accent hover:underline">
                        Use saved {field.kind === 'file' ? 'file' : 'value'} ({savedInputLabel(field, savedPath)})
                      </button>
                    )}
                  </div>
                )}
                {inputErrors[field.key] && (
                  <p role="alert" className="text-reading text-state-fail mt-2">{inputErrors[field.key]}</p>
                )}
              </div>
            );
          })}
          {revisionIssue && (
            <p role="alert" className="rounded-md border border-amber-500/40 bg-amber-500/5 px-3 py-2 text-secondary text-state-needs">
              {revisionIssue.message}
            </p>
          )}
        </div>
      )}

      {/* Standing note: the agent's "Notes for this agent" (honored on EVERY run).
          Shown here so it's visibly in effect and an edit made in Setup right before
          clicking Run isn't lost. Saving here writes the standing note — distinct
          from the one-off field below. */}
      {!proposal && !publishedTarget && <div className={setupFields.length ? 'mt-4' : ''}>
        <label className="block text-ui text-ink-200 mb-1">Notes for this agent <span className="text-ink-500 font-normal">(every run)</span></label>
        <p className="text-reading text-ink-500 mb-1.5">Standing instructions the agent follows on every run. Editing here updates them for good.</p>
        <textarea
          aria-label="Standing instructions for every run"
          value={standingNote}
          onChange={(e) => setStandingNote(e.target.value)}
          rows={3}
          placeholder="e.g. keep the b-roll punchy; never use stock-looking footage; the judge verifies each shot"
          className="w-full bg-ink-900 border border-ink-700 rounded-md text-ui px-3 py-2 text-ink-100 placeholder:text-ink-500 focus:border-brand-500/60 focus:outline-none resize-y"
        />
      </div>}

      {/* Specialist runs edit the same one-off note next to the picker. */}
      {!proposal && selectedSpecialists.length === 0 && <div className="mt-4">
        <label className="block text-ui text-ink-200 mb-1">Anything to add for this run? <span className="text-ink-500 font-normal">(just this run)</span></label>
        <p className="text-reading text-ink-500 mb-1.5">Steers this one run only — it doesn’t change the agent. To change it for every run, use “Change how this agent works” in Setup.</p>
        <textarea
          aria-label="Instructions for this run"
          value={runNote}
          onChange={(e) => setRunNote(e.target.value)}
          rows={3}
          autoFocus={setupFields.length === 0}
          placeholder="e.g. make the b-roll punchier; lean on the second reference video; keep it under 30s"
          className="w-full bg-ink-900 border border-ink-700 rounded-md text-ui px-3 py-2 text-ink-100 placeholder:text-ink-500 focus:border-brand-500/60 focus:outline-none resize-y"
        />

        {/* Attach a screenshot / file for THIS run. The picked file's absolute PATH
            is baked into the note above so the hands-off run can Read it. Desktop-only
            (a browser can't hand over a local path) — disabled with a hint elsewhere. */}
        {!typedFields.length && <AttachFiles files={runFiles} canAttach={canAttach} canAttachFolder={canAttachFolder}
          onAttach={attachFile} onAttachFolder={attachFolder} onRemove={removeFile} error={attachError} />}
      </div>}

      {typeof activeVersionNumber === 'number' && (
        <details className="mt-4 text-reading text-ink-500" data-testid="run-version">
          <summary>Run details</summary>
          <p>This run uses version {activeVersionNumber}.</p>
          {pendingUpdate && <p>Available update: version {pendingUpdate.version}</p>}
        </details>
      )}

      {staleRunForm ? (
        <p role="alert" className="mt-4 text-reading text-state-needs">The agent version changed. Cancel and open Run again to review the current version.</p>
      ) : pendingUpdate && (
        <div className="mt-4 rounded-md border border-amber-500/40 bg-amber-500/5 px-3 py-2">
          <p className="text-secondary font-medium text-state-needs">
            An update needs your review
          </p>
          <p className="mt-1 text-reading text-ink-400">
            Review the update on the agent page, or keep your current setup for this run.
          </p>
          <label className="mt-2 flex items-start gap-2 text-ui text-ink-300">
            <input type="checkbox" checked={runInstalledVersionConfirmed}
              onChange={(event) => setConfirmedVersion(event.target.checked ? runVersion : null)} />
            Use my current agent for this run.
          </label>
        </div>
      )}

      {setupFields.length > 0 && (
        <label className="mt-3 flex items-center gap-2 text-ui text-ink-400 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={dontShowAgain}
            onChange={(e) => setDontShowAgain(e.target.checked)}
            className="accent-brand-500 h-3.5 w-3.5"
          />
          Start with settings collapsed next time (they stay one click away)
        </label>
      )}
      {!chatRun&&!publishedTarget&&!proposal&&presentation==='dock'&&!selectedSpecialists.length&&!trainingTest&&!pendingUpdate&&!observingOpenRun&&!betaTrial&&!needsWorkCapture&&!rentalCents&&<details className="mt-5 text-secondary"><summary>More run options</summary><div className="mt-3 space-y-2"><label className="flex items-center gap-2"><input type="radio" name="run-mode" checked={preRunMode==='queue'} onChange={()=>setPreRunMode('queue')}/>Run automatically</label><label className="flex items-center gap-2"><input type="radio" name="run-mode" checked={preRunMode==='watch'} onChange={()=>setPreRunMode('watch')}/>Open in a session to watch</label></div></details>}
      </fieldset>
      {statusUnavailable && <p role="status" className="mt-3 text-reading text-ink-300">You can run once Setup is ready. Your inputs are still here.</p>}
      {!workCaptureRuntimeReady && <p role="status" className="mt-3 text-reading text-ink-300">Open this agent in the updated Tukido Desktop app to capture a Work delivery.</p>}
      <div className="mt-4 flex items-center justify-end gap-3">
        <button
          type="button"
          onClick={() => { setShowSetupModal(false); setConfirmedVersion(null); }}
          disabled={setupSaving || deferredStartBusy}
          className="btn-outline text-ui px-4 py-2 disabled:opacity-50"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={submitPreRun}
          disabled={chatStatus !== 'ready' || teamBlocked || staleRunForm || statusUnavailable || !workCaptureRuntimeReady || setupSaving || reviewLocked || Object.keys(preparingInputs).length > 0 || blankRequired.length > 0 || missingRequiredForRun().length > 0 || awaitingBrollBudget || !!revisionIssue || (!!pendingUpdate && !runInstalledVersionConfirmed) || (betaTrial && (!betaTrialExpiry || Object.keys(deferredSelections).length > 0)) || deferredStartBusy}
          className="btn-success text-ui px-5 py-2 disabled:opacity-50"
        >
          {deferredStartBusy ? 'Starting…' : setupSaving ? 'Saving…' : chatRun ? 'Approve and run' : proposal ? 'Confirm and run' : betaTrial ? 'Review beta trial' : preRunMode === 'watch' ? 'Open in Claude →' : pendingUpdate ? 'Run installed version' : setupFields.length ? 'Save & run' : '▶ Run now'}
        </button>
      </div>
    </Modal>
    </>
  );
}

function nextRunLabel(iso: string): string {
  const d = new Date(iso);
  const day = d.toLocaleDateString(undefined, { weekday: 'short' });
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const secs = (d.getTime() - Date.now()) / 1000;
  const rel = secs < 3600 ? `${Math.round(secs / 60)}m` : secs < 86400 ? `${Math.round(secs / 3600)}h` : `${Math.round(secs / 86400)}d`;
  return `${day} ${time} (in ${rel})`;
}
