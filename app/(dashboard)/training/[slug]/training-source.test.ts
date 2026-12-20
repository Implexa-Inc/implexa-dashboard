import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';
import {extractionProgressFor,checkpointExtraction,saveFeedbackAnnotation} from '../../../../lib/training-feedback-extraction.ts';
import { guidedTrainingChanges } from '../../../../lib/guided-training-changes.ts';
import { render as renderBase, type Rendered } from '../../../../lib/test/render.ts';
import { isTrainingEvidenceStorage, deriveTrainingStages, formatTrainingTime, isManagerTrainingCoverage, isManagerTrainingRequirements, isTrainingSuccessorProjection, normalizeTrainingStages, previewMatches, requiredStagesForDecision, TRAINING_LOCAL_CONTRACT_VERSION, TRAINING_PROPERTY_CODES, TRAINING_RELATIONS, TRAINING_STAGE_ROUTING_VERSION } from '../../../../lib/training-local-ingress.ts';
import {toolSuggestionFrame,TOOL_FRAME_RECIPE_DIGEST} from '../../../../lib/training-teaching-draft.ts';
import { questionsPage, questionOutcomeLabel, questionExcerpt, validAnswerBody, answerReceipt } from '../../../../lib/trainer-questions.ts';

const sourceProps=new WeakMap<Rendered,Record<string,any>>();
/** The real shared layout retains this controller when a child annotation route changes. */
async function render(...args:Parameters<typeof renderBase>):Promise<Rendered>{
 if(args[0]==='../training/[slug]/training-source.tsx'&&args[1].initialRecordingId&&!args[1].annotationTarget)args[1]={...args[1],annotationTarget:{kind:'recording',recordingId:args[1].initialRecordingId}};
 const r=await renderBase(...args);r.window.cancelAnimationFrame=id=>r.window.clearTimeout(id);if(args[0]!=='../training/[slug]/training-source.tsx')return r;
 let props=args[1];sourceProps.set(r,props);const click=r.click,rerender=r.rerender;
 r.rerender=async next=>{props=next;sourceProps.set(r,props);await rerender(next);};
 r.click=async element=>{
  const before=r.calls.push.length;const anchor=element.closest('a[href]') as HTMLAnchorElement|null;await click(element);if(anchor&&r.calls.push.length===before&&!r.document.querySelector('[role="dialog"][aria-label="Leave without saving?"]'))r.calls.push.push(anchor.getAttribute('href')!);
  const href=r.calls.push.length>before?r.calls.push.at(-1):null;if(!href)return;
  const url=new URL(href,'https://dashboard.test'),parts=url.pathname.split('/').filter(Boolean);
  if(parts[0]!=='training'||parts[1]!==props.slug)return;
  let annotationTarget:any;
  if(parts[2]==='review')annotationTarget={kind:'result',...(parts[3]==='issues'?{issueId:parts[4]}:{runId:parts[3]}),...(url.searchParams.get('artifact')?{artifactId:url.searchParams.get('artifact')}:{})};
  else if(parts[2]==='annotate')annotationTarget=parts[3]==='feedback'?{kind:'feedback',annotationId:parts[4],annotationDigest:url.searchParams.get('digest'),sessionId:url.searchParams.get('sessionId')}:parts[3]==='recordings'?{kind:'recording',recordingId:parts[4],...(url.searchParams.get('sessionId')?{sessionId:url.searchParams.get('sessionId'),sourceId:url.searchParams.get('sourceId')}:{}) ,analyze:url.searchParams.get('analyze')==='1'}:{kind:'image',sourceId:parts[3],sessionId:url.searchParams.get('sessionId'),...(url.searchParams.get('feedback')?{feedback:url.searchParams.get('feedback')}:{}) ,details:url.searchParams.get('details')==='1'};
  else if(parts.length!==2)return;
  await r.rerender({...props,annotationTarget});
 };
 return r;
}

/** A negotiated producer capability, independent of any teaching authority. */
async function enableQueueReadiness(r:Rendered,queued?:any[]){
 const props=sourceProps.get(r)!;const family=props.familyId||RECORD,prior=r.window.fetch;
 r.window.fetch=(async(url:any,init:any={})=>{
  if(String(url).includes('/agent-training/coach?'))return {ok:true,json:async()=>({ok:true,contractVersion:'training-coach-decisions.v2',savedFeedbackReady:true,complete:true,agents:[{id:family,slug:props.slug,name:'Video craft',description:null,versionId:VERSION_A,decisionsComplete:true,liveLessons:0,lastTaughtAt:null,listing:'not_listed',decisions:[]}]})};
  if(String(url).includes('/teaching-suggestion?')&&init.method==='POST'){
   const body=JSON.parse(init.body);if(body.action==='queue'){queued?.push(body);return {ok:true,json:async()=>({ok:true,contractVersion:'training-demo-queue.v1',annotationId:body.annotationId,annotationDigest:body.annotationDigest,eventId:QUESTION})};}
  }
  return prior(url,init);
 }) as typeof fetch;
 await r.rerender({...props,familyId:family});await r.act(()=>new Promise(resolve=>setTimeout(resolve,25)));
}
/** Open the canonical receipt returned by the save writer, as the authenticated
 * full-page route does. Provider fakes never answer this separate owner read. */
async function reopenCanonicalFeedback(r:Rendered){
 let progress:any;
 for(let i=0;i<r.window.localStorage.length;i++){const key=r.window.localStorage.key(i)!;if(key.startsWith('implexa:training-extraction:v1:')){const candidate=JSON.parse(r.window.localStorage.getItem(key)!).progress;if(candidate.annotation&&!candidate.linked)progress=candidate;}}
 assert.ok(progress?.annotation,'a canonical note must have been saved before extraction');const a=progress.annotation;
 const prior=r.window.fetch;r.window.fetch=(async(url:any,init:any={})=>{
  if(String(url).includes('/teaching-suggestion?')&&String(url).includes('operation=annotation')&&init.method!=='POST')return {ok:true,json:async()=>({ok:true,contractVersion:'training-demo-feedback.v1',annotationId:a.annotationId,annotationDigest:a.annotationDigest,annotation:{contractVersion:'training-demo-annotation.v1',sourceId:a.sourceId,sourceSha256:a.sourceSha256,timeMs:a.timeMs,frameSha256:a.frameSha256,rawAnnotation:a.rawAnnotation,targetVersionId:a.expectedActiveVersionId}})};
  return prior(url,init);
 }) as typeof fetch;
 await r.rerender({...sourceProps.get(r),annotationTarget:{kind:'feedback',annotationId:a.annotationId,annotationDigest:a.annotationDigest,sessionId:SESSION}});
 await r.act(()=>new Promise(resolve=>setTimeout(resolve,30)));
}
async function beginSavedFeedbackExtraction(r:Rendered){
 const done=[...r.document.querySelectorAll('button')].find(button=>button.textContent==='Done teaching');
 if(done){await enableQueueReadiness(r);await r.click([...r.document.querySelectorAll('button')].find(button=>button.textContent==='Done teaching')!);await reopenCanonicalFeedback(r);}
 await r.click(r.getByText('Extract training'));const consent=r.document.querySelector('[role="dialog"][aria-label="Find training and agent improvements?"]')!;assert.ok(consent);await r.click(consent.querySelector('button.btn-primary')!);
}

test('Training chat enters the existing recording flow only after its separate consent, never auto-edits or admits',async()=>{
 const h=harness({recording:true,previewImage:VALID_FRAME}),original=h.bridge.trainingLocal,requests:any[]=[];
 const segments=[{index:0,startMs:0,endMs:5000,text:'I search for a relevant location image.'}];
 let recordings=0;
 h.bridge.trainingLocal=async(operation,args)=>{if(operation==='recording'){recordings++;return {ok:true,
  manifest:{sourceId:SOURCE_ID,sourceSha256:SOURCE_DIGEST,targetVersionId:VERSION_A},segments,storyboard:[],manifestId:QUESTION,manifestDigest:DIGEST};}
  return original(operation,args);};
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft'},{bridge:h.bridge});
 Object.defineProperty(r.window,'crypto',{value:globalThis.crypto,configurable:true});Object.assign(r.window,{TextEncoder});
 r.window.Element.prototype.scrollIntoView=()=>{};
 r.window.requestAnimationFrame=callback=>r.window.setTimeout(()=>callback(0),0);
 const prior=r.window.fetch,ctx={agent:{id:RECORD,name:'Video craft',slug:'video-craft',versionId:VERSION_A},researchMethodPresent:true,
  source:{sourceId:SOURCE_ID,sha256:SOURCE_DIGEST},boundMethods:[{stageIndex:2,source:'community',slug:'reference-research-assessment',contentDigest:DIGEST}],availableActions:['none','analyse_tool_method']};
 r.window.fetch=(async(url:string,init:RequestInit={})=>{
  if(String(url).includes('/agent-training/chat?')){
   if(init.method==='POST'){const b=JSON.parse(String(init.body));requests.push({url,b});return {ok:true,json:async()=>({ok:true,contractVersion:'training-chat.v1',canSend:true,context:ctx,
    turn:{turnId:b.turnId,versionId:VERSION_A,sourceId:SOURCE_ID,sourceSha256:SOURCE_DIGEST,message:b.message,createdAt:'2026-10-31T12:00:00Z',status:'answered',answer:'Analyze this recording with the existing tool-method flow.',action:'analyse_tool_method',reason:null}})};}
   return {ok:true,json:async()=>({ok:true,contractVersion:'training-chat.v1',canSend:true,context:ctx,turns:[],totalTurns:0})};
  }
  if(String(url).includes('/teaching-suggestion?')){const b=JSON.parse(String(init.body));requests.push({url,b});return {ok:true,status:200,json:async()=>({ok:true,status:'insufficient',reason:'A fuller demonstration is needed.',...(b.capability==='auto'?{capability:null}:{})})};}
  return prior(url,init);
 }) as typeof r.window.fetch;
 const flush=async()=>r.act(async()=>{await new Promise(resolve=>setTimeout(resolve,25));});
 try{
  await r.click(r.getByText('Annotate source'));await r.click(r.getByText('← Train'));await flush();
  const area=r.document.querySelector('#training-chat-message')!;await setTextarea(r,area,'Please analyze this tool method.');
  await r.click(Array.from(r.document.querySelectorAll('button')).find(b=>b.textContent==='Send')!);await flush();
  const action=()=>Array.from(r.document.querySelectorAll('button')).find(b=>b.textContent==='Analyze the recording’s tool method')!;
  await r.click(action());await flush();assert.equal(recordings,0);assert.equal(requests.length,1);
  assert.match(r.text(),/Chat has not sent the recording or started analysis/);
  await r.click(r.getByText(/Separately analyze tool use/).closest('label')!.querySelector('input')!);
  await r.click(r.getByText('Suggest tool and method update'));await flush();assert.equal(recordings,1);
  assert.equal(requests.filter(x=>x.b.mode==='recording-agent-locate').length,1);
  assert.equal(requests.some(x=>String(x.url).includes('operation=agent-change')),false);
  assert.equal(h.calls.some(c=>c.operation==='annotate'||c.operation==='accept'),false);
 }finally{r.cleanup();}
});

const VERSION_A = '11111111-1111-4111-8111-111111111111';
const VERSION_B = '22222222-2222-4222-8222-222222222222';
const SESSION = '33333333-3333-4333-8333-333333333333';
const NEW_SESSION = '33333333-3333-4333-8333-333333333334';
const SOURCE_ID = '44444444-4444-4444-8444-444444444444';
const TOKEN = '55555555-5555-4555-8555-555555555555';
const RECORD = '66666666-6666-4666-8666-666666666666';
const DIGEST = 'a'.repeat(64);
const SOURCE_DIGEST = 'b'.repeat(64);
const PNG = 'data:image/png;base64,iVBORw0KGgo=';

type Call = { operation: string; args: Record<string, unknown> };

type DecisionState = 'draft' | 'accepted' | 'retired' | 'revoked';
function decision(state: DecisionState = 'draft', stages: string[] = ['preview', 'build', 'qa']) {
  return {
    recordId: RECORD,
    recordDigest: DIGEST,
    state,
    content: {
      relation: 'contrast',
      properties: ['layout_variety'],
      summary: 'Chosen: a real map. Why: it grounds the claim. Process: download public map. Desired behavior: overlay the route.',
      anchor: { startMs: 83_125 },
      applicability: { stages },
    },
    decision: { chosen: 'a real map', why: 'it grounds the claim', process: 'download public map', desiredBehavior: 'overlay the route' },
  };
}

function source(state: DecisionState = 'draft', stages?: string[]) {
  return {
    sourceId: SOURCE_ID,
    sourceReferenceDigest: 'c'.repeat(64),
    token: TOKEN,
    localName: 'approved-edit.mp4',
    metadata: { durationMs: 710_667, mediaType: 'video/mp4', sha256: SOURCE_DIGEST, width: 1920, height: 1080 },
    decisions: [decision(state, stages)],
  };
}

const planningPair = { stage: 'planning', property: 'layout_variety', relation: 'contrast' };
function coverage(overrides: Record<string, unknown> = {}) {
  return {
    contractVersion: 'manager-training-coverage.v1',
    scope: 'workflow_version',
    workflowVersionId: VERSION_A,
    classified: true,
    acceptedLocalRecordCount: 1,
    listedSessionAcceptedRecordCount: 1,
    acceptedPairs: [planningPair],
    listedSessionAcceptedPairs: [planningPair],
    coveredPairs: [planningPair],
    uncoveredPairs: [],
    readiness: 'ready',
    reason: null,
    ...overrides,
  };
}

function optionalCoverage(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const optional = { stage: 'build', property: 'internal_label_exclusion', relation: 'rejected' };
  const unsupported = { stage: 'preview', property: 'motion_rhythm', relation: 'accepted' };
  return coverage({
    contractVersion: 'manager-training-coverage.v2', acceptedLocalRecordCount: 3,
    acceptedPairs: [optional, planningPair, unsupported], listedSessionAcceptedPairs: [planningPair],
    optionalPairs: [optional], unsupportedPairs: [unsupported], uncoveredPairs: [optional, unsupported],
    ...overrides,
  });
}

function requirements(workflowVersionId = VERSION_A, overrides: Record<string, unknown> = {}) {
  return {
    contractVersion: 'manager-reference-training-readiness.v1',
    scope: 'workflow_version_quality_references',
    workflowVersionId,
    classified: true,
    requiredPairs: [planningPair],
    fulfilledPairs: [planningPair],
    missingPairs: [],
    readiness: 'reference_training_ready',
    reason: null,
    ...overrides,
  };
}

function harness(options: {
  recording?: boolean;
  state?: DecisionState;
  previewImage?: string;
  localToken?: string | null;
  authorityResponse?: Record<string, unknown>;
  failRefreshAfterAuthority?: boolean;
  currentVersion?: string | null;
  failedDrafts?: Array<Record<string, unknown>>;
  pendingDecisions?: Array<Record<string, unknown>>;
  stages?: string[];
  managerCoverage?: Record<string, unknown>;
  managerTrainingRequirements?: Record<string, unknown> | null;
  activeRequirements?: Record<string, unknown> | null;
  sessionRequirements?: Record<string, unknown> | null;
  successorAdoption?: unknown;
  successorSha?: string;
  successorBaseVersion?: string;
  successorCreatedBaseVersion?: string;
  successorParentSessionId?: string | null;
  includeCurrentSession?: boolean;
  beforeList?: (id: string) => Promise<void>;
  predecessorTerminal?: boolean;
  predecessorCount?: number;
  successorProjection?: unknown;
  loseFirstSuccessorResponse?: boolean;
  deliveryRelation?: string;
  loseFirstDeliveryResponse?: boolean;
  deliveryResponse?: Record<string, unknown>;
  failRefreshAfterDelivery?: boolean;
} = {}) {
  const calls: Call[] = [];
  let currentVersion = options.currentVersion === undefined ? VERSION_A : options.currentVersion;
  let decisionState = options.state || 'draft';
  let sessionTerminal = options.predecessorTerminal === true;
  let authorityAcknowledged = false;
  let lastAnnotated: any = null;
  let successorSelected = false;
  let successorCreateAttempts = 0;
  let deliveryAttempts = 0;
  let deliveryMode = 'on_question';
  let deliveryReceiptDigest: string | null = null;
  const bridge = {
    trainingLocalContractVersion: '2',
    ...(options.recording?{trainingRecordingContractVersion:'1',trainingToolFrameContractVersion:'1'}:{}),
    trainingLocal: async (operation: string, unknownArgs: unknown) => {
      const args = (unknownArgs || {}) as Record<string, unknown>;
      calls.push({ operation, args });
      if (operation === 'home') {
        const projection = options.successorProjection === undefined ? {
          contractVersion: 'agent-training-successor-projection.v1',
          activeVersionId: currentVersion,
          eligiblePredecessor: currentVersion === VERSION_B ? { sessionId: SESSION, baseVersionId: VERSION_A, acceptedLocalRecordCount: options.predecessorCount ?? 1 } : null,
        } : options.successorProjection;
        return { ok: true, home: {
          agent: { name: 'Video craft', currentVersionId: currentVersion },
          recentSessions: [
            ...(options.includeCurrentSession ? [{ sessionId: NEW_SESSION, sourceMode: 'raw_input', terminal: false, agent: { baseVersionId: VERSION_B },
              parentSessionId: options.successorParentSessionId === undefined ? SESSION : options.successorParentSessionId }] : []),
            ...(currentVersion === VERSION_A ? [{ sessionId: SESSION, sourceMode: 'raw_input', terminal: false, agent: { baseVersionId: VERSION_A } }] : []),
          ],
          successorProjection: projection,
          successorAdoption: options.successorAdoption === undefined ? {contractVersion:'manager-training-successor-adoption-preview.v1',
            sourceWorkflowVersionId:VERSION_A,targetWorkflowVersionId:currentVersion,eligibleRecordCount:1,
            alreadyAdoptedRecordCount:0,newlyAdoptableRecordCount:1,eligibleRouteCount:0,readiness:'not_compatible',reason:'training_successor_adoption_incomplete'} : options.successorAdoption,
          managerTrainingRequirements: currentVersion
            ? (options.activeRequirements === undefined ? (options.managerTrainingRequirements === undefined ? requirements(currentVersion) : options.managerTrainingRequirements) : options.activeRequirements)
            : null,
        } };
      }
      if (operation === 'scope') return { ok: true, scope: { agent: { name: 'Video craft', currentVersionId: currentVersion }, ...(args.sessionId ? { session: { sessionId: String(args.sessionId), baseVersionId: args.sessionId === NEW_SESSION ? (options.successorBaseVersion || currentVersion) : VERSION_A, parentSessionId: args.sessionId === NEW_SESSION ? (options.successorParentSessionId === undefined ? SESSION : options.successorParentSessionId) : null, terminal: args.sessionId === SESSION && sessionTerminal } } : {}) } };
      if (operation === 'create') {
        successorCreateAttempts += 1;
        if (options.loseFirstSuccessorResponse && successorCreateAttempts === 1) return { ok: false, reason: 'training_unavailable' };
        return {
          ok: true,
          sessionId: NEW_SESSION,
          baseVersionId: options.successorCreatedBaseVersion || currentVersion,
          parentSessionId: options.successorParentSessionId === undefined ? SESSION : options.successorParentSessionId,
        };
      }
      if (operation === 'select') {if(args.sessionId === NEW_SESSION) successorSelected = true;return {ok:true,sourceId:SOURCE_ID,token:TOKEN};}
      if (operation === 'list') {
        if (options.beforeList) await options.beforeList(String(args.sessionId));
        if (authorityAcknowledged && options.failRefreshAfterAuthority) return { ok: false, reason: 'training_local_unavailable' };
        if (deliveryAttempts && options.failRefreshAfterDelivery) return { ok: false, reason: 'training_local_unavailable' };
        const next = source('draft', options.stages);
        if (options.successorSha) next.metadata.sha256 = options.successorSha;
        const listedVersion = args.sessionId === NEW_SESSION ? currentVersion : VERSION_A;
        const current: any = source(decisionState, options.stages);
        if(options.recording)current.metadata.durationMs=5000;
        Object.assign(current.decisions[0], { deliveryMode, deliveryReceiptDigest });
        if (options.deliveryRelation) current.decisions[0].content.relation = options.deliveryRelation;
        if (lastAnnotated) { current.decisions[0].decision = lastAnnotated.decision;
          current.decisions[0].content.derivatives = [{ sha256: createHash('sha256').update(Buffer.from((options.previewImage || PNG).split(',')[1], 'base64')).digest('hex') }]; }
        return {
          ok: true,
          sources: args.sessionId === NEW_SESSION ? (successorSelected ? [{ ...next, decisions: [] }] : []) : [{...current, token: options.localToken === undefined ? TOKEN : options.localToken}],
          failedDrafts: options.failedDrafts || [],
          pendingDecisions: options.pendingDecisions || [],
          managerCoverage: options.managerCoverage,
          managerTrainingRequirements: listedVersion
            ? (options.sessionRequirements === undefined ? (options.managerTrainingRequirements === undefined ? requirements(listedVersion) : options.managerTrainingRequirements) : options.sessionRequirements)
            : null,
        };
      }
      if (operation === 'decisionPreview') return { ok: true, image: PNG, recordId: RECORD, recordDigest: DIGEST };
      if (operation === 'annotate') { lastAnnotated = args; return { ok: true, recordId: RECORD, recordDigest: DIGEST, state: 'draft' }; }
      if (operation === 'accept') { decisionState = 'accepted'; return { ok: true, recordId: RECORD, recordDigest: DIGEST, state: 'accepted' }; }
      if (operation === 'delivery') {
        deliveryAttempts++;
        deliveryMode = String(args.mode); deliveryReceiptDigest = 'e'.repeat(64);
        if (options.loseFirstDeliveryResponse && deliveryAttempts === 1) throw new Error('Connection lost before response');
        return options.deliveryResponse || { ok: true, recordId: RECORD, recordDigest: DIGEST,
          mode: deliveryMode, receiptDigest: deliveryReceiptDigest };
      }
      if (operation === 'retire' || operation === 'revoke') {
        decisionState = operation === 'retire' ? 'retired' : 'revoked';
        authorityAcknowledged = true;
        return options.authorityResponse || { ok: true, recordId: RECORD, recordDigest: DIGEST, state: decisionState };
      }
      return { ok: true, image: options.previewImage || PNG,...(operation==='preview'&&args.purpose==='tool_suggestion'?{toolFrame:{sourceId:SOURCE_ID,timeMs:args.timeMs,width:1,height:1,recipeDigest:TOOL_FRAME_RECIPE_DIGEST,receiptDigest:DIGEST}}:{}) };
    },
  };
  return { bridge, calls, setCurrentVersion: (value: string | null) => { currentVersion = value; }, setSessionTerminal: (value: boolean) => { sessionTerminal = value; } };
}

async function renderedWith(options: Parameters<typeof harness>[0] = {}) {
  const h = harness(options);
  const rendered = await render('../training/[slug]/training-source.tsx', { slug: 'video-craft' }, { bridge: h.bridge });
  return { ...h, rendered };
}

test('customer private mode loads only its installation, reuses the local editor and hides trainer authority',async()=>{
 const h=harness({stages:['planning','build'],deliveryRelation:'rejected'}),calls:Array<{url:string;init:any}>=[];
 const installation='29000000-0000-4000-8000-000000000001';
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',installationId:installation},{bridge:{...h.bridge,trainingEvidenceStorageContractVersion:'1',trainingRecordingContractVersion:'1'},
  fetch:(async(url:any,init:any={})=>{calls.push({url,init});return {ok:true,json:async()=>({ok:true,scope:{installationId:installation,
   agent:{name:'Video craft',slug:'video-craft',currentVersionId:VERSION_A},session:{sessionId:SESSION,baseVersionId:VERSION_A,terminal:false}}})};}) as typeof fetch});
 try{
  assert.match(r.text(),/Private preferences for Video craft/);assert.equal(calls.length,1);assert.match(calls[0].url,/installation-preferences\?installationId=/);
  assert.equal(h.calls.some(c=>['home','scope','create'].includes(c.operation)),false,'no creator Home or Desktop scope fallback');
  for(const forbidden of ['Check public visibility','Questions from runs','Use at stage start','Store this teaching image privately for my own future runs on other devices.','Find a teaching in this recording'])assert.equal(r.queryByText(forbidden),null);
  assert.equal(r.queryByText('Accept this exact decision'),null,'no automatic admission');
  await r.click(r.getByText(/I have permission to use this output/).closest('label')!.querySelector('input')!);
  await r.click(r.getByText('Add training source'));
  assert.equal(h.calls.filter(c=>c.operation==='select').length,1);assert.equal(h.calls.find(c=>c.operation==='select')?.args.sessionId,SESSION);
  assert.equal(h.calls.some(c=>['accept','serverStorage','delivery','recording'].includes(c.operation)),false);
 }finally{r.cleanup();}
});

test('private source creation pins the installed version and delegates only media work to Desktop',async()=>{
 const h=harness({stages:['planning','build']}),requests:any[]=[];let opened=false;
 const installation='29000000-0000-4000-8000-000000000001';
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',installationId:installation},{bridge:h.bridge,
  fetch:(async(url:any,init:any={})=>{requests.push({url,init});if(init.method==='POST')opened=true;
   return {ok:true,json:async()=>({ok:true,...(opened?{sessionId:NEW_SESSION}:{}),scope:{installationId:installation,
    agent:{name:'Video craft',slug:'video-craft',currentVersionId:VERSION_A},...(opened?{session:{sessionId:NEW_SESSION,baseVersionId:VERSION_A,terminal:false}}:{})}})};}) as typeof fetch});
 try{
  await r.click(r.getByText(/I have permission to use this output/).closest('label')!.querySelector('input')!);
  await r.click(r.getByText('Add training source'));
  const post=requests.find(x=>x.init.method==='POST');assert.deepEqual(JSON.parse(post.init.body),{expectedVersionId:VERSION_A});
  assert.ok(post.init.headers['Idempotency-Key']);assert.equal(h.calls.some(c=>['home','scope','create'].includes(c.operation)),false);
  assert.equal(h.calls.find(c=>c.operation==='select')?.args.sessionId,NEW_SESSION);
 }finally{r.cleanup();}
});

test('unavailable private installation never falls back to publisher training or mutates',async()=>{
 const h=harness(),r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',installationId:SOURCE_ID},{bridge:h.bridge,
  fetch:(async()=>({ok:false,json:async()=>({ok:false,reason:'installation_preference_unavailable'})})) as typeof fetch});
 try{assert.match(r.text(),/installed agent is unavailable/);assert.equal(h.calls.length,0);assert.equal(r.queryByText('Check public visibility'),null);}
 finally{r.cleanup();}
});

// Replay unedited replies from the full Backend schema, local training service
// and Desktop with its real MP4 fixture. The harness only chooses which recorded
// read arrives, or interrupts transport. No authority is inferred from a click.
const buyer = JSON.parse(readFileSync(new URL('../../../../test/fixtures/installation-preference-producer.v1.json',import.meta.url),'utf8'));
async function buyerEditor(start='fresh', omitApplication=false) {
  const {installationId,agent,session}=buyer.scope.scope;
  const calls:Call[]=[];
  const state={read:start,scope:start==='fresh'?'fresh':'scope',interrupt:'',stale:''};
  const reply=(key:string)=>{
    if(state.interrupt===key)throw Error('private raw diagnostic');
    assert.ok(buyer[key],key);
    const result=structuredClone(buyer[key]);
    if(omitApplication&&key==='draft')delete result.sources[0].decisions[0].decision.desiredBehavior;
    return result;
  };
  const r=await render('../training/[slug]/training-source.tsx',{slug:agent.slug,installationId},{
    webCrypto:globalThis.crypto,
    bridge:{trainingLocalContractVersion:'2',trainingIntakeScopeContractVersion:'1',trainingLocal:async(operation:string,args:Record<string,unknown>)=>{
      calls.push({operation,args});
      if(operation==='list')return reply(state.stale||state.read);
      const next=({select:'listed',annotate:'draft',accept:'accepted',retire:'retired',revoke:'revoked'} as Record<string,string>)[operation];
      if(next)state.read=next;
      return reply(operation);
    }},
    fetch:async(input,init)=>{
      const url=new URL(String(input),'https://dashboard.test'),args=JSON.parse(String(init?.body||'{}'));
      if(url.pathname==='/api/agent-training/installation-preferences') {
        assert.equal(url.searchParams.get('installationId'),installationId);
        if(init?.method==='POST'){
          calls.push({operation:'create',args});
          state.scope='scope';
          return Response.json(reply('create'));
        }
        return Response.json(reply(state.scope));
      }
      assert.equal(url.pathname,'/api/agent-training/teaching-suggestion');
      assert.equal(url.searchParams.get('operation'),'annotation');
      assert.equal(url.searchParams.get('sessionId'),session.sessionId);
      calls.push({operation:args.action,args});
      return Response.json(reply(args.action));
    },
  });
  const check=async(label:RegExp)=>r.click(r.getByText(label).closest('label')!.querySelector('input')!);
  const saveDraft=async()=>{
    await setInput(r,r.getByText('Exact timestamp in milliseconds').closest('label')!.querySelector('input')!,'800');
    await r.click(r.getByText('Preview this exact frame'));
    await setTextarea(r,r.getByText(/Your exact feedback/).closest('label')!.querySelector('textarea')!,buyer.save.annotation.rawAnnotation);
    await r.click(r.getByText('Save feedback source'));
    for(let attempt=0;attempt<30&&!r.queryByText(/^Saved annotation /);attempt++)
      await r.act(()=>new Promise(resolve=>setTimeout(resolve,10)));
    assert.ok(r.getByText(/^Saved annotation /));
    for(const [label,key] of [['Example details','chosen'],['Judgment','why'],['When it applies','process'],['How to adapt','desiredBehavior']]){
      await setTextarea(r,r.getByText(label).closest('label')!.querySelector('textarea')!,buyer.annotate.savedDecision.decision[key]);
    }
    await r.click(r.getByText('Save decision draft'));
  };
  return {r,calls,state,check,saveDraft};
}

test('installed buyer can review, save, stop and withdraw a private preference without a trainer action',async t=>{
  const {r,calls,check,saveDraft}=await buyerEditor();
  t.after(()=>r.cleanup());
  assert.doesNotMatch(r.text(),/Manager reference training readiness unavailable|Use at stage start|Ask for a suggestion|Apply & Test|Review selection/);
  assert.match(r.text(),/A revision changes one result/);
  await check(/I have permission to use this output/);
  await r.click(r.getByText('Add training source'));
  await saveDraft();
  assert.deepEqual(calls.map(c=>c.operation).filter(op=>op!=='list'),['create','select','preview','save','annotate','link']);
  assert.doesNotMatch(r.text(),/You can now request a teaching suggestion/);
  const review=r.getByText('Review before accepting');
  assert.equal(review.closest('details:not([open]),[hidden]'),null,'the buyer sees the review control');
  assert.match(r.text(),/Draft only/);
  await r.click(review);
  await check(/I reviewed this exact frame/);
  await r.click(r.getByText('Save private preference'));
  assert.match(r.text(),/Private preference saved/);
  assert.doesNotMatch(r.text(),/Review its exact evidence and wording before accepting|Draft only/);
  assert.equal(calls.at(-1)?.operation,'list','verify acceptance against the installation');
  for(const [label,button,status] of [
    [/Stop selecting this preference/,'Stop using in new runs',/Stopped for new runs/],
    [/Withdraw permission for further use/,'Withdraw permission now',/Permission withdrawn/],
  ] as const){
    await r.click(r.getByText('Manage preference'));
    await check(label);
    await r.click(r.getByText(button));
    assert.equal(calls.at(-1)?.operation,'list');
    assert.match(r.text(),status);
    assert.doesNotMatch(r.text(),/Private preference saved/);
  }
  assert.equal(r.queryByText('Manage preference'),null);
  assert.deepEqual(calls.map(c=>c.operation).filter(op=>op!=='list'),['create','select','preview','save','annotate','link','decisionPreview','accept','retire','revoke']);
  for(const {args} of calls.filter(c=>['accept','retire','revoke'].includes(c.operation))){
    assert.equal(args.recordId,buyer.accept.recordId);
    assert.equal(args.expectedDigest,buyer.accept.recordDigest);
  }
});

test('interrupted private feedback link reuses the draft and keeps subsequent stages within buyer scope',async t=>{
  const {r,calls,state,saveDraft}=await buyerEditor('listed');
  t.after(()=>r.cleanup());
  await r.click(r.getByText('Annotate source'));
  state.interrupt='link';
  await saveDraft();
  assert.doesNotMatch(r.text(),/private raw diagnostic|Private preference saved/);
  assert.equal(r.queryByText('Save private preference'),null);
  assert.equal(r.queryAllByText(/^Retry feedback link$/).filter(e=>e.tagName==='BUTTON').length,1);
  state.interrupt='';
  await r.click(r.getByText('Retry feedback link'));
  assert.equal(calls.filter(c=>c.operation==='annotate').length,1);
  assert.deepEqual(calls.filter(c=>c.operation==='link')[0].args,calls.filter(c=>c.operation==='link')[1].args);
  assert.ok(r.getByText('Review before accepting'));
  // Inspect a second outbound draft without replaying the first identity.
  state.interrupt='annotate';
  await saveDraft();
  const drafts=calls.filter(c=>c.operation==='annotate');
  assert.equal(drafts.length,2);
  for(const draft of drafts)assert.deepEqual(JSON.parse(JSON.stringify(draft.args.content)).applicability.stages,['planning','build']);
});

test('the buyer reviews all four saved fields separately before confirming, without a clipped summary',async t=>{
  const {r,calls}=await buyerEditor('draft');
  t.after(()=>r.cleanup());
  await r.click(r.getByText('Review before accepting'));
  const save=r.getByText('Save private preference');
  const panel=save.closest('section')!;
  const words=buyer.annotate.savedDecision.decision;
  const details=Array.from(panel.querySelectorAll('dd'));
  for(const text of Object.values(words)){
    const entry=details.find(node=>node.textContent===text);
    assert.ok(entry,'Give each saved field its own visible row');
    assert.equal(entry.closest('[hidden], details:not([open]), [class*="line-clamp"], .truncate'),null);
    assert.ok(entry.classList.contains('whitespace-pre-wrap'));
  }
  assert.equal(save.hasAttribute('disabled'),true);
  assert.equal(calls.some(c=>c.operation==='accept'),false);
});

test('a complete-looking summary cannot replace a missing private field at confirmation',async t=>{
  const {r,calls}=await buyerEditor('draft',true);
  t.after(()=>r.cleanup());
  await r.click(r.getByText('Review before accepting'));
  assert.equal(r.queryByText('Save private preference'),null);
  assert.equal(calls.some(c=>c.operation==='accept'),false);
  assert.match(r.text(),/couldn’t load the full wording|couldn’t confirm this step/);
});

test('losing the installation session before acceptance invalidates the confirmation without a write',async t=>{
  const {r,state,calls,check}=await buyerEditor('draft');
  t.after(()=>r.cleanup());
  await r.click(r.getByText('Review before accepting'));
  await check(/I reviewed this exact frame/);
  state.scope='fresh';
  await r.click(r.getByText('Save private preference'));
  assert.match(r.text(),/Private preference status unavailable/);
  state.scope='scope';
  await r.click(r.getByText(/^Check saved preferences$/));
  assert.ok(r.getByText('Review before accepting'));
  assert.equal(!!r.queryByText('Save private preference'),false);
  assert.equal(calls.filter(c=>c.operation==='accept').length,0);
});

test('private preference write and later read must agree, checking again reads without a duplicate write',async t=>{
  const {r,state,calls,check}=await buyerEditor('draft');
  t.after(()=>r.cleanup());
  await r.click(r.getByText('Review before accepting'));
  await check(/I reviewed this exact frame/);
  state.stale='draft';
  await r.click(r.getByText('Save private preference'));
  assert.doesNotMatch(r.text(),/Private preference saved|Manage preference/);
  state.stale='';
  await r.click(r.getByText(/^Check saved preferences$/));
  assert.equal(calls.filter(c=>c.operation==='accept').length,1);
  await r.click(r.getByText('Manage preference'));
  await check(/Withdraw permission for further use/);
  state.interrupt='revoked';
  await r.click(r.getByText('Withdraw permission now'));
  assert.doesNotMatch(r.text(),/private raw diagnostic|Permission withdrawn|Private preference saved|Manage preference/);
  state.interrupt='';
  state.scope='fresh';
  await r.click(r.getByText(/^Check saved preferences$/));
  assert.doesNotMatch(r.text(),/Permission withdrawn|Private preference saved|Manage preference/);
  assert.ok(r.getByText(/^Check saved preferences$/));
  state.scope='scope';
  await r.click(r.getByText(/^Check saved preferences$/));
  assert.match(r.text(),/Permission withdrawn/);
  assert.equal(calls.filter(c=>c.operation==='revoke').length,1);
});

test('a list interruption after the feedback link does not strand or recreate the draft',async t=>{
  const {r,calls,state,saveDraft}=await buyerEditor('listed');
  t.after(()=>r.cleanup());
  await r.click(r.getByText('Annotate source'));
  state.interrupt='draft';
  await saveDraft();
  assert.match(r.text(),/Your draft was linked/);
  assert.doesNotMatch(r.text(),/private raw diagnostic|Private preference saved|Retry feedback link/);
  state.interrupt='';
  await r.click(r.getByText(/^Check saved preferences$/));
  assert.ok(r.getByText('Review before accepting'));
  for(const op of ['save','annotate','link'])assert.equal(calls.filter(c=>c.operation===op).length,1);
});

test('an unavailable buyer record alone cannot establish withdrawal',async t=>{
  const {r}=await buyerEditor('revoked');
  t.after(()=>r.cleanup());
  assert.match(r.text(),/Unavailable/);
  assert.doesNotMatch(r.text(),/Permission withdrawn|Private preference saved|Manage preference/);
});

test('training replaces its separate public/private controls with the single listing page',async()=>{
 const h=await renderedWith(),r=h.rendered;
 try{assert.equal(r.queryByText('Make agent public'),null);assert.equal(r.queryByText('Check public visibility'),null);
 const link=r.getByText('Manage marketplace listing and visibility');assert.equal(link.tagName,'A');assert.equal(link.getAttribute('href'),`/training/video-craft/listing?versionId=${VERSION_A}`);assert.equal(h.calls.some(c=>['accept','serverStorage','annotate'].includes(c.operation)),false);
 }finally{r.cleanup();}
});

test('a new trainer can open the definition-only review without creating a teaching or starting a test',async()=>{
 const h=harness(),operations:string[]=[];
 const native=h.bridge.trainingLocal;
 h.bridge.trainingLocal=async(operation,args)=>{
  const reply=await native(operation,args);
  return operation==='home'?{...reply,home:{...reply.home,recentSessions:[]}}:reply;
 };
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft'},{bridge:h.bridge,fetch:(async(url,request)=>{
  if(!String(url).includes('/agent-training/changes?'))return {ok:false,json:async()=>({ok:false})};
  operations.push(request?.method||'GET');
  return {ok:true,json:async()=>({ok:true,contractVersion:'guided-training-changes.v1',binding:{sessionId:NEW_SESSION,agentFamilyId:RECORD,workflowVersionId:VERSION_A,snapshotDigest:DIGEST},policy:{policyId:null,policyDigest:null,revision:0,enabled:false},records:[],feedback:[],test:{snapshotDigest:null,scope:null,status:'not_run',runId:null,qualityScore:null,gaps:[],canTest:true},publication:{canPrepare:true,canPublish:false,reason:'publication_test_required',servedSnapshotDigest:null}})};
 }) as typeof fetch});
 try{
  assert.equal(h.calls.some(x=>x.operation==='create'),false);
  const review=r.document.querySelector<HTMLButtonElement>('#public-version button');assert.ok(review&&!review.disabled);
  await r.click(review);
  const dialog=r.document.querySelector('[role="dialog"][aria-label="Review the public version"]');assert.ok(dialog);
  assert.match(dialog.textContent||'',/0 selected\. Selecting none prepares a definition-only public version/);
  assert.equal(h.calls.filter(x=>x.operation==='create').length,1);
  assert.equal(h.calls.some(x=>['annotate','accept','serverStorage'].includes(x.operation)),false);
  assert.deepEqual(operations,['GET']);
 }finally{r.cleanup();}
});

async function setInput(rendered: Rendered, input: Element, value: string) {
  const setter = Object.getOwnPropertyDescriptor(rendered.window.HTMLInputElement.prototype, 'value')!.set!;
  await rendered.act(() => { setter.call(input, value); input.dispatchEvent(new rendered.window.Event('input', { bubbles: true })); });
}

async function setTextarea(rendered: Rendered, input: Element, value: string) {
  const setter = Object.getOwnPropertyDescriptor(rendered.window.HTMLTextAreaElement.prototype, 'value')!.set!;
  await rendered.act(() => { setter.call(input, value); input.dispatchEvent(new rendered.window.Event('input', { bubbles: true })); });
}

async function setSelect(rendered: Rendered, input: Element, value: string) {
  const setter = Object.getOwnPropertyDescriptor(rendered.window.HTMLSelectElement.prototype, 'value')!.set!;
  await rendered.act(() => { setter.call(input, value); input.dispatchEvent(new rendered.window.Event('change', { bubbles: true })); });
}

const QUESTION = '77777777-7777-4777-8777-777777777777';
function questionRow(patch: Record<string, unknown> = {}) {
  return { id: QUESTION, receiptDigest: 'd'.repeat(64), createdAt: '2026-10-27T00:00:00.000Z',
    questionId: 'visual-choice', question: 'Which visual treatment fits this comparison?', sceneElement: 'comparison-scene',
    property: 'layout_variety', stage: 'planning', questionVersionId: VERSION_A,
    runId: '88888888-8888-4888-8888-888888888888', runState: 'failed', runStatus: 'failed', outcome: 'no_match',
    returnedReferenceIds: [], recordedEvidence: false, fallback: null, recurrenceCount: 1, teachings: [], ...patch };
}
function questionPage(items = [questionRow()], patch: Record<string, unknown> = {}) {
  return { ok: true, contractVersion: 'trainer-questions.v1', agentFamilyId: SOURCE_ID, activeVersionId: VERSION_A,
    items, nextCursor: null, ...patch };
}
type QuestionCall = { url: string; body?: Record<string, unknown>; key?: string | null };
function questionTransport(rendered: Rendered, bridgeCalls: Call[], { firstFailure = false, page = questionPage() } = {}) {
  const calls: QuestionCall[] = []; let linked = false; let attempts = 0;
  rendered.window.fetch = (async (input: string, init?: RequestInit) => {
    const call: QuestionCall = { url: String(input) }; calls.push(call);
    if (init?.method === 'POST') {
      const body = JSON.parse(String(init.body)); call.body = body; call.key = new Headers(init.headers).get('Idempotency-Key'); attempts++;
      if (firstFailure && attempts === 1) return { ok: false, json: async () => ({ ok: false, reason: 'trainer_questions_unavailable' }) };
      linked = true;
      return { ok: true, json: async () => ({ ok: true, contractVersion: 'trainer-question-answer.v1', questionReceiptId: body.questionReceiptId,
        recordId: body.recordId, recordDigest: body.expectedRecordDigest, targetVersionId: body.expectedActiveVersionId,
        teachingState: 'prepared', reason: null, linkReceiptId: SOURCE_ID, idempotent: attempts > 1 }) };
    }
    return { ok: true, json: async () => ({ ...page, items: page.items.map(q => ({ ...q,
      teachings: linked ? [{ sessionId: SESSION, recordId: RECORD, recordDigest: DIGEST,
        state: bridgeCalls.some(c => c.operation === 'accept') ? 'taught' : 'prepared', reason: null, targetVersionId: VERSION_A }] : q.teachings })) }) };
  }) as unknown as typeof rendered.window.fetch;
  return calls;
}
async function prepareAnswer(rendered: Rendered) {
  await rendered.click(rendered.getByText('Load recorded questions'));
  await rendered.click(rendered.document.querySelector('input[aria-label="Select question visual-choice"]')!);
  await setTextarea(rendered, rendered.getByText('Your guidance').closest('label')!.querySelector('textarea')!, 'Use the visual example to explain the comparison clearly.');
  await rendered.click(rendered.getByText('Use this answer'));
}

async function fillManualTeaching(rendered: Rendered) {
  for (const [label, text] of [['Example details', 'Spatial illustration'], ['Judgment', 'The trainer prefers clear relationships'],
    ['When it applies', 'Arrange meaningful landmarks and connectors'], ['How to adapt', 'Adapt the relationship to the new material']]) {
    await setTextarea(rendered, rendered.getByText(label).closest('label')!.querySelector('textarea')!, text);
  }
}

test('question wire rejects hidden raw answers, malformed identities and invented evidence', () => {
  assert.equal(questionsPage(questionPage()), true);
  for(const outcome of ['pending','unavailable'] as const) {
    assert.equal(questionsPage(questionPage([questionRow({ outcome })])), true);
    assert.doesNotMatch(questionOutcomeLabel(outcome), /No selected guidance matched/);
  }
  const references = Array.from({length:10},(_,i)=>`00000000-0000-4000-8000-${String(i).padStart(12,'0')}`);
  assert.equal(questionsPage(questionPage([questionRow({ outcome:'matched',returnedReferenceIds:references })])),true,'adaptive delivery has no three-reference UI ceiling');
  for (const q of [questionRow({ rawAnswer: 'must not leak' }), questionRow({ id: [QUESTION] }),
    questionRow({ recordedEvidence: true }), questionRow({ fallback: 'invented' })]) assert.equal(questionsPage(questionPage([q])), false);
  assert.equal(questionsPage(questionPage([questionRow({ teachings: [{ sessionId: SESSION, recordId: RECORD, recordDigest: DIGEST, state: 'taught', reason: null, targetVersionId: VERSION_B }] })])), false);
  assert.equal(questionsPage(questionPage([questionRow({ outcome: 'matched', returnedReferenceIds: [] })])), true, 'owner-filtered IDs do not rewrite the historical outcome');
  const body = { questionReceiptId: QUESTION, questionReceiptDigest: 'd'.repeat(64), recordId: RECORD,
    expectedRecordDigest: DIGEST, rawAnswer: 'Private trainer answer.', expectedActiveVersionId: VERSION_A };
  assert.equal(validAnswerBody(body), true); assert.equal(validAnswerBody({ ...body, recordId: [RECORD] }), false);
  assert.equal(answerReceipt({ ok: true, contractVersion: 'trainer-question-answer.v1', questionReceiptId: QUESTION,
    recordId: SOURCE_ID, recordDigest: DIGEST, targetVersionId: VERSION_A, teachingState: 'prepared', reason: null,
    linkReceiptId: SOURCE_ID, idempotent: false }, body), false);
});

test('Training shows recorded matched and no-match consultations from failed and cancelled runs without inventing a gap', async () => {
  const { rendered, calls } = await renderedWith();
  try {
    questionTransport(rendered, calls, { page: questionPage([questionRow(), questionRow({ id: SOURCE_ID,
      questionId: 'second-choice', question: 'How should this other scene read?', outcome: 'matched', returnedReferenceIds: [RECORD],
      questionVersionId: VERSION_B, runState: 'cancelled', runStatus: 'cancelled' })]) });
    await rendered.click(rendered.getByText('Load recorded questions'));
    assert.match(rendered.text(), /References returned; usefulness and application are unverified/);
    assert.match(rendered.text(), /No selected guidance matched/);
    assert.match(rendered.text(), /failed/); assert.match(rendered.text(), /cancelled/);
    assert.match(rendered.text(), /question version 22222222/);
    assert.match(rendered.text(), /Fallback and linked frame evidence were not recorded/);
    assert.equal(calls.some(c => c.operation === 'preview' || c.operation === 'annotate'), false);
  } finally { rendered.cleanup(); }
});

test('an answered question becomes an actual evidence draft link, not automatic admission or selected-learning proof', async () => {
  const { rendered, calls } = await renderedWith();
  try {
    const requests = questionTransport(rendered, calls);
    await prepareAnswer(rendered);
    assert.match(rendered.text(), /Add visual context to your answer/);
    assert.equal(calls.some(c => c.operation === 'annotate' || c.operation === 'accept'), false);
    await rendered.click(rendered.getByText('Annotate source'));
    await rendered.click(rendered.getByText('Preview this exact frame'));
    await fillManualTeaching(rendered);
    await rendered.click(rendered.getByText('Save decision draft'));
    const posted = requests.find(r => r.body)!;
    assert.equal(posted.body!.recordId, RECORD); assert.equal(posted.body!.questionReceiptId, QUESTION);
    assert.equal(posted.body!.rawAnswer, 'Use the visual example to explain the comparison clearly.');
    assert.equal(posted.key, `question-answer:${QUESTION}:${RECORD}`);
    assert.equal(calls.some(c => c.operation === 'accept'), false);
    assert.match(rendered.text(), /Prepared — review and accept/);
    await rendered.click(rendered.getByText('Review before accepting'));
    await rendered.click(rendered.getByText(/I reviewed this exact frame and decision/).closest('label')!.querySelector('input')!);
    await rendered.click(rendered.getByText('Accept this exact decision'));
    assert.equal(calls.filter(c=>c.operation==='accept').length,1); // Review history is on Train, not duplicated inside annotation.
  } finally { rendered.cleanup(); }
});

test('failed answer linking retries the saved teaching identity without another evidence draft', async () => {
  const { rendered, calls } = await renderedWith();
  try {
    const requests = questionTransport(rendered, calls, { firstFailure: true });
    await prepareAnswer(rendered); await rendered.click(rendered.getByText('Annotate source'));
    await rendered.click(rendered.getByText('Preview this exact frame')); await fillManualTeaching(rendered); await rendered.click(rendered.getByText('Save decision draft'));
    assert.match(rendered.text(), /evidence draft is preserved/i);
    rendered.window.requestAnimationFrame=callback=>rendered.window.setTimeout(()=>callback(0),0);rendered.window.Element.prototype.scrollIntoView=()=>{};
    assert.equal(rendered.getByText('Retry saving this answer').closest('[hidden]'),null);
    await rendered.click(rendered.getByText('Retry saving this answer'));
    const posts = requests.filter(r => r.body); assert.equal(posts.length, 2);
    assert.deepEqual(posts[0].body, posts[1].body); assert.equal(posts[0].key, posts[1].key);
    assert.equal(calls.filter(c => c.operation === 'annotate').length, 1);
    assert.match(rendered.text(), /Prepared — review and accept/);
  } finally { rendered.cleanup(); }
});

test('a fresh Training page can link the same existing draft to several recorded questions without reauthoring it', async () => {
  const { rendered, calls } = await renderedWith();
  try {
    const requests = questionTransport(rendered, calls, { page: questionPage([questionRow(), questionRow({ id: SOURCE_ID,
      questionId: 'related-choice', question: 'How should the related comparison be shown?', recurrenceCount: 2 })]) });
    await prepareAnswer(rendered);
    await rendered.click(rendered.document.querySelector('input[aria-label="Select question related-choice"]')!);
    const select = rendered.getByText('Or link an existing teaching that already expresses this answer').closest('label')!.querySelector('select')!;
    await setSelect(rendered, select, RECORD); await rendered.click(rendered.getByText('Link answer to selected teaching'));
    assert.equal(calls.some(c => c.operation === 'annotate' || c.operation === 'accept' || c.operation === 'preview'), false);
    const posts = requests.filter(r => r.body); assert.equal(posts.length, 2);
    assert.deepEqual(posts.map(r => r.body!.recordId), [RECORD, RECORD]);
    assert.deepEqual(posts.map(r => r.key), [`question-answer:${QUESTION}:${RECORD}`, `question-answer:${SOURCE_ID}:${RECORD}`]);
  } finally { rendered.cleanup(); }
});

test('recorded questions use bounded keyset pagination and retain loaded rows when the next page is unavailable', async () => {
  const { rendered } = await renderedWith(); const urls: string[] = []; let requests = 0;
  const cursor = { createdAt: '2026-10-26T00:00:00.000Z', id: QUESTION };
  try {
    rendered.window.fetch = (async (input: string) => {
      urls.push(String(input)); requests++;
      if (requests === 3) return { ok: false, json: async () => ({ ok: false }) };
      if (requests === 4) return { ok: true, json: async () => questionPage([questionRow({ question: 'New-version row must not mix into this page.' })], { activeVersionId: VERSION_B }) };
      return { ok: true, json: async () => requests === 1 ? questionPage([questionRow()], { nextCursor: cursor })
        : questionPage([questionRow({ id: SOURCE_ID, questionId: 'older-question', question: 'An earlier recorded question.' })], { nextCursor: cursor }) };
    }) as unknown as typeof rendered.window.fetch;
    await rendered.click(rendered.getByText('Load recorded questions'));
    await rendered.click(rendered.getByText('Load more recorded questions'));
    const second = new URL(urls[1], 'https://dashboard.test');
    assert.equal(second.searchParams.get('limit'), '20');
    assert.equal(second.searchParams.get('afterCreatedAt'), cursor.createdAt); assert.equal(second.searchParams.get('afterId'), cursor.id);
    assert.match(rendered.text(), /Which visual treatment fits this comparison/); assert.match(rendered.text(), /An earlier recorded question/);
    await rendered.click(rendered.getByText('Load more recorded questions'));
    assert.match(rendered.text(), /This does not mean no questions were asked/);
    assert.match(rendered.text(), /An earlier recorded question/);
    await rendered.click(rendered.getByText('Load more recorded questions'));
    assert.match(rendered.text(), /Refresh recorded questions before continuing/);
    assert.doesNotMatch(rendered.text(), /New-version row must not mix/);
    assert.match(rendered.text(), /An earlier recorded question/);
  } finally { rendered.cleanup(); }
});

test('timecodes and preview authority are exact to the source token and millisecond', () => {
  assert.equal(TRAINING_LOCAL_CONTRACT_VERSION, '2');
  assert.equal(TRAINING_STAGE_ROUTING_VERSION, 'manager-training-applicability.v1');
  assert.equal(TRAINING_PROPERTY_CODES.length, 15);
  assert.deepEqual(TRAINING_RELATIONS, ['accepted', 'rejected', 'contrast', 'exception']);
  assert.deepEqual(deriveTrainingStages('motion_rhythm'), ['planning', 'build', 'preview', 'qa', 'revision']);
  assert.deepEqual(deriveTrainingStages('layout_variety'), ['planning', 'scene_contract', 'build', 'preview', 'qa', 'revision']);
  assert.deepEqual(normalizeTrainingStages(['planning', 'unknown', 'planning', 'qa']), ['planning', 'qa']);
  assert.deepEqual(normalizeTrainingStages(['qa', 'planning']), ['planning', 'qa'], 'equivalent stage sets have one canonical wire order');
  assert.equal(formatTrainingTime(83_125), '01:23.125');
  assert.equal(formatTrainingTime(3_683_009), '01:01:23.009');
  assert.equal(previewMatches({ token: TOKEN, timeMs: 1000 }, TOKEN, 1000), true);
  assert.equal(previewMatches({ token: TOKEN, timeMs: 1000 }, TOKEN, 1001), false, 'a late old frame cannot authorize the new timestamp');
  assert.equal(previewMatches({ token: TOKEN, timeMs: 1000 }, 'other-token', 1000), false, 'a frame cannot cross sources');
  assert.equal(isTrainingSuccessorProjection({ contractVersion: 'agent-training-successor-projection.v1', activeVersionId: VERSION_B, eligiblePredecessor: { sessionId: SESSION, baseVersionId: VERSION_A, acceptedLocalRecordCount: 1 } }, VERSION_B), true);
  assert.equal(isTrainingSuccessorProjection({ contractVersion: 'agent-training-successor-projection.v1', activeVersionId: VERSION_A, eligiblePredecessor: null }, VERSION_B), false, 'a stale server projection cannot authorize a transition');
  assert.equal(isTrainingSuccessorProjection({ contractVersion: 'agent-training-successor-projection.v1', activeVersionId: VERSION_B, eligiblePredecessor: { sessionId: SESSION, baseVersionId: VERSION_A, acceptedLocalRecordCount: 1, extra: true } }, VERSION_B), false, 'the predecessor wire is exact');
  assert.equal(isTrainingSuccessorProjection({ contractVersion: 'agent-training-successor-projection.v1', activeVersionId: VERSION_B, eligiblePredecessor: { sessionId: SESSION, baseVersionId: VERSION_B, acceptedLocalRecordCount: 1 } }, VERSION_B), false, 'active-version evidence is never its own predecessor');
  assert.equal(isTrainingSuccessorProjection({ contractVersion: 'agent-training-successor-projection.v1', activeVersionId: VERSION_B, eligiblePredecessor: { sessionId: SESSION, baseVersionId: VERSION_A, acceptedLocalRecordCount: 0 } }, VERSION_B), false, 'an empty session is not adoption evidence');
  assert.equal(isManagerTrainingRequirements(requirements(), VERSION_A), true);
  assert.equal(isManagerTrainingRequirements(requirements(VERSION_B), VERSION_A), false, 'requirements cannot cross immutable versions');
  assert.equal(isManagerTrainingRequirements(requirements(VERSION_A, { missingPairs: [planningPair], readiness: 'coach_reference_training_required', reason: 'manager_required_reference_training_missing' }), VERSION_A), false, 'a pair cannot be both fulfilled and missing');
  assert.equal(isManagerTrainingRequirements(requirements(VERSION_A, { fulfilledPairs: [], missingPairs: [planningPair], readiness: 'coach_reference_training_required', reason: 'manager_required_reference_training_missing' }), VERSION_A), true);
  assert.equal(isManagerTrainingCoverage(coverage(), VERSION_A), true);
  assert.equal(isManagerTrainingCoverage({ ...coverage(), extra: true }, VERSION_A), false, 'coverage wire rejects unknown keys');
  assert.equal(isManagerTrainingCoverage({ ...coverage(), listedSessionAcceptedRecordCount: 2 }, VERSION_A), false, 'session evidence count cannot exceed version evidence count');
  assert.equal(isManagerTrainingCoverage({ ...coverage(), classified: false }, VERSION_A), false, 'ready coverage must be classified');
  assert.equal(isManagerTrainingCoverage({ ...coverage(), acceptedLocalRecordCount: 0, listedSessionAcceptedRecordCount: 0, listedSessionAcceptedPairs: [] }, VERSION_A), false, 'zero accepted records cannot carry invented accepted or covered routes');
  assert.equal(isManagerTrainingCoverage({ ...coverage(), acceptedPairs: [], listedSessionAcceptedPairs: [], coveredPairs: [] }, VERSION_A), false, 'positive accepted-record count must carry at least one accepted route');
  const inventedProperty = { ...planningPair, property: 'invented_property' };
  assert.equal(isManagerTrainingCoverage({ ...coverage(), acceptedPairs: [inventedProperty], listedSessionAcceptedPairs: [inventedProperty], coveredPairs: [inventedProperty] }, VERSION_A), false);
  const inventedRelation = { ...planningPair, relation: 'invented_relation' };
  assert.equal(isManagerTrainingCoverage({ ...coverage(), acceptedPairs: [inventedRelation], listedSessionAcceptedPairs: [inventedRelation], coveredPairs: [inventedRelation] }, VERSION_A), false);
  const secondPair = { ...planningPair, property: 'motion_rhythm' };
  const foreignPair = { ...planningPair, property: 'transition_quality' };
  assert.equal(isManagerTrainingCoverage({ ...coverage(), acceptedPairs: [planningPair, secondPair], listedSessionAcceptedPairs: [planningPair], coveredPairs: [planningPair, foreignPair] }, VERSION_A), false, 'covered and missing sets must exactly partition accepted routes');
  assert.deepEqual(requiredStagesForDecision(requirements() as never, 'layout_variety', 'contrast'), ['planning']);
  assert.deepEqual(requiredStagesForDecision(requirements() as never, 'motion_rhythm', 'accepted'), [], 'required stages are exact to both property and relation');
});

test('optional coverage has an exact disjoint partition without weakening historical coverage', () => {
  const valid = optionalCoverage();
  assert.equal(isManagerTrainingCoverage(valid, VERSION_A), true);
  const optional = valid.optionalPairs as unknown[];
  const unsupported = valid.unsupportedPairs as unknown[];
  for (const invalid of [
    { ...valid, optionalPairs: [] },
    { ...valid, unsupportedPairs: [...optional, ...unsupported] },
    { ...valid, coveredPairs: [...optional, planningPair] },
    { ...valid, optionalPairs: [...optional, ...optional] },
    { ...valid, unsupportedPairs: [] },
    { ...valid, unknown: true },
    { ...valid, classified: false },
    { ...valid, workflowVersionId: VERSION_B },
    { ...valid, contractVersion: 'manager-training-coverage.v1' },
  ]) assert.equal(isManagerTrainingCoverage(invalid, VERSION_A), false);
  assert.equal(isManagerTrainingCoverage(coverage({ uncoveredPairs: [planningPair], coveredPairs: [] }), VERSION_A), false,
    'a legacy ready response cannot acquire optional semantics');
});

test('optional taste stays distinct from unsupported training and from a missing mandatory reference', async () => {
  const ready = await renderedWith({ state: 'accepted', managerCoverage: optionalCoverage() });
  try {
    assert.match(ready.rendered.text(), /Private training routing available/);
    assert.match(ready.rendered.text(), /internal label exclusion.*Optional taste/);
    assert.match(ready.rendered.text(), /motion rhythm.*Unsupported/);
    assert.match(ready.rendered.text(), /eligibility does not mean an example was selected or applied/);
    assert.doesNotMatch(ready.rendered.text(), /classifies all|Agent update required|coverage status unavailable/);
  } finally { ready.rendered.cleanup(); }
  const missing = await renderedWith({ state: 'accepted', managerCoverage: optionalCoverage(),
    managerTrainingRequirements: requirements(VERSION_A, { fulfilledPairs: [], missingPairs: [planningPair],
      readiness: 'coach_reference_training_required', reason: 'manager_required_reference_training_missing' }),
  });
  try {
    assert.match(missing.rendered.text(), /reference training not ready/);
    assert.match(missing.rendered.text(), /still requires accepted visual-reference evidence/);
  } finally { missing.rendered.cleanup(); }
});

test('web, missing bridge method and stale bridge versions all fail closed with an update path', async () => {
  for (const bridge of [null, { version: '0.0.1' }, { trainingLocalContractVersion: '1', trainingLocal: async () => ({ ok: true }) }]) {
    const rendered = await render('../training/[slug]/training-source.tsx', { slug: 'video-craft' }, { bridge });
    try {
      await rendered.act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
      assert.match(rendered.text(), bridge && 'trainingLocal' in bridge ? /Update Tukido Desktop/ : /Open this page in an updated Tukido Desktop/);
    } finally { rendered.cleanup(); }
  }
});

test('malformed or stale active-version training requirements fail closed before evidence is called ready', async () => {
  for (const managerTrainingRequirements of [null, requirements(VERSION_B), { ...requirements(), extra: true }]) {
    const { rendered } = await renderedWith({ managerTrainingRequirements });
    try {
      assert.match(rendered.text(), /required visual-reference training coverage|reference training readiness unavailable/i);
      assert.doesNotMatch(rendered.text(), /Manager reference training ready:/);
    } finally { rendered.cleanup(); }
  }
});

test('source and session identities, exact time input and accessible range value are visible', async () => {
  const { rendered } = await renderedWith();
  try {
    assert.match(rendered.text(), /Train Video craft/);assert.match(rendered.text(), /Video craft/);
    assert.match(rendered.text(), /Active version: 11111111 · Session version: 11111111/);
    assert.match(rendered.text(), /approved-edit.mp4Video · 11:50.667Annotate sourceSource details1920×1080 · SHA-256 bbbbbbbb/);
    await rendered.click(rendered.getByText('Annotate source'));
    const range = rendered.document.querySelector('input[type="range"][aria-valuetext]')!;
    assert.equal(range.getAttribute('aria-valuetext'), '00:00.000');
    const exact = rendered.document.querySelector('input[type="number"]')!;
    await setInput(rendered, exact, '83125');
    assert.equal(rendered.document.querySelector('input[type="range"][aria-valuetext]')!.getAttribute('aria-valuetext'), '01:23.125');
    assert.match(rendered.text(), /Selected time 01:23.125 of 11:50.667/);
  } finally { rendered.cleanup(); }
});

test('active-version drift is detected before evidence access and blocks the old session', async () => {
  const { rendered, calls, setCurrentVersion } = await renderedWith();
  try {
    await rendered.click(rendered.getByText('Annotate source'));
    const before=calls.filter(call=>call.operation==='preview').length;setCurrentVersion(VERSION_B);
    await rendered.click(rendered.getByText('Preview this exact frame'));
    assert.match(rendered.text(), /active agent version changed/i);
    assert.match(rendered.text(), /Your saved training is preserved/);
    assert.equal(calls.filter(call=>call.operation==='preview').length,before,'no further local frame is disclosed after version drift');
    assert.equal((rendered.getByText('Save decision draft') as HTMLButtonElement).disabled,true);
  } finally { rendered.cleanup(); }
});

test('version transition requires coach confirmation, exact-source re-selection, and a fresh successor draft', async () => {
  const { rendered, calls, setCurrentVersion } = await renderedWith({ state: 'accepted', stages: ['planning', 'build', 'preview', 'qa'], managerCoverage: coverage() });
  try {
    setCurrentVersion(VERSION_B);
    await rendered.click(rendered.getByText('Review accepted evidence'));
    assert.match(rendered.text(), /Earlier training status needs checking/);
    await rendered.click(rendered.getByText('Check training status'));
    assert.match(rendered.text(), /The update needs a training review/);
    const start = rendered.getByText('Start successor training session') as HTMLButtonElement;
    assert.equal(start.disabled, true);
    const confirmation = rendered.getByText(/Start a new training session for the updated agent/).closest('label')!.querySelector('input')!;
    await rendered.click(confirmation);
    assert.equal((rendered.getByText('Start successor training session') as HTMLButtonElement).disabled, false);
    await rendered.click(rendered.getByText('Start successor training session'));
    const create = calls.find((call) => call.operation === 'create')!;
    assert.equal(create.args.slug, 'video-craft');
    assert.equal(create.args.parentSessionId, SESSION);
    assert.match(String(create.args.key), /^[a-f0-9-]{36}$/);
    assert.match(rendered.text(), /Earlier version 11111111 · Current version 22222222/);
    assert.match(rendered.text(), /Source SHA-256 bbbbbbbb/);
    assert.doesNotMatch(rendered.text(), /This immutable agent version has Manager coverage/, 'old-version readiness cannot transfer to the successor');
    assert.match(rendered.text(), /Manager coverage status unavailable/, 'a stale old-version projection fails closed until new-version records and coverage exist');
    assert.equal((rendered.getByText('Review for this version') as HTMLButtonElement).disabled, true, 'an old token cannot cross versions');

    const consent = rendered.getByText(/I created this source and consent/).closest('label')!.querySelector('input')!;
    await rendered.click(consent);
    await rendered.click(rendered.getByText('Add training source'));
    assert.equal(calls.some((call) => call.operation === 'select' && call.args.sessionId === NEW_SESSION), true);
    assert.equal((rendered.getByText('Review for this version') as HTMLButtonElement).disabled, false, 'the newly verified source has the exact prior SHA');
    await rendered.click(rendered.getByText('Review for this version'));
    assert.match(rendered.text(), /Selected time 01:23.125/);
    assert.equal((rendered.getByText('Save decision draft') as HTMLButtonElement).disabled, true, 'copied prose never bypasses a fresh frame preview');
    await rendered.click(rendered.getByText('Preview this exact frame'));
    await rendered.click(rendered.getByText('Save decision draft'));
    const annotation = calls.filter((call) => call.operation === 'annotate').at(-1)!;
    assert.equal(annotation.args.token, TOKEN);
    assert.equal(annotation.args.timeMs, 83_125);
    assert.deepEqual(JSON.parse(JSON.stringify(annotation.args.decision)), decision('accepted').decision);
    assert.deepEqual(JSON.parse(JSON.stringify((annotation.args.content as { applicability: { stages: string[] } }).applicability.stages)), ['planning', 'build', 'preview', 'qa']);
    assert.equal(calls.some((call) => call.operation === 'accept' || call.operation === 'revoke'), false, 'the successor remains a draft until separately reviewed and confirmed');
  } finally { rendered.cleanup(); }
});

test('an adopted ready active version does not ask the coach to recreate immutable predecessor evidence', async () => {
  const { rendered } = await renderedWith({
    currentVersion: VERSION_B,
    state: 'accepted',
    stages: ['planning'],
    activeRequirements: requirements(VERSION_B), sessionRequirements: requirements(VERSION_A),
    successorAdoption: {contractVersion:'manager-training-successor-adoption-preview.v1',sourceWorkflowVersionId:VERSION_A,targetWorkflowVersionId:VERSION_B,
      eligibleRecordCount:1,alreadyAdoptedRecordCount:1,newlyAdoptableRecordCount:0,eligibleRouteCount:2,readiness:'already_adopted',reason:null},
  });
  try {
    assert.match(rendered.text(), /Earlier training carried forward/);
    assert.match(rendered.text(), /1 compatible lesson from an earlier version is available to this version/);
    assert.match(rendered.text(), /You do not need to upload or approve it again/);
    assert.doesNotMatch(rendered.text(), /active version is 22222222 and cannot select those records/i);
    assert.equal(rendered.queryByText('Start successor training session'), null);
    assert.doesNotMatch(rendered.text(), /Manager reference training readiness unavailable/);
  } finally { rendered.cleanup(); }
});

test('version transition is restart-durable and retains explicit parent lineage', async () => {
  const { rendered, calls } = await renderedWith({ currentVersion: VERSION_B, state: 'accepted', stages: ['planning', 'build', 'preview', 'qa'], managerCoverage: coverage() });
  try {
    assert.match(rendered.text(), /Active version: 22222222 · Session version: 11111111/);
    assert.match(rendered.text(), /Review training for this update/);
    assert.equal((rendered.getByText('Add training source') as HTMLButtonElement).disabled, true);
    await rendered.click(rendered.getByText(/Start a new training session for the updated agent/).closest('label')!.querySelector('input')!);
    await rendered.click(rendered.getByText('Start successor training session'));
    const create = calls.find((call) => call.operation === 'create')!;
    assert.deepEqual(create.args.parentSessionId, SESSION);
    assert.match(rendered.text(), /Earlier version 11111111 · Current version 22222222/);
    assert.doesNotMatch(rendered.text(), /This immutable agent version has Manager coverage/);
  } finally { rendered.cleanup(); }
});

test('fresh reload discovers a server-owned accepted predecessor outside the capped recent-session feed', async () => {
  const { rendered, calls } = await renderedWith({ currentVersion: VERSION_B, state: 'accepted', predecessorTerminal: true });
  try {
    assert.match(rendered.text(), /Active version: 22222222 · Session version: 11111111/);
    assert.match(rendered.text(), /Review training for this update/);
    assert.equal(calls.some((call) => call.operation === 'scope' && call.args.sessionId === SESSION), true);
    assert.equal(calls.some((call) => call.operation === 'list' && call.args.sessionId === SESSION), true);
    assert.equal(calls.some((call) => call.operation === 'create'), false);
  } finally { rendered.cleanup(); }
});

test('lost successor response retries with the same idempotency key and exact predecessor', async () => {
  const { rendered, calls } = await renderedWith({ currentVersion: VERSION_B, state: 'accepted', loseFirstSuccessorResponse: true });
  try {
    await rendered.click(rendered.getByText(/Start a new training session for the updated agent/).closest('label')!.querySelector('input')!);
    await rendered.click(rendered.getByText('Start successor training session'));
    assert.match(rendered.text(), /training unavailable/i);
    await rendered.click(rendered.getByText('Start successor training session'));
    const creates = calls.filter((call) => call.operation === 'create');
    assert.equal(creates.length, 2);
    assert.equal(creates[0].args.key, creates[1].args.key);
    assert.equal(creates[0].args.parentSessionId, SESSION);
    assert.equal(creates[1].args.parentSessionId, SESSION);
    assert.match(rendered.text(), /Training from earlier versions/);
  } finally { rendered.cleanup(); }
});

test('missing, stale, or inconsistent successor discovery never becomes an adoption prompt', async () => {
  for (const options of [
    { currentVersion: VERSION_B, successorProjection: null },
    { currentVersion: VERSION_B, successorProjection: { contractVersion: 'agent-training-successor-projection.v0', activeVersionId: VERSION_B, eligiblePredecessor: null } },
    { currentVersion: VERSION_B, successorProjection: { contractVersion: 'agent-training-successor-projection.v1', activeVersionId: VERSION_A, eligiblePredecessor: null } },
    { currentVersion: VERSION_B, predecessorCount: 2 },
  ]) {
    const { rendered, calls } = await renderedWith(options);
    try {
      assert.match(rendered.text(), /version-transition evidence projection could not be verified|training successor projection unavailable/i);
      assert.doesNotMatch(rendered.text(), /Start successor training session/);
      assert.equal(calls.some((call) => call.operation === 'create'), false);
    } finally { rendered.cleanup(); }
  }
});

test('reload discovers accepted predecessor evidence behind an existing linked active-version session', async () => {
  const { rendered, calls } = await renderedWith({ currentVersion: VERSION_B, state: 'accepted', includeCurrentSession: true });
  try {
    assert.match(rendered.text(), /Active version: 22222222 · Session version: 22222222/);
    assert.doesNotMatch(rendered.text(), /Review training for this update/);
    assert.match(rendered.text(), /Training from earlier versions/);
    assert.match(rendered.text(), /Earlier version 11111111 · Current version 22222222/);
    assert.match(rendered.text(), /Source SHA-256 bbbbbbbb/);
    assert.equal(calls.filter((call) => call.operation === 'scope' && call.args.sessionId === SESSION).length, 1);
    assert.equal(calls.filter((call) => call.operation === 'list' && call.args.sessionId === SESSION).length, 1);
    assert.equal(calls.some((call) => call.operation === 'create'), false, 'the already linked active session is reused');
  } finally { rendered.cleanup(); }
});

test('reload never treats an unrelated active-version session as the evidence successor', async () => {
  const { rendered } = await renderedWith({ currentVersion: VERSION_B, state: 'accepted', includeCurrentSession: true, successorParentSessionId: null });
  try {
    assert.match(rendered.text(), /Active version: 22222222 · Session version: 11111111/);
    assert.match(rendered.text(), /Review training for this update/);
    assert.doesNotMatch(rendered.text(), /Training from earlier versions/);
  } finally { rendered.cleanup(); }
});

test('version successor refuses a raced version binding and never enables a different source hash', async () => {
  const raced = await renderedWith({ state: 'accepted', successorBaseVersion: VERSION_A });
  try {
    raced.setCurrentVersion(VERSION_B);
    await raced.rendered.click(raced.rendered.getByText('Review accepted evidence'));
    await raced.rendered.click(raced.rendered.getByText('Check training status'));
    await raced.rendered.click(raced.rendered.getByText(/Start a new training session for the updated agent/).closest('label')!.querySelector('input')!);
    await raced.rendered.click(raced.rendered.getByText('Start successor training session'));
    assert.match(raced.rendered.text(), /successor session was not bound to the active immutable version/i);
    assert.match(raced.rendered.text(), /Session version: 11111111/);
  } finally { raced.rendered.cleanup(); }

  const mismatched = await renderedWith({ state: 'accepted', successorSha: 'f'.repeat(64) });
  try {
    mismatched.setCurrentVersion(VERSION_B);
    await mismatched.rendered.click(mismatched.rendered.getByText('Review accepted evidence'));
    await mismatched.rendered.click(mismatched.rendered.getByText('Check training status'));
    await mismatched.rendered.click(mismatched.rendered.getByText(/Start a new training session for the updated agent/).closest('label')!.querySelector('input')!);
    await mismatched.rendered.click(mismatched.rendered.getByText('Start successor training session'));
    await mismatched.rendered.click(mismatched.rendered.getByText(/I created this source and consent/).closest('label')!.querySelector('input')!);
    await mismatched.rendered.click(mismatched.rendered.getByText('Add training source'));
    assert.match(mismatched.rendered.text(), /Source SHA-256 bbbbbbbb/);
    assert.equal((mismatched.rendered.getByText('Review for this version') as HTMLButtonElement).disabled, true);
    assert.equal(mismatched.calls.some((call) => call.operation === 'annotate' || call.operation === 'accept'), false);
  } finally { mismatched.rendered.cleanup(); }

  const unbound = await renderedWith({ state: 'accepted', successorParentSessionId: null });
  try {
    unbound.setCurrentVersion(VERSION_B);
    await unbound.rendered.click(unbound.rendered.getByText('Review accepted evidence'));
    await unbound.rendered.click(unbound.rendered.getByText('Check training status'));
    await unbound.rendered.click(unbound.rendered.getByText(/Start a new training session for the updated agent/).closest('label')!.querySelector('input')!);
    await unbound.rendered.click(unbound.rendered.getByText('Start successor training session'));
    assert.match(unbound.rendered.text(), /could not prove the successor session is linked/i);
    assert.equal(unbound.calls.some((call) => call.operation === 'select' || call.operation === 'annotate'), false);
  } finally { unbound.rendered.cleanup(); }

  const staleCreate = await renderedWith({ state: 'accepted', successorCreatedBaseVersion: VERSION_A });
  try {
    staleCreate.setCurrentVersion(VERSION_B);
    await staleCreate.rendered.click(staleCreate.rendered.getByText('Review accepted evidence'));
    await staleCreate.rendered.click(staleCreate.rendered.getByText('Check training status'));
    await staleCreate.rendered.click(staleCreate.rendered.getByText(/Start a new training session for the updated agent/).closest('label')!.querySelector('input')!);
    await staleCreate.rendered.click(staleCreate.rendered.getByText('Start successor training session'));
    assert.match(staleCreate.rendered.text(), /could not prove the successor session is linked/i);
    assert.equal(staleCreate.calls.some((call) => call.operation === 'select' || call.operation === 'annotate'), false);
  } finally { staleCreate.rendered.cleanup(); }
});

test('acceptance requires exact saved derivative review and explicit confirmation', async () => {
  const { rendered, calls } = await renderedWith();
  try {
    assert.equal(rendered.queryByText('Accept this exact decision'), null, 'there is no blind accept in the list');
    await rendered.click(rendered.getByText('Review before accepting'));
    assert.match(rendered.text(), /Exact saved evidence/);
    assert.match(rendered.text(), /01:23.125/);
    assert.match(rendered.text(), /Contrastive example/);
    assert.match(rendered.text(), /layout variety/);
    assert.match(rendered.text(), new RegExp(DIGEST));
    assert.ok(rendered.document.querySelector(`img[src="${PNG}"]`), 'the immutable stored derivative is shown');
    assert.equal(rendered.document.activeElement?.id, 'decision-review-heading', 'keyboard and screen-reader focus enters the newly opened evidence review');
    const accept = rendered.getByText('Accept this exact decision') as HTMLButtonElement;
    assert.equal(accept.disabled, true);
    const checks = rendered.document.querySelectorAll('input[type="checkbox"]');
    await rendered.click(checks[checks.length - 1]);
    assert.equal((rendered.getByText('Accept this exact decision') as HTMLButtonElement).disabled, false);
    await rendered.click(rendered.getByText('Accept this exact decision'));
    const call = calls.find((item) => item.operation === 'accept')!;
    assert.deepEqual(JSON.parse(JSON.stringify(call.args)), { token: TOKEN, recordId: RECORD, expectedDigest: DIGEST });
  } finally { rendered.cleanup(); }
});

test('a decision preview with a mismatched immutable identity never opens acceptance', async () => {
  const h = harness();
  const original = h.bridge.trainingLocal;
  h.bridge.trainingLocal = async (operation, args) => operation === 'decisionPreview'
    ? { ok: true, image: PNG, recordId: RECORD, recordDigest: 'f'.repeat(64) }
    : original(operation, args);
  const rendered = await render('../training/[slug]/training-source.tsx', { slug: 'video-craft' }, { bridge: h.bridge });
  try {
    await rendered.click(rendered.getByText('Review before accepting'));
    assert.match(rendered.text(), /saved evidence identity could not be verified/i);
    assert.equal(rendered.queryByText('Accept this exact decision'), null);
  } finally { rendered.cleanup(); }
});

test('saving consumes the exact preview once and clears the form to prevent accidental duplicate drafts', async () => {
  const { rendered, calls } = await renderedWith();
  try {
    await rendered.click(rendered.getByText('Annotate source'));
    await rendered.click(rendered.getByText('Preview this exact frame'));
    const textareas = rendered.document.querySelectorAll('textarea[maxlength="400"]');
    for (let index = 0; index < textareas.length; index += 1) await setTextarea(rendered, textareas[index], `answer ${index}`);
    const save = rendered.getByText('Save decision draft') as HTMLButtonElement;
    assert.equal(save.disabled, false);
    await rendered.click(save);
    const annotation = calls.find((item) => item.operation === 'annotate')!;
    assert.equal(annotation.args.token, TOKEN);
    assert.equal(annotation.args.timeMs, 0);
    assert.equal((annotation.args.decision as Record<string, string>).chosen, 'answer 0');
    assert.equal((annotation.args.content as { applicability: { priority: number } }).applicability.priority, 50);
    assert.deepEqual(JSON.parse(JSON.stringify((annotation.args.content as { applicability: { stages: string[] } }).applicability.stages)), ['planning', 'build', 'preview', 'qa', 'revision']);
    assert.equal((rendered.getByText('Save decision draft') as HTMLButtonElement).disabled, true);
    assert.ok(Array.from(rendered.document.querySelectorAll('textarea[maxlength="400"]')).every((textarea) => textarea.value === ''));
    assert.equal(rendered.document.querySelector('img[alt^="Training source frame"]'), null, 'consumed preview no longer authorizes another save');
  } finally { rendered.cleanup(); }
});

test('explicit preference saves the exact bounded priority and resets for the next draft', async () => {
  for (const value of ['0', '60', '100']) {
    const { rendered, calls } = await renderedWith();
    try {
      await rendered.click(rendered.getByText('Annotate source'));
      await rendered.click(rendered.getByText('Preview this exact frame'));
      for (const [index, textarea] of Array.from(rendered.document.querySelectorAll('textarea[maxlength="400"]')).entries()) await setTextarea(rendered, textarea, `answer ${index}`);
      const input = rendered.getByText('Selection priority').querySelector('input')!;
      assert.equal((input as HTMLInputElement).value, '50');
      await setInput(rendered, input, value);
      await rendered.click(rendered.getByText('Save decision draft'));
      const annotation = calls.find((item) => item.operation === 'annotate')!;
      const applicability = (annotation.args.content as { applicability: { priority: number; stages: string[] } }).applicability;
      assert.equal(applicability.priority, Number(value));
      assert.deepEqual(JSON.parse(JSON.stringify(applicability.stages)), deriveTrainingStages('motion_rhythm'));
      assert.equal(calls.some((call) => call.operation === 'accept' || call.operation === 'revoke'), false);
      assert.equal((input as HTMLInputElement).value, '50');
    } finally { rendered.cleanup(); }
  }
});

test('empty, fractional and out-of-range priorities cannot create a decision', async () => {
  const { rendered, calls } = await renderedWith();
  try {
    await rendered.click(rendered.getByText('Annotate source'));
    await rendered.click(rendered.getByText('Preview this exact frame'));
    for (const [index, textarea] of Array.from(rendered.document.querySelectorAll('textarea[maxlength="400"]')).entries()) await setTextarea(rendered, textarea, `answer ${index}`);
    const input = rendered.getByText('Selection priority').querySelector('input')!;
    for (const value of ['', '-1', '101', '1.5', '1e2']) {
      await setInput(rendered, input, value);
      assert.equal((rendered.getByText('Save decision draft') as HTMLButtonElement).disabled, true, value);
      assert.equal(input.getAttribute('aria-invalid'), 'true');
      await rendered.click(rendered.getByText('Save decision draft'));
    }
    assert.equal(calls.some((call) => call.operation === 'annotate'), false);
    await setInput(rendered, input, '60');
    assert.equal((rendered.getByText('Save decision draft') as HTMLButtonElement).disabled, false);
  } finally { rendered.cleanup(); }
});

test('priority changes get a fresh draft key while saved review and acceptance keep the original identity', async () => {
  const h = harness();
  const original = h.bridge.trainingLocal;
  h.bridge.trainingLocal = async (operation, args) => {
    if (operation === 'annotate') { h.calls.push({ operation, args: args as Record<string, unknown> }); return { ok: false, reason: 'training_network_unavailable' }; }
    const result = await original(operation, args);
    if (operation === 'list' && result.sources?.[0]) Object.assign(result.sources[0].decisions[0].content.applicability, { priority: 75 });
    return result;
  };
  const rendered = await render('../training/[slug]/training-source.tsx', { slug: 'video-craft' }, { bridge: h.bridge });
  try {
    await rendered.click(rendered.getByText('Review before accepting'));
    assert.match(rendered.text(), /Selection priority: 75/);
    await rendered.click(rendered.getByText('Close evidence review'));
    await rendered.click(rendered.getByText('Annotate source'));
    await rendered.click(rendered.getByText('Preview this exact frame'));
    for (const [index, textarea] of Array.from(rendered.document.querySelectorAll('textarea[maxlength="400"]')).entries()) await setTextarea(rendered, textarea, `answer ${index}`);
    await rendered.click(rendered.getByText('Save decision draft'));
    await setInput(rendered, rendered.getByText('Selection priority').querySelector('input')!, '60');
    await rendered.click(rendered.getByText('Save decision draft'));
    const annotations = h.calls.filter((call) => call.operation === 'annotate');
    assert.equal(annotations.length, 2);
    assert.notEqual(annotations[0].args.idempotencyKey, annotations[1].args.idempotencyKey);
    assert.equal(h.calls.some((call) => call.operation === 'accept' || call.operation === 'revoke'), false);
    await rendered.click(rendered.getByText('Review before accepting'));
    assert.match(rendered.text(), /Selection priority: 75/);
    await rendered.click(rendered.getByText(/I reviewed this exact frame/).closest('label')!.querySelector('input')!);
    await rendered.click(rendered.getByText('Accept this exact decision'));
    assert.deepEqual(JSON.parse(JSON.stringify(h.calls.find((call) => call.operation === 'accept')!.args)), { token: TOKEN, recordId: RECORD, expectedDigest: DIGEST });
  } finally { rendered.cleanup(); }
});

test('stage applicability is visible, derived from the property, and sent exactly as selected', async () => {
  const { rendered, calls } = await renderedWith();
  try {
    await rendered.click(rendered.getByText('Annotate source'));
    assert.match(rendered.text(), /When may the Manager use this decision/);
    assert.match(rendered.text(), /before tools, generation, or paid actions/);
    assert.match(rendered.text(), new RegExp(TRAINING_STAGE_ROUTING_VERSION));
    const selects = rendered.document.querySelectorAll('select');
    await setSelect(rendered, selects[1], 'layout_variety');
    const planning = rendered.getByText('Plan the treatment').closest('label')!.querySelector('input') as HTMLInputElement;
    const scenes = rendered.getByText('Design scene contracts').closest('label')!.querySelector('input') as HTMLInputElement;
    const assets = rendered.getByText('Select assets').closest('label')!.querySelector('input') as HTMLInputElement;
    assert.equal(planning.checked, true);
    assert.equal(scenes.checked, true, 'layout decisions are derived as scene-contract relevant');
    assert.equal(assets.checked, false, 'unrelated stages are not silently broadened');
    await rendered.click(planning);
    await rendered.click(rendered.getByText('Preview this exact frame'));
    for (const [index, textarea] of Array.from(rendered.document.querySelectorAll('textarea[maxlength="400"]')).entries()) await setTextarea(rendered, textarea, `answer ${index}`);
    await rendered.click(rendered.getByText('Save decision draft'));
    const annotation = calls.find((item) => item.operation === 'annotate')!;
    assert.deepEqual(JSON.parse(JSON.stringify((annotation.args.content as { applicability: { stages: string[] } }).applicability.stages)), ['scene_contract', 'build', 'preview', 'qa', 'revision']);
  } finally { rendered.cleanup(); }
});

test('a decision with no eligible Manager stage cannot be saved', async () => {
  const { rendered, calls } = await renderedWith();
  try {
    await rendered.click(rendered.getByText('Annotate source'));
    await rendered.click(rendered.getByText('Preview this exact frame'));
    for (const [index, textarea] of Array.from(rendered.document.querySelectorAll('textarea[maxlength="400"]')).entries()) await setTextarea(rendered, textarea, `answer ${index}`);
    for (const label of ['Plan the treatment', 'Build the composition', 'Review previews', 'Check final quality', 'Revise from feedback']) {
      await rendered.click([...rendered.document.querySelectorAll('#recording-analysis fieldset label')].find(el=>el.textContent?.startsWith(label))!.querySelector('input')!);
    }
    assert.equal((rendered.getByText('Save decision draft') as HTMLButtonElement).disabled, true);
    assert.equal(calls.some((item) => item.operation === 'annotate'), false);
  } finally { rendered.cleanup(); }
});

test('an accepted execution-only record stays immutable and requires an independently reviewed planning successor', async () => {
  const { rendered, calls } = await renderedWith({ state: 'accepted', stages: ['preview', 'build', 'qa'] });
  try {
    assert.match(rendered.text(), /cannot guide planning before tools or paid actions/);
    await rendered.click(rendered.getByText('Review accepted evidence'));
    assert.match(rendered.text(), /Eligible stagesBuild the composition, Review previews, Check final quality/);
    await rendered.click(rendered.getByText('Create planning-scoped successor'));
    assert.equal(rendered.getByText('Original context or approach').closest('label')!.querySelector('textarea')!.value, 'download public map', 'copying a historical process does not pretend to extract applicability');
    assert.equal(calls.some((call) => call.operation === 'annotate' || call.operation === 'accept' || call.operation === 'revoke'), false, 'opening a successor never mutates the accepted record');
    assert.match(rendered.text(), /Selected time 01:23.125/);
    const save = rendered.getByText('Save decision draft') as HTMLButtonElement;
    assert.equal(save.disabled, true, 'the immutable derivative must be previewed again before a successor can be saved');
    const planning = rendered.getByText('Plan the treatment').closest('label')!.querySelector('input') as HTMLInputElement;
    assert.equal(planning.checked, true);
  } finally { rendered.cleanup(); }
});

test('server-owned Manager coverage exposes unclassified and fully covered agent versions without client inference', async () => {
  const blocked = await renderedWith({ state: 'accepted', managerCoverage: coverage({ classified: false, coveredPairs: [], uncoveredPairs: [planningPair], readiness: 'agent_update_required', reason: 'manager_quality_coverage_unclassified_training' }) });
  try {
    assert.match(blocked.rendered.text(), /Agent update required before this evidence can guide runs/);
    assert.match(blocked.rendered.text(), /no Manager training-coverage policy/);
    assert.match(blocked.rendered.text(), /Plan the treatment · layout variety · Contrastive example/);
  } finally { blocked.rendered.cleanup(); }

  const ready = await renderedWith({ state: 'accepted', managerCoverage: coverage() });
  try {
    assert.match(ready.rendered.text(), /classifies all 1 accepted stage-scoped evidence routes across all training sessions/);
    assert.match(ready.rendered.text(), /Manager reference training ready: all 1 critical request-admission visual-reference routes/);
    assert.match(ready.rendered.text(), /first launch verifies all declared references/);
    assert.doesNotMatch(ready.rendered.text(), /Agent update required/);
  } finally { ready.rendered.cleanup(); }
});

test('stale or incomplete Manager coverage can never create a false-ready claim', async () => {
  for (const managerCoverage of [
    coverage({ workflowVersionId: VERSION_B }),
    coverage({ scope: 'session' }),
    coverage({ listedSessionAcceptedRecordCount: 0, listedSessionAcceptedPairs: [] }),
    coverage({ acceptedLocalRecordCount: 0 }),
    coverage({ classified: false }),
    coverage({ coveredPairs: [] }),
  ]) {
    const { rendered } = await renderedWith({ state: 'accepted', managerCoverage });
    try {
      assert.match(rendered.text(), /Manager coverage status unavailable/);
      assert.doesNotMatch(rendered.text(), /classifies all/);
    } finally { rendered.cleanup(); }
  }
});

test('an impossible zero-record ready projection cannot create green Manager readiness', async () => {
  const impossible = coverage({
    acceptedLocalRecordCount: 0,
    listedSessionAcceptedRecordCount: 0,
    listedSessionAcceptedPairs: [],
  });
  const { rendered } = await renderedWith({ state: 'draft', managerCoverage: impossible });
  try {
    assert.doesNotMatch(rendered.text(), /classifies all/);
    assert.doesNotMatch(rendered.text(), /Manager reference training ready:/);
  } finally { rendered.cleanup(); }
});

test('version-wide uncovered evidence from another session blocks false Ready in this session', async () => {
  const otherSessionPair = { stage: 'planning', property: 'motion_rhythm', relation: 'exception' };
  const { rendered } = await renderedWith({ managerCoverage: coverage({
    classified: true,
    acceptedLocalRecordCount: 1,
    listedSessionAcceptedRecordCount: 0,
    acceptedPairs: [otherSessionPair],
    listedSessionAcceptedPairs: [],
    coveredPairs: [],
    uncoveredPairs: [otherSessionPair],
    readiness: 'agent_update_required',
    reason: 'manager_quality_coverage_incomplete_training',
  }) });
  try {
    assert.match(rendered.text(), /version-wide result across all training sessions/);
    assert.match(rendered.text(), /Plan the treatment · motion rhythm · Exception/);
    assert.doesNotMatch(rendered.text(), /classifies all/);
  } finally { rendered.cleanup(); }
});

test('accepted evidence remains visibly not ready until every server-required pair is fulfilled', async () => {
  const missing = requirements(VERSION_A, {
    fulfilledPairs: [],
    missingPairs: [planningPair],
    readiness: 'coach_reference_training_required',
    reason: 'manager_required_reference_training_missing',
  });
  const { rendered } = await renderedWith({ state: 'accepted', managerCoverage: coverage(), managerTrainingRequirements: missing });
  try {
    assert.match(rendered.text(), /Evidence accepted: 1 immutable decision/);
    assert.match(rendered.text(), /Evidence accepted — reference training not ready/);
    assert.match(rendered.text(), /Plan the treatment · layout variety · Contrastive example/);
    assert.doesNotMatch(rendered.text(), /Manager reference training ready:/);
  } finally { rendered.cleanup(); }
});

test('successor preserves prior stages and expands required routes only after explicit coach action', async () => {
  const requiredPairs = [
    { stage: 'asset_selection', property: 'layout_variety', relation: 'contrast' },
    { stage: 'build', property: 'layout_variety', relation: 'contrast' },
    { stage: 'planning', property: 'layout_variety', relation: 'contrast' },
    { stage: 'preview', property: 'layout_variety', relation: 'contrast' },
    { stage: 'qa', property: 'layout_variety', relation: 'contrast' },
    { stage: 'revision', property: 'layout_variety', relation: 'contrast' },
    { stage: 'scene_contract', property: 'layout_variety', relation: 'contrast' },
  ];
  const missingRequirements = requirements(VERSION_B, {
    requiredPairs,
    fulfilledPairs: [],
    missingPairs: requiredPairs,
    readiness: 'coach_reference_training_required',
    reason: 'manager_required_reference_training_missing',
  });
  const { rendered } = await renderedWith({
    currentVersion: VERSION_B,
    state: 'accepted',
    stages: ['build', 'preview', 'qa'],
    managerCoverage: coverage(),
    managerTrainingRequirements: missingRequirements,
  });
  try {
    await rendered.click(rendered.getByText(/Start a new training session for the updated agent/).closest('label')!.querySelector('input')!);
    await rendered.click(rendered.getByText('Start successor training session'));
    await rendered.click(rendered.getByText(/I created this source and consent/).closest('label')!.querySelector('input')!);
    await rendered.click(rendered.getByText('Add training source'));
    await rendered.click(rendered.getByText('Review for this version'));

    assert.match(rendered.text(), /The predecessor stages were preserved exactly/);
    assert.match(rendered.text(), /Still missing: Plan the treatment, Design scene contracts, Select assets, Revise from feedback/);
    const stageChecked = (label: string) => ([...rendered.document.querySelectorAll('#recording-analysis fieldset label')].find(el=>el.textContent?.startsWith(label))!.querySelector('input') as HTMLInputElement).checked;
    assert.equal(stageChecked('Build the composition'), true);
    assert.equal(stageChecked('Plan the treatment'), false, 'the UI never silently widens accepted evidence');
    assert.equal(stageChecked('Select assets'), false);

    await rendered.click(rendered.getByText('Add required stages to this successor draft'));
    assert.equal(stageChecked('Plan the treatment'), true);
    assert.equal(stageChecked('Design scene contracts'), true);
    assert.equal(stageChecked('Select assets'), true);
    assert.equal(stageChecked('Revise from feedback'), true);
    assert.match(rendered.text(), /All required stages are now explicitly selected/);
  } finally { rendered.cleanup(); }
});

test('accepted teaching has separate confirmed retirement and immediate permission withdrawal', async () => {
  const { rendered, calls } = await renderedWith({ state: 'accepted' });
  try {
    await rendered.click(rendered.getByText('Manage teaching'));
    assert.equal((rendered.getByText('Stop using in new runs') as HTMLButtonElement).disabled, true);
    assert.equal((rendered.getByText('Withdraw permission now') as HTMLButtonElement).disabled, true);
    assert.match(rendered.text(), /future run may need replacement training/);
    assert.match(rendered.text(), /already disclosed material cannot be recalled/);
    assert.equal(calls.some(item => item.operation === 'decisionPreview'), false);
    await rendered.click(rendered.getByText(/Stop selecting this teaching for new runs/).closest('label')!.querySelector('input')!);
    assert.equal((rendered.getByText('Withdraw permission now') as HTMLButtonElement).disabled, true, 'retirement confirmation never confirms privacy withdrawal');
    await rendered.click(rendered.getByText('Stop using in new runs'));
    const retired = calls.find(item => item.operation === 'retire')!;
    assert.deepEqual(JSON.parse(JSON.stringify(retired.args)), { sessionId: SESSION, recordId: RECORD, expectedDigest: DIGEST });
    await rendered.click(rendered.getByText('Manage teaching'));
    assert.equal(rendered.queryByText('Stop using in new runs'), null, 'retirement cannot silently reactivate itself');
    await rendered.click(rendered.getByText(/Withdraw permission for further use now/).closest('label')!.querySelector('input')!);
    await rendered.click(rendered.getByText('Withdraw permission now'));
    const call = calls.find((item) => item.operation === 'revoke')!;
    assert.deepEqual(JSON.parse(JSON.stringify(call.args)), { sessionId: SESSION, recordId: RECORD, expectedDigest: DIGEST });
    assert.equal(rendered.queryByText('Manage teaching'), null, 'revoked state takes precedence over retirement');
  } finally { rendered.cleanup(); }
});

test('standing delivery toggles apply to new runs with a fresh request identity per intent', async () => {
  const { rendered, calls } = await renderedWith({ state: 'accepted', deliveryRelation: 'accepted', localToken: null });
  try {
    await rendered.click(rendered.getByText('Manage teaching'));
    assert.match(rendered.text(), /Current delivery: On question/);
    assert.match(rendered.text(), /Active runs keep their frozen setting/);
    assert.match(rendered.text(), /Up to two selected teachings/);
    for (const label of ['Use at stage start', 'Use only on question', 'Use at stage start']) {
      await rendered.click(rendered.getByText(label));
    }
    const toggles = calls.filter(item => item.operation === 'delivery');
    assert.equal(toggles.length, 3);
    assert.deepEqual(toggles.map(item => item.args.mode), ['standing', 'on_question', 'standing']);
    assert.equal(new Set(toggles.map(item => item.args.idempotencyKey)).size, 3);
    for (const item of toggles) {
      assert.equal(item.args.sessionId, SESSION); assert.equal(item.args.recordId, RECORD);
      assert.equal(item.args.expectedDigest, DIGEST);
      assert.match(String(item.args.idempotencyKey), /^[a-f0-9-]{36}$/);
    }
    assert.match(rendered.text(), /Current delivery: At stage start/);
    assert.equal(calls.some(item => ['annotate', 'accept', 'retire', 'revoke', 'decisionPreview'].includes(item.operation)), false);
  } finally { rendered.cleanup(); }
});

test('standing delivery retries an uncertain response with the same request identity', async () => {
  const { rendered, calls } = await renderedWith({ state: 'accepted', deliveryRelation: 'accepted', loseFirstDeliveryResponse: true });
  try {
    await rendered.click(rendered.getByText('Manage teaching'));
    await rendered.click(rendered.getByText('Use at stage start'));
    assert.match(rendered.text(), /Training is unavailable/);
    assert.match(rendered.text(), /Current delivery: On question/);
    await rendered.click(rendered.getByText('Use at stage start'));
    const toggles = calls.filter(item => item.operation === 'delivery');
    assert.equal(toggles.length, 2);
    assert.equal(toggles[0].args.idempotencyKey, toggles[1].args.idempotencyKey);
    assert.match(rendered.text(), /Current delivery: At stage start/);
  } finally { rendered.cleanup(); }
});

test('standing delivery refuses mismatched acknowledgments without changing the displayed setting', async () => {
  for (const patch of [{ recordId: SOURCE_ID }, { recordDigest: SOURCE_DIGEST }, { mode: 'on_question' }, { receiptDigest: 'bad' }]) {
    const { rendered } = await renderedWith({ state: 'accepted', deliveryRelation: 'accepted', deliveryResponse: {
      ok: true, recordId: RECORD, recordDigest: DIGEST, mode: 'standing', receiptDigest: 'e'.repeat(64), ...patch,
    } });
    try {
      await rendered.click(rendered.getByText('Manage teaching'));
      await rendered.click(rendered.getByText('Use at stage start'));
      assert.match(rendered.text(), /delivery change could not be verified/);
      assert.match(rendered.text(), /Current delivery: On question/);
    } finally { rendered.cleanup(); }
  }
});

test('acknowledged standing delivery remains visible if the list cannot refresh', async () => {
  const { rendered } = await renderedWith({ state: 'accepted', deliveryRelation: 'accepted', failRefreshAfterDelivery: true });
  try {
    await rendered.click(rendered.getByText('Manage teaching'));
    await rendered.click(rendered.getByText('Use at stage start'));
    assert.match(rendered.text(), /Delivery was updated for new runs/);
    assert.match(rendered.text(), /Current delivery: At stage start/);
    await rendered.click(rendered.getByText('Close evidence review'));
    await rendered.click(rendered.getByText('Manage teaching'));
    assert.match(rendered.text(), /Current delivery: At stage start/);
  } finally { rendered.cleanup(); }
});

test('unsupported standing evidence gets a specific explanation and retains question delivery', async () => {
  const { rendered } = await renderedWith({ state: 'accepted', deliveryRelation: 'accepted',
    deliveryResponse: { ok: false, reason: 'competence_not_accepted' } });
  try {
    await rendered.click(rendered.getByText('Manage teaching'));
    await rendered.click(rendered.getByText('Use at stage start'));
    assert.match(rendered.text(), /full-frame PNG teaching, without a selected region/);
    assert.match(rendered.text(), /Your existing teaching is unchanged/);
    assert.match(rendered.text(), /Current delivery: On question/);
  } finally { rendered.cleanup(); }
});

test('retired teachings cannot be reactivated by changing standing delivery', async () => {
  const { rendered, calls } = await renderedWith({ state: 'retired' });
  try {
    await rendered.click(rendered.getByText('Manage teaching'));
    assert.equal(rendered.queryByText('Use at stage start'), null);
    assert.ok(rendered.getByText('Withdraw permission now'));
    assert.equal(calls.some(item => item.operation === 'delivery'), false);
  } finally { rendered.cleanup(); }
});

test('contrastive examples keep their existing delivery behavior', async () => {
  const { rendered, calls } = await renderedWith({ state: 'accepted' });
  try {
    await rendered.click(rendered.getByText('Manage teaching'));
    assert.equal((rendered.getByText('Use at stage start') as HTMLButtonElement).disabled, true);
    assert.match(rendered.text(), /supports positive and negative full-frame image examples/);
    assert.equal(calls.some(item => item.operation === 'delivery'), false);
  } finally { rendered.cleanup(); }
});

test('authority reductions work without local evidence, preview, current version or an open session', async () => {
  for (const operation of ['retire', 'revoke'] as const) {
    const h = await renderedWith({ state: operation === 'retire' ? 'accepted' : 'retired', localToken: null });
    try {
      h.setCurrentVersion(VERSION_B); h.setSessionTerminal(true);
      const before = h.calls.length;
      await h.rendered.click(h.rendered.getByText('Manage teaching'));
      assert.equal(h.calls.length, before, 'managing server-listed authority does not require source access');
      const pattern = operation === 'retire' ? /Stop selecting this teaching for new runs/ : /Withdraw permission for further use now/;
      await h.rendered.click(h.rendered.getByText(pattern).closest('label')!.querySelector('input')!);
      await h.rendered.click(h.rendered.getByText(operation === 'retire' ? 'Stop using in new runs' : 'Withdraw permission now'));
      assert.deepEqual(h.calls.slice(before).map(item => item.operation), [operation, 'list']);
      assert.deepEqual(JSON.parse(JSON.stringify(h.calls[before].args)), { sessionId: SESSION, recordId: RECORD, expectedDigest: DIGEST });
    } finally { h.rendered.cleanup(); }
  }
});

test('authority response mismatches never show a successful retirement', async () => {
  const { rendered, calls } = await renderedWith({ state: 'accepted', authorityResponse: {
    ok: true, recordId: SOURCE_ID, recordDigest: DIGEST, state: 'retired',
  } });
  try {
    await rendered.click(rendered.getByText('Manage teaching'));
    await rendered.click(rendered.getByText(/Stop selecting this teaching for new runs/).closest('label')!.querySelector('input')!);
    const before = calls.length;
    await rendered.click(rendered.getByText('Stop using in new runs'));
    assert.match(rendered.text(), /authority change could not be verified/);
    assert.deepEqual(calls.slice(before).map(item => item.operation), ['retire']);
  } finally { rendered.cleanup(); }
});

test('acknowledged authority changes stay visible when local list refresh fails', async () => {
  for (const operation of ['retire', 'revoke'] as const) {
    const { rendered, calls } = await renderedWith({ state: 'accepted', failRefreshAfterAuthority: true });
    try {
      await rendered.click(rendered.getByText('Manage teaching'));
      const pattern = operation === 'retire' ? /Stop selecting this teaching for new runs/ : /Withdraw permission for further use now/;
      await rendered.click(rendered.getByText(pattern).closest('label')!.querySelector('input')!);
      await rendered.click(rendered.getByText(operation === 'retire' ? 'Stop using in new runs' : 'Withdraw permission now'));
      assert.match(rendered.text(), /change was applied, but the teaching list could not refresh/);
      assert.equal(rendered.queryByText('Review accepted evidence'), null);
      assert.equal(rendered.queryByText('Stop using in new runs'), null, 'the acknowledged action panel closes');
      assert.deepEqual(calls.slice(-2).map(item => item.operation), [operation, 'list']);
      if (operation === 'revoke') assert.equal(rendered.queryByText('Manage teaching'), null, 'withdrawn authority never remains actionable');
      else {
        await rendered.click(rendered.getByText('Manage teaching'));
        assert.match(rendered.text(), /teaching is stopped for new runs/);
        assert.equal(rendered.queryByText('Stop using in new runs'), null);
        assert.ok(rendered.getByText('Withdraw permission now'), 'retired teaching retains its privacy withdrawal path');
      }
    } finally { rendered.cleanup(); }
  }
});

test('only typed transient drafts offer Retry; permanent drafts offer discard', async () => {
  const retrySource = { token: '77777777-7777-4777-8777-777777777777', retryable: true, reason: 'training_network_unavailable' };
  const permanentSource = { token: '88888888-8888-4888-8888-888888888888', retryable: false, reason: 'duplicate_source' };
  const retryDecision = { token: TOKEN, key: '99999999-9999-4999-8999-999999999999', retryable: true, reason: 'training_registration_pending' };
  const permanentDecision = { token: TOKEN, key: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', retryable: false, reason: 'duplicate_decision' };
  const { rendered, calls } = await renderedWith({ failedDrafts: [retrySource, permanentSource], pendingDecisions: [retryDecision, permanentDecision] });
  try {
    const buttonTexts = Array.from(rendered.document.querySelectorAll('button')).map((button) => button.textContent);
    assert.equal(buttonTexts.filter((text) => text === 'Retry upload').length, 1);
    assert.equal(buttonTexts.filter((text) => text === 'Retry saving').length, 1);
    assert.equal(buttonTexts.filter((text) => ['Remove unfinished upload','Remove unfinished draft'].includes(text||'')).length, 2);
    await rendered.click(rendered.getByText('Retry upload'));
    assert.deepEqual(JSON.parse(JSON.stringify(calls.find((item) => item.operation === 'register')?.args)), { token: retrySource.token });
    await rendered.click(rendered.getByText('Retry saving'));
    assert.deepEqual(JSON.parse(JSON.stringify(calls.find((item) => item.operation === 'retryDraft')?.args)), { token: TOKEN, key: retryDecision.key });
  } finally { rendered.cleanup(); }
});

test('an agent without an immutable active version cannot add evidence', async () => {
  const { rendered } = await renderedWith({ currentVersion: null });
  try {
    assert.match(rendered.text(), /Active version: none/);
    assert.equal((rendered.getByText('Add training source') as HTMLButtonElement).disabled, true);
  } finally { rendered.cleanup(); }
});

const VALID_FRAME = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==';
const SUGGESTION_FIELDS = { chosen: 'A central home links surrounding places.', why: 'The trainer prefers a spatial explanation.',
  process: 'Connect relevant places around a shared anchor.', desiredBehavior: 'Adapt the spatial relationship to the new input.' };
async function suggestionSetup(fields = SUGGESTION_FIELDS) {
  const h = await renderedWith({ previewImage: VALID_FRAME });
  Object.defineProperty(h.rendered.window, 'crypto', { value: globalThis.crypto, configurable: true });
  Object.assign(h.rendered.window, { TextEncoder });
  questionTransport(h.rendered, h.calls);
  await prepareAnswer(h.rendered); await h.rendered.click(h.rendered.getByText('Annotate source'));
  await h.rendered.click(h.rendered.getByText('Preview this exact frame'));
  const fetchPrior = h.rendered.window.fetch;
  const requests: any[] = []; let complete: ((value: unknown) => void) | undefined;
  h.rendered.window.fetch = (async (url: string, init: RequestInit) => {
    if (!String(url).includes('/teaching-suggestion?')) return fetchPrior(url, init);
    const b = JSON.parse(String(init.body)); requests.push(b);
    const feedbackSha256 = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(b.feedback))), v => v.toString(16).padStart(2, '0')).join('');
    const { consent, feedback, image, ...binding } = b;
    const value = { requestId: '11111111-1111-4111-8111-111111111111',ok: true, contractVersion: 'training-teaching-suggestion.v2', model: 'claude-haiku-5-5',
      binding: { ...binding, feedbackSha256 }, status: 'suggested', fields, reason: '',
      sources: { chosen: 'observed_frame', why: 'trainer_preference', process: 'transferable_guidance', desiredBehavior: 'transferable_guidance' } };
    return await new Promise(resolve => { complete = (override: unknown = value) => resolve({ ok: true, json: async () => override }); });
  }) as typeof h.rendered.window.fetch;
  const flush = async () => { await h.rendered.act(async () => { await new Promise(resolve => setTimeout(resolve, 15)); }); };
  const start = async () => {
    await h.rendered.click(h.rendered.getByText(/Send this frame, the recorded question/).closest('label')!.querySelector('input')!);
    await h.rendered.click(h.rendered.getByText('Suggest teaching from this frame')); await flush();
  };
  return { ...h, requests, start, flush, finish: async (override?: unknown) => { await h.rendered.act(() => complete!(override)); await flush(); } };
}

test('suggestion is per-request opt-in, uses the exact frame and answer, and only fills fields after explicit use', async () => {
  const h = await suggestionSetup(); const r = h.rendered;
  try {
    assert.equal((r.getByText('Suggest teaching from this frame') as HTMLButtonElement).disabled, true);
    assert.equal(h.requests.length, 0); assert.equal(r.document.querySelector<HTMLTextAreaElement>('textarea[maxlength="400"]')!.value, '');
    await h.start(); assert.equal(h.requests.length, 1); assert.equal(h.requests[0].image, VALID_FRAME);
    assert.equal(h.requests[0].feedback, 'Use the visual example to explain the comparison clearly.'); assert.equal(h.requests[0].questionReceiptId, QUESTION);
    await h.finish(); assert.match(r.text(), /Example-specific details/); assert.match(r.text(), /Judgment/); assert.doesNotMatch(r.text(), /General judgment/); assert.match(r.text(), /Applies when/); assert.match(r.text(), /Application to new work/);
    assert.equal(r.getByText('Example details').closest('label')!.querySelector('textarea')!.value, '');
    assert.equal(h.calls.some(c => c.operation === 'annotate' || c.operation === 'accept'), false);
    await r.click(r.getByText('Use this suggestion in editable fields'));
    assert.equal(r.getByText('Example details').closest('label')!.querySelector('textarea')!.value, SUGGESTION_FIELDS.chosen);
    assert.equal(r.getByText('Review prepared teaching').closest('details')!.open,true);
    await setTextarea(r,r.getByText('Judgment').closest('label')!.querySelector('textarea')!,'');
    assert.equal(r.getByText('Review prepared teaching').closest('details')!.open,true,'clearing a field to edit it must not collapse the active form');
    assert.equal(h.calls.some(c => c.operation === 'annotate' || c.operation === 'accept'), false);
    assert.equal((r.getByText(/Send this frame, the recorded question/).closest('label')!.querySelector('input') as HTMLInputElement).checked, false);
  } finally { r.cleanup(); }
});

test('a late suggestion never overwrites a trainer edit or becomes applicable to a different frame', async () => {
  for (const change of ['text', 'frame', 'version']) {
    const h = await suggestionSetup(); const r = h.rendered;
    try {
      await h.start();
      if (change === 'text') await setTextarea(r, r.getByText('Example details').closest('label')!.querySelector('textarea')!, 'My own edited teaching');
      if (change === 'frame') await setInput(r, r.getByText('Exact timestamp in milliseconds').closest('label')!.querySelector('input')!, '100');
      if (change === 'version') h.setCurrentVersion(VERSION_B);
      await h.finish();
      if (change === 'version') await r.click(r.getByText('Use this suggestion in editable fields'));
      assert.equal((r.getByText('Use this suggestion in editable fields') as HTMLButtonElement).disabled, true);
      assert.match(r.text(), change === 'version' ? /version/i : /previous frame or edit/);
      if (change === 'text') assert.equal(r.getByText('Example details').closest('label')!.querySelector('textarea')!.value, 'My own edited teaching');
      assert.equal(h.calls.some(c => c.operation === 'annotate' || c.operation === 'accept'), false);
    } finally { r.cleanup(); }
  }
});

test('long raw answers are shown in full and are never copied with silent 400-character truncation', async () => {
  const { rendered: r, calls } = await renderedWith();
  try {
    questionTransport(r, calls); await r.click(r.getByText('Load recorded questions'));
    await r.click(r.document.querySelector('input[aria-label="Select question visual-choice"]')!);
    const text = 'A'.repeat(450) + ' preserve this exact ending.';
    await setTextarea(r, r.getByText('Your guidance').closest('label')!.querySelector('textarea')!, text);
    await r.click(r.getByText('Use this answer')); assert.ok(r.text().includes(text));
    await r.click(r.getByText('Annotate source'));
    for (const field of Array.from(r.document.querySelectorAll<HTMLTextAreaElement>('textarea[maxlength="400"]'))) assert.equal(field.value, '');
    assert.equal((r.getByText('Save decision draft') as HTMLButtonElement).disabled, true);
  } finally { r.cleanup(); }
});


test('edited suggestion saves through ordinary annotate and answer link, verifies its frame, and never auto-admits', async () => {
  const h = await suggestionSetup(); const r = h.rendered;
  try {
    await h.start(); await h.finish(); await r.click(r.getByText('Use this suggestion in editable fields'));
    await setTextarea(r, r.getByText('Judgment').closest('label')!.querySelector('textarea')!, 'My reviewed reason, not an automatic rule.');
    await r.click(r.getByText('Save decision draft'));
    const saved = h.calls.filter(c => c.operation === 'annotate'); assert.equal(saved.length,1);
    assert.equal((saved[0].args.decision as any).chosen,SUGGESTION_FIELDS.chosen);
    assert.equal((saved[0].args.decision as any).why,'My reviewed reason, not an automatic rule.');
    assert.equal(h.calls.some(c=>c.operation==='accept'),false);
    assert.match(r.text(),/Saved teaching evidence matches the suggestion frame/);
    assert.match(r.text(),/model authorship is not durably recorded/);
  } finally { r.cleanup(); }
});

test('unavailable or malformed suggestion preserves the full answer and an existing manual draft', async () => {
  const h = await suggestionSetup(); const r = h.rendered;
  try {
    await setTextarea(r,r.getByText('Example details').closest('label')!.querySelector('textarea')!,'Keep my manual choice.');
    await h.start(); await h.finish({ok:false,reason:'unavailable'});
    assert.match(r.text(),/Your answer and manual draft are preserved/);
    assert.equal(r.getByText('Example details').closest('label')!.querySelector('textarea')!.value,'Keep my manual choice.');
    assert.match(r.text(),/Use the visual example to explain the comparison clearly/);
    assert.equal(r.queryByText('Use this suggestion in editable fields'),null);
    assert.equal(h.calls.some(c=>c.operation==='annotate'||c.operation==='accept'),false);
  } finally { r.cleanup(); }
});

async function directDemoSetup({loseSave=false,failLink=false}={}) {
 const h=await renderedWith({previewImage:VALID_FRAME}),r=h.rendered;
 Object.defineProperty(r.window,'crypto',{value:globalThis.crypto,configurable:true});Object.assign(r.window,{TextEncoder});
 await r.click(r.getByText('Annotate source'));await r.click(r.getByText('Preview this exact frame'));
 const raw='  Original trainer annotation: make an explanatory visual for this relationship.  ';
 await setTextarea(r,r.getByText('What should this demonstration teach?').closest('label')!.querySelector('textarea')!,raw);
 const requests:any[]=[];let saves=0,links=0;const prior=r.window.fetch;
 r.window.fetch=(async(url:string,init:RequestInit)=>{
  if(!String(url).includes('/teaching-suggestion?'))return prior(url,init);
  const b=JSON.parse(String(init.body));requests.push({body:b,key:(init.headers as Record<string,string>)['Idempotency-Key']});
  if(b.action==='save'){
   saves++;if(loseSave&&saves===1)throw Error('lost response');
   const {action,...expected}=b;const {expectedActiveVersionId,...annotation}=expected;
   return {ok:true,json:async()=>({ok:true,contractVersion:'training-demo-annotation.v1',annotationId:QUESTION,annotationDigest:'e'.repeat(64),annotation:{contractVersion:'training-demo-annotation.v1',...annotation,targetVersionId:expectedActiveVersionId}})};
  }
  if(b.action==='link'){
   links++;if(failLink&&links===1)return {ok:false,json:async()=>({ok:false})};
   return {ok:true,json:async()=>({ok:true,contractVersion:'training-demo-link.v1',annotationId:b.annotationId,annotationDigest:b.annotationDigest,recordId:b.recordId,recordDigest:b.expectedRecordDigest,linkReceiptId:QUESTION})};
  }
  const {mode,image,consent,...binding}=b;
  return {ok:true,json:async()=>({requestId:QUESTION,ok:true,contractVersion:'training-teaching-suggestion.v3',model:'claude-haiku-5-5',binding:{...binding,feedbackSha256:createHash('sha256').update(raw).digest('hex')},status:'suggested',fields:SUGGESTION_FIELDS,reason:'',sources:{chosen:'observed_frame',why:'trainer_preference',process:'transferable_guidance',desiredBehavior:'transferable_guidance'}})};
 }) as typeof r.window.fetch;
 const flush=async()=>{await r.act(async()=>{await new Promise(resolve=>setTimeout(resolve,15));});};
 const suggest=async()=>{await r.click(r.getByText(/Send this frame and my saved/).closest('label')!.querySelector('input')!);await r.click(r.getByText('Suggest teaching from this frame'));await flush();};
 return {...h,raw,requests,flush,suggest};
}
test('a direct demonstration preserves raw feedback before the model and links an ordinary evidence draft without admission',async()=>{
 const h=await directDemoSetup({loseSave:true,failLink:true}),r=h.rendered;
 try{
  assert.equal((r.getByText('Suggest teaching from this frame') as HTMLButtonElement).disabled,true);
  await r.click(r.getByText('Save demonstration annotation'));await h.flush();
  await r.click(r.getByText('Save demonstration annotation'));await h.flush();
  assert.equal(h.requests[0].key,h.requests[1].key,'uncertain save retries the same event');assert.equal(h.requests[0].body.rawAnnotation,h.raw);
  await h.suggest();const sent=h.requests.find(q=>q.body.mode==='demonstration').body;
  assert.equal(sent.annotationId,QUESTION);assert.equal(sent.feedback,undefined);assert.equal(sent.questionReceiptId,undefined);assert.equal(sent.image,VALID_FRAME);
  await r.click(r.getByText('Use this suggestion in editable fields'));await r.click(r.getByText('Save decision draft'));await h.flush();
  assert.equal(h.calls.filter(c=>c.operation==='annotate').length,1);assert.ok(r.queryByText('Retry demonstration link'));
  await r.click(r.getByText('Retry demonstration link'));await h.flush();
  assert.equal(h.calls.filter(c=>c.operation==='annotate').length,1);assert.equal(h.calls.some(c=>c.operation==='accept'),false);
  const links=h.requests.filter(q=>q.body.action==='link');assert.equal(links.length,2);assert.equal(links[0].key,links[1].key);
  assert.match(r.text(),/linked to your original private annotation/);
 }finally{r.cleanup();}
});
test('changing a saved demo annotation prevents suggestion until the new text is saved',async()=>{
 const h=await directDemoSetup(),r=h.rendered;
 try{
  await r.click(r.getByText('Save demonstration annotation'));await h.flush();
  await setTextarea(r,r.getByText('What should this demonstration teach?').closest('label')!.querySelector('textarea')!,'A changed preference');
  assert.equal((r.getByText('Suggest teaching from this frame') as HTMLButtonElement).disabled,true);
  assert.equal(h.requests.some(q=>q.body.mode==='demonstration'),false);
 }finally{r.cleanup();}
});

test('recording intake is capability gated; call2 retries reuse the exact excerpt and never admit a teaching',async()=>{
 const old=await renderedWith();try{await old.rendered.click(old.rendered.getByText('Annotate source'));assert.equal(old.rendered.queryByText('Find teaching in recording'),null);}finally{old.rendered.cleanup();}
 const h=harness({recording:true,previewImage:VALID_FRAME}),original=h.bridge.trainingLocal;
 const segments=[{index:0,startMs:0,endMs:5000,text:'Use one meaningful visual rather than lots of text.'}];
 h.bridge.trainingLocal=async(operation,args)=>operation==='recording'?{ok:true,manifest:{sourceId:SOURCE_ID,sourceSha256:SOURCE_DIGEST,targetVersionId:VERSION_A},segments,storyboard:[],manifestId:QUESTION,manifestDigest:DIGEST}:original(operation,args);
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft'},{bridge:h.bridge});
 Object.defineProperty(r.window,'crypto',{value:globalThis.crypto,configurable:true});Object.assign(r.window,{TextEncoder});
 const requests:any[]=[];let drafts=0;
 const prior=r.window.fetch;
 r.window.fetch=(async(url:string,init:RequestInit)=>{
  if(!String(url).includes('/teaching-suggestion?'))return prior(url,init);
  const b=JSON.parse(String(init.body));requests.push(b);
  if(b.mode==='recording-locate')return {ok:true,status:200,json:async()=>({ok:true,status:'located',excerptId:QUESTION,excerptDigest:DIGEST,excerpt:{sourceId:SOURCE_ID,sourceSha256:SOURCE_DIGEST,targetVersionId:VERSION_A,startIndex:0,endIndex:0,startMs:0,endMs:5000,text:segments[0].text,segments}})};
  drafts++;if(drafts===1)return {ok:false,status:503,json:async()=>({ok:false,reason:'teaching_suggestion_provider_unavailable'})};
  return {ok:true,status:200,json:async()=>({ok:true,contractVersion:'training-teaching-suggestion.v4',requestId:QUESTION,model:'claude-haiku-5-5',status:'suggested',fields:SUGGESTION_FIELDS,reason:'',frameIndex:1,
   suggestionId:QUESTION,suggestionDigest:DIGEST,sources:{chosen:'observed_frame',why:'inferred_from_recognized_narration',process:'transferable_guidance',desiredBehavior:'transferable_guidance'},
   binding:{sourceId:SOURCE_ID,sourceSha256:SOURCE_DIGEST,targetVersionId:VERSION_A,excerptId:QUESTION,excerptDigest:DIGEST,frames:b.frames.map(({timeMs,frameSha256}:any)=>({timeMs,frameSha256}))}})};
 }) as typeof r.window.fetch;
 const flush=async()=>r.act(async()=>{await new Promise(resolve=>setTimeout(resolve,25));});
 try {
  await r.click(r.getByText('Annotate source'));
  await r.click(r.getByText(/Recognize narration locally/).closest('label')!.querySelector('input')!);
  await r.click(r.getByText('Find teaching in recording'));await flush();
  assert.ok(r.queryByText('Request draft from this excerpt only'));assert.match(r.text(),/Use one meaningful visual/);
  await r.click(r.getByText('Request draft from this excerpt only'));await flush();
  assert.equal(requests.filter(b=>b.mode==='recording-locate').length,1);assert.equal(requests.filter(b=>b.mode==='recording-draft').length,2);
  assert.equal(r.document.querySelectorAll('figure').length,3);assert.match(r.text(),/Model choice/);
  assert.equal(h.calls.some(c=>c.operation==='annotate'||c.operation==='accept'),false);
  await r.click(r.getByText('Use recording suggestion in editable fields'));
  assert.equal(r.getByText('Example details').closest('label')!.querySelector('textarea')!.value,SUGGESTION_FIELDS.chosen);
 }finally{r.cleanup();}
});

for(const capability of ['web_reference_research','higgsfield_image_to_video'])test(`tool analysis keeps taste separate and queues one reviewed ${capability} proposal`,async()=>{
 const newTool=capability==='higgsfield_image_to_video';
 const h=harness({recording:true,previewImage:VALID_FRAME}),original=h.bridge.trainingLocal;
 const segments=[{index:0,startMs:0,endMs:5000,text:newTool?'I animate this relevant image into a short video using Higgsfield.':'I search for a relevant location image and check its original source.'}];
 h.bridge.trainingLocal=async(operation,args)=>operation==='recording'?{ok:true,manifest:{sourceId:SOURCE_ID,sourceSha256:SOURCE_DIGEST,targetVersionId:VERSION_A},segments,storyboard:[],manifestId:QUESTION,manifestDigest:DIGEST}:original(operation,args);
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft'},{bridge:h.bridge});
 Object.defineProperty(r.window,'crypto',{value:globalThis.crypto,configurable:true});Object.assign(r.window,{TextEncoder});
 const prior=r.window.fetch,requests:any[]=[];
 r.window.fetch=(async(url:string,init:RequestInit)=>{
  if(!String(url).includes('/teaching-suggestion?'))return prior(url,init);
  const b=JSON.parse(String(init.body));requests.push({url,b});
  if(b.mode==='recording-agent-locate')return {ok:true,status:200,json:async()=>({ok:true,status:'located',...(b.capability==='auto'?{capability}:{}),excerptId:QUESTION,excerptDigest:DIGEST,
   excerpt:{sourceId:SOURCE_ID,sourceSha256:SOURCE_DIGEST,targetVersionId:VERSION_A,startIndex:0,endIndex:0,startMs:0,endMs:5000,text:segments[0].text,segments}})};
  if(b.mode==='recording-agent-draft')return {ok:true,status:200,json:async()=>({ok:true,contractVersion:'training-recording-agent-suggestion.v1',requestId:QUESTION,
   model:'claude-haiku-5-5',status:'suggested',capability,frameIndex:1,reason:'',limitations:['Image generation is unverified.'],
   suggestionId:QUESTION,suggestionDigest:DIGEST,proposedChange:'Assess reference relevance and use existing research when needed.',application:'not_applied',methodSelection:newTool?'agent_change_required':'pending_existing_binder',
   binding:{sourceId:SOURCE_ID,sourceSha256:SOURCE_DIGEST,targetVersionId:VERSION_A,excerptId:QUESTION,excerptDigest:DIGEST,frames:b.frames.map(({timeMs,frameSha256}:any)=>({timeMs,frameSha256}))}})};
  if(String(url).includes('operation=method-draft'))return {ok:true,status:200,json:async()=>({ok:true,method:{id:RECORD,slug:'generic-method',name:'Generic method',content:'Assess need, then research if needed.',contentDigest:DIGEST,status:'active',scope:'universal',model:'claude-haiku-5-5'}})};
  assert.ok(String(url).includes('operation=agent-change'));
  return {ok:true,status:200,json:async()=>({ok:true,requestId:QUESTION,status:'pending',application:'edit_queued',sourceLinkRecorded:true})};
 }) as typeof r.window.fetch;
 try{
  await r.click(r.getByText('Annotate source'));
  assert.equal((r.getByText('Suggest tool and method update') as HTMLButtonElement).disabled,true);
  await r.click(r.getByText(/Recognize narration locally/).closest('label')!.querySelector('input')!);
  assert.equal((r.getByText('Suggest tool and method update') as HTMLButtonElement).disabled,true,'taste consent cannot authorize tool analysis');
  await r.click(r.getByText(/Separately analyze tool use/).closest('label')!.querySelector('input')!);
  await r.click(r.getByText('Suggest tool and method update'));await r.act(async()=>{await new Promise(resolve=>setTimeout(resolve,25));});
  assert.match(r.text(),/Proposed agent update — not applied/);assert.equal(requests.length,2);
  assert.equal(h.calls.some(c=>['annotate','accept'].includes(c.operation)),false);
  assert.equal((r.getByText('Request this agent update') as HTMLButtonElement).disabled,true);
  assert.equal(requests[0].b.capability,'auto');assert.equal(requests[1].b.capability,capability);
  if(!newTool)await r.click(r.getByText('Draft baseline operating method'));
  else assert.equal(r.queryByText('Draft baseline operating method'),null,'adding a new tool does not replace VEED with a new baseline method');
  await r.click(r.getByText(/Request this capability/).closest('label')!.querySelector('input')!);
  await r.click(r.getByText('Request this agent update'));
  assert.equal(requests.length,newTool?3:4);assert.deepEqual(requests.at(-1).b,{suggestionId:QUESTION,suggestionDigest:DIGEST,expectedActiveVersionId:VERSION_A,consent:true,methodId:newTool?null:RECORD,methodDigest:newTool?null:DIGEST});
  assert.match(r.text(),/agent update is not yet verified/);assert.equal(r.queryByText('Request this agent update'),null);
 }finally{r.cleanup();}
});


for(const [status,reason,message] of [
 [401,'teaching_suggestion_provider_auth',/provider rejected its credentials/],
 [409,'agent_active_version_changed',/active agent version could not be verified/],
 [503,'teaching_suggestion_provider_timeout',/drafting request timed out/],
] as const)test(`automatic tool discovery preserves its typed ${status} failure and request reference`,async()=>{
 const h=harness({recording:true,previewImage:VALID_FRAME}),original=h.bridge.trainingLocal;
 const segments=[{index:0,startMs:0,endMs:5000,text:'Turn this image into video using Higgsfield.'}];
 h.bridge.trainingLocal=async(operation,args)=>operation==='recording'?{ok:true,manifest:{sourceId:SOURCE_ID,sourceSha256:SOURCE_DIGEST,targetVersionId:VERSION_A},segments,storyboard:[],manifestId:QUESTION,manifestDigest:DIGEST}:original(operation,args);
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft'},{bridge:h.bridge});
 Object.defineProperty(r.window,'crypto',{value:globalThis.crypto,configurable:true});Object.assign(r.window,{TextEncoder});
 const prior=r.window.fetch;let requests=0;
 r.window.fetch=(async(url:string,init:RequestInit)=>{
  if(!String(url).includes('/teaching-suggestion?'))return prior(url,init);
  requests++;assert.equal(JSON.parse(String(init.body)).mode,'recording-agent-locate');
  return {ok:false,status,json:async()=>({ok:false,reason,requestId:QUESTION})};
 }) as typeof fetch;
 try{
  await r.click(r.getByText('Annotate source'));
  await r.click(r.getByText(/Separately analyze tool use/).closest('label')!.querySelector('input')!);
  await r.click(r.getByText('Suggest tool and method update'));
  await r.act(async()=>{await new Promise(resolve=>setTimeout(resolve,25));});
  assert.match(r.text(),message);assert.ok(r.text().includes(`reference ${QUESTION}`));
  assert.doesNotMatch(r.text(),/demonstrated tool could not be identified/);
  assert.equal(requests,1);assert.equal(r.queryByText('Request this agent update'),null);
  assert.equal(h.calls.some(c=>['annotate','accept'].includes(c.operation)),false);
 }finally{r.cleanup();}
});

test('server image status is record-bound and never accepts malformed storage metadata',()=>{
 const stored={storageId:TOKEN,recordId:RECORD,recordDigest:DIGEST,evidenceId:SOURCE_ID,sha256:SOURCE_DIGEST,sizeBytes:68,width:1,height:1,
  consentReceiptDigest:'c'.repeat(64),retentionUntil:'2026-12-01T00:00:00Z',storedAt:'2026-10-28T00:00:00Z',uploadExpiresAt:null,withdrawnAt:null,deletedAt:null};
 assert.equal(isTrainingEvidenceStorage(stored,RECORD,DIGEST),true);
 for(const patch of [{recordId:TOKEN},{recordDigest:SOURCE_DIGEST},{sizeBytes:8388609},{width:0},{retentionUntil:'invalid'},
  {consentReceiptDigest:null},{uploadExpiresAt:'invalid'},{deletedAt:'2026-10-28T01:00:00Z'}])
  assert.equal(isTrainingEvidenceStorage({...stored,...patch},RECORD,DIGEST),false,JSON.stringify(patch));
 assert.equal(isTrainingEvidenceStorage({...stored,withdrawnAt:'2026-10-28T01:00:00Z'},RECORD,DIGEST),true);
});

test('server image custody uses an explicit separate consent and shows withdrawal pending without deleting the teaching',async()=>{
 const h=harness({state:'accepted'}),base=h.bridge.trainingLocal;
 Object.assign(h.bridge,{trainingEvidenceStorageContractVersion:'1'});
 let storage:any={storageId:TOKEN,recordId:RECORD,recordDigest:DIGEST,evidenceId:SOURCE_ID,sha256:SOURCE_DIGEST,sizeBytes:68,width:1,height:1,
  consentReceiptDigest:'c'.repeat(64),retentionUntil:'2026-12-01T00:00:00Z',storedAt:'2026-10-28T00:00:00Z',uploadExpiresAt:'2026-10-28T02:00:00Z',withdrawnAt:null,deletedAt:null};
 h.bridge.trainingLocal=async(operation,args)=>{
  if(operation!=='serverStorage')return base(operation,args);
  h.calls.push({operation,args:(args||{}) as Record<string,unknown>});
  if((args as any).action==='withdraw')storage={...storage,withdrawnAt:'2026-10-28T01:00:00Z'};
  return {ok:true,storage,cleanup:storage.withdrawnAt?'pending':undefined};
 };
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft'},{bridge:h.bridge});
 try {
  await r.click(r.getByText('Manage teaching'));
  const save=r.getByText('Save teaching image to Tukido') as HTMLButtonElement;assert.equal(save.disabled,true);
  await r.click(r.getByText('Store this teaching image privately for my own future runs on other devices.').closest('label')!.querySelector('input')!);
  await r.click(save);
  const saved=h.calls.find(c=>c.operation==='serverStorage');assert.equal(saved?.args.action,'store');assert.equal(saved?.args.consent,true);
  assert.match(r.text(),/not released to customers/);
  await r.click(r.getByText('Stop server access and remove this server copy. Keep the original teaching and local source.').closest('label')!.querySelector('input')!);
  await r.click(r.getByText('Remove server copy'));
  assert.match(r.text(),/Deletion is pending/);assert.equal(h.calls.some(c=>c.operation==='revoke'),false);
 }finally{r.cleanup();}
});


test('a newly created agent can explicitly open private chat without adding a source or calling analysis',async()=>{
 const h=harness({successorParentSessionId:null}),base=h.bridge.trainingLocal;
 h.bridge.trainingLocal=async(operation,args)=>{
  const value=await base(operation,args);
  if(operation==='home')value.home.recentSessions=[];
  return value;
 };
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft'},{bridge:h.bridge});
 try{
  assert.equal(h.calls.some(c=>c.operation==='create'),false);
  await r.click(r.getByText('Start private training'));
  assert.equal(h.calls.filter(c=>c.operation==='create').length,1);
  assert.equal(r.document.querySelectorAll('#training-chat-message').length,1);
  assert.equal(h.calls.some(c=>['select','preview','recording','annotate','accept','delivery'].includes(c.operation)),false);
 }finally{r.cleanup();}
});
test('the existing Training controller sends the exact reviewed public preparation into test creation',async()=>{
 const h=harness(),requests:any[]=[],H='a'.repeat(64),publicH='b'.repeat(64),preparation='c'.repeat(64);
 const changes={ok:true,contractVersion:'guided-training-changes.v1',binding:{sessionId:SESSION,agentFamilyId:RECORD,workflowVersionId:VERSION_A,snapshotDigest:H},
  policy:{policyId:null,policyDigest:null,revision:0,enabled:false},feedback:[],records:[],test:{status:'not_run',scope:null,snapshotDigest:null,runId:null,qualityScore:null,gaps:[],canTest:true},
  publication:{canPrepare:true,canPublish:false,reason:null,servedSnapshotDigest:null}};
 const preview={ok:true,contractVersion:'training-publication-preview.v1',publicationPreparationId:QUESTION,preparationDigest:preparation,sessionId:SESSION,workflowVersionId:VERSION_A,
  candidateSnapshotDigest:H,snapshotDigest:publicH,definition:{name:'Video craft',description:'A playable video.'},records:[],publicationDelta:{publishedSnapshotDigest:H,definitionChanged:false,changes:[{recordId:RECORD,change:'removed'}]},
  qualifyingTestRequestId:null,qualifyingRunId:null,qualifyingSnapshotDigest:null,canPublish:false,reason:'publication_test_required'};
 const fetcher=(async(url:any,init:any={})=>{
  const path=String(url),body=init.body?JSON.parse(init.body):null;if(init.method==='POST')requests.push({path,body});
  const result=path.includes('operation=publication/prepare')?preview:path.includes('operation=tests/prepare')?
   {ok:true,testPreparationId:SOURCE_ID,preparationDigest:preparation,sessionId:SESSION,workflowVersionId:VERSION_A,snapshotDigest:publicH,scope:'public_projection'}:
   path.includes('/changes?')?changes:{ok:true,contractVersion:'training-chat.v1',canSend:false,turns:[],totalTurns:0};
  return {ok:true,json:async()=>result};
 }) as typeof globalThis.fetch;
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft'},{bridge:h.bridge,fetch:fetcher});
 try{
  const review=r.getByText('Review public version');assert.equal(review.closest('#public-version')?.id,'public-version');
  assert.equal(review.closest('[hidden]'),null,'public review is reachable with no pending lesson or local source');
  assert.equal(requests.length,0,'viewing Coach does not prepare or publish anything');
  await r.click(review);const prepare=r.getByText('Prepare exact public preview');
  assert.equal(prepare.closest('[hidden]'),null,'public review dialog is visible from the Marketplace section');
  assert.equal(requests.length,0,'opening public review does not prepare or publish anything');
  await r.click(prepare);
  assert.match(r.text(),/0 added · 1 removed/);await r.click(r.getByText('Test this public version'));
  assert.deepEqual(JSON.parse(JSON.stringify(requests.at(-1).body)),{expectedActiveVersionId:VERSION_A,expectedSnapshotDigest:H,scope:'public_projection',publicationPreparationId:QUESTION,preparationDigest:preparation});
  assert.equal(r.calls.push.length,0,'public preparation stays on Training');
  assert.equal(h.calls.some(c=>['accept','delivery'].includes(c.operation)),false);
 }finally{r.cleanup();}
});
test('owner workspace keeps chat visible beside teaching actions and preserves source consents',async()=>{
 const h=await renderedWith(),r=h.rendered;
 r.window.Element.prototype.scrollIntoView=()=>{};
 const visible=(el:Element)=>!el.closest('[hidden]');
 r.window.requestAnimationFrame=callback=>r.window.setTimeout(()=>callback(0),0);
 try{
  for(const label of ['◉ Record','↑ Upload','Show it'])assert.equal(visible(r.getByText(label)),true);
  assert.ok(r.document.querySelector('[aria-label="Choose a training source"]'));assert.equal(r.queryByText('3 ways to train'),null);assert.equal(r.queryByText('Multimodal Training'),null);
  assert.equal(visible(r.getByText('Manage marketplace listing and visibility')),false);
  assert.equal(visible(r.getByText('Load recorded questions')),false);
  assert.equal(visible(r.getByText('Add training source')),false);
  const chat=r.document.getElementById('training-companion')!;
  assert.equal(chat.hidden,false);assert.equal(r.document.querySelectorAll('#training-chat-message').length,1);
  const toggle=r.document.getElementById('training-chat-toggle')!;await r.click(toggle);
  assert.equal(chat.hidden,false);assert.equal(toggle.getAttribute('aria-expanded'),'true');
  assert.equal(r.document.querySelector('[aria-label="Close chat"]'),null,'persistent rail has no competing close state');
  await r.click(r.getByText('↑ Upload'));
  const dialog=r.document.querySelector('[role="dialog"][aria-label="Upload and annotate Video/Image"]')!;assert.ok(dialog);
  assert.equal((dialog.querySelector('input') as HTMLInputElement).checked,false);
  assert.equal((r.getByText('Choose file & find learnings') as HTMLButtonElement).disabled,true,'source attestation remains explicit');
  await r.click(dialog.querySelector('[aria-label="Close"]')!);
  await r.click(r.getByText('Questions & history'));
  await r.click(r.getByText('Questions from your agent →'));
  assert.equal(visible(r.getByText('Load recorded questions')),true);
  await r.click(r.getByText('Sharing & settings'));
  assert.equal(visible(r.getByText('Manage marketplace listing and visibility')),true);
  assert.equal(h.calls.some(c=>['select','recording','annotate','accept','delivery'].includes(c.operation)),false);
 }finally{r.cleanup();}
});

test('choosing a source from history returns to teaching without changing the saved source or granting consent',async()=>{
 const h=await renderedWith(),r=h.rendered;
 try{
  await r.click(r.getByText('Questions & history'));
  await r.click(r.getByText('Annotate source'));
  assert.equal(r.document.getElementById('recording-analysis')!.closest('[hidden]'),null);
  const wording=r.getByText('Advanced manual teaching').closest('details')!;assert.equal(wording.open,false,'empty structured wording is not imposed on the normal annotation path');
  assert.equal(r.queryByText('Manage marketplace listing and visibility'),null);assert.equal(r.document.querySelector('#training-companion'),null);
  assert.equal(h.calls.some(c=>['annotate','accept','recording'].includes(c.operation)),false);
 }finally{r.cleanup();}
});

test('ineffective training stays visible on the starting view and its full warning is open',async()=>{
 const h=await renderedWith({state:'accepted',managerCoverage:coverage({readiness:'agent_update_required',reason:'manager_quality_coverage_unclassified_training',classified:false,coveredPairs:[],uncoveredPairs:[planningPair]})}),r=h.rendered;
 try{
  const notice=r.document.querySelector('[aria-label="Your input needed"]')!;
  assert.ok(notice);assert.equal(notice.closest('[hidden]'),null);
  const warning=r.getByText('Agent update required before this evidence can guide runs');
  assert.equal(warning.closest('[hidden]'),null);
  assert.equal(warning.closest('details')!.open,false);
  r.window.requestAnimationFrame=callback=>r.window.setTimeout(()=>callback(0),0);r.window.Element.prototype.scrollIntoView=()=>{};
  await r.click(r.getByText('Check setup →'));
  await r.act(()=>new Promise(resolve=>setTimeout(resolve,20)));
  assert.equal(warning.closest('details')!.open,true);
  assert.equal(h.calls.some(c=>['annotate','accept','delivery'].includes(c.operation)),false);
 }finally{r.cleanup();}
});

test('earlier learning versions are read-only and never replace the active editing session',async()=>{
 const h=harness(),original=h.bridge.trainingLocal,oldSession='99999999-9999-4999-8999-999999999999';let withdrawn=false;
 h.bridge.trainingLocal=async(operation,args)=>{
  const v=await original(operation,args);
  if(operation==='home')v.home.recentSessions.push({sessionId:oldSession,sourceMode:'raw_input',terminal:true,agent:{baseVersionId:VERSION_B}});
  if(operation==='scope'&&args.sessionId===oldSession)v.scope.session={sessionId:oldSession,baseVersionId:VERSION_B,terminal:true};
  if(operation==='list'&&args.sessionId===oldSession&&withdrawn)v.sources[0].decisions[0].state='revoked';
  return v;
 };
 const changes={ok:true,contractVersion:'guided-training-changes.v1',binding:{sessionId:SESSION,agentFamilyId:RECORD,workflowVersionId:VERSION_A,snapshotDigest:DIGEST},policy:{policyId:null,policyDigest:null,revision:0,enabled:false},feedback:[],records:[],test:{status:'not_run',scope:null,snapshotDigest:null,runId:null,qualityScore:null,gaps:[],canTest:false},publication:{canPublish:false,reason:null,servedSnapshotDigest:null}};
 const requests:any[]=[],r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft'},{bridge:h.bridge,fetch:(async(url:any,init:any={})=>{requests.push({url,init});return {ok:true,json:async()=>String(url).includes('/changes?')?changes:{ok:true,contractVersion:'training-chat.v1',canSend:false,turns:[],totalTurns:0}};}) as typeof fetch});
 try{
  const initial=h.calls.length;await r.click(r.getByText('Earlier 1'));
  const prior=r.document.querySelector('[aria-label="Earlier training"]')!;assert.ok(prior);assert.match(prior.textContent||'',/read-only/);
  assert.equal(prior.querySelectorAll('input,textarea').length,0);
  assert.equal(prior.querySelectorAll('button:not([aria-current])').length,1,'only the other version navigation is available');
  assert.deepEqual(h.calls.slice(initial).map(c=>c.operation),['scope','list']);
  assert.equal(requests.some(c=>c.init.method==='POST'),false);
  withdrawn=true;await r.click(r.getByText('Earlier 1'));
  const redacted=r.document.querySelector('[aria-label="Earlier training"]')!;assert.match(redacted.textContent||'',/no longer available/);assert.doesNotMatch(redacted.textContent||'',/overlay the route|Chosen: a real map/);
  await r.click(r.getByText('Current'));assert.equal(r.document.querySelector('[aria-label="Earlier training"]'),null);
  assert.ok(r.document.querySelector('[aria-label="Your private training update"]'));
  assert.ok(requests.filter(c=>String(c.url).includes('/changes?')).every(c=>String(c.url).includes(SESSION)));
 }finally{r.cleanup();}
});


test('direct upload opens the full-page annotation route after source consent, without analysis',async()=>{
 const h=await renderedWith(),r=h.rendered;
 try{
  await chooseDirectUpload(r);
  assert.ok(r.document.querySelector('#recording-analysis'));
  assert.ok(r.document.querySelector('#recording-analysis')!.closest('details'),'manual fields are tucked into More options');
  assert.ok(r.document.querySelector('[aria-label="Teach from an image"]'));
  assert.equal(h.calls.filter(c=>c.operation==='select').length,1);
  assert.deepEqual(JSON.parse(JSON.stringify(h.calls.filter(c=>c.operation==='preview').map(c=>c.args))),[{token:TOKEN,timeMs:0}]);
  assert.equal(h.calls.some(c=>['recording','annotate','accept'].includes(c.operation)),false);assert.equal(r.calls.push.at(-1),`/training/video-craft/annotate/${SOURCE_ID}?sessionId=${SESSION}`);
  assert.equal(r.document.querySelector('[alt="Your training example"]')?.getAttribute('src'),PNG);
 }finally{r.cleanup();}
});


test('an upload identity mismatch preserves the source error and never opens another source',async()=>{
 const h=harness(),original=h.bridge.trainingLocal;
 h.bridge.trainingLocal=async(op,args)=>op==='select'?{ok:true,sourceId:RECORD,token:TOKEN}:original(op,args);
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft'},{bridge:h.bridge});
 try{
  await chooseDirectUpload(r);
  assert.match(r.text(),/source is saved but could not be opened/);assert.equal(r.document.querySelector('#recording-analysis'),null);
  assert.equal(h.calls.some(c=>['preview','recording','annotate','accept'].includes(c.operation)),false);
 }finally{r.cleanup();}
});

test('adopted examples use the already-preserved predecessor only by exact digest and open read-only',async()=>{
 for(const scenario of ['match','digest','withdrawn','frame_unavailable']){
  const matches=scenario!=='digest';
  const h=harness({currentVersion:VERSION_B,includeCurrentSession:true,state:'accepted'}),original=h.bridge.trainingLocal;
  h.bridge.trainingLocal=async(op,args)=>{const v=await original(op,args);if(op==='decisionPreview'){if(scenario==='frame_unavailable')return {ok:false,reason:'training_source_mutated'};v.image=VALID_FRAME;}return v;};
  const changes={ok:true,contractVersion:'guided-training-changes.v1',binding:{sessionId:NEW_SESSION,agentFamilyId:RECORD,workflowVersionId:VERSION_B,snapshotDigest:DIGEST},policy:{policyId:null,policyDigest:null,revision:0,enabled:false},feedback:[],
   records:[{recordId:RECORD,recordDigest:matches?DIGEST:'f'.repeat(64),summary:'Use a meaningful visual.',state:'human_accepted',included:true,admissionOrigin:'human_decision',category:'taste',sourceKind:'legacy_evidence',policyReceiptId:null,policyReceiptDigest:null,sourceEventId:null,sourceEventDigest:null,model:null}],
   test:{status:'not_run',scope:null,snapshotDigest:null,runId:null,qualityScore:null,gaps:[],canTest:false},publication:{canPublish:false,reason:null,servedSnapshotDigest:null}};
  if(scenario==='withdrawn')Object.assign(changes.records[0],{summary:null,state:'unavailable',included:false});
  const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft'},{bridge:h.bridge,fetch:(async(url:any)=>({ok:true,json:async()=>String(url).includes('/changes?')?changes:{ok:true,contractVersion:'training-chat.v1',canSend:false,turns:[],totalTurns:0}})) as typeof fetch});
  try{
   if(scenario==='withdrawn'){assert.equal((r.getByText('Review original example') as HTMLButtonElement).disabled,true);assert.equal(h.calls.some(c=>c.operation==='decisionPreview'),false);continue;}
   await r.click(r.getByText('Review original example'));
   const review=r.document.querySelector('[aria-labelledby="decision-review-heading"]');
   if(matches){
    assert.ok(review);assert.match(review.textContent||'',/Original example · read-only/);if(scenario==='frame_unavailable'){assert.equal(review.querySelector('img'),null);assert.match(review.textContent||'',/Saved frame unavailable/);}else assert.equal(review.querySelector('img')?.getAttribute('src'),VALID_FRAME);
    assert.deepEqual(Array.from(review.querySelectorAll('button')).map(b=>b.textContent),['Close evidence review']);
    assert.equal(h.calls.filter(c=>c.operation==='decisionPreview').length,1);
   }else{assert.equal(review,null);assert.match(r.text(),/training source review unavailable/);assert.equal(h.calls.some(c=>c.operation==='decisionPreview'),false);}
   assert.equal(h.calls.some(c=>['accept','delivery','recording','annotate','serverStorage'].includes(c.operation)),false);
   assert.ok(r.document.querySelector('[aria-label="Your private training update"]'));
   if(scenario==='match'){Object.assign(changes.records[0],{summary:null,state:'unavailable',included:false});await r.click(r.getByText('Remove from this candidate'));assert.equal(r.document.querySelector('[aria-labelledby="decision-review-heading"]'),null,'a fresh null summary hides an already-open predecessor view');}
  }finally{r.cleanup();}
 }
});


async function chooseDirectUpload(r:Rendered){
 await r.click(r.getByText('↑ Upload'));
 const dialog=r.document.querySelector('[role="dialog"][aria-label="Upload and annotate Video/Image"]')!;
 await r.click(dialog.querySelector('input[type=checkbox]')!);await r.click(r.getByText('Open as reference'));
}
test('Upload opens and registers a source while saved examples are still loading', async () => {
  const history = Promise.withResolvers<void>();
  let holdHistory = true;
  const { rendered, calls } = await renderedWith({
    beforeList: async () => {
      if (!holdHistory) return;
      holdHistory = false;
      await history.promise;
    },
  });
  try {
    assert.equal(calls.some(call => call.operation === 'list'), true);
    assert.equal(calls.some(call => call.operation === 'scope'), false);
    await chooseDirectUpload(rendered);
    assert.equal(calls.filter(call => call.operation === 'select').length, 1);
    assert.ok(rendered.document.querySelector('#recording-analysis'));
    await rendered.act(async () => { history.resolve(); });
    assert.ok(rendered.document.querySelector('#recording-analysis'));
  } finally {
    history.resolve();
    rendered.cleanup();
  }
});
test('cancelling direct upload stays in Training and never previews or calls analysis',async()=>{
 const h=harness(),original=h.bridge.trainingLocal;
 h.bridge.trainingLocal=async(op,args)=>op==='select'?{ok:false,reason:'selection_cancelled'}:original(op,args);
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft'},{bridge:h.bridge});
 try{await chooseDirectUpload(r);assert.equal(r.calls.push.length,0);assert.equal(r.document.querySelector('#recording-analysis'),null);assert.equal(h.calls.some(c=>['preview','recording','annotate','accept'].includes(c.operation)),false);assert.doesNotMatch(r.text(),/selection cancelled/);}finally{r.cleanup();}
});



test('cancelled or rejected upload preserves a retained draft after only upload replacement consent',async()=>{
 for(const reason of ['selection_cancelled','training_source_unavailable']){
  const h=harness(),original=h.bridge.trainingLocal;
  h.bridge.trainingLocal=async(op,args)=>op==='select'?{ok:false,reason}:original(op,args);
  const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft'},{bridge:h.bridge});
  try{
   await r.click(r.getByText('Annotate source'));await fillManualTeaching(r);
   const annotation=r.getByText('What should this demonstration teach?').closest('label')!.querySelector('textarea')!;
   await setTextarea(r,annotation,'Keep this unfinished annotation.');
   // Retained controller state is not an explicit Leave-without-saving decision.
   await r.rerender({slug:'video-craft'});await r.click(r.getByText('↑ Upload'));
   const dialog=r.document.querySelector('[role="dialog"][aria-label="Upload and annotate Video/Image"]')!;
   for(const checkbox of Array.from(dialog.querySelectorAll('input[type=checkbox]')))await r.click(checkbox);
   await r.click(r.getByText('Open as reference'));
   await r.click(r.getByText('Annotate source'));assert.equal((r.getByText('What should this demonstration teach?').closest('label')!.querySelector('textarea') as HTMLTextAreaElement).value,'Keep this unfinished annotation.');
   assert.equal((r.getByText('Example details').closest('label')!.querySelector('textarea') as HTMLTextAreaElement).value,'Spatial illustration');
   assert.ok(r.calls.push.at(-1)?.includes('/annotate/'));assert.equal(h.calls.filter(c=>c.operation==='preview').length,1,'reopening the same unmodified frame does not replace the draft');
  }finally{r.cleanup();}
 }
});


test('a confirmed source replacement clears its old draft but preserves the recorded question answer',async()=>{
 const h=await renderedWith(),r=h.rendered;
 try{
  const requests=questionTransport(r,h.calls);await prepareAnswer(r);
  await r.click(r.getByText('Annotate source'));await fillManualTeaching(r);
  await r.click(r.getByText('← Train'));await r.click(r.document.querySelector('button.btn-danger')!);await r.click(r.getByText('↑ Upload'));
  const dialog=r.document.querySelector('[role="dialog"][aria-label="Upload and annotate Video/Image"]')!;
  for(const checkbox of Array.from(dialog.querySelectorAll('input[type=checkbox]')))await r.click(checkbox);
  await r.click(r.getByText('Choose video or image'));
  assert.equal((r.getByText('Example details').closest('label')!.querySelector('textarea') as HTMLTextAreaElement).value,'');
  assert.match(r.text(),/Use the visual example to explain the comparison clearly/);
  await fillManualTeaching(r);await r.click(r.getByText('Save decision draft'));
  assert.equal(requests.find(x=>x.body)?.body?.rawAnswer,'Use the visual example to explain the comparison clearly.');
  assert.equal(h.calls.some(c=>c.operation==='accept'),false);
 }finally{r.cleanup();}
});


const noEarlierTraining={contractVersion:'manager-training-successor-adoption-preview.v1',sourceWorkflowVersionId:null,targetWorkflowVersionId:VERSION_A,
 eligibleRecordCount:0,alreadyAdoptedRecordCount:0,newlyAdoptableRecordCount:0,eligibleRouteCount:0,readiness:'not_compatible',reason:'training_successor_no_eligible_records'};

test('same-page pending test shows progress, skips duplicate reads and reuses its held preparation',async()=>{
 const h=harness({successorAdoption:noEarlierTraining}),posts:any[]=[],changes={ok:true,contractVersion:'guided-training-changes.v1',binding:{sessionId:SESSION,agentFamilyId:RECORD,workflowVersionId:VERSION_A,snapshotDigest:DIGEST},policy:{policyId:null,policyDigest:null,revision:0,enabled:false},feedback:[],records:[],test:{status:'not_run',scope:null,snapshotDigest:null,runId:null,qualityScore:null,gaps:[],canTest:true},activation:{canActivate:false,reason:null,servedSnapshotDigest:null,withdrawnSinceTest:0,testRequestId:null,serving:{mode:'legacy_accepted',candidateDiffers:true}},publication:{canPublish:false,reason:null,servedSnapshotDigest:null}};
 const preparation=Promise.withResolvers<void>();let reads=0;
 const runContext={slug:'video-craft',isActive:true,statusUnavailable:false,revisePending:false,workflowVersionId:VERSION_A,inFlight:null};
 const verifiedRead=Promise.withResolvers<void>();
 let holdNextRead=false;
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',runContext},{bridge:h.bridge,fetch:(async(url:any,init:any={})=>{
  if(init.method==='POST'){
   posts.push(JSON.parse(init.body));
   if(posts.length===1)await preparation.promise;
   return {ok:true,json:async()=>({ok:true,testPreparationId:SOURCE_ID,preparationDigest:DIGEST,sessionId:SESSION,workflowVersionId:VERSION_A,snapshotDigest:DIGEST,scope:'private_candidate'})};
  }
  if(String(url).includes('/changes?')){
   reads++;
   if(holdNextRead){holdNextRead=false;await verifiedRead.promise;}
  }
  return {ok:true,json:async()=>String(url).includes('/changes?')?changes:{ok:true,contractVersion:'training-chat.v1',canSend:false,turns:[],totalTurns:0}};
 }) as typeof fetch});
 try{
  await r.click(r.getByText('Open Apply & Test'));
  assert.equal(r.getByText('Run a sample, then apply').closest('[hidden]'),null,'a reopened workspace can reach the included update');
  assert.equal(posts.length,0,'opening Apply & Test is navigation only');
  const readsBeforeClick=reads;
  holdNextRead=true;
  await r.click(r.getByText('Run a sample, then apply'));
  assert.equal(posts.length,0,'no preparation writes until the current candidate is confirmed');
  assert.equal(h.calls.filter(c=>c.operation==='home').length,2,'the native read starts while the candidate refresh is pending');
  await r.act(async()=>{verifiedRead.resolve();});
  assert.equal(posts.length,1);assert.equal(r.calls.push.length,0);
  assert.match(r.document.querySelector('[aria-label="Test this update"] [role="status"]')?.textContent||'',/Preparing your test/);
  assert.equal(r.document.querySelector('[role=dialog]'),null);
  await r.act(async()=>{preparation.resolve();});
  const close=r.document.querySelector('[role=dialog] [aria-label=Close]');assert.ok(close);await r.click(close);
  assert.equal(reads-readsBeforeClick,1,'one current snapshot read when carry-forward needs no writes');
  await r.click(r.getByText('Run a sample, then apply'));assert.equal(posts.length,1,'held preparation is reused');
  assert.equal(h.calls.filter(c=>c.operation==='home').length,2,'the held preparation needs no new continuity read');
  await r.click(r.document.querySelector('[role=dialog] [aria-label=Close]')!);
  Object.assign(changes.test,{status:'failed',scope:'private_candidate',snapshotDigest:DIGEST,requestId:RECORD});
  await r.click(r.getByText('Run a sample, then apply'));assert.equal(posts.length,2,'a failed spent preparation permits a fresh test');
  await r.click(r.document.querySelector('[role=dialog] [aria-label=Close]')!);
  Object.assign(changes.test,{status:'running'});
  await r.click(r.getByText('Run a sample, then apply'));assert.equal(posts.length,2,'running test never prepares again');assert.equal((r.getByText('Run a sample, then apply') as HTMLButtonElement).disabled,true);
  assert.equal(r.calls.backend.some(c=>c.path==='/api/v2/me/run-requests'),false);
 }finally{verifiedRead.resolve();preparation.resolve();r.cleanup();}
});

test('a new Training test carries compatible taste before freezing its fresh snapshot',async()=>{
 const proof={contractVersion:'manager-training-successor-adoption-preview.v1',sourceWorkflowVersionId:VERSION_B,targetWorkflowVersionId:VERSION_A,
  eligibleRecordCount:1,alreadyAdoptedRecordCount:0,newlyAdoptableRecordCount:1,eligibleRouteCount:1,readiness:'adoption_available',reason:null};
 const h=harness({successorAdoption:proof}),events:string[]=[],nextDigest='c'.repeat(64);
 const changes={ok:true,contractVersion:'guided-training-changes.v1',binding:{sessionId:SESSION,agentFamilyId:RECORD,workflowVersionId:VERSION_A,snapshotDigest:DIGEST},
  policy:{policyId:null,policyDigest:null,revision:0,enabled:false},feedback:[],records:[],test:{status:'not_run',scope:null,snapshotDigest:null,runId:null,qualityScore:null,gaps:[],canTest:true},
  activation:{canActivate:false,reason:null,servedSnapshotDigest:null,withdrawnSinceTest:0,testRequestId:null,serving:{mode:'legacy_accepted',candidateDiffers:true}},publication:{canPublish:false,reason:null,servedSnapshotDigest:null}};
 const runContext={slug:'video-craft',isActive:true,statusUnavailable:false,revisePending:false,workflowVersionId:VERSION_A,inFlight:null};
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',runContext},{bridge:h.bridge,
  backend:(path:string)=>{if(!path.endsWith('/adopt-successor'))return {ok:true};events.push('carry');changes.binding.snapshotDigest=nextDigest;
   Object.assign(proof,{readiness:'already_adopted',alreadyAdoptedRecordCount:1,newlyAdoptableRecordCount:0});
   return {ok:true,contractVersion:'manager-training-successor-adoption.v1',created:true,agentSlug:'video-craft',sourceWorkflowVersionId:VERSION_B,targetWorkflowVersionId:VERSION_A,
    adoptedRecordCount:1,adoptionReceiptIds:[SOURCE_ID],eligibleRouteCount:1,adoptionSetDigest:DIGEST,managerTrainingRequirements:requirements(VERSION_A)};},
  fetch:(async(url:any,init:any={})=>{
   if(init.method==='POST'){const body=JSON.parse(init.body);events.push('prepare');assert.equal(body.expectedSnapshotDigest,nextDigest);
    return {ok:true,json:async()=>({ok:true,testPreparationId:SOURCE_ID,preparationDigest:DIGEST,sessionId:SESSION,workflowVersionId:VERSION_A,snapshotDigest:nextDigest,scope:'private_candidate'})};}
   return {ok:true,json:async()=>String(url).includes('/changes?')?changes:{ok:true,contractVersion:'training-chat.v1',canSend:false,turns:[],totalTurns:0}};
  }) as typeof fetch});
 try{
  await r.click(r.getByText('Run a sample, then apply'));assert.deepEqual(events,['carry','prepare']);
  assert.equal(r.calls.backend.some(c=>c.path==='/api/v2/me/run-requests'),false);
  await r.click(r.document.querySelector('[role=dialog] [aria-label=Close]')!);
  await r.click(r.getByText('Run a sample, then apply'));assert.deepEqual(events,['carry','prepare'],'held frozen preparation is reused without another carry');
 }finally{r.cleanup();}
});

test('a new Training test accepts freshly carried optional taste without an adoption write',async()=>{
 for(const mode of ['adopted','not-compatible','unavailable']){
  const proof:any={contractVersion:'manager-training-successor-adoption-preview.v1',sourceWorkflowVersionId:VERSION_B,targetWorkflowVersionId:VERSION_A,
   eligibleRecordCount:1,alreadyAdoptedRecordCount:0,newlyAdoptableRecordCount:1,eligibleRouteCount:1,readiness:'adoption_available',reason:null};
  const h=harness({successorAdoption:proof}),events:string[]=[];
  const desktop=h.bridge.trainingLocal;
  let refresh=false;
  const current=mode==='adopted'?{...proof,readiness:'already_adopted',alreadyAdoptedRecordCount:1,newlyAdoptableRecordCount:0}
    :{...proof,readiness:'not_compatible',reason:'task_identity_changed',eligibleRecordCount:0,newlyAdoptableRecordCount:0,eligibleRouteCount:0};
  h.bridge.trainingLocal=async(op,args)=>{
   const result=await desktop(op,args);
   if(op!=='home'||!refresh)return result;
   if(mode==='unavailable')return {ok:false,reason:'training_unavailable'};
   return {...result,home:{...result.home,successorAdoption:current}};
  };
  const changes={ok:true,contractVersion:'guided-training-changes.v1',binding:{sessionId:SESSION,agentFamilyId:RECORD,workflowVersionId:VERSION_A,snapshotDigest:DIGEST},policy:{policyId:null,policyDigest:null,revision:0,enabled:false},feedback:[],records:[],test:{status:'not_run',scope:null,snapshotDigest:null,runId:null,qualityScore:null,gaps:[],canTest:true},activation:{canActivate:false,reason:null,servedSnapshotDigest:null,withdrawnSinceTest:0,testRequestId:null,serving:{mode:'legacy_accepted',candidateDiffers:true}},publication:{canPublish:false,reason:null,servedSnapshotDigest:null}};
  const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',runContext:{slug:'video-craft',isActive:true,statusUnavailable:false,revisePending:false,workflowVersionId:VERSION_A,inFlight:null}},{bridge:h.bridge,backend:(path:string)=>{if(!path.endsWith('/adopt-successor'))return {ok:true};events.push('carry');throw Error('must not carry');},fetch:(async(url:any,init:any={})=>{
   if(init.method==='POST'){events.push('prepare');return {ok:true,json:async()=>({ok:true,testPreparationId:SOURCE_ID,preparationDigest:DIGEST,sessionId:SESSION,workflowVersionId:VERSION_A,snapshotDigest:DIGEST,scope:'private_candidate'})};}
   return {ok:true,json:async()=>String(url).includes('/changes?')?changes:{ok:true,contractVersion:'training-chat.v1',canSend:false,turns:[],totalTurns:0}};
  }) as typeof fetch});
  try{refresh=true;await r.click(r.getByText('Run a sample, then apply'));assert.deepEqual(events,mode==='unavailable'?[]:['prepare']);assert.equal(r.calls.backend.some(c=>c.path==='/api/v2/me/run-requests'),false);}finally{r.cleanup();}
 }
});

test('a lost test-preparation response retries the same intent key rather than creating a new test',async()=>{
 const h=harness({successorAdoption:{contractVersion:'manager-training-successor-adoption-preview.v1',sourceWorkflowVersionId:null,targetWorkflowVersionId:VERSION_A,eligibleRecordCount:0,alreadyAdoptedRecordCount:0,newlyAdoptableRecordCount:0,eligibleRouteCount:0,readiness:'not_compatible',reason:'training_successor_no_eligible_records'}}),keys:string[]=[],changes={ok:true,contractVersion:'guided-training-changes.v1',binding:{sessionId:SESSION,agentFamilyId:RECORD,workflowVersionId:VERSION_A,snapshotDigest:DIGEST},policy:{policyId:null,policyDigest:null,revision:0,enabled:false},feedback:[],records:[],test:{status:'not_run',scope:null as string|null,snapshotDigest:null as string|null,requestId:null,runId:null,qualityScore:null,gaps:[],canTest:true},activation:{canActivate:false,reason:null,servedSnapshotDigest:null,withdrawnSinceTest:0,testRequestId:null,serving:{mode:'legacy_accepted',candidateDiffers:true}},publication:{canPublish:false,reason:null,servedSnapshotDigest:null}};
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',runContext:{slug:'video-craft',isActive:true,statusUnavailable:false,revisePending:false,workflowVersionId:VERSION_A,inFlight:null}},{bridge:h.bridge,fetch:(async(url:any,init:any={})=>{
  if(init.method==='POST'){keys.push(init.headers['Idempotency-Key']);Object.assign(changes.test,{status:'prepared',scope:'private_candidate',snapshotDigest:DIGEST});if(keys.length===1)throw Error('Response lost after preparation');return {ok:true,json:async()=>({ok:true,testPreparationId:SOURCE_ID,preparationDigest:DIGEST,sessionId:SESSION,workflowVersionId:VERSION_A,snapshotDigest:DIGEST,scope:'private_candidate'})};}
  return {ok:true,json:async()=>String(url).includes('/changes?')?changes:{ok:true,contractVersion:'training-chat.v1',canSend:false,turns:[],totalTurns:0}};
 }) as typeof fetch});
 try{
  await r.click(r.getByText('Run a sample, then apply'));assert.match(r.text(),/training change unconfirmed/);
  await r.click(r.getByText('Run a sample, then apply'));assert.equal(keys.length,2);assert.ok(keys[0]);assert.equal(keys[0],keys[1]);
  assert.equal(r.calls.backend.some(c=>c.path==='/api/v2/me/run-requests'),false);assert.equal(r.calls.push.length,0);
 }finally{r.cleanup();}
});

test('inline recording analysis waits for explicit consent, uses committed source context and reuses its registration',async()=>{
 const h=harness({recording:true,previewImage:VALID_FRAME}),original=h.bridge.trainingLocal;let registrations=0,recognitions=0;
 const summary={recordingId:RECORD,title:'My demonstration',origin:'recorded',state:'ready',failureReason:null,createdAt:'2026-11-01T12:00:00.000Z',durationMs:5000,sizeBytes:50000,width:1600,height:900,hasMicrophone:true,hasPointerTrack:false,momentCount:0};
 Object.assign(h.bridge,{reviewRecorderContractVersion:'2',trainingRecordingLibraryContractVersion:'1',
  reviewRecorder:async(op:string)=>op==='get'?{ok:true,recording:{...summary,pointerTrack:null,moments:[]}}:op==='list'?{ok:true,recordings:[summary],library:{usedBytes:50000,limitBytes:10000000000}}:op==='status'?{ok:true,active:null}:op==='preview'?{ok:true,mime:'video/mp4',url:'implexa-artifact://preview/abcdefghijklmnop0123456789',token:'abcdefghijklmnop0123456789'}:{ok:true},revokeArtifactPreview:async()=>({ok:true})});
 h.bridge.trainingLocal=async(op,args)=>{
  if(op==='selectRecording'){registrations++;h.calls.push({operation:op,args:args as any});return {ok:true,sourceId:SOURCE_ID,token:TOKEN};}
  if(op==='recording'){recognitions++;return {ok:true,manifest:{sourceId:SOURCE_ID,sourceSha256:SOURCE_DIGEST,targetVersionId:VERSION_A},segments:[{index:0,startMs:0,endMs:5000,text:'Give the location a meaningful visual.'}],storyboard:[],manifestId:QUESTION,manifestDigest:DIGEST};}
  return original(op,args);
 };
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',ownerId:RECORD,initialRecordingId:RECORD},{bridge:h.bridge});
 Object.defineProperty(r.window,'crypto',{value:globalThis.crypto,configurable:true});Object.assign(r.window,{TextEncoder});
 const prior=r.window.fetch,requests:any[]=[];
 r.window.fetch=(async(url:string,init:RequestInit={})=>{
  if(!String(url).includes('/teaching-suggestion?'))return prior(url,init);
  requests.push({url,body:JSON.parse(String(init.body))});return {ok:true,status:200,json:async()=>({ok:true,status:'insufficient',reason:'Explain why you prefer this visual.'})};
 }) as typeof r.window.fetch;
 const flush=async()=>r.act(async()=>{await new Promise(resolve=>setTimeout(resolve,30));});
 try{
  await flush();assert.ok(r.document.querySelector('[aria-label="Annotate your recording"]'));assert.equal(registrations,0);assert.equal(recognitions,0);
  for(let i=0;i<2;i++){
   await r.click(r.getByText('Find learnings in my narration'));assert.equal(recognitions,i);assert.match(r.text(),/transcript and 12 storyboard frames/);
   await r.click(r.getByText('Analyze narration'));await flush();
   assert.equal(recognitions,i+1);assert.equal(requests.length,i+1);assert.match(requests[i].url,new RegExp(SESSION));assert.equal(requests[i].body.sourceId,SOURCE_ID);
  }
  assert.equal(registrations,1);assert.equal(h.calls.find(c=>c.operation==='selectRecording')!.args.momentId,null);
  assert.equal(h.calls.some(c=>c.operation==='annotate'||c.operation==='accept'),false);
  assert.match(r.text(),/Explain why you prefer this visual/);assert.equal(r.document.querySelector('#recording-analysis'),null,'the inline source editor is not mounted on a recording route');
 }finally{r.cleanup();}
});

for(const initialDraft of ['suggested','insufficient','error','chat','no_tool_capability','wrong_tool_capability','over_budget','bad_dimensions'])test(`inline tool entry recovers from ${initialDraft} with separate consent, VEED scope and visible review`,async()=>{
 const h=harness({recording:true,previewImage:VALID_FRAME}),original=h.bridge.trainingLocal;
 const summary={recordingId:RECORD,title:'My demonstration',origin:'recorded',state:'ready',failureReason:null,createdAt:'2026-11-01T12:00:00.000Z',durationMs:5000,sizeBytes:50000,width:1600,height:900,hasMicrophone:true,hasPointerTrack:false,momentCount:0};
 const segments=[{index:0,startMs:0,endMs:5000,text:'Use VEED to remove the presenter background when the explanation needs it.'}];
 let registrations=0,recognitions=0;
 Object.assign(h.bridge,{reviewRecorderContractVersion:'2',trainingRecordingLibraryContractVersion:'1',
  reviewRecorder:async(op:string)=>op==='get'?{ok:true,recording:{...summary,pointerTrack:null,moments:[]}}:op==='list'?{ok:true,recordings:[summary],library:{usedBytes:50000,limitBytes:10000000000}}:op==='status'?{ok:true,active:null}:op==='preview'?{ok:true,mime:'video/mp4',url:'implexa-artifact://preview/abcdefghijklmnop0123456789',token:'abcdefghijklmnop0123456789'}:{ok:true},revokeArtifactPreview:async()=>({ok:true})});
 h.bridge.trainingLocal=async(op,args)=>{
  if(op==='selectRecording'){registrations++;return {ok:true,sourceId:SOURCE_ID,token:TOKEN};}
  if(op==='recording'){recognitions++;return {ok:true,manifest:{sourceId:SOURCE_ID,sourceSha256:SOURCE_DIGEST,targetVersionId:VERSION_A},segments,storyboard:[],manifestId:QUESTION,manifestDigest:DIGEST};}
  const result=await original(op,args);
  if(op==='preview'&&initialDraft==='bad_dimensions')return {...result,toolFrame:{...(result as any).toolFrame,width:2}};
  if(op==='preview'&&initialDraft==='over_budget')return {...result,image:'data:image/png;base64,'+Buffer.concat([Buffer.from(VALID_FRAME.split(',')[1],'base64'),Buffer.alloc(800000)]).toString('base64')};
  return result;
 };
 if(initialDraft==='no_tool_capability')delete (h.bridge as any).trainingToolFrameContractVersion;
 if(initialDraft==='wrong_tool_capability')(h.bridge as any).trainingToolFrameContractVersion='2';
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',ownerId:RECORD,initialRecordingId:RECORD},{bridge:h.bridge});
 Object.defineProperty(r.window,'crypto',{value:globalThis.crypto,configurable:true});Object.assign(r.window,{TextEncoder});
 r.window.requestAnimationFrame=callback=>r.window.setTimeout(()=>callback(0),0);r.window.Element.prototype.scrollIntoView=()=>{};
 const prior=r.window.fetch,requests:any[]=[];let drafts=0;
 r.window.fetch=(async(url:string,init:RequestInit={})=>{
  if(String(url).includes('/agent-training/chat?')){
   const context={agent:{id:RECORD,name:'Video craft',slug:'video-craft',versionId:VERSION_A},researchMethodPresent:true,source:{sourceId:SOURCE_ID,sha256:SOURCE_DIGEST},boundMethods:[],availableActions:['none','analyse_tool_method']};
   if(init.method==='POST'){const message=JSON.parse(String(init.body));return {ok:true,json:async()=>({ok:true,contractVersion:'training-chat.v1',canSend:true,context,turn:{turnId:message.turnId,versionId:VERSION_A,sourceId:SOURCE_ID,sourceSha256:SOURCE_DIGEST,message:message.message,createdAt:'2026-10-31T12:00:00Z',status:'answered',answer:'Review this tool method.',action:'analyse_tool_method',reason:null}})};}
   return {ok:true,json:async()=>({ok:true,contractVersion:'training-chat.v1',canSend:true,context,turns:[],totalTurns:0})};
  }
  if(!String(url).includes('/teaching-suggestion?'))return prior(url,init);
  const b=JSON.parse(String(init.body));
  if(b.mode==='recording-locate')return {ok:true,status:200,json:async()=>({ok:true,status:'insufficient',reason:'Describe a visual preference.'})};
  requests.push(b);
  if(b.mode==='recording-agent-locate')return {ok:true,status:200,json:async()=>({ok:true,status:'located',excerptId:QUESTION,excerptDigest:DIGEST,excerpt:{sourceId:SOURCE_ID,sourceSha256:SOURCE_DIGEST,targetVersionId:VERSION_A,startIndex:0,endIndex:0,startMs:0,endMs:5000,text:segments[0].text,segments}})};
  assert.equal(b.mode,'recording-agent-draft');drafts++;
  if(drafts===1&&initialDraft==='insufficient')return {ok:true,status:200,json:async()=>({ok:true,status:'insufficient',reason:'Show the tool controls more clearly.'})};
  if(drafts===1&&initialDraft==='error')return {ok:false,status:502,json:async()=>({ok:false,reason:'model_unavailable'})};
  return {ok:true,status:200,json:async()=>({ok:true,contractVersion:'training-recording-agent-suggestion.v1',requestId:QUESTION,model:'claude-haiku-5-5',status:'suggested',capability:'presenter_background_removal',frameIndex:1,reason:'',limitations:['Transparent export must be verified.'],suggestionId:QUESTION,suggestionDigest:DIGEST,proposedChange:'Assess and remove the presenter background through VEED when useful.',application:'not_applied',methodSelection:'pending_existing_binder',binding:{sourceId:SOURCE_ID,sourceSha256:SOURCE_DIGEST,targetVersionId:VERSION_A,excerptId:QUESTION,excerptDigest:DIGEST,frames:b.frames.map(({timeMs,frameSha256}:any)=>({timeMs,frameSha256}))}})};
 }) as typeof r.window.fetch;
 const flush=async()=>r.act(async()=>{await new Promise(resolve=>setTimeout(resolve,30));});
 try{
  await flush();
  if(initialDraft==='chat'){
   await r.click(r.getByText('Find learnings in my narration'));await r.click(r.getByText('Analyze narration'));await flush();
   // The first analysis commits this recording's source without granting tool-analysis consent.
   await r.click(r.getByText('← Train'));await flush();
   const area=r.document.querySelector('#training-chat-message')!;await setTextarea(r,area,'Analyze the tool in this recording.');
   await r.click(Array.from(r.document.querySelectorAll('button')).find(button=>button.textContent==='Send')!);await flush();
   await r.click(r.getByText('Analyze the recording’s tool method'));await flush();
  }else await r.click(r.getByText('Teach a tool or method'));
  assert.equal(registrations,initialDraft==='chat'?1:0);assert.equal(recognitions,initialDraft==='chat'?1:0);assert.equal(requests.length,0);
  const dialog=r.document.querySelector('[role="dialog"]')!;assert.match(dialog.textContent!,/Teach a tool from this recording/);
  if(initialDraft==='no_tool_capability'||initialDraft==='wrong_tool_capability'){
   assert.match(dialog.textContent!,/Update Desktop to analyze demonstrated tools/);
   assert.equal((r.getByText('Suggest tool update') as HTMLButtonElement).disabled,true);
   assert.equal(recognitions,0);assert.equal(requests.length,0);assert.equal(registrations,0);
   await r.click(dialog.querySelector('button[aria-label="Close"]')!);
   assert.equal((r.getByText('Find learnings in my narration') as HTMLButtonElement).disabled,false,'taste remains available');return;
  }
  const select=dialog.querySelector('select')!;
  await r.act(()=>{select.value='presenter_background_removal';select.dispatchEvent(new r.window.Event('change',{bubbles:true}));});
  await r.click(r.getByText('Suggest tool update'));await flush();
  if(initialDraft==='over_budget'||initialDraft==='bad_dimensions'){
   assert.equal(requests.length,1,'only the locator ran; the draft must not be sent');
   const frames=h.calls.filter(c=>c.operation==='preview');
   assert.equal(frames.length,initialDraft==='over_budget'?3:1,'one extraction per anchor, no fallback');
   assert.match(r.text(),initialDraft==='over_budget'?/three exact frames exceed/:/supported tool-analysis frame/);return;
  }
  assert.equal(registrations,1);assert.equal(recognitions,initialDraft==='chat'?2:1);assert.equal(requests.length,2);
  if(initialDraft==='insufficient'||initialDraft==='error'){
   const retained=r.document.querySelector('[aria-label="Retained tool analysis"]')!;assert.ok(retained);assert.equal(retained.closest('[hidden]'),null);
   assert.equal(r.document.querySelector('[aria-label="Proposed tool update"]'),null);
   if(initialDraft==='insufficient'){
    await r.click(r.getByText('Retry tool draft'));await flush();
    assert.equal(recognitions,1,'retry reuses the exact excerpt without transcription');
    assert.deepEqual(requests[2],requests[1],'retry uses the same excerpt, frames, capability and version');
   }else{
    await r.click(r.getByText('Discard tool draft'));
    assert.equal(r.document.querySelector('[aria-label="Retained tool analysis"]'),null);
    await r.click(r.getByText('Teach a tool or method'));await r.click(r.getByText('Suggest tool update'));await flush();
    assert.equal(recognitions,2,'discard permits a fresh same-capability attempt');
    assert.equal(registrations,1,'the new attempt reuses the registered recording');
   }
  }

  assert.ok(requests.every(b=>b.capability==='presenter_background_removal'&&b.sourceId===SOURCE_ID&&b.expectedActiveVersionId===VERSION_A));
  const proposal=r.document.querySelector('[aria-label="Proposed tool update"]')!;assert.ok(proposal);
  assert.equal(r.queryByText('Draft a separate taste teaching from this excerpt'),null,'tool frame recipe must not leak into taste drafts');
  assert.ok(h.calls.filter(c=>c.operation==='preview').every(c=>c.args.purpose==='tool_suggestion'));
  assert.equal(proposal.closest('[hidden]'),null,'the real recorder must show its proposal');
  assert.match(proposal.textContent!,/VEED background removal at Build/);
  assert.equal(r.document.querySelectorAll('[aria-label="Proposed tool update"]').length,1);
  assert.equal(r.document.querySelector('[aria-label="Learning from your narration"]'),null,'a tool proposal is not a taste draft');
  assert.equal((r.getByText('Request this agent update') as HTMLButtonElement).disabled,true);
  await r.click(r.getByText('Teach a tool or method'));
  const nextDialog=r.document.querySelector('[role="dialog"]')!,nextSelect=nextDialog.querySelector('select')!;
  await r.act(()=>{nextSelect.value='web_reference_research';nextSelect.dispatchEvent(new r.window.Event('change',{bubbles:true}));});
  assert.ok(r.document.querySelector('[aria-label="Proposed tool update"]'),'changing a modal choice cannot silently discard the retained proposal');
  await r.click(nextDialog.querySelector('button[aria-label="Close"]')!);
  await r.click(r.getByText('Discard this tool proposal'));
  assert.equal(r.document.querySelector('[aria-label="Proposed tool update"]'),null);
  assert.equal(r.document.querySelector('[aria-label="Retained tool analysis"]'),null);
  assert.equal(h.calls.some(c=>['annotate','accept'].includes(c.operation)),false);
 }finally{r.cleanup();}
});

for(const mode of ['reuse','missing_id','invalid_id','wrong_id','no_token','not_video','ambiguous','list_failed','scope_changed','session_not_found','idempotency_key_conflict','training_source_scope_mismatch','training_source_mutated','other_operation','mutated_after_bind'])test(`recording registration canonical reuse: ${mode}`,async()=>{
 const h=harness({recording:true,previewImage:VALID_FRAME}),original=h.bridge.trainingLocal;
 const summary={recordingId:RECORD,title:'Saved demonstration',origin:'recorded',state:'ready',failureReason:null,createdAt:'2026-11-01T12:00:00.000Z',durationMs:5000,sizeBytes:50000,width:1600,height:900,hasMicrophone:true,hasPointerTrack:false,momentCount:0};
 Object.assign(h.bridge,{reviewRecorderContractVersion:'2',trainingRecordingLibraryContractVersion:'1',reviewRecorder:async(op:string)=>op==='get'?{ok:true,recording:{...summary,pointerTrack:null,moments:[]}}:op==='list'?{ok:true,recordings:[summary],library:{usedBytes:50000,limitBytes:10000000000}}:op==='status'?{ok:true,active:null}:op==='preview'?{ok:true,mime:'video/mp4',url:'implexa-artifact://preview/abcdefghijklmnop0123456789',token:'abcdefghijklmnop0123456789'}:{ok:true},revokeArtifactPreview:async()=>({ok:true})});
 let selections=0,recordings=0,selected=false;
 h.bridge.trainingLocal=async(op,args)=>{
  if(op==='selectRecording'){
   selections++;selected=true;
   if(mode==='other_operation')return {ok:true,sourceId:SOURCE_ID,token:TOKEN};
   const reason=['session_not_found','idempotency_key_conflict','training_source_scope_mismatch','training_source_mutated'].includes(mode)?mode:'duplicate_source';
   return {ok:false,reason,...(mode==='missing_id'?{}:{sourceId:mode==='invalid_id'?'invalid':mode==='wrong_id'?RECORD:SOURCE_ID})};
  }
  if(op==='recording'){
   recordings++;assert.equal((args as any).token,TOKEN);
   if(mode==='mutated_after_bind')return {ok:false,reason:'training_source_mutated'};
   return {ok:true,manifest:{sourceId:SOURCE_ID,sourceSha256:SOURCE_DIGEST,targetVersionId:VERSION_A},segments:[{index:0,startMs:0,endMs:5000,text:'Demonstrate the tool.'}],storyboard:[],manifestId:QUESTION,manifestDigest:DIGEST};
  }
  const result=await original(op,args);
  if(selected&&op==='scope'&&mode==='scope_changed')return {...result,scope:{...(result as any).scope,agent:{...(result as any).scope.agent,currentVersionId:VERSION_B}}};
  if(selected&&op==='list'){
   if(mode==='list_failed'||mode==='other_operation')return {ok:false,reason:mode==='other_operation'?'duplicate_source':'training_local_unavailable',sourceId:SOURCE_ID};
   const existing=(result as any).sources[0];
   if(mode==='no_token')return {...result,sources:[{...existing,token:null}]};
   if(mode==='not_video')return {...result,sources:[{...existing,metadata:{...existing.metadata,mediaType:'image/png'}}]};
   if(mode==='ambiguous')return {...result,sources:[existing,existing]};
  }
  return result;
 };
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',ownerId:RECORD,initialRecordingId:RECORD},{bridge:h.bridge});
 Object.defineProperty(r.window,'crypto',{value:globalThis.crypto,configurable:true});Object.assign(r.window,{TextEncoder});
 const prior=r.window.fetch;let modelRequests=0;
 r.window.fetch=(async(url:string,init:RequestInit={})=>{if(!String(url).includes('/teaching-suggestion?'))return prior(url,init);modelRequests++;return {ok:true,status:200,json:async()=>({ok:true,status:'insufficient',capability:null,reason:'A fuller tool demonstration is needed.'})};}) as typeof r.window.fetch;
 const flush=async()=>r.act(async()=>{await new Promise(resolve=>setTimeout(resolve,30));});
 try{
  await flush();await r.click(r.getByText('Teach a tool or method'));await r.click(r.getByText('Suggest tool update'));await flush();
  assert.equal(selections,1,'never select or register again to recover');
  assert.equal(recordings,['reuse','mutated_after_bind'].includes(mode)?1:0);
  assert.equal(modelRequests,mode==='reuse'?1:0,'all refused custody paths stop before a model call');
  if(mode==='reuse')assert.match(r.text(),/fuller tool demonstration/);
  else assert.match(r.text(),/duplicate source|scope mismatch|session|version|local unavailable|idempotency key conflict|source mutated/i);
  assert.equal(h.calls.some(c=>['register','retryDraft','annotate','accept'].includes(c.operation)),false);
 }finally{r.cleanup();}
});

test('a saved picture mark becomes a linked draft from exact feedback, retains region lineage and opens review after link retry',async()=>{
 const h=harness({recording:true,previewImage:VALID_FRAME}),original=h.bridge.trainingLocal;let registrations=0,links=0,suggestionCount=0;
 const moment={momentId:QUESTION,startMs:5000,endMs:5000,region:{x:100000,y:200000,width:300000,height:200000},card:{whatToDo:'Make the location tell the story, with less repeated copy.',why:'Keep my earlier explanation.',insteadOf:'',howToCheck:'',whenNot:''},createdAt:'2026-11-01T12:00:00.000Z'};
 const summary={recordingId:RECORD,title:'My demonstration',origin:'recorded',state:'ready',failureReason:null,createdAt:moment.createdAt,durationMs:5000,sizeBytes:50000,width:1600,height:900,hasMicrophone:true,hasPointerTrack:false,momentCount:1};
 Object.assign(h.bridge,{reviewRecorderContractVersion:'2',trainingRecordingLibraryContractVersion:'1',reviewRecorder:async(op:string)=>op==='get'?{ok:true,recording:{...summary,pointerTrack:null,moments:[moment]}}:op==='list'?{ok:true,recordings:[summary],library:{usedBytes:50000,limitBytes:10000000000}}:op==='status'?{ok:true,active:null}:op==='preview'?{ok:true,mime:'video/mp4',url:'implexa-artifact://preview/abcdefghijklmnop0123456789',token:'abcdefghijklmnop0123456789'}:{ok:true},revokeArtifactPreview:async()=>({ok:true})});
 h.bridge.trainingLocal=async(op,args)=>{if(op==='selectRecording'){registrations++;return {ok:true,sourceId:SOURCE_ID,token:TOKEN};}if(op==='recording')return {ok:true,manifest:{sourceId:SOURCE_ID,sourceSha256:SOURCE_DIGEST,targetVersionId:VERSION_A},segments:[{index:0,startMs:0,endMs:5000,text:'Use a meaningful visual to explain the place.'}],storyboard:[],manifestId:QUESTION,manifestDigest:DIGEST};return original(op,args);};
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',ownerId:RECORD,initialRecordingId:RECORD},{bridge:h.bridge});
 Object.defineProperty(r.window,'crypto',{value:globalThis.crypto,configurable:true});Object.assign(r.window,{TextEncoder});
 const prior=r.window.fetch,requests:any[]=[];let raw='';
 r.window.fetch=(async(url:string,init:RequestInit={})=>{
  if(!String(url).includes('/teaching-suggestion?'))return prior(url,init);
  const b=JSON.parse(String(init.body));requests.push(b);
  if(b.mode==='recording-locate'){const segments=[{index:0,startMs:0,endMs:5000,text:'Use a meaningful visual to explain the place.'}];return {ok:true,status:200,json:async()=>({ok:true,status:'located',excerptId:QUESTION,excerptDigest:DIGEST,excerpt:{sourceId:SOURCE_ID,sourceSha256:SOURCE_DIGEST,targetVersionId:VERSION_A,startIndex:0,endIndex:0,startMs:0,endMs:5000,text:segments[0].text,segments}})};}
  if(b.mode==='recording-draft')return {ok:true,status:200,json:async()=>({ok:true,contractVersion:'training-teaching-suggestion.v4',requestId:QUESTION,model:'claude-haiku-5-5',status:'suggested',fields:SUGGESTION_FIELDS,reason:'',frameIndex:1,suggestionId:QUESTION,suggestionDigest:DIGEST,sources:{chosen:'observed_frame',why:'inferred_from_recognized_narration',process:'transferable_guidance',desiredBehavior:'transferable_guidance'},binding:{sourceId:SOURCE_ID,sourceSha256:SOURCE_DIGEST,targetVersionId:VERSION_A,excerptId:QUESTION,excerptDigest:DIGEST,frames:b.frames.map(({timeMs,frameSha256}:any)=>({timeMs,frameSha256}))}})};
  if(String(url).includes('operation=recording'))return {ok:true,json:async()=>({ok:true,event:'recording_teaching_linked',detail:{recordId:b.recordId,recordDigest:b.expectedRecordDigest,parentId:b.suggestionId,parentDigest:b.suggestionDigest}})};
  if(b.action==='save'){raw=b.rawAnnotation;const {action,expectedActiveVersionId,...annotation}=b;return {ok:true,json:async()=>({ok:true,contractVersion:'training-demo-annotation.v1',annotationId:QUESTION,annotationDigest:'e'.repeat(64),annotation:{contractVersion:'training-demo-annotation.v1',...annotation,targetVersionId:expectedActiveVersionId}})};}
  if(b.action==='link'){links++;if(links===1)return {ok:false,json:async()=>({ok:false})};return {ok:true,json:async()=>({ok:true,contractVersion:'training-demo-link.v1',annotationId:b.annotationId,annotationDigest:b.annotationDigest,recordId:b.recordId,recordDigest:b.expectedRecordDigest,linkReceiptId:QUESTION})};}
  const {mode,image,consent,...binding}=b;suggestionCount++;return {ok:true,json:async()=>({requestId:QUESTION,ok:true,contractVersion:'training-teaching-suggestion.v3',model:'claude-haiku-5-5',binding:{...binding,feedbackSha256:createHash('sha256').update(raw).digest('hex')},status:suggestionCount===1?'insufficient':'suggested',fields:suggestionCount===1?null:SUGGESTION_FIELDS,reason:suggestionCount===1?'Explain your preference more clearly.':'',sources:{chosen:'observed_frame',why:'trainer_preference',process:'transferable_guidance',desiredBehavior:'transferable_guidance'}})};
 }) as typeof r.window.fetch;
 const flush=async()=>r.act(async()=>{await new Promise(resolve=>setTimeout(resolve,35));});
 try{
  await flush();await r.click(r.getByText('Turn into a learning'));assert.equal(registrations,0);assert.equal(requests.length,0);
  await r.click(r.getByText('Suggest learning'));await flush();
  assert.match(r.text(),/Explain your preference more clearly/);assert.ok(r.queryByText('Retry suggestion from saved feedback'));
  await r.click(r.getByText('Retry suggestion from saved feedback'));const retryDialog=r.document.querySelector('[role="dialog"][aria-label="Retry this teaching suggestion?"]')!;assert.ok(retryDialog);assert.ok(Array.from(retryDialog.querySelectorAll('button')).some(b=>b.textContent==='Retry suggestion'));assert.equal(requests.filter(b=>b.mode==='demonstration').length,1,'opening saved-note retry sends nothing');await r.click(retryDialog.querySelector('button[aria-label="Close"]')!);
  await r.click(r.getByText('Discard this suggestion'));assert.equal(r.document.querySelector('[aria-label="Learning from your feedback"]'),null);
  await r.click(r.getByText('Turn into a learning'));await r.click(r.getByText('Suggest learning'));await flush();
  assert.equal(registrations,1,'the next mark attempt reuses the source');assert.equal(h.calls.filter(c=>c.operation==='preview').every(c=>c.args.timeMs===4999),true,'the end mark uses the last valid frame');assert.match(r.text(),/just before the recording ends/);assert.deepEqual(JSON.parse(raw),{recordingId:RECORD,moment},'all card fields and region are original feedback');
  assert.equal(requests.filter(b=>b.mode==='demonstration').length,2);assert.equal(h.calls.some(c=>c.operation==='recording'||c.operation==='annotate'||c.operation==='accept'),false);
  const panel=r.document.querySelector('[aria-label="Learning from your feedback"]')!;assert.match(panel.textContent!,new RegExp(SUGGESTION_FIELDS.desiredBehavior));
  const save=Array.from(panel.querySelectorAll('button')).find(b=>b.textContent==='Save as draft')!;assert.equal(save.disabled,true);
  await r.act(()=>{const select=panel.querySelector('select')!;Object.getOwnPropertyDescriptor(r.window.HTMLSelectElement.prototype,'value')!.set!.call(select,'layout_variety');select.dispatchEvent(new r.window.Event('change',{bubbles:true}));});
  await r.click(Array.from(panel.querySelectorAll('button')).find(b=>b.textContent==='Save as draft')!);await flush();
  assert.deepEqual(JSON.parse(JSON.stringify(h.calls.find(c=>c.operation==='annotate')!.args.decision)),SUGGESTION_FIELDS);
  assert.equal((h.calls.find(c=>c.operation==='annotate')!.args.content as any).relation,'rejected');assert.deepEqual(JSON.parse(JSON.stringify((h.calls.find(c=>c.operation==='annotate')!.args.content as any).properties)),['layout_variety']);
  assert.equal(h.calls.some(c=>c.operation==='accept'),false);assert.equal(r.queryByText('Exact saved evidence'),null,'no admission review before provenance link succeeds');
  await r.click(r.getByText('Retry feedback link'));await flush();
  assert.ok(r.queryByText('Exact saved evidence'));assert.equal(h.calls.filter(c=>c.operation==='annotate').length,1);assert.equal(links,2);assert.equal(h.calls.some(c=>c.operation==='accept'),false);
  await r.click(r.getByText('Find learnings in my narration'));await r.click(r.getByText('Analyze narration'));await flush();
  const narration=r.document.querySelector('[aria-label="Learning from your narration"]')!;assert.ok(narration);
  await r.click(Array.from(narration.querySelectorAll('button')).find(b=>b.textContent==='Save as draft')!);await flush();
  const second=h.calls.filter(c=>c.operation==='annotate')[1];assert.ok(second);assert.equal((second.args.content as any).relation,'accepted','negative feedback does not leak into positive narration');
  assert.deepEqual(JSON.parse(JSON.stringify(second.args.decision)),SUGGESTION_FIELDS);assert.equal(requests.filter(b=>b.mode==='recording-locate').length,1);assert.equal(requests.filter(b=>b.mode==='recording-draft').length,1);assert.equal(h.calls.some(c=>c.operation==='accept'),false);
 }finally{r.cleanup();}
});


test('tool frame metadata must match the PNG, pinned recipe and selected source before a draft',()=>{
 const frame={sourceId:SOURCE_ID,timeMs:1000,width:1,height:1,recipeDigest:TOOL_FRAME_RECIPE_DIGEST,receiptDigest:DIGEST};
 assert.equal(toolSuggestionFrame(VALID_FRAME,frame,SOURCE_ID,1000).length,Buffer.from(VALID_FRAME.split(',')[1],'base64').length);
 for(const patch of [{width:2},{height:2},{recipeDigest:DIGEST},{sourceId:RECORD},{timeMs:1001},{receiptDigest:'invalid'}])assert.throws(()=>toolSuggestionFrame(VALID_FRAME,{...frame,...patch},SOURCE_ID,1000));
 assert.throws(()=>toolSuggestionFrame(VALID_FRAME,undefined,SOURCE_ID,1000),'old Desktop cannot silently ignore the requested purpose');
 const png=Buffer.from(VALID_FRAME.split(',')[1],'base64');png.writeUInt32BE(1025,16);
 assert.throws(()=>toolSuggestionFrame('data:image/png;base64,'+png.toString('base64'),{...frame,width:1025},SOURCE_ID,1000));
});


test('judgment, applicability and example details stay distinct through review and ordinary save', async () => {
  const fields = { chosen: 'This example uses a small red heading above a comparison chart.',
    why: 'The trainer prefers the heading to be quieter than the values.',
    process: 'Apply to headings competing with comparison values, not all text or every scene.',
    desiredBehavior: 'When a heading competes with comparison values, lower its emphasis; do not copy this example’s color, wording or chart.' };
  const h = await suggestionSetup(fields), r = h.rendered;
  try {
    await h.start(); await h.finish();
    for (const label of ['Example-specific details', 'Judgment', 'Applies when', 'Application to new work']) assert.ok(r.text().includes(label));
    assert.doesNotMatch(r.text(), /General judgment/);
    for (const value of Object.values(fields)) assert.ok(r.text().includes(value));
    await r.click(r.getByText('Use this suggestion in editable fields'));
    for (const [key, label] of Object.entries({chosen:'Example details',why:'Judgment',process:'When it applies',desiredBehavior:'How to adapt'}))
      assert.equal(r.getByText(label).closest('label')!.querySelector('textarea')!.value, fields[key as keyof typeof fields]);
    await r.click(r.getByText('Save decision draft'));
    assert.deepEqual(JSON.parse(JSON.stringify(h.calls.find(c=>c.operation==='annotate')!.args.decision)), fields);
    assert.equal(h.calls.some(c=>c.operation==='accept'), false);
  } finally { r.cleanup(); }
});

test('recent results navigate to full-page annotation only after selection without analysis',async()=>{
 const h=harness(),requests:any[]=[];
 const runs=[{id:QUESTION,date:'2026-11-11T12:00:00Z',status:'Done',artifact:null},{id:RECORD,date:'2026-11-10T12:00:00Z',status:'Done',artifact:null}];
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',recentRuns:runs},{bridge:h.bridge});
 const prior=r.window.fetch;r.window.fetch=(async(url:string,init:RequestInit={})=>{requests.push({url,init});if(String(url).includes('/run-review?'))return {ok:false,json:async()=>({ok:false})};return prior(url,init);}) as typeof fetch;
 const flush=async()=>r.act(async()=>{await new Promise(resolve=>setTimeout(resolve,25));});
 try{
  assert.equal(r.document.querySelector('#training-run-player'),null);assert.equal(requests.length,0);
  await r.click(r.document.querySelector('button[aria-label="Teach from latest result"]')!);await flush();
  assert.ok(r.document.querySelector('#training-run-player'));assert.equal(r.calls.push.at(-1),`/training/video-craft/review/${QUESTION}`);
  assert.equal(requests.filter(x=>String(x.url).includes('/run-review?')).length,1);
  assert.match(requests.find(x=>String(x.url).includes('/run-review?')).url,new RegExp(`runId=${QUESTION}`));
  assert.match(r.text(),/saved feedback is unchanged/);
  assert.equal(r.document.querySelector('#training-recent-results'),null);await r.click(r.getByText('← Coach'));await r.click(r.document.querySelector('button[aria-label="Teach from result 2"]')!);await flush();
  assert.equal(requests.filter(x=>String(x.url).includes('/run-review?')).length,2);
  assert.match(requests.filter(x=>String(x.url).includes('/run-review?'))[1].url,new RegExp(`runId=${RECORD}`));
  assert.equal(requests.some(x=>x.init.method==='POST'),false);
  assert.equal(h.calls.some(c=>['recording','annotate','accept','select'].includes(c.operation)),false);
 }finally{r.cleanup();}
});

test('an unsaved teaching blocks leaving annotation and preserves the exact draft without retrieval',async()=>{
 const h=harness(),requests:any[]=[];
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',recentRuns:[{id:QUESTION,date:'2026-11-11T12:00:00Z',status:'Done',artifact:null}]},{bridge:h.bridge});
 const prior=r.window.fetch;r.window.fetch=(async(url:string,init:RequestInit={})=>{requests.push({url,init});return prior(url,init);}) as typeof fetch;
 try{
  await r.click(r.getByText('Annotate source'));await fillManualTeaching(r);
  const before=r.getByText('Example details').closest('label')!.querySelector('textarea') as HTMLTextAreaElement;
  assert.equal(before.value,'Spatial illustration');
  assert.equal(r.document.querySelector('button[aria-label="Teach from latest result"]'),null);await r.click(r.getByText('← Train'));assert.ok(r.document.querySelector('[role="dialog"][aria-label="Leave without saving?"]'));await r.click(r.getByText('Keep editing'));
  assert.equal(r.document.querySelector('#training-run-player'),null);
  assert.equal(before.value,'Spatial illustration');assert.equal(requests.some(x=>String(x.url).includes('/run-review?')),false);
  assert.equal(requests.some(x=>x.init.method==='POST'),false);assert.equal(r.calls.push.length,1);
 }finally{r.cleanup();}
});

test('Done teaching saves exact commentary to the canonical Coach queue without analysis or admission',async()=>{
 const h=harness({recording:true,previewImage:VALID_FRAME}),original=h.bridge.trainingLocal;
 const moment={momentId:QUESTION,startMs:1000,endMs:3500,region:{x:100000,y:200000,width:300000,height:200000},card:{whatToDo:'Keep one clear comparison, with the presenter smaller.',why:'Earlier explanation stays raw.',insteadOf:'',howToCheck:'',whenNot:''},createdAt:'2026-11-11T12:00:00.000Z'};
 const summary={recordingId:RECORD,title:'My demonstration',origin:'recorded',state:'ready',failureReason:null,createdAt:moment.createdAt,durationMs:5000,sizeBytes:50000,width:1600,height:900,hasMicrophone:true,hasPointerTrack:false,momentCount:1};
 Object.assign(h.bridge,{reviewRecorderContractVersion:'2',trainingRecordingLibraryContractVersion:'1',reviewRecorder:async(op:string)=>op==='get'?{ok:true,recording:{...summary,pointerTrack:null,moments:[moment]}}:op==='list'?{ok:true,recordings:[summary],library:{usedBytes:50000,limitBytes:10000000000}}:op==='status'?{ok:true,active:null}:op==='preview'?{ok:true,mime:'video/mp4',url:'implexa-artifact://preview/abcdefghijklmnop0123456789',token:'abcdefghijklmnop0123456789'}:{ok:true},revokeArtifactPreview:async()=>({ok:true})});
 h.bridge.trainingLocal=async(op,args)=>op==='selectRecording'?{ok:true,sourceId:SOURCE_ID,token:TOKEN}:original(op,args);
 const requests:any[]=[],r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',ownerId:RECORD,initialRecordingId:RECORD},{bridge:h.bridge});
 Object.defineProperty(r.window,'crypto',{value:globalThis.crypto,configurable:true});Object.assign(r.window,{TextEncoder});
 const prior=r.window.fetch;let raw='';
 r.window.fetch=(async(url:string,init:RequestInit={})=>{
  if(!String(url).includes('/teaching-suggestion?'))return prior(url,init);
  const b=JSON.parse(String(init.body));requests.push(b);
  if(b.action==='save'){raw=b.rawAnnotation;const {action,expectedActiveVersionId,...annotation}=b;return {ok:true,json:async()=>({ok:true,contractVersion:'training-demo-annotation.v1',annotationId:QUESTION,annotationDigest:DIGEST,annotation:{contractVersion:'training-demo-annotation.v1',...annotation,targetVersionId:expectedActiveVersionId}})};}
  if(b.action==='link')return {ok:true,json:async()=>({ok:true,contractVersion:'training-demo-link.v1',annotationId:b.annotationId,annotationDigest:b.annotationDigest,recordId:b.recordId,recordDigest:b.expectedRecordDigest,linkReceiptId:QUESTION})};
  const {mode,image,consent,includeScope,directionScopeContract,...binding}=b;
  return {ok:true,json:async()=>({ok:true,contractVersion:directionScopeContract?'training-teaching-suggestion.v8':'training-teaching-suggestion.v6',...(directionScopeContract?{creativeDirections:[]}:{}),requestId:QUESTION,model:'claude-haiku-5-5',binding:{...binding,feedbackSha256:createHash('sha256').update(raw).digest('hex')},status:'suggested',fields:SUGGESTION_FIELDS,reason:'',scopeSuggestion:{property:'layout_variety',relation:'accepted'},sources:{chosen:'observed_frame',why:'trainer_preference',process:'transferable_guidance',desiredBehavior:'transferable_guidance'}})};
 }) as typeof fetch;
 const flush=async()=>r.act(async()=>{await new Promise(resolve=>setTimeout(resolve,40));});
 try{
  await enableQueueReadiness(r,requests);await flush();assert.equal(requests.length,0);await r.click(r.getByText('Done teaching'));assert.equal(requests.length,0,'saving source notes has its own disclosure');
  assert.ok(r.document.querySelector('[role="dialog"][aria-label="Save your teaching notes?"]'));assert.match(r.text(),/note.*time ranges and file hashes.*server/);assert.match(r.text(),/No AI analysis runs now/);
  await r.click(r.getByText('Save feedback and return'));await flush();
  assert.deepEqual(JSON.parse(raw),{role:'trainer_commentary',recordingId:RECORD,moment});
  assert.deepEqual(requests.map(b=>b.action||b.mode),['save','queue']);
  assert.equal(h.calls.some(c=>['annotate','accept'].includes(c.operation)),false);
  assert.equal(r.calls.push.at(-1),'/training/video-craft');assert.equal(r.document.querySelector('[aria-label="Your teaching note"]'),null);
 }finally{r.cleanup();}
});

test('a partial recording handoff shows exact progress and retries the same notes without duplicate saves',async()=>{
 const h=harness({recording:true,previewImage:VALID_FRAME}),original=h.bridge.trainingLocal;
 const moment={momentId:QUESTION,startMs:1000,endMs:3500,region:{x:100000,y:200000,width:300000,height:200000},card:{whatToDo:'Keep one clear comparison, with the presenter smaller.',why:'Earlier explanation stays raw.',insteadOf:'',howToCheck:'',whenNot:''},createdAt:'2026-11-11T12:00:00.000Z'};
 const second={...moment,momentId:NEW_SESSION,startMs:3600,endMs:4500,card:{...moment.card,whatToDo:'Show the second point.'}};
 const summary={recordingId:RECORD,title:'My demonstration',origin:'recorded',state:'ready',failureReason:null,createdAt:moment.createdAt,durationMs:5000,sizeBytes:50000,width:1600,height:900,hasMicrophone:true,hasPointerTrack:false,momentCount:2};
 Object.assign(h.bridge,{reviewRecorderContractVersion:'2',trainingRecordingLibraryContractVersion:'1',reviewRecorder:async(op:string)=>op==='get'?{ok:true,recording:{...summary,pointerTrack:null,moments:[moment,second]}}:op==='list'?{ok:true,recordings:[summary],library:{usedBytes:50000,limitBytes:10000000000}}:op==='status'?{ok:true,active:null}:op==='preview'?{ok:true,mime:'video/mp4',url:'implexa-artifact://preview/abcdefghijklmnop0123456789',token:'abcdefghijklmnop0123456789'}:{ok:true},revokeArtifactPreview:async()=>({ok:true})});
 h.bridge.trainingLocal=async(op,args)=>op==='selectRecording'?{ok:true,sourceId:SOURCE_ID,token:TOKEN}:original(op,args);
 const requests:any[]=[],r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',ownerId:RECORD,initialRecordingId:RECORD},{bridge:h.bridge});
 Object.defineProperty(r.window,'crypto',{value:globalThis.crypto,configurable:true});Object.assign(r.window,{TextEncoder});
 const prior=r.window.fetch;let queues=0;const annotations=new Map<string,any>();const queueKeys:string[]=[];
 r.window.fetch=(async(url:string,init:RequestInit={})=>{
  if(String(url).includes('/coach?'))return {ok:true,json:async()=>({ok:true,contractVersion:'training-coach-decisions.v2',savedFeedbackReady:true,complete:true,agents:[{id:RECORD,slug:'video-craft',name:'Video craft',description:null,versionId:VERSION_A,decisionsComplete:true,liveLessons:0,lastTaughtAt:null,listing:'not_listed',decisions:[]}]})};
  if(!String(url).includes('/teaching-suggestion?'))return prior(url,init);
  const body=JSON.parse(String(init.body));requests.push(body);
  if(body.action==='save'){assert.equal(annotations.has(body.rawAnnotation),false,'a confirmed note is never saved twice');const {action,expectedActiveVersionId,...annotation}=body;const receipt={ok:true,contractVersion:'training-demo-annotation.v1',annotationId:annotations.size?NEW_SESSION:QUESTION,annotationDigest:DIGEST,annotation:{contractVersion:'training-demo-annotation.v1',...annotation,targetVersionId:expectedActiveVersionId}};annotations.set(body.rawAnnotation,receipt);return {ok:true,json:async()=>receipt};}
  assert.equal(body.action,'queue');queueKeys.push((init.headers as any)['Idempotency-Key']);
  return {ok:true,json:async()=>++queues===2?{ok:false,reason:'training_local_unavailable'}:{ok:true,contractVersion:'training-demo-queue.v1',annotationId:body.annotationId,annotationDigest:body.annotationDigest,eventId:SOURCE_ID}};
 }) as typeof fetch;
 const flush=async()=>r.act(async()=>{await new Promise(resolve=>setTimeout(resolve,40));});
 try{
  await r.rerender({...sourceProps.get(r),familyId:RECORD});await flush();await r.click(r.getByText('Done teaching'));await r.click(r.getByText('Save feedback and return'));await flush();
  assert.match(r.text(),/1 of 2 notes confirmed in Coach/);assert.equal(r.calls.push.includes('/training/video-craft'),false,'partial success stays on annotation');
  assert.equal(annotations.size,2);assert.equal(queues,2);await r.click(r.getByText('Save feedback and return'));await flush();
  assert.equal(annotations.size,2);assert.equal(queues,4);assert.equal(queueKeys[1],queueKeys[3],'the unconfirmed queue write uses the same retry identity');
  assert.equal(r.calls.push.at(-1),'/training/video-craft');assert.equal(h.calls.some(c=>['annotate','accept'].includes(c.operation)),false);
 }finally{r.cleanup();}
});

test('an uninserted voice transcript blocks source replacement just like typed unsaved feedback',async()=>{
 const h=harness({recording:true,previewImage:VALID_FRAME}),nativeCalls:any[]=[],requests:any[]=[];let voiceAttach:any;
 const moment={momentId:QUESTION,startMs:1000,endMs:1000,region:null,card:{whatToDo:'A previously saved note.',why:'',insteadOf:'',howToCheck:'',whenNot:''},createdAt:'2026-11-11T12:00:00.000Z'};
 const summary={recordingId:RECORD,title:'My demonstration',origin:'recorded',state:'ready',failureReason:null,createdAt:moment.createdAt,durationMs:5000,sizeBytes:50000,width:1600,height:900,hasMicrophone:true,hasPointerTrack:false,momentCount:1};
 Object.assign(h.bridge,{reviewRecorderContractVersion:'2',trainingRecordingLibraryContractVersion:'1',trainerCommentaryContractVersion:'1',reviewRecorder:async(op:string,args:any)=>{
  nativeCalls.push({op,args});if(op==='startVoiceNote'){voiceAttach=args.attach;return {ok:true,voiceNoteId:SOURCE_ID};}
  if(op==='getVoiceNote')return {ok:true,voiceNote:{voiceNoteId:SOURCE_ID,state:'ready',attach:voiceAttach,sha256:DIGEST,durationMs:1000,failureReason:null}};
  if(op==='transcribeVoiceNote')return {ok:true,transcript:{text:'Keep this spoken explanation.',voiceNoteSha256:DIGEST,digest:DIGEST}};
  return op==='get'?{ok:true,recording:{...summary,pointerTrack:null,moments:[moment]}}:op==='list'?{ok:true,recordings:[summary],library:{usedBytes:50000,limitBytes:10000000000}}:op==='status'?{ok:true,active:null}:op==='preview'?{ok:true,mime:'video/mp4',url:'implexa-artifact://preview/abcdefghijklmnop0123456789',token:'abcdefghijklmnop0123456789'}:{ok:true};
 },revokeArtifactPreview:async()=>({ok:true})});
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',ownerId:RECORD,initialRecordingId:RECORD,recentRuns:[{id:QUESTION,date:'2026-11-11T12:00:00Z',status:'Done',artifact:null}]},{bridge:h.bridge});
 const prior=r.window.fetch;r.window.fetch=(async(url:string,init:RequestInit={})=>{requests.push({url,init});if(String(url).includes('/run-review?'))return {ok:false,json:async()=>({ok:false})};return prior(url,init);}) as typeof fetch;
 try{
  await r.click(r.document.querySelector('.recording-moment-select')!);assert.ok(r.document.querySelector('.recording-moment.is-selected'));await r.click(r.document.querySelector('button[aria-label="Add a voice note"]')!);await r.act(async()=>{await new Promise(resolve=>setTimeout(resolve,25));});
  assert.equal((r.document.querySelector('[aria-label="Voice note transcript"]') as HTMLTextAreaElement)?.value,'Keep this spoken explanation.');
  const sameTranscript=r.document.querySelector('[aria-label="Voice note transcript"]');await r.click(r.getByText('← Train'));await r.click(r.getByText('Keep editing'));assert.ok(r.document.querySelector('[aria-label="Voice note transcript"]')===sameTranscript,'step navigation does not remount pending voice feedback');
  assert.equal(r.document.querySelector('#training-recent-results'),null);assert.equal(r.document.querySelector('#training-companion'),null);
  assert.equal((r.document.querySelector('[aria-label="Voice note transcript"]') as HTMLTextAreaElement)?.value,'Keep this spoken explanation.');
  assert.equal(requests.some(x=>String(x.url).includes('/run-review?')),false);assert.equal(nativeCalls.filter(c=>c.op==='transcribeVoiceNote').length,1);
  assert.equal((r.getByText('Done teaching') as HTMLButtonElement).disabled,true,'pending voice cannot be lost through Done');
  await r.click(r.getByText('Dismiss voice note'));assert.equal(nativeCalls.filter(c=>c.op==='startVoiceNote').length,1);
 }finally{r.cleanup();}
});

test('image voice commentary can be inserted while its own pending state guards source switching',async()=>{
 const h=harness({previewImage:VALID_FRAME}),nativeCalls:any[]=[];let voiceAttach:any;
 Object.assign(h.bridge,{trainerCommentaryContractVersion:'1',reviewRecorder:async(op:string,args:any)=>{
  nativeCalls.push({op,args});if(op==='startVoiceNote'){voiceAttach=args.attach;return {ok:true,voiceNoteId:QUESTION};}
  if(op==='getVoiceNote')return {ok:true,voiceNote:{voiceNoteId:QUESTION,state:'ready',attach:voiceAttach,sha256:DIGEST,durationMs:1000,failureReason:null}};
  if(op==='transcribeVoiceNote')return {ok:true,transcript:{text:'Show the relationship clearly.',voiceNoteSha256:DIGEST,digest:DIGEST}};
  return {ok:true};
 }});
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',ownerId:RECORD},{bridge:h.bridge});
 try{
  await chooseDirectUpload(r);await r.click(r.document.querySelector('button[aria-label="Add a voice note"]')!);await r.act(async()=>{await new Promise(resolve=>setTimeout(resolve,25));});
  const slider=r.document.querySelector('[aria-label="Training video frame"]') as HTMLInputElement,openFrame=r.getByText('Open this frame') as HTMLButtonElement;assert.ok(slider);assert.equal(slider.disabled,true,'the selected frame cannot unmount pending voice feedback');assert.equal(openFrame.disabled,true);const previews=h.calls.filter(call=>call.operation==='preview').length;await r.click(openFrame);assert.equal(h.calls.filter(call=>call.operation==='preview').length,previews);assert.equal((r.document.querySelector('[aria-label="Voice note transcript"]') as HTMLTextAreaElement).value,'Show the relationship clearly.');
  const insert=[...r.document.querySelectorAll('button')].find(button=>button.textContent==='Add to this note')!;assert.ok(insert);assert.equal(insert.disabled,false,'voice pending guards navigation, not its own insertion');
  await r.click(insert);assert.equal((r.document.querySelector('[aria-label="Your feedback on this image"]') as HTMLTextAreaElement).value,'Show the relationship clearly.');
  assert.equal(h.calls.some(c=>['recording','annotate','accept'].includes(c.operation)),false);
 }finally{r.cleanup();}
});

test('uploaded reference narration stays context until explicitly marked as my narrated demonstration',async()=>{
 const h=harness({recording:true,previewImage:VALID_FRAME}),nativeCalls:any[]=[];
 const summary={recordingId:RECORD,title:'Uploaded reference',origin:'imported',state:'ready',failureReason:null,createdAt:'2026-11-11T12:00:00.000Z',durationMs:5000,sizeBytes:50000,width:1600,height:900,hasMicrophone:true,hasPointerTrack:false,momentCount:0};
 Object.assign(h.bridge,{reviewRecorderContractVersion:'2',trainingRecordingLibraryContractVersion:'1',reviewRecorder:async(op:string,args:any)=>{
  nativeCalls.push({op,args});return op==='get'?{ok:true,recording:{...summary,pointerTrack:null,moments:[]}}:op==='list'?{ok:true,recordings:[summary],library:{usedBytes:50000,limitBytes:10000000000}}:op==='status'?{ok:true,active:null}:op==='preview'?{ok:true,mime:'video/mp4',url:'implexa-artifact://preview/abcdefghijklmnop0123456789',token:'abcdefghijklmnop0123456789'}:{ok:true};
 },revokeArtifactPreview:async()=>({ok:true})});
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',ownerId:RECORD,initialRecordingId:RECORD},{bridge:h.bridge});
 try{
  const analysis=r.getByText('Find learnings in my narration') as HTMLButtonElement;assert.equal(analysis.disabled,true);assert.equal((r.getByText('Done teaching') as HTMLButtonElement).disabled,true);
  const consent=r.getByText('This is my narrated demonstration').closest('label')!.querySelector('input')!;assert.equal(consent.checked,false);await r.click(consent);
  assert.equal(analysis.disabled,false);assert.equal(h.calls.some(c=>['selectRecording','recording','annotate','accept'].includes(c.operation)),false);
  await r.click(analysis);assert.ok(r.document.querySelector('[role="dialog"][aria-label="Find learnings in this recording?"]'));
  assert.equal(h.calls.some(c=>['selectRecording','recording','annotate','accept'].includes(c.operation)),false,'the separate analysis confirmation is still needed');
 }finally{r.cleanup();}
});

test('video upload requests owner-bound playback only with the advertised contract and opens the same recorder player',async()=>{
 for(const [contract,pickFirst] of [[undefined,false],['2',false],['1',false],['1',true]] as const){
  const h=harness({recording:true,previewImage:VALID_FRAME}),original=h.bridge.trainingLocal;
  Object.assign(h.bridge,{reviewRecorderContractVersion:'2',...(contract===undefined?{}:{trainingUploadPlaybackContractVersion:contract}),
   ...(pickFirst?{trainingUploadPickerContractVersion:'1'}:{}),reviewRecorder:async(op:string)=>{
   const uploaded={recordingId:QUESTION,title:'Uploaded example',origin:'imported',state:'ready',failureReason:null,createdAt:'2026-11-11T12:00:00Z',durationMs:5000,sizeBytes:50000,width:1600,height:900,hasMicrophone:true,hasPointerTrack:false,momentCount:0};
   return op==='get'?{ok:true,recording:{...uploaded,pointerTrack:null,moments:[]}}:op==='list'?{ok:true,recordings:[uploaded],library:{usedBytes:50000,limitBytes:10000000000}}:op==='status'?{ok:true,active:null}:op==='preview'?{ok:true,mime:'video/mp4',url:'implexa-artifact://preview/abcdefghijklmnop0123456789',token:'abcdefghijklmnop0123456789'}:{ok:true};
  },revokeArtifactPreview:async()=>({ok:true})});
  h.bridge.trainingLocal=async(op,args)=>{
   const result=await original(op,args);
   if(op==='pickUpload')return {ok:true,selectionToken:TOKEN};
   return op==='select'&&contract==='1'?{...result,recordingId:QUESTION,playback:{available:true}}:result;
  };
  const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',ownerId:RECORD},{bridge:h.bridge});
  try{
   await chooseDirectUpload(r);const selected=h.calls.find(call=>call.operation==='select')!;
   assert.equal(selected.args.expectedOwnerId,contract==='1'?RECORD:undefined);assert.equal(Object.hasOwn(selected.args,'expectedOwnerId'),contract==='1');
   assert.equal(selected.args.selectionToken,pickFirst?TOKEN:undefined);
   if(pickFirst)assert.deepEqual(h.calls.filter(c=>['pickUpload','scope','select'].includes(c.operation)).map(c=>c.operation),
    ['pickUpload','scope','select','scope','scope'],'start the native picker before the first backend check');
   assert.equal(Boolean(r.document.querySelector('#recording-annotation')),contract==='1','the returned recording opens the existing RecordingPlayer only in playback mode');
   if(contract==='1'){assert.ok(r.document.querySelector('#recording-annotation video'));assert.match(r.text(),/This is my narrated demonstration/);assert.equal(h.calls.some(c=>c.operation==='preview'),false,'no separate still-frame path runs after a verified playback import');}
   else assert.ok(r.document.querySelector('[aria-label="Teach from an image"]'),'older Desktop retains the explicit frame fallback');
   assert.equal(h.calls.some(c=>['recording','annotate','accept','selectRecording'].includes(c.operation)),false);assert.ok(r.calls.push.at(-1)?.startsWith('/training/video-craft/annotate/'));
  }finally{r.cleanup();}
 }
});

test('cancelling the new picker avoids the training check and creates no session',async()=>{
 const h=harness(),original=h.bridge.trainingLocal;
 Object.assign(h.bridge,{trainingUploadPickerContractVersion:'1'});
 h.bridge.trainingLocal=async(op,args)=>{
  const result=await original(op,args);
  if(op==='home')result.home!.recentSessions=[];
  if(op==='pickUpload')return {ok:false,reason:'selection_cancelled'};
  return result;
 };
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',ownerId:RECORD},{bridge:h.bridge});
 try{
  await r.click(r.getByText('↑ Upload'));
  assert.match(r.document.querySelector('[role="dialog"]')?.textContent||'',/MP4, MOV, PNG/);
  await r.click(r.document.querySelector('[role="dialog"] input')!);
  await r.click(r.getByText('Choose file & find learnings'));
  assert.equal(h.calls.filter(c=>c.operation==='pickUpload').length,1);
  assert.equal(h.calls.some(c=>['scope','select','create'].includes(c.operation)),false);
  assert.ok(r.getByText('↑ Upload'));
 }finally{r.cleanup();}
});

test('upload analysis shows progress, falls back to screenshots, and keeps learning review explicit',async()=>{
 for(const spoken of [true,false]){
  const h=harness({recording:true,previewImage:VALID_FRAME}),original=h.bridge.trainingLocal;
  const localAnalysis=Promise.withResolvers<void>(),home=Promise.withResolvers<any>(),requests:any[]=[];
  const summary={recordingId:QUESTION,title:'Uploaded example',origin:'imported',state:'ready',failureReason:null,
   createdAt:'2026-11-11T12:00:00Z',durationMs:5000,sizeBytes:50000,width:1600,height:900,hasMicrophone:true,hasPointerTrack:false,momentCount:0};
  Object.assign(h.bridge,{reviewRecorderContractVersion:'2',trainingUploadPlaybackContractVersion:'1',trainingIntakeScopeContractVersion:'1',
   reviewRecorder:async(op:string)=>op==='get'?{ok:true,recording:{...summary,pointerTrack:null,moments:[]}}:op==='list'?{ok:true,recordings:[summary],library:{usedBytes:50000,limitBytes:10000000000}}:op==='status'?{ok:true,active:null}:op==='preview'?{ok:true,mime:'video/mp4',url:'implexa-artifact://preview/abcdefghijklmnop0123456789',token:'abcdefghijklmnop0123456789'}:{ok:true},
   revokeArtifactPreview:async()=>({ok:true})});
  const segments=[{index:0,startMs:0,endMs:5000,text:'Use a visual to explain the relationship.'}];
  h.bridge.trainingLocal=async(op,args)=>{
   if(op==='home')return home.promise;
   if(op==='scope'&&!args.sessionId)return {ok:true,scope:{agent:{name:'Video craft',currentVersionId:VERSION_A},
     session:{sessionId:SESSION,baseVersionId:VERSION_A,terminal:false}}};
   if(op==='list')return {ok:false,reason:'training_local_unavailable'};
   const result=await original(op,args);
   if(op==='select')return {...result,recordingId:QUESTION,playback:{available:true},sessionId:SESSION,baseVersionId:VERSION_A,
     sourceReferenceDigest:DIGEST,metadata:{sha256:SOURCE_DIGEST,mediaType:'video/mp4',durationMs:5000,width:1600,height:900}};
   if(op==='annotate')return {...result,savedDecision:{...decision('draft'),decision:args.decision,
     content:{...decision('draft').content,anchor:{startMs:args.timeMs}}}};
   if(op==='accept')return {...result,receiptDigest:DIGEST};
   if(op==='recording'){
    await localAnalysis.promise;
    return spoken?{ok:true,manifest:{sourceId:SOURCE_ID,sourceSha256:SOURCE_DIGEST,targetVersionId:VERSION_A},
     segments,storyboard:[],manifestId:QUESTION,manifestDigest:DIGEST}:{ok:false,reason:'training_recording_no_speech'};
   }
   return result;
  };
  const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',ownerId:RECORD},{bridge:h.bridge});
  Object.defineProperty(r.window,'crypto',{value:globalThis.crypto,configurable:true});Object.assign(r.window,{TextEncoder});
  const previous=r.window.fetch;
  r.window.fetch=(async(url:string,init:RequestInit={})=>{
   if(!String(url).includes('/teaching-suggestion?'))return previous(url,init);
   const b=JSON.parse(String(init.body));requests.push(b);
   const common={sourceId:SOURCE_ID,sourceSha256:SOURCE_DIGEST,targetVersionId:VERSION_A};
   if(b.mode==='recording-locate')return {ok:true,json:async()=>({ok:true,status:'located',excerptId:QUESTION,excerptDigest:DIGEST,
    excerpt:{...common,startIndex:0,endIndex:0,startMs:0,endMs:5000,text:segments[0].text,segments},
    intakePlan:{contractVersion:'training-intake-plan.v1',versionId:VERSION_A,planId:QUESTION,planDigest:DIGEST,
     changes:[{kind:'step_change',stepOrder:2,instruction:'Add a sound effects pass before rendering.',toolName:null,toolId:null,accessModes:[],
      method:{access:'browser',website:'pixabay.com',tool:'Pixabay',actions:['Choose Music or Sound Effects.','Search for the required sound.','Preview and download a match.']}}]}})};
   if(b.action==='link')return {ok:true,json:async()=>({ok:true,event:'recording_teaching_linked',detail:{recordId:b.recordId,
    recordDigest:b.expectedRecordDigest,parentId:b.suggestionId,parentDigest:b.suggestionDigest}})};
   const frames=b.frames.map(({timeMs,frameSha256}:any)=>({timeMs,frameSha256}));
   const result={ok:true,status:'suggested',fields:SUGGESTION_FIELDS,reason:'',frameIndex:1};
   if(b.mode==='recording-frames-only')return {ok:true,json:async()=>({...result,contractVersion:'training-recording-frames-suggestion.v1',binding:{...common,frames}})};
   return {ok:true,json:async()=>({...result,contractVersion:'training-teaching-suggestion.v4',requestId:QUESTION,model:'claude-haiku-5-5',
    suggestionId:QUESTION,suggestionDigest:DIGEST,sources:{chosen:'observed_frame',why:'inferred_from_recognized_narration',process:'transferable_guidance',desiredBehavior:'transferable_guidance'},
    binding:{...common,excerptId:QUESTION,excerptDigest:DIGEST,frames}})};
  }) as typeof fetch;
  try{
   await r.click(r.getByText('↑ Upload'));
   assert.equal(requests.length,0);
   await r.click(r.document.querySelector('[role="dialog"] input')!);
   await r.click(r.getByText('Choose file & find learnings'));
   assert.match(r.text(),/Analyzing narration/);
   assert.equal(requests.length,0);
   assert.equal(h.calls.some(c=>c.operation==='create'||c.operation==='list'),false);
   await r.act(async()=>{home.resolve({ok:false,reason:'training_unavailable'});});
   await r.act(async()=>{localAnalysis.resolve();await new Promise(resolve=>setTimeout(resolve,45));});
   const panel=r.document.querySelector('[aria-label="Suggested learning from your recording"]')!;
   assert.match(panel.textContent||'',spoken?/From your narration/:/Inferred from screenshots/);
   assert.deepEqual(requests.map(body=>body.mode),spoken?['recording-locate','recording-draft']:['recording-frames-only']);
   assert.equal(requests[0].methodContract,'training-recorded-method.v1');
   if(spoken){
    assert.equal(requests[0].intakeContract,'training-intake-plan.v1');
    const plan=r.document.querySelector('[aria-label="Suggested agent changes"]');
    assert.match(plan?.textContent||'',/Add a sound effects pass before rendering/);
    assert.match(plan?.textContent||'',/Browser · Pixabay · pixabay\.com or an equivalent/);
    assert.deepEqual(Array.from(plan!.querySelectorAll('ol li')).map(item=>item.textContent),
     ['Choose Music or Sound Effects.','Search for the required sound.','Preview and download a match.']);
    assert.ok(Array.from(plan!.querySelectorAll('button')).find(b=>b.textContent==='Request selected changes')?.disabled);
   }
   assert.equal(h.calls.some(call=>call.operation==='annotate'||call.operation==='accept'),false);
   await r.click(r.getByText('Edit learning'));
   const wording=Array.from(panel.querySelectorAll('label')).find(label=>label.textContent?.includes('What your agent should do'))!.querySelector('textarea')!;
   await setTextarea(r,wording,'Use a concise visual cue.');
   await r.click(r.getByText('Review & accept'));
   assert.equal((h.calls.find(call=>call.operation==='annotate')!.args.decision as any).desiredBehavior,'Use a concise visual cue.');
   assert.equal(h.calls.some(call=>call.operation==='accept'),false);
   assert.equal(h.calls.some(call=>call.operation==='list'),false);
   if(spoken){
    await r.click(r.getByText(/I reviewed this exact frame and decision/).querySelector('input')!);
    await r.click(r.getByText('Accept this exact decision'));
    assert.equal(h.calls.filter(call=>call.operation==='accept').length,1);
    assert.equal(h.calls.some(call=>call.operation==='list'),false);
   }else{
    await r.click(r.getByText('Close evidence review'));
    const media=r.document.querySelector('[aria-label="Screenshots from your recording"]')!;
    assert.equal(media.querySelectorAll('img').length,3);
    await r.click(media.querySelector('button')!);
    assert.ok(r.document.querySelector('[id$="-feedback"]'));
   }
  }finally{localAnalysis.resolve();r.cleanup();}
 }
});

test('contextual review preserves draft selection and requires final Apply confirmation',async()=>{
 const h=harness({previewImage:VALID_FRAME}),original=h.bridge.trainingLocal;h.bridge.trainingLocal=async(operation,args)=>{const result:any=await original(operation,args);if(operation==='list'&&result.sources?.[0]){const first=result.sources[0].decisions[0];first.content.derivatives=[{sha256:DIGEST}];result.sources[0].decisions=[first,{...first,recordId:QUESTION,decision:{...first.decision,why:'A second precise judgment.'}}];}return result;};
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',ownerId:RECORD},{bridge:h.bridge});r.window.requestAnimationFrame=callback=>r.window.setTimeout(()=>callback(0),0);r.window.Element.prototype.scrollIntoView=()=>{};
 try{assert.equal(r.document.querySelector('[aria-label="Training steps"]'),null);assert.ok(r.getByText('Show it'));const playing=r.document.createElement('video');let paused=0;Object.defineProperty(playing,'paused',{get:()=>false});playing.pause=()=>{paused++;};r.document.querySelector('#main-content')!.append(playing);assert.ok(r.getByText('Review training →').closest('.training-recovery-details'),'the prior batch-review path remains in saved work');await r.click(r.getByText('Review training →'));assert.equal(paused,1,'leaving Teach pauses hidden playback without touching native voice capture');playing.remove();const review=r.document.querySelector('[aria-label="Review proposed visual training"]')!;assert.ok(review.closest('[hidden]')===null);const boxes=[...review.querySelectorAll('input[type=checkbox]')] as HTMLInputElement[];assert.equal(boxes.length,2);await r.click(boxes[1]);await r.click(r.getByText('Continue to Apply & Test'));assert.ok(review.closest('[hidden]'));const apply=r.document.querySelector('[aria-label="Selected training to apply"]')!;assert.ok(apply.closest('[hidden]')===null);assert.match(apply.textContent||'',/1 visual lesson selected/);await r.click([...apply.querySelectorAll('button')].find(button=>button.textContent==='Apply selected lesson')!);const modal=r.document.querySelector('[role="dialog"][aria-label="Apply these lessons?"]')!;assert.ok(modal);assert.ok(modal.closest('[hidden]')===null);assert.equal(modal.querySelectorAll('li').length,1);assert.doesNotMatch(modal.textContent||'',/second precise/);await r.click(r.getByText('Keep reviewing'));await r.click(r.getByText('Review selection'));assert.equal(boxes[1].checked,false);assert.equal(h.calls.some(call=>call.operation==='accept'),false);}finally{r.cleanup();}
});

test('marked-result proposals stay on the full-page annotation and guard return until closed',async()=>{
 const h=harness({previewImage:VALID_FRAME}),original=h.bridge.trainingLocal,frameSha=createHash('sha256').update(Buffer.from(VALID_FRAME.split(',')[1],'base64')).digest('hex');
 const artifact={id:TOKEN,runId:QUESTION,relativePath:'out/final.mp4',role:'final_output',status:'validated',sha256:SOURCE_DIGEST,sizeBytes:100,mtime:null,validatedAt:null};
 const issue={id:RECORD,sessionId:NEW_SESSION,runId:QUESTION,artifactId:TOKEN,kind:'visual',anchor:{version:2,type:'visual_spatial',observedArtifactId:TOKEN,observedArtifactSha256:SOURCE_DIGEST,intent:{mode:'change_observed_artifact'},temporal:{startMs:1000,endMs:null},geometry:{kind:'point',coordinateSpace:'normalized_visual_content_v1',x:.2,y:.2,width:null,height:null},sourceFrame:{visualWidth:1,visualHeight:1}},anchorDigest:DIGEST,body:'Make the relationship clearer.',status:'draft',purpose:'training',submittedRequestId:null,createdAt:'2026-11-11T12:00:00Z',updatedAt:null};
 const binding={sourceId:SOURCE_ID,reviewSessionId:NEW_SESSION,issueId:RECORD,evidenceId:VERSION_B,expectedActiveVersionId:VERSION_A,issueDigest:DIGEST,anchorDigest:DIGEST,artifactSha256:SOURCE_DIGEST,evidenceSha256:frameSha};
 Object.assign(h.bridge,{trainingReviewMarkContractVersion:'1'});h.bridge.trainingLocal=async(operation,args)=>operation==='readReviewMarkEvidence'?{ok:true,contractVersion:'training-review-mark-evidence.v1',binding,evidence:{evidenceId:VERSION_B,sha256:frameSha,sizeBytes:Buffer.from(VALID_FRAME.split(',')[1],'base64').length,width:1,height:1,mediaType:'image/png',timeMs:1000},feedback:issue.body,source:{runId:QUESTION,artifactId:TOKEN,sourceRole:'same_agent_prior_work'},image:VALID_FRAME}:original(operation,args);
 const requests:any[]=[],r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',ownerId:RECORD,recentRuns:[{id:QUESTION,date:'2026-11-11T12:00:00Z',status:'Done',artifact:null}]},{bridge:h.bridge});Object.assign(r.window,{TextEncoder});r.window.requestAnimationFrame=callback=>r.window.setTimeout(()=>callback(0),0);r.window.Element.prototype.scrollIntoView=()=>{};
 const prior=r.window.fetch;r.window.fetch=(async(url:string,init:RequestInit={})=>{requests.push({url,init});if(String(url).includes('/run-review?'))return {ok:true,json:async()=>({ok:true,contractVersion:'training-run-review.v1',review:{runId:QUESTION,trainingSlug:'video-craft',agentName:'Video craft',artifacts:[artifact],production:null,issues:[issue],session:{id:NEW_SESSION,runId:QUESTION,selectedArtifactId:TOKEN,state:'draft',submittedRequestId:null,submittedIssueIds:null,compiledBrief:null,acceptedAt:null},reviewArtifacts:[],sources:{issues:'ready',artifacts:'ready',session:'ready',evidence:'ready',reviewer_resolutions:'ready',review_artifacts:'ready'},isApprovalHold:false}})};if(String(url).includes('review-mark?'))return {ok:true,json:async()=>({ok:true,sourceId:SOURCE_ID})};if(String(url).includes('teaching-suggestion?'))return {ok:true,json:async()=>({ok:true,contractVersion:'training-teaching-suggestion.v7',model:'claude-haiku-5-5',binding,status:'insufficient',fields:null,reason:'Explain which relationship should be emphasized.',scopeSuggestion:null,sources:{chosen:'observed_frame',why:'trainer_preference',process:'transferable_guidance',desiredBehavior:'transferable_guidance'}})};return prior(url,init);}) as typeof fetch;
 const flush=()=>r.act(()=>new Promise(resolve=>setTimeout(resolve,20)));
 try{
  await r.click(r.document.querySelector('button[aria-label="Teach from latest result"]')!);await flush();
  await r.click(r.getByText('Apply coaching'));await flush();
  const initial=r.document.querySelector('[role="dialog"][aria-label="Review your coaching notes"]')!;assert.ok(initial);
  await r.click([...initial.querySelectorAll('button')].find(button=>button.textContent==='Prepare coaching')!);await flush();
  assert.ok(r.queryByText('Close proposals'));const writes=h.calls.filter(call=>['select','create'].includes(call.operation)).length;
  assert.equal(r.queryByText('↑ Upload'),null);await r.click(r.getByText('← Coach'));assert.ok(r.document.querySelector('[role="dialog"][aria-label="Leave without saving?"]'));await r.click(r.getByText('Keep editing'));
  assert.match(r.text(),/Make the relationship clearer/);assert.equal(h.calls.filter(call=>['select','create'].includes(call.operation)).length,writes);
  await r.click(r.getByText('Close proposals'));await r.click(r.getByText('← Coach'));assert.equal(r.calls.push.at(-1),'/training/video-craft');
 }finally{r.cleanup();}
});

test('saved sources and earlier-version recreation stay out of Teach and open only in History with closed details',async()=>{
 const {rendered,calls}=await renderedWith({currentVersion:VERSION_B,state:'accepted',includeCurrentSession:true});
 try{
  const history=rendered.document.getElementById('training-history')!;assert.equal(history.hidden,true);
  const earlier=rendered.getByText('Training from earlier versions').closest('details')!;assert.equal(earlier.open,false);assert.ok(earlier.className.includes('border-ink-800'));assert.doesNotMatch(earlier.className,/border-brand/);
  await rendered.click(rendered.getByText('Questions & history'));assert.equal(history.hidden,false);
  assert.equal(rendered.getByText('Saved sources & original decisions').closest('details')!.open,false);
  assert.match(rendered.text(),/Add the original video or image above/);
  assert.equal(calls.some(call=>['select','annotate','accept'].includes(call.operation)),false);
  await rendered.click(rendered.getByText('Questions & history'));assert.equal(history.hidden,true);
 }finally{rendered.cleanup();}
});

test('preserved work is actionable from the training home without technical details',async()=>{
 const {rendered,calls}=await renderedWith({failedDrafts:[{token:TOKEN,retryable:true,reason:'training_network_unavailable'}]});
 try{
  assert.equal(rendered.document.querySelector('[aria-label="Training steps"]'),null);
  await rendered.click(rendered.getByText('Review saved work'));
  assert.ok(rendered.getByText('Show it'));
  assert.equal(rendered.document.getElementById('training-history')!.hidden,false);
  const draft=rendered.document.querySelector('[aria-label="Preserved source draft"]')!;assert.match(draft.textContent||'',/An upload did not finish/);assert.equal(draft.querySelector('details')!.open,false);
  await rendered.click(rendered.getByText('Retry upload'));assert.equal(calls.filter(call=>call.operation==='register').length,1);
 }finally{rendered.cleanup();}
});


test('readiness warning links directly to earlier training without recreating or applying it',async()=>{
 const {rendered:r,calls}=await renderedWith({currentVersion:VERSION_B,state:'accepted',includeCurrentSession:true,managerCoverage:coverage({readiness:'agent_update_required',reason:'manager_quality_coverage_unclassified_training',classified:false,coveredPairs:[],uncoveredPairs:[planningPair]})});
 r.window.requestAnimationFrame=callback=>r.window.setTimeout(()=>callback(0),0);r.window.Element.prototype.scrollIntoView=()=>{};
 try{
  assert.equal(r.document.getElementById('training-history')!.hidden,true);
  await r.click(r.getByText('Review training from earlier versions'));
  await r.act(()=>new Promise(resolve=>setTimeout(resolve,20)));
  assert.equal(r.document.getElementById('training-history')!.hidden,false);
  assert.equal(r.getByText('Training from earlier versions').closest('details')!.open,true);
  assert.equal(calls.some(call=>['annotate','accept'].includes(call.operation)),false);
 }finally{r.cleanup();}
});


test('question excerpts keep exact words and never guess a summary without an explicit marker',()=>{
 assert.equal(questionExcerpt('Context. Uncertain: close-up or a wider shot?'),'close-up or a wider shot?');
 assert.equal(questionExcerpt('Context. UNCERTAINTY: Use two panels?\nOther notes.'),'Use two panels?');
 const original='Do not remove the map. Should it appear beside the presenter?';
 assert.equal(questionExcerpt(original),original);
});

test('Answer opens a focused inline field and keeps separate unsent drafts when switching questions',async()=>{
 const h=await renderedWith(),r=h.rendered;
 try{
  const requests=questionTransport(r,h.calls,{page:questionPage([questionRow(),questionRow({id:SOURCE_ID,questionId:'related-choice',question:'Should the presenter stay larger?'})])});
  r.window.Element.prototype.scrollIntoView=()=>{};
  r.window.requestAnimationFrame=callback=>r.window.setTimeout(()=>callback(0),0);
  await r.click(r.getByText('Load recorded questions'));await r.click(r.getByText('Questions from your agent →'));
  const button=(id:string)=>r.document.getElementById(`answer-question-${id}`)!;
  const area=(id:string)=>r.document.getElementById(`question-answer-${id}`) as HTMLTextAreaElement;
  await r.click(button(QUESTION));assert.equal(r.document.activeElement,area(QUESTION));
  assert.equal(area(QUESTION).closest('[hidden]'),null);
  await setTextarea(r,area(QUESTION),'Keep the presenter close up.');
  await r.click(button(SOURCE_ID));assert.equal(area(SOURCE_ID).value,'');
  await setTextarea(r,area(SOURCE_ID),'Use a wider shot here.');
  await r.click(button(QUESTION));assert.equal(area(QUESTION).value,'Keep the presenter close up.');
  assert.equal(requests.some(request=>request.body),false);
  await r.click(r.getByText('Use this answer'));assert.match(r.text(),/Add visual context to your answer/);
  assert.equal((button(SOURCE_ID) as HTMLButtonElement).disabled,true);
  await r.click(r.getByText('Cancel lesson draft'));await r.click(button(QUESTION));
  assert.equal(area(QUESTION).value,'Keep the presenter close up.');
  assert.equal(h.calls.some(call=>call.operation==='annotate'||call.operation==='accept'),false);
 }finally{r.cleanup();}
});

test('a failed answer link is retryable on its own card without creating or accepting a second lesson',async()=>{
 const h=await renderedWith(),r=h.rendered;
 try{
  const requests=questionTransport(r,h.calls,{firstFailure:true});
  await prepareAnswer(r);
  r.window.Element.prototype.scrollIntoView=()=>{};
  r.window.requestAnimationFrame=callback=>r.window.setTimeout(()=>callback(0),0);
  await r.click(r.getByText('Questions from your agent →'));
  await r.click(r.getByText('Annotate source'));await r.click(r.getByText('Preview this exact frame'));
  await fillManualTeaching(r);await r.click(r.getByText('Save decision draft'));
  const retry=r.getByText('Retry saving this answer');assert.equal(retry.closest('[hidden]'),null);
  await r.click(retry);
  assert.equal(requests.filter(request=>request.body).length,2);
  assert.equal(h.calls.filter(call=>call.operation==='annotate').length,1);
  assert.equal(h.calls.some(call=>call.operation==='accept'),false);
 }finally{r.cleanup();}
});

test('refresh can replace the owning question without stranding a prepared answer',async()=>{
 const h=await renderedWith(),r=h.rendered;
 try{
  const page=questionPage([questionRow(),questionRow({id:SOURCE_ID,questionId:'older-choice',question:'Should the presenter stay wider?'})]);
  const requests=questionTransport(r,h.calls,{page});
  r.window.Element.prototype.scrollIntoView=()=>{};r.window.requestAnimationFrame=callback=>r.window.setTimeout(()=>callback(0),0);
  await r.click(r.getByText('Load recorded questions'));await r.click(r.getByText('Questions from your agent →'));
  await r.click(r.document.getElementById(`answer-question-${SOURCE_ID}`)!);
  await setTextarea(r,r.document.getElementById(`question-answer-${SOURCE_ID}`)!,'Use a wider view.');
  await r.click(r.getByText('Use this answer'));
  page.items=[questionRow()];await r.click(r.getByText('Refresh recorded questions'));
  const pending=r.document.querySelector('[aria-label="Your answer in progress"]')!;
  assert.ok(pending);assert.equal(pending.closest('[hidden]'),null);assert.match(pending.textContent!,/Use a wider view/);
  await r.click(r.getByText('Cancel lesson draft'));
  assert.equal((r.document.getElementById(`answer-question-${QUESTION}`) as HTMLButtonElement).disabled,false);
  assert.equal(requests.some(request=>request.body),false);
 }finally{r.cleanup();}
});

test('version changes clear open answer state and do not rekey old wording into the new version',async()=>{
 for(const prepared of [false,true]){
  const h=await renderedWith(),r=h.rendered;
  try{
   const page=questionPage();const requests=questionTransport(r,h.calls,{page});
   await r.click(r.getByText('Load recorded questions'));
   await r.click(r.document.getElementById(`answer-question-${QUESTION}`)!);
   await setTextarea(r,r.document.getElementById(`question-answer-${QUESTION}`)!,'This is wording for the old version.');
   if(prepared)await r.click(r.getByText('Use this answer'));
   h.setCurrentVersion(VERSION_B);page.activeVersionId=VERSION_B;
   await r.click(r.getByText('Annotate source'));assert.match(r.text(),/active agent version changed|agent.*changed/i);await r.click(r.getByText('← Train'));
   assert.equal(r.document.getElementById(`question-answer-${QUESTION}`),null);
   assert.equal(r.queryByText('Cancel lesson draft'),null);
   await r.click(r.getByText('Load recorded questions'));
   await r.click(r.document.getElementById(`answer-question-${QUESTION}`)!);
   assert.equal((r.document.getElementById(`question-answer-${QUESTION}`) as HTMLTextAreaElement).value,'');
   assert.equal(requests.some(request=>request.body),false);
  }finally{r.cleanup();}
 }
});

test('a pending answer link stays visible with an explanation when its agent version changes',async()=>{
 const h=await renderedWith(),r=h.rendered;
 try{
  const page=questionPage();questionTransport(r,h.calls,{page,firstFailure:true});await prepareAnswer(r);
  await r.click(r.getByText('Annotate source'));await r.click(r.getByText('Preview this exact frame'));
  await fillManualTeaching(r);await r.click(r.getByText('Save decision draft'));
  h.setCurrentVersion(VERSION_B);page.activeVersionId=VERSION_B;
  await r.click(r.getByText('Preview this exact frame'));
  const pending=r.document.querySelector('[aria-label="Your answer in progress"]')!;
  assert.ok(pending);assert.equal(pending.closest('[hidden]'),null);
  assert.match(pending.textContent!,/agent changed after this lesson draft was saved/i);
  assert.equal((r.getByText('Retry saving this answer') as HTMLButtonElement).disabled,true);
  assert.equal(h.calls.filter(call=>call.operation==='annotate').length,1);
 }finally{r.cleanup();}
});


test('initial suggestions read failure stays visible and retry recovers without an empty section',async()=>{
 const h=harness();let reads=0;
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',ownerId:SOURCE_ID},{bridge:h.bridge,fetch:(async(url:any)=>{
  if(String(url).includes('/agent-training/questions?')){reads++;return {ok:reads>1,json:async()=>reads>1?questionPage([]):{ok:false}};}
  return {ok:true,json:async()=>({ok:true,contractVersion:'training-chat.v1',canSend:false,turns:[],totalTurns:0})};
 }) as typeof fetch});
 try{
  const retry=r.getByText('Retry training suggestions');assert.equal(retry.closest('[hidden]'),null);
  assert.ok(r.getByText('Training suggestions couldn’t load.'));assert.equal(reads,1);
  assert.equal(r.document.querySelector('[aria-labelledby=training-opportunities-heading]'),null);
  await r.click(retry);assert.equal(reads,2);assert.equal(r.queryByText('Retry training suggestions'),null);
  assert.equal(r.document.querySelector('[aria-labelledby=training-opportunities-heading]'),null);
  assert.equal(h.calls.some(c=>['annotate','accept','delivery'].includes(c.operation)),false);
 }finally{r.cleanup();}
});


test('historical list cannot replace active training continuity or create an unneeded session', async () => {
  const adopted={contractVersion:'manager-training-successor-adoption-preview.v1',sourceWorkflowVersionId:VERSION_A,targetWorkflowVersionId:VERSION_B,
    eligibleRecordCount:1,alreadyAdoptedRecordCount:1,newlyAdoptableRecordCount:0,eligibleRouteCount:2,readiness:'already_adopted',reason:null};
  const { rendered, calls }=await renderedWith({currentVersion:VERSION_B,state:'accepted',activeRequirements:requirements(VERSION_B),
    sessionRequirements:requirements(VERSION_A),successorAdoption:adopted});
  try {
    assert.match(rendered.text(),/Earlier training carried forward/);
    assert.doesNotMatch(rendered.text(),/cannot select those records|re-select the exact source|Review training for this update/);
    assert.equal(rendered.queryByText('Start successor training session'),null);
    assert.equal(calls.some(call=>['create','accept','annotate','revoke'].includes(call.operation)),false);
  } finally {rendered.cleanup();}
});

test('Continue training opens a current parent-linked session without recreating compatible examples',async()=>{
 for(const carried of [true,false]){
  const proof={contractVersion:'manager-training-successor-adoption-preview.v1',sourceWorkflowVersionId:VERSION_A,targetWorkflowVersionId:VERSION_B,
   eligibleRecordCount:1,alreadyAdoptedRecordCount:carried?1:0,newlyAdoptableRecordCount:carried?0:1,eligibleRouteCount:2,
   readiness:carried?'already_adopted':'adoption_available',reason:null};
  const h=await renderedWith({currentVersion:VERSION_B,state:'accepted',activeRequirements:requirements(VERSION_B),
   sessionRequirements:requirements(VERSION_A),successorAdoption:proof});
  const r=h.rendered,original=h.bridge.trainingLocal,posts:any[]=[];
  h.bridge.trainingLocal=async(op,args)=>{const result:any=await original(op,args);
   if(op==='list'&&(args as any).sessionId===NEW_SESSION)result.managerTrainingRequirements=requirements(VERSION_B);return result;};
  (r.window as any).__implexaBackend=(_path:string,init:any)=>{posts.push(init);
   Object.assign(proof,{readiness:'already_adopted',alreadyAdoptedRecordCount:1,newlyAdoptableRecordCount:0});
   return {ok:true,contractVersion:'manager-training-successor-adoption.v1',created:true,agentSlug:'video-craft',
    sourceWorkflowVersionId:VERSION_A,targetWorkflowVersionId:VERSION_B,adoptedRecordCount:1,adoptionReceiptIds:[SOURCE_ID],
    eligibleRouteCount:2,adoptionSetDigest:DIGEST,managerTrainingRequirements:requirements(VERSION_B)};};
  try{
   assert.ok(r.getByText('Continue training'));assert.equal(h.calls.some(c=>c.operation==='create'),false);
   await r.click(r.getByText('Continue training'));
   const creates=h.calls.filter(c=>c.operation==='create');assert.equal(creates.length,1);
   assert.equal(creates[0].args.parentSessionId,SESSION);assert.equal(posts.length,carried?0:1);
   if(!carried)assert.equal(posts[0].idempotencyKey,`training-continuity:v1:${VERSION_B}`);
   assert.equal(r.queryByText('Continue training'),null);
   assert.doesNotMatch(r.text(),/Recreate reviewed decisions|Start a new training session for the updated agent/);
   assert.equal(h.calls.some(c=>['select','annotate','accept'].includes(c.operation)),false);
  }finally{r.cleanup();}
 }
});

test('Continue training refuses stale compatibility even when mandatory coverage is ready',async()=>{
 for(const mode of ['incompatible','empty','unknown']){
  const proof:any={contractVersion:'manager-training-successor-adoption-preview.v1',sourceWorkflowVersionId:VERSION_A,targetWorkflowVersionId:VERSION_B,
   eligibleRecordCount:1,alreadyAdoptedRecordCount:0,newlyAdoptableRecordCount:1,eligibleRouteCount:2,readiness:'adoption_available',reason:null};
  const h=await renderedWith({currentVersion:VERSION_B,state:'accepted',activeRequirements:requirements(VERSION_B),sessionRequirements:requirements(VERSION_A),successorAdoption:proof});
  const r=h.rendered;let posts=0;(r.window as any).__implexaBackend=()=>{posts++;throw Error('must not adopt stale proof');};
  try{
   const continueButton=r.getByText('Continue training');
   Object.assign(proof,mode==='unknown'?{readiness:'broken'}:{readiness:'not_compatible',reason:mode==='empty'?'training_successor_no_eligible_records':'task_identity_changed',eligibleRecordCount:0,alreadyAdoptedRecordCount:0,newlyAdoptableRecordCount:0,eligibleRouteCount:0});
   await r.click(continueButton);
   assert.equal(h.calls.some(c=>c.operation==='create'),false);assert.equal(posts,0);
   assert.equal(r.queryByText('Earlier training carried forward'),null);assert.ok(r.queryByText('Check training status'));
  }finally{r.cleanup();}
 }
});

test('acknowledged retirement and withdrawal invalidate cached carried-training availability',async()=>{
 for(const operation of ['retire','revoke'] as const){
  const adopted={contractVersion:'manager-training-successor-adoption-preview.v1',sourceWorkflowVersionId:VERSION_A,targetWorkflowVersionId:VERSION_B,
   eligibleRecordCount:1,alreadyAdoptedRecordCount:1,newlyAdoptableRecordCount:0,eligibleRouteCount:2,readiness:'already_adopted',reason:null};
  const {rendered:r,calls}=await renderedWith({currentVersion:VERSION_B,state:'accepted',activeRequirements:requirements(VERSION_B),
   sessionRequirements:requirements(VERSION_A),successorAdoption:adopted});
  try{
   assert.ok(r.getByText('Earlier training carried forward'));
   await r.click(r.getByText('Manage teaching'));
   const confirmation=operation==='retire'?/Stop selecting this teaching for new runs/:/Withdraw permission for further use now/;
   await r.click(r.getByText(confirmation).closest('label')!.querySelector('input')!);
   await r.click(r.getByText(operation==='retire'?'Stop using in new runs':'Withdraw permission now'));
   assert.equal(calls.filter(c=>c.operation===operation).length,1);
   assert.equal(r.queryByText('Earlier training carried forward'),null);
   assert.ok(r.getByText('Check training status'));
   assert.equal(r.queryByText('Start successor training session'),null);
   assert.equal(calls.filter(c=>c.operation==='home').length,1,'no stale automatic read silently restores the cache');
  }finally{r.cleanup();}
 }
});

test('an uncertain authority response cannot leave cached training marked available',async()=>{
 for(const outcome of ['lost','malformed']){
  const adopted={contractVersion:'manager-training-successor-adoption-preview.v1',sourceWorkflowVersionId:VERSION_A,targetWorkflowVersionId:VERSION_B,
   eligibleRecordCount:1,alreadyAdoptedRecordCount:1,newlyAdoptableRecordCount:0,eligibleRouteCount:2,readiness:'already_adopted',reason:null};
  const h=await renderedWith({currentVersion:VERSION_B,state:'accepted',activeRequirements:requirements(VERSION_B),
   sessionRequirements:requirements(VERSION_A),successorAdoption:adopted});
  const r=h.rendered,original=h.bridge.trainingLocal;
  h.bridge.trainingLocal=async(op,args)=>{const result=await original(op,args);if(op==='revoke'){
   if(outcome==='lost')throw Error('response lost after server commit');return {...result,recordDigest:'f'.repeat(64)};
  }return result;};
  try{
   await r.click(r.getByText('Manage teaching'));
   await r.click(r.getByText(/Withdraw permission for further use now/).closest('label')!.querySelector('input')!);
   await r.click(r.getByText('Withdraw permission now'));
   assert.equal(h.calls.filter(c=>c.operation==='revoke').length,1);
   assert.equal(r.queryByText('Earlier training carried forward'),null);
   assert.ok(r.getByText('Check training status'));
   assert.equal(h.calls.filter(c=>c.operation==='home').length,1);
  }finally{r.cleanup();}
 }
});

test('missing or malformed carry-forward proof is unknown rather than lost or carried training', async () => {
  const adopted={contractVersion:'manager-training-successor-adoption-preview.v1',sourceWorkflowVersionId:VERSION_A,targetWorkflowVersionId:VERSION_B,
    eligibleRecordCount:1,alreadyAdoptedRecordCount:1,newlyAdoptableRecordCount:0,eligibleRouteCount:2,readiness:'already_adopted',reason:null};
  for(const proof of [null,{}, {...adopted,targetWorkflowVersionId:VERSION_A}, {...adopted,alreadyAdoptedRecordCount:0}]) {
    const {rendered,calls}=await renderedWith({currentVersion:VERSION_B,state:'accepted',activeRequirements:requirements(VERSION_B),
      sessionRequirements:requirements(VERSION_A),successorAdoption:proof});
    try {
      assert.match(rendered.text(),/Earlier training status needs checking/);
      assert.doesNotMatch(rendered.text(),/Earlier training carried forward|cannot select those records/);
      assert.equal(rendered.queryByText('Start successor training session'),null);
      await rendered.click(rendered.getByText('Check training status'));
      assert.equal(calls.filter(call=>call.operation==='home').length,2);
      assert.equal(calls.some(call=>['create','accept','annotate'].includes(call.operation)),false);
    } finally {rendered.cleanup();}
  }
});

test('a verified zero-reference successor can enter private test setup without copying earlier lessons', async () => {
  const zero = {contractVersion:'manager-training-successor-adoption-preview.v1',sourceWorkflowVersionId:VERSION_A,targetWorkflowVersionId:VERSION_B,
    eligibleRecordCount:0,alreadyAdoptedRecordCount:0,newlyAdoptableRecordCount:0,eligibleRouteCount:0,readiness:'already_adopted',reason:null};
  for (const successorAdoption of [zero, {...zero,sourceWorkflowVersionId:RECORD}]) {
    const {rendered:r,calls}=await renderedWith({currentVersion:VERSION_B,state:'accepted',
      activeRequirements:requirements(VERSION_B,{readiness:'not_applicable',requiredPairs:[],fulfilledPairs:[],missingPairs:[]}),
      sessionRequirements:requirements(VERSION_A),successorAdoption});
    try {
      assert.ok(r.getByText('Set up a private test'));
      const start=r.getByText('Start successor training session') as HTMLButtonElement;
      assert.equal(start.disabled,true);
      await r.click(r.getByText(/Start a new training session for the updated agent/).closest('label')!.querySelector('input')!);
      await r.click(start);
      const create=calls.filter(call=>call.operation==='create');
      assert.equal(create.length,1);
      assert.equal(create[0].args.parentSessionId,SESSION);
      assert.ok(calls.some(call=>call.operation==='scope'&&call.args.sessionId===NEW_SESSION));
      assert.equal(calls.some(call=>['accept','annotate','adopt'].includes(call.operation)),false);
      assert.equal(r.document.querySelector('[aria-label="Apply and test training"]')?.hasAttribute('hidden'),false);
    } finally {r.cleanup();}
  }
});


test('a delayed historical coverage response cannot erase current adoption proof',async()=>{
 const proof={contractVersion:'manager-training-successor-adoption-preview.v1',sourceWorkflowVersionId:VERSION_A,targetWorkflowVersionId:VERSION_B,
  eligibleRecordCount:1,alreadyAdoptedRecordCount:1,newlyAdoptableRecordCount:0,eligibleRouteCount:2,readiness:'already_adopted',reason:null};
 const h=harness({currentVersion:VERSION_B,state:'accepted',activeRequirements:requirements(VERSION_B),sessionRequirements:requirements(VERSION_A),successorAdoption:proof});
 let release!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve;});
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft'},{bridge:{...h.bridge,trainingLocal:async(operation:string,args:unknown)=>{
   if(operation==='list')await gate;return h.bridge.trainingLocal(operation,args);
 }}});
 try {
  await r.act(async()=>{release();await gate;});
  assert.match(r.text(),/Earlier training carried forward/);
  assert.equal(r.queryByText('Start successor training session'),null);
  assert.equal(h.calls.some(call=>call.operation==='create'),false);
 }finally{release();r.cleanup();}
});

// Genuine SQL producer envelope, reduced to one existing suggested text record.
// Scenarios below explicitly perturb inclusion, digest or scope; no second wire
// schema is handwritten. Original source-event lineage is retained.
function textApplyProducerProjection(){
 const fixture=JSON.parse(readFileSync(new URL('../../../../lib/__fixtures__/guided-training-changes-sql.v1.json',import.meta.url),'utf8'));
 assert.equal(fixture.provenance.capturedWithoutTranslation,true);
 const value=fixture.result,record=value.records.find((item:any)=>item.state==='suggested'&&item.sourceKind==='trainer_feedback');
 assert.ok(record);value.records=[record];
 value.feedback=value.feedback.filter((item:any)=>item.eventId===record.sourceEventId).map((item:any)=>({...item,recordIds:[record.recordId]}));
 Object.assign(value.binding,{sessionId:SESSION,agentFamilyId:RECORD,workflowVersionId:VERSION_A});
 return value;
}

test('Apply reconciles a lost acknowledgement from fresh exact inclusion without another write',async()=>{
 for(const acknowledgment of ['ok','lost','malformed']){
  const h=harness(),requests:any[]=[];let included=false,reads=0;
  const changes=()=>{const value=textApplyProducerProjection();Object.assign(value.records[0],{state:included?'candidate':'suggested',included,admissionOrigin:included?'owner_candidate':'none'});return value;};
  const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft'},{bridge:h.bridge,fetch:(async(url:any,init:any={})=>{
   if(String(url).includes('/changes?')){
    if(init.method==='POST'){requests.push(init);included=true;if(acknowledgment==='lost')throw Error('synthetic response lost after commit');return {ok:true,json:async()=>acknowledgment==='malformed'?{}:{ok:true}};}
    reads++;return {ok:true,json:async()=>changes()};
   }
   return {ok:true,json:async()=>({ok:true,contractVersion:'training-chat.v1',canSend:false,turns:[],totalTurns:0})};
  }) as typeof fetch});
  try{
   await r.click(r.getByText('Continue to Apply & Test'));const before=reads;
   await r.click(r.getByText('Save selected lessons'));
   assert.equal(requests.length,1);assert.ok(requests[0].headers['Idempotency-Key']);
   assert.equal(reads-before,2,'one pre-write read and one confirmation read, with no redundant mutation refresh');
   assert.match(r.text(),/1 lesson saved\. Apply them now/);assert.doesNotMatch(r.text(),/could not be confirmed|0 of 1/);
   assert.equal(h.calls.some(c=>c.operation==='accept'),false,'uses existing text admission, never the visual authority writer');
  }finally{r.cleanup();}
 }
});

test('unconfirmed Apply remains unknown until same-session exact-digest inclusion is freshly read',async()=>{
 for(const refreshed of ['included','different-digest','foreign-session','excluded','unavailable']){
  const h=harness();let posts=0,afterWrite=false,allowRefresh=false;
  const changes=()=>{const value=textApplyProducerProjection();
   if(allowRefresh&&refreshed==='foreign-session')value.binding.sessionId=NEW_SESSION;
   if(allowRefresh&&refreshed==='different-digest')value.records[0].recordDigest='e'.repeat(64);
   if(afterWrite)Object.assign(value.records[0],{state:refreshed==='excluded'?'removed':'candidate',included:refreshed!=='excluded',admissionOrigin:'owner_candidate'});
   return value;
  };
  const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft'},{bridge:h.bridge,fetch:(async(url:any,init:any={})=>{
   if(String(url).includes('/changes?')){
    if(init.method==='POST'){posts++;afterWrite=true;throw Error('synthetic acknowledgement lost');}
    if(afterWrite&&(!allowRefresh||refreshed==='unavailable'))throw Error('synthetic confirmation read unavailable');
    return {ok:true,json:async()=>changes()};
   }
   return {ok:true,json:async()=>({ok:true,contractVersion:'training-chat.v1',canSend:false,turns:[],totalTurns:0})};
  }) as typeof fetch});
  try{
   await r.click(r.getByText('Continue to Apply & Test'));await r.click(r.getByText('Save selected lessons'));
   assert.equal(posts,1);assert.match(r.text(),/0 of 1 selected lessons confirmed saved/);
   assert.doesNotMatch(r.text(),/1 lesson saved\. Apply them now/);
   allowRefresh=true;await r.click(r.getByText('Refresh saved changes'));
   assert.equal(posts,1,'refresh never re-admits or auto-retries a mutation');
   if(refreshed==='included'){
    assert.match(r.text(),/1 lesson saved\. Apply them now/);
    assert.doesNotMatch(r.text(),/could not be confirmed|0 of 1/,'the owned stale Apply error is reconciled');
   }else assert.doesNotMatch(r.text(),/1 lesson saved\. Apply them now/,'other records, contexts and unknown reads cannot confirm this intent');
  }finally{r.cleanup();}
 }
});

test('delayed Apply and saved-change reads cannot overwrite a newer session or version',async()=>{
 // Execute the actual controller closures to switch scope at an exact await.
 // DOM tests above cover normal rendered interactions and genuine DTO parsing.
 const source=readFileSync(new URL('./training-source.tsx',import.meta.url),'utf8');
 const block=(start:string,end:string)=>{const at=source.indexOf(start);assert.ok(at>=0);const until=source.indexOf(end,at);assert.ok(until>at);return source.slice(at,until);};
 const code=transformSync(`function controller(){
  ${block('  async function loadChanges(','  useEffect(()=>{setChanges(null);')}
  ${block('  async function mutateChanges(','  function requestLearning(')}
  ${block('  async function work(','  function rememberList(')}
  ${block('  async function applyTextDrafts(','  async function applyVisualDrafts(')}
  return {loadChanges,applyTextDrafts};
 }`,{loader:'ts',target:'es2022'}).code;
 for(const phase of ['post-ok','post-lost','read']){
  const value=textApplyProducerProjection(),writes:any[]=[],live={current:`${SESSION}:${VERSION_A}`},pending={current:null as any};
  let reads=0,posts=0,release!:()=>void,started!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;}),began=new Promise<void>(resolve=>{started=resolve;});
  const dependencies={session:SESSION,currentVersion:VERSION_A,installationId:null,changesIdentity:live,changesRead:{current:0},unconfirmedTextApply:pending,changes:value,
   changesInFlight:{current:false},changeIntent:{current:null},changesBusy:false,versionChanged:false,busyRef:{current:false},crypto:globalThis.crypto,guidedTrainingChanges,
   invalidateTrainingContinuity:()=>{},setBusy:()=>{},setChangesBusy:()=>{},setChanges:(v:any)=>writes.push(['changes',v]),setChangesError:(v:any)=>writes.push(['error',v]),setApplyNote:(v:any)=>writes.push(['note',v]),setError:(v:any)=>writes.push(['page-error',v]),
   fetch:async(_url:string,init:any={})=>{
    if(init.method==='POST'){posts++;started();await gate;if(phase==='post-lost')throw Error('synthetic lost POST');return {ok:true,json:async()=>({ok:true})};}
    reads++;if(phase==='read'){started();await gate;}return {ok:true,json:async()=>structuredClone(value)};
   }};
  const factory=new Function(...Object.keys(dependencies),`${code};return controller();`),controller=factory(...Object.values(dependencies));
  const running=phase==='read'?controller.loadChanges():controller.applyTextDrafts(value.records);
  await began;live.current=`${NEW_SESSION}:${VERSION_B}`;
  pending.current={identity:live.current,records:[{recordId:value.records[0].recordId,recordDigest:value.records[0].recordDigest}],error:'new scope error'};
  writes.length=0;release();await running;
  assert.equal(reads,1,'old Apply never starts a confirmation read after scope changes');
  assert.equal(posts,phase==='read'?0:1);
  assert.equal(writes.some(([kind])=>['changes','note','page-error'].includes(kind)),false,'late responses cannot contaminate the new context');
  assert.equal(pending.current.identity,live.current);
  await controller.loadChanges();assert.equal(reads,1,'an obsolete read closure refuses before fetching');
 }
});

test('an interrupted uploaded-note analysis reconciles the durable result and retries only its confirmed failure',async()=>{
 const h=harness({previewImage:VALID_FRAME}),requests:any[]=[],r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',ownerId:RECORD},{bridge:h.bridge});
 Object.defineProperty(r.window,'crypto',{value:globalThis.crypto,configurable:true});Object.assign(r.window,{TextEncoder});
 const prior=r.window.fetch;let raw='',drafts=0;
 r.window.fetch=(async(url:string,init:RequestInit={})=>{
  if(!String(url).includes('/teaching-suggestion?'))return prior(url,init);
  const b=JSON.parse(String(init.body));requests.push(b);
  if(b.action==='save'){raw=b.rawAnnotation;const {action,expectedActiveVersionId,...annotation}=b;return {ok:true,json:async()=>({ok:true,contractVersion:'training-demo-annotation.v1',annotationId:QUESTION,annotationDigest:DIGEST,annotation:{contractVersion:'training-demo-annotation.v1',...annotation,targetVersionId:expectedActiveVersionId}})};}
  if(b.action==='link')return {ok:true,json:async()=>({ok:true,contractVersion:'training-demo-link.v1',annotationId:b.annotationId,annotationDigest:b.annotationDigest,recordId:b.recordId,recordDigest:b.expectedRecordDigest,linkReceiptId:QUESTION})};
  if(++drafts===1)throw Error('response lost');
  const {mode,image,consent,includeScope,analysis,directionScopeContract,...binding}=b;
  assert.equal(analysis.consentVersion,'training-annotation-taste-and-setup.v1');
  if(drafts===2){assert.equal(analysis.retryOf,null);return {ok:false,json:async()=>({ok:false,unavailable:true,reason:'teaching_suggestion_provider_timeout',analysisRequest:{requestEventId:QUESTION,requestDigest:DIGEST,attemptOrdinal:1}})};}
  assert.deepEqual(analysis.retryOf,{requestEventId:QUESTION,requestDigest:DIGEST});
  return {ok:true,json:async()=>({ok:true,contractVersion:directionScopeContract?'training-teaching-suggestion.v9':'training-teaching-suggestion.v7',...(directionScopeContract?{creativeDirections:[]}:{}),operatingGap:null,analysisReceipt:{requestEventId:QUESTION,requestDigest:DIGEST,resultEventId:QUESTION,resultDigest:DIGEST,attemptOrdinal:2,setupDigest:DIGEST,setupState:'complete',target:null,usage:{status:'unknown',inputTokens:null,outputTokens:null}},requestId:QUESTION,model:'claude-haiku-5-5',binding:{...binding,feedbackSha256:createHash('sha256').update(raw).digest('hex')},status:'suggested',fields:SUGGESTION_FIELDS,reason:'',scopeSuggestion:{property:'layout_variety',relation:'accepted'},sources:{chosen:'observed_frame',why:'trainer_preference',process:'transferable_guidance',desiredBehavior:'transferable_guidance'}})};
 }) as typeof fetch;
 const flush=async()=>r.act(async()=>{await new Promise(resolve=>setTimeout(resolve,30));});
 try{
  await chooseDirectUpload(r);await flush();
  let note=r.document.querySelector('[aria-label="Teach from an image"] textarea')!;assert.ok(note);
  await setTextarea(r,note,'Let the image explain the actual relationship.');
  await beginSavedFeedbackExtraction(r);await flush();assert.equal(drafts,1);
  await r.rerender({slug:'video-craft',ownerId:RECORD,key:'fresh-training-page'});await flush();
  assert.equal(drafts,1,'remount never repeats the model request');await reopenCanonicalFeedback(r);await flush();
  note=r.document.querySelector('[aria-label="Teach from an image"] textarea')!;
  assert.equal((note as HTMLTextAreaElement).value,'Let the image explain the actual relationship.');
  assert.equal(drafts,1);assert.equal(requests.filter(b=>b.action==='save').length,1,'reopening restores the original note without another annotation writer');

  const retry=()=>Array.from(r.document.querySelectorAll('button')).find(b=>b.textContent==='Review or retry analysis')!;
  assert.ok(retry());assert.equal(retry().closest('[hidden]'),null);
  await beginSavedFeedbackExtraction(r);await flush();assert.equal(drafts,2,'ordinary extraction reconciles the same durable request without a retry predecessor');
  await r.click(retry());const dialog=r.document.querySelector('[role="dialog"][aria-label="Review or retry analysis?"]')!;
  assert.ok(dialog);assert.equal(dialog.closest('[hidden]'),null);assert.match(dialog.textContent||'',/first checks the saved analysis/);assert.equal(drafts,2,'opening confirmation sends nothing');
  const confirm=Array.from(dialog.querySelectorAll('button')).find(b=>b.textContent==='Review or retry analysis')!;
  assert.equal((note as HTMLTextAreaElement).readOnly,true,'a canonical original cannot be silently rewritten during retry');assert.equal((confirm as HTMLButtonElement).disabled,false);
  await r.act(()=>{(confirm as HTMLButtonElement).click();(confirm as HTMLButtonElement).click();});await flush();
  assert.equal(drafts,3);assert.equal(requests.filter(b=>b.action==='save').length,1,'reuse original annotation');
  assert.equal(h.calls.filter(c=>c.operation==='annotate').length,0,'model output remains editable before the immutable save');
  const review=r.document.querySelector('[aria-label="Review example type"]')!;assert.ok(review);assert.equal(review.closest('[hidden]'),null);
  const choice=review.querySelector('select')!;assert.equal(choice.value,'accepted');
  await r.act(()=>{choice.value='rejected';choice.dispatchEvent(new r.window.Event('change',{bubbles:true}));});
  await r.click(r.getByText('Save teaching draft'));await flush();
  assert.equal(drafts,3,'owner review reuses the saved analysis without another inference');
  const writes=h.calls.filter(c=>c.operation==='annotate');assert.equal(writes.length,1);assert.equal(writes[0].args.content.relation,'rejected');
  assert.equal(h.calls.some(c=>c.operation==='accept'),false);assert.equal(requests.filter(b=>b.action==='link').length,1);
 }finally{r.cleanup();}
});


test('exact visual acceptance clears old test authority and rereads included material',async()=>{
 for(const outcome of ['fresh','unavailable','delayed-old-read']){
  const h=harness(),original=h.bridge.trainingLocal;let accepted=false,reads=0;
  let releaseAccept!:()=>void,releaseOld!:()=>void;
  const acceptGate=new Promise<void>(resolve=>{releaseAccept=resolve;});
  const oldGate=new Promise<void>(resolve=>{releaseOld=resolve;});
  const projection=(included:boolean)=>{
   const value=textApplyProducerProjection();value.feedback=[];
   Object.assign(value.records[0],{recordId:RECORD,recordDigest:DIGEST,sourceKind:'legacy_evidence',sourceEventId:null,sourceEventDigest:null,
    state:included?'human_accepted':'suggested',included,admissionOrigin:included?'human_decision':'none'});
   Object.assign(value.binding,{snapshotDigest:included?'c'.repeat(64):DIGEST});
   Object.assign(value.test,{status:included?'stale':'delivered',scope:'private_candidate',snapshotDigest:DIGEST,runId:SOURCE_ID,canTest:true});
   delete value.activation;value.publication={canPublish:false,reason:null,servedSnapshotDigest:null};
   assert.ok(guidedTrainingChanges(value,{sessionId:SESSION,workflowVersionId:VERSION_A}));return value;
  };
  h.bridge.trainingLocal=async(operation,args)=>{
   if(operation==='accept'){accepted=true;await acceptGate;}return original(operation,args);
  };
  const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft'},{bridge:h.bridge,fetch:(async(url:any)=>{
   if(String(url).includes('/changes?')){
    const n=++reads,wasAccepted=accepted;
    if(outcome==='delayed-old-read'&&n===1){await oldGate;return {ok:true,json:async()=>projection(false)};}
    if(wasAccepted&&outcome==='unavailable')throw Error('synthetic refresh unavailable');
    return {ok:true,json:async()=>projection(wasAccepted)};
   }
   return {ok:true,json:async()=>({ok:true,contractVersion:'training-chat.v1',canSend:false,turns:[],totalTurns:0})};
  }) as typeof fetch});
  try{
   if(outcome!=='delayed-old-read')assert.match(r.text(),/A matching test delivered/);
   await r.click(r.getByText('Review before accepting'));
   const checks=r.document.querySelectorAll('input[type="checkbox"]');await r.click(checks[checks.length-1]);
   await r.click(r.getByText('Accept this exact decision'));
   assert.equal(accepted,true);assert.doesNotMatch(r.text(),/A matching test delivered/);
   if(outcome==='delayed-old-read'){
    await r.act(async()=>{releaseOld();await oldGate;});
    assert.doesNotMatch(r.text(),/A matching test delivered/,'pre-mutation read cannot restore old authority');
   }
   await r.act(async()=>{releaseAccept();await acceptGate;});
   assert.equal(reads,2,'canonical state is reread once after native acceptance');
   assert.doesNotMatch(r.text(),/A matching test delivered/);
   assert.equal(r.queryByText('Accept this exact decision'),null);
   assert.equal(h.calls.filter(c=>c.operation==='accept').length,1);
   if(outcome==='unavailable')assert.match(r.text(),/Saved training changes are unavailable/);
   else assert.match(r.text(),/The update changed after its last test/);
  }finally{releaseAccept();releaseOld();r.cleanup();}
 }
});

test('a failed automatic analysis card reopens its exact saved annotation without starting another model call',async()=>{
 const h=harness({previewImage:VALID_FRAME}),r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',ownerId:RECORD,runContext:{statusUnavailable:false,revisePending:false}},{bridge:h.bridge});
 Object.defineProperty(r.window,'crypto',{value:globalThis.crypto,configurable:true});Object.assign(r.window,{TextEncoder});
 const prior=r.window.fetch;let annotation:any=null,analyses=0;
 r.window.fetch=(async(url:string,init:RequestInit={})=>{
  if(String(url).includes('/annotation-gap-edit?'))return {ok:true,json:async()=>({ok:true,contractVersion:'training-annotation-gap-list.v1',analyses:annotation&&analyses?[{analysisRequest:{requestEventId:QUESTION,requestDigest:DIGEST,attemptOrdinal:1},annotation:{annotationId:QUESTION,annotationDigest:DIGEST},outcome:'failed',reason:'teaching_suggestion_provider_timeout',result:null,retry:{state:'after_failure',availableAt:null},edit:{state:'not_applicable',review:null,requestId:null,requestStatus:null,reviewedNote:null}}]:[],nextCursor:null})};
  if(!String(url).includes('/teaching-suggestion?'))return prior(url,init);
  const b=JSON.parse(String(init.body));
  if(b.action==='save'){const {action,expectedActiveVersionId,...saved}=b;annotation=saved;return {ok:true,json:async()=>({ok:true,contractVersion:'training-demo-annotation.v1',annotationId:QUESTION,annotationDigest:DIGEST,annotation:{contractVersion:'training-demo-annotation.v1',...saved,targetVersionId:expectedActiveVersionId}})};}
  analyses++;return {ok:false,json:async()=>({ok:false,unavailable:true,reason:'teaching_suggestion_provider_timeout',analysisRequest:{requestEventId:QUESTION,requestDigest:DIGEST,attemptOrdinal:1},retry:{state:'after_failure',availableAt:null}})};
 }) as typeof fetch;
 const flush=async()=>r.act(async()=>{await new Promise(resolve=>setTimeout(resolve,35));});
 try{
  await chooseDirectUpload(r);await flush();const note=r.document.querySelector('[aria-label="Teach from an image"] textarea')!;
  await setTextarea(r,note,'Show what the scene explains, rather than repeating its words.');
  await beginSavedFeedbackExtraction(r);await flush();
  const card=r.document.querySelector('[aria-label="Suggested agent improvements"]')!;assert.ok(card);assert.match(card.textContent||'',/Agent setup needs another look/);
  const resume=Array.from(card.querySelectorAll('button')).find(b=>b.textContent==='Continue saved feedback')!;assert.ok(resume);await r.click(resume);assert.equal(analyses,1,'reopening saved feedback never starts analysis; use its explicit retry action');
  await flush();assert.equal(analyses,1);assert.equal((r.document.querySelector('[aria-label="Teach from an image"] textarea') as HTMLTextAreaElement).value,'Show what the scene explains, rather than repeating its words.');
  assert.ok(r.queryByText('Review or retry analysis'));assert.equal(h.calls.some(c=>c.operation==='annotate'||c.operation==='accept'),false);
 }finally{r.cleanup();}
});

test('ordinary feedback can produce only an operating result without falsely asking for a taste clarification',async()=>{
 for(const state of ['suggested','present']){
  const h=harness({previewImage:VALID_FRAME}),r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',ownerId:RECORD,runContext:{statusUnavailable:false,revisePending:false}},{bridge:h.bridge});
  Object.defineProperty(r.window,'crypto',{value:globalThis.crypto,configurable:true});Object.assign(r.window,{TextEncoder});
  const prior=r.window.fetch;let response:any=null,raw='',modelRequests=0;
  r.window.fetch=(async(url:string,init:RequestInit={})=>{
   if(String(url).includes('/annotation-gap-edit?'))return {ok:true,json:async()=>({ok:true,contractVersion:'training-annotation-gap-list.v1',analyses:response?[{...(response.contractVersion==='training-teaching-suggestion.v9'?{directionScopeContract:'training-direction-scope.v1'}:{}),analysisRequest:{requestEventId:QUESTION,requestDigest:DIGEST,attemptOrdinal:1},annotation:{annotationId:QUESTION,annotationDigest:DIGEST},retry:{state:'none',availableAt:null},outcome:'answered',reason:null,result:response,edit:{state:state==='suggested'?'available':'not_applicable',review:null,requestId:null,requestStatus:null,reviewedNote:null}}]:[],nextCursor:null})};
   if(!String(url).includes('/teaching-suggestion?'))return prior(url,init);
   const b=JSON.parse(String(init.body));if(b.action==='save'){raw=b.rawAnnotation;const {action,expectedActiveVersionId,...annotation}=b;return {ok:true,json:async()=>({ok:true,contractVersion:'training-demo-annotation.v1',annotationId:QUESTION,annotationDigest:DIGEST,annotation:{contractVersion:'training-demo-annotation.v1',...annotation,targetVersionId:expectedActiveVersionId}})};}
   modelRequests++;const {mode,image,consent,includeScope,analysis,directionScopeContract,...binding}=b;assert.equal(analysis.consentVersion,'training-annotation-taste-and-setup.v1');
   response={ok:true,contractVersion:directionScopeContract?'training-teaching-suggestion.v9':'training-teaching-suggestion.v7',...(directionScopeContract?{creativeDirections:null}:{}),requestId:QUESTION,model:'claude-haiku-5-5',binding:{...binding,feedbackSha256:createHash('sha256').update(raw).digest('hex')},status:'insufficient',fields:null,reason:'An operating instruction, not a new visual preference.',scopeSuggestion:null,
    operatingGap:{status:state,kind:'procedure',stepOrder:2,capability:null,evidenceExcerpt:'Create the scene prompts',privateRationale:'Prompt authoring belongs in the existing build procedure.',genericDelta:state==='suggested'?'Author scene prompts within the agent from the accepted plan.':''},
    analysisReceipt:{requestEventId:QUESTION,requestDigest:DIGEST,resultEventId:RECORD,resultDigest:DIGEST,attemptOrdinal:1,setupDigest:DIGEST,setupState:'complete',target:{stepOrder:2,stepDigest:DIGEST,methods:[]},usage:{status:'observed',inputTokens:200,outputTokens:100}},sources:{chosen:'observed_frame',why:'trainer_preference',process:'transferable_guidance',desiredBehavior:'transferable_guidance'}};
   return {ok:true,json:async()=>response};
  }) as typeof fetch;
  try{
   await chooseDirectUpload(r);await r.act(async()=>{await new Promise(resolve=>setTimeout(resolve,25));});
   const input=r.document.querySelector('[aria-label="Teach from an image"] textarea')!;await setTextarea(r,input,'Create the scene prompts inside the agent rather than asking for another file.');
   await beginSavedFeedbackExtraction(r);await r.act(async()=>{await new Promise(resolve=>setTimeout(resolve,35));});
   assert.equal(modelRequests,1);assert.doesNotMatch(r.text(),/This lesson needs clarification/);assert.equal(h.calls.some(c=>c.operation==='annotate'||c.operation==='accept'),false);
   if(state==='suggested'){assert.match(r.text(),/Your feedback suggests an agent setup change/);assert.ok(r.queryByText('Review agent update'));}
   else{assert.match(r.text(),/This method is already in the agent/);assert.equal(r.queryByText('Review agent update'),null);}
  }finally{r.cleanup();}
 }
});


test('a reviewed planning successor preserves direction conditions and exceptions in the native draft',async()=>{
 const h=harness({state:'accepted',stages:['build','preview','qa'],previewImage:VALID_FRAME}),original=h.bridge.trainingLocal;
 h.bridge.trainingLocal=async(operation,args)=>{const result:any=await original(operation,args);if(operation==='list'&&result.sources?.[0])Object.assign(result.sources[0].decisions[0].content.applicability,{taskFacts:['creative_direction:Cinematic B-roll-heavy'],exceptions:['abstract-only source']});return result;};
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',ownerId:RECORD},{bridge:h.bridge});
 try{
  await r.click(r.getByText('Review accepted evidence'));await r.click(r.getByText('Create planning-scoped successor'));
  assert.ok(r.getByText('Applies to: Cinematic B-roll-heavy runs'));
  await r.click(r.getByText('Preview this exact frame'));
  await r.click(r.getByText('Save decision draft'));
  const write=h.calls.find(c=>c.operation==='annotate');assert.ok(write,'normal native writer was called');
  assert.deepEqual(JSON.parse(JSON.stringify((write.args as any).content.applicability.taskFacts)),['creative_direction:Cinematic B-roll-heavy']);
  assert.deepEqual(JSON.parse(JSON.stringify((write.args as any).content.applicability.exceptions)),['abstract-only source']);
 }finally{r.cleanup();}
});


for(const creativeDirections of [[],['Cinematic B-roll-heavy']] as const)test(`direct annotation review shows ${creativeDirections.length?'specific':'general'} scope before creating a teaching draft`,async()=>{
 const h=harness({previewImage:VALID_FRAME}),r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',ownerId:RECORD},{bridge:h.bridge});
 Object.defineProperty(r.window,'crypto',{value:globalThis.crypto,configurable:true});Object.assign(r.window,{TextEncoder});
 const prior=r.window.fetch;let raw='';
 r.window.fetch=(async(url:string,init:RequestInit={})=>{
  if(!String(url).includes('/teaching-suggestion?'))return prior(url,init);
  const b=JSON.parse(String(init.body));
  if(b.action==='save'){raw=b.rawAnnotation;const {action,expectedActiveVersionId,...annotation}=b;return {ok:true,json:async()=>({ok:true,contractVersion:'training-demo-annotation.v1',annotationId:QUESTION,annotationDigest:DIGEST,annotation:{contractVersion:'training-demo-annotation.v1',...annotation,targetVersionId:expectedActiveVersionId}})};}
  const {mode,image,consent,includeScope,analysis,directionScopeContract,...binding}=b;
  assert.equal(directionScopeContract,'training-direction-scope.v1');
  return {ok:true,json:async()=>({ok:true,contractVersion:'training-teaching-suggestion.v9',creativeDirections:[...creativeDirections],operatingGap:null,
   analysisReceipt:{requestEventId:QUESTION,requestDigest:DIGEST,resultEventId:RECORD,resultDigest:DIGEST,attemptOrdinal:1,setupDigest:DIGEST,setupState:'complete',target:null,usage:{status:'unknown',inputTokens:null,outputTokens:null}},
   requestId:QUESTION,model:'claude-haiku-5-5',binding:{...binding,feedbackSha256:createHash('sha256').update(raw).digest('hex')},status:'suggested',fields:SUGGESTION_FIELDS,reason:'',scopeSuggestion:{property:'layout_variety',relation:'accepted'},sources:{chosen:'observed_frame',why:'trainer_preference',process:'transferable_guidance',desiredBehavior:'transferable_guidance'}})};
 }) as typeof fetch;
 try{
  await chooseDirectUpload(r);await r.act(async()=>{await new Promise(resolve=>setTimeout(resolve,25));});
  await setTextarea(r,r.document.querySelector('[aria-label="Teach from an image"] textarea')!,'For cinematic B-roll-heavy videos, explain the place with relevant imagery.');
  await beginSavedFeedbackExtraction(r);await r.act(async()=>{await new Promise(resolve=>setTimeout(resolve,35));});
  const review=r.document.querySelector('[aria-label="Review example type"]');assert.ok(review);assert.match(review.textContent||'',creativeDirections.length?/Applies to: Cinematic B-roll-heavy runs/:/Applies to: every creative direction/);
  assert.equal(h.calls.some(c=>c.operation==='annotate'||c.operation==='accept'),false,'scope is visible before the immutable writer');
 }finally{r.cleanup();}
});


test('target carry from a newer adoption path does not claim the selected older session is covered',async()=>{
 const source='77777777-7777-4777-8777-777777777777',middle='88888888-8888-4888-8888-888888888888';
 for(const carried of [false,true]){
  const proof={contractVersion:'manager-training-successor-adoption-preview.v2',sourceWorkflowVersionId:source,targetWorkflowVersionId:VERSION_B,
   eligibleRecordCount:38,alreadyAdoptedRecordCount:carried?38:0,newlyAdoptableRecordCount:carried?0:38,eligibleRouteCount:26,
   readiness:carried?'already_adopted':'adoption_available',reason:null,ancestorRecovery:{planDigest:DIGEST,versionIds:[source,middle,VERSION_B]}};
  const h=await renderedWith({currentVersion:VERSION_B,state:'accepted',activeRequirements:requirements(VERSION_B),
   sessionRequirements:requirements(VERSION_A),successorAdoption:proof});
  const r=h.rendered;
  try{
   assert.match(r.text(),carried?/Earlier training carried forward/:/Earlier training can be reused/);
   assert.match(r.text(),/38 compatible lessons/);
   assert.match(r.text(),/The selected older session is separate from this carry/);
   assert.equal(r.queryByText('Continue training'),null);
   assert.ok(r.getByText('Review earlier training'));
   assert.equal(h.calls.some(c=>['create','accept','annotate'].includes(c.operation)),false);
   await r.click(r.getByText('Review earlier training'));
   await r.click(r.getByText('Start a new training session for the updated agent.'));
   await r.click(r.getByText('Start successor training session'));
   const creates=h.calls.filter(c=>c.operation==='create');assert.equal(creates.length,1);
   assert.equal(creates[0].args.parentSessionId,SESSION);
   assert.equal(h.calls.some(c=>['accept','annotate'].includes(c.operation)),false,'starting a current session must not re-admit the selected historical examples');
  }finally{r.cleanup();}
 }
});


test('direct application applies the displayed current candidate without repeating history discovery or a sample',async()=>{
 const h=harness({successorAdoption:noEarlierTraining}),posts:any[]=[];let applied=false;
 const changes=()=>{
  const value=textApplyProducerProjection();
  Object.assign(value.records[0],{state:'candidate',included:true,admissionOrigin:'owner_candidate'});
  value.activation={canActivate:false,canApplyWithoutTest:true,reason:null,servedSnapshotDigest:applied?DIGEST:null,
   withdrawnSinceTest:0,testRequestId:null,serving:{mode:applied?'activated_snapshot':'legacy_accepted',candidateDiffers:!applied,
    activeRecordIds:applied?[value.records[0].recordId]:[]}};
  return value;
 };
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft'},{bridge:h.bridge,fetch:(async(url:any,init:any={})=>{
  if(String(url).includes('/changes?')){
   if(init.method==='POST'){
    posts.push({url:String(url),body:JSON.parse(init.body),key:init.headers['Idempotency-Key']});applied=true;
    return {ok:true,json:async()=>({ok:true,contractVersion:'training-snapshot-activation.v1',activationId:SOURCE_ID,activationDigest:DIGEST,
     sessionId:SESSION,workflowVersionId:VERSION_A,snapshotDigest:changes().binding.snapshotDigest,testRequestId:null})};
   }
   return {ok:true,json:async()=>changes()};
  }
  return {ok:true,json:async()=>({ok:true,contractVersion:'training-chat.v1',canSend:false,turns:[],totalTurns:0})};
 }) as typeof fetch});
 try{
  await r.click(r.getByText('Open Apply & Test'));
  assert.equal(posts.length,0);
  const homeReads=h.calls.filter(call=>call.operation==='home').length;
  const prior=h.bridge.trainingLocal;h.bridge.trainingLocal=async(operation,args)=>operation==='home'?{ok:false,reason:'training_unavailable'}:prior(operation,args);
  await r.click(r.getByText('Apply training without a sample run'));
  assert.equal(h.calls.filter(call=>call.operation==='home').length,homeReads,'current candidate activation does not repeat optional history discovery');
  assert.equal(posts.length,1);assert.ok(posts[0].url.includes('operation=activate'));
  assert.deepEqual(posts[0].body,{expectedActiveVersionId:VERSION_A,expectedSnapshotDigest:changes().binding.snapshotDigest,
   testRequestId:null,applicationMode:'without_sample'});
  assert.ok(posts[0].key);assert.match(r.text(),/Your training is active on future runs/);
  assert.equal(r.document.querySelector('[role=dialog]'),null);
  assert.equal(r.calls.backend.some(call=>call.path==='/api/v2/me/run-requests'),false);
 }finally{r.cleanup();}
});


test('direct application carries compatible lessons before asking to apply the refreshed exact candidate',async()=>{
 const proof={contractVersion:'manager-training-successor-adoption-preview.v1',sourceWorkflowVersionId:VERSION_B,targetWorkflowVersionId:VERSION_A,
  eligibleRecordCount:1,alreadyAdoptedRecordCount:0,newlyAdoptableRecordCount:1,eligibleRouteCount:1,readiness:'adoption_available',reason:null};
 const h=harness({successorAdoption:proof}),events:string[]=[],nextDigest='c'.repeat(64);let carried=false,applied=false,failCarry=true;const carryKeys:string[]=[];
 const changes=()=>{const value=textApplyProducerProjection();value.binding.snapshotDigest=carried?nextDigest:DIGEST;
  Object.assign(value.records[0],{state:'candidate',included:true,admissionOrigin:'owner_candidate'});
  value.activation={canActivate:false,canApplyWithoutTest:true,reason:null,servedSnapshotDigest:applied?nextDigest:null,
   withdrawnSinceTest:0,testRequestId:null,serving:{mode:applied?'activated_snapshot':'legacy_accepted',candidateDiffers:carried&&!applied,
    activeRecordIds:applied?[value.records[0].recordId]:[]}};return value;};
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft'},{bridge:h.bridge,
  backend:(path:string,init:any)=>{if(!path.endsWith('/adopt-successor'))return {ok:true};events.push('carry');carryKeys.push(init.idempotencyKey);if(failCarry)return {ok:false,reason:'temporary_carry_failure'};carried=true;
   Object.assign(proof,{readiness:'already_adopted',alreadyAdoptedRecordCount:1,newlyAdoptableRecordCount:0});
   return {ok:true,contractVersion:'manager-training-successor-adoption.v1',created:true,agentSlug:'video-craft',sourceWorkflowVersionId:VERSION_B,targetWorkflowVersionId:VERSION_A,
    adoptedRecordCount:1,adoptionReceiptIds:[SOURCE_ID],eligibleRouteCount:1,adoptionSetDigest:DIGEST,managerTrainingRequirements:requirements(VERSION_A)};},
  fetch:(async(url:any,init:any={})=>{
   if(String(url).includes('/changes?')){
    if(init.method==='POST'){events.push('activate');assert.ok(String(url).includes('operation=activate'));
     const body=JSON.parse(init.body);assert.equal(body.expectedSnapshotDigest,nextDigest);assert.equal(body.testRequestId,null);applied=true;
     return {ok:true,json:async()=>({ok:true,contractVersion:'training-snapshot-activation.v1',activationId:SOURCE_ID,activationDigest:DIGEST,
      sessionId:SESSION,workflowVersionId:VERSION_A,snapshotDigest:nextDigest,testRequestId:null})};}
    return {ok:true,json:async()=>changes()};
   }
   return {ok:true,json:async()=>({ok:true,contractVersion:'training-chat.v1',canSend:false,turns:[],totalTurns:0})};
  }) as typeof fetch});
 try{
  const open=r.getByText('Open Apply & Test');assert.equal(open.closest('[hidden]'),null,'a current empty candidate with pending carry has a visible entry point');
  await r.click(open);
  await r.click(r.getByText('Apply training without a sample run'));
  assert.deepEqual(events,['carry']);
  const retry=r.getByText('Apply training without a sample run') as HTMLButtonElement;assert.equal(retry.disabled,false,'failed carry keeps a usable retry action');
  failCarry=false;await r.click(retry);
  assert.deepEqual(events,['carry','carry'],'carry never silently activates a different candidate');
  assert.ok(carryKeys[0]);assert.equal(carryKeys[0],carryKeys[1],'retry keeps the same target-bound carry intent');
  assert.match(r.text(),/Earlier lessons carried forward. Review them/);
  await r.click(r.getByText('Continue to Apply & Test'));
  await r.click(r.getByText('Apply training without a sample run'));
  assert.deepEqual(events,['carry','carry','activate']);assert.match(r.text(),/Your training is active on future runs/);
  assert.equal(r.calls.backend.some(call=>call.path==='/api/v2/me/run-requests'),false);
 }finally{r.cleanup();}
});


test('current training candidate opens and applies while optional home history is still pending',async()=>{
 const h=harness(),prior=h.bridge.trainingLocal;let applied=false,homeReads=0;
 Object.assign(h.bridge,{trainingIntakeScopeContractVersion:'1'});
 h.bridge.trainingLocal=async(operation,args)=>{
  if(operation==='home'){homeReads++;return new Promise(()=>{});}
  if(operation==='scope')return {ok:true,scope:{agent:{name:'Video craft',currentVersionId:VERSION_A},session:{sessionId:SESSION,baseVersionId:VERSION_A,parentSessionId:null,terminal:false}}};
  return prior(operation,args);
 };
 const candidate=()=>{const value=textApplyProducerProjection();Object.assign(value.records[0],{state:'candidate',included:true,admissionOrigin:'owner_candidate'});
  value.activation={canActivate:false,canApplyWithoutTest:true,reason:null,servedSnapshotDigest:applied?DIGEST:null,withdrawnSinceTest:0,testRequestId:null,
   serving:{mode:applied?'activated_snapshot':'legacy_accepted',candidateDiffers:!applied,activeRecordIds:applied?[value.records[0].recordId]:[]}};return value;};
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft'},{bridge:h.bridge,fetch:(async(url:any,init:any={})=>{
  if(String(url).includes('/changes?')){
   if(init.method==='POST'){applied=true;return {ok:true,json:async()=>({ok:true,contractVersion:'training-snapshot-activation.v1',activationId:SOURCE_ID,activationDigest:DIGEST,sessionId:SESSION,workflowVersionId:VERSION_A,snapshotDigest:DIGEST,testRequestId:null})};}
   return {ok:true,json:async()=>candidate()};
  }
  return {ok:true,json:async()=>({ok:true,contractVersion:'training-chat.v1',canSend:false,turns:[],totalTurns:0})};
 }) as typeof fetch});
 try{
  await r.click(r.getByText('Open Apply & Test'));
  await r.click(r.getByText('Apply training without a sample run'));
  assert.equal(applied,true);assert.equal(homeReads,1,'pending optional discovery is not repeated');
  assert.match(r.text(),/Your training is active on future runs/);
  assert.equal(r.calls.backend.some(call=>call.path==='/api/v2/me/run-requests'),false);
 }finally{r.cleanup();}
});

test('pending background readiness is a status, not a setup problem; failure offers retry and confirmed gaps stay actionable',async()=>{
 const h=harness(),prior=h.bridge.trainingLocal;
 Object.assign(h.bridge,{trainingIntakeScopeContractVersion:'1'});
 let finish!:(value:any)=>void,homeReads=0;
 h.bridge.trainingLocal=async(operation,args)=>{
  if(operation==='home'){homeReads++;return new Promise(resolve=>{finish=resolve;});}
  if(operation==='scope')return {ok:true,scope:{agent:{name:'Video craft',currentVersionId:VERSION_A},session:{sessionId:SESSION,baseVersionId:VERSION_A,parentSessionId:null,terminal:false}}};
  return prior(operation,args);
 };
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft'},{bridge:h.bridge});
 const button=(text:string)=>Array.from(r.document.querySelectorAll('button')).find(b=>b.textContent===text);
 try{
  assert.equal(homeReads,1);
  assert.match(r.text(),/Checking saved training… You can keep teaching/);
  assert.equal(button('Check setup →'),undefined);
  assert.doesNotMatch(r.text(),/Manager reference training readiness unavailable/);
  assert.equal((r.getByText('↑ Upload') as HTMLButtonElement).disabled,false);
  await r.act(async()=>{finish({ok:false,reason:'training_unavailable'});await new Promise(resolve=>setTimeout(resolve,20));});
  assert.doesNotMatch(r.text(),/Checking saved training…/);
  assert.match(r.text(),/Saved training couldn’t be checked/);
  assert.equal(button('Check setup →'),undefined);
  await r.click(r.getByText('Retry check →'));
  assert.equal(homeReads,2);assert.match(r.text(),/Checking saved training…/);
  assert.equal(button('Check setup →'),undefined);
  const result=await prior('home',{});
  await r.act(async()=>{finish(result);await new Promise(resolve=>setTimeout(resolve,20));});
  assert.doesNotMatch(r.text(),/Checking saved training…|Saved training couldn’t be checked/);
  assert.equal(button('Check setup →'),undefined);
  // A settled, exact-version policy gap must still request action.
  const deficient=harness({managerTrainingRequirements:requirements(VERSION_A,{readiness:'coach_reference_training_required',missingPairs:[planningPair],fulfilledPairs:[],reason:'manager_required_reference_training_missing'})});
  const second=await render('../training/[slug]/training-source.tsx',{slug:'video-craft'},{bridge:deficient.bridge});
  try{assert.ok(second.getByText('Check setup →'));assert.match(second.text(),/Evidence accepted — reference training not ready/);}finally{second.cleanup();}
  assert.equal(r.calls.backend.some(call=>call.path==='/api/v2/me/run-requests'),false);
 }finally{r.cleanup();}
});

test('late home from an older version and typed version changes request reload rather than setup',async()=>{
 for(const typed of [false,true]){
  const h=harness(),prior=h.bridge.trainingLocal;let finish!:(value:any)=>void;
  Object.assign(h.bridge,{trainingIntakeScopeContractVersion:'1'});
  h.bridge.trainingLocal=async(operation,args)=>{
   if(operation==='home')return new Promise(resolve=>{finish=resolve;});
   if(operation==='scope')return {ok:true,scope:{agent:{name:'Video craft',currentVersionId:VERSION_B},session:{sessionId:NEW_SESSION,baseVersionId:VERSION_B,parentSessionId:null,terminal:false}}};
   return prior(operation,args);
  };
  const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft'},{bridge:h.bridge});
  try{
   const value=typed?{ok:false,reason:'training_version_changed'}:await prior('home',{});
   await r.act(async()=>{finish(value);await new Promise(resolve=>setTimeout(resolve,20));});
   assert.match(r.text(),/Agent version changed/);assert.ok(r.getByText('Reload training →'));
   assert.doesNotMatch(r.text(),/Check training setup|Checking saved training…|Saved training couldn’t be checked/);
   assert.match(r.text(),new RegExp(`Active version: ${VERSION_B.slice(0,8)}`));
   assert.equal(h.calls.some(call=>['accept','delivery','create','annotate'].includes(call.operation)),false);
  }finally{r.cleanup();}
 }
});

test('a background check superseded by teaching cannot raise a failure or replace the new source',async()=>{
 for(const fails of [false,true]){
  const h=harness(),prior=h.bridge.trainingLocal;let finish!:(value:any)=>void;
  Object.assign(h.bridge,{trainingIntakeScopeContractVersion:'1'});
  h.bridge.trainingLocal=async(operation,args)=>{
   if(operation==='home')return new Promise(resolve=>{finish=resolve;});
   if(operation==='scope')return {ok:true,scope:{agent:{name:'Video craft',currentVersionId:VERSION_A},session:{sessionId:SESSION,baseVersionId:VERSION_A,parentSessionId:null,terminal:false}}};
   return prior(operation,args);
  };
  const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft'},{bridge:h.bridge});
  try{
   await chooseDirectUpload(r);assert.ok(r.document.querySelector('#recording-analysis'));
   const value=fails?{ok:false,reason:'training_unavailable'}:await prior('home',{});
   await r.act(async()=>{finish(value);await new Promise(resolve=>setTimeout(resolve,20));});
   assert.ok(r.document.querySelector('#recording-analysis'));
   assert.doesNotMatch(r.text(),/Checking saved training…|Saved training couldn’t be checked|Check training setup/);
   assert.equal(r.queryByText('Check saved training'),null,'optional Train history is not mounted in annotation');
   assert.equal(h.calls.some(call=>['accept','delivery','annotate'].includes(call.operation)),false);
  }finally{r.cleanup();}
 }
});


test('Accept in the unified decision review activates only the displayed lesson and confirms fresh serving',async()=>{
 const h=harness(),chosen=NEW_SESSION,other=QUESTION,writes:any[]=[];let live:string[]=[];
 const record=(id:string)=>({recordId:id,recordDigest:DIGEST,summary:id===chosen?'Use a smooth connection between related ideas.':'Keep captions readable.',state:'candidate',included:true,admissionOrigin:'standing_policy',category:'taste',sourceKind:'trainer_feedback',policyReceiptId:TOKEN,policyReceiptDigest:DIGEST,sourceEventId:SOURCE_ID,sourceEventDigest:DIGEST,model:'claude-haiku-5-5',creativeDirections:[]});
 const guided=()=>({ok:true,contractVersion:'guided-training-changes.v1',binding:{sessionId:SESSION,agentFamilyId:RECORD,workflowVersionId:VERSION_A,snapshotDigest:DIGEST},policy:{policyId:null,policyDigest:null,revision:0,enabled:false},feedback:[],records:[record(chosen),record(other)],test:{snapshotDigest:null,scope:null,status:'not_run',runId:null,qualityScore:null,gaps:[],canTest:true},activation:{canApplyWithoutTest:true,canActivate:false,reason:null,servedSnapshotDigest:null,withdrawnSinceTest:0,testRequestId:null,serving:{mode:'activated_snapshot',candidateDiffers:true,activeRecordIds:live}},publication:{canPublish:false,reason:'publication_test_required',servedSnapshotDigest:null}});
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',familyId:RECORD,ownerId:SOURCE_ID},{bridge:h.bridge,fetch:(async(url:string,init:RequestInit={})=>{
  if(String(url).includes('/agent-training/coach'))return {ok:true,json:async()=>({ok:true,contractVersion:'training-coach-decisions.v1',complete:true,agents:[{id:RECORD,slug:'video-craft',name:'Video craft',description:'Video editing',versionId:VERSION_A,decisionsComplete:true,liveLessons:live.length,lastTaughtAt:live.length?'2026-11-21T12:00:00Z':null,listing:'not_listed',decisions:[chosen,other].filter(id=>!live.includes(id)).map(id=>({id,kind:'lesson',source:'record',sessionId:SESSION,versionId:VERSION_A,digest:DIGEST,createdAt:'2026-11-21T12:00:00Z'}))}]})};
  if(String(url).includes('/changes?')){if(init.method==='POST'){const body=JSON.parse(String(init.body));writes.push(body);assert.equal(body.recordId,chosen);assert.equal(body.recordDigest,DIGEST);assert.equal(body.recordAction,'add');live=[chosen];return {ok:true,json:async()=>({ok:true,contractVersion:'training-snapshot-activation.v1',activationId:TOKEN,activationDigest:DIGEST,sessionId:SESSION,workflowVersionId:VERSION_A,snapshotDigest:'b'.repeat(64),testRequestId:null,recordId:chosen,recordDigest:DIGEST,recordAction:'add',candidateSnapshotDigest:DIGEST,replay:false})};}return {ok:true,json:async()=>guided()};}
  return {ok:true,json:async()=>({ok:true,contractVersion:'training-chat.v1',canSend:false,turns:[],totalTurns:0})};
 }) as typeof fetch});
 Object.defineProperty(r.window,'crypto',{value:globalThis.crypto,configurable:true});
 try{
  const first=r.document.querySelector('.training-decision-card button')!;assert.ok(first);assert.equal(writes.length,0);await r.click(first);
  const dialog=r.document.querySelector('[role=dialog]')!;assert.match(dialog.textContent||'',/smooth connection/);assert.doesNotMatch(dialog.textContent||'',/Keep captions readable/);
  await r.click([...dialog.querySelectorAll('button')].find(b=>b.textContent==='Accept learning')!);
  assert.equal(writes.length,1);assert.equal(writes[0].expectedActiveVersionId,VERSION_A);assert.equal(writes[0].expectedSnapshotDigest,DIGEST);assert.equal(writes[0].testRequestId,null);assert.equal(writes[0].applicationMode,'without_sample');
  assert.deepEqual(live,[chosen]);assert.equal(r.document.querySelector('[role=dialog]'),null);assert.equal(r.document.querySelectorAll('.training-decision-card').length,1);assert.match(r.text(),/Added. It applies to your next run/);
  assert.equal(h.calls.some(c=>['annotate','accept','create'].includes(c.operation)),false);
 }finally{r.cleanup();}
});

for(const committed of [false,true,'unsupported'] as const)test(committed==='unsupported'?'unsupported coaching keeps the saved candidate and offers a next step':`an uncertain activation retry preserves its key and avoids a second admission (server committed: ${committed})`,async()=>{
 const h=harness(),chosen=NEW_SESSION,other=QUESTION,writes:any[]=[];let live:string[]=[],admitted=false,fail=true;const activationKeys:string[]=[];
 const record=(id:string)=>({recordId:id,recordDigest:DIGEST,summary:id===chosen?'Use a smooth connection between related ideas.':'Keep captions readable.',state:id===chosen&&!admitted?'suggested':'candidate',included:id!==chosen||admitted,admissionOrigin:id===chosen&&!admitted?'none':'standing_policy',category:'taste',sourceKind:'trainer_feedback',policyReceiptId:TOKEN,policyReceiptDigest:DIGEST,sourceEventId:SOURCE_ID,sourceEventDigest:DIGEST,model:'claude-haiku-5-5',creativeDirections:[]});
 const guided=()=>({ok:true,contractVersion:'guided-training-changes.v1',binding:{sessionId:SESSION,agentFamilyId:RECORD,workflowVersionId:VERSION_A,snapshotDigest:DIGEST},policy:{policyId:null,policyDigest:null,revision:0,enabled:false},feedback:[],records:[record(chosen),record(other)],test:{snapshotDigest:null,scope:null,status:'not_run',runId:null,qualityScore:null,gaps:[],canTest:true},activation:{canApplyWithoutTest:true,canActivate:false,reason:null,servedSnapshotDigest:null,withdrawnSinceTest:0,testRequestId:null,serving:{mode:'activated_snapshot',candidateDiffers:true,activeRecordIds:live}},publication:{canPublish:false,reason:'publication_test_required',servedSnapshotDigest:null}});
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',familyId:RECORD,ownerId:SOURCE_ID},{bridge:h.bridge,fetch:(async(url:string,init:RequestInit={})=>{
  if(String(url).includes('/agent-training/coach'))return {ok:true,json:async()=>({ok:true,contractVersion:'training-coach-decisions.v1',complete:true,agents:[{id:RECORD,slug:'video-craft',name:'Video craft',description:'Video editing',versionId:VERSION_A,decisionsComplete:true,liveLessons:live.length,lastTaughtAt:live.length?'2026-11-21T12:00:00Z':null,listing:'not_listed',decisions:[chosen,other].filter(id=>!live.includes(id)).map(id=>({id,kind:'lesson',source:'record',sessionId:SESSION,versionId:VERSION_A,digest:DIGEST,createdAt:'2026-11-21T12:00:00Z'}))}]})};
  if(String(url).includes('/changes?')){if(init.method==='POST'){const body=JSON.parse(String(init.body));writes.push(body);if(body.action==='admit'){admitted=true;return {ok:true,json:async()=>({ok:true})};}activationKeys.push((init.headers as any)['Idempotency-Key']);if(committed==='unsupported')return {ok:false,json:async()=>({ok:false,reason:'training_text_stage_unsupported'})};if(fail){fail=false;if(committed)live=[chosen];throw Error('network');}assert.equal(body.recordId,chosen);assert.equal(body.recordDigest,DIGEST);assert.equal(body.recordAction,'add');live=[chosen];return {ok:true,json:async()=>({ok:true,contractVersion:'training-snapshot-activation.v1',activationId:TOKEN,activationDigest:DIGEST,sessionId:SESSION,workflowVersionId:VERSION_A,snapshotDigest:'b'.repeat(64),testRequestId:null,recordId:chosen,recordDigest:DIGEST,recordAction:'add',candidateSnapshotDigest:DIGEST,replay:false})};}return {ok:true,json:async()=>guided()};}
  return {ok:true,json:async()=>({ok:true,contractVersion:'training-chat.v1',canSend:false,turns:[],totalTurns:0})};
 }) as typeof fetch});
 Object.defineProperty(r.window,'crypto',{value:globalThis.crypto,configurable:true});
 try{
  const first=r.document.querySelector('.training-decision-card button')!;assert.ok(first);assert.equal(writes.length,0);await r.click(first);
  const dialog=r.document.querySelector('[role=dialog]')!;assert.match(dialog.textContent||'',/smooth connection/);assert.doesNotMatch(dialog.textContent||'',/Keep captions readable/);
  await r.click([...dialog.querySelectorAll('button')].find(b=>b.textContent==='Accept learning')!);
  if(committed==='unsupported'){
   assert.equal(writes.length,2);assert.deepEqual(live,[]);
   assert.match(r.text(),/saved but isn.t active/i);assert.match(r.text(),/Review proposed update/);
   assert.doesNotMatch(r.text(),/The change is unconfirmed/);return;
  }
  assert.equal(writes.length,2);assert.deepEqual(live,committed?[chosen]:[]);assert.ok(r.document.querySelector('[role=dialog]'));await r.click([...r.document.querySelector('[role=dialog]')!.querySelectorAll('button')].find(b=>b.textContent==='Accept learning')!);assert.equal(writes.filter(w=>w.action==='admit').length,1);assert.equal(writes.filter(w=>w.recordAction==='add').length,2);assert.equal(activationKeys[0],activationKeys[1]);assert.equal(writes[0].expectedActiveVersionId,VERSION_A);assert.equal(writes[0].expectedSnapshotDigest,DIGEST);assert.equal(writes[1].testRequestId,null);assert.equal(writes[1].applicationMode,'without_sample');
  assert.deepEqual(live,[chosen]);assert.equal(r.document.querySelector('[role=dialog]'),null);assert.equal(r.document.querySelectorAll('.training-decision-card').length,1);assert.match(r.text(),/Added. It applies to your next run/);
  assert.equal(h.calls.some(c=>['annotate','accept','create'].includes(c.operation)),false);
 }finally{r.cleanup();}
});

test('Review all advances after Accept without automatically applying the next lesson',async()=>{
 const h=harness(),chosen=NEW_SESSION,other=QUESTION,writes:any[]=[];let live:string[]=[];
 const record=(id:string)=>({recordId:id,recordDigest:DIGEST,summary:id===chosen?'Use a smooth connection between related ideas.':'Keep captions readable.',state:'candidate',included:true,admissionOrigin:'standing_policy',category:'taste',sourceKind:'trainer_feedback',policyReceiptId:TOKEN,policyReceiptDigest:DIGEST,sourceEventId:SOURCE_ID,sourceEventDigest:DIGEST,model:'claude-haiku-5-5',creativeDirections:[]});
 const guided=()=>({ok:true,contractVersion:'guided-training-changes.v1',binding:{sessionId:SESSION,agentFamilyId:RECORD,workflowVersionId:VERSION_A,snapshotDigest:DIGEST},policy:{policyId:null,policyDigest:null,revision:0,enabled:false},feedback:[],records:[record(chosen),record(other)],test:{snapshotDigest:null,scope:null,status:'not_run',runId:null,qualityScore:null,gaps:[],canTest:true},activation:{canApplyWithoutTest:true,canActivate:false,reason:null,servedSnapshotDigest:null,withdrawnSinceTest:0,testRequestId:null,serving:{mode:'activated_snapshot',candidateDiffers:true,activeRecordIds:live}},publication:{canPublish:false,reason:'publication_test_required',servedSnapshotDigest:null}});
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',familyId:RECORD,ownerId:SOURCE_ID},{bridge:h.bridge,fetch:(async(url:string,init:RequestInit={})=>{
  if(String(url).includes('/agent-training/coach'))return {ok:true,json:async()=>({ok:true,contractVersion:'training-coach-decisions.v1',complete:true,agents:[{id:RECORD,slug:'video-craft',name:'Video craft',description:'Video editing',versionId:VERSION_A,decisionsComplete:true,liveLessons:live.length,lastTaughtAt:live.length?'2026-11-21T12:00:00Z':null,listing:'not_listed',decisions:[chosen,other].filter(id=>!live.includes(id)).map(id=>({id,kind:'lesson',source:'record',sessionId:SESSION,versionId:VERSION_A,digest:DIGEST,createdAt:'2026-11-21T12:00:00Z'}))}]})};
  if(String(url).includes('/changes?')){if(init.method==='POST'){const body=JSON.parse(String(init.body));writes.push(body);assert.equal(body.recordId,chosen);assert.equal(body.recordDigest,DIGEST);assert.equal(body.recordAction,'add');live=[chosen];return {ok:true,json:async()=>({ok:true,contractVersion:'training-snapshot-activation.v1',activationId:TOKEN,activationDigest:DIGEST,sessionId:SESSION,workflowVersionId:VERSION_A,snapshotDigest:'b'.repeat(64),testRequestId:null,recordId:chosen,recordDigest:DIGEST,recordAction:'add',candidateSnapshotDigest:DIGEST,replay:false})};}return {ok:true,json:async()=>guided()};}
  return {ok:true,json:async()=>({ok:true,contractVersion:'training-chat.v1',canSend:false,turns:[],totalTurns:0})};
 }) as typeof fetch});
 Object.defineProperty(r.window,'crypto',{value:globalThis.crypto,configurable:true});
 try{
  const first=r.getByText('Review all 2');assert.ok(first);assert.equal(writes.length,0);await r.click(first);
  const dialog=r.document.querySelector('[role=dialog]')!;assert.match(dialog.textContent||'',/smooth connection/);assert.doesNotMatch(dialog.textContent||'',/Keep captions readable/);
  await r.click([...dialog.querySelectorAll('button')].find(b=>b.textContent==='Accept learning')!);
  assert.equal(writes.length,1);assert.equal(writes[0].expectedActiveVersionId,VERSION_A);assert.equal(writes[0].expectedSnapshotDigest,DIGEST);assert.equal(writes[0].testRequestId,null);assert.equal(writes[0].applicationMode,'without_sample');
  assert.deepEqual(live,[chosen]);assert.match(r.document.querySelector('[role=dialog]')?.textContent||'',/Keep captions readable/);assert.equal(r.document.querySelectorAll('.training-decision-card').length,1);assert.match(r.text(),/Added. It applies to your next run/);
  assert.equal(h.calls.some(c=>['annotate','accept','create'].includes(c.operation)),false);
 }finally{r.cleanup();}
});

test('Review reopens the exact saved tool proposal without running analysis or queuing an edit',async()=>{
 const h=harness(),requests:Array<{url:string;init:RequestInit}>=[];
 const item={id:QUESTION,kind:'agent_change',source:'recording_agent',sessionId:SESSION,versionId:VERSION_A,digest:DIGEST,createdAt:'2026-11-21T12:00:00Z',summary:'Research visual references before planning.'};
 const proposal={suggestionId:QUESTION,suggestionDigest:DIGEST,capability:'web_reference_research',limitations:[],proposedChange:'Research visual references before planning.',methodSelection:'pending_existing_binder',binding:{sourceId:SOURCE_ID,sourceSha256:DIGEST,targetVersionId:VERSION_A,excerptId:RECORD,excerptDigest:DIGEST,frames:[0,100,200].map(timeMs=>({timeMs,frameSha256:DIGEST}))}};
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',familyId:RECORD,ownerId:SOURCE_ID},{bridge:h.bridge,fetch:(async(url:string,init:RequestInit={})=>{
  requests.push({url:String(url),init});
  if(String(url).includes('/agent-training/coach'))return {ok:true,json:async()=>({ok:true,contractVersion:'training-coach-decisions.v1',complete:true,agents:[{id:RECORD,slug:'video-craft',name:'Video craft',description:null,versionId:VERSION_A,decisionsComplete:true,liveLessons:0,lastTaughtAt:null,listing:'not_listed',decisions:[item]}]})};
  if(String(url).includes('/teaching-suggestion?')){assert.notEqual(init.method,'POST');assert.match(String(url),new RegExp(`suggestionId=${QUESTION}`));return {ok:true,json:async()=>({ok:true,contractVersion:'training-saved-recording-agent.v1',sessionId:SESSION,proposal})};}
  return {ok:true,json:async()=>({ok:true,contractVersion:'training-chat.v1',canSend:false,turns:[],totalTurns:0})};
 }) as typeof fetch});
 Object.defineProperty(r.window,'crypto',{value:globalThis.crypto,configurable:true});
 try{await r.click(r.document.querySelector('.training-decision-card button')!);
  const dialog=r.document.querySelector('[role=dialog]')!;assert.match(dialog.textContent||'',/Research visual references before planning/);assert.match(dialog.textContent||'',/Draft baseline operating method/);
  assert.equal(requests.filter(x=>x.url.includes('/teaching-suggestion?')).length,1);assert.equal(requests.some(x=>x.init.method==='POST'),false);
  assert.equal([...dialog.querySelectorAll('button')].find(x=>x.textContent==='Request this agent update')?.hasAttribute('disabled'),true);
 }finally{r.cleanup();}
});

test('one training workspace reads only its verified family and rejects a different family response',async()=>{
 const h=harness(),calls:Array<{url:string;signal:AbortSignal}>=[];let wrong=false;
 const props={slug:'video-craft',familyId:RECORD,ownerId:SOURCE_ID};
 const r=await render('../training/[slug]/training-source.tsx',props,{bridge:h.bridge,fetch:(async(url:string,init:RequestInit={})=>{
  if(String(url).includes('/agent-training/coach')){
   calls.push({url:String(url),signal:init.signal as AbortSignal});
   return {ok:true,json:async()=>({ok:true,contractVersion:'training-coach-decisions.v1',complete:true,agents:[{id:wrong?NEW_SESSION:RECORD,slug:'video-craft',name:'Video craft',description:null,versionId:VERSION_A,decisionsComplete:true,liveLessons:0,lastTaughtAt:null,listing:'not_listed',decisions:[]}]})};
  }
  return {ok:true,json:async()=>({ok:true,contractVersion:'training-chat.v1',canSend:false,turns:[],totalTurns:0})};
 }) as typeof fetch});
 try{
  assert.equal(calls.length,1);assert.equal(calls[0].url,`/api/agent-training/coach?familyId=${RECORD}&contractVersion=training-coach-decisions.v2`);
  assert.doesNotMatch(r.text(),/Suggestions couldn’t load/);
  wrong=true;await r.rerender({...props,ownerId:NEW_SESSION});
  assert.equal(calls.length,2);assert.equal(calls[0].signal.aborted,true,'old account read is cancelled');
  assert.match(r.text(),/Suggestions couldn’t load/,'a same-slug response from another family is refused');
 }finally{r.cleanup();}
});

test('an unknown family never falls back to the expensive whole Coach roster',async()=>{
 const h=harness(),calls:string[]=[];
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',ownerId:SOURCE_ID},{bridge:h.bridge,fetch:(async(url:string)=>{calls.push(String(url));return {ok:true,json:async()=>({ok:true,contractVersion:'training-chat.v1',canSend:false,turns:[],totalTurns:0})};}) as typeof fetch});
 try{
  assert.equal(calls.some(url=>url.includes('/agent-training/coach')),false);
  assert.match(r.text(),/Suggestions couldn’t load/);
  assert.equal((r.getByText('↑ Upload') as HTMLButtonElement).disabled,false,'independent teaching remains usable');
 }finally{r.cleanup();}
});


test('image Done saves to Coach, reloads exact feedback, gates AI separately and dismisses without admitting',async()=>{
 const h=harness({previewImage:VALID_FRAME}),requests:any[]=[];let saved:any=null,dismissed=false;
 const fetcher=(async(url:any,init:any={})=>{
  const path=String(url);if(path.includes('/coach?'))return {ok:true,json:async()=>({ok:true,contractVersion:'training-coach-decisions.v2',savedFeedbackReady:true,complete:true,agents:[{id:RECORD,slug:'video-craft',name:'Video craft',description:null,versionId:VERSION_A,decisionsComplete:true,liveLessons:0,lastTaughtAt:null,listing:'not_listed',decisions:saved&&!dismissed?[{id:QUESTION,kind:'feedback',source:'demo_annotation',sessionId:SESSION,versionId:VERSION_A,digest:DIGEST,createdAt:'2026-11-21T12:00:00Z',summary:'Keep the route visible.'}]:[]}]})};
  if(path.includes('/teaching-suggestion?')){
   requests.push({url:path,init});
   if(init.method!=='POST')return {ok:true,json:async()=>({ok:true,contractVersion:'training-demo-feedback.v1',annotationId:QUESTION,annotationDigest:DIGEST,annotation:saved})};
   const body=JSON.parse(init.body);
   if(body.action==='save'){const {action,expectedActiveVersionId,...annotation}=body;saved={contractVersion:'training-demo-annotation.v1',...annotation,targetVersionId:expectedActiveVersionId};return {ok:true,json:async()=>({ok:true,contractVersion:'training-demo-annotation.v1',annotationId:QUESTION,annotationDigest:DIGEST,annotation:saved})};}
   if(body.action==='queue')return {ok:true,json:async()=>({ok:true,contractVersion:'training-demo-queue.v1',annotationId:QUESTION,annotationDigest:DIGEST,eventId:SOURCE_ID})};
   if(body.action==='dismiss'){dismissed=true;return {ok:true,json:async()=>({ok:true,contractVersion:'training-demo-dismissal.v1',annotationId:QUESTION,annotationDigest:DIGEST,eventId:SOURCE_ID})};}
   return {ok:false,json:async()=>({ok:false,reason:'teaching_suggestion_provider_unavailable'})};
  }
  return {ok:true,json:async()=>({ok:false})};
 }) as typeof fetch;
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',ownerId:RECORD,familyId:RECORD},{bridge:h.bridge,fetch:fetcher});
 Object.defineProperty(r.window,'crypto',{value:globalThis.crypto,configurable:true});Object.assign(r.window,{TextEncoder});
 const flush=async()=>r.act(async()=>{await new Promise(resolve=>setTimeout(resolve,30));});
 try{
  await chooseDirectUpload(r);assert.ok(r.calls.push.at(-1)?.startsWith('/training/video-craft/annotate/'));assert.equal(r.document.querySelector('#training-companion'),null);
  await setTextarea(r,r.document.querySelector('[aria-label="Your feedback on this image"]')!,'Keep the route visible.');
  await r.click(r.getByText('Done teaching'));await flush();assert.equal(r.calls.push.at(-1),'/training/video-craft',r.text());
  assert.deepEqual(requests.map(x=>x.init.method==='POST'?JSON.parse(x.init.body).action:'read'),['save','queue']);
  assert.match(r.text(),/waiting for extraction/);const card=r.document.querySelector('.training-decision-card')!;assert.ok(card);await r.click(card.querySelector('button')!);await flush();
  assert.ok(r.calls.push.at(-1)?.includes('/annotate/feedback/'));assert.equal(requests.length,3);assert.match(r.text(),/This is your saved feedback/);
  assert.equal((r.document.querySelector('[aria-label="Your feedback on this image"]') as HTMLTextAreaElement).readOnly,true);
  await r.click(r.getByText('Extract training'));assert.equal(requests.length,3,'opening the AI disclosure does not analyze');
  const dialog=r.document.querySelector('[role="dialog"]')!;await r.click(dialog.querySelector('button.btn-primary')!);await flush();
  assert.equal(requests.length,4);assert.match(r.text(),/original feedback.*preserved/);assert.ok(r.document.querySelector('[aria-label="Saved teaching feedback"]'));
  await r.click(r.getByText('Dismiss feedback'));assert.equal(dismissed,false,'opening confirmation is not dismissal');assert.match(r.text(),/This cannot be undone/);await r.click(r.getByText('Keep feedback'));assert.equal(dismissed,false);await r.click(r.getByText('Dismiss feedback'));await r.click(r.getByText('Permanently dismiss feedback'));await flush();assert.equal(dismissed,true);assert.equal(r.calls.push.at(-1),'/training/video-craft');assert.equal(r.document.querySelector('.training-decision-card'),null);
  const initialStorage=Object.fromEntries(Array.from({length:r.window.localStorage.length},(_,i)=>{const key=r.window.localStorage.key(i)!;return [key,r.window.localStorage.getItem(key)!];})),requestsBeforeReload=requests.length;
  const reload=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',ownerId:RECORD,familyId:RECORD},{bridge:h.bridge,initialStorage,webCrypto:globalThis.crypto,fetch:fetcher});
  try{await reload.act(()=>new Promise(resolve=>setTimeout(resolve,30)));assert.equal(reload.queryByText('Continue your saved feedback'),null,'confirmed dismissal retires the recovery shortcut after reload');assert.equal(requests.length,requestsBeforeReload,'retirement never resends, extracts or dismisses automatically');}finally{reload.cleanup();}
  assert.equal(h.calls.some(c=>['annotate','accept','activate'].includes(c.operation)),false);
 }finally{r.cleanup();}
});


test('legacy or unavailable Coach keeps image notes editable but prevents an unconfirmed queue handoff',async()=>{
 for(const state of ['legacy','not-ready','unavailable']){
  const h=harness({previewImage:VALID_FRAME}),writes:any[]=[];
  const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',ownerId:RECORD,familyId:RECORD},{bridge:h.bridge,fetch:(async(url:any,init:any={})=>{
   if(String(url).includes('/coach?'))return {ok:state!=='unavailable',json:async()=>({ok:true,contractVersion:state==='legacy'?'training-coach-decisions.v1':'training-coach-decisions.v2',...(state==='legacy'?{}:{savedFeedbackReady:false}),complete:true,agents:[{id:RECORD,slug:'video-craft',name:'Video craft',description:null,versionId:VERSION_A,decisionsComplete:true,liveLessons:0,lastTaughtAt:null,listing:'not_listed',decisions:[]}]})};
   if(init.method==='POST')writes.push({url,init});return {ok:true,json:async()=>({ok:false})};
  }) as typeof fetch});
  try{await chooseDirectUpload(r);await setTextarea(r,r.document.querySelector('[aria-label="Your feedback on this image"]')!,'Keep this exact note.');
   assert.equal((r.getByText('Done teaching') as HTMLButtonElement).disabled,true);assert.match(r.text(),/Saving notes to Coach is not ready/);assert.equal(writes.length,0);assert.equal((r.document.querySelector('[aria-label="Your feedback on this image"]') as HTMLTextAreaElement).value,'Keep this exact note.');
  }finally{r.cleanup();}
 }
});

test('a reopened mark-only image explains the empty note and permits only explicit extraction',async()=>{
 for(const marked of [true,false]){
  let done=0;const spatial=marked?{geometry:{kind:'rect',x:.1,y:.2,width:.4,height:.3},sourceFrame:{visualWidth:320,visualHeight:180}}:null;
  const r=await render('../training/[slug]/training-image-player.tsx',{ownerId:RECORD,sourceId:SOURCE_ID,image:VALID_FRAME,timeMs:0,text:'',disabled:false,readOnly:true,initialSpatial:spatial,onChange:()=>assert.fail('a canonical note is immutable'),onDone:()=>{done++;}});
  try{const textarea=r.document.querySelector('textarea')!;assert.equal(textarea.readOnly,true);assert.equal(textarea.value,'');const button=r.getByText('Extract training') as HTMLButtonElement;
   assert.equal(button.disabled,!marked);assert.equal(done,0);if(marked){assert.match(r.text(),/marked region and no written note/);await r.click(button);assert.equal(done,1);}
  }finally{r.cleanup();}
 }
});


async function recoveryFixture(kind:'image'|'recording'){
 const metadata=source().metadata,frameTime=kind==='image'?0:1000;
 const moment={momentId:NEW_SESSION,startMs:1000,endMs:3500,region:{x:100000,y:200000,width:400000,height:300000},card:{whatToDo:'Keep the route visible.',why:'Show the actual geography.',insteadOf:'',howToCheck:'',whenNot:''},createdAt:'2026-11-22T12:00:00.000Z'};
 const rawAnnotation=JSON.stringify(kind==='image'?{role:'trainer_commentary',sourceKind:'upload',sourceId:SOURCE_ID,timeMs:frameTime,spatial:{geometry:{kind:'rect',x:.1,y:.2,width:.4,height:.3},sourceFrame:{visualWidth:1920,visualHeight:1080}},feedback:'Keep the route visible.'}:{role:'trainer_commentary',recordingId:RECORD,moment});
 const fingerprint=createHash('sha256').update(JSON.stringify(kind==='image'?{id:SESSION,version:VERSION_A,sourceId:SOURCE_ID,sourceSha256:metadata.sha256,rawAnnotation,frameTime}:{sessionId:SESSION,version:VERSION_A,sourceSha256:metadata.sha256,rawAnnotation})).digest('hex');
 const values:Record<string,string>={},storage={getItem:(key:string)=>values[key]||null,setItem:(key:string,value:string)=>{values[key]=value;}};
 const progress=extractionProgressFor(storage,`${RECORD}:${SESSION}:${VERSION_A}`,fingerprint);let saveKey='';let canonical:any;
 await saveFeedbackAnnotation({source:{sourceId:SOURCE_ID,token:TOKEN,metadata},timeMs:frameTime,rawAnnotation,versionId:VERSION_A,progress,
  check:async()=>{},checkpoint:()=>checkpointExtraction(storage,`${RECORD}:${SESSION}:${VERSION_A}`,progress),call:async()=>({ok:true,image:VALID_FRAME}),
  send:async(op,body:any,key)=>{assert.equal(op,'annotation');assert.equal(body.action,'save');saveKey=key!;const {action,expectedActiveVersionId,...annotation}=body;canonical={contractVersion:'training-demo-annotation.v1',...annotation,targetVersionId:expectedActiveVersionId};return {ok:true,contractVersion:'training-demo-annotation.v1',annotationId:QUESTION,annotationDigest:DIGEST,annotation:canonical};}});
 return {values,canonical,progress,saveKey,moment};
}
function recoveryCoach(complete=false){return {ok:true,contractVersion:'training-coach-decisions.v2',savedFeedbackReady:true,complete,agents:[{id:RECORD,slug:'video-craft',name:'Video craft',description:null,versionId:VERSION_A,decisionsComplete:complete,liveLessons:0,lastTaughtAt:null,listing:'not_listed',decisions:[]}]};}

test('legacy image and recording feedback remains discoverable, opens full-page and queues only on an explicit action',async()=>{
 for(const kind of ['image','recording'] as const){
  const f=await recoveryFixture(kind),h=harness({previewImage:VALID_FRAME}),posts:any[]=[],reads:string[]=[];
  const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',ownerId:RECORD,familyId:RECORD},{bridge:h.bridge,initialStorage:f.values,webCrypto:globalThis.crypto,fetch:(async(url:any,init:any={})=>{
   if(String(url).includes('/coach?'))return {ok:true,json:async()=>recoveryCoach()};
   if(String(url).includes('/teaching-suggestion?')){
    if(init.method!=='POST'){reads.push(String(url));return {ok:true,json:async()=>({ok:true,contractVersion:'training-demo-feedback.v1',annotationId:QUESTION,annotationDigest:DIGEST,annotation:f.canonical})};}
    const body=JSON.parse(init.body);posts.push({body,key:init.headers['Idempotency-Key']});assert.equal(body.action,'queue','the existing canonical note is not saved or analyzed again');return {ok:true,json:async()=>({ok:true,contractVersion:'training-demo-queue.v1',annotationId:QUESTION,annotationDigest:DIGEST,eventId:SOURCE_ID})};
   }return {ok:true,json:async()=>({ok:false})};
  }) as typeof fetch});
  try{
   await r.act(()=>new Promise(resolve=>setTimeout(resolve,30)));assert.ok(r.queryByText('Continue your saved feedback'));assert.equal(posts.length,0);assert.equal(reads.length,0);assert.equal(r.document.querySelectorAll('.training-decision-card').length,0,'recovery entries do not inflate Coach decisions');
   await r.click(r.getByText('Continue saved feedback'));await r.act(()=>new Promise(resolve=>setTimeout(resolve,30)));assert.match(r.calls.push.at(-1)!,/annotate\/feedback\//);assert.equal(reads.length,1);assert.equal(posts.length,0);assert.equal((r.document.querySelector('textarea[aria-label="Your feedback on this image"]') as HTMLTextAreaElement).readOnly,true);
   if(kind==='recording')assert.match(r.text(),/Marked range: 00:01.000 – 00:03.500/);
   await r.click(r.getByText('Send saved feedback to Coach'));await r.act(()=>new Promise(resolve=>setTimeout(resolve,30)));assert.equal(posts.length,1);assert.equal(posts[0].key,`workspace-queue:${QUESTION}`);assert.equal(posts[0].body.annotationDigest,DIGEST);assert.equal(r.calls.push.at(-1),'/training/video-craft');
   assert.ok(r.queryByText('Continue your saved feedback'),'absence from an incomplete Coach response cannot retire recovery history');assert.equal(h.calls.some(c=>['annotate','accept','activate'].includes(c.operation)),false);
  }finally{r.cleanup();}
 }
});

test('an uncertain accepted queue handoff survives leaving and a fresh mount, then retries the same annotation/key without AI',async()=>{
 const f=await recoveryFixture('image'),posts:any[]=[];let first=true,stored=f.values;
 for(let attempt=0;attempt<2;attempt++){
  const h=harness({previewImage:VALID_FRAME}),r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',ownerId:RECORD,familyId:RECORD},{bridge:h.bridge,initialStorage:stored,webCrypto:globalThis.crypto,fetch:(async(url:any,init:any={})=>{
   if(String(url).includes('/coach?'))return {ok:true,json:async()=>recoveryCoach()};
   if(String(url).includes('/teaching-suggestion?')){if(init.method!=='POST')return {ok:true,json:async()=>({ok:true,contractVersion:'training-demo-feedback.v1',annotationId:QUESTION,annotationDigest:DIGEST,annotation:f.canonical})};
    const body=JSON.parse(init.body);assert.equal(body.action,'queue');posts.push({body,key:init.headers['Idempotency-Key']});const uncertain=first;first=false;return {ok:!uncertain,json:async()=>uncertain?{ok:false,reason:'training_local_unavailable'}:{ok:true,contractVersion:'training-demo-queue.v1',annotationId:QUESTION,annotationDigest:DIGEST,eventId:SOURCE_ID,idempotent:true}};
   }return {ok:true,json:async()=>({ok:false})};
  }) as typeof fetch});
  try{await r.act(()=>new Promise(resolve=>setTimeout(resolve,30)));await r.click(r.getByText('Continue saved feedback'));await r.act(()=>new Promise(resolve=>setTimeout(resolve,30)));await r.click(r.getByText('Send saved feedback to Coach'));await r.act(()=>new Promise(resolve=>setTimeout(resolve,30)));
   if(!attempt){assert.match(r.text(),/handoff to Coach is unconfirmed/);await r.click(r.getByText('← Train'));assert.ok(r.queryByText('Continue your saved feedback'));stored=Object.fromEntries(Array.from({length:r.window.localStorage.length},(_,i)=>{const key=r.window.localStorage.key(i)!;return [key,r.window.localStorage.getItem(key)!];}));}
   else assert.equal(r.calls.push.at(-1),'/training/video-craft');
   assert.equal(h.calls.some(c=>['annotate','accept'].includes(c.operation)),false);
  }finally{r.cleanup();}
 }
 assert.equal(posts.length,2);assert.deepEqual(posts[0],posts[1]);assert.equal(posts[0].key,`workspace-queue:${QUESTION}`);assert.ok(f.saveKey.startsWith('workspace-note:'));
});

test('recovery refuses stale or wrong canonical bindings and preserves missing-media history without pending counts',async()=>{
 const f=await recoveryFixture('image');
 for(const problem of ['owner','session','version','digest','source','media']){
  const h=harness({previewImage:VALID_FRAME,...(problem==='media'?{localToken:null}:{})}),posts:any[]=[];
  const ownerId=problem==='owner'?NEW_SESSION:RECORD,target=problem==='session'?NEW_SESSION:SESSION;
  const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',ownerId,familyId:RECORD,...(['owner','media'].includes(problem)?{}:{annotationTarget:{kind:'feedback',annotationId:QUESTION,annotationDigest:DIGEST,sessionId:target}})},{bridge:h.bridge,initialStorage:f.values,webCrypto:globalThis.crypto,fetch:(async(url:any,init:any={})=>{
   if(String(url).includes('/coach?'))return {ok:true,json:async()=>recoveryCoach()};if(init.method==='POST'){posts.push(init);return {ok:false,json:async()=>({ok:false})};}
   if(String(url).includes('/teaching-suggestion?'))return {ok:problem!=='session',json:async()=>({ok:problem!=='session',contractVersion:'training-demo-feedback.v1',annotationId:QUESTION,annotationDigest:problem==='digest'?SOURCE_DIGEST:DIGEST,annotation:{...f.canonical,...(problem==='version'?{targetVersionId:VERSION_B}:{}),...(problem==='source'?{sourceSha256:DIGEST}:{})}})};return {ok:true,json:async()=>({ok:false})};
  }) as typeof fetch});
  try{await r.act(()=>new Promise(resolve=>setTimeout(resolve,30)));assert.equal(posts.length,0);assert.equal(r.document.querySelectorAll('.training-decision-card').length,0);assert.equal(r.queryByText('Send saved feedback to Coach'),null);
   if(problem==='owner')assert.equal(r.queryByText('Continue your saved feedback'),null);else if(problem==='media')assert.match(r.text(),/needs its original file|Some saved feedback/);else assert.match(r.text(),/saved feedback is unavailable|computer where you created/);
  }finally{r.cleanup();}
 }
});

test('an older saved-feedback URL redirects to the canonical reader before reopening or sending',async()=>{
 const f=await recoveryFixture('image'),h=harness({previewImage:VALID_FRAME});let reads=0,writes=0;
 const props={slug:'video-craft',ownerId:RECORD,familyId:RECORD,annotationTarget:{kind:'image',sourceId:SOURCE_ID,sessionId:SESSION,feedback:f.progress.fingerprint}};
 const r=await render('../training/[slug]/training-source.tsx',props,{bridge:h.bridge,initialStorage:f.values,webCrypto:globalThis.crypto,fetch:(async(url:any,init:any={})=>{
  if(String(url).includes('/coach?'))return {ok:true,json:async()=>recoveryCoach()};if(init.method==='POST'){writes++;return {ok:false,json:async()=>({ok:false})};}
  if(String(url).includes('/teaching-suggestion?')){reads++;return {ok:true,json:async()=>({ok:true,contractVersion:'training-demo-feedback.v1',annotationId:QUESTION,annotationDigest:DIGEST,annotation:f.canonical})};}return {ok:true,json:async()=>({ok:false})};
 }) as typeof fetch});
 try{await r.act(()=>new Promise(resolve=>setTimeout(resolve,30)));assert.match(r.calls.push.at(-1)!,/annotate\/feedback\//);assert.equal(writes,0);
  await r.rerender({...props,annotationTarget:{kind:'feedback',annotationId:QUESTION,annotationDigest:DIGEST,sessionId:SESSION}});await r.act(()=>new Promise(resolve=>setTimeout(resolve,30)));assert.equal(reads,1);assert.equal(writes,0);assert.equal((r.document.querySelector('textarea[aria-label="Your feedback on this image"]') as HTMLTextAreaElement).readOnly,true);
 }finally{r.cleanup();}
});

test('viewing canonical feedback does not create an unsaved draft or block the next result or image',async()=>{
 for(const kind of ['image','recording','missing-media'] as const){
  const f=await recoveryFixture(kind==='recording'?'recording':'image'),h=harness({previewImage:VALID_FRAME,...(kind==='missing-media'?{localToken:null}:{})});let writes=0;
  const props={slug:'video-craft',ownerId:RECORD,familyId:RECORD,recentRuns:[{id:QUESTION,date:'2026-11-11T12:00:00Z',status:'Done',artifact:null}]};
  const target={kind:'feedback',annotationId:QUESTION,annotationDigest:DIGEST,sessionId:SESSION};
  const r=await render('../training/[slug]/training-source.tsx',{...props,annotationTarget:target},{bridge:h.bridge,webCrypto:globalThis.crypto,fetch:(async(url:any,init:any={})=>{
   if(init.method==='POST'){writes++;return {ok:false,json:async()=>({ok:false})};}
   if(String(url).includes('/coach?'))return {ok:true,json:async()=>recoveryCoach()};
   if(String(url).includes('/teaching-suggestion?'))return {ok:true,json:async()=>({ok:true,contractVersion:'training-demo-feedback.v1',annotationId:QUESTION,annotationDigest:DIGEST,annotation:f.canonical})};
   return {ok:false,json:async()=>({ok:false})};
  }) as typeof fetch});
  const flush=()=>r.act(()=>new Promise(resolve=>setTimeout(resolve,30)));
  try{
   await flush();
   if(kind!=='missing-media')assert.equal((r.document.querySelector('textarea[aria-label="Your feedback on this image"]') as HTMLTextAreaElement).value,kind==='recording'?'What to do: Keep the route visible.\nWhy: Show the actual geography.':'Keep the route visible.');
   else assert.match(r.text(),/computer where you created it/);
   await r.click(r.getByText('← Train'));assert.equal(r.document.querySelector('[role="dialog"][aria-label="Leave without saving?"]'),null,'reading an immutable saved note is not editing');
   await r.click(r.document.querySelector('button[aria-label="Teach from latest result"]')!);await flush();
   assert.equal(r.calls.push.at(-1),`/training/video-craft/review/${QUESTION}`);assert.ok(r.document.querySelector('#training-run-player'));assert.doesNotMatch(r.text(),/Save or cancel your current note/);
   await r.click(r.getByText('← Coach'));await r.rerender({...props,annotationTarget:target});await flush();
   if(kind!=='missing-media'){
    await r.rerender({...props,annotationTarget:{kind:'recording',recordingId:RECORD,sourceId:SOURCE_ID,sessionId:SESSION}});await flush();
    assert.ok(r.document.querySelector('#recording-annotation'),'a direct transition can open the recording view');assert.doesNotMatch(r.text(),/Save or discard your current annotation/);
    await r.rerender({...props,annotationTarget:target});await flush();
   }
   await r.click(r.getByText('← Train'));
   if(kind!=='missing-media'){
    await r.click(r.getByText('Annotate source'));await flush();
    assert.equal((r.document.querySelector('textarea[aria-label="Your feedback on this image"]') as HTMLTextAreaElement).value,'','a new image annotation never inherits the canonical text');
   }
   assert.equal(writes,0);assert.equal(h.calls.some(c=>['annotate','accept','activate','recording'].includes(c.operation)),false);
  }finally{r.cleanup();}
 }
});

test('canonical feedback never overwrites a genuine image draft and its leave guard stays active',async()=>{
 const f=await recoveryFixture('image'),h=harness({previewImage:VALID_FRAME}),props={slug:'video-craft',ownerId:RECORD,familyId:RECORD};let writes=0;
 const r=await render('../training/[slug]/training-source.tsx',props,{bridge:h.bridge,webCrypto:globalThis.crypto,fetch:(async(url:any,init:any={})=>{
  if(init.method==='POST'){writes++;return {ok:false,json:async()=>({ok:false})};}
  if(String(url).includes('/coach?'))return {ok:true,json:async()=>recoveryCoach()};
  if(String(url).includes('/teaching-suggestion?'))return {ok:true,json:async()=>({ok:true,contractVersion:'training-demo-feedback.v1',annotationId:QUESTION,annotationDigest:DIGEST,annotation:f.canonical})};return {ok:false,json:async()=>({ok:false})};
 }) as typeof fetch});
 const flush=()=>r.act(()=>new Promise(resolve=>setTimeout(resolve,30)));
 try{
  await flush();await r.click(r.getByText('Annotate source'));await flush();
  await setTextarea(r,r.document.querySelector('textarea[aria-label="Your feedback on this image"]')!,'My actual unfinished note.');
  await r.rerender({...props,annotationTarget:{kind:'feedback',annotationId:QUESTION,annotationDigest:DIGEST,sessionId:SESSION}});await flush();
  assert.match(r.text(),/Finish or discard your current note before opening saved feedback/);
  assert.equal(r.document.querySelector('textarea[aria-label="Your feedback on this image"]'),null,'the canonical source never replaces the source under a real draft');
  await r.click(r.getByText('Send saved feedback to Coach'));assert.match(r.text(),/Finish or discard your current note before sending saved feedback/);assert.equal(writes,0);
  await r.click(r.getByText('Dismiss feedback'));await r.click(r.getByText('Permanently dismiss feedback'));assert.match(r.text(),/Finish or discard your current note before dismissing saved feedback/);assert.equal(writes,0);await r.click(r.getByText('Keep feedback'));
  await r.click(r.getByText('← Train'));assert.ok(r.document.querySelector('[role="dialog"][aria-label="Leave without saving?"]'));await r.click(r.getByText('Keep editing'));
  await r.rerender({...props,annotationTarget:{kind:'image',sourceId:SOURCE_ID,sessionId:SESSION}});await flush();
  assert.equal((r.document.querySelector('textarea[aria-label="Your feedback on this image"]') as HTMLTextAreaElement).value,'My actual unfinished note.');assert.equal(writes,0);
 }finally{r.cleanup();}
});

test('canonical image and recording extraction keeps the exact saved annotation and recovery fingerprint',async()=>{
 for(const kind of ['image','recording'] as const){
  const f=await recoveryFixture(kind),h=harness({previewImage:VALID_FRAME}),posts:any[]=[];
  const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',ownerId:RECORD,familyId:RECORD,annotationTarget:{kind:'feedback',annotationId:QUESTION,annotationDigest:DIGEST,sessionId:SESSION}},{bridge:h.bridge,webCrypto:globalThis.crypto,fetch:(async(url:any,init:any={})=>{
   if(String(url).includes('/coach?'))return {ok:true,json:async()=>recoveryCoach()};
   if(String(url).includes('/teaching-suggestion?')){
    if(init.method!=='POST')return {ok:true,json:async()=>({ok:true,contractVersion:'training-demo-feedback.v1',annotationId:QUESTION,annotationDigest:DIGEST,annotation:f.canonical})};
    const body=JSON.parse(init.body);posts.push(body);return {ok:false,json:async()=>({ok:false,reason:'teaching_suggestion_provider_unavailable'})};
   }return {ok:false,json:async()=>({ok:false})};
  }) as typeof fetch});
  try{
   await r.act(()=>new Promise(resolve=>setTimeout(resolve,30)));assert.equal(posts.length,0);
   await r.click(r.getByText('Extract training'));assert.equal(posts.length,0);
   const dialog=r.document.querySelector('[role="dialog"][aria-label="Find training and agent improvements?"]')!;assert.ok(dialog);await r.click(dialog.querySelector('button.btn-primary')!);
   await r.act(()=>new Promise(resolve=>setTimeout(resolve,30)));
   assert.equal(posts.length,1);assert.equal(posts[0].mode,'demonstration','the canonical annotation is reused rather than saved again');assert.equal(posts[0].annotationId,QUESTION);assert.equal(posts[0].annotationDigest,DIGEST);assert.equal(posts[0].timeMs,f.canonical.timeMs);assert.equal(posts[0].frameSha256,f.canonical.frameSha256);
   const progressKeys=Array.from({length:r.window.localStorage.length},(_,i)=>r.window.localStorage.key(i)!).filter(key=>key.startsWith('implexa:training-extraction:v1:'));
   assert.equal(progressKeys.length,1);const progress=JSON.parse(r.window.localStorage.getItem(progressKeys[0])!).progress;assert.equal(progress.fingerprint,f.progress.fingerprint);assert.equal(progress.annotation.rawAnnotation,f.canonical.rawAnnotation);
   assert.equal(h.calls.some(c=>['annotate','accept','activate'].includes(c.operation)),false);
  }finally{r.cleanup();}
 }
});

test('explicit Leave without saving retires only mutable wording and allows the next saved note',async()=>{
 const f=await recoveryFixture('image'),h=harness({previewImage:VALID_FRAME}),props={slug:'video-craft',ownerId:RECORD,familyId:RECORD};let writes=0;
 const r=await render('../training/[slug]/training-source.tsx',props,{bridge:h.bridge,webCrypto:globalThis.crypto,fetch:(async(url:any,init:any={})=>{
  if(init.method==='POST'){writes++;return {ok:false,json:async()=>({ok:false})};}
  if(String(url).includes('/coach?'))return {ok:true,json:async()=>recoveryCoach()};
  if(String(url).includes('/teaching-suggestion?'))return {ok:true,json:async()=>({ok:true,contractVersion:'training-demo-feedback.v1',annotationId:QUESTION,annotationDigest:DIGEST,annotation:f.canonical})};return {ok:false,json:async()=>({ok:false})};
 }) as typeof fetch});
 const flush=()=>r.act(()=>new Promise(resolve=>setTimeout(resolve,30)));
 try{
  await flush();await r.click(r.getByText('Annotate source'));await flush();await setTextarea(r,r.document.querySelector('textarea[aria-label="Your feedback on this image"]')!,'Discard this unfinished wording.');
  await r.click(r.getByText('← Train'));await r.click(r.document.querySelector('[role="dialog"][aria-label="Leave without saving?"] button.btn-danger')!);
  assert.equal(r.calls.push.at(-1),'/training/video-craft');
  await r.rerender({...props,annotationTarget:{kind:'feedback',annotationId:QUESTION,annotationDigest:DIGEST,sessionId:SESSION}});await flush();
  assert.equal((r.document.querySelector('textarea[aria-label="Your feedback on this image"]') as HTMLTextAreaElement).value,'Keep the route visible.');assert.doesNotMatch(r.text(),/Finish or discard/);
  await r.click(r.getByText('← Train'));assert.equal(r.document.querySelector('[role="dialog"][aria-label="Leave without saving?"]'),null);assert.equal(writes,0);
 }finally{r.cleanup();}
});

test('canonical mark-only feedback keeps frame controls locked without creating an unfinished text draft',async()=>{
 const f=await recoveryFixture('image'),h=harness({previewImage:VALID_FRAME}),raw=JSON.parse(f.canonical.rawAnnotation);raw.feedback='';f.canonical.rawAnnotation=JSON.stringify(raw);let writes=0;
 const r=await render('../training/[slug]/training-source.tsx',{slug:'video-craft',ownerId:RECORD,familyId:RECORD,annotationTarget:{kind:'feedback',annotationId:QUESTION,annotationDigest:DIGEST,sessionId:SESSION}},{bridge:h.bridge,webCrypto:globalThis.crypto,fetch:(async(url:any,init:any={})=>{
  if(init.method==='POST'){writes++;return {ok:false,json:async()=>({ok:false})};}if(String(url).includes('/coach?'))return {ok:true,json:async()=>recoveryCoach()};if(String(url).includes('/teaching-suggestion?'))return {ok:true,json:async()=>({ok:true,contractVersion:'training-demo-feedback.v1',annotationId:QUESTION,annotationDigest:DIGEST,annotation:f.canonical})};return {ok:false,json:async()=>({ok:false})};
 }) as typeof fetch});
 try{
  await r.act(()=>new Promise(resolve=>setTimeout(resolve,30)));assert.equal((r.document.querySelector('textarea[aria-label="Your feedback on this image"]') as HTMLTextAreaElement).value,'');assert.equal((r.document.querySelector('input[aria-label="Training video frame"]') as HTMLInputElement).disabled,true);assert.equal((r.getByText('Open this frame') as HTMLButtonElement).disabled,true);assert.equal((r.getByText('Extract training') as HTMLButtonElement).disabled,false);
  await r.click(r.getByText('← Train'));assert.equal(r.document.querySelector('[role="dialog"][aria-label="Leave without saving?"]'),null);assert.equal(writes,0);
 }finally{r.cleanup();}
});

test('switching between canonical notes hides the previous text until the exact next record arrives',async()=>{
 const f=await recoveryFixture('image'),h=harness({previewImage:VALID_FRAME}),props={slug:'video-craft',ownerId:RECORD,familyId:RECORD};let release:()=>void=()=>{},writes=0;
 const wait=new Promise<void>(resolve=>{release=resolve;}),other={...f.canonical,rawAnnotation:JSON.stringify({...JSON.parse(f.canonical.rawAnnotation),feedback:'Another saved instruction.'})};
 const r=await render('../training/[slug]/training-source.tsx',{...props,annotationTarget:{kind:'feedback',annotationId:QUESTION,annotationDigest:DIGEST,sessionId:SESSION}},{bridge:h.bridge,webCrypto:globalThis.crypto,fetch:(async(url:any,init:any={})=>{
  if(init.method==='POST'){writes++;return {ok:false,json:async()=>({ok:false})};}if(String(url).includes('/coach?'))return {ok:true,json:async()=>recoveryCoach()};
  if(String(url).includes('/teaching-suggestion?')){const b=new URL(String(url),'https://dashboard.test').searchParams.get('annotationId')===NEW_SESSION;return {ok:true,json:async()=>{if(b)await wait;return {ok:true,contractVersion:'training-demo-feedback.v1',annotationId:b?NEW_SESSION:QUESTION,annotationDigest:b?SOURCE_DIGEST:DIGEST,annotation:b?other:f.canonical};}};}return {ok:false,json:async()=>({ok:false})};
 }) as typeof fetch});
 const flush=()=>r.act(()=>new Promise(resolve=>setTimeout(resolve,30)));
 try{
  await flush();assert.equal((r.document.querySelector('textarea[aria-label="Your feedback on this image"]') as HTMLTextAreaElement).value,'Keep the route visible.');
  await r.rerender({...props,annotationTarget:{kind:'feedback',annotationId:NEW_SESSION,annotationDigest:SOURCE_DIGEST,sessionId:SESSION}});
  assert.equal(r.document.querySelector('textarea[aria-label="Your feedback on this image"]'),null,'no stale original is shown under the next record identity');
  await r.act(()=>release());await flush();assert.equal((r.document.querySelector('textarea[aria-label="Your feedback on this image"]') as HTMLTextAreaElement).value,'Another saved instruction.');
  await r.click(r.getByText('← Train'));assert.equal(r.document.querySelector('[role="dialog"][aria-label="Leave without saving?"]'),null);assert.equal(writes,0);
 }finally{release();r.cleanup();}
});

test('confirmed discard of a real result composer retires its unmounted dirty flag before saved feedback',async()=>{
 const f=await recoveryFixture('image'),h=harness({previewImage:VALID_FRAME}),props={slug:'owned',ownerId:RECORD,familyId:RECORD,recentRuns:[{id:QUESTION,date:'2026-11-11T12:00:00Z',status:'Done',artifact:null}]};let writes=0;
 const produced=JSON.parse(readFileSync(new URL('../../../../lib/test/fixtures/training-owner-context/training-run-review.json',import.meta.url),'utf8'));assert.equal(produced.status,200);
 const r=await render('../training/[slug]/training-source.tsx',{...props,annotationTarget:{kind:'result',runId:QUESTION}},{bridge:h.bridge,webCrypto:globalThis.crypto,fetch:(async(url:any,init:any={})=>{
  if(init.method==='POST'){writes++;return {ok:false,json:async()=>({ok:false})};}if(String(url).includes('/coach?'))return {ok:true,json:async()=>recoveryCoach()};
  if(String(url).includes('/run-review?'))return {ok:produced.status===200,status:produced.status,headers:produced.headers,json:async()=>produced.body};
  if(String(url).includes('/teaching-suggestion?'))return {ok:true,json:async()=>({ok:true,contractVersion:'training-demo-feedback.v1',annotationId:QUESTION,annotationDigest:DIGEST,annotation:f.canonical})};return {ok:false,json:async()=>({ok:false})};
 }) as typeof fetch});
 const flush=()=>r.act(()=>new Promise(resolve=>setTimeout(resolve,30)));
 try{
  await flush();await r.click(r.getByText('+ Add feedback'));await setTextarea(r,r.document.querySelector('textarea[placeholder="What should change here?"]')!,'An unfinished result correction.');
  await r.click(r.getByText('← Coach'));assert.ok(r.document.querySelector('[role="dialog"][aria-label="Leave without saving?"]'));await r.click(r.getByText('Keep editing'));assert.equal((r.document.querySelector('textarea[placeholder="What should change here?"]') as HTMLTextAreaElement).value,'An unfinished result correction.');
  await r.click(r.getByText('← Coach'));await r.click(r.document.querySelector('[role="dialog"][aria-label="Leave without saving?"] button.btn-danger')!);
  await r.rerender({...props,annotationTarget:{kind:'feedback',annotationId:QUESTION,annotationDigest:DIGEST,sessionId:SESSION}});await flush();assert.equal((r.document.querySelector('textarea[aria-label="Your feedback on this image"]') as HTMLTextAreaElement).value,'Keep the route visible.');assert.doesNotMatch(r.text(),/Finish or discard/);
  await r.click(r.getByText('← Train'));assert.equal(r.document.querySelector('[role="dialog"][aria-label="Leave without saving?"]'),null);await r.click(r.document.querySelector('button[aria-label="Teach from latest result"]')!);await flush();assert.ok(r.document.querySelector('#training-run-player'));assert.equal(r.calls.push.at(-1),`/training/owned/review/${QUESTION}`);assert.equal(writes,0);
 }finally{r.cleanup();}
});

test('Coach lessons settle with or without a Desktop training session and keep private Work rules separate',async()=>{
 const response=JSON.parse(readFileSync(new URL('../../../../lib/test/fixtures/training-owner-context/coach-family.json',import.meta.url),'utf8'));
 const agent=response.body.agents[0];
 for(const desktop of [false,true]) for(const unavailable of [false,true]){
  const bridge=desktop?harness({currentVersion:agent.versionId}).bridge:null;
  const r=await render('../training/[slug]/training-source.tsx',{slug:agent.slug,familyId:agent.id,ownerId:SOURCE_ID},{
   bridge,fetch:(async(url:string)=>{
    if(!url.includes('/agent-training/coach?')||unavailable)throw Error('Unavailable');
    return {ok:true,json:async()=>response.body};
   }) as typeof fetch,
  });
  try{
   const learnings=r.document.querySelector('.training-learned')!;
   assert.ok(learnings);
   assert.doesNotMatch(learnings.textContent||'',/Checking applied learnings|Checking Coach lessons/);
   assert.match(learnings.textContent||'',unavailable?/Coach lessons couldn’t load/:/No Coach lessons are active/);
   assert.doesNotMatch(learnings.textContent||'',/No learnings have been applied|Not taught yet/);
   if(unavailable)assert.doesNotMatch(learnings.textContent||'',/No Coach lessons/);
   const rules=learnings.querySelector('a[href*="#agent-learnings"]');
   assert.equal(rules?.getAttribute('href'),`/workflows/${agent.slug}?source=generated&tab=setup#agent-learnings`);
   assert.match(rules?.textContent||'',/private rules from Work/i);
  }finally{r.cleanup();}
 }
});
