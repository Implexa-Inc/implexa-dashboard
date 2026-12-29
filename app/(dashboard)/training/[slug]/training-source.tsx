'use client';

import TrainingDecisions from './training-decisions';
import AnnotationLeaveGuard from '../../_components/annotation-leave-guard';
import {trainingAnnotationHref,trainingAnnotationReturn,type TrainingAnnotationTarget} from '@/lib/training-annotation-routing';
import SavedIntakeDecision from './saved-intake-decision';
import {coachPage,type CoachAgent,type CoachDecision} from '@/lib/training-coach';
import PageHeader from '@/components/page-header';
import LocalTime from '../../_components/local-time';
import AgentEditButton from '../../_components/agent-edit-button';

import Link from 'next/link';
import {appDeepLink} from '@/lib/desktop';
import {desktopAppLive} from '@/lib/app-links';
import {useRouter} from 'next/navigation';
import PublisherTeachingRelease,{GuidedPublicationReview} from './publisher-teaching-release';
import TrainingChat,{type TrainingChatRequest} from './training-chat';
import {CHAT_ASSISTANT_LABELS,ChatPageAction,ChatPageBlock,CoachThreadBlocks,useTukidoChat} from '../../_components/tukido-chat-context';
import TrainingOpportunities from './training-opportunities';
import TrainingOperatingChanges from './training-operating-changes';
import CustomerTrainingInbox,{SharedLessonReview} from './customer-training-inbox';
import TrainingChanges,{TrainingRunPanel,trainingTextSelectable,teachingCaption} from './training-changes';
import AgentActions from '../../_components/agent-actions';
import type {AgentActionContext} from '@/lib/agent-detail';
import {trainingContinuityStatus,trainingCarryCoversSession,prepareTrainingRun,type PreparedTrainingTest} from '@/lib/manager-training-run-preflight';
import {createClient} from '@/lib/supabase/client';
import {callBackend} from '@/lib/api';
import {ChatAttachmentMenu} from '../../_components/agent-chat';
import NewReview,{type RecorderComposerTools} from '../../review/new/new-review';
import RecordingPlayer from '../../review/recordings/[recordingId]/recording-player';
import TrainingRunPlayer from './training-run-player';
import RunMarkTraining from './run-mark-training';
import SavedReviewTeaching from './saved-review-teaching';
import TrainingImagePlayer from './training-image-player';
import TrainingDraftBundle,{visualTeachingSelectable} from './training-draft-bundle';
import RecordingLearningReview from './recording-learning-review';
import TrainingIntakePlan,{INTAKE_CONTRACT,METHOD_CONTRACT,readIntakePlan,type IntakePlan} from './training-intake-plan';
import {readSavedFeedback,retireFeedbackRecovery,queueFeedbackAnnotation,extractFeedbackTeaching,savedDirectFeedback,type SavedDirectFeedback,extractionProgressFor,checkpointExtraction,retryFeedbackDraft,type FeedbackExtractionProgress,type FeedbackDraftRequest} from '@/lib/training-feedback-extraction';
import type {ReviewArtifact,ReviewIssue} from '@/lib/review';
import type {Moment,RecordingDetail} from '@/lib/review-recorder';
import {TrainingDialog as Modal} from './training-workspace';
import {guidedTrainingChanges,trainingPublicationPreview,trainingSnapshotReason,type TrainingPublicationPreview,type GuidedTrainingChanges,type TrainingChangeRecord} from '@/lib/guided-training-changes';
import {TrainingEntry,TrainingAttention,TrainingInfo,TrainingImage,TrainingDetails,TrainingDirectionLabel,revealTrainingElement,TrainingExplanation,type TrainingStep,type TrainingView,type TrainingRun} from './training-workspace';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {MarketplaceSubmissionEntry as MarketplaceSubmission} from './marketplace-submission';
import { answerReceipt, questionGroups, questionOutcomeLabel, questionExcerpt, questionsPage, UUID, type QuestionAnswer, type QuestionsPage } from '@/lib/trainer-questions';
import { teachingDigest, teachingFrame, toolSuggestionFrame, TOOL_FRAME_RECIPE_DIGEST, type ToolFrame, teachingSuggestion, teachingFailure, demoAnnotationReceipt, TEACHING_FIELDS, type TeachingSuggestion, type AnnotationGapAnalysis, type DemoAnnotation, recordingSuggestion, recordingAgentSuggestion, recordingLocatorCapability, savedRecordingAgentProposal, type RecordingAgentProposal, type RecordingAgentCapability, type RecordingSuggestion, type RecordingFrame, type RecordingExcerpt } from '@/lib/training-teaching-draft';

const TEACHING_SECTION_LABELS = {chosen:'Example-specific details',why:'Judgment',process:'Applies when',desiredBehavior:'Application to new work'} as const;
import {
  deriveTrainingStages,
  isTrainingEvidenceStorage,
  type TrainingEvidenceStorage,
  formatTrainingTime,
  isManagerTrainingCoverage,
  isManagerTrainingRequirements,
  isTrainingSuccessorProjection,
  normalizeTrainingStages,
  previewMatches,
  trainingStageLabel,
  TRAINING_LOCAL_CONTRACT_VERSION,
  TRAINING_PROPERTY_CODES, trainingPropertyLabel,
  TRAINING_RELATIONS,
  TRAINING_STAGE_OPTIONS,
  TRAINING_STAGE_ROUTING_VERSION,
  TRAINING_CREATIVE_DIRECTIONS,trainingDirectionsFromTaskFacts,trainingDirectionFacts,type TrainingCreativeDirection,type TrainingDirectionScope,
  requiredStagesForDecision,
  type ManagerTrainingRequirements,
  type ManagerTrainingCoverage,
  type TrainingPropertyCode,
  type TrainingRelation,
  type TrainingStage,
  type TrainingSuccessorProjection,
} from '@/lib/training-local-ingress';

const OWNER_SOURCE_CONSENT = 'I created this source and consent to local custody, saving bounded frame evidence for one year, and relevant future evidence selection. The original stays on this computer. I can stop future selection or withdraw permission in Saved sources & original decisions.';
const UPLOAD_PICKING = 'Opening the file picker';
const UPLOAD_CHECKING = 'Checking your training session';
const UPLOAD_IMPORTING = 'Importing your example';
const UPLOAD_LEGACY = 'Verifying the selected source and saving its identity';
const UPLOAD_MESSAGES:Record<string,string>={
  import_unsupported:'This video couldn’t be opened. Try exporting it as an MP4 and uploading it again.',
  import_too_long:'This video is longer than the 30-minute import limit. Trim it and try again.',
  import_too_large:'This video is too large to import. Export a smaller copy and try again.',
  training_upload_selection_expired:'Choose the file again to continue.',
};

type DecisionState = 'draft' | 'accepted' | 'retired' | 'unavailable' | 'revoked';
type DeliveryMode = 'standing' | 'on_question';
type Decision = {
  recordId: string;
  recordDigest: string;
  state: DecisionState;
  deliveryMode?: DeliveryMode;
  deliveryReceiptDigest?: string | null;
  content: { relation: TrainingRelation; properties: TrainingPropertyCode[]; summary: string; anchor: { startMs: number }; derivatives?: Array<{ sha256: string }>; applicability?: { taskFacts?:string[]; exceptions?:string[]; stages?: string[]; priority?: number } };
  decision: { chosen: string; why: string; process: string; desiredBehavior: string };
};
type Source = {
  sourceId: string;
  sourceReferenceDigest: string;
  token: string | null;
  localName?: string;
  metadata: { durationMs: number; mediaType: string; sha256: string; width: number; height: number };
  decisions: Decision[];
};
type LocalDraft = { token: string; key?: string; retryable: boolean; reason: string };
type Home = {
  agent: { name?: string; currentVersionId: string | null };
  recentSessions: Array<{ sessionId: string; sourceMode: string; terminal: boolean; parentSessionId?: string | null; agent: { baseVersionId: string } }>;
  successorProjection: TrainingSuccessorProjection;
  managerTrainingRequirements?: ManagerTrainingRequirements;
  successorAdoption?: unknown;
};
type Scope = {
  installationId?: string;
  agent: { name?: string; currentVersionId: string | null };
  session?: { sessionId: string; baseVersionId: string; parentSessionId?: string | null; terminal: boolean };
};
type Result = {
  ok: boolean;
  reason?: string;
  sessionId?: string;
  sourceId?: string;
  recordingId?: string;
  playback?: {available:boolean;reason?:string};
  token?: string;
  baseVersionId?: string;
  parentSessionId?: string | null;
  sourceReferenceDigest?: string;
  metadata?: Source['metadata'];
  selectionToken?: string;
  home?: Home;
  scope?: Scope;
  sources?: Source[];
  image?: string;
  toolFrame?: ToolFrame;
  recordId?: string;
  recordDigest?: string;
  state?: DecisionState;
  mode?: DeliveryMode;
  receiptDigest?: string;
  storage?: TrainingEvidenceStorage | null;
  cleanup?: 'deleted' | 'pending';
  failedDrafts?: LocalDraft[];
  pendingDecisions?: LocalDraft[];
  savedDecision?: Decision;
  managerCoverage?: ManagerTrainingCoverage;
  managerTrainingRequirements?: ManagerTrainingRequirements;
};
type TrainingHomeRead = Promise<{value:Result}|{error:unknown}>;
type RecordingLesson = Pick<RecordingSuggestion,'fields'|'frameIndex'>;
type AutomaticRecordingReview = {
  recordingId:string;
  phase:'queued'|'narration'|'screenshots'|'review'|'failed';
  frames?:RecordingFrame[];
  lesson?:RecordingLesson;
  message?:string;
};
type Bridge = {
  trainingLocalContractVersion?: string;
  trainingIntakeScopeContractVersion?: string;
  trainingRecordingContractVersion?: string;
  trainingToolFrameContractVersion?: string;
  trainingRecordingLibraryContractVersion?: string;
  trainingEvidenceStorageContractVersion?: string;
  trainingUploadPlaybackContractVersion?: string;
  trainingUploadPickerContractVersion?: string;
  trainingLocal: (operation: string, args: unknown) => Promise<Result>;
};
type Preview = { token: string; timeMs: number; image: string };
type ReviewedDecision = { source: Source; decision: Decision; image: string | null; readOnly?: boolean };
type VersionTransition = { fromVersion: string; sources: Source[] };

class TrainingError extends Error {
  constructor(readonly reason: string, message?: string, readonly existingSourceId: string | null = null) { super(message || reason); }
}

const bridge = () => typeof window === 'undefined' ? undefined : (window as unknown as { implexaDesktop?: Bridge }).implexaDesktop;
const shortId = (value: string | null | undefined) => value ? value.slice(0, 8) : 'none';
const relationLabel = (relation: TrainingRelation) => ({ accepted: 'Positive example', rejected: 'Negative example', contrast: 'Contrastive example', exception: 'Exception' })[relation];
const LOCAL_SOURCE_REQUIRED = 'Open this page in an updated Tukido Desktop to select a local training source.';
const reasonLabel = (reason: string) => reason.replaceAll('_', ' ');
const legacyControls='[&_button]:rounded-md [&_button]:border [&_button]:border-ink-700 [&_button]:px-3 [&_button]:py-1.5 [&_button]:text-secondary [&_button:disabled]:opacity-40';
const coveragePairKey = (pair: { stage: string; property: string; relation: string }) => `${pair.stage}:${pair.property}:${pair.relation}`;

function resolveBridge() {
  const candidate = bridge();
  if (!candidate?.trainingLocal) throw new TrainingError('training_desktop_required', LOCAL_SOURCE_REQUIRED);
  if (candidate.trainingLocalContractVersion !== TRAINING_LOCAL_CONTRACT_VERSION) {
    throw new TrainingError('training_desktop_update_required', 'Update Tukido Desktop before training. This page requires the local training v2 bridge.');
  }
  return candidate;
}

export default function TrainingSource({ slug, familyId, installationId, forkPermission,ownerId,lastRunId,recentRuns=[],runsUnavailable=false,runContext,initialRecordingId,initialChat=false,annotationTarget }: {annotationTarget?:TrainingAnnotationTarget;initialChat?:boolean;initialRecordingId?:string; slug: string;familyId?:string;runContext?:AgentActionContext;recentRuns?:TrainingRun[];runsUnavailable?:boolean;lastRunId?:string|null; ownerId?:string;installationId?: string; forkPermission?: {lineageId:string;parentVersionId:string} }) {
  const router=useRouter();
  function finishAnnotation(){setRecording(null);setPendingNarration(null);setPendingFeedback(null);setBatchFeedbackRequest(null);setFeedbackInput(null);setReviewed(null);setDemoText('');setDirectNote('');setChosen('');setWhy('');setProcess('');setBehavior('');setRunFeedbackRequest(null);setCoachRefresh(n=>n+1);void loadChanges();router.push(trainingAnnotationReturn(slug));router.refresh();}
  function openSourceAnnotation(source:Source){if(installationId){chooseSource(source);return;}if(busy||runDirty||recordingDirty||directVoiceDirty||pendingDemoLink||pendingRecordingLink||suggesting||selected&&selected.sourceId!==source.sourceId&&[demoText,chosen,why,process,behavior].some(value=>value.trim())){setError('Save or cancel your current note before opening another example.');return;}if(annotationTarget?.kind==='image'&&annotationTarget.sourceId===source.sourceId){setDirectSource(false);chooseSource(source);return;}if(session)router.push(trainingAnnotationHref(slug,{kind:'image',sourceId:source.sourceId,sessionId:session}));}
  const [retention] = useState(() => { const d = new Date(); d.setUTCFullYear(d.getUTCFullYear() + 1); d.setUTCMilliseconds(0); return d.toISOString(); });
  const [view,setView]=useState<TrainingView>(forkPermission?'settings':'start');
  const [trainingStep,setTrainingStep]=useState<TrainingStep>(1),[applyContainer,setApplyContainer]=useState<HTMLDivElement|null>(null);
  const [runPending,setRunPending]=useState({identity:'',count:0});
  function selectTrainingStep(step:TrainingStep){if(step!==trainingStep){document.querySelectorAll<HTMLMediaElement>('#main-content video, #main-content audio').forEach(media=>{if(!media.paused)try{media.pause();}catch{}});window.requestAnimationFrame?.(()=>document.getElementById('training-workspace')?.scrollIntoView?.({block:'nearest',behavior:'smooth'}));}setTrainingStep(step);}
  const [questionsOpen,setQuestionsOpen]=useState(false);
  const [uploadNoteBlocked,setUploadNoteBlocked]=useState(false);
  function returnToCurrentNote(){setUploadNoteBlocked(false);if(runFeedbackRequest){selectTrainingStep(2);window.requestAnimationFrame?.(()=>{const proposals=document.querySelector('[aria-label="Lessons from your marked result"]');proposals?.scrollIntoView?.({block:'nearest',behavior:'smooth'});const close=[...proposals?.querySelectorAll('button')||[]].find(button=>button.textContent==='Close proposals');close?.focus();});return;}selectTrainingStep(1);window.requestAnimationFrame?.(()=>{const player=document.querySelector('#training-run-player, #recording-annotation, [aria-label="Teach from an image"]');player?.scrollIntoView?.({block:'nearest',behavior:'smooth'});const field=player?.querySelector('textarea');if(field instanceof HTMLElement)field.focus();else if(player instanceof HTMLElement)player.focus();});}
  function requestTrainingUpload(){if(runFeedbackRequest||recordingDirty||runDirty||directVoiceDirty){setUploadNoteBlocked(true);return;}selectTrainingStep(1);currentTraining();setConsent(false);setDiscardDraftConfirmed(false);setUploadOpen(true);}
  const [coachFeedbackReady,setCoachFeedbackReady]=useState(false);
  const [coachAgent,setCoachAgent]=useState<CoachAgent|null>(null),[coachBusy,setCoachBusy]=useState(true),[coachError,setCoachError]=useState(false),[coachRefresh,setCoachRefresh]=useState(0);
  const [reviewingQueue,setReviewingQueue]=useState(false);
  const [groupSource,setGroupSource]=useState<import('@/lib/customer-training-contributions').TrainerContribution>();
  const [decisionSelection,setDecisionSelection]=useState<CoachDecision|null>(null),[decisionReviewBusy,setDecisionReviewBusy]=useState(false),[decisionReviewError,setDecisionReviewError]=useState(''),[decisionChildBlocked,setDecisionChildBlocked]=useState(false),[decisionCloseNotice,setDecisionCloseNotice]=useState('');
  const [decisionImage,setDecisionImage]=useState<{id:string;digest:string;image:string}|null>(null);
  const decisionReviewEpoch=useRef(0);
  const coachIdentity=`${ownerId}:${slug}:${familyId}`,coachCurrent=useRef(coachIdentity);coachCurrent.current=coachIdentity;
  useEffect(()=>{if(installationId)return;const controller=new AbortController(),identity=coachIdentity;setCoachBusy(true);setCoachError(false);setCoachAgent(null);setCoachFeedbackReady(false);
   if(!familyId||!UUID.test(familyId)){setCoachError(true);setCoachBusy(false);return;}
   void fetch(`/api/agent-training/coach?familyId=${encodeURIComponent(familyId)}&contractVersion=training-coach-decisions.v2`,{cache:'no-store',signal:controller.signal}).then(async response=>{const page=coachPage(await response.json());const agent=page?.agents.find(a=>a.slug===slug);if(!response.ok||!page||!agent||agent.id!==familyId)throw Error();if(!controller.signal.aborted&&coachCurrent.current===identity){setCoachAgent(agent);setCoachFeedbackReady(page.contractVersion==='training-coach-decisions.v2'&&page.savedFeedbackReady);}}).catch(()=>{if(!controller.signal.aborted&&coachCurrent.current===identity)setCoachError(true);}).finally(()=>{if(!controller.signal.aborted&&coachCurrent.current===identity)setCoachBusy(false);});return()=>controller.abort();
  },[coachIdentity,coachRefresh,installationId,familyId]);
  const [activeRunId,setActiveRunId]=useState<string|null>(annotationTarget?.kind==='result'?annotationTarget.runId||null:null),[runDirty,setRunDirty]=useState(false);
  const activeRunRef=useRef(activeRunId);activeRunRef.current=activeRunId;
  function setRunSource(id:string|null){activeRunRef.current=id;setActiveRunId(id);}
  const [activeRecordingId,setActiveRecordingId]=useState<string|null>(annotationTarget?.kind==='recording'?annotationTarget.recordingId:initialRecordingId||null),[recordingDirty,setRecordingDirty]=useState(false),[pendingRecordingId,setPendingRecordingId]=useState<string|null>(null),[replaceRecordingOpen,setReplaceRecordingOpen]=useState(false);
  const activeRecordingRef=useRef(activeRecordingId);activeRecordingRef.current=activeRecordingId;
  const [activeRecordingDetail,setActiveRecordingDetail]=useState<RecordingDetail|null>(null);
  const [trainerNarration,setTrainerNarration]=useState(false);
  const [automaticReview,setAutomaticReview]=useState<AutomaticRecordingReview|null>(null);
  const [intakeReview,setIntakeReview]=useState<{plan:IntakePlan;sessionId:string;recordingId?:string}|null>(null);
  const [intakeLesson,setIntakeLesson]=useState<Pick<TrainingChangeRecord,'recordId'|'recordDigest'>|null>(null);
  const [intakeStatus,setIntakeStatus]=useState('');
  const [savedIntakes,setSavedIntakes]=useState<{identity:string;plans:IntakePlan[]}|null>(null);
  function openRecording(id:string){
    if(runDirty){setError('Save or cancel your current note before opening another example.');return;}
    if(recordingDraftBlocked()){setPendingRecordingId(id);setError('Finish your current teaching draft first. Your recording is saved and ready.');return;}
    if(!annotationTarget){router.push(trainingAnnotationHref(slug,{kind:'recording',recordingId:id}));return;}
    if(activeRecordingId===id)return;
    if(activeRecordingId&&activeRecordingId!==id&&recordingDirty){setPendingRecordingId(id);return;}
    setRunSource(null);setTrainerNarration(false);setPendingNarration(null);setPendingFeedback(null);setPendingRecordingId(null);setActiveRecordingId(id);setActiveRecordingDetail(null);setRecordingDirty(false);
    window.requestAnimationFrame?.(()=>{const active=document.activeElement;if(document.querySelector('[aria-modal="true"]')||active instanceof HTMLElement&&(active.isContentEditable||['INPUT','TEXTAREA','SELECT'].includes(active.tagName)))return;const el=document.getElementById('recording-annotation');el?.scrollIntoView?.({block:'nearest',behavior:'smooth'});el?.focus();});
  }
  function openRun(run:TrainingRun){
    if(busy){setError('Finish the current teaching action before choosing another result.');return;}
    if(run.id===activeRunId)return;
    if(recordingDirty||runDirty||recordingDraftBlocked()){setError('Save or cancel your current note or teaching draft before choosing another example.');return;}
    if(!annotationTarget){router.push(trainingAnnotationHref(slug,{kind:'result',runId:run.id}));return;}
    currentTraining();setActiveRecordingId(null);setActiveRecordingDetail(null);setPendingNarration(null);setPendingFeedback(null);setRunDirty(false);setRunSource(run.id);setError('');
  }
  const [runFeedbackRequest,setRunFeedbackRequest]=useState<Array<{issue:ReviewIssue;artifact:ReviewArtifact}>|null>(null);
  const recordingSources=useRef(new Map<string,{sourceId:string;token:string;version:string;sessionId:string}>());
  const [narrationRequest,setNarrationRequest]=useState<{recordingId:string;momentId:string|null;purpose:'taste'|'agent'}|null>(null);
  const [pendingNarration,setPendingNarration]=useState<{recordingId:string;sourceId:string;version:string;sessionId:string;purpose:'taste'|'agent';capability:typeof agentCapability}|null>(null);
  const [pendingNarrationReview,setPendingNarrationReview]=useState<{sourceId:string;recordId:string}|null>(null);
  const [feedbackRequest,setFeedbackRequest]=useState<{recordingId:string;moment:Moment}|null>(null);
  const [batchFeedbackRequest,setBatchFeedbackRequest]=useState<{recordingId:string;moments:Moment[]}|null>(null);
  const extractionProgress=useRef(new Map<string,FeedbackExtractionProgress>());
  const [extractionNote,setExtractionNote]=useState(''),[heldExtractions,setHeldExtractions]=useState<Array<{key:string;text:string;reason:string}>>([]);
  const [directScopeReview,setDirectScopeReview]=useState<{agentKey:string;fingerprint:string;sessionId:string;versionId:string;sourceId:string;timeMs:number;rawAnnotation:string;image:string;lesson:string;creativeDirections?:TrainingDirectionScope;relation:TrainingRelation}|null>(null);
  const [lastFeedbackBatch,setLastFeedbackBatch]=useState<{recordingId:string;moments:Moment[]}|null>(null);
  const extractionCancel=useRef(false);
  const [feedbackInput,setFeedbackInput]=useState<{recordingId:string;sourceId:string;text:string;endFrame:boolean}|null>(null);
  const [pendingFeedback,setPendingFeedback]=useState<{recordingId:string;sourceId:string;sessionId:string;version:string;timeMs:number;phase:'save'|'suggest'}|null>(null);
  const [feedbackCategoryConfirmed,setFeedbackCategoryConfirmed]=useState(false);
  const [closingRecording,setClosingRecording]=useState(false),[feedbackRetry,setFeedbackRetry]=useState<'direct'|'saved'|null>(null);
  const [runRequest,setRunRequest]=useState<{nonce:string;binding:PreparedTrainingTest|null}|null>(null);
  const preparedRuns=useRef(new Map<string,PreparedTrainingTest>());
  const preparingTest=useRef(false);
  const showTeaching=()=>{selectTrainingStep(1);setView('teach');};
  const openTrainingHistory=(id='training-history')=>{selectTrainingStep(1);setView('history');window.requestAnimationFrame?.(()=>revealTrainingElement(id));};
  const tukidoChat=useTukidoChat();
  const [hasLocalCoaching,setHasLocalCoaching]=useState<boolean|null>(null);
  useEffect(()=>{setHasLocalCoaching(typeof bridge()?.trainingLocal === 'function');},[]);
  const focusChat=()=>{if(tukidoChat){tukidoChat.open('Coach');return;}requestAnimationFrame(()=>{document.getElementById('training-companion')?.scrollIntoView?.({block:'nearest'});document.getElementById('training-chat-message')?.focus();});};
  const reveal=(id:string)=>{selectTrainingStep(id==='training-activation'?3:1);setView('teach');window.requestAnimationFrame?.(()=>revealTrainingElement(id));};
  const [session, setSession] = useState('');
  const openSharedChat = tukidoChat?.open;
  useEffect(()=>{if(initialChat&&openSharedChat)openSharedChat('Coach',false);},[initialChat,openSharedChat,slug]);
  useEffect(()=>{if(initialChat&&session&&!openSharedChat)focusChat();},[initialChat,session,openSharedChat]);
  const [sessionVersion, setSessionVersion] = useState('');
  const [currentVersion, setCurrentVersion] = useState<string | null>(null);
  const observedVersion=useRef<string|null>(null);
  const reportRunPending=useCallback((count:number)=>{const identity=`${session}:${currentVersion}`;setRunPending(previous=>previous.identity===identity&&previous.count===count?previous:{identity,count});},[session,currentVersion]);
  const [agentName, setAgentName] = useState(runContext?.name || slug);
  const [versionChanged, setVersionChanged] = useState(false);
  const [activeTraining, setActiveTraining] = useState<{
    requirements: ManagerTrainingRequirements;
    adoption: unknown;
    predecessor: TrainingSuccessorProjection['eligiblePredecessor'];
  } | null>(null);
  const [trainingStatusRefresh,setTrainingStatusRefresh] = useState(0);
  const trainingAuthorityEpoch=useRef(0);
  const intakeReadEpoch=useRef(0);
  const [homeCheck,setHomeCheck]=useState<'pending'|'complete'|'unavailable'|'stale'|'idle'>('pending');
  function invalidateTrainingContinuity(){trainingAuthorityEpoch.current++;setActiveTraining(null);}

  const [transitionConfirmed, setTransitionConfirmed] = useState(false);
  const [versionTransition, setVersionTransition] = useState<VersionTransition | null>(null);
  const [sources, setSources] = useState<Source[]>([]);
  const [evidenceLoading, setEvidenceLoading] = useState(false);
  const [evidenceError, setEvidenceError] = useState('');
  const evidenceRead = useRef(0);
  const [recentSessions,setRecentSessions]=useState<Home['recentSessions']>([]);
  const [history,setHistory]=useState<{sessionId:string;versionId:string;sources:Source[]}|null>(null),[historyBusy,setHistoryBusy]=useState(false),[historyError,setHistoryError]=useState('');
  const historyRead=useRef(0);
  useEffect(()=>{historyRead.current++;setHistory(null);setHistoryBusy(false);setHistoryError('');},[session,currentVersion]);
  const earlierSessions=recentSessions.filter((item,index,all)=>item.sourceMode==='raw_input'&&item.agent.baseVersionId!==currentVersion&&all.findIndex(other=>other.agent.baseVersionId===item.agent.baseVersionId)===index).slice(0,3);
  async function showHistory(item:Home['recentSessions'][number]){
    const request=++historyRead.current;setHistoryBusy(true);setHistoryError('');
    try{
      const scoped=await call('scope',{slug,sessionId:item.sessionId});
      if(scoped.scope?.session?.sessionId!==item.sessionId||scoped.scope.session.baseVersionId!==item.agent.baseVersionId)throw Error('Historical training could not be verified.');
      const result=await call('list',{sessionId:item.sessionId});
      if(request===historyRead.current)setHistory({sessionId:item.sessionId,versionId:item.agent.baseVersionId,sources:result.sources||[]});
    }catch{if(request===historyRead.current)setHistoryError('This earlier version could not load. Your current training is unchanged.');}
    finally{if(request===historyRead.current)setHistoryBusy(false);}
  }
  function currentTraining(){historyRead.current++;setHistory(null);setHistoryBusy(false);setHistoryError('');}
  const versionPicker=<nav className="flex items-center gap-4 text-secondary" aria-label="Learning versions"><button type="button" aria-current={!history?'page':undefined} onClick={currentTraining} className={!history?'text-ink-100':'text-ink-500'}>Current</button>{earlierSessions.map((item,i)=><button type="button" key={item.sessionId} disabled={historyBusy} aria-current={history?.sessionId===item.sessionId?'page':undefined} title={`Agent version ${shortId(item.agent.baseVersionId)}`} onClick={()=>void showHistory(item)} className={history?.sessionId===item.sessionId?'text-ink-100':'text-ink-500'}>Earlier {i+1}</button>)}</nav>;
  function savedExample(record:TrainingChangeRecord){
    if(!record.summary||record.sourceKind!=='legacy_evidence'||['revoked','unavailable','discarded','retired'].includes(record.state))return null;
    for(const [inventory,readOnly] of [[sources,false],[versionTransition?.sources||[],true]] as const){
      const source=inventory.find(s=>s.decisions.some(d=>d.recordId===record.recordId&&d.recordDigest===record.recordDigest&&['draft','accepted'].includes(d.state)));
      const decision=source?.decisions.find(d=>d.recordId===record.recordId&&d.recordDigest===record.recordDigest);
      if(source&&decision)return {source,decision,readOnly};
    }
    return null;
  }
  function learningCaption(record:TrainingChangeRecord){
    return record.summary?savedExample(record)?.decision.decision.desiredBehavior||record.summary:null;
  }
  function learningExample(record:TrainingChangeRecord,index:number){
    if(index>=8)return null;const example=savedExample(record);
    const sha=example?.decision.content.derivatives?.[0]?.sha256;
    return example?.source.token&&sha?<TrainingImage key={`${record.recordId}:${record.recordDigest}`} token={example.source.token} recordId={record.recordId} recordDigest={record.recordDigest} frameSha256={sha} enabled={!busy&&!changesBusy} context={`${session}:${currentVersion}`} alt="Saved teaching example" expandable/>:null;
  }
  const [selected, setSelected] = useState<Source | null>(null);
  const [busy, setBusy] = useState('');
  const [operatingRefresh,setOperatingRefresh]=useState(0);
  const [changes,setChanges]=useState<GuidedTrainingChanges|null>(null),[changesError,setChangesError]=useState('');
  const [changesMutationBusy,setChangesBusy]=useState(false),[chatRequest,setChatRequest]=useState<TrainingChatRequest|null>(null);
  const [testProgress,setTestProgress]=useState('');
  const [directCarryPending,setDirectCarryPending]=useState('');
  const changesBusy=changesMutationBusy||!!testProgress;
  const [publicationReviewOpen,setPublicationReviewOpen]=useState(false);
  useEffect(()=>{
    if(!installationId&&!annotationTarget&&window.location.hash==='#public-version'){
      document.getElementById('public-version')?.scrollIntoView?.({block:'start'});
    }
  },[slug,installationId,annotationTarget]);
  const directApplyInFlight=useRef(false);
  const changesInFlight=useRef(false),changeIntent=useRef<{fingerprint:string;key:string}|null>(null);
  const unconfirmedTextApply=useRef<{identity:string;records:Array<{recordId:string;recordDigest:string}>;error:string}|null>(null);
  const changesIdentity=useRef('');changesIdentity.current=`${session}:${currentVersion}`;
  const changesRead=useRef(0);
  async function loadChanges(signal?:AbortSignal){
    const captured=`${session}:${currentVersion}`;
    if(!session||!currentVersion||installationId||changesIdentity.current!==captured)return;
    const read=++changesRead.current;
    try{const response=await fetch(`/api/agent-training/changes?sessionId=${encodeURIComponent(session)}`,{cache:'no-store',signal});
      const value=await response.json();if(signal?.aborted||changesIdentity.current!==captured||read!==changesRead.current)return;
      if(!response.ok||!guidedTrainingChanges(value,{sessionId:session,workflowVersionId:currentVersion}))throw Error(value.reason||'training_changes_unavailable');
      setChanges(value);setChangesError('');
      const pending=unconfirmedTextApply.current;
      if(pending?.identity===captured){
        const confirmed=pending.records.filter(record=>value.records.some((item:TrainingChangeRecord)=>item.recordId===record.recordId&&item.recordDigest===record.recordDigest&&item.included)).length;
        if(confirmed===pending.records.length){
          setApplyNote(`${confirmed} lesson${confirmed===1?'':'s'} saved. Apply them now or run a sample first.`);
          setError(previous=>previous===pending.error?'':previous);unconfirmedTextApply.current=null;
        }else setApplyNote(`${confirmed} of ${pending.records.length} selected lessons confirmed saved. Refresh to check the remaining lessons before retrying.`);
      }
      return value;
    }catch(e){if(!signal?.aborted&&changesIdentity.current===captured&&read===changesRead.current){setChanges(null);setChangesError(e instanceof Error?e.message:'training_changes_unavailable');}}
  }
  useEffect(()=>{setChanges(null);setChangesError('');setChatRequest(null);changeIntent.current=null;unconfirmedTextApply.current=null;setApplyNote('');const controller=new AbortController();void loadChanges(controller.signal);return()=>controller.abort();},[session,currentVersion,installationId]);
  async function mutateChanges(operation:'policy'|'records'|'creation-import'|'withdraw'|'tests/prepare'|'activate'|'publication/prepare'|'publication/publish',body:unknown,refresh=true){
    if(changesInFlight.current||!session||!changes)return;const captured=changesIdentity.current;
    const fingerprint=JSON.stringify({identity:captured,operation,body});
    if(changeIntent.current?.fingerprint!==fingerprint)changeIntent.current={fingerprint,key:crypto.randomUUID()};
    changesInFlight.current=true;setChangesBusy(true);setChangesError('');
    if(operation==='withdraw')invalidateTrainingContinuity();
    try{const response=await fetch(`/api/agent-training/changes?sessionId=${encodeURIComponent(session)}&operation=${operation}`,{
      method:'POST',cache:'no-store',headers:{'Content-Type':'application/json','Idempotency-Key':changeIntent.current.key},body:JSON.stringify(body),
      ...(operation==='tests/prepare'?{signal:AbortSignal.timeout(65000)}:{})});
      const value=await response.json();if(changesIdentity.current!==captured)return;
      // The single-lesson flow re-reads serving state before reporting a refusal.
      if(!refresh&&operation==='activate'&&value?.ok===false&&value.reason==='training_text_stage_unsupported')
        return {ok:false,reason:value.reason};
      if(!response.ok||value.ok!==true)throw Error(value.reason||'training_change_unconfirmed');
      changeIntent.current=null;if(refresh)await loadChanges();return value;
    }catch(e){if(changesIdentity.current===captured)setChangesError(e instanceof Error?e.message:'training_change_unconfirmed');}
    finally{changesInFlight.current=false;setChangesBusy(false);}
  }
  function requestLearning(target:TrainingChatRequest['target'],prompt:string,quote?:string){
    setChatRequest({key:crypto.randomUUID(),target,prompt,...(quote?{quote}:{})});focusChat();
  }
  const [savedReviewTarget,setSavedReviewTarget]=useState<TrainingChangeRecord|null>(null);
  function editCandidate(record:TrainingChangeRecord){
    if(!record.summary)return;
    if(record.reviewMark){setSavedReviewTarget(record);return;}
    if(record.sourceKind==='legacy_evidence'){
      const example=savedExample(record);
      if(example)void reviewDecision(example.source,example.decision,example.readOnly);
      else setChangesError('training_source_review_unavailable');
      return;
    }
    requestLearning({kind:'record',id:record.recordId,digest:record.recordDigest},'Please revise the selected teaching. I would like to change: ',record.summary);
  }
  async function prepareCandidateTest(snapshotDigest:string,scope:'private_candidate'|'public_projection'='private_candidate',resultSnapshotDigest=snapshotDigest,publicationPreview?:TrainingPublicationPreview){
    selectTrainingStep(3);
    if(preparingTest.current||changesInFlight.current||!changes||snapshotDigest!==changes.binding.snapshotDigest||!currentVersion)return;
    const identity=changesIdentity.current;
    preparingTest.current=true;
    setTestProgress('Checking your saved training…');
    setChangesError('');
    let preparationKey=`${session}:${currentVersion}:${scope}:${resultSnapshotDigest}:${publicationPreview?.publicationPreparationId||''}`;
    const testAlreadyStarted=changes.test.snapshotDigest===resultSnapshotDigest&&['queued','running','delivered'].includes(changes.test.status);
    const homeRead=scope==='private_candidate'&&!testAlreadyStarted&&!preparedRuns.current.has(preparationKey)
      ?call('home',{slug}).then(value=>({value}),error=>({error})):undefined;
    try{
    let fresh=await loadChanges(AbortSignal.timeout(60000));if(changesIdentity.current!==identity)return;
    if(!fresh){setChangesError('Could not check saved training. Try again to open run setup.');return;}
    if(fresh.binding.snapshotDigest!==snapshotDigest){setChangesError('Your training changed. Review the current update and try again.');return;}
    if(fresh.test.snapshotDigest===resultSnapshotDigest&&['queued','running'].includes(fresh.test.status)){setChangesError('This training test is already queued or running. Open its result instead of starting it again.');return;}
    if(scope==='private_candidate'&&fresh.test.status==='delivered'&&fresh.test.snapshotDigest===snapshotDigest){revealTrainingElement('training-activation');return;}
    if(fresh.test.requestId&&fresh.test.snapshotDigest===resultSnapshotDigest&&fresh.test.scope===scope)preparedRuns.current.delete(preparationKey);
    const held=preparedRuns.current.get(preparationKey);
    if(held){setPublicationReviewOpen(false);setRunRequest({nonce:crypto.randomUUID(),binding:held});return;}
    if(scope==='public_projection'&&(!publicationPreview||publicationPreview.snapshotDigest!==resultSnapshotDigest||publicationPreview.candidateSnapshotDigest!==snapshotDigest))return;
    if(scope==='private_candidate'){
      try{
        setTestProgress('Checking which earlier lessons carry forward…');
        const continuity=await preserveCompatibleTraining(false,homeRead);
        if(changesIdentity.current!==identity)return;
        if(continuity.carried){
          fresh=await loadChanges(AbortSignal.timeout(60000));if(changesIdentity.current!==identity)return;
          if(!fresh){setChangesError('Earlier lessons were carried forward. Try again to prepare the updated test.');return;}
          snapshotDigest=fresh.binding.snapshotDigest;resultSnapshotDigest=snapshotDigest;
          if(fresh.test.snapshotDigest===snapshotDigest&&['queued','running'].includes(fresh.test.status)){setChangesError('This training test is already queued or running. Open its result instead of starting it again.');return;}
          if(fresh.test.status==='delivered'&&fresh.test.snapshotDigest===snapshotDigest){revealTrainingElement('training-activation');return;}
          preparationKey=`${session}:${currentVersion}:${scope}:${resultSnapshotDigest}:`;
        }
      }catch(e){
        if(changesIdentity.current===identity)setChangesError(e instanceof Error?e.message:'Training carry-forward is unconfirmed.');
        return;
      }
    }
    setTestProgress('Preparing your test…');
    const prepared=await mutateChanges('tests/prepare',{expectedActiveVersionId:currentVersion,expectedSnapshotDigest:snapshotDigest,scope,
      ...(scope==='public_projection'?{publicationPreparationId:publicationPreview!.publicationPreparationId,preparationDigest:publicationPreview!.preparationDigest}:{})},false);
    if(!prepared)return;
    if(prepared.sessionId!==session||prepared.workflowVersionId!==currentVersion||prepared.snapshotDigest!==resultSnapshotDigest
      ||prepared.scope!==scope||typeof prepared.testPreparationId!=='string'||!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(prepared.testPreparationId)
      ||typeof prepared.preparationDigest!=='string'||!/^[a-f0-9]{64}$/.test(prepared.preparationDigest)){
      setChangesError('training_test_preparation_unconfirmed');return;
    }
    const binding={testPreparationId:prepared.testPreparationId,preparationDigest:prepared.preparationDigest};
    preparedRuns.current.set(preparationKey,binding);setPublicationReviewOpen(false);setRunRequest({nonce:crypto.randomUUID(),binding});
    }finally{preparingTest.current=false;setTestProgress('');}
  }
  async function activateCandidate(snapshotDigest:string,testRequestId:string|null){
    if(!changes||!currentVersion||snapshotDigest!==changes.binding.snapshotDigest)return;
    if(testRequestId===null?!changes.activation?.canApplyWithoutTest:!changes.activation?.canActivate||testRequestId!==changes.activation.testRequestId)return;
    const direct=testRequestId===null,identity=changesIdentity.current;
    // Applying the displayed current candidate is independent of optional
    // history discovery. Carry only when a compatible set is known pending or
    // this candidate is empty; activation still rechecks exact material in SQL.
    const needsCarry=direct&&(continuity.state==='available'||directCarryPending===identity||!changes.records.some(record=>record.included));
    if(direct&&(directApplyInFlight.current||changesInFlight.current||preparingTest.current))return;
    if(direct){directApplyInFlight.current=true;setDirectCarryPending(needsCarry?identity:'');setChangesBusy(true);setChangesError('');}
    try{
      if(needsCarry){
        const continuity=await preserveCompatibleTraining();
        if(changesIdentity.current!==identity)return;
        setDirectCarryPending('');
        if(continuity.carried){
          const fresh=await loadChanges(AbortSignal.timeout(60000));
          if(changesIdentity.current!==identity)return;
          if(!fresh){setChangesError('Earlier lessons were carried forward. Refresh saved training before applying.');return;}
          // Carry may change the selected set. Review the new exact candidate
          // before activating it, rather than applying an undisplayed digest.
          if(fresh.binding.snapshotDigest!==snapshotDigest){
            selectTrainingStep(2);setApplyNote('Earlier lessons carried forward. Review them, then apply your training.');return;
          }
        }
      }
      const activated=await mutateChanges('activate',{expectedActiveVersionId:currentVersion,expectedSnapshotDigest:snapshotDigest,testRequestId,
        ...(direct?{applicationMode:'without_sample'}:{})});
      if(activated&&(activated.contractVersion!=='training-snapshot-activation.v1'||typeof activated.activationId!=='string'||!/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(activated.activationId)
        ||typeof activated.activationDigest!=='string'||!/^[a-f0-9]{64}$/.test(activated.activationDigest)||activated.sessionId!==session||activated.workflowVersionId!==currentVersion
        ||activated.snapshotDigest!==snapshotDigest||activated.testRequestId!==testRequestId)){
        await loadChanges();setChangesError('This update may have applied, but the receipt could not be confirmed. Refresh to check the served training before trying again.');
      }else if(activated)setApplyNote('');
    }catch(error){if(changesIdentity.current===identity)setChangesError(error instanceof Error?error.message:'Training carry-forward could not be confirmed.');}
    finally{if(direct){directApplyInFlight.current=false;setChangesBusy(false);}}
  }
  async function preparePublication(recordIds:string[]):Promise<TrainingPublicationPreview|null>{
    if(!changes||!currentVersion)return null;
    const selectedRecords=changes.records.filter(r=>recordIds.includes(r.recordId)&&r.included&&r.summary);
    if(selectedRecords.length!==recordIds.length)return null;
    const captured={sessionId:session,workflowVersionId:currentVersion,snapshotDigest:changes.binding.snapshotDigest,records:selectedRecords};
    const result=await mutateChanges('publication/prepare',{expectedActiveVersionId:currentVersion,expectedSnapshotDigest:captured.snapshotDigest,recordIds});
    if(!result)return null;
    if(!trainingPublicationPreview(result,captured)){setChangesError('training_publication_preview_unconfirmed');return null;}
    return result;
  }
  async function publishPreparedSnapshot(preview:TrainingPublicationPreview){
    if(!changes||!currentVersion||preview.candidateSnapshotDigest!==changes.binding.snapshotDigest||preview.sessionId!==session
      ||preview.workflowVersionId!==currentVersion||!preview.canPublish||!preview.qualifyingTestRequestId)return false;
    const result=await mutateChanges('publication/publish',{expectedActiveVersionId:currentVersion,publicationPreparationId:preview.publicationPreparationId,
      preparationDigest:preview.preparationDigest,testRequestId:preview.qualifyingTestRequestId,releaseConsent:true});
    if(!result)return false;
    if(result.published!==true||result.contractVersion!=='training-snapshot-publication.v1'||result.workflowVersionId!==currentVersion||result.snapshotDigest!==preview.snapshotDigest
      ||result.publicationPreparationId!==preview.publicationPreparationId||result.preparationDigest!==preview.preparationDigest||result.qualifyingTestRequestId!==preview.qualifyingTestRequestId
      ||typeof result.publishedSnapshotDigest!=='string'||!/^[a-f0-9]{64}$/.test(result.publishedSnapshotDigest)){setChangesError('training_publication_unconfirmed');return false;}
    return true;
  }
  async function reviewPublicationExample(recordId:string){
    const record=changes?.records.find(r=>r.recordId===recordId),example=record?savedExample(record):null;
    if(!example){setChangesError('training_publication_source_review_unavailable');return;}
    setPublicationReviewOpen(false);await reviewDecision(example.source,example.decision,example.readOnly);
  }
  const busyRef = useRef(false);
  const [error, setError] = useState('');
  const [consent, setConsent] = useState(false);
  const [directSource,setDirectSource]=useState(false),[uploadOpen,setUploadOpen]=useState(false),[discardDraftConfirmed,setDiscardDraftConfirmed]=useState(false);
  const [directVoiceDirty,setDirectVoiceDirty]=useState(false);
  const [queuedAuthorized,setQueuedAuthorized]=useState(false),[dismissFeedbackOpen,setDismissFeedbackOpen]=useState(false);
  useEffect(()=>setDismissFeedbackOpen(false),[ownerId,currentVersion,annotationTarget?.kind==='feedback'?`${annotationTarget.sessionId}:${annotationTarget.annotationId}:${annotationTarget.annotationDigest}`:null]);
  const [queuedFeedback,setQueuedFeedback]=useState<Awaited<ReturnType<typeof readSavedFeedback>>|null>(null);
  const [directNote,setDirectNote]=useState(''),[directExtractionRequested,setDirectExtractionRequested]=useState(false);
  const [playbackFallback,setPlaybackFallback]=useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [reviewed, setReviewed] = useState<ReviewedDecision | null>(null);
  const reviewedIsVisible=!!reviewed&&(!reviewed.readOnly||changes?.records.some(r=>r.recordId===reviewed.decision.recordId&&r.recordDigest===reviewed.decision.recordDigest&&r.summary&&!['revoked','unavailable','discarded','retired'].includes(r.state)));
  useEffect(()=>{if(reviewed?.readOnly&&!reviewedIsVisible)setReviewed(null);},[reviewed,reviewedIsVisible]);
  const reviewHeadingRef = useRef<HTMLHeadingElement>(null);
  const [acceptConfirmed, setAcceptConfirmed] = useState(false);
  const [retireConfirmed, setRetireConfirmed] = useState(false);
  const [revokeConfirmed, setRevokeConfirmed] = useState(false);
  const [serverConsent, setServerConsent] = useState(false);
  const [serverWithdrawal, setServerWithdrawal] = useState(false);
  const [serverStorage, setServerStorage] = useState<TrainingEvidenceStorage | null | undefined>(undefined);
  const [serverStorageNote, setServerStorageNote] = useState('');
  const [serverStorageSupported, setServerStorageSupported] = useState(false);
  useEffect(()=>{setServerStorageSupported(bridge()?.trainingEvidenceStorageContractVersion==='1');},[]);
  useEffect(()=>{setServerConsent(false);setServerWithdrawal(false);setServerStorage(undefined);setServerStorageNote('');},[reviewed?.decision.recordId]);
  const pendingDelivery = useRef<{ sessionId: string; recordId: string; digest: string; mode: DeliveryMode; key: string } | null>(null);
  const [time, setTime] = useState(0);
  const [relation, setRelation] = useState<TrainingRelation>(installationId?'rejected':'accepted');
  const [property, setProperty] = useState<TrainingPropertyCode>(installationId?'information_hierarchy':'motion_rhythm');
  // The installation editor can only offer Planning and Build, including on
  // the second draft after a save. Hidden trainer stages invalidate the record.
  const defaultStages = (value: TrainingPropertyCode) => deriveTrainingStages(value)
    .filter(stage => !installationId || stage === 'planning' || stage === 'build');
  const [stages, setStages] = useState<TrainingStage[]>(() => defaultStages(property));
  const [managerCoverage, setManagerCoverage] = useState<ManagerTrainingCoverage | null>(null);
  const [managerTrainingRequirements, setManagerTrainingRequirements] = useState<ManagerTrainingRequirements | null>(null);
  const [successorStageExpansion, setSuccessorStageExpansion] = useState<{ required: TrainingStage[]; missing: TrainingStage[] } | null>(null);
  const [chosen, setChosen] = useState('');
  const [copiedTeachingWording, setCopiedTeachingWording] = useState(false);
  const [why, setWhy] = useState('');
  const [process, setProcess] = useState('');
  const [behavior, setBehavior] = useState('');
  const [wordingOpened,setWordingOpened]=useState(false);
  useEffect(()=>setWordingOpened(false),[selected?.sourceId]);
  useEffect(()=>{if([chosen,why,process,behavior].every(value=>value.trim()))setWordingOpened(true);},[selected?.sourceId,chosen,why,process,behavior]);
  const [selectionPriority, setSelectionPriority] = useState('50');
  const [selectionConditions,setSelectionConditions]=useState<{taskFacts:string[];exceptions:string[]}>({taskFacts:[],exceptions:[]});
  const selectionDirections=trainingDirectionsFromTaskFacts(selectionConditions.taskFacts);
  const declaredDirections=runContext?.workflowVersionId===currentVersion?runContext.inputContract?.fields.find(field=>field.key==='creative_direction'&&field.kind==='choice')?.options?.filter((option):option is TrainingCreativeDirection=>TRAINING_CREATIVE_DIRECTIONS.includes(option as TrainingCreativeDirection))||[]:[];
  const priorityIsValid = /^\d{1,3}$/.test(selectionPriority) && Number(selectionPriority) <= 100;
  const [pending, setPending] = useState<LocalDraft[]>([]);
  const [failed, setFailed] = useState<LocalDraft[]>([]);
  const [sessionKey] = useState(() => crypto.randomUUID());
  const [successorSessionKey] = useState(() => crypto.randomUUID());
  const [decisionKey, setDecisionKey] = useState(() => crypto.randomUUID());
  const [questions, setQuestions] = useState<QuestionsPage | null>(null);
  const questionScope=useRef('');questionScope.current=`${ownerId}:${slug}:${currentVersion}`;
  const [questionsBusy, setQuestionsBusy] = useState(false);
  const [questionsError, setQuestionsError] = useState('');
  const [questionIds, setQuestionIds] = useState<string[]>([]);
  const [rawAnswer, setRawAnswer] = useState('');
  const [answeringQuestionId,setAnsweringQuestionId]=useState<string|null>(null);
  const questionDrafts=useRef(new Map<string,string>());
  const answerDraftScope=useRef('');
  useEffect(()=>{if(answeringQuestionId)document.getElementById(`question-answer-${answeringQuestionId}`)?.focus();},[answeringQuestionId]);
  function openQuestionAnswer(id:string){
    if(busy||questionsBusy||questionAnswer||pendingAnswerLinks)return;
    if(answeringQuestionId)questionDrafts.current.set(`${answerDraftScope.current}:${answeringQuestionId}`,rawAnswer);
    if(answeringQuestionId===id){setAnsweringQuestionId(null);setQuestionIds([]);setRawAnswer('');return;}
    setAnsweringQuestionId(id);setQuestionIds([id]);setRawAnswer(questionDrafts.current.get(`${questionScope.current}:${id}`)||'');
  }
  function includeQuestion(id:string,checked:boolean){
    const row=questions?.items.find(q=>q.id===id);
    const base=questionAnswer?.questions[0]||questions?.items.find(q=>q.id===answeringQuestionId);
    if(row&&base&&(row.property!==base.property||row.stage!==base.stage||row.questionVersionId!==base.questionVersionId)){setQuestionsError('Choose related questions about the same topic and stage.');return;}
    if(checked&&!answeringQuestionId){openQuestionAnswer(id);return;}
    if(id===answeringQuestionId&&!checked)return;
    const ids=checked?[...new Set([...questionIds,id])]:questionIds.filter(value=>value!==id);
    setQuestionIds(ids);
    if(questionAnswer)setQuestionAnswer({...questionAnswer,questions:questions!.items.filter(q=>ids.includes(q.id))});
  }

  const [questionAnswer, setQuestionAnswer] = useState<QuestionAnswer | null>(null);
  const [linkRecordId, setLinkRecordId] = useState('');
  const [pendingAnswerLinks, setPendingAnswerLinks] = useState<{ answer: QuestionAnswer; sessionId: string; recordId: string; recordDigest: string } | null>(null);
  useEffect(()=>{
    const next=questionScope.current;
    if(answerDraftScope.current===next)return;
    if(answeringQuestionId)questionDrafts.current.set(`${answerDraftScope.current}:${answeringQuestionId}`,rawAnswer);
    answerDraftScope.current=next;setAnsweringQuestionId(null);setQuestionIds([]);setRawAnswer('');
    if(!pendingAnswerLinks)setQuestionAnswer(null);
    // A version transition resets the open card, not the previous version's local wording.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[ownerId,slug,currentVersion,installationId]);
  const [demoText, setDemoText] = useState('');
  const [directDraftRetry,setDirectDraftRetry]=useState<{fingerprint:string;sessionId:string;versionId:string;sourceId:string;timeMs:number;rawAnnotation:string;request:FeedbackDraftRequest}|null>(null);
  // A canonical note is immutable input, not an unfinished editor draft.
  const canonicalDirectFeedback=annotationTarget?.kind==='feedback'&&queuedAuthorized&&!versionChanged
    &&queuedFeedback?.annotation.annotationId===annotationTarget.annotationId
    &&queuedFeedback.annotation.annotationDigest===annotationTarget.annotationDigest
    &&session===annotationTarget.sessionId&&queuedFeedback.annotation.expectedActiveVersionId===currentVersion
    &&queuedFeedback.annotation.sourceId===selected?.sourceId?queuedFeedback:null;
  const directFeedbackRaw=annotationTarget?.kind==='feedback'?canonicalDirectFeedback?.annotation.rawAnnotation||'':demoText;
  const directFeedbackText=annotationTarget?.kind==='feedback'?canonicalDirectFeedback?.feedback||'':directNote;
  const directScopeReviewIsCurrent=!!directScopeReview&&directScopeReview.agentKey===`${ownerId}:${slug}`&&directScopeReview.sessionId===session&&directScopeReview.versionId===currentVersion&&directScopeReview.sourceId===selected?.sourceId&&directScopeReview.timeMs===time&&directScopeReview.rawAnnotation===directFeedbackRaw&&!versionChanged;
  const directDraftRetryIsCurrent=!!directDraftRetry&&directDraftRetry.sessionId===session&&directDraftRetry.versionId===currentVersion
    &&directDraftRetry.sourceId===selected?.sourceId&&directDraftRetry.timeMs===time&&directDraftRetry.rawAnnotation===directFeedbackRaw;
  const [demoAnnotation, setDemoAnnotation] = useState<{ value: DemoAnnotation; previewIdentity: string } | null>(null);
  const pendingDemoSave = useRef<{ fingerprint: string; key: string } | null>(null);
  const [pendingDemoLink, setPendingDemoLink] = useState<{ annotation: DemoAnnotation; sessionId: string; recordId: string; recordDigest: string } | null>(null);
  const [recordingConsent,setRecordingConsent] = useState(false);
  const [agentAnalysisConsent,setAgentAnalysisConsent] = useState(false);
  const [agentCapability,setAgentCapability] = useState<RecordingAgentCapability|'auto'>('auto');
  const [agentProposal,setAgentProposal] = useState<RecordingAgentProposal|null>(null);
  const [pendingSavedAgentProposal,setPendingSavedAgentProposal]=useState<{sessionId:string;proposal:RecordingAgentProposal}|null>(null);
  const [agentChangeConfirmed,setAgentChangeConfirmed] = useState(false);
  const [agentChange,setAgentChange] = useState<{requestId:string;status:string;sourceLinkRecorded?:boolean;warning?:string}|null>(null);
  const [method,setMethod] = useState<{id:string;slug:string;name:string;content:string;contentDigest:string;status:string;scope:string;model:string|null}|null>(null);
  const [recordingSupported,setRecordingSupported] = useState(false);
  const [separateIntake,setSeparateIntake] = useState(false);
  const [toolFramesSupported,setToolFramesSupported]=useState(false);
  useEffect(()=>{setRecordingSupported(bridge()?.trainingRecordingContractVersion==='1');setToolFramesSupported(bridge()?.trainingToolFrameContractVersion==='1');setSeparateIntake(bridge()?.trainingIntakeScopeContractVersion==='1');},[]);
  const [recording,setRecording] = useState<{excerptId:string;excerptDigest:string;excerpt:RecordingExcerpt;frames:RecordingFrame[];suggestion:RecordingSuggestion|null;purpose?:'taste'|'agent';frameRecipeDigest?:string;capability?:RecordingAgentCapability}|null>(null);
  const [pendingRecordingLink,setPendingRecordingLink] = useState<{body:Record<string,unknown>;sessionId:string;key:string}|null>(null);
  useEffect(()=>{setRecording(null);setRecordingConsent(false);},[selected?.sourceId,session,currentVersion]);
  useEffect(()=>{setAgentProposal(null);setAgentChangeConfirmed(false);setAgentAnalysisConsent(false);setAgentChange(null);setMethod(null);},[selected?.sourceId,session,currentVersion]);
  useEffect(()=>{if(!pendingSavedAgentProposal)return;
    if(pendingSavedAgentProposal.sessionId===session&&pendingSavedAgentProposal.proposal.binding.targetVersionId===currentVersion&&decisionSelection?.id===pendingSavedAgentProposal.proposal.suggestionId&&decisionSelection.digest===pendingSavedAgentProposal.proposal.suggestionDigest){setAgentProposal(pendingSavedAgentProposal.proposal);setPendingSavedAgentProposal(null);}
  },[pendingSavedAgentProposal,session,currentVersion,decisionSelection]);
  const [draftConsent, setDraftConsent] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [suggested, setSuggested] = useState<{ value: TeachingSuggestion; snapshot: string } | null>(null);
  const [suggestionNote, setSuggestionNote] = useState('');
  const appliedSuggestion = useRef<TeachingSuggestion | null>(null);
  const previewIdentity = useMemo(() => crypto.randomUUID(), [preview]);
  const draftSnapshot = JSON.stringify({ selectionConditions, session, sessionVersion, currentVersion, versionChanged, token: selected?.token, sourceId: selected?.sourceId,
    time, previewIdentity, property, stages, relation, chosen, why, process, behavior, answer: questionAnswer, demoText, demoAnnotation, agentCapability });
  const latestDraft = useRef(draftSnapshot); latestDraft.current = draftSnapshot;
  useEffect(() => { setDraftConsent(false); }, [preview?.image, selected?.sourceId, time, questionAnswer, demoText, demoAnnotation, session, currentVersion]);
  const previewIsCurrent = useMemo(() => previewMatches(preview, selected?.token, time), [preview, selected, time]);
  const demoAnnotationIsCurrent = Boolean(demoAnnotation && demoAnnotation.previewIdentity === previewIdentity && previewIsCurrent
    && demoAnnotation.value.sourceId === selected?.sourceId && demoAnnotation.value.sourceSha256 === selected?.metadata.sha256
    && demoAnnotation.value.timeMs === time && demoAnnotation.value.expectedActiveVersionId === currentVersion
    && demoAnnotation.value.rawAnnotation === demoText);
  const acceptedEvidenceCount = useMemo(() => sources.reduce((count, source) => count + source.decisions.filter((decision) => decision.state === 'accepted').length, 0), [sources]);
  const coverageIsCurrent = Boolean(isManagerTrainingCoverage(managerCoverage, sessionVersion)
    && managerCoverage
    && managerCoverage.listedSessionAcceptedRecordCount === acceptedEvidenceCount
    && managerCoverage.acceptedLocalRecordCount >= managerCoverage.listedSessionAcceptedRecordCount,
  );
  const coverageCanClaimReady = Boolean(
    coverageIsCurrent
    && managerCoverage?.readiness === 'ready'
    && managerCoverage.classified
    && (managerCoverage.contractVersion === 'manager-training-coverage.v2'
      || (managerCoverage.uncoveredPairs.length === 0
        && managerCoverage.acceptedPairs.every((pair) => managerCoverage.coveredPairs.some((covered) => coveragePairKey(covered) === coveragePairKey(pair))))),
  );
  const coverageNeedsUpdate = Boolean(coverageIsCurrent && managerCoverage?.readiness === 'agent_update_required' && managerCoverage.reason);
  const requirementsAreCurrent = isManagerTrainingRequirements(managerTrainingRequirements, sessionVersion || currentVersion);
  const continuity = trainingContinuityStatus(activeTraining?.adoption, activeTraining?.requirements || null, currentVersion);
  const carryCoversSession = trainingCarryCoversSession(activeTraining?.adoption, activeTraining?.requirements || null, currentVersion, sessionVersion);
  const eligiblePredecessor = activeTraining?.predecessor;
  const canStartPrivateSuccessor = continuity.state === 'no_reference_carry' && !!eligiblePredecessor
    && eligiblePredecessor.sessionId === session && eligiblePredecessor.baseVersionId === sessionVersion;
  const activeVersionTrainingIsReady = versionChanged && continuity.state === 'carried';
  const trainingIsReady = Boolean(!versionChanged && requirementsAreCurrent && managerTrainingRequirements
    && (managerTrainingRequirements.readiness === 'reference_training_ready' || managerTrainingRequirements.readiness === 'not_applicable'));
  const trainingNeedsCoach = Boolean(!versionChanged && requirementsAreCurrent && managerTrainingRequirements?.readiness === 'coach_reference_training_required');
  // Progressive disclosure must never hide a warning that training is ineffective
  // or a preserved operation still needs the owner. These use the original facts.
  const preferenceUnavailable = !!installationId && (homeCheck !== 'complete' || versionChanged);
  const readinessCheckComplete=homeCheck==='complete'&&!evidenceLoading&&!evidenceError;
  const readinessNeedsAttention=Boolean(trainingNeedsCoach||coverageNeedsUpdate
    ||(readinessCheckComplete&&((currentVersion&&!requirementsAreCurrent&&!activeVersionTrainingIsReady)
      ||((acceptedEvidenceCount>0||(managerCoverage?.acceptedLocalRecordCount||0)>0)&&!coverageCanClaimReady&&!coverageNeedsUpdate))));
  const preservedWorkCount=failed.length+pending.length+Number(!!pendingAnswerLinks)+Number(!!pendingDemoLink)+Number(!!pendingRecordingLink);
  const trainingNeedsAttention=readinessNeedsAttention||homeCheck==='unavailable'||homeCheck==='stale'||preservedWorkCount>0;

  async function call(operation: string, args: unknown) {
    if(installationId&&['scope','create'].includes(operation)){
      const values=args as {sessionId?:string;key?:string;expectedVersionId?:string};
      const write=operation==='create';
      const query=new URLSearchParams({installationId,...(!write&&values.sessionId?{sessionId:values.sessionId}:{})});
      const response=await fetch(`/api/agent-training/installation-preferences?${query}`,{method:write?'POST':'GET',cache:'no-store',
        ...(write?{headers:{'Content-Type':'application/json','Idempotency-Key':values.key||''},body:JSON.stringify({expectedVersionId:values.expectedVersionId})}:{})}).catch(()=>null);
      const result=await response?.json().catch(()=>null);
      const scoped = result?.scope, version = scoped?.agent?.currentVersionId, active = scoped?.session;
      if (!response?.ok || result?.ok !== true || scoped?.installationId !== installationId || scoped?.agent?.slug !== slug
        || !UUID.test(version || '') || (currentVersion && currentVersion !== version)
        || (active && (!UUID.test(active.sessionId || '') || active.terminal !== false || active.baseVersionId !== version))
        || (values.sessionId && active?.sessionId !== values.sessionId)
        || (write && (!active || result.sessionId !== active.sessionId || values.expectedVersionId !== version))) {
        // A later successful read must not restore a prior confirmation.
        setReviewed(null);
        setAcceptConfirmed(false);
        setHomeCheck('unavailable');
        throw new TrainingError('installation_preference_unavailable','This installed agent is unavailable for private preferences. Reopen the current version from Work.');
      }
      return result as Result;
    }
    const result = await resolveBridge().trainingLocal(operation, args);
    if (installationId && result?.ok !== true) {
      const reason = result?.reason || 'training_unavailable';
      throw new TrainingError(reason, reason === 'training_source_mutated'
        ? 'The original example changed. Reopen the saved file to verify the exact frame.'
        : 'Tukido couldn’t confirm this step. Review your private preferences before continuing.');
    }
    if (!result.ok) throw new TrainingError(result.reason || 'training_unavailable', result.reason==='recording_annotation_too_large'?'These saved notes exceed the existing annotation limit. Shorten or split the moment deliberately; all original notes remain in your recording.':result.reason || 'Training is unavailable. Your draft is preserved.',
      operation==='selectRecording'&&result.reason==='duplicate_source'&&typeof result.sourceId==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(result.sourceId)?result.sourceId:null);
    return result;
  }

  async function work(label: string, fn: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(label); setError('');
    if (installationId) setSuggestionNote('');
    try { await fn(); }
    catch (caught) {
      if (installationId && !(caught instanceof TrainingError)) {
        setError('Tukido couldn’t confirm this step. Review the saved status before continuing.');
      } else if (!(caught instanceof TrainingError && caught.reason === 'selection_cancelled')) setError(caught instanceof Error ? caught.message : 'Training is unavailable.');
    } finally { busyRef.current = false; setBusy(''); }
  }

  function rememberList(result: Result) {
    const next = result.sources || [];
    setSources(next);
    setSelected((prior) => prior ? next.find((source) => source.sourceId === prior.sourceId) || null : null);
    setFailed(result.failedDrafts || []);
    setPending(result.pendingDecisions || []);
    setManagerCoverage(result.managerCoverage || null);
    setManagerTrainingRequirements(result.managerTrainingRequirements || null);
  }

  async function load(id: string) {
    ++evidenceRead.current;
    try {
      const result = await call('list', { sessionId: id });
      if (installationId && (result.ok !== true || !Array.isArray(result.sources)
        || result.sources.some(source => !Array.isArray(source?.decisions))
        || (result.managerCoverage && !isManagerTrainingCoverage(result.managerCoverage, observedVersion.current)))) {
        throw new TrainingError('installation_preference_unavailable');
      }
      rememberList(result);
      return result;
    } catch (error) {
      if (!installationId) throw error;
      setHomeCheck('unavailable');
      setSuggestionNote('');
      setReviewed(null);
      if (error instanceof TrainingError && ['training_desktop_required','training_desktop_update_required'].includes(error.reason)) throw error;
      throw new TrainingError('installation_preference_unavailable', 'Tukido couldn’t check your saved preferences.');
    }
  }

  async function loadQuestions(cursor: QuestionsPage['nextCursor'] = null) {
    const scope=questionScope.current;
    setQuestionsBusy(true); setQuestionsError('');
    try {
      const query = new URLSearchParams({ slug, limit: '20', ...(cursor ? { afterCreatedAt: cursor.createdAt, afterId: cursor.id } : {}) });
      const response = await fetch(`/api/agent-training/questions?${query}`, { cache: 'no-store' });
      const page: unknown = await response.json();
      if(scope!==questionScope.current)return;
      if (!response.ok || !questionsPage(page)) throw new Error('Recorded questions are unavailable. This does not mean no questions were asked.');
      if (cursor && questions && (page.agentFamilyId !== questions.agentFamilyId || page.activeVersionId !== questions.activeVersionId)) throw new Error('The agent changed while loading questions. Refresh recorded questions before continuing.');
      setQuestions({ ...page, items: cursor && questions ? [...new Map([...questions.items, ...page.items].map(q => [q.id, q])).values()] : page.items });
    } catch (caught) { if(scope===questionScope.current)setQuestionsError(caught instanceof Error ? caught.message : 'Recorded questions are unavailable.'); }
    finally { if(scope===questionScope.current)setQuestionsBusy(false); }
  }

  useEffect(()=>{setQuestions(null);setQuestionsOpen(false);if(ownerId&&currentVersion&&!installationId)void loadQuestions();},[ownerId,slug,currentVersion,installationId]);

  function prepareQuestionAnswer() {
    const selectedQuestions = questions?.items.filter(q => questionIds.includes(q.id)) || [];
    if (!selectedQuestions.length || !rawAnswer.trim() || !questions?.activeVersionId) return;
    if (new Set(selectedQuestions.map(q => `${q.questionVersionId}:${q.stage}:${q.property}`)).size !== 1) { setQuestionsError('Choose related questions about the same topic and stage.'); return; }
    if (currentVersion !== questions.activeVersionId || (session && sessionVersion !== currentVersion)) { setQuestionsError('Start or select a training session for the active version, then prepare this answer.'); return; }
    setQuestionAnswer({ questions: selectedQuestions, rawAnswer, expectedActiveVersionId: questions.activeVersionId });
    setSelected(null); setPreview(null); setReviewed(null); setLinkRecordId('');
    setProperty(selectedQuestions[0].property); setStages(normalizeTrainingStages(selectedQuestions.map(q => q.stage))); setRelation('accepted');
    setChosen(''); setWhy(''); setProcess(''); setBehavior(''); setCopiedTeachingWording(false); setSuggested(null); appliedSuggestion.current = null;
    setDraftConsent(false); setSuggestionNote('Next, choose an example for your answer, or link a lesson you have already saved.');
    setDemoText(''); setDemoAnnotation(null);
    setDecisionKey(crypto.randomUUID()); setQuestionsError('');
  }

  function cancelQuestionAnswer(){
    if(!questionAnswer||busy||suggesting||pendingAnswerLinks)return;
    if(answeringQuestionId)questionDrafts.current.set(`${answerDraftScope.current}:${answeringQuestionId}`,rawAnswer);
    setQuestionAnswer(null);setAnsweringQuestionId(null);setQuestionIds([]);setRawAnswer('');setSelected(null);setPreview(null);setReviewed(null);setSuggested(null);appliedSuggestion.current=null;
    setChosen('');setWhy('');setProcess('');setBehavior('');setDraftConsent(false);setLinkRecordId('');setSuggestionNote('');
    window.requestAnimationFrame?.(()=>document.getElementById(`answer-question-${answeringQuestionId}`)?.focus());
  }

  async function linkAnswers(pending: NonNullable<typeof pendingAnswerLinks>) {
    let remaining = pending.answer.questions;
    setPendingAnswerLinks(pending);
    for (const q of pending.answer.questions) {
      const body = { questionReceiptId: q.id, questionReceiptDigest: q.receiptDigest, recordId: pending.recordId,
        expectedRecordDigest: pending.recordDigest, rawAnswer: pending.answer.rawAnswer, expectedActiveVersionId: pending.answer.expectedActiveVersionId };
      const response = await fetch(`/api/agent-training/questions?sessionId=${encodeURIComponent(pending.sessionId)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': `question-answer:${q.id}:${pending.recordId}` }, body: JSON.stringify(body), cache: 'no-store' });
      const result = await response.json();
      if (!response.ok || !answerReceipt(result, body)) throw new TrainingError('question_answer_link_unavailable', 'The evidence draft is preserved, but its answer link could not be verified. Retry linking; do not create the draft again.');
      remaining = remaining.slice(1);
      setPendingAnswerLinks(remaining.length ? { ...pending, answer: { ...pending.answer, questions: remaining } } : null);
    }
    for(const q of pending.answer.questions)questionDrafts.current.delete(`${ownerId}:${slug}:${pending.answer.expectedActiveVersionId}:${q.id}`);
    setQuestionAnswer(null); setRawAnswer(''); setQuestionIds([]); setAnsweringQuestionId(null); setSuggestionNote(note=>[note,'Prepared — review and accept the evidence draft separately.'].filter(Boolean).join(' '));await loadQuestions();
  }

  async function linkExistingTeaching() {
    if (!questionAnswer || !linkRecordId || !session || sessionVersion !== questionAnswer.expectedActiveVersionId) return;
    const record = sources.flatMap(source => source.decisions).find(d => d.recordId === linkRecordId && ['draft', 'accepted'].includes(d.state));
    if (!record) return;
    await work('Linking the answer to the existing teaching', () => linkAnswers({ answer: questionAnswer, sessionId: session, recordId: record.recordId, recordDigest: record.recordDigest }));
  }

  function acceptedCount(result: Result) {
    return (result.sources || []).reduce((count, source) => count + source.decisions.filter((decision) => decision.state === 'accepted').length, 0);
  }

  function rememberScope(scope: Scope) {
    observedVersion.current=scope.agent.currentVersionId;
    setAgentName(scope.agent.name || slug); setCurrentVersion(scope.agent.currentVersionId);
    if (scope.session) setSessionVersion(scope.session.baseVersionId);
  }

  async function requireCurrentScope(id = session) {
    intakeReadEpoch.current++;
    const result = await call('scope', { slug, ...(id ? { sessionId: id } : {}) });
    if (!result.scope?.agent.currentVersionId) throw new TrainingError('no_immutable_version', 'Activate an immutable agent version before adding training evidence.');
    rememberScope(result.scope);
    if (id) {
      if (!result.scope.session || result.scope.session.sessionId !== id || result.scope.session.terminal) throw new TrainingError('training_session_unavailable', 'This training session is no longer open. Start a new session.');
      if (result.scope.session.baseVersionId !== result.scope.agent.currentVersionId) {
        setVersionChanged(true);
        throw new TrainingError('training_version_changed', 'The active agent version changed. Start a new training session so evidence is not attached to an older version.');
      }
    }
    setVersionChanged(false);
    return result.scope;
  }

  useEffect(() => {
    let live = true;
    const intakeEpoch=intakeReadEpoch.current;
    const authorityEpoch=trainingAuthorityEpoch.current;
    const isolated=!installationId&&bridge()?.trainingIntakeScopeContractVersion==='1';
    const currentHome=()=>live&&authorityEpoch===trainingAuthorityEpoch.current&&(!isolated||intakeReadEpoch.current===intakeEpoch);
    async function loadSavedEvidence(id: string, activeVersionId: string, predecessor: TrainingSuccessorProjection['eligiblePredecessor']) {
      const read = ++evidenceRead.current;
      const authorityEpoch = trainingAuthorityEpoch.current;
      const current = () => live && authorityEpoch === trainingAuthorityEpoch.current;
      setEvidenceLoading(true);
      setEvidenceError('');
      try {
        const [active, previous] = await Promise.allSettled([
          call('list', { sessionId: id }).then(result => {
            if (current() && read === evidenceRead.current) rememberList(result);
          }),
          predecessor ? (async () => {
            const scoped = await call('scope', { slug, sessionId: predecessor.sessionId });
            if (!current()) return;
            if (scoped.scope?.session?.sessionId !== predecessor.sessionId
              || scoped.scope.session.baseVersionId !== predecessor.baseVersionId
              || scoped.scope.agent.currentVersionId !== activeVersionId) throw new TrainingError('training_successor_projection_unavailable');
            const prior = await call('list', { sessionId: predecessor.sessionId });
            if (!current()) return;
            if (acceptedCount(prior) !== predecessor.acceptedLocalRecordCount) throw new TrainingError('training_successor_projection_unavailable');
            setVersionTransition({ fromVersion: predecessor.baseVersionId, sources: prior.sources || [] });
          })() : Promise.resolve(),
        ]);
        if (active.status === 'rejected' && read === evidenceRead.current) throw active.reason;
        if (previous.status === 'rejected') throw previous.reason;
      } catch (caught) {
        if (current()) setEvidenceError(caught instanceof Error ? caught.message : 'Saved training evidence could not load.');
      } finally {
        if (live) setEvidenceLoading(false);
      }
    }

    async function checkTrainingHome() {
      if(installationId){
        const result=await call('scope',{slug,...(session?{sessionId:session}:{})});
        if(!live||!result.scope)return;
        rememberScope(result.scope);
        if(result.scope.session){setSession(result.scope.session.sessionId);await load(result.scope.session.sessionId);}
        return;
      }
      const authorityEpoch=trainingAuthorityEpoch.current;
      const result = await call('home', { slug });
      if (!currentHome()) return;
      if(!result.home)throw new TrainingError('training_unavailable');
      const home = result.home;
      if(observedVersion.current&&home.agent.currentVersionId!==observedVersion.current)
        throw new TrainingError('training_version_changed');
      setRecentSessions(home.recentSessions);
      if (!isTrainingSuccessorProjection(home.successorProjection, home.agent.currentVersionId)) {
        throw new TrainingError('training_successor_projection_unavailable', 'Update Tukido Desktop before training. The version-transition evidence projection could not be verified.');
      }
      const projection = home.successorProjection;
      if (projection.activeVersionId) {
        if (!isManagerTrainingRequirements(home.managerTrainingRequirements, projection.activeVersionId)) {
          throw new TrainingError('manager_training_requirements_unavailable', 'Tukido cannot verify the active version’s required visual-reference training coverage. Reload after the backend and Dashboard are updated.');
        }
        setManagerTrainingRequirements(home.managerTrainingRequirements);
        if(authorityEpoch===trainingAuthorityEpoch.current)
          setActiveTraining({requirements:home.managerTrainingRequirements!,adoption:home.successorAdoption,predecessor:projection.eligiblePredecessor});
      } else {setManagerTrainingRequirements(null);setActiveTraining(null);}
      setAgentName(home.agent.name || slug); setCurrentVersion(projection.activeVersionId);
      const predecessor = projection.eligiblePredecessor;
      const open = home.recentSessions.filter((item) => item.sourceMode === 'raw_input' && !item.terminal);
      const active = projection.activeVersionId && open.find(item => item.agent.baseVersionId === projection.activeVersionId
        && (!predecessor || item.parentSessionId === predecessor.sessionId));
      if (active && projection.activeVersionId) {
        setSession(active.sessionId);
        setSessionVersion(projection.activeVersionId);
        setVersionChanged(false);
        void loadSavedEvidence(active.sessionId, projection.activeVersionId, predecessor);
      } else if (predecessor) {
        const scoped = await call('scope', { slug, sessionId: predecessor.sessionId });
        if (!currentHome()) return;
        if (!scoped.scope?.session || scoped.scope.session.sessionId !== predecessor.sessionId
          || scoped.scope.session.baseVersionId !== predecessor.baseVersionId
          || scoped.scope.agent.currentVersionId !== projection.activeVersionId) throw new TrainingError('training_successor_projection_unavailable');
        const prior = await call('list', { sessionId: predecessor.sessionId });
        if (!currentHome()) return;
        if (acceptedCount(prior) !== predecessor.acceptedLocalRecordCount) throw new TrainingError('training_successor_projection_unavailable');
        setSession(predecessor.sessionId); rememberScope(scoped.scope); rememberList(prior); setVersionChanged(true);
      }
    }
    setHomeCheck('pending');
    async function runHomeCheck(){
      try{
        await checkTrainingHome();
        if(live)setHomeCheck(currentHome()?'complete':'idle');
      }catch(caught){
        if(live)setHomeCheck(!currentHome()?'idle':caught instanceof TrainingError&&caught.reason==='training_version_changed'?'stale':'unavailable');
        if(!isolated&&currentHome())throw caught;
      }
    }
    const target=annotationTarget;
    if(target?.kind==='feedback'){
      setQueuedFeedback(null);setQueuedAuthorized(false);setDirectSource(false);setPreview(null);
      void work('Opening your saved feedback',async()=>{
        const scoped=await requireCurrentScope(target.sessionId);if(!live)return;
        const version=scoped.agent.currentVersionId!;
        const q=new URLSearchParams({operation:'annotation',sessionId:target.sessionId,expectedActiveVersionId:version,annotationId:target.annotationId,annotationDigest:target.annotationDigest});
        const response=await fetch(`/api/agent-training/teaching-suggestion?${q}`,{cache:'no-store'}),value=await response.json();if(!live)return;
        if(!response.ok||!value.ok||value.annotationId!==target.annotationId||value.annotationDigest!==target.annotationDigest||value.annotation?.targetVersionId!==version)throw Error('This saved feedback is unavailable for this agent version. Refresh Coach.');
        setQueuedAuthorized(true);setSession(target.sessionId);setSessionVersion(version);
        const saved=await load(target.sessionId);if(!live)return;
        const source=saved.sources?.find(source=>source.sourceId===value.annotation.sourceId&&source.metadata.sha256===value.annotation.sourceSha256);
        if(!source)throw Error('Open this saved example on the computer where you created it. Your feedback is still saved.');
        const note=await readSavedFeedback(value,{...target,versionId:version},source.metadata);if(!live)return;
        setQueuedFeedback(note);
        if(runDirty||recordingDirty||recordingDraftBlocked())throw Error('Finish or discard your current note before opening saved feedback.');
        if(!source.token)throw Error('Open this saved example on the computer where you created it. Your feedback is still saved.');
        if(!chooseSource(source,false,true))return;
        const frame=await call('preview',{token:source.token,timeMs:note.annotation.timeMs});if(!live)return;
        if(typeof frame.image!=='string'||await teachingDigest(teachingFrame(frame.image))!==note.annotation.frameSha256)throw Error('The exact saved frame could not be verified. Your note is preserved.');
        const scope=`${ownerId}:${target.sessionId}:${version}`,progress=extractionProgressFor(window.localStorage,scope,note.fingerprint);
        if(progress.annotation&&(progress.annotation.annotationId!==note.annotation.annotationId||progress.annotation.annotationDigest!==note.annotation.annotationDigest))throw Error('This saved note has conflicting recovery state.');
        progress.annotation=note.annotation;checkpointExtraction(window.localStorage,scope,progress);extractionProgress.current.set(note.fingerprint,progress);
        if(progress.suggestionStarted&&!progress.suggestion&&!progress.record&&!progress.linked)setDirectDraftRetry({fingerprint:note.fingerprint,sessionId:target.sessionId,versionId:version,sourceId:source.sourceId,timeMs:note.annotation.timeMs,rawAnnotation:note.annotation.rawAnnotation,request:retryFeedbackDraft(progress,note.fingerprint)});else setDirectDraftRetry(null);
        setQueuedFeedback(note);setRunSource(null);setActiveRecordingId(null);setDirectSource(true);setTime(note.annotation.timeMs);setPreview({token:source.token,timeMs:note.annotation.timeMs,image:frame.image});setHomeCheck('complete');
      });return()=>{live=false;};
    }
    if(target&&(target.kind==='image'||target.kind==='recording'&&target.sessionId&&target.sourceId)){
      const sessionId=target.sessionId!;
      void work('Opening your saved example',async()=>{
        const scope=await requireCurrentScope(sessionId);if(!live)return;
        setSession(sessionId);setSessionVersion(scope.agent.currentVersionId!);
        const cached=session===sessionId&&sessionVersion===scope.agent.currentVersionId?sources.find(source=>source.sourceId===target.sourceId&&!!source.token):undefined;
        const saved=cached?null:await load(sessionId);if(!live)return;
        const source=cached||saved?.sources?.find(source=>source.sourceId===target.sourceId&&!!source.token);
        if(!source?.token)throw Error('This saved example is unavailable on this computer. Your teaching is preserved.');
        const same=selected?.sourceId===source.sourceId;
        if(!same&&!chooseSource(source,false,target.kind==='recording'))return;
        if(target.kind==='recording'){
          recordingSources.current.set(`${sessionId}:${scope.agent.currentVersionId}:${target.recordingId}`,{sourceId:source.sourceId,token:source.token,version:scope.agent.currentVersionId!,sessionId});
          setActiveRecordingId(target.recordingId);setAutomaticReview(target.analyze?{recordingId:target.recordingId,phase:'queued'}:null);
        }else{
          if(same&&copiedTeachingWording){setDirectSource(false);setHomeCheck('complete');return;}
          if(same&&preview){setDirectSource(!questionAnswer&&!target.details);setHomeCheck('complete');return;}
          setDirectSource(!questionAnswer&&!target.details);const frame=await call('preview',{token:source.token,timeMs:0});if(!live)return;
          if(!frame.image)throw Error('The saved example could not be opened.');
          setPreview({token:source.token,timeMs:0,image:frame.image});
        }
        setHomeCheck('complete');
      });
      return()=>{live=false;};
    }
    if(isolated){
      // Current-session editing/applying must not await optional historical
      // evidence discovery. This read has no carry or admission side effects.
      void call('scope',{slug}).then(result=>{
        if(!currentHome()||!result.scope)return;
        const scope=result.scope;rememberScope(scope);
        if(scope.session&&!scope.session.terminal&&scope.session.baseVersionId===scope.agent.currentVersionId){
          setSession(scope.session.sessionId);setSessionVersion(scope.session.baseVersionId);setVersionChanged(false);
        }
      }).catch(()=>{});
      void runHomeCheck();
    }else void work('Checking agent training',runHomeCheck);
    return () => { live = false; };
    // The slug is the route identity. A new slug remounts the authoritative scope.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug,installationId,trainingStatusRefresh,JSON.stringify(annotationTarget)]);

  const previousAnnotation=useRef(annotationTarget);
  useEffect(()=>{
    if(annotationTarget?.kind==='result'){setRunSource(annotationTarget.runId||null);setActiveRecordingId(null);setDirectSource(false);}
    else if(annotationTarget?.kind==='recording'){setRunSource(null);setActiveRecordingId(annotationTarget.recordingId);setDirectSource(false);}
    else if(!annotationTarget&&previousAnnotation.current){setQueuedFeedback(null);setRunSource(null);setActiveRecordingId(null);setDirectSource(false);setRunFeedbackRequest(null);}
    previousAnnotation.current=annotationTarget;
  },[JSON.stringify(annotationTarget)]);
  useEffect(() => { if (reviewed) reviewHeadingRef.current?.focus(); }, [reviewed]);
  useEffect(()=>{if(!installationId&&view==='teach')document.getElementById(questionAnswer&&selected?'recording-analysis':directSource?'recording-analysis':'training-demonstration')?.scrollIntoView?.({block:'nearest',behavior:'smooth'});},[view,installationId,directSource,selected?.sourceId,!!questionAnswer]);

  async function startPrivateTraining(openChat=true,onOpened?:()=>void){
    if(session||installationId||versionChanged)return;
    await work('Opening private Training',async()=>{
      const before=await requireCurrentScope('');
      const isolated=bridge()?.trainingIntakeScopeContractVersion==='1';
      const version=isolated&&currentVersion===null?before.agent.currentVersionId:currentVersion;
      if(!version||before.agent.currentVersionId!==version)throw new TrainingError('training_version_changed');
      const open=isolated&&before.session?.baseVersionId===version&&!before.session.terminal?before.session.sessionId:null;
      const id=open||(await call('create',{slug,key:sessionKey})).sessionId;
      if(!id)throw new TrainingError('training_session_unavailable');
      const after=await requireCurrentScope(id);
      if(after.agent.currentVersionId!==version||after.session?.baseVersionId!==version)throw new TrainingError('training_version_changed');
      setSession(id);rememberScope(after);
      if(!isolated)await load(id);
      if(openChat)focusChat();
      onOpened?.();
    });
  }

  function openPublicVersionReview(){
    if(!hasLocalCoaching||busy||versionChanged||installationId)return;
    if(session)setPublicationReviewOpen(true);
    else void startPrivateTraining(false,()=>setPublicationReviewOpen(true));
  }

  const chatOpenedAutomatically=useRef(false);
  useEffect(()=>{if(initialChat&&!chatOpenedAutomatically.current&&currentVersion&&!session&&!busy&&!versionChanged&&!installationId){chatOpenedAutomatically.current=true;void startPrivateTraining();}},[initialChat,currentVersion,session,busy,versionChanged,installationId]);

  function recordingDraftBlocked(){return !!(runFeedbackRequest||directVoiceDirty||questionAnswer||recording||pendingRecordingLink||pendingDemoLink||suggesting||[demoText,chosen,why,process,behavior].some(value=>value.trim()));}
  async function registeredRecordingSource(recordingId:string,version:string){
    if(bridge()?.trainingRecordingLibraryContractVersion!=='1'||!ownerId)throw new TrainingError('training_desktop_update_required');
    let id=session;
    if(!id){const before=await requireCurrentScope('');const created=await call('create',{slug,key:sessionKey});if(!created.sessionId)throw new TrainingError('training_session_unavailable');id=created.sessionId;setSession(id);const after=await requireCurrentScope(id);if(after.agent.currentVersionId!==before.agent.currentVersionId)throw new TrainingError('training_version_changed');}
    await requireCurrentScope(id);
    const key=`${id}:${version}:${recordingId}`;let registered=recordingSources.current.get(key);
    if(registered&&selected?.sourceId===registered.sourceId&&selected.token===registered.token
      &&selected.metadata.mediaType==='video/mp4')return {id,source:selected};
    let refreshed:Result|undefined;
    if(!registered){
      try{
        const result=await call('selectRecording',{sessionId:id,recordingId,momentId:null,expectedOwnerId:ownerId,consent:{localCustody:true,boundedEvidence:true,futureSelection:true}});
        if(!result.sourceId||!result.token)throw new TrainingError('training_source_scope_mismatch');
        registered={sourceId:result.sourceId,token:result.token,sessionId:id,version};
      }catch(error){
        if(!(error instanceof TrainingError)||error.reason!=='duplicate_source'||!error.existingSourceId)throw error;
        // Desktop has just verified the recording; the server's exact registration
        // digest identifies its canonical source. Reuse only that id's local custody.
        const scope=await requireCurrentScope(id);
        if(scope.session?.sessionId!==id||scope.agent.currentVersionId!==version)throw new TrainingError('training_source_scope_mismatch');
        refreshed=await load(id);
        const matches=refreshed.sources?.filter(source=>source.sourceId===error.existingSourceId)||[];
        if(matches.length!==1||!matches[0].token||matches[0].metadata.mediaType!=='video/mp4')throw new TrainingError('training_source_scope_mismatch');
        registered={sourceId:matches[0].sourceId,token:matches[0].token,sessionId:id,version};
      }
      recordingSources.current.set(key,registered);
    }
    const listed=refreshed||await load(id),source=listed.sources?.find(s=>s.sourceId===registered!.sourceId&&s.token===registered!.token);
    if(!source||source.metadata.mediaType!=='video/mp4'){recordingSources.current.delete(key);throw new TrainingError('training_source_scope_mismatch');}
    return {id,source};
  }
  async function beginNarrationAnalysis(){
    if(!narrationRequest||activeRecordingDetail?.origin==='imported'&&!trainerNarration||!activeRecordingDetail?.hasMicrophone||activeRecordingDetail.recordingId!==narrationRequest.recordingId||activeRecordingDetail.state!=='ready'||(activeRecordingDetail.durationMs||0)>600000||!recordingSupported||!currentVersion||versionChanged)return;
    const requested=narrationRequest,version=currentVersion;setNarrationRequest(null);
    if(recordingDraftBlocked()||agentChange){setError('Finish or discard your current teaching draft or pending update before analyzing this narration.');return;}
    await work('Opening your recording for narration analysis',async()=>{
      const {id,source}=await registeredRecordingSource(requested.recordingId,version);
      if(activeRecordingRef.current!==requested.recordingId||!chooseSource(source,false,true))return;
      setRelation('accepted');setDecisionKey(crypto.randomUUID());setView('start');setPendingNarration({recordingId:requested.recordingId,sourceId:source.sourceId,sessionId:id,version,purpose:requested.purpose,capability:agentCapability});
    });
  }
  async function beginFeedbackLearning(){
    if(!feedbackRequest||!currentVersion||versionChanged)return;
    const requested=feedbackRequest,version=currentVersion;setFeedbackRequest(null);
    if(recordingDraftBlocked()){setError('Finish or discard your current teaching draft or pending link before using this feedback.');return;}
    const raw=JSON.stringify({recordingId:requested.recordingId,moment:requested.moment});
    if(raw.length>2000){setError('These earlier notes are too long for one teaching. Your complete feedback remains saved on the recording.');return;}
    await work('Opening your saved feedback',async()=>{
      const {id,source}=await registeredRecordingSource(requested.recordingId,version);
      if(activeRecordingRef.current!==requested.recordingId||!chooseSource(source,false,true))return;
      const frameTime=Math.min(requested.moment.startMs,Math.max(0,source.metadata.durationMs-1));
      const frame=await call('preview',{token:source.token,timeMs:frameTime});if(!frame.image)throw new TrainingError('training_preview_stale');
      setTime(frameTime);setPreview({token:source.token!,timeMs:frameTime,image:frame.image});setDemoText(raw);setRecording(null);setRelation('rejected');setFeedbackCategoryConfirmed(false);setDecisionKey(crypto.randomUUID());setView('start');
      setFeedbackInput({recordingId:requested.recordingId,sourceId:source.sourceId,text:requested.moment.card.whatToDo||Object.values(requested.moment.card).find(value=>value.trim())||'',endFrame:frameTime!==requested.moment.startMs});
      setPendingFeedback({recordingId:requested.recordingId,sourceId:source.sourceId,sessionId:id,version,timeMs:frameTime,phase:'save'});
    });
  }
  async function saveRecordingFeedback(request:NonNullable<typeof batchFeedbackRequest>){
    if(!currentVersion||versionChanged||activeRecordingRef.current!==request.recordingId||recordingDraftBlocked())return;
    const version=currentVersion;if(!coachFeedbackReady){setError('Saving notes to Coach is not ready yet. Your local notes are preserved. Refresh after the update finishes.');return;}
    await work('Saving your teaching notes',async()=>{
      const {id,source}=await registeredRecordingSource(request.recordingId,version);
      if(!source.token)throw Error('This source is unavailable on this Mac.');
      let confirmed=0;
      try{for(const moment of request.moments){
        setExtractionNote(`Sending note ${confirmed+1} of ${request.moments.length} to Coach…`);
        const rawAnnotation=JSON.stringify({role:'trainer_commentary',recordingId:request.recordingId,moment});
        const fingerprint=await teachingDigest(new TextEncoder().encode(JSON.stringify({sessionId:id,version,sourceSha256:source.metadata.sha256,rawAnnotation})));
        const progress=extractionProgress.current.get(fingerprint)||extractionProgressFor(window.localStorage,`${ownerId}:${id}:${version}`,fingerprint);
        extractionProgress.current.set(fingerprint,progress);
        await queueFeedbackAnnotation({source:{...source,token:source.token},timeMs:moment.startMs,rawAnnotation,versionId:version,progress,
          checkpoint:()=>checkpointExtraction(window.localStorage,`${ownerId}:${id}:${version}`,progress),call:async(op,args)=>call(op,args),
          check:async()=>{if(activeRecordingRef.current!==request.recordingId)throw Error('The recording changed. Your notes are preserved.');const scoped=await requireCurrentScope(id);if(scoped.agent.currentVersionId!==version)throw Error('The agent changed. Your notes are preserved.');},
          send:async(op,body,key)=>{const response=await fetch(`/api/agent-training/teaching-suggestion?${new URLSearchParams({sessionId:id,operation:'annotation'})}`,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json','Idempotency-Key':key!},body:JSON.stringify(body)});return response.json();}});
        confirmed++;
      }}catch(error){
        setExtractionNote(`${confirmed} of ${request.moments.length} notes confirmed in Coach. Your remaining notes are preserved; retry sends the same notes without duplicates.`);
        setCoachRefresh(n=>n+1);throw error;
      }
      setExtractionNote(`${confirmed} note${confirmed===1?'':'s'} sent to Coach. Extract training when you are ready.`);
      finishAnnotation();
    });
  }
  async function sendSavedFeedbackToCoach(){
    if(runDirty||recordingDirty||recordingDraftBlocked()){setError('Finish or discard your current note before sending saved feedback.');return;}
    if(annotationTarget?.kind!=='feedback'||!ownerId||!queuedFeedback||!selected?.token||!session||annotationTarget.sessionId!==session||annotationTarget.annotationId!==queuedFeedback.annotation.annotationId||annotationTarget.annotationDigest!==queuedFeedback.annotation.annotationDigest||!currentVersion||versionChanged||!coachFeedbackReady)return;
    const id=session,version=currentVersion,note=queuedFeedback,source={...selected,token:selected.token};
    await work('Sending your saved feedback to Coach',async()=>{
      const progress=extractionProgressFor(window.localStorage,`${ownerId}:${id}:${version}`,note.fingerprint);
      if(progress.annotation&&(progress.annotation.annotationId!==note.annotation.annotationId||progress.annotation.annotationDigest!==note.annotation.annotationDigest))throw Error('The saved note changed. Refresh its exact server record.');
      progress.annotation=note.annotation;checkpointExtraction(window.localStorage,`${ownerId}:${id}:${version}`,progress);extractionProgress.current.set(note.fingerprint,progress);
      await queueFeedbackAnnotation({source,timeMs:note.annotation.timeMs,rawAnnotation:note.annotation.rawAnnotation,versionId:version,progress,
        checkpoint:()=>checkpointExtraction(window.localStorage,`${ownerId}:${id}:${version}`,progress),call:async(op,args)=>call(op,args),
        check:async()=>{const scoped=await requireCurrentScope(id);if(scoped.agent.currentVersionId!==version)throw Error('The agent changed. Your saved feedback is preserved.');},
        send:async(op,body,key)=>{const response=await fetch(`/api/agent-training/teaching-suggestion?${new URLSearchParams({sessionId:id,operation:'annotation'})}`,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json','Idempotency-Key':key!},body:JSON.stringify(body)});return response.json();}});
      finishAnnotation();
    });
  }
  async function dismissQueuedFeedback(){
    if(runDirty||recordingDirty||recordingDraftBlocked()){setError('Finish or discard your current note before dismissing saved feedback.');return;}
    if(annotationTarget?.kind!=='feedback'||!ownerId||!session||!currentVersion||versionChanged)return;
    const target=annotationTarget,version=currentVersion;
    await work('Dismissing saved feedback',async()=>{
      const scoped=await requireCurrentScope(target.sessionId);if(scoped.agent.currentVersionId!==version)throw Error('The agent changed. Refresh Coach.');
      const response=await fetch(`/api/agent-training/teaching-suggestion?${new URLSearchParams({sessionId:target.sessionId,operation:'annotation'})}`,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json','Idempotency-Key':`demo-dismiss:${target.annotationId}:${target.annotationDigest}`},body:JSON.stringify({action:'dismiss',annotationId:target.annotationId,annotationDigest:target.annotationDigest,expectedActiveVersionId:version})});
      const value=await response.json();if(!response.ok||!value.ok||value.contractVersion!=='training-demo-dismissal.v1'||value.annotationId!==target.annotationId||value.annotationDigest!==target.annotationDigest||!UUID.test(value.eventId||''))throw Error('This feedback could not be confirmed dismissed. Refresh and retry.');
      try{retireFeedbackRecovery(window.localStorage,{ownerId:ownerId!,sessionId:target.sessionId,versionId:version,annotationId:target.annotationId,annotationDigest:target.annotationDigest},value);}catch{throw Error('Feedback was permanently dismissed on the server, but its recovery shortcut could not be updated in this browser. Retry to finish updating local history.');}
      setQueuedFeedback(null);setDismissFeedbackOpen(false);finishAnnotation();
    });
  }
  async function saveImageFeedback(){
    if(!selected?.token||!currentVersion||!session||!demoText.trim()||versionChanged)return;
    const source={...selected,token:selected.token},version=currentVersion,id=session,rawAnnotation=demoText,frameTime=time;if(!coachFeedbackReady){setError('Saving notes to Coach is not ready yet. Your local note is preserved. Refresh after the update finishes.');return;}
    await work('Saving your teaching note',async()=>{
      const fingerprint=await teachingDigest(new TextEncoder().encode(JSON.stringify({id,version,sourceId:source.sourceId,sourceSha256:source.metadata.sha256,rawAnnotation,frameTime})));
      const progress=extractionProgress.current.get(fingerprint)||extractionProgressFor(window.localStorage,`${ownerId}:${id}:${version}`,fingerprint);
      extractionProgress.current.set(fingerprint,progress);
      await queueFeedbackAnnotation({source,timeMs:frameTime,rawAnnotation,versionId:version,progress,
        checkpoint:()=>checkpointExtraction(window.localStorage,`${ownerId}:${id}:${version}`,progress),call:async(op,args)=>call(op,args),
        check:async()=>{const scoped=await requireCurrentScope(id);if(scoped.agent.currentVersionId!==version)throw Error('The agent changed. Your note is preserved.');},
        send:async(op,body,key)=>{const response=await fetch(`/api/agent-training/teaching-suggestion?${new URLSearchParams({sessionId:id,operation:'annotation'})}`,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json','Idempotency-Key':key!},body:JSON.stringify(body)});return response.json();}});
      finishAnnotation();
    });
  }
  async function extractRecordingFeedback(request:NonNullable<typeof batchFeedbackRequest>){
    if(!currentVersion||versionChanged||activeRecordingRef.current!==request.recordingId||recordingDraftBlocked())return;
    const version=currentVersion;setBatchFeedbackRequest(null);setLastFeedbackBatch(request);extractionCancel.current=false;
    await work('Finding the lessons in your feedback',async()=>{
      const {id,source}=await registeredRecordingSource(request.recordingId,version);
      if(!source.token)throw Error('This source is unavailable on this Mac.');
      let completed=0,held=0;
      for(const moment of request.moments){
        const rawAnnotation=JSON.stringify({role:'trainer_commentary',recordingId:request.recordingId,moment});
        const fingerprint=await teachingDigest(new TextEncoder().encode(JSON.stringify({sessionId:id,version,sourceSha256:source.metadata.sha256,rawAnnotation})));
        let progress=extractionProgress.current.get(fingerprint);if(!progress){progress=extractionProgressFor(window.localStorage,`${ownerId}:${id}:${version}`,fingerprint);extractionProgress.current.set(fingerprint,progress);}
        setExtractionNote(`Reviewing note ${completed+held+1} of ${request.moments.length}…`);
        try{
          const result=await extractFeedbackTeaching({source:{...source,token:source.token},timeMs:moment.startMs,rawAnnotation,versionId:version,retentionUntil:retention,progress,checkpoint:()=>checkpointExtraction(window.localStorage,`${ownerId}:${id}:${version}`,progress!),
            call:async(operation,args)=>await call(operation,args),
            check:async()=>{if(extractionCancel.current||activeRecordingRef.current!==request.recordingId)throw Error('Extraction paused. Your saved notes and completed drafts are preserved.');const scoped=await requireCurrentScope(id);if(scoped.agent.currentVersionId!==version)throw Error('The agent changed. Completed drafts are preserved.');},
            send:async(operation,body,key)=>{
              const response=await fetch(`/api/agent-training/teaching-suggestion?${new URLSearchParams({sessionId:id,...(operation==='annotation'?{operation:'annotation'}:{})})}`,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json',...(key?{'Idempotency-Key':key}:{})},body:JSON.stringify(body)});
              const value=await response.json();return value;
            }});
          if(result.status==='held'){held++;setHeldExtractions(previous=>[...previous.filter(item=>item.key!==fingerprint),{key:fingerprint,text:moment.card.whatToDo,reason:result.reason}]);}
          else{completed++;setHeldExtractions(previous=>previous.filter(item=>item.key!==fingerprint));}
          await load(id);await loadChanges();
        }catch(caught){await load(id);await loadChanges();setExtractionNote(`${completed} draft${completed===1?'':'s'} ready; ${held} need clarification. Remaining notes are saved. Retry resumes the same drafts.`);throw caught;}
      }
      setExtractionNote(`${completed} draft${completed===1?'':'s'} ready to review${held?`; ${held} need clarification`:''}. Nothing is live yet.`);setLastFeedbackBatch(null);if(completed)selectTrainingStep(2);
      if(annotationTarget&&completed&&!held)finishAnnotation();
    });
  }
  const [savedFeedback,setSavedFeedback]=useState<SavedDirectFeedback[]>([]),[savedFeedbackUnreadable,setSavedFeedbackUnreadable]=useState(0);
  useEffect(()=>{
    let live=true;
    if(!ownerId||!session||!currentVersion||sessionVersion!==currentVersion||installationId){setSavedFeedback([]);setSavedFeedbackUnreadable(0);return;}
    void savedDirectFeedback(window.localStorage,{ownerId,sessionId:session,versionId:currentVersion,sources:sources.filter(source=>!!source.token).map(source=>({...source,token:source.token!}))})
      .then(value=>{if(live){setSavedFeedback(value.notes);setSavedFeedbackUnreadable(value.unreadableCount);}}).catch(()=>{if(live){setSavedFeedback([]);setSavedFeedbackUnreadable(1);}});
    return()=>{live=false;};
  },[ownerId,session,currentVersion,sessionVersion,sources,installationId,busy]);
  // A fresh positive exact Coach row can remove a duplicate recovery entry.
  // Absence from its bounded list never establishes a note's server state.
  const recoverableFeedback=savedFeedback.filter(note=>!coachAgent?.decisions.some(item=>item.source==='demo_annotation'&&item.id===note.annotation.annotationId&&item.digest===note.annotation.annotationDigest&&item.sessionId===session&&item.versionId===currentVersion));
  const initialFeedbackOpened=useRef('');
  useEffect(()=>{
    if(annotationTarget?.kind!=='image'||!annotationTarget.feedback||!session||!currentVersion)return;
    const identity=`${ownerId}:${session}:${currentVersion}:${annotationTarget.feedback}`;
    if(initialFeedbackOpened.current===identity)return;
    const note=savedFeedback.find(note=>note.fingerprint===annotationTarget.feedback);
    if(note){initialFeedbackOpened.current=identity;void reopenSavedFeedback(note);}
  },[savedFeedback,session,currentVersion,ownerId,JSON.stringify(annotationTarget)]);
  async function reopenSavedFeedback(note:SavedDirectFeedback){
    if(!ownerId||!session||!currentVersion||versionChanged)return;
    if(directNote.trim()&&demoText!==note.annotation.rawAnnotation||directVoiceDirty||runDirty||recordingDirty||runFeedbackRequest){setError('Finish or discard your current note before reopening saved feedback.');return;}
    const target={kind:'feedback' as const,annotationId:note.annotation.annotationId,annotationDigest:note.annotation.annotationDigest,sessionId:session};
    // Local journal data is only a pointer. The full-page reader checks the
    // canonical owner/version/source/digest before displaying or acting on it.
    if(annotationTarget?.kind==='feedback'&&annotationTarget.annotationId===target.annotationId&&annotationTarget.annotationDigest===target.annotationDigest&&annotationTarget.sessionId===target.sessionId)setTrainingStatusRefresh(n=>n+1);
    else router.push(trainingAnnotationHref(slug,target));
  }
  async function resumeOperatingAnalysis(analysis:AnnotationGapAnalysis){
    if(!ownerId||!session||!currentVersion||versionChanged||analysis.retry.state==='none')return;
    const note=savedFeedback.find(note=>note.annotation.annotationId===analysis.annotation.annotationId&&note.annotation.annotationDigest===analysis.annotation.annotationDigest)||(queuedFeedback?.annotation.annotationId===analysis.annotation.annotationId&&queuedFeedback.annotation.annotationDigest===analysis.annotation.annotationDigest?queuedFeedback:null);
    if(!note){setExtractionNote('Open the original saved feedback on the Mac where you created it to continue this analysis.');return;}
    if(directNote.trim()&&demoText!==note.annotation.rawAnnotation||directVoiceDirty||runDirty||recordingDirty||runFeedbackRequest){setExtractionNote('Finish or discard the current note before opening this saved feedback.');return;}
    const progress=extractionProgressFor(window.localStorage,`${ownerId}:${session}:${currentVersion}`,note.fingerprint);
    if(progress.suggestion||progress.record||progress.linked){setExtractionNote('This note already has a saved draft. Review that draft before requesting another analysis.');return;}
    progress.analysisContract=analysis.directionScopeContract==='training-direction-scope.v1'?'training-teaching-suggestion.v9':progress.analysisContract||'training-teaching-suggestion.v7';progress.analysisRequest=analysis.analysisRequest;
    progress.analysisOutcome=analysis.retry.state==='after_failure'?'failed':'pending';progress.suggestionStarted=true;
    checkpointExtraction(window.localStorage,`${ownerId}:${session}:${currentVersion}`,progress);extractionProgress.current.set(note.fingerprint,progress);
    if(directFeedbackRaw===note.annotation.rawAnnotation&&selected?.sourceId===note.annotation.sourceId&&time===note.annotation.timeMs){
      setDirectDraftRetry({fingerprint:note.fingerprint,sessionId:session,versionId:currentVersion,sourceId:note.annotation.sourceId,timeMs:time,rawAnnotation:note.annotation.rawAnnotation,request:retryFeedbackDraft(progress,note.fingerprint)});
      setExtractionNote('Choose Review or retry analysis to continue.');
    }else await reopenSavedFeedback(note);
    selectTrainingStep(1);
  }
  async function extractDirectFeedback(newDraftRequest?:FeedbackDraftRequest,relationChoice?:TrainingRelation){
    if(annotationTarget?.kind==='feedback'&&(runDirty||recordingDirty||recordingDraftBlocked())){setError('Finish or discard your current note before extracting saved feedback.');return;}
    if(!selected?.token||!currentVersion||!session||!directFeedbackRaw.trim()||versionChanged)return;
    const source={...selected,token:selected.token},version=currentVersion,id=session,rawAnnotation=directFeedbackRaw,frameTime=time;
    setDirectExtractionRequested(false);
    await work('Finding the lesson in your example',async()=>{
      const fingerprint=queuedFeedback?.annotation.rawAnnotation===rawAnnotation&&queuedFeedback.annotation.sourceId===source.sourceId?queuedFeedback.fingerprint:await teachingDigest(new TextEncoder().encode(JSON.stringify({id,version,sourceId:source.sourceId,sourceSha256:source.metadata.sha256,rawAnnotation,frameTime})));
      let progress=extractionProgress.current.get(fingerprint);if(!progress){progress=extractionProgressFor(window.localStorage,`${ownerId}:${id}:${version}`,fingerprint);extractionProgress.current.set(fingerprint,progress);}
      if(newDraftRequest&&(newDraftRequest.fingerprint!==fingerprint||!directDraftRetryIsCurrent))throw Error('The note changed. Review the current example before retrying.');
      if(relationChoice!==undefined&&(!directScopeReviewIsCurrent||directScopeReview?.fingerprint!==fingerprint))throw Error('The example changed. Review its current suggestion before saving.');
      let result;
      try{result=await extractFeedbackTeaching({source,timeMs:frameTime,rawAnnotation,versionId:version,retentionUntil:retention,progress,newDraftRequest,analyzeSetup:true,directionScope:true,reviewBeforeSave:true,relationChoice,checkpoint:()=>checkpointExtraction(window.localStorage,`${ownerId}:${id}:${version}`,progress!),
        call:async(operation,args)=>await call(operation,args),check:async()=>{const scoped=await requireCurrentScope(id);if(scoped.agent.currentVersionId!==version)throw Error('The agent changed. Your draft is preserved.');},
        send:async(operation,body,key)=>{const response=await fetch(`/api/agent-training/teaching-suggestion?${new URLSearchParams({sessionId:id,...(operation==='annotation'?{operation:'annotation'}:{})})}`,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json',...(key?{'Idempotency-Key':key}:{})},body:JSON.stringify(body)});const value=await response.json();return value;}});
      }catch(error){
        if(progress.suggestionStarted&&progress.annotation&&!progress.suggestion&&!progress.record&&!progress.linked)setDirectDraftRetry({fingerprint,sessionId:id,versionId:version,sourceId:source.sourceId,timeMs:frameTime,rawAnnotation,request:retryFeedbackDraft(progress,fingerprint)});
        throw error;
      }finally{setOperatingRefresh(value=>value+1);}
      setDirectDraftRetry(null);
      if(result.status==='review'){
        setDirectScopeReview({agentKey:`${ownerId}:${slug}`,fingerprint,sessionId:id,versionId:version,sourceId:source.sourceId,timeMs:frameTime,rawAnnotation,image:result.image,lesson:result.suggestion.fields!.desiredBehavior,creativeDirections:result.suggestion.creativeDirections,relation:result.suggestion.scopeSuggestion!.relation as TrainingRelation});
        setExtractionNote('Review the example type before saving this teaching.');selectTrainingStep(2);return;
      }
      setDirectScopeReview(null);
      const operating=(result.suggestion.contractVersion==='training-teaching-suggestion.v7'||result.suggestion.contractVersion==='training-teaching-suggestion.v9')?result.suggestion.operatingGap:null;
      if(result.status==='held'){
        if(operating){setHeldExtractions(previous=>previous.filter(item=>item.key!==fingerprint));setExtractionNote(operating.status==='suggested'?'Your feedback suggests an agent setup change. Review the suggestion above.':operating.status==='present'?'This method is already in the agent. Your feedback is saved.':'Your feedback is saved. Tool or setup support needs review.');}
        else{setHeldExtractions(previous=>[...previous.filter(item=>item.key!==fingerprint),{key:fingerprint,text:directFeedbackText,reason:result.reason}]);setExtractionNote('This lesson needs clarification. Your original feedback is saved.');}
      }else{setHeldExtractions(previous=>previous.filter(item=>item.key!==fingerprint));setDemoText('');setDirectNote('');setExtractionNote(operating?.status==='suggested'?'Your lesson and agent update are ready to review. Nothing is live yet.':operating?.status==='present'?'Your proposed lesson is ready. The requested method is already available.':'Your proposed lesson is ready to review. Nothing is live yet.');selectTrainingStep(2);}
      await load(id);await loadChanges();
      if(annotationTarget&&result.status!=='held')finishAnnotation();
    });
  }
  async function prepareRunTeaching(notes:Array<{issue:ReviewIssue;artifact:ReviewArtifact}>){
    if(busy||!activeRunId||!currentVersion||!ownerId||versionChanged||runDirty||recordingDraftBlocked())return;
    const version=currentVersion,runId=activeRunId;
    if(!notes.length||notes.some(({issue,artifact})=>issue.runId!==activeRunId||artifact.runId!==activeRunId||issue.artifactId!==artifact.id||artifact.status!=='validated'||!artifact.sha256))return;
    await work('Opening your saved teaching note',async()=>{
      let id=session;
      if(!id){const created=await call('create',{slug,key:sessionKey});if(!created.sessionId)throw new TrainingError('training_session_unavailable');id=created.sessionId;setSession(id);}
      const scoped=await requireCurrentScope(id);
      if(scoped.agent.currentVersionId!==version)throw new TrainingError('training_version_changed');
      if(activeRunRef.current!==runId)return;
      setRunFeedbackRequest(notes);
    });
  }
  useEffect(()=>{
    if(!pendingFeedback||busy||suggesting)return;
    if((pendingFeedback.recordingId!==activeRecordingId)||pendingFeedback.sourceId!==selected?.sourceId||pendingFeedback.sessionId!==session||pendingFeedback.version!==currentVersion||pendingFeedback.timeMs!==time||versionChanged){setPendingFeedback(null);return;}
    if(pendingFeedback.phase==='save'){setPendingFeedback({...pendingFeedback,phase:'suggest'});void saveDemoAnnotation();}
    else if(demoAnnotationIsCurrent){setPendingFeedback(null);setDraftConsent(true);void suggestTeaching(true);}
    // Stage existing annotation/save and suggestion only after their exact state commits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[pendingFeedback,busy,suggesting,activeRecordingId,selected?.sourceId,session,currentVersion,time,versionChanged,demoAnnotationIsCurrent]);
  useEffect(()=>{
    if(automaticReview?.phase!=='queued'||busy||versionChanged||!currentVersion||!selected?.token
      ||activeRecordingDetail?.state!=='ready'||activeRecordingDetail.recordingId!==automaticReview.recordingId
      ||activeRecordingId!==automaticReview.recordingId)return;
    const registered=recordingSources.current.get(`${session}:${currentVersion}:${automaticReview.recordingId}`);
    if(registered?.sourceId!==selected.sourceId||registered.token!==selected.token)return;
    const recordingId=automaticReview.recordingId;
    if(recordingSupported&&activeRecordingDetail.hasMicrophone&&(activeRecordingDetail.durationMs||0)<=600000){
      setRecordingConsent(true);
      void findRecordingTeaching(false,true,recordingId);
    }else{
      const source=selected,version=currentVersion,snapshot=draftSnapshot;
      const message=activeRecordingDetail.hasMicrophone?'Narration analysis is unavailable for this recording.':'No microphone audio was found.';
      setAutomaticReview({recordingId,phase:'screenshots'});
      void work('Finding useful screenshots',()=>reviewRecordingScreenshots(recordingId,source,version,snapshot,message));
    }
    // The upload explicitly opted into one analysis of this exact library copy.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[automaticReview,busy,versionChanged,currentVersion,selected,activeRecordingDetail,activeRecordingId,session,recordingSupported]);
  useEffect(()=>{
    if(!pendingNarration||busy)return;
    if(pendingNarration.recordingId!==activeRecordingId||pendingNarration.sourceId!==selected?.sourceId||pendingNarration.sessionId!==session||pendingNarration.version!==currentVersion||versionChanged||pendingNarration.capability!==agentCapability){setPendingNarration(null);return;}
    const agent=pendingNarration.purpose==='agent';setPendingNarration(null);
    if(agent)setAgentAnalysisConsent(true);else setRecordingConsent(true);
    const intakeRecordingId=!agent&&bridge()?.trainingIntakeScopeContractVersion==='1'?pendingNarration.recordingId:undefined;
    void findRecordingTeaching(agent,true,intakeRecordingId);
    // Explicit one-shot consent from the narration dialog; wait for the source commit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[pendingNarration,busy,activeRecordingId,selected?.sourceId,session,currentVersion,versionChanged,agentCapability]);
  useEffect(()=>{
    if(!pendingNarrationReview||busy||pendingRecordingLink||pendingDemoLink||pendingAnswerLinks)return;
    const source=sources.find(s=>s.sourceId===pendingNarrationReview.sourceId),decision=source?.decisions.find(d=>d.recordId===pendingNarrationReview.recordId);
    if(!source||!decision)return;setPendingNarrationReview(null);void reviewDecision(source,decision);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[pendingNarrationReview,busy,sources,pendingRecordingLink,pendingDemoLink,pendingAnswerLinks]);

  async function add(directUpload=false,analyzeVideo=false) {
    if(!consent)return;
    const desktop=bridge();
    const playbackAvailable=desktop?.trainingUploadPlaybackContractVersion==='1';
    const pickFirst=!installationId&&!!ownerId&&desktop?.trainingUploadPickerContractVersion==='1';
    await work(pickFirst?UPLOAD_PICKING:UPLOAD_LEGACY, async () => {
      let selectionToken:string|undefined;
      if(pickFirst){
        const picked=await call('pickUpload',{expectedOwnerId:ownerId});
        if(!picked.selectionToken||!UUID.test(picked.selectionToken))throw new TrainingError('training_upload_selection_expired',UPLOAD_MESSAGES.training_upload_selection_expired);
        selectionToken=picked.selectionToken;
        setBusy(UPLOAD_CHECKING);
      }
      let id = session;
      let version = currentVersion;
      const isolated=!installationId&&desktop?.trainingIntakeScopeContractVersion==='1';
      if (!id) {
        const before = await requireCurrentScope('');
        const open=isolated&&before.session&&!before.session.terminal&&before.session.baseVersionId===before.agent.currentVersionId?before.session:null;
        if(open)id=open.sessionId;
        else{
          const created = await call('create', { slug, key: sessionKey,...(installationId?{expectedVersionId:before.agent.currentVersionId}:{}) });
          if (!created.sessionId) throw new TrainingError('training_session_unavailable');
          id=created.sessionId;
        }
        setSession(id);
        const after = await requireCurrentScope(id);
        if (after.agent.currentVersionId !== before.agent.currentVersionId) throw new TrainingError('training_version_changed');
        version=after.agent.currentVersionId;
      } else version=(await requireCurrentScope(id)).agent.currentVersionId;
      const consents={localCustody:true,boundedEvidence:true,futureSelection:true};
        if(pickFirst)setBusy(UPLOAD_IMPORTING);
        const added=await call('select',{sessionId:id,consent:consents,...(playbackAvailable||pickFirst?{expectedOwnerId:ownerId}:{}),
          ...(selectionToken?{selectionToken}:{})}).catch(error=>{
          if(error instanceof TrainingError&&Object.hasOwn(UPLOAD_MESSAGES,error.reason))throw new TrainingError(error.reason,UPLOAD_MESSAGES[error.reason]);
          throw error;
        });
        const active=await requireCurrentScope(id);
        if(active.agent.currentVersionId!==version)throw new TrainingError('training_version_changed');
        const verified=isolated&&directUpload&&!questionAnswer&&added.sessionId===id&&added.baseVersionId===version
          &&added.sourceId&&UUID.test(added.sourceId)&&added.token&&UUID.test(added.token)
          &&added.sourceReferenceDigest&&/^[a-f0-9]{64}$/.test(added.sourceReferenceDigest)
          &&added.metadata&&/^[a-f0-9]{64}$/.test(added.metadata.sha256);
        const source:Source|undefined=verified
          ? {sourceId:added.sourceId!,sourceReferenceDigest:added.sourceReferenceDigest!,token:added.token!,metadata:added.metadata!,decisions:[]}
          : (await load(id)).sources?.find(s=>s.sourceId===added.sourceId&&s.token===added.token);
        if(!source)throw new TrainingError('training_source_scope_mismatch','The source is saved but could not be opened for annotation. Find it in Saved sources & original decisions.');
        if(verified){
          evidenceRead.current++;
          setSources(previous=>previous.some(item=>item.sourceId===source.sourceId)?previous:[...previous,source]);
        }
        if(directUpload&&!annotationTarget&&!questionAnswer){
          router.push(trainingAnnotationHref(slug,added.recordingId&&UUID.test(added.recordingId)&&source.metadata.mediaType==='video/mp4'
            ?{kind:'recording',recordingId:added.recordingId,sessionId:id,sourceId:source.sourceId,analyze:analyzeVideo}
            :{kind:'image',sourceId:source.sourceId,sessionId:id}));return;
        }
        if(!chooseSource(source,!!(directUpload||questionAnswer)&&discardDraftConfirmed))return;
        if((directUpload||questionAnswer)&&discardDraftConfirmed){setDemoText('');setChosen('');setWhy('');setProcess('');setBehavior('');}
        if(questionAnswer&&source.token){
          const frame=await call('preview',{token:source.token,timeMs:0});
          if(frame.image)setPreview({token:source.token,timeMs:0,image:frame.image});
          if(!annotationTarget){router.push(trainingAnnotationHref(slug,{kind:'image',sourceId:source.sourceId,sessionId:id}));return;}
        }else if(directUpload&&source.token){
          setDirectSource(true);setConsent(false);setDirectNote('');setPlaybackFallback('');
          if(added.recordingId&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(added.recordingId)&&source.metadata.mediaType==='video/mp4'){
            recordingSources.current.set(`${id}:${version}:${added.recordingId}`,{sourceId:source.sourceId,token:source.token,version:version!,sessionId:id});
            setAutomaticReview(analyzeVideo?{recordingId:added.recordingId,phase:'queued'}:null);
            setActiveRecordingId(added.recordingId);setActiveRecordingDetail(null);setTrainerNarration(false);setRunSource(null);
          }else{
            if(added.playback?.available===false)setPlaybackFallback('This video is available as still frames. Your original is preserved; full playback is unavailable for this import.');
            const frame=await call('preview',{token:source.token,timeMs:0});
            if(frame.image)setPreview({token:source.token,timeMs:0,image:frame.image});
          }
        }
      setConsent(false);
    });
    setConsent(false);
  }

  function chooseSource(source: Source,allowDiscard=false,keepRecording=false) {
    if(runFeedbackRequest){setError('Finish or close your marked-result teaching first.');return false;}
    if(!keepRecording&&(runDirty||recordingDirty)){setError('Save or cancel your current note before choosing another source.');return false;}
    if(selected&&selected.sourceId!==source.sourceId&&[demoText,chosen,why,process,behavior].some(s=>s.trim())&&!allowDiscard){setError('Save or discard your current annotation before choosing another source.');return false;}
    if(!keepRecording){setRunSource(null);if(activeRecordingId&&!recordingDirty)setActiveRecordingId(null);}
    showTeaching();
    if(questionAnswer){setDirectSource(false);setActiveRunId(null);}
    setSelected(source); setTime(0); setPreview(null); setReviewed(null); setSuccessorStageExpansion(null); setDecisionKey(crypto.randomUUID());
    setSelectionPriority('50');setSelectionConditions({taskFacts:[],exceptions:[]});return true;
  }
  function toggleStage(stage: TrainingStage) {
    setStages((current) => {
      const next = current.includes(stage) ? current.filter((item) => item !== stage) : [...current, stage];
      setSuccessorStageExpansion((expansion) => expansion
        ? { ...expansion, missing: expansion.required.filter((required) => !next.includes(required)) } : null);
      return next;
    });
    setDecisionKey(crypto.randomUUID());
  }
  function createPlanningSuccessor(source: Source, decision: Decision) {
    showTeaching();
    const nextProperty = decision.content.properties[0] || 'motion_rhythm';
    setSelected(source); setTime(decision.content.anchor.startMs); setPreview(null); setReviewed(null);
    setRelation(decision.content.relation); setProperty(nextProperty);
    setChosen(decision.decision.chosen); setWhy(decision.decision.why); setProcess(decision.decision.process); setBehavior(decision.decision.desiredBehavior); setCopiedTeachingWording(true);
    setSelectionPriority(String(decision.content.applicability?.priority ?? 50));
    setSelectionConditions({taskFacts:[...(decision.content.applicability?.taskFacts||[])],exceptions:[...(decision.content.applicability?.exceptions||[])]});
    setStages(deriveTrainingStages(nextProperty)); setDecisionKey(crypto.randomUUID());
    if(!annotationTarget&&session&&!installationId)router.push(trainingAnnotationHref(slug,{kind:'image',sourceId:source.sourceId,sessionId:session}));
  }
  async function preserveCompatibleTraining(historical=false,homeRead?:TrainingHomeRead){
    if(!currentVersion)throw new TrainingError('training_version_changed','Choose the current agent version before continuing.');
    invalidateTrainingContinuity();
    const {data:{session:auth}}=await createClient().auth.getSession();
    if(!auth?.access_token)throw new TrainingError('training_sign_in_required','Sign in before continuing Training.');
    const endpoint=`/api/v2/agent-training/agents/${encodeURIComponent(slug)}`;
    let freshHome:Result|undefined;
    const result=await prepareTrainingRun({slug,workflowVersionId:currentVersion,
      read:async()=>{
        const pending=homeRead;
        homeRead=undefined;
        if(!pending)return freshHome=await call('home',{slug});
        const result=await pending;
        if('error' in result)throw result.error;
        return freshHome=result.value;
      },
      adopt:(body,key)=>callBackend(`${endpoint}/adopt-successor`,{
        jwt:auth.access_token,method:'POST',body,idempotencyKey:key,...(!historical?{signal:AbortSignal.timeout(85000)}:{})})});
    if(!historical){
      if(result.carryError||result.preflight.state==='unavailable')throw new TrainingError('training_continuity_unconfirmed',result.carryError||'Check the current training before continuing.');
      return result;
    }
    const proof=freshHome?.ok===true&&freshHome.home?.agent?.currentVersionId===currentVersion
      ?trainingContinuityStatus(freshHome.home.successorAdoption,freshHome.home.managerTrainingRequirements||null,currentVersion):null;
    const coversHistorical=trainingCarryCoversSession(freshHome?.home?.successorAdoption,freshHome?.home?.managerTrainingRequirements||null,currentVersion,sessionVersion);
    if(result.carryError||result.preflight.state!=='ready'||!coversHistorical||(!result.carried&&proof?.state!=='carried'))throw new TrainingError('training_continuity_unconfirmed',result.carryError||'Check the current training before continuing.');
    return result;
  }
  async function beginVersionSuccessor(compatible=false) {
    if (!versionChanged || (compatible&&!carryCoversSession) || (!transitionConfirmed&&!(compatible&&['carried','available'].includes(continuity.state))) || !currentVersion || !sessionVersion) return;
    const predecessor = { fromVersion: sessionVersion, sources };
    await work('Starting a successor training session for the active version', async () => {
      if(compatible)await preserveCompatibleTraining(true);
      const active = await call('scope', { slug });
      if (!active.scope?.agent.currentVersionId || active.scope.agent.currentVersionId !== currentVersion) throw new TrainingError('training_version_changed', 'The active version changed again. Reload before starting the successor session.');
      const predecessorSessionId = session;
      const created = await call('create', { slug, key: successorSessionKey, parentSessionId: predecessorSessionId });
      if (!created.sessionId || created.parentSessionId !== predecessorSessionId || created.baseVersionId !== active.scope.agent.currentVersionId) {
        throw new TrainingError('training_successor_lineage_unavailable', 'Tukido could not prove the successor session is linked to this exact prior training session. No evidence was copied.');
      }
      const scoped = await call('scope', { slug, sessionId: created.sessionId });
      if (!scoped.scope?.session || scoped.scope.session.sessionId !== created.sessionId || scoped.scope.session.terminal
        || scoped.scope.session.baseVersionId !== active.scope.agent.currentVersionId) throw new TrainingError('training_version_changed', 'The successor session was not bound to the active immutable version.');
      setVersionTransition(compatible?null:predecessor); setSession(created.sessionId); rememberScope(scoped.scope);
      setSources([]); setSelected(null); setPreview(null); setReviewed(null); setManagerCoverage(null); setPending([]); setFailed([]); setSuccessorStageExpansion(null);
      setConsent(false); setTransitionConfirmed(false); setVersionChanged(false);
      await load(created.sessionId);
      if(canStartPrivateSuccessor)selectTrainingStep(3);
    });
  }
  function prepareVersionSuccessor(source: Source, decision: Decision) {
    const targetRequirements = isManagerTrainingRequirements(activeTraining?.requirements,currentVersion)
      ? activeTraining!.requirements : isManagerTrainingRequirements(managerTrainingRequirements,currentVersion) ? managerTrainingRequirements : null;
    if (!targetRequirements) {setError('Check the updated agent’s training requirements before reviewing earlier lessons.');return;}
    showTeaching();
    const nextProperty = decision.content.properties[0] || 'motion_rhythm';
    setSelected(source); setTime(decision.content.anchor.startMs); setPreview(null); setReviewed(null);
    setRelation(decision.content.relation); setProperty(nextProperty);
    setChosen(decision.decision.chosen); setWhy(decision.decision.why); setProcess(decision.decision.process); setBehavior(decision.decision.desiredBehavior); setCopiedTeachingWording(true);
    setSelectionPriority(String(decision.content.applicability?.priority ?? 50));
    setSelectionConditions({taskFacts:[...(decision.content.applicability?.taskFacts||[])],exceptions:[...(decision.content.applicability?.exceptions||[])]});
    const preserved = normalizeTrainingStages(decision.content.applicability?.stages);
    const required = requiredStagesForDecision(targetRequirements, nextProperty, decision.content.relation);
    setStages(preserved);
    setSuccessorStageExpansion({ required, missing: required.filter((stage) => !preserved.includes(stage)) });
    setDecisionKey(crypto.randomUUID());
    if(!annotationTarget&&session&&!installationId)router.push(trainingAnnotationHref(slug,{kind:'image',sourceId:source.sourceId,sessionId:session}));
  }
  function changeTime(next: number) {
    if (directVoiceDirty || !selected || !Number.isFinite(next)) return;
    setTime(Math.min(Math.max(0, Math.round(next)), Math.max(0, selected.metadata.durationMs - 1)));
    setPreview(null); setDecisionKey(crypto.randomUUID());
  }
  function addRequiredSuccessorStages() {
    if (!successorStageExpansion?.missing.length) return;
    setStages(normalizeTrainingStages([...stages, ...successorStageExpansion.missing]));
    setSuccessorStageExpansion({ ...successorStageExpansion, missing: [] });
    setDecisionKey(crypto.randomUUID());
  }

  async function showPreview() {
    if (directVoiceDirty || !selected?.token) return;
    const source = selected; const requestedTime = time;
    await work('Verifying and extracting this frame', async () => {
      await requireCurrentScope();
      const result = await call('preview', { token: source.token, timeMs: requestedTime });
      setPreview({ token: source.token!, timeMs: requestedTime, image: result.image || '' });
    });
  }

  async function requestRecordingDraft(prepared:NonNullable<typeof recording>,snapshot:string,agent=prepared.purpose==='agent',recordingId?:string) {
    if(!agent&&prepared.frameRecipeDigest)throw Error('Tool-analysis frames cannot become taste training. Start a separate taste analysis.');
    const source=selected;
    if(!source || !currentVersion || latestDraft.current!==snapshot || recordingId&&activeRecordingRef.current!==recordingId) throw Error('The source or draft changed. No recording suggestion was requested.');
    const binding={sourceId:source.sourceId,sourceSha256:source.metadata.sha256,targetVersionId:currentVersion,
      excerptId:prepared.excerptId,excerptDigest:prepared.excerptDigest,frames:prepared.frames.map(({timeMs,frameSha256})=>({timeMs,frameSha256}))};
    const response=await fetch(`/api/agent-training/teaching-suggestion?sessionId=${encodeURIComponent(session)}`,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({mode:agent?'recording-agent-draft':'recording-draft',sourceId:source.sourceId,sourceSha256:source.metadata.sha256,expectedActiveVersionId:currentVersion,
        excerptId:prepared.excerptId,excerptDigest:prepared.excerptDigest,frames:prepared.frames,consent:true,
        ...(agent?{capability:prepared.capability||'web_reference_research'}:recordingId?{intakeContract:INTAKE_CONTRACT}:{})})});
    const value=await response.json();
    if(latestDraft.current!==snapshot || recordingId&&activeRecordingRef.current!==recordingId) throw Error('The source or draft changed. The previous recording suggestion was not applied.');
    if(response.ok && value?.ok===true && value.status==='insufficient' && typeof value.reason==='string' && value.reason.length<=300) {
      setSuggestionNote(value.reason);return false;
    }
    if(agent){
      if(!response.ok||!recordingAgentSuggestion(value,binding,prepared.capability||'web_reference_research'))throw Error(teachingFailure(value,response.status));
      setRecording(prepared);setAgentProposal(value);setAgentChangeConfirmed(false);setAgentChange(null);
      setSuggestionNote('Capability suggestion only. Review it separately from private taste training. No agent version or operating method has been changed.');return true;
    }
    if(!response.ok || !recordingSuggestion(value,binding))throw Error(teachingFailure(value,response.status));
    const selectedFrame=prepared.frames[value.frameIndex];
    setRecording({...prepared,suggestion:value});setTime(selectedFrame.timeMs);setPreview({token:source.token!,timeMs:selectedFrame.timeMs,image:selectedFrame.image});
    setSuggested(null);appliedSuggestion.current=null;setDemoText('');setDemoAnnotation(null);setQuestionAnswer(null);
    setSuggestionNote('Review the recognized narration and all three frames. The marked frame is the model’s choice. Nothing has been saved as a teaching or admitted.');
    return true;
  }
  async function reviewRecordingScreenshots(recordingId:string,source:Source,version:string,snapshot:string,message:string){
    const current=()=>activeRecordingRef.current===recordingId&&latestDraft.current===snapshot;
    if(!current()||!source.token)return;
    setAutomaticReview({recordingId,phase:'screenshots'});
    const times=[...new Set([.2,.5,.8].map(fraction=>Math.floor(source.metadata.durationMs*fraction)))];
    const frames:RecordingFrame[]=[];
    let bytes=0;
    try{
      for(const timeMs of times){
        if(!current())return;
        const frame=await call('preview',{token:source.token,timeMs}),image=frame.image||'';
        const data=teachingFrame(image);bytes+=data.length;
        frames.push({timeMs,image,frameSha256:await teachingDigest(data)});
      }
      if(!current())return;
    }catch{
      if(current())setAutomaticReview({recordingId,phase:'failed',message:'Could not load screenshots. You can still add feedback at any moment.'});
      return;
    }
    let lesson:RecordingLesson|undefined;
    let note=`${message} Choose a screenshot to add a note or voice note.`;
    if(bytes<=2*1024*1024){
      try{
        const response=await fetch(`/api/agent-training/teaching-suggestion?sessionId=${encodeURIComponent(session)}`,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({mode:'recording-frames-only',sourceId:source.sourceId,sourceSha256:source.metadata.sha256,expectedActiveVersionId:version,frames,consent:true,intakeContract:INTAKE_CONTRACT,methodContract:METHOD_CONTRACT})});
        const value=await response.json(),binding=value?.binding;
        if(!current())return;
        if(!response.ok||value?.ok!==true||value.contractVersion!=='training-recording-frames-suggestion.v1'
          ||binding?.sourceId!==source.sourceId||binding.sourceSha256!==source.metadata.sha256||binding.targetVersionId!==version
          ||!Array.isArray(binding.frames)||binding.frames.length!==frames.length
          ||!frames.every((frame,i)=>binding.frames[i]?.timeMs===frame.timeMs&&binding.frames[i]?.frameSha256===frame.frameSha256))
          throw Error('Screenshot suggestion unavailable');
        const plan=readIntakePlan(value.intakePlan,version);
        if(plan){
          setIntakeReview({plan,sessionId:session,recordingId});
          note='Review the suggested agent changes, or add feedback to the screenshots.';
        }
        if(value.status==='suggested'&&Number.isInteger(value.frameIndex)&&frames[value.frameIndex]&&value.fields
          &&Object.keys(value.fields).length===TEACHING_FIELDS.length&&TEACHING_FIELDS.every(key=>typeof value.fields[key]==='string'
            &&value.fields[key].trim()&&value.fields[key].length<=400)){
          lesson={frameIndex:value.frameIndex,fields:value.fields};
          const frame=frames[lesson.frameIndex];
          setTime(frame.timeMs);
          setPreview({token:source.token,timeMs:frame.timeMs,image:frame.image});
          note=`${message} Review the suggested learning from these screenshots.`;
        }
      }catch{
        note=`${message} You can add feedback directly to the screenshots.`;
      }
    }
    if(current())setAutomaticReview({recordingId,phase:'review',message:note,frames,lesson});
  }
  async function findRecordingTeaching(agent=false,explicitNarrationConsent=false,recordingId?:string) {
    if(agent&&bridge()?.trainingToolFrameContractVersion!=='1'){setError('Update Desktop to analyze demonstrated tools. Taste analysis is still available.');return;}
    if(!selected?.token || !currentVersion || !((agent?agentAnalysisConsent:recordingConsent)||explicitNarrationConsent) || !recordingSupported)return;
    const source=selected,version=currentVersion,snapshot=draftSnapshot;
    const sameRecording=()=>!recordingId||activeRecordingRef.current===recordingId;
    if(recordingId)setAutomaticReview({recordingId,phase:'narration'});
    await work(agent?'Finding a demonstrated tool or method':'Analyzing the recording for training and agent changes',async()=>{
      let hasIntakePlan=false;
      try{
      await requireCurrentScope();
      if(!sameRecording()||latestDraft.current!==snapshot)throw Error('The draft changed. Start again from the selected recording.');
      const local=await resolveBridge().trainingLocal('recording',{token:source.token}) as Result & {manifest:any;segments:any[];storyboard:RecordingFrame[];manifestId:string;manifestDigest:string};
      if(!sameRecording()||latestDraft.current!==snapshot)throw Error('The draft changed. No narration was sent to the model.');
      if(!local.ok){
        if(recordingId&&local.reason==='training_recording_no_speech')return reviewRecordingScreenshots(recordingId,source,version,snapshot,'No usable narration was found.');
        throw new TrainingError(local.reason||'training_recording_unavailable',
          local.reason==='training_recording_transcript_invalid'?'The narration timing could not be verified.':undefined);
      }
      if(local.manifest?.sourceId!==source.sourceId || local.manifest.sourceSha256!==source.metadata.sha256 || local.manifest.targetVersionId!==version)throw Error('The recording scope changed.');
      const response=await fetch(`/api/agent-training/teaching-suggestion?sessionId=${encodeURIComponent(session)}`,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({mode:agent?'recording-agent-locate':'recording-locate',
        sourceId:source.sourceId,sourceSha256:source.metadata.sha256,expectedActiveVersionId:version,manifestId:local.manifestId,manifestDigest:local.manifestDigest,
        segments:local.segments,storyboard:local.storyboard,consent:true,
        ...(agent?{capability:agentCapability}:recordingId?{intakeContract:INTAKE_CONTRACT,methodContract:METHOD_CONTRACT}:{})})});
      const value=await response.json();
      if(!sameRecording()||latestDraft.current!==snapshot)throw Error('The draft changed. The located excerpt was not applied.');
      if(!response.ok || value?.ok!==true)throw Error(teachingFailure(value,response.status));
      const plan=recordingId&&readIntakePlan(value.intakePlan,version);
      if(plan&&recordingId){setIntakeReview({plan,sessionId:session,recordingId});hasIntakePlan=true;}
      const detected=agent?recordingLocatorCapability(value,agentCapability):null;
      if(agent&&!detected?.ok)throw Error('The demonstrated tool could not be identified. Your recording is saved.');
      if(response.ok && value?.ok===true && value.status==='insufficient' && typeof value.reason==='string' && value.reason.length<=300){
        if(plan&&recordingId){setAutomaticReview({recordingId,phase:'review'});return;}
        if(recordingId)return reviewRecordingScreenshots(recordingId,source,version,snapshot,'The narration did not yield a clear learning.');
        setSuggestionNote(value.reason);return;
      }
      if(!response.ok || value?.ok!==true || value.status!=='located' || typeof value.excerptId!=='string' || !/^[a-f0-9]{64}$/.test(value.excerptDigest||''))throw Error(teachingFailure(value,response.status));
      const e=value.excerpt as RecordingExcerpt,segments=local.segments.slice(e.startIndex,e.endIndex+1);
      if(e.sourceId!==source.sourceId || e.sourceSha256!==source.metadata.sha256 || e.targetVersionId!==version
        || !Number.isInteger(e.startIndex)||!Number.isInteger(e.endIndex)||e.startIndex<0||e.endIndex<e.startIndex||!segments.length||segments.length>48
        || !Array.isArray(e.segments) || e.segments.length!==segments.length || e.segments.some((s,i)=>['index','startMs','endMs','text'].some(k=>s[k as keyof typeof s]!==segments[i][k])) || e.text!==segments.map(s=>s.text).join(' ')
        || e.startMs!==segments[0].startMs || e.endMs!==Math.max(...segments.map(s=>s.endMs)) || e.endMs-e.startMs>120000)throw Error('The located narration did not match this recording.');
      const frames:RecordingFrame[]=[];let bytes=0;
      if(recordingId)await requireCurrentScope();
      for(const timeMs of [e.startMs,Math.floor((e.startMs+e.endMs)/2),e.endMs-1]) {
        if(!recordingId)await requireCurrentScope();
        if(!sameRecording()||latestDraft.current!==snapshot)throw Error('The draft changed. Evidence extraction stopped.');
        const frame=await call('preview',{token:source.token,timeMs,...(agent?{purpose:'tool_suggestion'}:{})});const image=frame.image||'',data=agent?toolSuggestionFrame(image,frame.toolFrame,source.sourceId,timeMs):teachingFrame(image);
        bytes+=data.length;if(bytes>2*1024*1024)throw Error('The three exact frames exceed the suggestion budget. No draft call was sent.');
        frames.push({timeMs,image,frameSha256:await teachingDigest(data)});
      }
      const prepared={excerptId:value.excerptId,excerptDigest:value.excerptDigest,excerpt:e,frames,suggestion:null,purpose:agent?'agent' as const:'taste' as const,...(agent&&detected?.ok&&detected.capability?{capability:detected.capability,frameRecipeDigest:TOOL_FRAME_RECIPE_DIGEST}:{})};setRecording(prepared);
      const drafted=await requestRecordingDraft(prepared,snapshot,agent,recordingId);
      if(recordingId){
        if(!drafted&&!plan)return reviewRecordingScreenshots(recordingId,source,version,snapshot,'The narration did not yield a clear learning.');
        setAutomaticReview({recordingId,phase:'review'});
      }
      }catch(error){
        if(!recordingId)throw error;
        if(!sameRecording())return;
        if(latestDraft.current!==snapshot){setAutomaticReview({recordingId,phase:'failed',message:'Your recording changed during analysis. You can still mark a moment and add feedback.'});return;}
        if(hasIntakePlan){setAutomaticReview({recordingId,phase:'review',message:'You can review the suggested agent changes. The Manager lesson couldn’t be prepared.'});return;}
        return reviewRecordingScreenshots(recordingId,source,version,snapshot,'Narration analysis could not finish.');
      }
    });
  }
  async function retryRecordingDraft() {
    if(!recording || !(recording.purpose==='agent'?agentAnalysisConsent:recordingConsent))return;
    await work('Drafting from the retained excerpt and frames',async()=>{await requireCurrentScope();await requestRecordingDraft(recording,draftSnapshot);});
  }
  async function queueAgentChange() {
    const handoff=agentProposal?.methodSelection==='agent_change_required';
    if(!agentProposal||!handoff&&(!method||method.status!=='active')||!agentChangeConfirmed||agentChange||versionChanged||agentProposal.binding.targetVersionId!==currentVersion)return;
    const proposal=agentProposal;
    await work('Queuing the reviewed agent update',async()=>{
      await requireCurrentScope();
      const response=await fetch(`/api/agent-training/teaching-suggestion?operation=agent-change&sessionId=${encodeURIComponent(session)}`,{
        method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({suggestionId:proposal.suggestionId,
          suggestionDigest:proposal.suggestionDigest,expectedActiveVersionId:proposal.binding.targetVersionId,consent:true,methodId:handoff?null:method!.id,methodDigest:handoff?null:method!.contentDigest})});
      const value=await response.json();
      if(!response.ok||value?.ok!==true||!/^[-a-f0-9]{36}$/.test(value.requestId||'')||typeof value.status!=='string')
        throw Error(value?.reason==='recording_method_public_compatibility_required'
          ?'This public agent needs a publicly available generic operating method. Use the existing method sharing action, then refresh its exact body here. Private trainer teachings stay separate.'
          :'The edit response was not confirmed. Retry this same proposal; do not start another edit.');
      setAgentChange(value);setAgentChangeConfirmed(false);setCoachRefresh(n=>n+1);
    });
  }
  async function draftMethod() {
    if(!agentProposal||agentChange||agentProposal.methodSelection!=='pending_existing_binder')return;
    const proposal=agentProposal;
    await work('Preparing the baseline operating method',async()=>{
      await requireCurrentScope();
      const response=await fetch(`/api/agent-training/teaching-suggestion?operation=method-draft&sessionId=${encodeURIComponent(session)}`,{
        method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({suggestionId:proposal.suggestionId,
          suggestionDigest:proposal.suggestionDigest,expectedActiveVersionId:proposal.binding.targetVersionId,consent:true})});
      const value=await response.json(),m=value?.method;
      if(!response.ok||value?.ok!==true||!m||!/^[-a-f0-9]{36}$/.test(m.id||'')||!/^[-a-z0-9]+$/.test(m.slug||'')
        ||typeof m.content!=='string'||m.content.length>30000||!/^[a-f0-9]{64}$/.test(m.contentDigest||'')||!['draft','active'].includes(m.status))
        throw Error('The method draft was not confirmed. Check the existing method library before requesting another candidate.');
      setMethod(m);setAgentChangeConfirmed(false);
    });
  }
  async function useRecordingSuggestion() {
    const suggestion=recording?.suggestion,frame=suggestion && recording.frames[suggestion.frameIndex];
    if(!suggestion || !frame || !previewIsCurrent || time!==frame.timeMs || preview?.image!==frame.image)return;
    await work('Using the reviewed recording suggestion',async()=>{
      await requireCurrentScope();
      setChosen(suggestion.fields.chosen);setWhy(suggestion.fields.why);setProcess(suggestion.fields.process);setBehavior(suggestion.fields.desiredBehavior);setCopiedTeachingWording(false);
      setDecisionKey(crypto.randomUUID());setSuggestionNote('Copied into editable fields. Review and save, then accept separately.');
    });
  }
  async function linkRecording(pending:NonNullable<typeof pendingRecordingLink>) {
    setPendingRecordingLink(pending);
    const response=await fetch(`/api/agent-training/teaching-suggestion?operation=recording&sessionId=${encodeURIComponent(pending.sessionId)}`,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json','Idempotency-Key':pending.key},body:JSON.stringify(pending.body)});
    const value=await response.json();
    if(!response.ok || value?.ok!==true || value.event!=='recording_teaching_linked' || value.detail?.recordId!==pending.body.recordId || value.detail?.recordDigest!==pending.body.expectedRecordDigest
      || value.detail?.parentId!==pending.body.suggestionId || value.detail?.parentDigest!==pending.body.suggestionDigest)throw Error('The teaching is saved. Retry its recording link instead of creating another teaching.');
    setPendingRecordingLink(null);setRecording(null);setSuggestionNote('Teaching linked to the exact recognized excerpt and saved frame. Review it before accepting.');
  }

  async function saveDemoAnnotation() {
    if (!selected || !previewIsCurrent || !preview || !demoText.trim() || questionAnswer || !currentVersion) return;
    const source = selected, frame = preview, annotationText = demoText, identity = previewIdentity, version = currentVersion;
    await work('Saving your demonstration annotation', async () => {
      await requireCurrentScope();
      const frameSha256 = await teachingDigest(teachingFrame(frame.image));
      const expected = {sourceId:source.sourceId,sourceSha256:source.metadata.sha256,timeMs:frame.timeMs,frameSha256,
        rawAnnotation:annotationText,expectedActiveVersionId:version};
      const fingerprint = JSON.stringify({session,...expected});
      if (pendingDemoSave.current?.fingerprint !== fingerprint) pendingDemoSave.current = {fingerprint,key:crypto.randomUUID()};
      const response = await fetch(`/api/agent-training/teaching-suggestion?operation=annotation&sessionId=${encodeURIComponent(session)}`, {
        method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':pendingDemoSave.current.key},cache:'no-store',
        body:JSON.stringify({action:'save',...expected})});
      const value = await response.json();
      if (!response.ok || !demoAnnotationReceipt(value,expected)) throw Error('The annotation could not be verified. Your text is preserved; retry saving the same annotation.');
      setDemoAnnotation({value:{...expected,annotationId:value.annotationId,annotationDigest:value.annotationDigest},previewIdentity:identity});
      setSuggestionNote(installationId
        ? 'Feedback source saved. Complete the wording below, then save a draft for review.'
        : 'Your complete annotation is saved privately. You can now request a teaching suggestion for this frame. Nothing has been admitted.');
    });
  }

  async function linkDemoAnnotation(pending: NonNullable<typeof pendingDemoLink>) {
    setPendingDemoLink(pending);
    if (installationId) {
      setSuggestionNote('');
      await requireCurrentScope(pending.sessionId);
    }
    const {annotation,recordId,recordDigest} = pending;
    const response = await fetch(`/api/agent-training/teaching-suggestion?operation=annotation&sessionId=${encodeURIComponent(pending.sessionId)}`, {
      method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':`demo-link:${annotation.annotationId}:${recordId}`},cache:'no-store',
      body:JSON.stringify({action:'link',annotationId:annotation.annotationId,annotationDigest:annotation.annotationDigest,
        recordId,expectedRecordDigest:recordDigest,expectedActiveVersionId:annotation.expectedActiveVersionId})});
    const value = await response.json();
    if (!response.ok || value?.ok !== true || value.contractVersion !== 'training-demo-link.v1'
      || value.annotationId !== annotation.annotationId || value.annotationDigest !== annotation.annotationDigest
      || value.recordId !== recordId || value.recordDigest !== recordDigest || typeof value.linkReceiptId !== 'string'
      || (installationId && !UUID.test(value.linkReceiptId)))
      throw Error('Your teaching draft and raw annotation are preserved. Retry the annotation link; do not save another draft.');
    if(feedbackInput){setRelation('accepted');setDecisionKey(crypto.randomUUID());}
    setPendingDemoLink(null); setDemoAnnotation(null); setDemoText('');setFeedbackInput(null);setSuggested(null);setPendingFeedback(null);
    if (installationId) {
      try {
        const saved = await load(pending.sessionId);
        const source = saved.sources?.find(item => item.sourceId === annotation.sourceId);
        if (!source?.decisions.some(item => item.recordId === recordId && item.recordDigest === recordDigest && item.state === 'draft'))
          throw new Error();
        setSuggestionNote('Draft linked to your feedback. Choose “Review before accepting” below to check the frame and wording.');
      } catch {
        setHomeCheck('unavailable');
        setError('Your draft was linked, but its status couldn’t be checked. Check saved preferences before continuing.');
      }
    } else setSuggestionNote('The saved teaching is linked to your original private annotation. Review its exact evidence and wording before accepting it.');
  }

  async function suggestTeaching(explicitConsent=false) {
    if (!selected?.token || !previewIsCurrent || !preview || (!questionAnswer && !demoAnnotationIsCurrent) || (!draftConsent&&!explicitConsent) || suggesting) return;
    const source = selected, frame = preview, answer = questionAnswer, demo = demoAnnotation?.value, snapshot = draftSnapshot;
    setSuggesting(true); setSuggestionNote(''); setSuggested(null);
    try {
      await requireCurrentScope();
      if (latestDraft.current !== snapshot) throw Error('The frame or draft changed. No suggestion was requested.');
      const [frameSha256, feedbackSha256] = await Promise.all([teachingDigest(teachingFrame(frame.image)), teachingDigest(new TextEncoder().encode(answer?.rawAnswer ?? demo!.rawAnnotation))]);
      if (latestDraft.current !== snapshot) throw Error('The frame or draft changed. No suggestion was requested.');
      const binding = { sourceId: source.sourceId, sourceSha256: source.metadata.sha256, timeMs: frame.timeMs, frameSha256, feedbackSha256,
        ...(answer ? {questionReceiptId:answer.questions[0].id,questionReceiptDigest:answer.questions[0].receiptDigest}
          : {annotationId:demo!.annotationId,annotationDigest:demo!.annotationDigest}),expectedActiveVersionId:answer?.expectedActiveVersionId ?? demo!.expectedActiveVersionId };
      const { feedbackSha256: _localHash, ...wire } = binding;
      const response = await fetch(`/api/agent-training/teaching-suggestion?sessionId=${encodeURIComponent(session)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store',
        body: JSON.stringify({ ...wire, image: frame.image, ...(answer ? {feedback:answer.rawAnswer} : {mode:'demonstration'}), consent: true }) });
      const value: unknown = await response.json();
      if (!response.ok || !teachingSuggestion(value, binding)) throw Error(teachingFailure(value, response.status));
      setSuggested({ value, snapshot });
      setSuggestionNote(latestDraft.current !== snapshot ? 'Suggestion for a previous frame or edit — not applied. Keep your current draft or request a new suggestion.'
        : value.status === 'insufficient' ? value.reason : 'Review the suggestion before using it. Nothing was saved or admitted.');
    } catch (caught) { setSuggestionNote(caught instanceof Error ? caught.message : 'Suggestion unavailable. Your draft is preserved.'); }
    finally { setSuggesting(false); setDraftConsent(false); }
  }

  async function useSuggestion() {
    if (!suggested?.value.fields || suggested.snapshot !== latestDraft.current) return;
    try {
      await requireCurrentScope();
      if (suggested.snapshot !== latestDraft.current) throw Error('The frame or draft changed. Request a new suggestion.');
      const fields = suggested.value.fields;
      setChosen(fields.chosen); setWhy(fields.why); setProcess(fields.process); setBehavior(fields.desiredBehavior); setCopiedTeachingWording(false);
      appliedSuggestion.current = suggested.value; setSuggested(null); setDecisionKey(crypto.randomUUID());
      setSuggestionNote('Suggestion copied into the editable fields. Review your wording, save the draft, then accept it separately.');
    } catch (caught) { setSuggestionNote(caught instanceof Error ? caught.message : 'The suggestion was not applied.'); }
  }

  async function annotate(narrationFields?:{chosen:string;why:string;process:string;desiredBehavior:string}) {
    if (!selected?.token || !previewIsCurrent || !priorityIsValid || (installationId&&!demoAnnotationIsCurrent)) return;
    const source = selected; const requestedTime = time; const requestedPreview = preview;
    await work('Saving the visual decision draft', async () => {
      const scope = await requireCurrentScope();
      if (!questionAnswer && demoText.trim() && !demoAnnotationIsCurrent) throw Error('Save the annotation for this exact frame and active version before saving its teaching.');
      if (pendingRecordingLink) throw Error('Finish linking the saved recording teaching before saving another.');
      if (pendingDemoLink) throw Error('Finish linking the preserved teaching draft before saving another.');
      const recordingDraft=recording?.suggestion && recording.excerpt.sourceId===source.sourceId && recording.excerpt.targetVersionId===scope.agent.currentVersionId
        && recording.frames.some(f=>f.timeMs===requestedTime && f.image===requestedPreview?.image) ? recording.suggestion : null;
      const demo = !questionAnswer && demoAnnotationIsCurrent ? demoAnnotation!.value : null;
      if (!requestedPreview || requestedPreview.token !== source.token || requestedPreview.timeMs !== requestedTime) throw new TrainingError('training_preview_stale', 'Preview this exact timestamp again before saving.');
      if (questionAnswer && questionAnswer.expectedActiveVersionId !== scope.agent.currentVersionId) throw new TrainingError('training_version_changed');
      if(selectionDirections===null)throw Error('Review which creative direction this teaching applies to before saving.');
      const drafted = await call('annotate', {
        token: source.token, timeMs: requestedTime, idempotencyKey: decisionKey,
        decision: narrationFields||{ chosen, why, process, desiredBehavior: behavior },
        content: {
          relation, properties: [property], mustNotCopy: ['source text', 'source logos', 'protected identity'],
          applicability: { taskFacts: [...selectionConditions.taskFacts], stages: normalizeTrainingStages(stages), exceptions: [...selectionConditions.exceptions], priority: Number(selectionPriority) },
          governance: { rightsBasis: installationId?'permission_granted':'owner_created', rightsReceipt: installationId?'Customer confirms permission for this output and bounded private preference evidence':'Coach confirms ownership and grants bounded evidence use', disclosure: 'owner_private', retentionUntil: retention, deletionPolicy: 'revoke_then_delete_derivatives', consent: true, attribution: '' },
        },
      });
      const answerLink = questionAnswer && drafted.recordId && drafted.recordDigest
        ? { answer: questionAnswer, sessionId: session, recordId: drafted.recordId, recordDigest: drafted.recordDigest } : null;
      if (answerLink) setPendingAnswerLinks(answerLink);
      const demoLink = demo && drafted.recordId && drafted.recordDigest ? {annotation:demo,sessionId:session,recordId:drafted.recordId,recordDigest:drafted.recordDigest} : null;
      if (installationId && (!demoLink || drafted.state !== 'draft' || !UUID.test(demoLink.recordId)
        || !/^[a-f0-9]{64}$/.test(demoLink.recordDigest))) {
        setHomeCheck('unavailable');
        throw new TrainingError('training_decision_unconfirmed', 'Tukido couldn’t verify this draft. Check saved preferences before continuing.');
      }
      if (demoLink) setPendingDemoLink(demoLink);
      const recordingLink=recordingDraft && drafted.recordId && drafted.recordDigest ? {sessionId:session,key:`recording-link:${recordingDraft.suggestionId}:${drafted.recordId}`,body:{action:'link',
        sourceId:source.sourceId,sourceSha256:source.metadata.sha256,expectedActiveVersionId:scope.agent.currentVersionId,suggestionId:recordingDraft.suggestionId,
        suggestionDigest:recordingDraft.suggestionDigest,recordId:drafted.recordId,expectedRecordDigest:drafted.recordDigest}} : null;
      if(recordingLink)setPendingRecordingLink(recordingLink);
      setDecisionKey(crypto.randomUUID()); setPreview(null); setChosen(''); setWhy(''); setProcess(''); setBehavior(''); setCopiedTeachingWording(false); setWordingOpened(false); setSelectionPriority('50');setSelectionConditions({taskFacts:[],exceptions:[]}); setStages(defaultStages(property)); setSuccessorStageExpansion(null);
      // Link first so a failed list refresh cannot strand an unlinked draft.
      if (installationId && demoLink) return linkDemoAnnotation(demoLink);
      const acknowledged=drafted.savedDecision;
      const localReview=narrationFields&&bridge()?.trainingIntakeScopeContractVersion==='1'
        &&acknowledged?.state==='draft'&&acknowledged.recordId===drafted.recordId&&UUID.test(acknowledged.recordId)
        &&acknowledged.recordDigest===drafted.recordDigest&&/^[a-f0-9]{64}$/.test(acknowledged.recordDigest)
        &&acknowledged.content?.anchor?.startMs===requestedTime;
      const saved=localReview?undefined:await load(session);
      if(localReview){
        evidenceRead.current++;
        const append=(s:Source)=>s.sourceId!==source.sourceId?s:{...s,decisions:[...s.decisions.filter(d=>d.recordId!==acknowledged.recordId),acknowledged]};
        setSources(previous=>previous.map(append));
        setSelected(previous=>previous?append(previous):previous);
      }
      if (appliedSuggestion.current) {
        const record = localReview?acknowledged:saved?.sources?.flatMap(s => s.decisions).find(d => d.recordId === drafted.recordId);
        setSuggestionNote(record?.content.derivatives?.[0]?.sha256 === appliedSuggestion.current.binding.frameSha256
          ? 'Saved teaching evidence matches the suggestion frame. The saved text remains your reviewed draft; model authorship is not durably recorded.'
          : 'The draft was saved, but its evidence could not be matched to the suggestion frame. Do not treat the suggestion as describing this saved evidence.');
        appliedSuggestion.current = null;
      }
      if(narrationFields&&drafted.recordId)setPendingNarrationReview({sourceId:source.sourceId,recordId:drafted.recordId});
      if(recordingLink)await linkRecording(recordingLink);

      if (questionAnswer) {
        if (!drafted.recordId || !drafted.recordDigest) throw new TrainingError('question_answer_link_unavailable', 'The draft was saved, but no verifiable teaching identity was returned. Select that existing draft to link the answer.');
        await linkAnswers(answerLink!);
      }
      if (demo) {
        if (!demoLink) throw Error('The teaching draft was saved without a verifiable identity; the raw annotation is preserved.');
        await linkDemoAnnotation(demoLink);
      }


    });
  }

  async function reviewDecision(source: Source, decision: Decision,readOnly=false) {
    if (!source.token) {if(readOnly)setReviewed({source,decision,image:null,readOnly:true});return;}
    await work('Opening the exact saved evidence', async () => {
      await requireCurrentScope();
      if (installationId && !TEACHING_FIELDS.every(key => typeof decision.decision?.[key] === 'string' && decision.decision[key].trim())) {
        throw new TrainingError('training_decision_unconfirmed', 'Tukido couldn’t load the full wording. Reopen the preference before confirming.');
      }
      let image:string|null=null;
      try{
        const result = await call('decisionPreview', { token: source.token, recordId: decision.recordId });
        if (result.recordId !== decision.recordId || result.recordDigest !== decision.recordDigest || !result.image) throw new TrainingError('training_decision_preview_mismatch', 'The saved evidence identity could not be verified.');
        image=result.image;
      }catch(error){if(!readOnly)throw error;}
      if(!readOnly)showTeaching();selectTrainingStep(2);setReviewed({ source, decision, image,readOnly });setAcceptConfirmed(false);setRetireConfirmed(false);setRevokeConfirmed(false);
    });
  }

  function manageDecision(source: Source, decision: Decision) {
    showTeaching();selectTrainingStep(2);setReviewed({ source, decision, image: null }); setAcceptConfirmed(false); setRetireConfirmed(false); setRevokeConfirmed(false);
  }

  // 0519 lists both revoked and discarded records as unavailable. The exact
  // withdrawal receipt plus the same record on a fresh read distinguishes them.
  const [withdrawals, setWithdrawals] = useState<string[]>([]);
  const preferenceKey = (source: Source, decision: Decision) =>
    [session, source.sourceId, decision.recordId, decision.recordDigest].join('/');
  async function verifyPreferenceChange(target: ReviewedDecision, write: Promise<Result>, state: 'accepted'|'retired'|'revoked') {
    const {recordId,recordDigest} = target.decision;
    setReviewed(null);
    setSuggestionNote('');
    try {
      const result = await write;
      if (result.ok !== true || result.state !== state || result.recordId !== recordId || result.recordDigest !== recordDigest
        || !/^[a-f0-9]{64}$/.test(result.receiptDigest || '')) throw new Error();
      // Preserve this acknowledgment only in the current editor. A failed
      // refresh hides history until the same session can be verified again.
      if (state === 'revoked') setWithdrawals(previous => [...previous, preferenceKey(target.source, target.decision)]);
      await requireCurrentScope();
      const saved = await load(session);
      const source = saved.sources?.find(item => item.sourceId === target.source.sourceId);
      const current = source?.decisions.find(item => item.recordId === recordId && item.recordDigest === recordDigest);
      if (!isManagerTrainingCoverage(saved.managerCoverage, currentVersion)
        || (current?.state !== state && !(state === 'revoked' && current?.state === 'unavailable'))) throw new Error();
      setSuggestionNote(state === 'accepted'
        ? 'Private preference saved. Future runs can select it when relevant. This does not confirm use in any run.'
        : state === 'retired' ? 'Stopped for new runs. Existing runs keep their selection.'
        : 'Permission withdrawn. Material already shared with a run cannot be recalled.');
    } catch (error) {
      setHomeCheck('unavailable');
      setError(error instanceof TrainingError && error.reason === 'installation_preference_feedback_required'
        ? 'This draft still needs a link to your feedback. Check saved preferences before continuing.'
        : 'Tukido couldn’t confirm the change. Check saved preferences before trying again.');
    }
  }

  async function acceptReviewed() {
    if (!reviewed?.source.token || !acceptConfirmed || reviewed.decision.state !== 'draft'
      || preferenceUnavailable || (installationId && pendingDemoLink)) return;
    await work('Revalidating source and accepting decision', async () => {
      await requireCurrentScope();
      const accept = () => call('accept', {token: reviewed.source.token, recordId: reviewed.decision.recordId, expectedDigest: reviewed.decision.recordDigest});
      if (installationId) return verifyPreferenceChange(reviewed, accept(), 'accepted');
      // Acceptance changes the candidate material, so an earlier test must not
      // remain visible while its canonical training snapshot is being reread.
      changesRead.current++;setChanges(null);setChangesError('');
      const isolated=bridge()?.trainingIntakeScopeContractVersion==='1';
      try {
        const result=await accept();
        if(isolated){
          if(result.state!=='accepted'||result.recordId!==reviewed.decision.recordId
            ||result.recordDigest!==reviewed.decision.recordDigest||!/^[a-f0-9]{64}$/.test(result.receiptDigest||''))
            throw new TrainingError('training_accept_unconfirmed','The acceptance could not be confirmed. Refresh saved training to check its status.');
          evidenceRead.current++;
          const mark=(source:Source):Source=>source.sourceId!==reviewed.source.sourceId?source:{...source,
            decisions:source.decisions.map(decision=>decision.recordId===result.recordId&&decision.recordDigest===result.recordDigest
              ? {...decision,state:'accepted'}:decision)};
          setSources(previous=>previous.map(mark));
          setSelected(previous=>previous?mark(previous):previous);
        }
        setReviewed(null);
        if(!isolated)await load(session);
        if(questions){if(isolated)void loadQuestions();else await loadQuestions();}
      } finally { if(isolated)void loadChanges();else await loadChanges(); }
    });
  }
  const [applyNote,setApplyNote]=useState('');
  const [explanations,setExplanations]=useState<Record<string,{state:'loading'|'ready'|'error';text:string}>>({});
  const explanationFlights=useRef(new Set<string>());
  async function explainTeaching(record:TrainingChangeRecord){
    const identity=changesIdentity.current,key=`${identity}:${record.recordId}:${record.recordDigest}`;
    if(!session||!record.summary||explanationFlights.current.has(key))return;
    explanationFlights.current.add(key);setExplanations(previous=>({...previous,[key]:{state:'loading',text:''}}));
    try{
      const result=await fetch(`/api/agent-training/explain?sessionId=${encodeURIComponent(session)}`,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({recordId:record.recordId,recordDigest:record.recordDigest})});
      const value=await result.json();if(changesIdentity.current!==identity)return;
      if(value.reason==='teaching_explanation_rate_limited')throw Error(`Explanations are busy. Try again in ${Number.isSafeInteger(value.retryAfter)?value.retryAfter:60} seconds. Your teaching is unchanged.`);
      if(!result.ok||value.ok!==true||value.contractVersion!=='training-teaching-explanation.v1'||value.recordId!==record.recordId||value.recordDigest!==record.recordDigest||typeof value.text!=='string'||!value.text.trim()||value.text.length>2000)
        throw Error('The explanation could not be loaded. Your saved teaching is unchanged.');
      setExplanations(previous=>({...previous,[key]:{state:'ready',text:value.text}}));
    }catch(caught){if(changesIdentity.current===identity)setExplanations(previous=>({...previous,[key]:{state:'error',text:caught instanceof Error?caught.message:'Explanation unavailable.'}}));}
    finally{explanationFlights.current.delete(key);}
  }
  async function changeServingLesson(record:TrainingChangeRecord,action:'add'|'remove',version:string,identity:string){
    let fresh=await loadChanges();if(changesIdentity.current!==identity)throw Error('The coaching session changed.');
    let current=fresh?.records.find(r=>r.recordId===record.recordId&&r.recordDigest===record.recordDigest);
    if(!fresh||!current||!current.summary)throw Error('This learning changed. Refresh before accepting it.');
    if(action==='add'&&!current.included){
      if(current.state==='removed')await mutateChanges('records',{expectedActiveVersionId:version,recordId:current.recordId,expectedRecordDigest:current.recordDigest,expectedSnapshotDigest:fresh.binding.snapshotDigest,action:'undo'},false);
      else if(current.sourceKind==='legacy_evidence'){
        const example=savedExample(current);if(!example?.source.token)throw Error('Open the exact saved example before accepting it.');
        const frame=await call('decisionPreview',{token:example.source.token,recordId:current.recordId});
        if(frame.recordId!==current.recordId||frame.recordDigest!==current.recordDigest||!frame.image||await teachingDigest(teachingFrame(frame.image))!==example.decision.content.derivatives?.[0]?.sha256
          ||decisionImage?.id!==current.recordId||decisionImage.digest!==current.recordDigest||decisionImage.image!==frame.image)throw Error('Review the exact saved frame before accepting this learning.');
        await call('accept',{token:example.source.token,recordId:current.recordId,expectedDigest:current.recordDigest});
        if(changesIdentity.current!==identity)throw Error('The coaching session changed.');await load(session);
      }else await mutateChanges('records',{expectedActiveVersionId:version,recordId:current.recordId,expectedRecordDigest:current.recordDigest,expectedSnapshotDigest:fresh.binding.snapshotDigest,action:'admit'},false);
      fresh=await loadChanges();if(changesIdentity.current!==identity)throw Error('The coaching session changed.');
      current=fresh?.records.find(r=>r.recordId===record.recordId&&r.recordDigest===record.recordDigest&&r.included);
      if(!fresh||!current)throw Error('Saving this learning is unconfirmed. Refresh its status before trying again.');
    }
    const expected=fresh.binding.snapshotDigest;
    const receipt=await mutateChanges('activate',{expectedActiveVersionId:version,expectedSnapshotDigest:expected,testRequestId:null,applicationMode:'without_sample',recordId:record.recordId,recordDigest:record.recordDigest,recordAction:action},false);
    if(changesIdentity.current!==identity)throw Error('The coaching session changed.');
    const after=await loadChanges();if(changesIdentity.current!==identity)throw Error('The coaching session changed.');
    const live=after?.activation?.serving?.activeRecordIds;
    if(action==='add' && live && !live.includes(record.recordId) && after?.binding.snapshotDigest===expected
       && receipt?.reason==='training_text_stage_unsupported')
      throw Error(trainingSnapshotReason('training_text_stage_unsupported'));
    const confirmed=receipt?.ok===true&&receipt.contractVersion==='training-snapshot-activation.v1'&&receipt.workflowVersionId===version&&receipt.sessionId===session
      &&receipt.recordId===record.recordId&&receipt.recordDigest===record.recordDigest&&receipt.recordAction===action&&receipt.candidateSnapshotDigest===expected
      &&UUID.test(receipt.activationId||'')&&/^[a-f0-9]{64}$/.test(receipt.activationDigest||'')&&/^[a-f0-9]{64}$/.test(receipt.snapshotDigest||'');
    if(!confirmed||!live||live.includes(record.recordId)!==(action==='add'))throw Error('The change is unconfirmed. Refresh to check what is live before retrying.');
  }
  async function applyOneLesson(record:TrainingChangeRecord,action:'add'|'remove'='add'){
    if(!session||!currentVersion||busy||changesBusy||versionChanged)return;
    const identity=changesIdentity.current,version=currentVersion;let applied=false;const next=reviewingQueue&&decisionSelection?coachAgent?.decisions[(coachAgent.decisions.findIndex(d=>d.id===decisionSelection.id))+1]:null;
    await work(action==='add'?'Adding this learning':'Removing this learning',async()=>{
      await changeServingLesson(record,action,version,identity);
      setApplyNote(action==='add'?'Added. It applies to your next run.':'Removed from your future runs. Other learnings are unchanged.');
      setChangesError('');applied=true;if(!next)setDecisionSelection(null);setCoachRefresh(n=>n+1);
    });
    if(applied&&next)await openDecision(next,true);
  }
  async function applyMarkedCoaching(receipts:Array<Pick<TrainingChangeRecord,'recordId'|'recordDigest'>>){
    if(!session||!currentVersion||versionChanged||!receipts.length)throw Error('Reopen the current coaching session before applying.');
    const identity=changesIdentity.current,version=currentVersion;
    const fresh=await loadChanges();
    if(!fresh||changesIdentity.current!==identity)throw Error('The saved coaching could not be checked.');
    for(const receipt of receipts){
      const record=fresh.records.find(item=>item.recordId===receipt.recordId&&item.recordDigest===receipt.recordDigest&&item.reviewMark);
      if(!record)throw Error('A saved lesson changed. Reopen the notes before applying.');
      if(!fresh.activation?.serving?.activeRecordIds?.includes(record.recordId)){
        await changeServingLesson(record,'add',version,identity);
      }
    }
    setCoachRefresh(n=>n+1);
  }
  async function openDecision(item:CoachDecision,all=reviewingQueue){
    if(busy||changesBusy||runDirty||recordingDirty||directVoiceDirty){setError('Finish your current note before reviewing another decision.');return;}
    if(item.kind==='feedback'){router.push(trainingAnnotationHref(slug,item.source==='demo_annotation'&&item.sessionId?{kind:'feedback',annotationId:item.id,annotationDigest:item.digest,sessionId:item.sessionId}:{kind:'result',issueId:item.id}));return;}
    const epoch=++decisionReviewEpoch.current;setReviewingQueue(all);setDecisionSelection(item);setDecisionChildBlocked(false);setDecisionCloseNotice('');setDecisionReviewBusy(true);setDecisionReviewError('');setDecisionImage(null);
    try{
      if(currentVersion&&item.versionId!==currentVersion)throw Error('The agent changed. Refresh suggestions before reviewing.');
      if(item.sessionId){
        const scoped=await requireCurrentScope(item.sessionId);if(scoped.agent.currentVersionId!==item.versionId)throw Error('The agent changed. Refresh suggestions.');if(epoch!==decisionReviewEpoch.current)return;
        setSession(item.sessionId);setSessionVersion(item.versionId);const result=await load(item.sessionId);if(epoch!==decisionReviewEpoch.current)return;
        if(item.source==='recording_agent'){
          setAgentProposal(null);setPendingSavedAgentProposal(null);
          const query=new URLSearchParams({operation:'agent-change',sessionId:item.sessionId,expectedActiveVersionId:item.versionId,suggestionId:item.id,suggestionDigest:item.digest});
          const response=await fetch(`/api/agent-training/teaching-suggestion?${query}`,{cache:'no-store'}),value=await response.json();
          if(epoch!==decisionReviewEpoch.current)return;
          if(!response.ok||!savedRecordingAgentProposal(value,{sessionId:item.sessionId,versionId:item.versionId,id:item.id,digest:item.digest}))throw Error('This saved tool proposal is no longer available for this version. Refresh suggestions.');
          setPendingSavedAgentProposal({sessionId:item.sessionId,proposal:value.proposal});
        }
        if(item.kind==='lesson'){
          const example=result.sources?.flatMap(source=>source.decisions.map(decision=>({source,decision}))).find(x=>x.decision.recordId===item.id&&x.decision.recordDigest===item.digest);
          if(example?.source.token){const frame=await call('decisionPreview',{token:example.source.token,recordId:item.id});if(epoch!==decisionReviewEpoch.current)return;
            if(frame.recordId!==item.id||frame.recordDigest!==item.digest||!frame.image||await teachingDigest(teachingFrame(frame.image))!==example.decision.content.derivatives?.[0]?.sha256)throw Error('The exact saved frame could not be verified.');
            setDecisionImage({id:item.id,digest:item.digest,image:frame.image});}
        }
      }
    }catch(e){if(epoch===decisionReviewEpoch.current)setDecisionReviewError(e instanceof Error?e.message:'The saved decision could not load.');}
    finally{if(epoch===decisionReviewEpoch.current)setDecisionReviewBusy(false);}
  }
  async function applyTextDrafts(records:TrainingChangeRecord[]){
    if(!session||!currentVersion||versionChanged||changesBusy||!records.length)return;
    const identity=changesIdentity.current;
    await work('Applying selected training',async()=>{
      let completed=0;setApplyNote('');unconfirmedTextApply.current=null;
      try{for(const record of records){
        if(changesIdentity.current!==identity)throw Error('The agent or training session changed.');
        const fresh=await loadChanges(),current=fresh?.records.find((item:TrainingChangeRecord)=>item.recordId===record.recordId&&item.recordDigest===record.recordDigest);
        if(current?.included){completed++;continue;}
        if(!fresh||!current||current.state!=='suggested'||current.sourceKind==='legacy_evidence'||!current.summary||!['taste','method_preference'].includes(current.category||''))throw Error('A selected teaching changed. Review the current suggestions before applying again.');
        await mutateChanges('records',{expectedActiveVersionId:currentVersion,recordId:record.recordId,expectedRecordDigest:record.recordDigest,expectedSnapshotDigest:fresh.binding.snapshotDigest,action:'admit'},false);
        // A lost acknowledgement does not establish rollback. Read once and
        // confirm only this exact record/digest in the unchanged session.
        if(changesIdentity.current!==identity)return;
        const saved=await loadChanges();if(changesIdentity.current!==identity)return;
        if(!saved?.records.some((item:TrainingChangeRecord)=>item.recordId===record.recordId&&item.recordDigest===record.recordDigest&&item.included))throw Error('A teaching could not be confirmed saved. Refresh to check before retrying.');
        completed++;
      }setApplyNote(`${completed} lesson${completed===1?'':'s'} saved. Apply them now or run a sample first.`);
      }catch(caught){if(changesIdentity.current!==identity)return;
        unconfirmedTextApply.current={identity,records:records.map(({recordId,recordDigest})=>({recordId,recordDigest})),error:caught instanceof Error?caught.message:'Training is unavailable.'};
        setApplyNote(`${completed} of ${records.length} selected lessons confirmed saved. Refresh to check the remaining lessons before retrying.`);throw caught;}
    });
  }
  async function applyVisualDrafts(ids:string[]){
    if(!session||!currentVersion||versionChanged||changesBusy||pendingDemoLink||pendingRecordingLink||pendingAnswerLinks)return;
    const captured=changesIdentity.current,items=ids.map(id=>{
      const source=sources.find(source=>source.decisions.some(decision=>decision.recordId===id&&decision.state==='draft'));
      const decision=source?.decisions.find(decision=>decision.recordId===id&&decision.state==='draft');
      return source?.token&&decision?{source,decision}:null;
    });
    if(items.some(item=>!item)||new Set(ids).size!==ids.length)return;
    await work('Applying selected visual training',async()=>{
      let completed=0;setApplyNote('');
      try{for(const item of items){
        if(changesIdentity.current!==captured)throw Error('The agent or training session changed.');
        await requireCurrentScope();const {source,decision}=item!;
        const frame=await call('decisionPreview',{token:source.token,recordId:decision.recordId});
        if(frame.recordId!==decision.recordId||frame.recordDigest!==decision.recordDigest||!frame.image||await teachingDigest(teachingFrame(frame.image))!==decision.content.derivatives?.[0]?.sha256)
          throw Error('A selected teaching’s exact image could not be verified.');
        await call('accept',{token:source.token,recordId:decision.recordId,expectedDigest:decision.recordDigest});
        const saved=await load(session),confirmed=saved.sources?.flatMap(source=>source.decisions).find(record=>record.recordId===decision.recordId&&record.recordDigest===decision.recordDigest);
        if(confirmed?.state!=='accepted')throw Error('The saved teaching could not be confirmed. Refresh before retrying.');
        completed++;await loadChanges();
      }
      setApplyNote(`${completed} lesson${completed===1?'':'s'} saved. Apply them now or run a sample first.`);
      }catch(caught){setApplyNote(`${completed} of ${items.length} selected lessons confirmed saved. Remaining drafts are preserved; nothing was made live.`);throw caught;}
    });
  }

  async function changeServerStorage(action: 'status' | 'store' | 'withdraw') {
    if (!reviewed || !serverStorageSupported || (action==='store' && (!serverConsent || !reviewed.source.token))
      || (action==='withdraw' && !serverWithdrawal)) return;
    const target=reviewed;
    await work(action==='store'?'Saving this teaching image privately':'Checking this teaching image',async()=>{
      const args=action==='store' ? {action,token:target.source.token,recordId:target.decision.recordId,expectedDigest:target.decision.recordDigest,consent:true}
        : {action,sessionId:session,recordId:target.decision.recordId,expectedDigest:target.decision.recordDigest};
      if(action==='withdraw')invalidateTrainingContinuity();
      const result=await call('serverStorage',args);
      if (result.storage!==null && !isTrainingEvidenceStorage(result.storage,target.decision.recordId,target.decision.recordDigest))
        throw new TrainingError('training_storage_response_invalid','The stored-image status could not be verified.');
      if(action==='store' && (!result.storage?.storedAt || result.storage.withdrawnAt || result.storage.deletedAt))
        throw new TrainingError('training_storage_response_invalid','The image has not been confirmed as stored.');
      setServerStorage(result.storage);setServerConsent(false);setServerWithdrawal(false);
      setServerStorageNote(action==='withdraw' ? result.cleanup==='deleted'?'Server copy removed. The original teaching and local source are unchanged.':'Further access is withdrawn. Server deletion is pending and will retry.'
        : action==='store'?'This exact teaching image is stored privately for your own runs. It is not released to customers.':'');
    });
  }

  async function reduceReviewedAuthority(operation: 'retire' | 'revoke') {
    if (!reviewed || (operation === 'retire' ? !retireConfirmed || reviewed.decision.state !== 'accepted'
      : !revokeConfirmed || !['accepted', 'retired'].includes(reviewed.decision.state))) return;
    await work(operation === 'retire' ? 'Stopping selection in new runs' : 'Withdrawing permission', async () => {
      invalidateTrainingContinuity();
      const request = call(operation, { sessionId: session, recordId: reviewed.decision.recordId, expectedDigest: reviewed.decision.recordDigest });
      if (installationId) return verifyPreferenceChange(reviewed, request, operation === 'retire' ? 'retired' : 'revoked');
      const result = await request;
      if (result.recordId !== reviewed.decision.recordId || result.recordDigest !== reviewed.decision.recordDigest
        || result.state !== (operation === 'retire' ? 'retired' : 'revoked')) throw new TrainingError('training_authority_response_invalid', 'The teaching authority change could not be verified.');
      const acknowledged = reviewed.decision;
      const state: DecisionState = operation === 'retire' ? 'retired' : 'revoked';
      setSources(prior => prior.map(source => ({ ...source, decisions: source.decisions.map(decision =>
        decision.recordId === acknowledged.recordId && decision.recordDigest === acknowledged.recordDigest
          ? { ...decision, state } : decision) })));
      setReviewed(null);
      try { await load(session); if (questions) await loadQuestions(); }
      catch { setError('The change was applied, but the teaching list could not refresh. Reload Training to update the list.'); }
    });
  }

  async function setReviewedDelivery(mode: DeliveryMode) {
    if (!reviewed || reviewed.decision.state !== 'accepted' || versionChanged
      || !['accepted', 'rejected'].includes(reviewed.decision.content.relation)
      || (reviewed.decision.deliveryMode || 'on_question') === mode) return;
    const decision = reviewed.decision;
    const pending = pendingDelivery.current;
    // Retain one request key after an uncertain response; a later toggle is a new event.
    const key = pending?.sessionId === session && pending.recordId === decision.recordId
      && pending.digest === decision.recordDigest && pending.mode === mode ? pending.key : crypto.randomUUID();
    pendingDelivery.current = { sessionId: session, recordId: decision.recordId, digest: decision.recordDigest, mode, key };
    await work('Updating teaching delivery for new runs', async () => {
      await requireCurrentScope();
      let result: Result;
      try {
        result = await call('delivery', { sessionId: session, recordId: decision.recordId,
          expectedDigest: decision.recordDigest, mode, idempotencyKey: key });
      } catch (caught) {
        if (caught instanceof TrainingError && caught.reason === 'competence_not_accepted') {
          throw new TrainingError(caught.reason, 'Stage-start delivery requires a current accepted positive or negative full-frame PNG teaching, without a selected region. Reload Training to check its status. Your existing teaching is unchanged.');
        }
        throw caught;
      }
      if (result.recordId !== decision.recordId || result.recordDigest !== decision.recordDigest
        || result.mode !== mode || !/^[a-f0-9]{64}$/.test(result.receiptDigest || '')) {
        throw new TrainingError('training_delivery_response_invalid', 'The delivery change could not be verified. Retry to check this same request.');
      }
      const acknowledged = { ...decision, deliveryMode: mode, deliveryReceiptDigest: result.receiptDigest! };
      setSources(prior => prior.map(source => ({ ...source, decisions: source.decisions.map(item =>
        item.recordId === decision.recordId && item.recordDigest === decision.recordDigest ? acknowledged : item) })));
      setReviewed(prior => prior?.decision.recordId === decision.recordId && prior.decision.recordDigest === decision.recordDigest
        ? { ...prior, decision: acknowledged } : prior);
      pendingDelivery.current = null;
      try { await load(session); }
      catch { setError('Delivery was updated for new runs, but the teaching list could not refresh. The acknowledged setting is shown below.'); }
    });
  }

  async function discardDraft(draft: LocalDraft) {
    await work('Discarding the local draft', async () => {
      await call('discardDraft', { token: draft.token, ...(draft.key ? { decisionKey: draft.key } : {}) });
      if (session) await load(session);
    });
  }

  async function chatAction(action:string,binding:{versionId:string;sourceId:string|null;sourceSha256:string|null}) {
    if(versionChanged||binding.versionId!==currentVersion||binding.sourceId!==(selected?.sourceId||null)
      ||binding.sourceSha256!==(selected?.metadata.sha256||null)||busyRef.current)return;
    try {await requireCurrentScope();}catch(e){setError(e instanceof Error?e.message:'The current agent could not be verified.');return;}
    if(action==='test_agent'&&changes){selectTrainingStep(3);currentTraining();setView('start');requestAnimationFrame(()=>document.querySelector('[aria-label="Test this update"]')?.scrollIntoView({block:'center',behavior:'smooth'}));return;}
    if(action==='analyse_tool_method'||action==='analyse_taste'){
      const agent=action==='analyse_tool_method';
      if(!annotationTarget&&selected&&session){const registered=[...recordingSources.current.entries()].find(([,source])=>source.sourceId===binding.sourceId&&source.sessionId===session&&source.version===currentVersion);if(registered){const recordingId=registered[0].split(':').at(-1)!;setNarrationRequest({recordingId,momentId:null,purpose:agent?'agent':'taste'});router.push(trainingAnnotationHref(slug,{kind:'recording',recordingId,sessionId:session,sourceId:selected.sourceId}));return;}setSuggestionNote('Review the separate recording-analysis consent in More options, then choose its analysis action. Chat has not sent the recording or started analysis.');router.push(trainingAnnotationHref(slug,{kind:'image',sourceId:selected.sourceId,sessionId:session,details:true}));return;}
      if(!(agent?agentAnalysisConsent:recordingConsent)){
        if(activeRecordingId&&recordingSources.current.get(`${session}:${currentVersion}:${activeRecordingId}`)?.sourceId===binding.sourceId){setNarrationRequest({recordingId:activeRecordingId,momentId:null,purpose:agent?'agent':'taste'});return;}
        setSuggestionNote('Review the recording-analysis consent below, then choose its analysis action. Chat has not sent the recording or started analysis.');
        reveal('recording-analysis');return;
      }
      await findRecordingTeaching(agent);return;
    }
    if(action==='review_teaching'&&selected){
      const d=selected.decisions.find(d=>d.state==='draft')||selected.decisions.find(d=>d.state==='accepted');
      if(d){await reviewDecision(selected,d);return;}
    }
    const id=action==='review_method'?'training-chat-methods':action==='review_agent_update'&&agentProposal?'recording-tool-proposal':'recording-analysis';
    if(action==='review_method')revealTrainingElement(id);else reveal(id);
    if(action==='review_agent_update')setSuggestionNote('Review the recording proposal, exact method and agent-change confirmation below. Nothing has been queued by chat.');
  }

  function discardFeedbackSuggestion(){setRelation('accepted');setDemoText('');setDemoAnnotation(null);setSuggested(null);setPendingFeedback(null);setFeedbackInput(null);setFeedbackCategoryConfirmed(false);setDecisionKey(crypto.randomUUID());setSuggestionNote('Suggestion discarded. Your original private feedback remains saved.');}
  const directionScopeControls=()=><><TrainingDirectionLabel scope={selectionDirections}/>{declaredDirections.length>0&&<label className="mt-3 block">Creative direction<select aria-label="Teaching creative direction" disabled={!!busy||suggesting||versionChanged} value={selectionDirections===null?'unresolved':selectionDirections?.[0]||''} onChange={e=>{const direction=e.target.value as TrainingCreativeDirection;setSelectionConditions(current=>({...current,taskFacts:[...current.taskFacts.filter(fact=>!/^\s*creative[\s_-]*direction/i.test(fact)),...trainingDirectionFacts(direction?[direction]:[])]}));setDecisionKey(crypto.randomUUID());}}>{selectionDirections===null&&<option value="unresolved" disabled>Choose where this lesson applies</option>}<option value="">All directions</option>{declaredDirections.map(direction=><option key={direction} value={direction}>{direction}</option>)}</select></label>}</>;
  const learningScopeControls=(feedback=false)=><details className="text-secondary text-ink-400"><summary>Where this learning applies</summary>{directionScopeControls()}<label className="mt-3 block">Category<select disabled={!!busy||suggesting||versionChanged} value={feedback&&!feedbackCategoryConfirmed?'':property} onChange={e=>{const value=e.target.value as TrainingPropertyCode;setProperty(value);if(!feedback||!feedbackCategoryConfirmed)setStages(deriveTrainingStages(value));setDecisionKey(crypto.randomUUID());if(feedback)setFeedbackCategoryConfirmed(true);}}>{feedback&&<option value="" disabled>Choose a category</option>}{TRAINING_PROPERTY_CODES.map(p=><option key={p} value={p}>{trainingPropertyLabel(p)}</option>)}</select></label><label className="mt-3 block">Example type<select disabled={!!busy||suggesting||versionChanged} value={relation} onChange={e=>{setRelation(e.target.value as TrainingRelation);setDecisionKey(crypto.randomUUID());}}>{TRAINING_RELATIONS.map(r=><option key={r} value={r}>{relationLabel(r)}</option>)}</select></label>{TRAINING_STAGE_OPTIONS.map(option=><label key={option.value} className="mt-2 flex gap-2"><input type="checkbox" disabled={!!busy||suggesting||versionChanged} checked={stages.includes(option.value)} onChange={()=>toggleStage(option.value)}/>{option.label}</label>)}</details>;
  const visualDraftItems=sources.flatMap(source=>source.decisions.filter(decision=>decision.state==='draft'&&![...extractionProgress.current.values()].some(progress=>progress.record?.recordId===decision.recordId&&!progress.linked)&&!!source.token&&!!decision.content.derivatives?.[0]?.sha256&&normalizeTrainingStages(decision.content.applicability?.stages).length>0).map(decision=>({source,decision})));
  const hiddenDraftIds=sources.flatMap(source=>source.decisions.filter(decision=>decision.state==='draft').map(decision=>decision.recordId));
  const textPending=changes?.records.filter(record=>!hiddenDraftIds.includes(record.recordId)&&trainingTextSelectable(record)).length||0;
  const unappliedCount=visualDraftItems.filter(({decision})=>visualTeachingSelectable({relation:decision.content.relation,category:decision.content.properties.join(', ')})).length+textPending+(runPending.identity===`${session}:${currentVersion}`?runPending.count:0);
  const attentionCards=[

    ...(trainingStep===1&&!unappliedCount&&!versionChanged&&changes&&(changes.activation?.serving?.candidateDiffers===true||continuity.state==='available'||directCarryPending===changesIdentity.current)?[{
      key:'pending-training-test',title:'Training update ready',description:'Apply saved lessons directly or try them in a sample first.',
      label:'Open Apply & Test',optional:false,action:()=>selectTrainingStep(3),
    }]:[]),
    ...(preservedWorkCount>0?[{key:`recovery:${preservedWorkCount}`,title:'Finish saved work',description:'An upload or teaching on this Mac needs another look.',label:'Review saved work',optional:true,action:()=>openTrainingHistory('training-recovery')}]:[]),
    ...(homeCheck==='stale'?[{key:'readiness-version',title:'Agent version changed',description:'Reload training to check the current version.',label:'Reload training',optional:false,action:()=>window.location.reload()}]:[]),
    ...(homeCheck==='unavailable'?[{key:'readiness-check',title:'Saved training couldn’t be checked',description:'Your lessons are still saved. Try checking them again.',label:'Retry check',optional:false,action:()=>setTrainingStatusRefresh(value=>value+1)}]:[]),
    ...(readinessNeedsAttention?[{key:'readiness',title:'Check training setup',description:'Some saved lessons need attention before they can guide this agent.',label:'Check setup',optional:false,action:()=>reveal('training-readiness')}]:[]),

  ];
  const preparedQuestionAnswer=questionAnswer?<div className="rounded border border-brand-500 p-3 space-y-2">
        <h3>Add visual context to your answer</h3>
        <blockquote className="text-reading whitespace-pre-wrap">{questionAnswer.rawAnswer}</blockquote>
        <p className="text-reading">Your answer will be saved with the lesson. Add an example, then review the teaching before applying it.</p><button type="button" disabled={!!busy||suggesting||!!pendingAnswerLinks} onClick={cancelQuestionAnswer}>Cancel lesson draft</button>{pendingAnswerLinks&&<div role="status" className="space-y-2"><p>{currentVersion!==pendingAnswerLinks.answer.expectedActiveVersionId?'The agent changed after this lesson draft was saved. Its answer link belongs to the earlier version and cannot be applied here.':'Your lesson draft is saved. Its answer link needs another try.'}</p><button disabled={!!busy||currentVersion!==pendingAnswerLinks.answer.expectedActiveVersionId} onClick={()=>work('Linking the preserved answer',()=>linkAnswers(pendingAnswerLinks))}>Retry saving this answer</button></div>}
        <div className="flex flex-wrap gap-3"><button type="button" disabled={!!busy||!!pendingAnswerLinks} onClick={requestTrainingUpload}>Upload an example</button>{sources.some(source=>source.token)&&<label className="block">Choose a saved example<select aria-label="Choose a saved example" value="" disabled={!!busy||!!pendingAnswerLinks} onChange={event=>{const source=sources.find(source=>source.sourceId===event.target.value);if(source)openSourceAnnotation(source);}}><option value="">Select video or image</option>{sources.filter(source=>source.token).map((source,index)=><option key={source.sourceId} value={source.sourceId}>{source.localName||`Example ${index+1}`}</option>)}</select></label>}</div><TrainingDetails title="Use an existing lesson instead"><label>Or link an existing teaching that already expresses this answer<select value={linkRecordId} disabled={!!busy||!session||!sources.some(source=>source.decisions.some(d=>['draft','accepted'].includes(d.state)))} onChange={event => setLinkRecordId(event.target.value)}><option value="">Choose a saved draft or teaching</option>{sources.flatMap(source => source.decisions.filter(d => ['draft', 'accepted'].includes(d.state)).map(d => <option key={d.recordId} value={d.recordId}>{shortId(d.recordId)} · {d.state} · {d.content.summary.slice(0, 80)}</option>))}</select></label>
        <p>{!session?'Add an example to start a training session first.':!sources.some(source=>source.decisions.some(d=>['draft','accepted'].includes(d.state)))?'No saved lessons are available in this training session yet.':''}</p><p className="text-reading">Linking preserves the existing teaching; it does not edit its text or evidence. This also resumes a draft saved before an interrupted answer link.</p>
        <button disabled={!!busy || !linkRecordId || sessionVersion !== questionAnswer.expectedActiveVersionId} onClick={linkExistingTeaching}>Link answer to selected teaching</button></TrainingDetails>
      </div>:null;
  const reviewedIntake=intakeReview?.sessionId===session&&intakeReview.plan.versionId===currentVersion
    &&(!intakeReview.recordingId||intakeReview.recordingId===activeRecordingId)&&!versionChanged?intakeReview:null;
  async function sendIntakeRequest(body:object) {
    const identity=changesIdentity.current;
    const response=await fetch(`/api/agent-training/teaching-suggestion?sessionId=${encodeURIComponent(session)}`,{
      method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
    });
    const result=await response.json();
    if(identity!==changesIdentity.current||!response.ok||result?.ok!==true)
      throw Error('Tukido couldn’t confirm this request. Check the active agent and try again.');
    return result;
  }
  async function inspectIntakeLesson(record:NonNullable<typeof intakeLesson>) {
    if(!currentVersion||!session||versionChanged)return;
    setIntakeLesson(null);
    setIntakeStatus('Checking the saved lesson against your agent’s steps and tools…');
    try{
      const result=await sendIntakeRequest({mode:'intake-saved-lesson',expectedActiveVersionId:currentVersion,
        consent:true,recordId:record.recordId,recordDigest:record.recordDigest});
      const plan=readIntakePlan(result.intakePlan,currentVersion);
      if(plan){setIntakeReview({plan,sessionId:session});setIntakeStatus('');}
      else setIntakeStatus('This lesson doesn’t suggest a step or tool change.');
    }catch(caught){setIntakeStatus(caught instanceof Error?caught.message:'The saved lesson could not be checked.');}
  }
  async function loadSavedIntakes() {
    if(!session||!currentVersion||versionChanged)return;
    const version=currentVersion,identity=changesIdentity.current;
    setIntakeStatus('Loading saved agent changes…');
    try{
      const result=await sendIntakeRequest({mode:'intake-list',expectedActiveVersionId:version,consent:true,methodContract:METHOD_CONTRACT});
      const plans=Array.isArray(result.plans)?result.plans.flatMap((value:unknown)=>{const plan=readIntakePlan(value,version);return plan?[plan]:[];}):[];
      setSavedIntakes({identity,plans});
      setIntakeStatus('');
    }catch(caught){setIntakeStatus(caught instanceof Error?caught.message:'Saved agent changes couldn’t load.');}
  }
  const intakePanel=reviewedIntake&&<TrainingIntakePlan key={reviewedIntake.plan.planId} plan={reviewedIntake.plan}
    disabled={!!busy||runContext?.revisePending===true||!runContext||runContext.statusUnavailable===true}
    onClose={()=>setIntakeReview(null)} onQueue={async selected=>{
      const result=await sendIntakeRequest({mode:'intake-queue',expectedActiveVersionId:reviewedIntake.plan.versionId,consent:true,methodContract:METHOD_CONTRACT,
        planId:reviewedIntake.plan.planId,planDigest:reviewedIntake.plan.planDigest,selected});
      if(result.application!=='edit_queued'||!UUID.test(result.requestId))throw Error('Tukido couldn’t confirm the queued change.');
    }}/>;
  const activeAnalysis=!versionChanged&&automaticReview?.recordingId===activeRecordingId?automaticReview:null;
  const analysisInProgress=activeAnalysis&&['queued','narration','screenshots'].includes(activeAnalysis.phase);
  const narratedLesson=activeAnalysis?.phase==='review'&&!activeAnalysis.frames&&recording?.purpose==='taste'?recording.suggestion:null;
  const analysisLesson=activeAnalysis?.lesson||narratedLesson;
  const lessonFrame=analysisLesson&&(activeAnalysis?.frames||recording?.frames)?.[analysisLesson.frameIndex];
  const recordingReviewPanel=activeAnalysis&&<div aria-label="Recording analysis" className="space-y-3">
    {analysisInProgress&&<div role="status" className="rounded-xl border border-ink-800 p-4 text-secondary">
      <p className="font-medium">{activeAnalysis.phase==='screenshots'?'Reviewing screenshots…':activeAnalysis.phase==='narration'?'Analyzing narration…':'Preparing your video for analysis…'}</p>
      <p className="mt-1 text-ink-400">Allow 2–3 minutes for longer videos. You can still play the recording.</p>
    </div>}
    {activeAnalysis.message&&<p role="status" className="text-reading text-ink-300">{activeAnalysis.message}</p>}
    {reviewedIntake?.recordingId&&intakePanel}
    {analysisLesson&&lessonFrame&&<RecordingLearningReview key={`${activeRecordingId}:${lessonFrame.frameSha256}`} fields={analysisLesson.fields} frame={lessonFrame}
      origin={activeAnalysis.frames?'screenshots':'narration'} scope={learningScopeControls()}
      disabled={!!busy||versionChanged||recordingDirty||!!pendingRecordingLink||!previewIsCurrent||preview?.image!==lessonFrame.image||!stages.length}
      onReview={fields=>void annotate(fields)}/>}
    {narratedLesson&&recording&&<details className="text-secondary text-ink-400"><summary>What Tukido heard</summary><p className="text-reading mt-2 whitespace-pre-wrap">{recording.excerpt.text}</p></details>}
    {pendingRecordingLink&&<button type="button" disabled={!!busy} onClick={()=>work('Linking the saved recording teaching',()=>linkRecording(pendingRecordingLink))}>Retry saving the recording link</button>}
  </div>;
  const recordingToolPanel=agentProposal && <section id="recording-tool-proposal" aria-label="Proposed tool update" className="rounded border border-brand-500 p-3 space-y-3">
          <h4>Proposed agent update — not applied</h4>
          <p className="text-secondary text-ink-400">Source: {sources.find(source=>source.sourceId===agentProposal.binding.sourceId)?.localName||'Saved recording'} · {shortId(agentProposal.binding.sourceSha256)}{activeRecordingId&&recordingSources.current.get(`${session}:${currentVersion}:${activeRecordingId}`)?.sourceId!==agentProposal.binding.sourceId?' · From a previously selected recording':''}</p>
          <p>{agentProposal.capability==='higgsfield_image_to_video'?'Higgsfield image-to-video as an optional media tool. Keeps the existing VEED presenter-background method.':agentProposal.capability==='presenter_background_removal'?'VEED background removal at Build. Requires this agent’s authorized, signed-in browser access; not an API connection.':'Web reference research at Planning.'} Tool use is conditional; assessing need and recording the decision is required.</p>
          <p className="text-reading whitespace-pre-wrap">{agentProposal.proposedChange}</p>
          {agentProposal.limitations.length>0&&<ul>{agentProposal.limitations.map((item,index)=><li key={index}>{item}</li>)}</ul>}
          <p className="text-reading">Private taste is saved and accepted separately above. If you want that teaching on this version, finish its admission before requesting the edit. After the edit lands, use the existing compatible-training adoption action; merely opening a successor session does not activate old teaching.</p>
          <p className="text-reading">Only the generic capability instruction goes to Edit Agent. Your recording, transcript, example identities and taste wording stay out of that request. Normal Edit Agent automatically applies the generated revision after you approve this instruction; it does not show a separate generated-diff approval screen. Review the resulting definition before testing. A queued request is not a new version or proof that the tool was used.</p>
          {agentProposal.methodSelection==='agent_change_required'?<p className="text-reading">Review this capability update to add the missing Higgsfield step. Your existing VEED method stays in place.</p>:<>
          <p className="text-reading">Prepare a generic operating method for review. Only platform-written capability instructions go to the model; your recording and taste stay separate. The result is a private draft.</p>
          {!agentChange&&<button disabled={!!busy||versionChanged} onClick={draftMethod}>{method?'Refresh reviewed operating method':'Draft baseline operating method'}</button>}
          {method&&<section className="space-y-2"><h4>{method.name} · {method.status} · {method.scope}</h4>
            <p>Original draft model: {method.model||'not recorded'} · exact current body {shortId(method.contentDigest)}. Later edits may have changed the draft.</p>
            <details><summary>Review the exact operating method</summary><pre className="whitespace-pre-wrap break-words text-reading">{method.content}</pre></details>
            <Link href={`/skills/${method.slug}`}>Review and activate this operating method</Link>
            <p className="text-reading">After using the existing activation action, refresh here. A public agent also requires the generic method to be publicly available; its private teachings are never included.</p></section>}
          </>}
          {!agentChange&&<><label className="flex gap-2"><input type="checkbox" checked={agentChangeConfirmed} onChange={event=>setAgentChangeConfirmed(event.target.checked)} />{agentProposal.methodSelection==='agent_change_required'?'Request this capability update through normal Edit Agent. Preserve the existing methods.':'Request this capability and operating-method update through normal Edit Agent. Preserve the remaining contracts and permissions.'}</label>
            <button disabled={!!busy||versionChanged||!agentChangeConfirmed||agentProposal.methodSelection!=='agent_change_required'&&method?.status!=='active'} onClick={queueAgentChange}>Request this agent update</button>
            <button disabled={!!busy||versionChanged} onClick={()=>{setAgentProposal(null);setPendingSavedAgentProposal(null);if(decisionSelection?.source==='recording_agent')setDecisionSelection(null);setRecording(null);setMethod(null);setAgentChangeConfirmed(false);setSuggestionNote('The local proposal was discarded. Its saved evidence and any operating-method draft remain in Training history and the method library.');}}>{decisionSelection?.source==='recording_agent'?'Decide later':'Discard this tool proposal'}</button></>}
          {agentChange&&<div role="status"><p>Edit request {shortId(agentChange.requestId)} · {agentChange.status}. The agent update is not yet verified.</p>
            {agentChange.warning&&<p>{agentChange.warning}</p>}<Link href={`/workflows/${slug}?source=generated`}>Review the agent’s edit status</Link></div>}
        </section>;
  const manualEditor=<>
    {selected && <section hidden={Boolean(!installationId&&(!annotationTarget&&directSource||activeRunId||activeRecordingId&&selected&&recordingSources.current.get(`${session}:${currentVersion}:${activeRecordingId}`)?.sourceId===selected.sourceId))} id="recording-analysis" className={`rounded border border-ink-700 p-4 space-y-4 ${legacyControls}`}><h2>Timestamped visual decision</h2>{successorStageExpansion && <section role="status" className="rounded border border-brand-500 p-3 space-y-2"><h3 className="font-semibold">Successor stage diff</h3><p>The predecessor stages were preserved exactly. This active Agent requires this decision at: {successorStageExpansion.required.length ? successorStageExpansion.required.map(trainingStageLabel).join(', ') : 'no additional stages'}.</p>{successorStageExpansion.missing.length > 0 ? <><p>Still missing: {successorStageExpansion.missing.map(trainingStageLabel).join(', ')}. They have not been added automatically.</p><button type="button" disabled={!!busy} onClick={addRequiredSuccessorStages}>Add required stages to this successor draft</button></> : <p>All required stages are now explicitly selected. Preview and accept the new digest separately.</p>}</section>}<fieldset disabled={!!busy || versionChanged} className="space-y-4"><legend className="sr-only">Choose and explain an exact visual decision</legend><label className="block">Frame timestamp<input className="block w-full" type="range" min="0" max={Math.max(0, selected.metadata.durationMs - 1)} step="1" value={time} aria-valuetext={formatTrainingTime(time)} onChange={(event) => changeTime(Number(event.target.value))} /></label><div className="flex flex-wrap items-end gap-2"><label>Exact timestamp in milliseconds<input className="block rounded bg-ink-900 border p-2" type="number" min="0" max={Math.max(0, selected.metadata.durationMs - 1)} value={time} onChange={(event) => changeTime(Number(event.target.value))} /></label>{[-1000, -100, 100, 1000].map((delta) => <button type="button" key={delta} onClick={() => changeTime(time + delta)}>{delta > 0 ? '+' : '−'}{Math.abs(delta)} ms</button>)}</div><p aria-live="polite">Selected time {formatTrainingTime(time)} of {formatTrainingTime(selected.metadata.durationMs)}</p><button type="button" onClick={showPreview}>Preview this exact frame</button>{previewIsCurrent && preview?.image && <img src={preview.image} alt={`Training source frame at ${formatTrainingTime(preview.timeMs)}`} className="w-full" />}
      <label className="block">Evidence relation<select value={relation} onChange={(event) => { setRelation(event.target.value as TrainingRelation); setSuccessorStageExpansion(null); setDecisionKey(crypto.randomUUID()); }}>{TRAINING_RELATIONS.filter(item=>!installationId||['accepted','rejected'].includes(item)).map((item) => <option key={item} value={item}>{relationLabel(item)}</option>)}</select></label><label className="block">Visual property<select value={property} onChange={(event) => { const next = event.target.value as TrainingPropertyCode; setProperty(next); setStages(defaultStages(next)); setSuccessorStageExpansion(null); setDecisionKey(crypto.randomUUID()); }}>{TRAINING_PROPERTY_CODES.map((item) => <option key={item} value={item}>{trainingPropertyLabel(item)}</option>)}</select></label>
      <label className="block">Selection priority<input className="block rounded bg-ink-900 border p-2" type="number" min="0" max="100" step="1" value={selectionPriority} aria-describedby="training-priority-help" aria-invalid={!priorityIsValid} onChange={(event) => { setSelectionPriority(event.target.value); setDecisionKey(crypto.randomUUID()); }} /></label>
      <p id="training-priority-help" className="text-reading">50 is normal. Prefer this example by choosing a higher number, up to 100. Higher priorities rank first among eligible examples for the same quality property and relation; equal priorities retain the existing tie-break. This does not widen eligible stages or properties, guarantee selection, or override checks, criteria or facts. Saved decisions stay immutable; changing a preference requires a new reviewed and accepted draft.</p>
      {!priorityIsValid && <p role="alert">Choose a whole-number priority from 0 to 100.</p>}
      {!installationId && recordingSupported && selected.metadata.mediaType==='video/mp4' && selected.metadata.durationMs<=600000 && <section className="rounded border border-ink-700 p-3 space-y-3">
        <h3>Learn from this recording</h3>
        <label className="flex gap-2"><input type="checkbox" checked={recordingConsent} onChange={event=>setRecordingConsent(event.target.checked)} />Recognize narration locally, then send the whole transcript and 12 storyboard frames to Anthropic Claude Haiku 5.5 to locate one visual preference; send its excerpt and three exact frames for an editable suggestion. The selected excerpt and lineage are kept in the private append-only Training history. Nothing is automatically admitted.</label>
        <button disabled={!!busy || suggesting || !recordingConsent || !selected.token || versionChanged || !!pendingRecordingLink} onClick={()=>findRecordingTeaching()}>Find teaching in recording</button>
        <label className="flex gap-2"><input type="checkbox" checked={agentAnalysisConsent} onChange={event=>setAgentAnalysisConsent(event.target.checked)} />Separately analyze tool use: send this recording’s recognized transcript and 12 storyboard frames to Anthropic Claude Haiku 5.5, then the selected excerpt and three frames, to suggest a capability change. Keep the suggestion and private source link in Training. This does not grant tool access, apply an agent change, or admit a teaching.</label>
        <label className="flex items-center gap-2">Tool method
          <select value={agentCapability} disabled={!!busy||suggesting||!!agentChange} onChange={event=>{setAgentCapability(event.target.value as typeof agentCapability);setAgentProposal(null);setMethod(null);setRecording(null);setAgentChangeConfirmed(false);}}>
            <option value="auto">Detect from this recording</option><option value="web_reference_research">Web reference research</option>
            <option value="presenter_background_removal">VEED presenter background</option><option value="higgsfield_image_to_video">Higgsfield image to video</option>
          </select>
        </label>
        <button disabled={!!busy||suggesting||!agentAnalysisConsent||!selected.token||versionChanged||!!pendingRecordingLink||!!agentChange} onClick={()=>findRecordingTeaching(true)}>Suggest tool and method update</button>
        {recording && <>
          <p>Recognized narration (Desktop-reported ASR, not a verified owner quote): {formatTrainingTime(recording.excerpt.startMs)}–{formatTrainingTime(recording.excerpt.endMs)}</p>
          <blockquote className="text-reading whitespace-pre-wrap">{recording.excerpt.text}</blockquote>
          <div className="grid gap-3 md:grid-cols-3">{recording.frames.map((frame,index)=><figure key={index}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={frame.image} alt={`Recording evidence ${index+1}`} />
            <figcaption>{formatTrainingTime(frame.timeMs)}{recording.suggestion?.frameIndex===index?' · Model choice':''}</figcaption>
            <button disabled={!!busy} onClick={()=>{setTime(frame.timeMs);setPreview({token:selected.token!,timeMs:frame.timeMs,image:frame.image});setDecisionKey(crypto.randomUUID());setSuggested(null);appliedSuggestion.current=null;
              if(recording.suggestion?.frameIndex!==index){setChosen('');setWhy('');setProcess('');setBehavior('');setSuggestionNote('Different offered frame selected. Draft manually for this frame; the model fields have been cleared.');}}}>Use this frame</button>
          </figure>)}</div>
          {!recording.suggestion && !(recording.purpose==='agent'&&agentProposal) && <button disabled={!!busy||!(recording.purpose==='agent'?agentAnalysisConsent:recordingConsent)} onClick={retryRecordingDraft}>Request draft from this excerpt only</button>}
          {recording.purpose==='agent'&&!recording.frameRecipeDigest&&!recording.suggestion&&<button disabled={!!busy||!recordingConsent} onClick={()=>work('Drafting private taste separately',async()=>{await requestRecordingDraft(recording,draftSnapshot,false);})}>Draft a separate taste teaching from this excerpt</button>}
          {recording.suggestion && <><dl>{TEACHING_FIELDS.map(key=><div key={key}><dt>{key}</dt><dd>{recording.suggestion!.fields[key]}</dd></div>)}</dl>
            <p className="text-reading">Preference inferred from recognized narration; review for ASR mistakes. Stills do not establish motion or a tool procedure.</p>
            <button disabled={!!busy || !previewIsCurrent || preview?.image!==recording.frames[recording.suggestion.frameIndex].image} onClick={useRecordingSuggestion}>Use recording suggestion in editable fields</button></>}
        </>}
      </section>}
      {pendingRecordingLink && <button disabled={!!busy} onClick={()=>work('Linking the saved recording teaching',()=>linkRecording(pendingRecordingLink))}>Retry recording link</button>}
      <fieldset className="rounded border border-ink-700 p-3 space-y-2"><legend className="font-semibold">When may the Manager use this decision?</legend><p className="text-reading">Suggested from the selected visual property. Narrow or expand it deliberately. Planning must be selected for this evidence to guide decisions before tools, generation, or paid actions.</p><div className="grid gap-2">{TRAINING_STAGE_OPTIONS.filter(option=>!installationId||['planning','build'].includes(option.value)).map((option) => <label key={option.value} className="flex gap-3"><input type="checkbox" checked={stages.includes(option.value)} onChange={() => toggleStage(option.value)} /><span><span className="block">{option.label}</span><span className="block text-secondary text-ink-400">{option.help}</span></span></label>)}</div><p className="text-secondary text-ink-500">Routing contract {TRAINING_STAGE_ROUTING_VERSION}</p></fieldset>
      <section className="rounded border border-brand-500 p-3 space-y-2" aria-labelledby="teaching-suggestion-heading">
        <h3 id="teaching-suggestion-heading">{installationId?"Your feedback and its source":"Optional teaching suggestion"}</h3>
        <p className="text-reading">Use this exact frame and your annotation to draft editable visual guidance. A still cannot demonstrate motion, narration timing or a tool procedure. Manual drafting remains available.</p>
        {!questionAnswer && <div className="space-y-2">
          <label className="block">{installationId?"Your exact feedback (label any suggested wording separately)":"What should this demonstration teach?"}<textarea className="block w-full rounded bg-ink-900 border p-2" maxLength={2000} value={demoText} onChange={event => setDemoText(event.target.value)} /></label>
          <p className="text-reading">Your complete annotation is saved privately before drafting. Only reviewed, admitted guidance can later reach a worker. This analyzes a selected frame, not the recording's audio or full sequence.</p>
          <button type="button" disabled={!!busy || suggesting || !!pendingDemoLink || !previewIsCurrent || !demoText.trim() || demoAnnotationIsCurrent} onClick={saveDemoAnnotation}>{installationId?"Save feedback source":"Save demonstration annotation"}</button>
          {demoAnnotationIsCurrent && <p>Saved annotation {shortId(demoAnnotation?.value.annotationId)} · {shortId(demoAnnotation?.value.annotationDigest)}.</p>}
        </div>}
        {!installationId && <><label className="flex gap-2"><input type="checkbox" checked={draftConsent} onChange={event => setDraftConsent(event.target.checked)} />{questionAnswer ? 'Send this frame, the recorded question and my answer' : 'Send this frame and my saved demonstration annotation'} to Anthropic Claude Haiku 5.5 for this suggestion.</label>
        <button type="button" disabled={suggesting || !draftConsent || (!questionAnswer && !demoAnnotationIsCurrent) || !previewIsCurrent || !preview?.image || !!busy} onClick={()=>void suggestTeaching()}>{suggesting ? 'Drafting suggestion…' : 'Suggest teaching from this frame'}</button>
        <p className="text-reading">Nothing is automatically saved or admitted. Frame bytes are sent for this call; Tukido does not store them through this operation. The suggestion and its model attribution are not retained as a separate record.</p>
        {suggested && <div className="space-y-2"><p className="text-reading">Drafted by {suggested.value.model}. Frame {shortId(suggested.value.binding.frameSha256)} · feedback {shortId(suggested.value.binding.feedbackSha256)} · request {shortId(suggested.value.requestId)}.</p>
          {suggested.value.fields && TEACHING_FIELDS.map(key => <p key={key}><strong>{TEACHING_SECTION_LABELS[key]}:</strong> {suggested.value.fields![key]}</p>)}
          {suggested.value.fields && <button type="button" disabled={suggested.snapshot !== draftSnapshot || !!busy || versionChanged} onClick={useSuggestion}>Use this suggestion in editable fields</button>}
          {suggested.snapshot !== draftSnapshot && <p className="text-reading">Suggestion for a previous frame or edit — not applied. Request a new suggestion for your current draft.</p>}
        </div>}</>}
      </section>
      <TrainingDetails title={installationId?'Review preference wording':wordingOpened?'Review prepared teaching':'Advanced manual teaching'} open={Boolean(installationId)||wordingOpened}>
      {directionScopeControls()}
      {!installationId&&![chosen,why,process,behavior].every(value=>value.trim())&&<p className="text-reading">Use your annotation and the suggestion above to prepare the teaching wording. Keep the judgment, its scope and example details separate. These fields are available if you prefer to draft it manually.</p>}
      {([['Example details', chosen, setChosen], ['Judgment', why, setWhy], [copiedTeachingWording?'Original context or approach':'When it applies', process, setProcess], ['How to adapt', behavior, setBehavior]] as const).map(([label, value, set]) => <label className="block" key={label}>{label}<textarea className="block w-full rounded bg-ink-900 border p-2" maxLength={400} value={value} onChange={(event) => { set(event.target.value); setDecisionKey(crypto.randomUUID()); }} /></label>)}<button disabled={!previewIsCurrent || !priorityIsValid || stages.length === 0 || (Boolean(installationId)&&!demoAnnotationIsCurrent) || ![chosen, why, process, behavior].every((value) => value.trim())} onClick={()=>void annotate()}>Save decision draft</button></TrainingDetails></fieldset><p className="text-reading">{installationId
        ? 'A draft needs your confirmation before it can guide future runs.'
        : 'Review and accept each saved decision separately. Acceptance records immutable, stage-scoped evidence; the active agent version must independently declare matching Manager coverage before a run can use it.'}</p></section>}
  </>;
  const sourceHistory=<>
    <TrainingDetails title="Saved sources & original decisions" open={Boolean(installationId)}>
      {separateIntake&&evidenceError&&<p role="status">Saved examples couldn’t load. <button type="button" className="underline" disabled={evidenceLoading} onClick={()=>setTrainingStatusRefresh(value=>value+1)}>Retry saved examples</button></p>}
      <p className="text-reading text-ink-400">{installationId
        ? 'Saved preferences can guide future runs when relevant. Saving a preference doesn’t confirm it was used. You can stop future use or withdraw permission here.'
        : 'Your original examples and teaching history. Open a lesson to review its example or change how it is used.'}</p>
      {sources.map((source,index)=><section key={source.sourceId} className="rounded-lg border border-ink-800 p-4 space-y-3">
        <h2 className="font-medium">{source.localName||`Training example ${index+1}`}</h2><p className="text-secondary text-ink-400">{source.metadata.mediaType.startsWith('video/')?'Video':'Image'}{source.metadata.durationMs>0?` · ${formatTrainingTime(source.metadata.durationMs)}`:''}</p>
        <button disabled={!source.token||!!busy||versionChanged} onClick={()=>openSourceAnnotation(source)}>Annotate source</button>{!source.token&&<p className="text-reading text-ink-400">To annotate this again, open it on the original computer or add the original file.</p>}
        <TrainingDetails title="Source details"><p>{source.metadata.width}×{source.metadata.height} · SHA-256 {shortId(source.metadata.sha256)}</p></TrainingDetails>
        <ul className="divide-y divide-ink-800">{source.decisions.map(decision=>{
          const decisionStages=normalizeTrainingStages(decision.content.applicability?.stages);
          return <li key={decision.recordId} className="py-3 space-y-3">
            <p className="text-secondary text-ink-400">{formatTrainingTime(decision.content.anchor.startMs)} · {installationId
              ? {draft:'Draft only',accepted:'Private preference saved',retired:'Stopped for new runs',unavailable:withdrawals.includes(preferenceKey(source, decision))?'Permission withdrawn':'Unavailable',revoked:'Permission withdrawn'}[decision.state]
              : {draft:'Not applied',accepted:'Saved',retired:'Stopped',unavailable:'Unavailable',revoked:'Permission withdrawn'}[decision.state]} · {relationLabel(decision.content.relation)}</p>
            <p className="text-reading line-clamp-3">{decision.decision.why||decision.decision.desiredBehavior||decision.content.summary}</p>
            {(decision.state==='draft'||decision.state==='accepted')&&<button disabled={!!busy||!source.token||versionChanged} onClick={()=>reviewDecision(source,decision)}>{decision.state==='draft'?'Review before accepting':'Review accepted evidence'}</button>}{(decision.state==='accepted'||decision.state==='retired')&&<button disabled={!!busy} onClick={()=>manageDecision(source,decision)}>{installationId?'Manage preference':'Manage teaching'}</button>}
            {!installationId&&['draft','accepted'].includes(decision.state)&&<button disabled={!!busy||versionChanged}
              onClick={()=>setIntakeLesson(decision)}>Check for agent changes</button>}
            <TrainingDetails title="Full teaching & technical details"><p className="text-reading">{decision.content.summary}</p><p>{decision.content.properties.map(item=>item.replaceAll('_',' ')).join(', ')}</p><p>Eligible stages: {decisionStages.length?decisionStages.map(trainingStageLabel).join(', '):'Not recorded'}</p>{decision.state==='accepted'&&!decisionStages.includes('planning')&&<p className="text-reading">This accepted record cannot guide planning before tools or paid actions. Create a new planning-scoped decision to preserve the original record.</p>}<p>Evidence digest {shortId(decision.recordDigest)}</p></TrainingDetails>
          </li>;
        })}</ul>
      </section>)}
    </TrainingDetails>
  </>;
  const annotationMedia=<>    {!installationId&&directSource&&!activeRunId&&!activeRecordingId&&selected?.token&&previewIsCurrent&&preview?.image&&<>
      <TrainingImagePlayer key={`${selected.sourceId}:${time}:${annotationTarget?.kind==='feedback'?queuedFeedback?.fingerprint||'loading':'new'}`} initialSpatial={annotationTarget?.kind==='feedback'?queuedFeedback?.spatial||null:null} ownerId={ownerId||''} sourceId={selected.sourceId} image={preview.image} timeMs={time} text={directFeedbackText} onVoiceDirtyChange={setDirectVoiceDirty} doneUnavailable={coachFeedbackReady?undefined:coachBusy?'Checking whether notes can be sent to Coach…':'Saving notes to Coach is not ready. Your draft stays here; refresh after the update.'} disabled={!!busy||changesBusy||versionChanged}
        onChange={(text,spatial)=>{if(annotationTarget?.kind==='feedback')return;setDirectNote(text);setDemoText(text.trim()||spatial?JSON.stringify({role:'trainer_commentary',sourceKind:'upload',sourceId:selected.sourceId,timeMs:time,spatial,feedback:text}):'');}}
        readOnly={annotationTarget?.kind==='feedback'} onDone={()=>{if(annotationTarget?.kind==='feedback')setDirectExtractionRequested(true);else void saveImageFeedback();}}/>
      {directDraftRetryIsCurrent&&<button type="button" className="text-ui text-state-needs underline" disabled={!!busy||suggesting||changesBusy||versionChanged} onClick={()=>setFeedbackRetry('direct')}>Review or retry analysis</button>}
      {playbackFallback&&<p role="status" className="text-secondary text-ink-400">{playbackFallback}</p>}
      {selected.metadata.durationMs>0&&<details className="text-secondary text-ink-400"><summary className="cursor-pointer">Choose a different frame</summary><input aria-label="Training video frame" aria-valuetext={formatTrainingTime(time)} className="mt-3 w-full" type="range" min="0" max={selected.metadata.durationMs-1} value={time} disabled={!!busy||annotationTarget?.kind==='feedback'||directVoiceDirty||!!directNote.trim()} onChange={event=>changeTime(Number(event.target.value))}/><button type="button" disabled={!!busy||annotationTarget?.kind==='feedback'||directVoiceDirty||!!directNote.trim()} onClick={()=>void showPreview()}>Open this frame</button></details>}
    </>}

    {!installationId&&annotationTarget?.kind==='result'&&<TrainingRunPlayer key={annotationTarget.runId||annotationTarget.issueId} slug={slug} runId={annotationTarget.runId} issueId={annotationTarget.issueId} fullPage initialArtifactId={annotationTarget.artifactId} onLoadedRun={setRunSource} ownerId={ownerId} onTeach={(issue,artifact)=>void prepareRunTeaching([{issue,artifact}])} onApplyCoaching={notes=>void prepareRunTeaching(notes)}
      coachingTest={runContext&&!runDirty&&!versionChanged&&!!changes?.activation?.serving?.activeRecordIds?.length?<AgentActions {...runContext} slug={slug} name={agentName} align="start"
        presentation="training" statusUnavailable={runContext.statusUnavailable||runContext.workflowVersionId!==currentVersion}
        runLabel="Run again to test coaching" runButtonAppearance="secondary" onQueued={()=>void loadChanges()}/>:<button type="button" className="btn-secondary" disabled>Run again to test coaching</button>}
      onDirtyChange={setRunDirty}/>}
    {!installationId&&activeRecordingId&&<RecordingPlayer key={activeRecordingId} recordingId={activeRecordingId} ownerId={ownerId||''} trainingSlug={slug} embedded fullPage feedbackSaveUnavailable={coachFeedbackReady?undefined:coachBusy?'Checking whether notes can be sent to Coach…':'Saving notes to Coach is not ready. Your local notes stay saved; refresh after the update.'} initialMomentId={annotationTarget?.kind==='recording'?annotationTarget.momentId:undefined} trainingReview={recordingReviewPanel} trainingFrames={activeAnalysis?.frames} trainerNarration={trainerNarration} onTrainerNarrationChange={setTrainerNarration} onDirtyChange={setRecordingDirty} onRecordingLoaded={setActiveRecordingDetail} onUseFeedback={(recordingId,moment)=>setFeedbackRequest({recordingId,moment})} onDoneTeaching={(recordingId,moments)=>setBatchFeedbackRequest({recordingId,moments})} onAnalyzeNarration={(recordingId,momentId)=>setNarrationRequest({recordingId,momentId,purpose:'taste'})} onAnalyzeTool={(recordingId,momentId)=>setNarrationRequest({recordingId,momentId,purpose:'agent'})} narrationUnavailable={pendingRecordingLink||pendingDemoLink||suggesting?"Finish the current teaching or pending link first.":!activeRecordingDetail?"Loading your recording…":!trainerNarration&&activeRecordingDetail.origin==='imported'?"Add voice notes, or mark this video as your narrated demonstration in More options.":!activeRecordingDetail.hasMicrophone?"This recording has no microphone narration. You can still leave feedback on the video.":!recordingSupported?"Update Desktop to find learnings in your narration.":(activeRecordingDetail.durationMs||0)>600000?"Narration analysis supports recordings up to 10 minutes. Your visual feedback is still available.":undefined} onClose={()=>{if(recordingDirty){setClosingRecording(true);setReplaceRecordingOpen(true);}else{activeRecordingRef.current=null;setAutomaticReview(null);setPendingNarration(null);setPendingFeedback(null);setActiveRecordingId(null);setActiveRecordingDetail(null);}}}/>}
        {decisionSelection?.source!=='recording_agent'&&recordingToolPanel}
    {!installationId&&recording?.purpose==='agent'&&!agentProposal&&selected?.sourceId===recording.excerpt.sourceId&&<section aria-label="Retained tool analysis" className="space-y-3 rounded-xl border border-ink-800 p-5">
      <h2 className="text-lg font-medium">Tool update not ready yet</h2>
      <p className="text-secondary text-ink-400">Source: {selected?.localName} · {shortId(recording.excerpt.sourceSha256)}</p>
      <p className="text-reading text-ink-400">Your selected excerpt and three frames are retained. Retry the draft, or discard this local draft to choose another recording. Saved evidence stays in Training history.</p>
      <details className="text-secondary"><summary>Selected narration</summary><blockquote className="text-reading mt-2 whitespace-pre-wrap">{recording.excerpt.text}</blockquote></details>
      <button type="button" disabled={!!busy||suggesting||versionChanged} onClick={()=>void retryRecordingDraft()}>Retry tool draft</button>
      <button type="button" disabled={!!busy||suggesting||versionChanged} onClick={()=>{setRecording(null);setSuggestionNote('');}}>Discard tool draft</button>
    </section>}
    {!installationId&&activeRecordingId&&!activeAnalysis&&recording&&recording.purpose!=='agent'&&selected&&recordingSources.current.get(`${session}:${currentVersion}:${activeRecordingId}`)?.sourceId===recording.excerpt.sourceId&&<section className="space-y-4 rounded-xl border border-ink-800 p-5" aria-label="Learning from your narration">
      <h2 className="text-lg font-medium">Learning from your narration</h2><details className="text-secondary text-ink-400"><summary>What Tukido heard</summary><blockquote className="text-reading mt-3 whitespace-pre-wrap">{recording.excerpt.text}</blockquote><p className="mt-2 text-secondary">Speech recognition can make mistakes. Check the wording before saving.</p></details>
      {!recording.suggestion&&<button type="button" disabled={!!busy||suggesting||versionChanged} onClick={()=>void retryRecordingDraft()}>Retry draft from this excerpt</button>}{recording.suggestion&&<><div className="flex flex-wrap gap-5"><img src={recording.frames[recording.suggestion.frameIndex].image} alt="Frame supporting the suggested learning" className="w-64 rounded-lg object-contain"/><div className="min-w-0 flex-1 space-y-2">{TEACHING_FIELDS.map(key=><p key={key} className="text-reading text-ink-400"><strong>{TEACHING_SECTION_LABELS[key]}{key==='why'?' (inferred from narration)':''}:</strong> {recording.suggestion!.fields[key]}</p>)}</div></div>
      <p className="text-secondary text-ink-400">{relationLabel(relation)} · {property.replaceAll('_',' ')} · {stages.map(trainingStageLabel).join(', ')}</p>{learningScopeControls()}
      <button type="button" className="btn-primary" disabled={!!busy||versionChanged||!previewIsCurrent||preview?.image!==recording.frames[recording.suggestion.frameIndex].image||!stages.length} onClick={()=>void annotate(recording.suggestion!.fields)}>Save as draft</button><p className="text-reading text-ink-500">Review and accept the draft before it becomes training. The marked region remains in your recording notes; the teaching uses the selected frame.</p></>}
      <button type="button" disabled={!!busy||suggesting||!!pendingRecordingLink} onClick={()=>{setRecording(null);setRelation('accepted');setDecisionKey(crypto.randomUUID());setSuggestionNote('Suggestion discarded. Your private narration history remains saved.');}}>Discard narration suggestion</button>
    </section>}
    {!installationId&&activeRecordingId&&suggestionNote&&<p role="status" className="text-reading text-ink-400">{suggestionNote}</p>}
    {!installationId&&feedbackInput&&feedbackInput.recordingId===activeRecordingId&&feedbackInput.sourceId===selected?.sourceId&&<section className="space-y-4 rounded-xl border border-ink-800 p-5" aria-label="Learning from your feedback"><h2 className="text-lg font-medium">Learning from your feedback</h2><p>{feedbackInput.text}</p>{feedbackInput.endFrame&&<p className="text-secondary text-ink-400">This mark is at the end; the teaching frame is taken just before the recording ends.</p>}
      {previewIsCurrent&&preview?.image&&<img src={preview.image} alt="Frame for your feedback" className="w-64 rounded-lg"/>}
      {pendingFeedback?.phase==='suggest'&&!demoAnnotationIsCurrent&&!busy&&<button type="button" onClick={()=>void saveDemoAnnotation()}>Retry saving feedback source</button>}
      {suggested?.value.fields&&demoAnnotationIsCurrent&&suggested.value.binding.frameSha256===demoAnnotation?.value.frameSha256&&'annotationId' in suggested.value.binding&&suggested.value.binding.annotationId===demoAnnotation?.value.annotationId&&<><div className="space-y-2">{TEACHING_FIELDS.map(key=><p key={key} className="text-reading text-ink-400"><strong>{TEACHING_SECTION_LABELS[key]}:</strong> {suggested.value.fields![key]}</p>)}</div><p className="text-secondary text-ink-400">{relationLabel(relation)} · {feedbackCategoryConfirmed?`${property.replaceAll('_',' ')} · ${stages.map(trainingStageLabel).join(', ')}`:'Category not chosen'}</p>{learningScopeControls(true)}{!feedbackCategoryConfirmed&&<p className="text-secondary text-ink-400">Choose its category under “Where this learning applies” before saving.</p>}<button type="button" className="btn-primary" disabled={!!busy||suggesting||versionChanged||!stages.length||!!pendingDemoLink||!feedbackCategoryConfirmed} onClick={()=>{appliedSuggestion.current=suggested.value;void annotate(suggested.value.fields!);}}>Save as draft</button></>}
      {demoAnnotationIsCurrent&&!suggesting&&!suggested?.value.fields&&!pendingFeedback&&<button type="button" disabled={!!busy} onClick={()=>setFeedbackRetry('saved')}>Retry suggestion from saved feedback</button>}
      <button type="button" disabled={!!busy||suggesting||!!pendingDemoLink} onClick={discardFeedbackSuggestion}>Discard this suggestion</button>
      {pendingDemoLink&&<button type="button" disabled={!!busy} onClick={()=>work('Linking your feedback',()=>linkDemoAnnotation(pendingDemoLink))}>Retry feedback link</button>}
    </section>}
</>;
  const annotationDialogs=<>    <Modal open={feedbackRetry!==null} onClose={()=>setFeedbackRetry(null)} title={feedbackRetry==='direct'?'Review or retry analysis?':'Retry this teaching suggestion?'}>
      <p className="text-reading">{feedbackRetry==='direct'?'Tukido first checks the saved analysis. A failed attempt, or an unresolved attempt after its waiting period, can be analyzed again. The earlier call may have consumed AI usage. Your note, frame and agent setup may be sent to Claude again; nothing is applied.':'The selected frame and your saved feedback will be sent again to Anthropic Claude Haiku 5.5.'}</p>
      <button type="button" disabled={!!busy||suggesting||versionChanged||(feedbackRetry==='direct'?!directDraftRetryIsCurrent:!demoAnnotationIsCurrent)} onClick={()=>{
        setFeedbackRetry(null);
        if(feedbackRetry==='direct'){if(directDraftRetry&&directDraftRetryIsCurrent){const progress=extractionProgress.current.get(directDraftRetry.fingerprint);void extractDirectFeedback({...directDraftRetry.request,...(progress?.analysisRequest&&progress.analysisOutcome==='pending'?{acknowledgedUnknownPrior:true as const}:{})});}}
        else{setDraftConsent(true);void suggestTeaching(true);}
      }}>{feedbackRetry==='direct'?'Review or retry analysis':'Retry suggestion'}</button>
    </Modal>
    <Modal open={directExtractionRequested} onClose={()=>setDirectExtractionRequested(false)} title="Find training and agent improvements?"><p className="text-reading text-ink-300">Tukido will use your feedback to suggest training and identify any needed step or tool changes. Review each before applying.</p><TrainingInfo label="What this analysis shares">{OWNER_SOURCE_CONSENT} Your note, region, this frame and the agent’s current steps and attached methods go to Claude Haiku 5.5 in one analysis. Your training examples remain separate from proposed setup changes. The video's narration is not used as your instruction.</TrainingInfo><button type="button" className="btn-primary mt-5" disabled={!!busy||suggesting||versionChanged} onClick={()=>void extractDirectFeedback()}>Extract training</button></Modal>
    <Modal open={!!batchFeedbackRequest} onClose={()=>{if(!busy)setBatchFeedbackRequest(null);}} title="Save your teaching notes?">
      <p className="text-reading">Tukido saves your {batchFeedbackRequest?.moments.length||0} note{batchFeedbackRequest?.moments.length===1?'':'s'}, marked regions, time ranges and file hashes to your private training history on the server. The video stays on this Mac.</p>
      <TrainingInfo label="Source permission">{OWNER_SOURCE_CONSENT} No AI analysis runs now. Your notes will wait in Coach; choose Extract training and review its disclosure when you’re ready. Nothing becomes live training until you apply it.</TrainingInfo>
      <button type="button" className="btn-primary mt-5" disabled={!!busy||suggesting||versionChanged} onClick={()=>{if(batchFeedbackRequest)void saveRecordingFeedback(batchFeedbackRequest);}}>Save feedback and return</button>
    </Modal>
    <Modal open={!!feedbackRequest} onClose={()=>setFeedbackRequest(null)} title="Turn this feedback into a learning?"><p className="text-reading text-ink-300">{OWNER_SOURCE_CONSENT}</p><p className="mt-4 text-reading text-ink-300">Your exact saved mark, including earlier notes and its region, is kept as the private feedback source. This frame and the complete saved mark, including earlier notes and region coordinates, are sent to Anthropic Claude Haiku 5.5 to suggest a learning. You review it before admission.</p><button type="button" className="btn-primary mt-5" disabled={!!busy||suggesting||versionChanged} onClick={()=>void beginFeedbackLearning()}>Suggest learning</button></Modal>
    <Modal open={!!narrationRequest} onClose={()=>setNarrationRequest(null)} title={narrationRequest?.purpose==='agent'?"Teach a tool from this recording?":"Find learnings in this recording?"}><p className="text-reading text-ink-300">{OWNER_SOURCE_CONSENT}</p><p className="mt-4 text-reading text-ink-300">Tukido transcribes on this Mac, then sends the transcript and 12 storyboard frames to Anthropic Claude Haiku 5.5. Typed feedback is not included in narration analysis. The selected excerpt and three frames are used to {narrationRequest?.purpose==='agent'?'suggest a tool and method update':'suggest a learning'}. The selected excerpt and lineage are kept in your private append-only Training history. You review the suggestion before saving or accepting it.</p>{narrationRequest?.purpose==='agent'&&<label className="mt-4 block text-ui">Tool method<select className="mt-2 block w-full rounded border border-ink-700 bg-ink-900 p-2" value={agentCapability} disabled={!!busy||suggesting||!!agentChange} onChange={event=>setAgentCapability(event.target.value as typeof agentCapability)}><option value="auto">Detect from this recording</option><option value="web_reference_research">Web reference research</option><option value="presenter_background_removal">VEED presenter background</option><option value="higgsfield_image_to_video">Higgsfield image to video</option></select><span className="mt-2 block text-secondary text-ink-400">You'll review the proposal before requesting an agent update. Tool access is connected separately.</span></label>}{narrationRequest?.purpose==='agent'&&!toolFramesSupported&&<p role="status" className="mt-3 text-reading">Update Desktop to analyze demonstrated tools. Taste analysis is still available.</p>}<button type="button" className="btn-primary mt-5" disabled={!!busy||versionChanged||!recordingSupported||!!agentChange||(narrationRequest?.purpose==='agent'&&!toolFramesSupported)} onClick={()=>void beginNarrationAnalysis()}>{narrationRequest?.purpose==='agent'?'Suggest tool update':'Analyze narration'}</button></Modal>
    <Modal open={replaceRecordingOpen} onClose={()=>setReplaceRecordingOpen(false)} title="Leave without saving feedback?"><p>Your unsaved marks stay here if you keep editing.</p><div className="mt-5 flex gap-4"><button type="button" onClick={()=>setReplaceRecordingOpen(false)}>Keep editing</button><button type="button" onClick={()=>{setPendingNarration(null);setPendingFeedback(null);setActiveRecordingId(closingRecording?null:pendingRecordingId);setActiveRecordingDetail(null);setRecordingDirty(false);if(!closingRecording)setPendingRecordingId(null);setClosingRecording(false);setReplaceRecordingOpen(false);}}>Discard unsaved changes</button></div></Modal>
</>;
  const exampleReview=<>    {!installationId&&directScopeReviewIsCurrent&&directScopeReview&&<section aria-label="Review example type" className="rounded-xl border border-ink-700 p-5 space-y-4">
      <h3 className="text-lg font-medium">Review your teaching</h3>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={directScopeReview.image} alt="Example being reviewed before saving" className="w-48 rounded-lg"/>
      <p className="text-reading ">{directScopeReview.lesson}</p><TrainingDirectionLabel scope={directScopeReview.creativeDirections}/>
      <label className="block text-ui">How should the agent use this example?
        <select className="mt-2 block rounded-lg border border-ink-700 bg-ink-950 p-2" value={directScopeReview.relation} disabled={!!busy||versionChanged||!!extractionProgress.current.get(directScopeReview.fingerprint)?.reviewedRelation}
          onChange={event=>setDirectScopeReview({...directScopeReview,relation:event.target.value as TrainingRelation})}>
          {TRAINING_RELATIONS.map(value=><option key={value} value={value}>{{accepted:'Keep this approach',rejected:'Avoid this approach',contrast:'Compare these approaches',exception:'Use as an exception'}[value]}</option>)}
        </select>
      </label>
      <p className="text-reading text-ink-400">This describes the example shown, not the improvement you want. Saving keeps a draft; it does not apply training.</p>
      <button type="button" className="btn-primary" disabled={!!busy||versionChanged} onClick={()=>void extractDirectFeedback(undefined,directScopeReview.relation)}>Save teaching draft</button>
    </section>}
</>;
  const markedResultTraining=<>    {!installationId&&session&&currentVersion&&ownerId&&<RunMarkTraining coaching={annotationTarget?.kind==='result'} applyContainer={annotationTarget?.kind==='result'?undefined:applyContainer} onEligibleCountChange={reportRunPending} activeStep={trainingStep} onReviewReady={()=>selectTrainingStep(2)} sessionId={session} currentVersionId={currentVersion} ownerId={ownerId} slug={slug} requests={runFeedbackRequest} onClose={()=>setRunFeedbackRequest(null)} onScopeCheck={async()=>{const scoped=await requireCurrentScope(session);if(scoped.agent.currentVersionId!==currentVersion)throw new TrainingError('training_version_changed');}} onApplied={async receipts=>{if(annotationTarget?.kind==='result')await applyMarkedCoaching(receipts);else await loadChanges();}}/>}
</>;
  const operatingChanges=<>{session&&sessionVersion===currentVersion&&currentVersion&&<TrainingOperatingChanges key={`${ownerId}:${session}:${currentVersion}`} sessionId={session} versionId={currentVersion} slug={slug} refreshKey={operatingRefresh} onResume={analysis=>void resumeOperatingAnalysis(analysis).catch(()=>setExtractionNote('Your saved feedback could not be reopened. The original note is preserved.'))} disabled={!!busy||changesBusy||versionChanged||runContext?.revisePending===true||!runContext||runContext.statusUnavailable===true}/>}</>;
  const evidenceReview=<>{reviewed && reviewedIsVisible && <section className={`rounded border border-brand-500 p-4 space-y-4 ${legacyControls}`} aria-labelledby="decision-review-heading"><h2 ref={reviewHeadingRef} id="decision-review-heading" tabIndex={-1}>{reviewed.image ? 'Exact saved evidence' : 'Saved teaching'}</h2>{reviewed.readOnly&&<p className="text-secondary text-ink-400">Original example · read-only. Current training is unchanged.</p>}{reviewed.readOnly&&!reviewed.image&&<p role="status" className="text-reading text-ink-400">Saved frame unavailable on this computer. The original teaching text is preserved.</p>}{reviewed.image && <img src={reviewed.image} alt={`Saved evidence at ${formatTrainingTime(reviewed.decision.content.anchor.startMs)}`} className="w-full" />}<dl className="grid gap-2 text-secondary"><div><dt className="font-semibold">Source</dt><dd>{reviewed.source.localName || `SHA-256 ${shortId(reviewed.source.metadata.sha256)}`}</dd></div><div><dt className="font-semibold">Timestamp</dt><dd>{formatTrainingTime(reviewed.decision.content.anchor.startMs)}</dd></div><div><dt className="font-semibold">Relation</dt><dd>{relationLabel(reviewed.decision.content.relation)}</dd></div><div><dt className="font-semibold">Visual properties</dt><dd>{reviewed.decision.content.properties.map((item) => trainingPropertyLabel(item)).join(', ')}</dd></div><div><dt className="font-semibold">Eligible stages</dt><dd>{normalizeTrainingStages(reviewed.decision.content.applicability?.stages).length ? normalizeTrainingStages(reviewed.decision.content.applicability?.stages).map(trainingStageLabel).join(', ') : 'Not recorded'}</dd></div>
        {installationId ? TEACHING_FIELDS.map(key => (
          <div key={key} className="min-w-0">
            <dt className="font-semibold">{TEACHING_SECTION_LABELS[key]}</dt>
            <dd className="whitespace-pre-wrap break-words text-reading">{reviewed.decision.decision[key]}</dd>
          </div>
        )) : <div><dt className="font-semibold">Decision</dt><dd>{reviewed.decision.content.summary}</dd></div>}
        <div><dt className="font-semibold">Immutable digest</dt><dd className="break-all">{reviewed.decision.recordDigest}</dd></div></dl>
      <p className="text-reading"><span className="font-semibold">Selection priority:</span> {reviewed.decision.content.applicability?.priority ?? 'Not recorded'}. Higher priorities rank first among eligible examples for the same quality property and relation; equal priorities retain the existing tie-break. This does not guarantee selection or override checks, criteria or facts.</p>
      {!reviewed.readOnly&&<>
      {reviewed.decision.state === 'draft' && <><label className="flex gap-3"><input type="checkbox" checked={acceptConfirmed} disabled={!!busy} onChange={(event) => setAcceptConfirmed(event.target.checked)} />{installationId?"I reviewed this exact frame and confirm this preference wording, including any agent-suggested wording, for my future runs only.":"I reviewed this exact frame and decision and want it eligible for future Manager selection."}</label><button disabled={!!busy || !acceptConfirmed || !!(installationId && pendingDemoLink)} onClick={acceptReviewed}>{installationId?'Save private preference':'Accept this exact decision'}</button></>}
      {reviewed.decision.state === 'accepted' && <>
        {!installationId && <section className="rounded border border-ink-700 p-3 space-y-2" aria-labelledby="teaching-delivery-heading">
          <h3 id="teaching-delivery-heading" className="font-semibold">When to share this teaching</h3>
          <p>Current delivery: {reviewed.decision.deliveryMode === 'standing' ? 'At stage start' : 'On question'}.</p>
          <p className="text-reading">Applies to new runs when this teaching is selected for an eligible stage. Up to two selected teachings can be shared at stage start, within the existing image budget; others stay available on question. This does not change selection priority, stage eligibility or quality gates. Active runs keep their frozen setting.</p>
          <div className="flex flex-wrap gap-3">
            <button disabled={!!busy || versionChanged || !['accepted', 'rejected'].includes(reviewed.decision.content.relation) || reviewed.decision.deliveryMode === 'standing'} onClick={() => setReviewedDelivery('standing')}>Use at stage start</button>
            <button disabled={!!busy || versionChanged || !['accepted', 'rejected'].includes(reviewed.decision.content.relation) || (reviewed.decision.deliveryMode || 'on_question') === 'on_question'} onClick={() => setReviewedDelivery('on_question')}>Use only on question</button>
          </div>
          {!['accepted', 'rejected'].includes(reviewed.decision.content.relation) && <p className="text-reading">Stage-start delivery currently supports positive and negative full-frame image examples. This teaching keeps its existing delivery behavior.</p>}
          {reviewed.decision.deliveryReceiptDigest && <p className="text-secondary text-ink-500">Delivery receipt {shortId(reviewed.decision.deliveryReceiptDigest)}</p>}
        </section>}
        <label className="flex gap-3"><input type="checkbox" checked={retireConfirmed} disabled={!!busy} onChange={(event) => setRetireConfirmed(event.target.checked)} />{installationId?'Stop selecting this preference for new runs. Runs already using it keep their selection.':'Stop selecting this teaching for new runs. Runs already using a frozen selection keep it.'}</label>
        {!installationId && <p className="text-reading text-ink-400">A future run may need replacement training if this teaching fulfils a required reference.</p>}
        <button disabled={!!busy || !retireConfirmed} onClick={() => reduceReviewedAuthority('retire')}>Stop using in new runs</button>
        {!installationId && !normalizeTrainingStages(reviewed.decision.content.applicability?.stages).includes('planning') && <div className="rounded border border-amber-500 p-3 space-y-2"><p className="text-reading">This immutable record does not apply during planning. Start a separate planning-scoped successor using the same decision as a draft; you must preview, save, and accept it independently.</p><button disabled={!!busy || versionChanged} onClick={() => createPlanningSuccessor(reviewed.source, reviewed.decision)}>Create planning-scoped successor</button></div>}
      </>}
      {reviewed.decision.state === 'retired' && <p className="text-reading">This teaching is stopped for new runs. Existing run selections remain frozen; permission can still be withdrawn below.</p>}
      {(reviewed.decision.state === 'accepted' || reviewed.decision.state === 'retired') && <>
        {!installationId && serverStorageSupported && <section className="rounded border border-ink-700 p-3 space-y-3">
          <h3 className="font-semibold">Use this teaching image on your other devices</h3>
          <p className="text-reading">Only this selected image is stored privately in Tukido. Your original recording stays on this Mac. The image keeps this teaching’s existing expiry and is removed after permission withdrawal or expiry. Copies already delivered to a run cannot be recalled. This does not release the teaching to other customers.</p>
          <button disabled={!!busy} onClick={()=>changeServerStorage('status')}>Check stored image</button>
          {serverStorage!==undefined && <p>{serverStorage===null?'No server copy recorded.':serverStorage.deletedAt?'Server copy removed.':serverStorage.withdrawnAt?'Further server access withdrawn. Deletion is pending.':serverStorage.storedAt?'Exact image verified and stored.':'Upload not yet confirmed.'}</p>}
          {reviewed.decision.state==='accepted' && <><label className="flex gap-3"><input type="checkbox" checked={serverConsent} disabled={!!busy} onChange={event=>setServerConsent(event.target.checked)} />Store this teaching image privately for my own future runs on other devices.</label>
          <button disabled={!!busy || !serverConsent || !reviewed.source.token || versionChanged} onClick={()=>changeServerStorage('store')}>Save teaching image to Tukido</button></>}
          <label className="flex gap-3"><input type="checkbox" checked={serverWithdrawal} disabled={!!busy} onChange={event=>setServerWithdrawal(event.target.checked)} />Stop server access and remove this server copy. Keep the original teaching and local source.</label>
          <button disabled={!!busy || !serverWithdrawal} onClick={()=>changeServerStorage('withdraw')}>Remove server copy</button>
          {serverStorageNote && <p role="status">{serverStorageNote}</p>}
        </section>}
        {!reviewed.image && <button disabled={!!busy || !reviewed.source.token || versionChanged} onClick={() => reviewDecision(reviewed.source, reviewed.decision)}>Preview exact saved frame</button>}
        <label className="flex gap-3"><input type="checkbox" checked={revokeConfirmed} disabled={!!busy} onChange={(event) => setRevokeConfirmed(event.target.checked)} />Withdraw permission for further use now, including active runs. This may interrupt them; already disclosed material cannot be recalled.</label>
        <button disabled={!!busy || !revokeConfirmed} onClick={() => reduceReviewedAuthority('revoke')}>Withdraw permission now</button>
      </>}
      </>}
      <button disabled={!!busy} onClick={() => setReviewed(null)}>Close evidence review</button>
    </section>}</>;
  const coachingRecorderButton=useRef<HTMLButtonElement>(null);
  const openCaptureMenu=()=>{
    tukidoChat?.open('Coach',false);
    requestAnimationFrame(()=>document.querySelector<HTMLButtonElement>('#tukido-chat-content-Coach [aria-label="Add attachments"]')?.click());
  };
  const coachingRecorderProps={
    presentation:'training' as const,recordButtonRef:coachingRecorderButton,ownerId:ownerId||'',trainingSlug:slug,onRecordingReady:openRecording,
    onTrainingUpload:requestTrainingUpload,uploadDisabled:!!busy||changesBusy||versionChanged||(!currentVersion&&!separateIntake),
    uploadStatus:[UPLOAD_PICKING,UPLOAD_CHECKING,UPLOAD_IMPORTING,UPLOAD_LEGACY].includes(busy)?busy:undefined,
  };
  const chooseAnotherRun=()=>{
    if(annotationTarget)router.push(trainingAnnotationReturn(slug));
    else document.getElementById('training-recent-results')?.focus();
  };
  const coachingConversation=(recorder?:RecorderComposerTools)=>session?
        <TrainingChat plain embedded fillDock={!!tukidoChat} active={!tukidoChat||tukidoChat.visibleSection==='Coach'} editUnavailable={runContext?.statusUnavailable===true||runContext?.revisePending===true} sessionId={session} versionId={currentVersion} slug={slug} sources={sources}
        selectedSourceId={selected?.sourceId||null} disabled={!!busy||changesBusy||versionChanged} busy={!!busy} onAttach={()=>{requestTrainingUpload();}}
        guided={!!changes} automaticInclusion={changes?.policy.enabled===true} request={chatRequest} onSaved={()=>{void loadChanges();setCoachRefresh(n=>n+1);}}
        onSelectSource={id=>{const source=sources.find(s=>s.sourceId===id);if(source){chooseSource(source);}else{setSelected(null);setPreview(null);setReviewed(null);}}}
        onAction={chatAction} recorder={recorder} onChooseRun={chooseAnotherRun}/>:
        <div className="space-y-3 text-secondary text-ink-400">
          {recorder&&<CoachThreadBlocks/>}
          <div className="rounded-xl border border-ink-800 p-5 text-secondary text-ink-400"><div className="flex items-center justify-between"><p>What would you like your agent to learn?</p></div><button type="button" className="btn-outline mt-3" disabled={!!busy||!currentVersion||versionChanged} onClick={()=>void startPrivateTraining()}>Start private training</button></div>
          {recorder&&<div className="flex flex-wrap items-center gap-2"><ChatAttachmentMenu>{recorder.recordingOptions}</ChatAttachmentMenu>{recorder.recordScreen}</div>}
          {recorder?.recordingStatus}
        </div>;
  const coachingChat=<div id="training-companion" className={tukidoChat?undefined:'training-chat-rail'}>
      {!tukidoChat&&<div className="training-chat-intro"><h2>Say it</h2><p>Tell Tukido in a sentence. Type or talk.</p><div><span>Small fixes</span><span>Adding a tool</span><span>Simple rules</span></div></div>}
      <ChatPageAction key={`coach:${slug}:${currentVersion ?? 'unavailable'}:${session ?? 'new'}`} section="Coach" label={agentName} action={CHAT_ASSISTANT_LABELS.Coach}
        pending={coachAgent?.versionId===currentVersion?coachAgent?.decisions.length:undefined}
        complete={coachAgent?.decisionsComplete}>
      {tukidoChat && hasLocalCoaching === false ? <div className="space-y-3">
        <CoachThreadBlocks/><p role="status">Continue in Tukido Desktop to coach this agent.</p>
        <a className="btn-primary" href={desktopAppLive() ? appDeepLink(`/training/${encodeURIComponent(slug)}`) : '/get-app'}>
          {desktopAppLive() ? 'Open in Tukido Desktop' : 'Get Tukido Desktop'}
        </a>
      </div> : tukidoChat?<NewReview {...coachingRecorderProps} renderTools={coachingConversation}/>:coachingConversation()}
      </ChatPageAction>
    </div>;
  if(annotationTarget)return <main id="main-content" tabIndex={-1} className="app-page workspace-page training-annotation-page"><div className="app-content">
    <Link className="training-breadcrumb" href={trainingAnnotationReturn(slug)}>← {annotationTarget.kind==='result'?'Coach':'Train'} {agentName}</Link>
    {annotationTarget.kind!=='recording'&&<PageHeader title={annotationTarget.kind==='result'?'Coach from this result':'Show the agent what to change'} actions={tukidoChat&&!installationId?coachingChat:undefined}><p className="app-page-description">{agentName}</p></PageHeader>}
    {annotationTarget.kind==='recording'&&tukidoChat&&!installationId&&<div className="mb-4">{coachingChat}</div>}
    <AnnotationLeaveGuard onDiscard={()=>{setRunDirty(false);setRecordingDirty(false);setDirectVoiceDirty(false);setDirectNote('');setDemoText('');setChosen('');setWhy('');setProcess('');setBehavior('');}} dirty={(runDirty||recordingDirty||[directNote,demoText,chosen,why,process,behavior].some(value=>value.trim())||directVoiceDirty)||!!busy||suggesting||!!directScopeReview||!!runFeedbackRequest}/>
    {busy&&<p role="status" className="mb-4 text-reading text-ink-400">{busy}…</p>}
    {error&&<p role="alert" className="mb-4 text-reading text-state-needs">{reasonLabel(error)}</p>}
    {suggestionNote&&<p role="status" className="mb-4 text-reading text-ink-400">{suggestionNote}</p>}
    {versionChanged&&<p role="status">Your saved training is preserved. Return to Train to review the current agent version.</p>}
    {extractionNote&&<p role="status" className="mb-4 text-reading text-ink-400">{extractionNote}</p>}
    {annotationTarget.kind==='feedback'&&queuedAuthorized&&<section className="mb-5 space-y-3" aria-label="Saved teaching feedback">{!preview?.image&&<p className="text-reading whitespace-pre-wrap">{queuedFeedback?.feedback}</p>}{queuedFeedback?.moment&&<p>Marked range: {formatTrainingTime(queuedFeedback.moment.startMs)} – {formatTrainingTime(queuedFeedback.moment.endMs)}</p>}<p className="text-reading text-ink-400">This is your saved feedback. Dismissing it also makes its pending agent-setup suggestions unavailable; applied lessons are unchanged. Extract training to ask AI for suggestions; nothing is applied yet.</p><button type="button" className="btn-outline" disabled={!!busy||suggesting||versionChanged} onClick={()=>setDismissFeedbackOpen(true)}>Dismiss feedback and its pending suggestions</button></section>}
    {annotationTarget.kind==='feedback'&&queuedFeedback&&!coachAgent?.decisions.some(item=>item.source==='demo_annotation'&&item.id===queuedFeedback.annotation.annotationId&&item.digest===queuedFeedback.annotation.annotationDigest&&item.sessionId===session&&item.versionId===currentVersion)&&<button type="button" className="btn-outline mb-5" disabled={!!busy||suggesting||versionChanged||!coachFeedbackReady||!selected?.token} onClick={()=>void sendSavedFeedbackToCoach()}>Send saved feedback to Coach</button>}
    <Modal open={dismissFeedbackOpen&&annotationTarget.kind==='feedback'} onClose={()=>{if(!busy)setDismissFeedbackOpen(false);}} title="Permanently dismiss this feedback?">
      <p className="text-reading">This cannot be undone. This feedback and its pending agent-setup suggestions will no longer be available for teaching. Applied lessons stay unchanged.</p><div className="mt-5 flex gap-3"><button type="button" className="btn-outline" disabled={!!busy} onClick={()=>setDismissFeedbackOpen(false)}>Keep feedback</button><button type="button" className="btn-danger" disabled={!!busy||suggesting||versionChanged} onClick={()=>void dismissQueuedFeedback()}>Permanently dismiss feedback</button></div>
    </Modal>
    {annotationMedia}{annotationDialogs}{operatingChanges}{exampleReview}{markedResultTraining}{evidenceReview}
    {pendingDemoLink&&<section role="status"><p>Your teaching draft is saved. Its link to the original note needs another try.</p><button type="button" disabled={!!busy} onClick={()=>work('Linking your demonstration',()=>linkDemoAnnotation(pendingDemoLink))}>Retry demonstration link</button></section>}
    {pendingAnswerLinks&&!questionAnswer&&<button type="button" disabled={!!busy} onClick={()=>work('Linking the preserved answer',()=>linkAnswers(pendingAnswerLinks))}>Retry saving this answer</button>}
    {annotationTarget.kind==='image'&&questionAnswer&&<section className="my-5" aria-label="Your answer in progress">{preparedQuestionAnswer}</section>}
    {annotationTarget.kind==='image'&&<details className="mt-8" open={annotationTarget.details||undefined}><summary className="cursor-pointer text-ui text-ink-400">More options</summary>{manualEditor}{sourceHistory}</details>}
  </div></main>;
  // A new owner agent can have private rules from Work without ever
  // opening a Coach session. loadChanges needs both a session and a version.
  const canReadCoachChanges = hasLocalCoaching === true && !!session && !!currentVersion;
  const hasCoachActions = !coachError && !!coachAgent?.decisions.length;
  const showDecisions = !installationId && (!tukidoChat || coachBusy || coachError || hasCoachActions || coachAgent?.decisionsComplete === false);
  const decisions = showDecisions ? <TrainingDecisions agent={coachAgent} loading={coachBusy} error={coachError} changes={changes} questions={questions}
    onRetry={()=>{if(!familyId)router.refresh();else setCoachRefresh(n=>n+1);}} onReview={(item,all)=>void openDecision(item,all===true)}/> : null;
  return <main id="main-content" tabIndex={-1} className={installationId?'mx-auto max-w-3xl px-6 py-10 space-y-6':'app-page workspace-page training-agent-page'}>
    <div className={installationId?'':'app-content'}>
    <Link className="training-breadcrumb" href={installationId?`/workflows/${encodeURIComponent(slug)}`:"/training"}>{installationId?'Agent':'Coach'} / {agentName}</Link>
    <PageHeader title={installationId?`Private preferences for ${agentName}`:`Train ${agentName}`} actions={!installationId?<>
      {tukidoChat&&coachingChat}
      <details className="finished-more"><summary aria-label="More agent actions">More</summary><div>
        <Link href={`/workflows/${encodeURIComponent(slug)}?source=generated`}>View agent page</Link>
        <AgentEditButton label="Edit steps" className="btn-outline mt-3" slug={slug} statusUnavailable={!runContext||runContext.statusUnavailable===true} revisePending={runContext?.revisePending===true}/>
      </div></details>
    </>:undefined}>
      {!installationId&&<p className="text-reading app-page-description">{coachAgent?.description}{runContext?.activeVersionNumber?` · version ${runContext.activeVersionNumber}`:''}{coachAgent?.liveLessons!==null&&coachAgent?.liveLessons!==undefined?` · ${coachAgent.liveLessons} active Coach lesson${coachAgent.liveLessons===1?'':'s'}`:''}{coachAgent?.lastTaughtAt&&<> · last taught <LocalTime iso={coachAgent.lastTaughtAt}/></>}</p>}
    </PageHeader>
    {!installationId&&coachAgent?.versionId&&<SharedLessonReview key={coachAgent.versionId} version={coachAgent.versionId}
      disabled={!!busy||changesBusy||versionChanged||runDirty||recordingDirty||directVoiceDirty||!!decisionSelection}
      onPrepare={source=>{
        setGroupSource(source);
        void openDecision({kind:'customer',source:'contribution',id:source.id,digest:source.shareDigest,createdAt:source.createdAt,
          versionId:coachAgent.versionId!,sessionId:null},false);
      }}/>}
    <div className={installationId?'':tukidoChat?'workspace-columns':'training-agent-columns'}>
    {tukidoChat&&hasCoachActions&&decisions&&<ChatPageBlock section="Coach"><aside className="chat-action-block coaching-actions" aria-label="Coaching actions">{decisions}</aside></ChatPageBlock>}
    <div className={`min-w-0 space-y-7 ${installationId?legacyControls:''}`}>
    {(!tukidoChat||!hasCoachActions)&&decisions}
    {tukidoChat&&hasCoachActions&&tukidoChat.visibleSection!=='Coach'&&<button type="button" className="btn-outline" onClick={()=>tukidoChat.open('Coach')}>Review coaching decisions</button>}
    {!installationId&&(attentionCards.length>0||unappliedCount>0||session)&&<details className="training-recovery-details"><summary>Saved work and setup</summary>{unappliedCount>0&&<button type="button" className="btn-outline mt-4" onClick={()=>selectTrainingStep(2)}>Review training →</button>}<TrainingAttention key={`${ownerId}:${slug}:${currentVersion}`} cards={attentionCards}/>{operatingChanges}</details>}
    {!installationId&&questionsError&&<div role="alert" className="flex flex-wrap items-center gap-3 text-secondary text-ink-400"><p>Training suggestions couldn’t load.</p><button type="button" disabled={questionsBusy||!!busy} onClick={()=>void loadQuestions()} className="underline">Retry training suggestions</button></div>}
    {!installationId&&changes?.publication.unpublishedActiveCount!==undefined&&changes.publication.unpublishedActiveCount!==null&&changes.publication.unpublishedActiveCount>0&&<aside className="training-publication-status"><p><strong>{changes.publication.unpublishedActiveCount} learning{changes.publication.unpublishedActiveCount===1?'':'s'}</strong> {changes.publication.unpublishedActiveCount===1?'applies':'apply'} to your runs and {changes.publication.unpublishedActiveCount===1?'is':'are'} not in the published training.</p><button type="button" className="btn-outline" disabled={!!busy||changesBusy||!changes.publication.canPrepare} onClick={()=>setPublicationReviewOpen(true)}>Publish to customers</button></aside>}
    <div id="training-workspace" className={installationId?'':'training-teaching-workspace'}>
    {!installationId&&trainingStep!==1&&<div className="flex items-center justify-between gap-4 border-b border-ink-800 p-5"><button type="button" onClick={()=>selectTrainingStep(1)} className="text-ui text-ink-400">← Ways to train</button><span className="text-secondary font-medium">{trainingStep===2?'Review training':'Apply & test'}</span></div>}
    <div className={installationId?'':'space-y-6'}>
    {homeCheck==='pending'&&<p role="status" className="text-reading text-ink-400">{installationId?'Checking saved preferences…':'Checking saved training… You can keep teaching while this finishes.'}</p>}
    {homeCheck==='idle'&&<p role="status" className="text-reading text-ink-400">Saved training check paused while you teach. <button type="button" className="underline" onClick={()=>setTrainingStatusRefresh(value=>value+1)}>Check saved training</button></p>}
    {installationId&&homeCheck==='unavailable'&&<p role="status">Private preference status unavailable. <button type="button" className="underline" disabled={!!busy} onClick={()=>setTrainingStatusRefresh(value=>value+1)}>Check saved preferences</button></p>}
    {intakeStatus&&<p role="status" className="text-reading text-ink-300">{intakeStatus}</p>}
    {reviewedIntake&&!reviewedIntake.recordingId&&intakePanel}
    {!installationId&&busy&&!analysisInProgress&&<p role="status" className="text-reading text-ink-400">{busy}…</p>}{!installationId&&error&&<p role="alert" className="text-reading text-state-needs">{reasonLabel(error)}</p>}
    {!installationId&&trainingStep!==1&&evidenceLoading&&<p role="status" className="text-secondary text-ink-400">Loading saved examples…</p>}
    {!installationId&&!separateIntake&&evidenceError&&!analysisInProgress&&<p role="status" className="text-secondary text-state-needs">Saved examples couldn’t load. <button type="button" className="underline" disabled={!!busy||evidenceLoading} onClick={()=>setTrainingStatusRefresh(value=>value+1)}>Retry saved examples</button></p>}
    {!installationId&&applyNote&&<p role="status" className="text-reading text-ink-300">{applyNote}</p>}
    {!installationId&&directApplyInFlight.current&&<p role="status" className="text-reading text-ink-300">Checking saved lessons before application…</p>}
    {!installationId&&changesError&&trainingStep!==2&&!analysisInProgress&&(!separateIntake||trainingStep===3)&&<p role="alert" className="text-reading text-state-needs">{changesError==='training_local_unavailable'?'Saved lessons couldn’t load.':changesError.replaceAll('_',' ')} {!changes&&<button type="button" className="underline" disabled={changesBusy} onClick={()=>void loadChanges()}>Refresh training</button>}</p>}
    {!installationId&&extractionNote&&<div role="status" className="flex flex-wrap items-center gap-3 text-secondary text-ink-300"><p>{extractionNote}</p>{busy==='Finding the lessons in your feedback'?<button type="button" className="text-ui underline" onClick={()=>{extractionCancel.current=true;}}>Pause after this step</button>:lastFeedbackBatch&&<button type="button" className="text-ui underline" onClick={()=>void extractRecordingFeedback(lastFeedbackBatch)}>Resume extraction</button>}</div>}
    <div hidden={!installationId&&trainingStep!==1} className="space-y-7">
    {!installationId&&<>
    <section className="training-teach-intro"><h2>Teach something new</h2><p>{tukidoChat?'Mark up a result or tell Tukido what the agent should learn.':'Show it when you need to point. Say it when a sentence is enough.'}</p>{!tukidoChat&&<button id="training-chat-toggle" className="training-chat-mobile btn-outline" type="button" aria-expanded={true} aria-controls="training-companion" onClick={focusChat}>Say it in chat →</button>}</section></>}
    {!installationId&&tukidoChat&&<div className="coach-start-options" aria-label="Ways to coach">
      <button type="button" className="btn-outline" onClick={()=>document.getElementById('training-recent-results')?.focus()}>Mark up a recent run</button>
      {hasLocalCoaching!==false&&<><button type="button" className="btn-outline" onClick={()=>{
        if(coachingRecorderButton.current?.disabled===false)coachingRecorderButton.current.click();
        else tukidoChat.open('Coach');
      }}>Record your screen</button>
      <button type="button" className="btn-outline" onClick={openCaptureMenu}>Use a recording</button></>}
      {hasLocalCoaching!==false&&<p className="basis-full text-secondary text-ink-500">Screen recording includes your microphone and stays on this Mac.</p>}
    </div>}
    {!installationId&&<TrainingEntry slug={slug} lastRunId={lastRunId} runs={recentRuns} runsUnavailable={runsUnavailable} onSelectRun={openRun} selectedRunId={activeRunId} sourceActive={!!activeRunId||!!activeRecordingId||directSource} actions={!tukidoChat?<NewReview {...coachingRecorderProps}/>:undefined}/>}
    {!installationId&&(recoverableFeedback.length>0||savedFeedbackUnreadable>0)&&<section aria-label="Saved feedback to finish" className="space-y-3 rounded-xl border border-ink-800 p-4"><h3 className="text-lg font-medium">Continue your saved feedback</h3><p className="text-reading text-ink-400">Recovery history in this browser. Open a note to check its saved copy. Nothing is applied.</p>{savedFeedbackUnreadable>0&&<p role="status" className="text-reading text-state-needs">Some saved feedback needs its original file on this Mac or could not be reopened. Your notes have not been changed.</p>}{recoverableFeedback.map(note=><div key={note.fingerprint} className="space-y-2"><p className="line-clamp-2 text-reading text-ink-400">{note.feedback||'Saved visual feedback'}</p><button type="button" className="text-ui text-state-needs underline" disabled={!!busy||changesBusy||versionChanged||directVoiceDirty||runDirty||recordingDirty||!!runFeedbackRequest} onClick={()=>void reopenSavedFeedback(note)}>Continue saved feedback</button></div>)}</section>}

    {!installationId&&pendingRecordingId&&<div role="status" className="text-secondary text-ink-300">Another recording is ready. Your current feedback is preserved. <button type="button" className="underline" onClick={()=>{if(recordingDirty){setClosingRecording(false);setReplaceRecordingOpen(true);}else if(pendingRecordingId)openRecording(pendingRecordingId);}}>Annotate new recording</button></div>}

    {!installationId&&heldExtractions.length>0&&<details className="rounded-xl border border-amber-800/60 p-4 text-secondary"><summary className="cursor-pointer">Needs clarification ({heldExtractions.length})</summary>{heldExtractions.map(item=><div key={item.key} className="mt-4 space-y-2"><p>{item.text}</p><p className="text-secondary text-ink-400">{item.reason}</p></div>)}</details>}
    {!installationId&&questionAnswer&&(!questionsOpen||!questions?.items.some(q=>q.id===answeringQuestionId))&&<section aria-label="Your answer in progress" className={`space-y-3 rounded-xl border border-ink-700 p-4 ${legacyControls}`}>
      <h2 className="text-lg font-medium">Your answer in progress</h2><p className="text-reading text-ink-400">{questionExcerpt((questionAnswer.questions.find(q=>q.id===answeringQuestionId)||questionAnswer.questions[0]).question)}</p>{preparedQuestionAnswer}
    </section>}
    </div>
    {annotationDialogs}
    <div hidden={!installationId&&trainingStep!==2} className="space-y-7">
    {!installationId&&<div><h2 className="text-2xl font-medium tracking-tight">Review training</h2><p className="mt-2 text-reading text-ink-400">Check the lessons, edit anything you’d change, then continue.</p></div>}
    {exampleReview}{markedResultTraining}
    {!installationId&&session&&currentVersion&&<SavedReviewTeaching sessionId={session} versionId={currentVersion} target={savedReviewTarget} onClose={()=>setSavedReviewTarget(null)} onChanged={async()=>{await loadChanges();}} slug={slug}/>}

    {!installationId&&(historyBusy||historyError)&&<p role="status" className="text-reading text-ink-400">{historyBusy?'Loading earlier training…':historyError}</p>}
    {!installationId&&history&&<section aria-label="Earlier training" className="space-y-5"><header className="flex items-center justify-between gap-4"><h2 className="text-xl font-medium">Learnings</h2>{versionPicker}</header><p className="text-secondary text-ink-500">Earlier version · read-only</p>{history.sources.flatMap(source=>source.decisions.map(d=><details key={d.recordId} className="border-b border-ink-800 py-4"><summary className="cursor-pointer text-ui">{['draft','accepted'].includes(d.state)?d.decision.desiredBehavior||d.content.summary:'This teaching is no longer available for use.'}</summary><div className="space-y-3 pt-4 text-secondary leading-6 text-ink-400">{source.token&&d.content.derivatives?.[0]?.sha256&&['draft','accepted'].includes(d.state)&&<TrainingImage token={source.token} recordId={d.recordId} recordDigest={d.recordDigest} frameSha256={d.content.derivatives[0].sha256} enabled={!busy} context={`${history.sessionId}:${history.versionId}`} alt="Earlier teaching example"/>}{['draft','accepted'].includes(d.state)&&<p className="text-reading">{d.content.summary}</p>}<p>{d.state} · {relationLabel(d.content.relation)}</p></div></details>))}{!history.sources.length&&<p className="text-reading text-ink-500">No examples were returned for this version.</p>}</section>}
    {!installationId&&!tukidoChat&&!session&&!busy&&<button type="button" className="text-ui text-ink-300 disabled:opacity-40" disabled={!currentVersion||versionChanged} onClick={()=>{focusChat();}}>Start teaching →</button>}
    {!installationId&&session&&!history&&<TrainingDraftBundle applyContainer={applyContainer} busy={!!busy||changesBusy||versionChanged||!!pendingDemoLink||!!pendingRecordingLink||!!pendingAnswerLinks}
      drafts={visualDraftItems.map(({source,decision})=>({id:decision.recordId,digest:decision.recordDigest,judgment:decision.decision.why||decision.decision.desiredBehavior,appliesWhen:decision.decision.process,example:decision.decision.chosen,relation:decision.content.relation,category:decision.content.properties.map(property=>trainingPropertyLabel(property)).join(', '),creativeDirections:trainingDirectionsFromTaskFacts(decision.content.applicability?.taskFacts),renderEvidence:<TrainingImage token={source.token!} recordId={decision.recordId} recordDigest={decision.recordDigest} frameSha256={decision.content.derivatives![0].sha256} enabled={!busy&&!changesBusy} context={`${session}:${currentVersion}`} alt="Proposed teaching example" expandable/>}))}
      onExplain={id=>{const record=changes?.records.find(record=>record.recordId===id);if(record)void explainTeaching(record);}}
      explanationFor={id=>{const record=changes?.records.find(record=>record.recordId===id);const explanation=record&&explanations[`${changesIdentity.current}:${id}:${record.recordDigest}`];return explanation?<div role="status" className="mt-3 rounded-lg bg-ink-900/50 p-3 text-secondary leading-5 text-ink-300">{explanation.state==='loading'?'Explaining this lesson…':<TrainingExplanation text={explanation.text}/>}{explanation.state==='ready'&&<span className="mt-2 block text-ink-500">AI explanation · saved training unchanged</span>}</div>:null;}}
      onApply={ids=>void applyVisualDrafts(ids)} onEdit={id=>{const source=sources.find(source=>source.decisions.some(decision=>decision.recordId===id));const decision=source?.decisions.find(decision=>decision.recordId===id);if(source&&decision)void reviewDecision(source,decision);}}/>}
    {!installationId&&session&&!history&&<>
      {changes?<TrainingChanges onAcceptRecord={record=>void applyOneLesson(record)} onUndoRecord={record=>void applyOneLesson(record,'remove')} applyContainer={applyContainer} hideRunPanel hiddenRecordIds={hiddenDraftIds} value={changes} versionPicker={versionPicker} renderExample={learningExample} captionFor={learningCaption} busy={!!busy||changesBusy||versionChanged}
        onActivate={activateCandidate}
        onWithdraw={target=>mutateChanges('withdraw',{sourceEventId:target.eventId,expectedEventDigest:target.eventDigest})}
        onImport={(build,noteIndex)=>mutateChanges('creation-import',{buildRequestId:build.buildRequestId,replyId:build.replyId,replyDigest:build.replyDigest,noteIndex})}
        onPolicy={(enabled,policy)=>mutateChanges('policy',{expectedActiveVersionId:currentVersion,expectedPolicyDigest:policy.policyDigest,enabled})}
        onForce={target=>requestLearning({kind:'feedback',id:target.eventId,digest:target.eventDigest},'Please prepare a private learning from this selected feedback, preserving my meaning. If my preference is unclear, ask instead of inventing it.')}
        onEdit={editCandidate} onApplySelected={applyTextDrafts} onExplain={record=>void explainTeaching(record)} onInspect={setIntakeLesson} explanationFor={record=>{const explanation=explanations[`${changesIdentity.current}:${record.recordId}:${record.recordDigest}`];return explanation?<div role={explanation.state==='error'?'alert':'status'} className="mt-3 rounded-lg bg-ink-900/50 p-3 text-secondary leading-6 text-ink-300">{explanation.state==='loading'?'Explaining this lesson…':<TrainingExplanation text={explanation.text}/>}{explanation.state==='ready'&&<span className="mt-2 block text-secondary text-ink-500">AI explanation · saved training unchanged</span>}</div>:null;}}
        onRecord={(record,action)=>mutateChanges('records',{expectedActiveVersionId:currentVersion,recordId:record.recordId,expectedRecordDigest:record.recordDigest,expectedSnapshotDigest:changes.binding.snapshotDigest,action})}
        onTest={digest=>prepareCandidateTest(digest)}
        onPublish={()=>setPublicationReviewOpen(true)}/>:<p className="text-reading text-ink-500">{changesError?'Saved training changes are unavailable; existing evidence is preserved.':'Loading saved training changes…'}</p>}
      {changesError&&<p role="status" className="text-secondary text-ink-400">{changesError.replaceAll('_',' ')} <button type="button" disabled={changesBusy} onClick={()=>loadChanges()}>Refresh saved changes</button></p>}
    </>}
    {!installationId&&<button type="button" className="btn-primary" disabled={!!busy||changesBusy} onClick={()=>selectTrainingStep(3)}>Continue to Apply &amp; Test</button>}
    </div>
    {!installationId&&<section hidden={trainingStep!==3} aria-label="Apply and test training" className="space-y-6">
    <div className="flex items-center justify-between gap-3"><h2 className="text-2xl font-medium tracking-tight">Apply &amp; Test</h2><button type="button" className="text-ui text-action-accent underline underline-offset-4" onClick={()=>selectTrainingStep(2)}>Review selection</button></div><div ref={setApplyContainer} aria-label="Selected training to apply" className="space-y-4"/>
    <TrainingRunPanel value={changes} compatibleTrainingPending={continuity.state==='available'||directCarryPending===changesIdentity.current} progress={testProgress} busy={!!busy||changesBusy||versionChanged} onTest={digest=>prepareCandidateTest(digest)} onPublish={()=>setPublicationReviewOpen(true)} onActivate={activateCandidate} onApplyWithoutTest={digest=>activateCandidate(digest,null)}
      actions={runContext?<AgentActions {...runContext} workflowVersionId={runContext.workflowVersionId} inputContract={runContext.inputContract} inputContractDigest={runContext.inputContractDigest} slug={slug} name={agentName} align="start" presentation="training" statusUnavailable={runContext.statusUnavailable||runContext.workflowVersionId!==currentVersion} runRequest={runRequest} onQueued={()=>void loadChanges()}
        trainingChoices={{pendingUnknown:!!changesError,pending:false,canTest:!versionChanged&&!!changes?.test.canTest,delivered:!versionChanged&&changes?.test.status==='delivered'&&changes.test.snapshotDigest===changes.binding.snapshotDigest,savedAvailable:changes?.activation?.serving?.mode!=='snapshot_other_version',busy:!!busy||changesBusy,
         onPending:()=>{if(changes)void prepareCandidateTest(changes.binding.snapshotDigest);},onSaved:()=>setRunRequest({nonce:crypto.randomUUID(),binding:null})}}/>:<p className="mt-3 text-reading text-ink-500">Run setup is unavailable. Refresh this page to try again.</p>}/>
    </section>}
    <Modal open={uploadNoteBlocked} onClose={()=>setUploadNoteBlocked(false)} title={runFeedbackRequest?"Finish your proposed training":"Finish your current note"}><p className="text-reading text-ink-300">{runFeedbackRequest?"Close your current proposals before uploading another example. Your saved feedback and proposals remain available.":"Save or cancel your note before uploading another example. Your feedback stays where you left it."}</p><div className="mt-5 flex gap-4"><button type="button" className="text-ui text-ink-400" onClick={()=>setUploadNoteBlocked(false)}>Keep editing</button><button type="button" className="btn-primary" onClick={returnToCurrentNote}>{runFeedbackRequest?"Return to proposals":"Return to note"}</button></div></Modal>
    <div hidden={!installationId&&view!=='settings'} className={`space-y-6 ${legacyControls}`}>
    {installationId
      ? <p className="text-reading">A revision changes one result. To save a private preference for future runs of this version, add an example, save your feedback and review the draft. Only your installation can use it. The trainer’s agent stays unchanged.</p>
      : <p className="text-reading">Teach visual decisions from your own video or image without starting a run. Accepted decisions are eligible only for the exact agent version and stages shown here, and can later be stopped for new runs or have permission withdrawn.</p>}
    {!installationId&&<Link className="btn-outline" href={`/training/${encodeURIComponent(slug)}/listing${currentVersion?`?versionId=${encodeURIComponent(currentVersion)}`:''}`}>Manage marketplace listing and visibility</Link>}
    {!preferenceUnavailable && suggestionNote && <p role="status">{suggestionNote}</p>}
    {!installationId && (changes?.publication.canPrepare?<TrainingDetails title="Advanced image custody and fork permissions" open={!!forkPermission}><PublisherTeachingRelease slug={slug} versionId={currentVersion} forkPermission={forkPermission}/></TrainingDetails>:<PublisherTeachingRelease slug={slug} versionId={currentVersion} forkPermission={forkPermission}/>)}
    </div>
    {suggestionNote&& !installationId&&view!=='settings'&&<p role="status" className="rounded-lg border border-ink-700 p-3 text-reading">{suggestionNote}</p>}
    </div></div>
    {installationId && versionChanged && <p role="alert" className="text-reading">This preference session belongs to another installed version. Reopen your agent’s private preferences; no teaching is moved automatically.</p>}
    {installationId && pendingDemoLink && <p role="status">The draft still needs a confirmed link to your feedback. <button disabled={!!busy || preferenceUnavailable} onClick={() => work("Linking the preserved preference feedback", () => linkDemoAnnotation(pendingDemoLink))}>Retry feedback link</button></p>}
    {!installationId && versionChanged && <section role={activeVersionTrainingIsReady ? 'status' : 'alert'} className={`rounded-xl border p-4 space-y-3 ${legacyControls} ${activeVersionTrainingIsReady ? 'border-emerald-800' : 'border-ink-700'}`}>
      <h2 className="font-semibold">{continuity.state==='carried'?'Earlier training carried forward':continuity.state==='available'?'Earlier training can be reused':continuity.state==='review'?'Review training for this update':canStartPrivateSuccessor?'Set up a private test':'Earlier training status needs checking'}</h2>
      {continuity.state==='carried'?<p>{continuity.count} compatible {continuity.count===1?'lesson from an earlier version is':'lessons from earlier versions are'} available to this version. You do not need to upload or approve {continuity.count===1?'it':'them'} again.</p>
        :continuity.state==='available'?<p>{continuity.count} compatible {continuity.count===1?'lesson from an earlier version will':'lessons from earlier versions will'} carry forward when you run your agent. You do not need to recreate the examples.</p>
        :continuity.state==='unknown'||(continuity.state==='no_reference_carry'&&!canStartPrivateSuccessor)?<><p>Your saved training is preserved. We could not confirm which earlier lessons this version can use.</p><button disabled={!!busy} onClick={()=>setTrainingStatusRefresh(value=>value+1)}>Check training status</button></>
        :null}
      {(canStartPrivateSuccessor || continuity.state === 'review' ||
        (['carried','available'].includes(continuity.state) && !carryCoversSession)) && <>
        {canStartPrivateSuccessor ? <p>Run a private test of this update. Your earlier lessons stay saved.</p> : <>
          <p>{continuity.state === 'review' ? 'The update needs a training review.'
            : 'The selected older session is separate from this carry. Review its lessons if you want to reuse them here.'}</p>
          <p>Keep your earlier examples and review what has changed before adding or changing lessons.</p>
        </>}
        <details>
          <summary>{canStartPrivateSuccessor ? 'Set up the test' : 'Review earlier training'}</summary>
          {!canStartPrivateSuccessor && <p className="text-reading mt-3">Start a session for this version to add or revise the affected lessons. Existing lessons and their history stay saved.</p>}
          <label className="mt-3 flex gap-3">
            <input type="checkbox" checked={transitionConfirmed} disabled={!!busy} onChange={event=>setTransitionConfirmed(event.target.checked)}/>
            Start a new training session for the updated agent.
          </label>
          <button disabled={!!busy||!transitionConfirmed||!currentVersion} onClick={()=>void beginVersionSuccessor()}>Start successor training session</button>
        </details>
      </>}
      {carryCoversSession&&['carried','available'].includes(continuity.state)&&<button type="button" className="btn-primary" disabled={!!busy} onClick={()=>void beginVersionSuccessor(true)}>Continue training</button>}
    </section>}
    <div id="training-demonstration" hidden={!installationId&&(view!=='teach'||directSource)} className={`space-y-4 rounded-xl border border-ink-800 p-5 ${legacyControls}`}>
    {!installationId&&<div><h2 className="text-lg font-medium">Your demonstration</h2><p className="mt-2 text-reading text-ink-400">Choose a recording or image, then select the moment you want to teach.</p></div>}
    <label className="flex gap-3 text-ui leading-6"><input type="checkbox" checked={consent} disabled={!!busy || versionChanged} onChange={(event) => setConsent(event.target.checked)} />{installationId?"I have permission to use this output and save bounded private preference evidence for one year":OWNER_SOURCE_CONSENT}{installationId&&" The original stays on this computer. I can stop future selection or withdraw permission below."}</label>

    <button className="btn-primary" disabled={!consent || !!busy || versionChanged || !currentVersion || preferenceUnavailable} onClick={()=>void add()}>Add training source</button>
    </div>
    {installationId&&busy&&homeCheck!=='pending' && <p role="status" aria-live="polite">{busy}…</p>}{installationId&&error && <p role="alert">{reasonLabel(error)}</p>}
    {!preferenceUnavailable&&evidenceReview}

    <div hidden={!installationId&&view!=='teach'}>
    {installationId&&!preferenceUnavailable&&!pendingDemoLink&&manualEditor}
    </div>
    {!installationId&&<section className="training-learned" aria-labelledby="training-learned-heading"><header className="training-section-heading"><div><h2 id="training-learned-heading">Learnings</h2><p>Coach lessons apply to your runs. You choose which lessons to publish.</p></div>{hasLocalCoaching===true&&<button type="button" className="text-ui underline text-ink-400" onClick={()=>selectTrainingStep(2)}>See saved training →</button>}</header>
      {!canReadCoachChanges?<p className="training-read-note" role="status">
        {coachBusy?'Checking Coach lessons…'
          :coachError||coachAgent?.liveLessons==null?'Coach lessons couldn’t load. Your saved training is unchanged.'
          :coachAgent.liveLessons===0?'No Coach lessons are active for this version.'
          :`${coachAgent.liveLessons} Coach ${coachAgent.liveLessons===1?'lesson is':'lessons are'} active for this version.`}
      </p>:changes?<>{changes.records.filter(record=>changes.activation?.serving?.activeRecordIds?.includes(record.recordId)&&record.summary).slice(0,5).map(record=><article key={record.recordId} className="training-learned-row"><div><p className="text-reading">{teachingCaption(record.summary)}</p><p className="mt-2 text-secondary text-ink-500">{record.sourceKind==='creation_notes'?'From your agent creation chat':record.sourceKind==='legacy_evidence'?'From your reviewed example':'From your feedback'}{record.createdAt?` · ${new Date(record.createdAt).toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'})}`:''}</p><TrainingDirectionLabel scope={record.creativeDirections}/></div><button type="button" disabled={!!busy||changesBusy||versionChanged} onClick={()=>void applyOneLesson(record,'remove')}>Remove</button><button type="button" disabled={!!busy||changesBusy||versionChanged} onClick={()=>editCandidate(record)}>{record.sourceKind==='legacy_evidence'?'Edit example':'Change it'}</button></article>)}{changes.activation?.serving?.activeRecordIds?.length===0&&<p className="training-empty">No Coach lessons are active for this version.</p>}{!changes.activation?.serving?.activeRecordIds&&<p className="training-read-note">Open saved training to check the lessons currently used by your agent.</p>}</>:<p className="training-read-note">{changesError?'Coach lessons couldn’t load. Your saved training is unchanged.':'Checking Coach lessons…'}</p>}
      <p className="mt-3 text-secondary text-ink-400">
        This count excludes rules saved from your feedback.{' '}
        <Link className="underline" prefetch={false} href={`/workflows/${encodeURIComponent(slug)}?source=generated&tab=setup#agent-learnings`}>View private rules from Work in Setup</Link>
      </p>
    </section>}
    {!installationId&&<MarketplaceSubmission slug={slug} versionId={currentVersion} reviewPublicVersion={hasLocalCoaching===true?<button type="button" className="btn-primary" disabled={!currentVersion||!!busy||changesBusy||versionChanged} onClick={()=>void openPublicVersionReview()}>Review public version</button>:hasLocalCoaching===false?<a className="btn-primary" href={`implexa://training/${encodeURIComponent(slug)}#public-version`}>Review public version in Tukido</a>:null}/>}
    {!installationId&&publicationReviewOpen&&!changes&&<p role="status" className="text-reading text-ink-400">{changesError?<>The public version could not be opened. <button type="button" className="underline" onClick={()=>void loadChanges()}>Retry</button></>:'Opening the public version…'}</p>}
    {!preferenceUnavailable&&<TrainingDetails title={installationId?'Private preference history':'History and details'} open={!!installationId||view==='history'||view==='settings'||questionsOpen}>
    {!installationId&&<TrainingDetails title="Past agent questions"><button type="button" onClick={()=>{setQuestionsOpen(true);if(!questions)void loadQuestions();window.requestAnimationFrame(()=>revealTrainingElement('training-questions'));}}>Questions from your agent →</button></TrainingDetails>}
    <div hidden={!installationId&&(trainingStep!==1||!questionsOpen)} className={`space-y-5 ${legacyControls}`}>
    {!installationId && <section className="rounded border border-ink-700 p-4 space-y-3" id="training-questions" aria-labelledby="trainer-questions-heading">
      <div className="flex justify-between gap-3"><h2 id="trainer-questions-heading" className="text-lg font-medium">Questions from your agent</h2><button type="button" onClick={()=>setQuestionsOpen(false)}>Close</button></div>
      <p className="text-reading text-ink-400">These are optional training questions from past runs. Choose Answer to share what you would do and why.</p>
      <button disabled={questionsBusy || !!busy} onClick={() => loadQuestions()}>{questions ? 'Refresh recorded questions' : 'Load recorded questions'}</button>
      {questionsBusy && <p role="status">Loading recorded questions…</p>}{questionsError && <p role="alert">{questionsError}</p>}
      {questions && questions.items.length === 0 && <p>No recorded questions were returned for this agent.</p>}
      {questions && questionGroups(questions.items).map(group => <section key={`${group[0].questionVersionId}:${group[0].stage}:${group[0].property}`} className="rounded border border-ink-800 p-3 space-y-2">
        <h3 className="font-medium">{trainingPropertyLabel(group[0].property)}</h3>

        {group.map(q => <article key={q.id} className="border-t border-ink-800 pt-2 space-y-1">
          <p className="text-secondary text-ink-500">Your agent asked:</p><p id={`question-text-${q.id}`} className={`${answeringQuestionId===q.id?'':'line-clamp-3'} text-reading text-ink-200`}>{questionExcerpt(q.question)}</p>
          <button id={`answer-question-${q.id}`} type="button" disabled={!!busy||questionsBusy||!!questionAnswer||!!pendingAnswerLinks} aria-expanded={answeringQuestionId===q.id} aria-controls={`question-answer-panel-${q.id}`} onClick={()=>openQuestionAnswer(q.id)}>{answeringQuestionId===q.id?'Close answer':'Answer'}</button>
          {answeringQuestionId===q.id&&<div id={`question-answer-panel-${q.id}`} className="space-y-3 rounded-xl border border-ink-700 p-4">
            {!questionAnswer?<><label className="block text-ui">Your guidance<textarea id={`question-answer-${q.id}`} aria-describedby={`question-text-${q.id}`} className="mt-2 block min-h-28 w-full rounded-lg border border-ink-700 bg-ink-950 p-3" maxLength={2000} placeholder="Tell your agent what you would choose and why…" value={rawAnswer} onChange={event=>setRawAnswer(event.target.value)}/></label>
            <p className="text-secondary text-ink-400">Next, add an example or link a saved lesson. You’ll review the teaching before applying it.</p>
            <button type="button" className="btn-primary" disabled={!!busy||questionsBusy||!!pendingAnswerLinks||!questionIds.length||!rawAnswer.trim()||!questions?.activeVersionId} onClick={prepareQuestionAnswer}>Use this answer</button></>:questionsOpen?preparedQuestionAnswer:null}
          </div>}
          <TrainingDetails title="Question details"><p className="text-reading whitespace-pre-wrap">{q.question}</p><label className="flex gap-2"><input type="checkbox" aria-label={`Select question ${q.questionId}`} checked={questionIds.includes(q.id)} disabled={!!busy||!!pendingAnswerLinks||answeringQuestionId===q.id} onChange={event=>includeQuestion(q.id,event.target.checked)}/>Include this question in the same answer</label><p>A returned reference is not proof that it answered the question or was applied.</p><p>question version {shortId(q.questionVersionId)} · {trainingStageLabel(q.stage)}</p><p className="text-reading">{Math.max(...group.map(item=>item.recurrenceCount))} recorded questions for this version, stage and property; {group.length} loaded here. These are not necessarily the same question.</p>
          <p><Link href={`/runs/${q.runId}`}>Run {shortId(q.runId)}</Link> · {q.runState || q.runStatus || 'State not recorded'} · {q.sceneElement}</p>
          <p>{questionOutcomeLabel(q.outcome)}</p>
          <p>Returned reference IDs: {q.returnedReferenceIds.length ? q.returnedReferenceIds.map(shortId).join(', ') : 'none'}.</p>
          <p className="text-reading">Fallback and linked frame evidence were not recorded. Choose your own authorized teaching frame below; no run frame is imported.</p>
          {q.teachings.map(t => <p key={`${t.sessionId}:${t.recordId}`}>
            {t.state === 'taught' ? 'Taught — currently eligible, not proof of selection or application' : t.state === 'prepared' ? 'Prepared — review and accept the evidence draft separately' : `Not currently eligible${t.reason ? `: ${reasonLabel(t.reason)}` : ''}`} · teaching {shortId(t.recordId)} · target {shortId(t.targetVersionId)}.
          </p>)}
          </TrainingDetails>
        </article>)}
      </section>)}
      {questions?.nextCursor && <button disabled={questionsBusy || !!busy} onClick={() => loadQuestions(questions.nextCursor)}>Load more recorded questions</button>}



    </section>}
    </div>
    {!installationId&&<div><TrainingDetails title="Training readiness & version details"><span id="training-readiness"/>

    {!installationId&&session&&currentVersion&&!versionChanged&&<div className="space-y-2">
      <button type="button" className="text-ui underline" onClick={()=>void loadSavedIntakes()}>Saved agent changes</button>
      {savedIntakes?.identity===changesIdentity.current&&<div className="space-y-2">
        {!savedIntakes.plans.length&&<p className="text-reading text-ink-400">No saved agent changes for this version.</p>}
        {savedIntakes.plans.map(plan=><button type="button" key={plan.planId} className="btn-outline block text-left text-ui"
          onClick={()=>{setIntakeReview({plan,sessionId:session});document.getElementById('training-workspace')?.scrollIntoView?.({block:'start'});}}>
          {plan.changes[0].instruction}
        </button>)}
      </div>}
    </div>}
    {separateIntake&&changesError&&<p role="status">Saved lessons couldn’t load. <button type="button" className="underline" disabled={changesBusy} onClick={()=>void loadChanges()}>Refresh saved lessons</button></p>}
    {readinessNeedsAttention&&versionTransition?.sources.some(source=>source.decisions.some(decision=>decision.state==='accepted'))&&<button type="button" onClick={()=>openTrainingHistory('training-earlier')}>Review training from earlier versions</button>}
    {acceptedEvidenceCount > 0 && <p role="status" className="text-reading rounded border border-emerald-600 p-3">Evidence accepted: {acceptedEvidenceCount} immutable decision{acceptedEvidenceCount === 1 ? '' : 's'} in this session. Acceptance preserves the teaching; Agent readiness is verified separately below.</p>}
    {readinessCheckComplete && currentVersion && !requirementsAreCurrent && !activeVersionTrainingIsReady && <section role="alert" className="rounded border border-amber-500 p-4 space-y-2"><h2 className="font-semibold">Manager reference training readiness unavailable</h2><p className="text-reading">Tukido cannot verify the required stage and quality-reference pairs for this exact active version. Accepted evidence remains preserved. Decision, procedure, criterion, and machine-custody requirements are verified separately at run prelaunch.</p></section>}
    {!installationId && trainingNeedsCoach && managerTrainingRequirements && <section role="alert" className="rounded border border-amber-500 p-4 space-y-2"><h2 className="font-semibold">Evidence accepted — reference training not ready</h2><p className="text-reading">The immutable Agent policy still requires accepted visual-reference evidence at the stage/property routes below. Create or explicitly expand successor drafts, review their exact evidence, and accept each new digest. Tukido does not silently widen an accepted record. Other Manager families are verified separately before a run starts.</p><ul className="list-disc pl-5">{managerTrainingRequirements.missingPairs.map((pair) => <li key={coveragePairKey(pair)}>{trainingStageLabel(pair.stage)} · {pair.property.replaceAll('_', ' ')} · {relationLabel(pair.relation)}</li>)}</ul></section>}
    {readinessCheckComplete && (acceptedEvidenceCount > 0 || (managerCoverage?.acceptedLocalRecordCount || 0) > 0) && !coverageCanClaimReady && !coverageNeedsUpdate && <section role="alert" className="rounded border border-amber-500 p-4 space-y-2"><h2 className="font-semibold">Manager coverage status unavailable</h2><p className="text-reading">Tukido cannot prove that this exact agent version can consume the accepted evidence across its training sessions. Update Desktop or reload after the coverage service is available. The evidence remains preserved, but this page will not describe it as ready for a run.</p></section>}
    {coverageNeedsUpdate && managerCoverage && <section role="alert" className="rounded border border-amber-500 p-4 space-y-2"><h2 className="font-semibold">Agent update required before this evidence can guide runs</h2><p className="text-reading">{managerCoverage.reason === 'manager_quality_coverage_unclassified_training' ? 'This version has no Manager training-coverage policy.' : 'This version does not cover every accepted evidence property, relation, and stage.'} This is the version-wide result across all training sessions for this immutable agent version. Your accepted evidence remains immutable and preserved, but uncovered decisions cannot be selected at planning or any other uncovered stage.</p><p className="text-reading">Publish a new immutable agent version with Manager v3 coverage for the listed evidence. Existing accepted records will not be rewritten.</p>{managerCoverage.uncoveredPairs.length > 0 && <ul className="list-disc pl-5">{managerCoverage.uncoveredPairs.map((pair) => <li key={coveragePairKey(pair)}>{trainingStageLabel(pair.stage)} · {pair.property.replaceAll('_', ' ')} · {relationLabel(pair.relation)}</li>)}</ul>}</section>}
    {coverageCanClaimReady && managerCoverage?.contractVersion === 'manager-training-coverage.v1' && <p role="status" className="text-reading rounded border border-emerald-600 p-3">This immutable agent version classifies all {managerCoverage.acceptedPairs.length} accepted stage-scoped evidence routes across all training sessions.</p>}
    {coverageCanClaimReady && managerCoverage?.contractVersion === 'manager-training-coverage.v2' && <section role="status" className="rounded border border-ink-700 p-3 space-y-2"><h2 className="font-semibold">Private training routing available</h2><p className="text-reading">{managerCoverage.coveredPairs.length} required-policy routes · {managerCoverage.optionalPairs.length} optional taste routes. Optional taste can guide supported decisions without editing this agent. Each run selects a bounded set; eligibility does not mean an example was selected or applied.</p>{managerCoverage.optionalPairs.length > 0 && <ul className="list-disc pl-5">{managerCoverage.optionalPairs.map((pair) => <li key={coveragePairKey(pair)}>{trainingStageLabel(pair.stage)} · {pair.property.replaceAll('_', ' ')} · {relationLabel(pair.relation)} · Optional taste</li>)}</ul>}{managerCoverage.unsupportedPairs.length > 0 && <div className="text-state-needs"><p className="text-reading">{managerCoverage.unsupportedPairs.length} accepted routes are not supported by this routing policy. They remain saved, are not selected through optional routing, and do not block other supported training.</p><ul className="list-disc pl-5">{managerCoverage.unsupportedPairs.map((pair) => <li key={coveragePairKey(pair)}>{trainingStageLabel(pair.stage)} · {pair.property.replaceAll('_', ' ')} · {relationLabel(pair.relation)} · Unsupported</li>)}</ul></div>}</section>}
    {coverageCanClaimReady && trainingIsReady && managerTrainingRequirements && <p role="status" className="text-reading rounded border border-emerald-600 p-3">Manager reference training ready: all {managerTrainingRequirements.requiredPairs.length} critical request-admission visual-reference routes are explicitly fulfilled for this immutable version. This preflight does not cover every declared reference; first launch verifies all declared references, decisions, procedures, criteria, custody, and the exact selected evidence set.</p>}

    </TrainingDetails></div>}
    <div id="training-history" hidden={!installationId&&view!=='history'} className="space-y-5 [&_button]:mr-2">
    {!installationId && versionTransition && <TrainingDetails title="Training from earlier versions">
      <div id="training-earlier"/>
      <p className="text-reading">Earlier examples are saved here. Review one if you want to teach it again or adapt it for this version. Applying it still happens in Step 3.</p>
      <button type="button" disabled={!!busy} onClick={requestTrainingUpload}>Add original video or image</button>
      <TrainingDetails title="Version details"><p className="text-reading">Earlier version {shortId(versionTransition.fromVersion)} · Current version {shortId(sessionVersion)}. The original records stay unchanged. Reusing one creates a separate draft that needs a fresh preview and review.</p></TrainingDetails>
      <ul className="space-y-3">{versionTransition.sources.flatMap(oldSource=>oldSource.decisions.filter(decision=>decision.state==='accepted').map(decision=>{
        const matched=sources.find(candidate=>candidate.metadata.sha256===oldSource.metadata.sha256);
        const alreadyCreated=matched?.decisions.some(candidate=>candidate.content.relation===decision.content.relation&&candidate.content.anchor.startMs===decision.content.anchor.startMs&&candidate.content.summary===decision.content.summary);
        return <li key={decision.recordId} className="rounded-lg border border-ink-800 p-4 space-y-3">
          <p className="text-secondary text-ink-400">{formatTrainingTime(decision.content.anchor.startMs)} · {oldSource.localName||'Earlier example'}</p>
          <p className="text-reading line-clamp-3">{decision.decision.why||decision.decision.desiredBehavior||decision.content.summary}</p>
          {!matched&&<p className="text-reading text-ink-400">Add the original video or image above to review this example.</p>}
          {alreadyCreated?<p role="status" className="text-reading text-ink-400">Already added for this version.</p>:<button disabled={!!busy||!matched} onClick={()=>matched&&prepareVersionSuccessor(matched,decision)}>Review for this version</button>}
          <TrainingDetails title="Technical details"><p>Source SHA-256 {shortId(oldSource.metadata.sha256)} · Evidence {shortId(decision.recordDigest)}</p><p>{decision.content.properties.map(item=>item.replaceAll('_',' ')).join(', ')}</p></TrainingDetails>
        </li>;
      }))}</ul>
    </TrainingDetails>}
    <div id="training-recovery" className={`space-y-3 ${legacyControls}`}>
      {pendingAnswerLinks && <div role="status"><p>The evidence draft is preserved. {pendingAnswerLinks.answer.questions.length} answer link(s) remain unverified.</p><button disabled={!!busy} onClick={() => work('Retrying the saved answer links', () => linkAnswers(pendingAnswerLinks))}>Retry answer links</button></div>}
      {!installationId && pendingDemoLink && <div role="status"><p className="text-reading">The teaching draft and original demonstration annotation are preserved. Their link remains unverified.</p><button disabled={!!busy} onClick={() => work('Retrying the saved demonstration link', () => linkDemoAnnotation(pendingDemoLink))}>Retry demonstration link</button></div>}
    {pendingRecordingLink&&<section className="rounded-xl border border-ink-800 p-4"><p className="mb-3 text-reading text-ink-400">Your recording teaching is saved. Finish linking it to the recording.</p><button disabled={!!busy} onClick={()=>work('Linking the saved recording teaching',()=>linkRecording(pendingRecordingLink))}>Retry recording link</button></section>}
    {failed.map(draft=><section key={draft.token} className="rounded-lg border border-ink-800 p-4 space-y-2" aria-label="Preserved source draft">
      <p className="font-medium">An upload did not finish</p><p className="text-reading text-ink-400">Your existing training is still saved.</p>
      {draft.retryable?<button disabled={!!busy} onClick={()=>work('Retrying registration',async()=>{await requireCurrentScope();await call('register',{token:draft.token});await load(session);})}>Retry upload</button>:<><p className="text-reading text-ink-400">Choose the video or image again to make a new attempt. You can also remove this unfinished upload.</p><button type="button" disabled={!!busy} onClick={requestTrainingUpload}>Choose file again</button><button disabled={!!busy} onClick={()=>discardDraft(draft)}>Remove unfinished upload</button></>}
      <TrainingDetails title="Technical details"><p>{reasonLabel(draft.reason)}</p></TrainingDetails>
    </section>)}
    {pending.map(draft=><section key={`${draft.token}:${draft.key}`} className="rounded-lg border border-ink-800 p-4 space-y-2" aria-label="Preserved decision draft"><p className="font-medium">A teaching did not finish saving</p><p className="text-reading text-ink-400">Your draft is preserved.</p>{draft.retryable?<button disabled={!!busy} onClick={()=>work('Retrying saved decision',async()=>{await requireCurrentScope();await call('retryDraft',{token:draft.token,key:draft.key});await load(session);})}>Retry saving</button>:<><p className="text-reading text-ink-400">This draft cannot be saved again as it is. Review it before starting a new teaching.</p><button disabled={!!busy} onClick={()=>discardDraft(draft)}>Remove unfinished draft</button></>}<TrainingDetails title="Technical details"><p>{reasonLabel(draft.reason)}</p></TrainingDetails></section>)}
    </div>
    {sourceHistory}
    </div>
    {!installationId&&<div className="flex flex-wrap gap-x-6 gap-y-3 border-t border-ink-800 pt-5 text-secondary text-ink-500"><button type="button" onClick={()=>view==='history'?setView('start'):openTrainingHistory()} aria-expanded={view==='history'}>Questions & history</button><button type="button" onClick={()=>setView(view==='settings'?'start':'settings')} aria-expanded={view==='settings'}>Sharing & settings</button><TrainingInfo label="Version details">Active version: {shortId(currentVersion)}{sessionVersion?` · Session version: ${shortId(sessionVersion)}`:''}</TrainingInfo></div>}
    </TrainingDetails>}
    </div>
    {!installationId&&!tukidoChat&&coachingChat}
    </div>
    </div>
    {!installationId&&<Modal open={!!decisionSelection} onClose={()=>{if(runDirty||recordingDirty||directVoiceDirty){setDecisionCloseNotice('Save or cancel your current note before closing this review.');return;}if(!busy&&!changesBusy&&!decisionChildBlocked){decisionReviewEpoch.current++;if(decisionSelection?.source==='recording_agent'){setAgentProposal(null);setPendingSavedAgentProposal(null);}setDecisionSelection(null);}}} title={`Decision ${Math.max(1,(coachAgent?.decisions.findIndex(item=>item.id===decisionSelection?.id)??0)+1)} of ${coachAgent?.decisions.length||1}`}>
      {decisionSelection&&<div className="space-y-5">
        <p className="training-read-note">Review the guidance before it changes your agent.</p>
        {decisionReviewBusy?<p role="status">Opening the saved decision…</p>:decisionReviewError?<p role="alert">{decisionReviewError}</p>:<>
          {decisionSelection.kind==='lesson'&&(()=>{const record=changes?.records.find(r=>r.recordId===decisionSelection.id&&r.recordDigest===decisionSelection.digest);
            return record?<><h3 className="text-lg font-medium">The agent will learn</h3>{decisionImage&&<img src={decisionImage.image} alt="Exact saved teaching example" className="w-full rounded-xl"/>}<div className="rounded-xl border border-ink-700 p-4 text-reading ">{record.summary}<TrainingDirectionLabel scope={record.creativeDirections}/></div><p className="text-secondary text-ink-400">Applies to your future runs. Publishing to customers remains separate.</p><div className="flex flex-wrap gap-3"><button type="button" className="btn-primary" disabled={!!busy||changesBusy||versionChanged||record.creativeDirections===null||record.sourceKind==='legacy_evidence'&&!record.included&&!decisionImage} onClick={()=>void applyOneLesson(record)}>Accept learning</button><button type="button" className="btn-outline" disabled={!!busy||changesBusy} onClick={()=>{setDecisionSelection(null);editCandidate(record);}}>{record.sourceKind==='legacy_evidence'?'Edit example':'Change it'}</button><button type="button" className="text-ui text-ink-400" disabled={!!busy||changesBusy} onClick={()=>void mutateChanges('records',{expectedActiveVersionId:currentVersion,recordId:record.recordId,expectedRecordDigest:record.recordDigest,expectedSnapshotDigest:changes!.binding.snapshotDigest,action:'remove'}).then(value=>{if(value?.ok){setDecisionSelection(null);setCoachRefresh(n=>n+1);}})}>Don’t teach this</button></div></>:<p role="status">{changesError?'This lesson could not load. Refresh saved training.':'Loading the saved lesson…'}</p>;})()}
          {decisionSelection.kind==='question'&&<TrainingOpportunities onBlockingChange={setDecisionChildBlocked} selectedReceipt={{id:decisionSelection.id,digest:decisionSelection.digest,versionId:decisionSelection.versionId}} questions={questions?{...questions,items:questions.items.filter(q=>q.id===decisionSelection.id&&q.receiptDigest===decisionSelection.digest)}:null} sessionId={sessionVersion===currentVersion?session:null} versionId={currentVersion||decisionSelection.versionId} disabled={!!busy||changesBusy||versionChanged} onStart={()=>startPrivateTraining(false)} onSaved={()=>{setDecisionSelection(null);setDecisionChildBlocked(false);void loadChanges();void loadQuestions();setCoachRefresh(n=>n+1);selectTrainingStep(2);}}/>}
          {decisionSelection.kind==='customer'&&<CustomerTrainingInbox groupSource={groupSource} key={`${ownerId}:${currentVersion}:${decisionSelection.id}:${decisionSelection.digest}`} onBlockingChange={setDecisionChildBlocked} selectedId={decisionSelection.id} selectedDigest={decisionSelection.digest} slug={slug} ownerId={ownerId||''} sessionId={sessionVersion===currentVersion?session:null} versionId={currentVersion} disabled={!!busy||changesBusy||versionChanged} onStart={()=>startPrivateTraining(false)} onSaved={()=>{setDecisionSelection(null);void loadChanges();setCoachRefresh(n=>n+1);selectTrainingStep(2);}} onOwnExample={()=>{setDecisionSelection(null);showTeaching();}}/>}
          {decisionSelection.kind==='agent_change'&&decisionSelection.source==='annotation_gap'&&decisionSelection.sessionId&&<TrainingOperatingChanges onlyId={decisionSelection.id} expectedDigest={decisionSelection.digest} sessionId={decisionSelection.sessionId} versionId={decisionSelection.versionId} slug={slug} refreshKey={operatingRefresh} disabled={!!busy||changesBusy||versionChanged||runContext?.revisePending===true||!runContext||runContext.statusUnavailable===true} onResume={analysis=>{setDecisionSelection(null);void resumeOperatingAnalysis(analysis);}}/>}
          {decisionSelection.kind==='agent_change'&&decisionSelection.source==='intake_plan'&&<SavedIntakeDecision item={decisionSelection} disabled={!!busy||changesBusy||versionChanged||runContext?.revisePending===true||!runContext||runContext.statusUnavailable===true} onClose={()=>setDecisionSelection(null)} onChanged={()=>setCoachRefresh(n=>n+1)}/>}
          {decisionSelection.kind==='agent_change'&&decisionSelection.source==='recording_agent'&&(agentProposal?.suggestionId===decisionSelection.id&&agentProposal.suggestionDigest===decisionSelection.digest?recordingToolPanel:!decisionReviewError&&<p role="status">Loading the saved tool proposal…</p>)}

        </>}
        {decisionCloseNotice&&<p role="status" className="text-reading text-state-needs">{decisionCloseNotice}</p>}{busy&&<p role="status" className="text-reading">{busy}…</p>}{error&&!(decisionSelection.kind==='customer'&&!currentVersion&&error===LOCAL_SOURCE_REQUIRED)&&<p role="alert" className="text-reading text-state-needs">{reasonLabel(error)}</p>}{changesError&&<p role="status" className="text-reading text-state-needs">{changesError.replaceAll('_',' ')}</p>}
        <button type="button" className="text-ui text-ink-400 underline" disabled={!!busy||changesBusy||decisionReviewBusy||decisionChildBlocked||runDirty||recordingDirty||directVoiceDirty} onClick={()=>{const items=coachAgent?.decisions||[],index=items.findIndex(item=>item.id===decisionSelection.id),next=items[index+1];if(next)void openDecision(next);else setDecisionSelection(null);}}>Decide later →</button>
      </div>}
    </Modal>}
    {!installationId&&<Modal open={!!intakeLesson} onClose={()=>setIntakeLesson(null)} title="Check this lesson for agent changes">
      <p className="text-reading text-ink-300">Tukido will send this saved lesson and the current step descriptions to Anthropic Claude to suggest relevant step or tool changes.</p>
      <button type="button" className="btn-primary mt-4" disabled={!!busy||versionChanged} onClick={()=>{if(intakeLesson)void inspectIntakeLesson(intakeLesson);}}>Check lesson</button>
    </Modal>}
    {!installationId&&<Modal open={uploadOpen} onClose={()=>{setUploadOpen(false);setConsent(false);setDiscardDraftConfirmed(false);}} title="Upload and annotate Video/Image">
      <label className="flex items-start gap-3 text-ui leading-6 text-ink-300"><input type="checkbox" className="mt-1" checked={consent} onChange={e=>setConsent(e.target.checked)}/><span>{OWNER_SOURCE_CONSENT}</span></label>
      {[demoText,chosen,why,process,behavior].some(s=>s.trim())&&<label className="mt-4 flex items-start gap-3 text-ui leading-6 text-ink-300"><input type="checkbox" className="mt-1" checked={discardDraftConfirmed} onChange={e=>setDiscardDraftConfirmed(e.target.checked)}/><span>Discard my unsaved annotation and wording before opening a new source. Saved feedback and the recorded question stay available.</span></label>}
      <p className="mt-4 text-secondary text-ink-400">MP4, {uploadOpen&&ownerId&&bridge()?.trainingUploadPickerContractVersion==='1'?'MOV, ':''}PNG, JPEG or WebP.</p>
      {!questionAnswer&&<p className="mt-3 text-reading text-ink-400">Tukido checks for narration on this Mac. Anthropic Claude uses the transcript, selected screenshots and current step descriptions to suggest learnings and changes to your agent. Open as reference to give feedback yourself.</p>}
      <div className="mt-5 flex flex-wrap gap-3">
        {!questionAnswer&&<button type="button" className="btn-primary" disabled={!!busy||!consent||([demoText,chosen,why,process,behavior].some(s=>s.trim())&&!discardDraftConfirmed)}
          onClick={()=>{setUploadOpen(false);void add(true,true);}}>Choose file &amp; find learnings</button>}
        <button type="button" className={questionAnswer?'btn-primary':'btn-secondary'} disabled={!!busy||!consent||([demoText,chosen,why,process,behavior].some(s=>s.trim())&&!discardDraftConfirmed)}
          onClick={()=>{setUploadOpen(false);void add(!questionAnswer);}}>{questionAnswer?'Choose video or image':'Open as reference'}</button>
      </div>
    </Modal>}
    {!installationId&&changes&&<GuidedPublicationReview open={publicationReviewOpen} value={changes} busy={!!busy||changesBusy||versionChanged} error={changesError}
      onClose={()=>setPublicationReviewOpen(false)} onPrepare={preparePublication} onPublish={publishPreparedSnapshot} onReviewExample={reviewPublicationExample}
      onTest={preview=>prepareCandidateTest(preview.candidateSnapshotDigest,'public_projection',preview.snapshotDigest,preview)}/>}
  </main>;
}
