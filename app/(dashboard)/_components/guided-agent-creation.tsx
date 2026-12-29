'use client';

import {ChatFrame,ChatMessage,ChatComposer,ChatChoices,ChatAttachmentMenu} from './agent-chat';
import {reviewedHubSources,hasReviewedHubSource,isPrivatePlan,type PrivatePlan,appendReferences,creationQuestionChoices,hasPublicReferences,isSourceResults,visibleCreationMessage,type PublicReference,type SourceResults,type SuggestedReference} from '@/lib/agent-creation-brief';
import Modal from './modal';
import {useEffect,useId,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import Link from 'next/link';
import {appDeepLink} from '@/lib/desktop';
import {macDownloadUrl} from '@/lib/app-links';
import CopyText from './copy-text';
import {createAgentBuild,retrySavedBuild} from '@/lib/plan-review';
import {fileName,MAX_RUN_FILES,composeNoteWithFiles,useRunAttachments,ATTACH_BUILD_MARKER} from './run-attachments';
import {isCreationDraftRead,type CreationDraftRead,type CreationEngine,type CreationPlanner,type CreationTurn} from '@/lib/agent-creation-brief';
import {createReviewRecorderClient, formatRecordingDuration, recorderErrorMessage, recordingMomentText, recordingPlayerHref, type RecordingDetail} from '@/lib/review-recorder';
import NewReview,{type RecorderComposerTools} from '../review/new/new-review';
import {CHAT_ASSISTANT_LABELS,useTukidoChat} from './tukido-chat-context';

type PlannerEngine = {engine:CreationEngine;connected:boolean;defaultModel:string|null;models?:string[]};
type ReplyActivity = {draftId:string;message:string};
type DraftTurn = {draftId:string;turnId:string;message:string;baseReplyId:string|null;baseDraftId:string|null;consent:true;mode?:'playbook'};
type PlannerBridge = {
 readAgentProposal?:(input:{ownerId:string;reference:string})=>Promise<{ok:boolean;privatePlan?:unknown}>;
 creationPlannerOptions?: (ownerId:string) => Promise<{ok:boolean;engines?:PlannerEngine[];defaultEngine?:CreationEngine|null}>;
 prepareCreationTurn?: (input:CreationPlanner & {ownerId:string;phase:'start'|'resume';turn:DraftTurn;publicStudy?:boolean}) => Promise<unknown>;
};
const engineName = {claude:'Claude',codex:'Codex'} as const;
function plannerBridge(): PlannerBridge | undefined {
 return typeof window==='undefined'?undefined:(window as Window & {implexaDesktop?:PlannerBridge}).implexaDesktop;
}

const documentFormats = /\.(txt|md|markdown|csv|tsv)$/i;
const recordingPlannerText=(text:string)=>`Recording notes and transcript for this plan (reference material):\n${text.trim()}`;

async function readDraftDocument(file: File): Promise<string> {
 const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
  const reader = new window.FileReader();
  reader.onload = () => resolve(reader.result as ArrayBuffer);
  reader.onerror = () => reject(new Error(`Could not read ${file.name}. Select the file again.`));
  reader.readAsArrayBuffer(file);
 });
 let content: string;
 try { content = new TextDecoder('utf-8', {fatal:true}).decode(buffer); }
 catch { throw new Error(`Save ${file.name} as UTF-8 text and attach it again.`); }
 if (!content.trim() || /[\u0000-\u0008\u000e-\u001f]/.test(content)) throw new Error(`${file.name} has no readable document text.`);
 return content;
}

const sourceLabels={repository:'GitHub',method:'Method',model:'Hugging Face model',space:'Hugging Face Space',mcp:'MCP Registry',curated:'Curated list'};
function ReferenceCredit({item}:{item:PublicReference}){
 const version=item.kind==='method'?item.digest:item.kind==='repository'?item.commit:item.version;
 return <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
  <a href={item.url} target="_blank" rel="noopener noreferrer" className="font-medium underline underline-offset-2">{item.name} ↗</a>
  <p className="text-secondary text-ink-400">{sourceLabels[item.kind]} · {item.author} ·
   {item.kind==='repository'&&<> {item.stars.toLocaleString('en-US')} stars ·</>} {item.license||'License unknown'} ·
   {item.kind==='method'?' Snapshot ': ' '}<code title={version}>{item.kind==='mcp'?version:version.slice(0,8)}</code></p>
  {item.provenance?.filter(p=>p.url!==item.url||p.kind!==item.kind||p.author!==item.author||p.license!==item.license)
    .map((p,index)=><p className="text-secondary text-ink-400" key={index}>Also listed by <a href={p.url} target="_blank" rel="noopener noreferrer" className="underline">
      {p.author} · {sourceLabels[p.kind]}</a> · {p.license||'License unknown'} · <code title={p.version}>{p.version.slice(0,8)}</code></p>)}
  <p className="text-ui text-ink-300">{item.description}{item.description.length===200&&!/[.!?…]$/.test(item.description)&&'…'}</p>
 </div>;
}

function sourceSummary(items:PublicReference[]){
 if(items.some(i=>i.planningOnly))return items.length+' catalog '+(items.length===1?'reference':'references');
 const methods=items.filter(i=>i.kind==='method').length,projects=items.length-methods;
 return [methods&&methods+' '+(methods===1?'method':'methods'),projects&&projects+' GitHub '+(projects===1?'project':'projects')].filter(Boolean).join(' and ');
}
function SourceOffer({items,disabled,make,skip,steer,canMake=true,subject,localTool}:{
 localTool?:{project:string;plan:()=>void};
 items:SuggestedReference[];disabled:boolean;make:()=>void;skip:()=>void;steer:()=>void;canMake?:boolean;subject:string;
}){
 return <section aria-label="Private agent recommendation" className="min-w-0 space-y-3 rounded-xl border border-ink-700 bg-ink-900 p-4 text-ui">
  <div><p className="text-secondary text-ink-400">Private agent · {subject}</p>
   <p className="mt-1 font-medium">I recommend {sourceSummary(items)} for this job.</p></div>
  <details><summary className="cursor-pointer underline underline-offset-2">View sources and contributors</summary>
   <ul className="mt-2 max-h-[30dvh] divide-y divide-ink-700 overflow-auto overscroll-contain">
    {items.map(item=><li key={item.url} className="py-2"><ReferenceCredit item={item}/></li>)}
   </ul>
  </details>
  {items.some(i=>i.planningOnly)?<p className="text-secondary text-ink-300">I’ll use these descriptions to draft steps for review. Licenses and compatibility still need checking. No tools will be installed or connected, and no files will go to these services.</p>:localTool?<p className="text-secondary text-ink-300">Check whether Tukido can run {localTool.project} locally, or use its documentation as a guide. You’ll review any required tools before building. Neither choice installs software or starts a job.</p>:
  <p className="text-secondary text-ink-300">I’ll read the selected public guides and show which decisions they inform. Review the steps before building. Nothing gets installed or run.</p>}
  <div className="flex flex-wrap items-center gap-4">
   {localTool&&<button type="button" className="btn-primary" onClick={localTool.plan} disabled={disabled||!canMake}>Plan local tool</button>}
   <button type="button" className={localTool?"workspace-decision-link":"btn-primary"} onClick={make} disabled={disabled||!canMake}>{localTool?'Use as guide':'Make it'}</button>
   <button type="button" className="workspace-decision-link" onClick={skip} disabled={disabled}>Skip it</button>
   <button type="button" className="workspace-decision-link" onClick={steer} disabled={disabled}>Suggest a change</button>
  </div>
 </section>;
}

function PublicSourcePicker({draftId,onClose,onSelect,replacing,brief,initialTopic='',onMake,canMake}:{
 draftId:string;onClose:()=>void;onSelect:(items:SuggestedReference[],steering:string)=>void;replacing:boolean;brief:string;initialTopic?:string;
 onMake:(items:SuggestedReference[],steering:string)=>void;canMake:boolean;
}){
 const [topic,setTopic]=useState(initialTopic),[loading,setLoading]=useState(false),[error,setError]=useState('');
 const [results,setResults]=useState<SourceResults|null>(null),[picked,setPicked]=useState<SuggestedReference[]>([]);
 const [adjust,setAdjust]=useState(''),[include,setInclude]=useState('all'),[project,setProject]=useState('');
 const feedback=useRef<HTMLInputElement>(null);
 const request=useRef<AbortController|null>(null);
 useEffect(()=>()=>request.current?.abort(),[]);
 const reset=()=>{setError('');setResults(null);setPicked([]);};
 const search=async()=>{
  if(request.current)return;
  const keywords=topic.trim().toLowerCase().replace(/ +/g,' ');
  if(!/^[a-z][a-z0-9]+( [a-z0-9]+)*$/.test(keywords)){
   setError('Enter a short public topic such as “video editing”. Leave out private details and URLs.');return;
  }
  const repo=project.trim().replace(/^https:\/\/github\.com\//i,'').replace(/\/$/,'');
  if(project.trim()&&(!/^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_][a-z0-9_.-]{0,99}$/i.test(repo)||repo.includes('..'))){
   setError('Use the public GitHub project name in owner/repository format.');return;
  }
  const controller=new AbortController();request.current=controller;
  setLoading(true);reset();
  try{
   const response=await fetch('/api/agents/creation-draft',{method:'POST',cache:'no-store',
    headers:{'content-type':'application/json'},body:JSON.stringify({action:'sources',draftId,topic:keywords,
     ...(adjust.trim()?{focus:adjust.trim()}:{}),...(include!=='all'?{include}:{}),...(repo?{project:repo}:{})}),signal:controller.signal});
   const result=await response.json();
   if(controller.signal.aborted)return;
   if(result?.reason==='creation_sources_too_large'){setError('These references exceed the planner’s message size. Narrow the topic and try again.');return;}
   if(!response.ok||!isSourceResults(result,include))throw Error();
   setResults(result);setPicked(result.items);
  }catch{
   if(!controller.signal.aborted)setError('Source search is unavailable. Try again or keep planning without it.');
  }finally{request.current=null;if(!controller.signal.aborted)setLoading(false);}
 };
 const incomplete=results&&Object.values(results).includes('unavailable');
 const missing=results&&project.trim()&&!results.items.some(i=>i.kind==='repository');
 const change=()=>feedback.current?.focus();
 return createPortal(<Modal open title="Find public sources" onClose={onClose} maxWidth="max-w-xl">
  <form className="space-y-3" onSubmit={e=>{e.preventDefault();void search();}}>
   <label htmlFor="build-public-topic" className="block text-ui font-medium">What should this agent specialize in?</label>
   <div className="flex flex-wrap items-center gap-2">
    <input id="build-public-topic" aria-describedby="build-public-consent" className="min-w-0 flex-1 basis-44 rounded-lg border border-ink-700 bg-ink-950 p-2"
     maxLength={99} value={topic} disabled={loading} onChange={e=>{setTopic(e.target.value);reset();}}
     placeholder="Local SEO" autoComplete="off" spellCheck={false}/>
    <button type="submit" className="btn-primary" disabled={loading||!topic.trim()}>Recommend</button>
   </div>
   <input ref={feedback} aria-label="Steer the recommendation" className="w-full rounded-lg border border-ink-700 bg-ink-950 p-2 text-ui"
     maxLength={2000} value={adjust} disabled={loading} onChange={e=>{setAdjust(e.target.value);reset();}} placeholder="Tell me what to prioritize…"/>
   <div><label className="text-secondary" htmlFor="build-public-scope">Choose which sources to consider</label>
    <select id="build-public-scope" aria-label="Sources to consider" className="my-2 w-full rounded-lg border border-ink-700 bg-ink-950 p-2" value={include}
      disabled={loading} onChange={e=>{setInclude(e.target.value);setProject('');reset();}}>
     <option value="all">Methods and GitHub</option>
     <option value="expanded">All six sources · catalog descriptions</option>
     <option value="models">Hugging Face models</option><option value="spaces">Hugging Face Spaces</option>
     <option value="curated">Curated GitHub lists</option><option value="mcp">Official MCP Registry</option>
     <option value="methods">Methods only</option><option value="repositories">GitHub only</option>
    </select>
    {['repositories','all'].includes(include)&&<input value={project} maxLength={160} aria-label="Use a specific public GitHub project" className="w-full rounded-lg border border-ink-700 bg-ink-950 p-2"
     placeholder="Optional GitHub project · owner/repository" disabled={loading} onChange={e=>{setProject(e.target.value);reset();}}/>}
   </div>
   <p id="build-public-consent" className="text-secondary text-ink-300">{include==='methods'?'Search stays in Tukido.':project.trim()?'Only the public project name goes to GitHub.':
    include==='expanded'?'Recommend searches indexed methods, GitHub projects and curated lists, Hugging Face models and Spaces, and the official MCP Registry. Only the public topic leaves Tukido.':
    'Only the public topic goes to '+(include==='mcp'?'the official MCP Registry':include==='models'||include==='spaces'?'Hugging Face':'GitHub')+'.'} Preferences stay out of public searches.</p>
  </form>
  {loading&&<p className="mt-4 flex items-center gap-2 text-ui" role="status"><span aria-hidden className="h-4 w-4 rounded-full border-2 border-ink-600 border-t-brand-500 motion-safe:animate-spin"/>Finding relevant sources…</p>}
  {error&&<p role="alert" className="mt-4 text-ui text-state-needs">{error}</p>}
  {results&&<div className="mt-4 space-y-3">
   <div role="status" className="text-ui text-ink-300">
    {results.methods==='unavailable'&&<p>Method search is unavailable.</p>}
    {results.repositories==='unavailable'&&<p>GitHub search is unavailable.</p>}
    {results.models==='unavailable'&&<p>Hugging Face model search is unavailable.</p>}
    {results.spaces==='unavailable'&&<p>Hugging Face Spaces search is unavailable.</p>}
    {results.mcp==='unavailable'&&<p>MCP Registry search is unavailable.</p>}
    {results.curated==='unavailable'&&<p>Curated list search is unavailable.</p>}
    {!!results.withheld?.length&&<details><summary>{results.withheld.length} restricted {results.withheld.length===1?'model requires':'models require'} separate access. Excluded from this plan.</summary>
      <ul>{results.withheld.map(r=><li className="break-all" key={r.url}><a href={r.url} className="underline" target="_blank" rel="noopener noreferrer">{r.author}/{r.name}</a> · {r.license||'License unknown'} · <code title={r.version}>{r.version.slice(0,8)}</code></li>)}</ul></details>}
    {missing&&!incomplete&&<p>That project could not be verified. Change the project or remove it before continuing.</p>}
    {!results.items.length&&!results.withheld?.length&&!incomplete&&!missing&&<p>No matching public sources. Try a broader topic.</p>}
    {incomplete&&<p>These results are incomplete. Retry or choose a different source type.</p>}
    {!!results.observed?.length&&<details><summary>View partial results</summary>
     <ul>{results.observed.map(i=><li key={i.url}><ReferenceCredit item={i}/></li>)}</ul>
    </details>}
   </div>
   {!!results.items.length&&!missing&&!incomplete&&<>
    {replacing&&<p className="text-secondary">This selection will replace the previous sources.</p>}
    {!!picked.length&&<SourceOffer items={picked} subject={topic} disabled={loading} canMake={canMake&&!!brief.trim()}
      make={()=>onMake(picked,adjust.trim())} skip={onClose} steer={change}/>}
    {!brief.trim()&&<p className="text-secondary">Add these to a message and describe the job before making a plan.</p>}
    <details><summary className="cursor-pointer text-secondary">Adjust individual sources</summary>
     <ul aria-label="Public sources" className="max-h-[24dvh] space-y-1 overflow-y-auto p-1">
      {results.items.map(item=><li key={item.url}><label className="flex cursor-pointer items-center gap-2 p-1 text-ui">
       <input type="checkbox" aria-label={'Use '+item.name} checked={picked.includes(item)}
        onChange={e=>setPicked(e.target.checked?results.items.filter(x=>x===item||picked.includes(x)):picked.filter(source=>source!==item))}/>
       {item.name} · {item.author}
      </label></li>)}
     </ul>
    </details>
    <button type="button" className="workspace-decision-link" onClick={()=>onSelect(picked,adjust.trim())} disabled={!picked.length}>Add to message</button>
   </>}
  </div>}
 </Modal>,document.body);
}


/** Prepared cards over the existing plan/build gate. This component grants no
 * tools, starts no runs and stores no private conversation in a definition. */
export default function GuidedAgentCreation({ownerId,connected=false,chatLayout=false,canvasTarget=null,chatVisible=true,onEditPlan,offeredIdea,dismissIdea,newDraftText,onUseNewDraftText}:{
 ownerId:string;connected?:boolean;chatLayout?:boolean;canvasTarget?:HTMLElement|null;chatVisible?:boolean;onEditPlan?:()=>void;newDraftText?:{text:string;submit:boolean}|null;onUseNewDraftText?:()=>void;offeredIdea?:string|null;dismissIdea?:()=>void;
}){
 const [draftId,setDraftId]=useState(''),[data,setData]=useState<CreationDraftRead|null>(null),[selectedId,setSelectedId]=useState<string|null>(null);
 const chat=useTukidoChat();
 const recordingScope=`build:${draftId}`;
 const recordingId=chat?.recordingFor(recordingScope)?.id;
 const [recordingContext,setRecordingContext]=useState<{detail:RecordingDetail;text:string;added:boolean;notice:string}|null>(null);
 const [recordingReadError,setRecordingReadError]=useState('');
 const [recordingReading,setRecordingReading]=useState(false);
 const [recordingReload,setRecordingReload]=useState(0);
 const [usedRecording,setUsedRecording]=useState<{scope:string;duration:string}|null>(null);
 useEffect(()=>{
  setRecordingContext(null);setRecordingReadError('');setRecordingReading(!!recordingId);
  if(!recordingId)return;
  let current=true;
  const recorder=createReviewRecorderClient(undefined,ownerId);
  void (async()=>{
   try{
    const detail=await recorder.get(recordingId);
    if(!current)return;
    const notes=recordingMomentText(detail);
    let transcript='',notice='';
    if(detail.hasMicrophone){try{transcript=await recorder.transcribeRecording(recordingId);}catch(error){notice=recorderErrorMessage(error)||'';}}
    if(current)setRecordingContext({detail,text:[notes&&`Notes\n${notes}`,transcript&&`Transcript\n${transcript}`].filter(Boolean).join('\n\n'),added:false,notice});
   }catch(error){if(current)setRecordingReadError(recorderErrorMessage(error)||'Could not read this recording.');}
   finally{if(current)setRecordingReading(false);}
  })();
  return()=>{current=false;};
 },[recordingId,ownerId,recordingScope,recordingReload]);
 const attachedRecording=recordingContext&&recordingContext.detail.recordingId===recordingId&&recordingContext.added&&recordingContext.text.trim()?recordingContext:null;
 const [indexSubmission,setIndexSubmission]=useState<string|null>(null);
 const [heldIndexMessage,setHeldIndexMessage]=useState<string|null>(null);
 const [text,setText]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [replyActivity,setReplyActivity]=useState<ReplyActivity|null>(null);
 const [queued,setQueued]=useState(false);
 const [publicStudy,setPublicStudy]=useState(true);
 const [documents,setDocuments]=useState<File[]>([]);
 const [offerReference,setOfferReference]=useState(false);
 const [engines,setEngines]=useState<PlannerEngine[]|null>(null),[engine,setEngine]=useState<CreationEngine|null>(null),[model,setModel]=useState('');
 const modelListId=useId();
 const loadPlanner=async()=>{
  try{
   const bridge=plannerBridge();
   const options=bridge?.prepareCreationTurn ? await bridge.creationPlannerOptions?.(ownerId) : undefined;
   setEngines(options?.ok&&options.engines?options.engines:[]);
   const available=options?.ok ? options.engines?.filter(item=>item.connected) ?? [] : [];
   setEngine(old=>available.some(item=>item.engine===old)?old:
    available.find(item=>item.engine===options?.defaultEngine)?.engine ?? (available.length===1?available[0].engine:null));
  }catch{setEngines([]);setEngine(null);}
 };
 useEffect(()=>{setEngine(null);setModel('');void loadPlanner();},[ownerId]);
 const documentPicker=useRef<HTMLInputElement>(null);
 const pending=useRef<{draftId:string;turnId:string;message:string;baseReplyId:string|null;baseDraftId:string|null}|null>(null),seed=useRef<{draftId:string;replyId:string}|null>(null),active=useRef(''),composer=useRef<HTMLTextAreaElement>(null);
 const {files,canAttach,canAttachFolder,attachFile,attachFolder,removeFile,reset:resetFiles,error:attachError}=useRunAttachments();
 const storageKey=`implexa-creation-draft:${ownerId}`,selectionKey=(id:string)=>`${storageKey}:${id}:selection`;
 useEffect(()=>{let saved:string|null=null;try{saved=sessionStorage.getItem(storageKey);}catch{}
  const id=saved&&/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(saved)?saved:crypto.randomUUID();
  setData(null);setSelectedId(null);setText('');setDocuments([]);setOfferReference(false);resetFiles();setQueued(false);pending.current=null;seed.current=null;
  setDraftId(id);active.current=id;try{sessionStorage.setItem(storageKey,id);}catch{};
  return()=>{active.current='';};
 },[storageKey]);
 const apply=(value:CreationDraftRead)=>{
  setData(value);const prepared=value.turns.filter(t=>t.status==='answered'&&t.replyId);
  let saved:string|null=null;try{saved=sessionStorage.getItem(selectionKey(value.draftId));}catch{}
  setSelectedId(old=>prepared.some(t=>t.replyId===old)?old:prepared.some(t=>t.replyId===saved)?saved:prepared.at(-1)?.replyId||null);
 };
 const load=async(id:string,checkingReply=false)=>{
  setBusy(true);setError('');
  if(checkingReply)setReplyActivity({draftId:id,message:'Checking for the reply…'});
  try{const r=await fetch(`/api/agents/creation-draft?draftId=${encodeURIComponent(id)}`,{cache:'no-store'});const v=await r.json();
   if(active.current!==id)return;if(!r.ok||!isCreationDraftRead(v,id))throw Error(v.reason||'creation_draft_unavailable');apply(v);
  }catch(e){if(active.current===id)setError(e instanceof Error?e.message:'creation_draft_unavailable');}
  finally{if(active.current===id){setBusy(false);if(checkingReply)setReplyActivity(null);}}
 };
 useEffect(()=>{if(draftId)void load(draftId);},[draftId]);
 const selected=data?.turns.find(t=>t.replyId===selectedId&&t.status==='answered')||null;
 const sourceScope=[ownerId,draftId,selectedId].join(':');
 const [picker,setPicker]=useState('');
 const [incoming,setIncoming]=useState<PrivatePlan|null>(null);
 const offer=incoming?.draftId===draftId&&data?.draftId===draftId&&!data.turns.length&&!data.buildRequestId&&!data.withdrawn?incoming:null;
 const [changes,setChanges]=useState<{scope:string;items:SuggestedReference[]}|null>(null);
 const staged=changes?.scope===sourceScope?changes.items:offer?.items??null;
 // The native menu navigates only after a click. Never take the brief or
 // receipts from a URL, overwrite the last saved draft, or submit on load.
 useEffect(()=>{
  const reference=new URLSearchParams(window.location.search).get('proposal');
  if(!reference||window.location.pathname!=='/create')return;
  let current=true;
  const read=plannerBridge()?.readAgentProposal;
  void (async()=>{
   try{
    const result=/^td_[A-HJ-NP-Z2-9]{12}$/.test(reference)&&read&&await read({ownerId,reference});
    if(!current)return;
    if(!result||!result.ok||!isPrivatePlan(result.privatePlan))throw Error();
    const plan=result.privatePlan;
    active.current=plan.draftId;setDraftId(plan.draftId);setData(null);setSelectedId(null);
    setIncoming(plan);setBusy(true);setError('');
   }catch{if(current)setNotice('This recommendation is unavailable. Ask for it again in the original chat.');}
  })();
  return()=>{current=false;};
 },[ownerId]);
 useEffect(()=>{
  if(!incoming||incoming.draftId!==draftId||data?.draftId!==draftId)return;
  if(!offer){setIncoming(null);return;}
  setText(offer.brief);
 },[incoming,draftId,data?.draftId]);
 const savedSources=selected?.brief?.publicReferences;
 const hasSources=hasPublicReferences(data,selected);
 useEffect(()=>{setPicker('');setChanges(null);},[sourceScope]);
 const prepared=data?.turns.filter(t=>t.status==='answered'&&t.brief&&t.replyId)||[];
 const pendingTurn=data?.turns.find(t=>t.status==='pending');
 const isPending=!!pendingTurn;
 const isBuilt=queued||!!data?.buildRequestId||data?.withdrawn===true;
 const starting=!data?.turns.length&&!isBuilt;
 const focusedDraft=useRef('');
 useEffect(()=>{
  const area=composer.current;
  if(!chatVisible||chatLayout||!draftId||data?.draftId!==draftId||busy||isBuilt||isPending||focusedDraft.current===draftId||!area||area.disabled||area.closest('details:not([open])'))return;
  area.focus({preventScroll:true});focusedDraft.current=draftId;
 },[draftId,data?.draftId,busy,isBuilt,isPending,chatVisible,chatLayout]);
 const choose=(turn:CreationTurn)=>{setSelectedId(turn.replyId);try{sessionStorage.setItem(selectionKey(draftId),turn.replyId!);}catch{}};
 const send=async({retry,choice,resume,proposal}:{retry?:CreationTurn;choice?:string;resume?:CreationTurn;proposal?:{items:SuggestedReference[]|null;message:string}}={})=>{
  const fromComposer=!retry&&!resume&&choice===undefined;
  if(busy||isBuilt||(isPending&&!resume)||!draftId||(fromComposer&&!proposal&&!text.trim()&&!documents.length&&!files.length&&!attachedRecording&&!(staged&&selected)))return;
  const run=plannerBridge()?.prepareCreationTurn;
  const selection=resume?.planner||(engine?{engine,model:model.trim()||null}:null);
  if(!run||!selection){setError('Open this draft in Tukido Desktop and connect Claude or Codex.');return;}
  if(selection.model&&!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(selection.model)){setError('Enter a model ID or leave it blank to use your default.');return;}
  const identity=draftId;
  const usePlan=resume?resume.mode==='playbook':!retry||retry.mode==='playbook';
  let message=resume?.message??retry?.message??choice??proposal?.message??text;
  setBusy(true);setError('');
  setReplyActivity({draftId:identity,message:`Preparing your plan with ${engineName[selection.engine]}…`});
  try {
   if(fromComposer&&(documents.length||files.length||attachedRecording)){
    const parts=await Promise.all(documents.map(async file=>({name:file.name,content:await readDraftDocument(file)})));
    const references=files.length
     ? `Attached references (names only; contents unavailable while drafting this plan): ${JSON.stringify(files.map(fileName))}`
     : '';
    message=[message, ...parts.map(part=>`Attached document ${JSON.stringify(part.name)}\n${part.content}`),references,
      attachedRecording&&recordingPlannerText(attachedRecording.text)]
     .filter(Boolean).join('\n\n');
   }
   if(active.current!==identity)return;
   if(fromComposer&&usePlan){
    if(staged&&!message.trim())message=staged.length?'Revise this plan using the selected public references.':'Remove all public references from this plan.';
    message=appendReferences(message,proposal?proposal.items:staged,true);
   }
   if(message.length>20000||new Blob([JSON.stringify(message)]).size>24000)throw Error('This message and its documents exceed the planner limit. Send a shorter excerpt (up to 20,000 characters and 24 KB).');
  }catch(e){if(active.current===identity){setError(e instanceof Error?e.message:'Could not read the document.');setBusy(false);setReplyActivity(null);}return;}
  const baseReplyId=resume?resume.requestedBaseReplyId??null:retry?retry.baseReplyId:selected?.replyId||seed.current?.replyId||null;
  const baseDraftId=resume?resume.requestedBaseDraftId??null:retry?retry.baseDraftId||null:selected?null:seed.current?.draftId||null;
  const turn=resume?{draftId:identity,turnId:resume.turnId,message,baseReplyId,baseDraftId}:pending.current&&pending.current.draftId===identity&&pending.current.message===message&&pending.current.baseReplyId===baseReplyId&&pending.current.baseDraftId===baseDraftId
   ?pending.current:{draftId:identity,turnId:crypto.randomUUID(),message,baseReplyId,baseDraftId};
  pending.current=turn;setBusy(true);setError('');setNotice('');
  try{
   const study=starting&&fromComposer&&publicStudy&&!baseReplyId&&!staged&&!proposal;
   const v=await run({...selection,ownerId,phase:resume?'resume':'start',...(study?{publicStudy:true}:{}),turn:{...turn,consent:true,...(usePlan?{mode:'playbook'}:{})}});
   if(active.current!==identity)return;
   if((v as {reason?:string}|null)?.reason==='creation_references_invalid'){
    setChanges(null);setIncoming(null);setError('These sources could not be verified. Search again before sending.');return;
   }
   if((v as {reason?:string}|null)?.reason==='creation_source_material_unavailable'){
    setError('I couldn’t verify the selected guides. Try again, choose different sources, or remove them to plan from your brief alone.');return;
   }
   if((v as {reason?:string}|null)?.reason==='creation_sources_too_large'){
    setError('These guides and the current conversation exceed the planner’s space. Choose a narrower set of sources or shorten the brief.');return;
   }
   if(!isCreationDraftRead(v,identity))throw Error((v as {reason?:string}|null)?.reason||'creation_brief_unconfirmed');
   apply(v);const answer=v.turns.find(t=>t.turnId===turn.turnId);
   if(answer?.status==='answered'&&answer.replyId){
    const count=(v as {publicLeadCount?:number}).publicLeadCount;
    const status=study?(count===undefined?'Public research was skipped. ':count===0?'Public research returned no usable evidence. ':'The planner received public research suggestions. '):'';
    choose(answer);setNotice(status+(answer.brief?'Draft updated. Review it or keep chatting.':''));
   }
   if(fromComposer){
    if(offer)try{sessionStorage.setItem(storageKey,identity);}catch{}
    setIncoming(null);setChanges(null);
    setText('');setDocuments([]);setOfferReference(false);
    if(attachedRecording){setUsedRecording({scope:recordingScope,duration:formatRecordingDuration(attachedRecording.detail.durationMs)});chat?.chooseRecording(recordingScope,null);}
   }pending.current=null;seed.current=null;
  }catch(e){if(active.current===identity)setError(`${e instanceof Error?e.message:'creation_brief_unconfirmed'}. Refresh the saved draft before sending again; no automatic retry is made.`);}
  finally{if(active.current===identity){setBusy(false);setReplyActivity(null);}}
 };
 const change=(field:string)=>{
  onEditPlan?.();
  setText(previous=>previous.trim()?`${previous}\n\nChange ${field}: `:`Change ${field}: `);
  if(onEditPlan)requestAnimationFrame(()=>composer.current?.focus());
  else composer.current?.focus();
 };
 const withdraw=async()=>{if(busy||!draftId)return;const identity=draftId;setBusy(true);setError('');try{
  const r=await fetch('/api/agents/creation-draft',{method:'POST',headers:{'content-type':'application/json'},cache:'no-store',body:JSON.stringify({draftId,turnId:crypto.randomUUID(),action:'withdraw'})});const v=await r.json();
   if(active.current!==identity)return;if(!r.ok||!isCreationDraftRead(v,identity))throw Error(v.reason||'Withdrawal unconfirmed');apply(v);setText('');setDocuments([]);setOfferReference(false);setNotice('Draft withdrawn from future model preparation and builds. Its raw history remains privately retained. This does not erase it, cancel a queued build or remove cards from an agent already built.');
 }catch(e){if(active.current===identity)setError(e instanceof Error?e.message:'Withdrawal unconfirmed');}finally{if(active.current===identity)setBusy(false);}};
 const previousPrepared=data?.turns.find(t=>t.replyId===selected?.baseReplyId);
 const undo=()=>{if(previousPrepared){choose(previousPrepared);setNotice('Previous saved draft restored. No AI call was made.');}};
 const startNew=(idea?:string)=>{
  if(busy||isPending)return;
  setIncoming(null);
  setDocuments([]);setOfferReference(false);
  seed.current=!idea&&selected?.replyId?{draftId,replyId:selected.replyId}:null;
  const id=crypto.randomUUID();active.current=id;setDraftId(id);setData(null);setSelectedId(null);
  setText(idea||(seed.current?'Create another agent using the selected saved draft.':''));
  setQueued(false);resetFiles();setError('');
  setNotice(seed.current?'The selected cards will seed the new draft when you Send. Their private training notes stay separate. The earlier draft and build remain preserved.':'New private draft.');
  pending.current=null;
  try{sessionStorage.setItem(storageKey,id);}catch{}
 };
 useEffect(()=>{
  if(!newDraftText||busy||!draftId||data?.draftId!==draftId)return;
  onUseNewDraftText?.();
  if(text.trim()||staged||picker)setHeldIndexMessage(newDraftText.text);
  else {
    setText(newDraftText.text);
    if(newDraftText.submit&&!isBuilt&&!isPending&&!data.turns.length)setIndexSubmission(newDraftText.text);
  }
 },[newDraftText,busy,draftId,data?.draftId,isPending,isBuilt]);
 useEffect(()=>{
  if(!indexSubmission||busy||!engine||!canvasTarget||!chatVisible)return;
  setIndexSubmission(null);
  if(text===indexSubmission&&!isBuilt&&!isPending&&!data?.turns.length&&!staged&&!picker)void send();
 },[indexSubmission,busy,engine,canvasTarget,chatVisible]);
 const buildAgent=async()=>{
  if(!selected?.brief||!selected.replyId||!selected.replyDigest||!selected.buildIntent||busy||isPending||isBuilt||staged)return;
  const intent=composeNoteWithFiles(selected.buildIntent,files,ATTACH_BUILD_MARKER);
  if(intent.length>20000){setError('These attachments make the build request too long. Remove some before building; nothing has been truncated.');return;}
  const identity=draftId;setBusy(true);setError('');
  try{const r=await createAgentBuild({intent:'',creationDraftBinding:{draftId,replyId:selected.replyId,replyDigest:selected.replyDigest},creationDraftFiles:files});
   if(active.current!==identity)return;if(!r.ok)throw Error(r.error||'Build unconfirmed');setQueued(true);window.dispatchEvent(new window.Event('agent-build-changed'));void load(identity);
  }catch(e){if(active.current===identity)setError(e instanceof Error?e.message:'Build unconfirmed. Refresh before trying again.');}
  finally{if(active.current===identity)setBusy(false);}
 };
 const draftHistory=!!data?.recentDrafts?.length&&<label className="block text-ui text-ink-200">Saved drafts<select aria-label="Saved drafts" className="mt-1 w-full rounded border border-ink-700 bg-ink-950 p-2" disabled={busy} value={draftId} onChange={e=>{active.current=e.target.value;setDraftId(e.target.value);setData(null);setSelectedId(null);setQueued(false);setText('');setDocuments([]);setOfferReference(false);pending.current=null;seed.current=null;resetFiles();try{sessionStorage.setItem(storageKey,e.target.value);}catch{}}}>
    {!data.recentDrafts.some(d=>d.draft_id===draftId)&&<option value={draftId}>Current draft</option>}{data.recentDrafts.map(d=><option key={d.draft_id} value={d.draft_id}>{new Date(d.updated_at).toLocaleString()}{d.withdrawn?' · Withdrawn':''}</option>)}
   </select></label>;
 const newDraftButton=<button type="button" className="workspace-decision-link" disabled={busy||isPending} onClick={()=>startNew()}>{selected?'Copy to a new draft':'New draft'}</button>;
 const draftDetails=<div className="space-y-3">
   <p className="text-reading">Your connected Claude or Codex account prepares the plan and may use a second pass to review examples. Both use that account’s included usage. Text files can inform the plan. Reference files and folders stay on this computer for the build.</p>
   <button type="button" className="underline" disabled={!draftId||busy} onClick={()=>load(draftId)}>Refresh saved draft</button>
   {!chatLayout&&draftHistory}
   <p className="text-reading">Messages stay in your private history. Withdrawal stops further preparation and builds from this draft; it does not cancel queued work.</p><button type="button" className="underline" disabled={busy||data?.withdrawn||!data?.turns.length} onClick={withdraw}>Withdraw this draft from further use</button>
  </div>;
 const attachmentsDisabled=busy||isBuilt||isPending;
 const menuRow="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-ui text-ink-100 hover:bg-ink-800 focus-visible:bg-ink-800 disabled:opacity-40";
 const attachmentControls=(recordingOptions?:React.ReactNode)=><>
  <input hidden ref={documentPicker} type="file" multiple aria-label="Select files" onChange={event=>{
   const picked=Array.from(event.currentTarget.files||[]);event.currentTarget.value='';
   if(!picked.length)return;
   setOfferReference(false);
   const readable=picked.filter(file=>documentFormats.test(file.name)&&file.size<=24000);
   const next=[...documents,...readable];
   if(next.length>8||next.reduce((total,file)=>total+file.size,0)>24000){setError('Attach up to eight documents totaling 24 KB, or paste a shorter excerpt.');return;}
   setDocuments(next);
   if(readable.length===picked.length){setError('');return;}
   setOfferReference(canAttach);
   setError(canAttach?'Paste the relevant text, or choose this file as a reference for the builder.':'Paste the relevant text, or attach a text, Markdown, CSV or TSV file up to 24 KB.');
  }}/>
  <ChatAttachmentMenu key={draftId} disabled={attachmentsDisabled}>
   <button type="button" className={menuRow} disabled={attachmentsDisabled} onClick={()=>documentPicker.current?.click()}>
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M8 13.5l7-7a2.1 2.1 0 0 1 3 3l-9 9a4 4 0 1 1-5.7-5.6l9.3-9.3"/></svg>
    Attach file
   </button>
   {canAttachFolder&&<button type="button" className={menuRow} disabled={attachmentsDisabled||files.length>=MAX_RUN_FILES} onClick={()=>void attachFolder()}>
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"><path d="M3 6h6l2 2h10v12H3z"/></svg>Attach folder
   </button>}
   {recordingOptions}
  </ChatAttachmentMenu>
 </>;
 const selections=[
  ...documents.map((file,i)=>({name:file.name,when:'',remove:()=>setDocuments(current=>current.filter((_,idx)=>idx!==i))})),
  ...files.map((path,i)=>({name:fileName(path),when:'Reference',remove:()=>removeFile(i)})),
 ];
 const attachmentPreview=<>
  {!!selections.length&&<ul className="flex flex-wrap gap-2">{selections.map((item,i)=><li key={i} className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-lg border border-ink-700 px-2 text-secondary">
   <span className="truncate">{item.name}</span>{item.when&&<small className="shrink-0 text-ink-400">{item.when}</small>}
   <button disabled={attachmentsDisabled} type="button" aria-label={`Remove ${item.name}`} onClick={item.remove}>×</button>
  </li>)}</ul>}
  {offerReference&&<button type="button" className="text-secondary underline" disabled={attachmentsDisabled||files.length>=MAX_RUN_FILES} onClick={()=>{
   setOfferReference(false);setError('');void attachFile();
  }}>Choose file as reference</button>}
  {attachError&&<p role="alert" className="text-secondary text-state-needs">{attachError}</p>}
 </>;
 const runtime=selected?.brief?.plan?.localRuntime;
 const reviewedTools=runtime==='hub-local.v1'||runtime==='github-visual.v1'||runtime==='github-documents.v1'||runtime==='github-matting.v1';
 const buildLabel=reviewedTools?'Approve tools and build':selected?.brief?.plan?'Approve plan and build':'Build this agent';
 // The workspace owns approval when its plan is visible. Elsewhere the same
 // action stays with the conversation and still uses the selected saved draft.
 const openQuestion=!!selected?.questions?.[0];
 const earlierDraft=!!selected?.replyId&&prepared.length>0&&prepared[prepared.length-1].replyId!==selected.replyId;
 const buildButton=<button type="button" className="btn-primary shrink-0" disabled={busy||isPending||!!staged} onClick={buildAgent}>{buildLabel}</button>;
 const exactRequest=selected?.brief&&<details className="text-secondary text-ink-400"><summary className="cursor-pointer">Exact build request</summary><pre className="mt-3 whitespace-pre-wrap break-words">{composeNoteWithFiles(selected.buildIntent||'',files,ATTACH_BUILD_MARKER)}</pre></details>;
 const buildCue=selected?.brief&&!isBuilt&&!isPending?<section aria-label="Build approval" className="chat-action-block">
   <strong>{staged?'Send or discard source changes before building.':'Plan ready'}</strong>
   {attachedRecording&&<p className="text-secondary text-ink-400">Your recording text is not in this plan yet. Send it first.</p>}
   {openQuestion&&!staged&&<p className="text-secondary text-ink-400">Answer the open question or build with this plan.</p>}
   {earlierDraft&&<p className="text-secondary text-ink-400">This uses the earlier saved draft you selected.</p>}
   {buildButton}
 </section>:null;
 const defaultModel=engines?.find(item=>item.engine===engine)?.defaultModel;
 const modelChoices=engines?.find(item=>item.engine===engine)?.models||[];
 const planner=plannerBridge();
 // The Desktop deep link opens Build. It cannot transfer a browser's unsent
 // message, attachments or selected draft, so keep that content in this tab.
 const desktopHandoff=<div className="space-y-2">
  <p role="status">Send messages in Tukido Desktop with Claude or Codex. Use “Find public sources” there to add planning references.
   {data?.turns.length?' Choose your saved draft in History.':''}
   {text.trim()?' Copy your message and paste it into Build.':''}
   {documents.length>0?' Reattach your files there.':''}
  </p>
  <div className="flex flex-wrap items-center gap-3">
   {text.trim()&&<CopyText label="Copy message" value={text}/>}
   <a className="workspace-decision-link" href={appDeepLink('/create')}>Open Tukido Desktop</a>
   <a className="workspace-decision-link" href={macDownloadUrl()}>Download for Mac</a>
  </div>
 </div>;
 const plannerControls=!isBuilt&&<div className="mb-2 flex flex-wrap items-end gap-3 px-1 text-secondary">
  {engines===null?<p role="status">Checking for Claude or Codex…</p>
   :!planner?desktopHandoff
   :!planner.prepareCreationTurn||!planner.creationPlannerOptions?<p>Update Tukido Desktop to send messages in Build.</p>
   :engines.some(item=>item.connected)?<>
   <label className="flex flex-col gap-1">Engine
    <select aria-label="Planning engine" className="rounded-lg border border-ink-700 bg-ink-950 px-2 py-1" disabled={busy||isPending} value={engine||''}
     onChange={e=>{setEngine(e.target.value as CreationEngine);setModel('');}}>
     {!engine&&<option value="" disabled>Choose an engine</option>}
     {engines.map(item=><option key={item.engine} value={item.engine} disabled={!item.connected}>{engineName[item.engine]}</option>)}
    </select>
   </label>
   <label className="flex flex-col gap-1">Model
    <input aria-label="Planning model" list={modelChoices.length?modelListId:undefined} className="rounded-lg border border-ink-700 bg-ink-950 px-2 py-1" disabled={busy||isPending} maxLength={64}
     value={model} onChange={e=>setModel(e.target.value)} placeholder={defaultModel?`Default (${defaultModel})`:'Use my default model'}/>
    {modelChoices.length>0&&<datalist id={modelListId}>{modelChoices.map(choice=><option key={choice} value={choice}/>)}</datalist>}
   </label>
  </>:<p><Link href="/install" className="underline">Connect Claude or Codex</Link> to send messages in Build.{' '}<button type="button" className="underline" onClick={()=>void loadPlanner()}>Check connection</button></p>}
 </div>;
 const history=<details className="build-thread-history">
  <summary>History</summary>
  <div className="space-y-3">
    {draftHistory}{newDraftButton}
    {previousPrepared&&<button type="button" className="workspace-decision-link" disabled={busy} onClick={undo}>Undo last change</button>}
    {exactRequest}{draftDetails}{engine&&!isBuilt&&<details><summary>Planning engine and model</summary>{plannerControls}</details>}
  </div>
 </details>;
 const plannerOptions=chatLayout&&engine?null:plannerControls;
 const ideaCard=offeredIdea&&<section className="mb-3 rounded-lg border border-ink-700 bg-ink-900 p-3 text-ui" aria-label="Build idea">
  <p className="mb-2 whitespace-pre-wrap break-words">{offeredIdea}</p>
  <div className="flex flex-wrap items-center gap-3">
   <button type="button" className="btn-outline" disabled={busy||isPending||!!text.trim()||documents.length>0||files.length>0}
    onClick={()=>{
     if(isBuilt||data?.turns.length)startNew(offeredIdea);
     else setText(offeredIdea);
     dismissIdea?.();composer.current?.focus();
    }}>{isBuilt||data?.turns.length?'Start a draft from this idea':'Use this idea'}</button>
   <button type="button" className="underline" onClick={dismissIdea}>Dismiss</button>
  </div>
 </section>;
 const withChange=(steering:string)=>[text.trim()||(!starting?'Update this plan using the recommended sources.':''),steering].filter(Boolean).join('\n\n');
 const chatComposerWithTools=(tools?:RecorderComposerTools)=><>{!canvasTarget&&ideaCard}{plannerOptions}
  {!!planner?.prepareCreationTurn&&!!draftId&&data?.draftId===draftId&&!isPending&&!isBuilt&&<div className="mb-1 flex flex-wrap items-center gap-x-3 px-1 text-secondary">
   {starting&&!staged&&<div className="flex flex-wrap items-center gap-2">
    <button type="button" className="workspace-decision-link" aria-label="Research public examples" aria-pressed={publicStudy} disabled={busy} onClick={()=>setPublicStudy(v=>!v)}>
     Public research {publicStudy?'on':'off'}</button>
    <span>{publicStudy?'Your connected model can search for examples and techniques using a generic topic.':'Skip the automatic web search.'}</span>
   </div>}
   <button type="button" className="workspace-decision-link" disabled={busy} aria-haspopup="dialog" onClick={()=>setPicker(sourceScope)}>Find public sources</button>
   {offer&&!changes?<div className="my-2 w-full max-h-[42dvh] overflow-auto"><SourceOffer items={offer.items} subject={offer.topic}
    disabled={busy} canMake={!!engine&&!!text.trim()} make={()=>void send()}
    localTool={offer.selectedProject?{project:offer.selectedProject,plan:()=>{
      // A request for tool access is separate from importing public guide text.
      const message=withChange('Plan '+offer.selectedProject+' as a local tool only if Tukido has a reviewed runtime for it. Otherwise explain what is missing. Keep attribution in Work. Do not install packages.');
      void send({proposal:{items:null,message}});
    }}:undefined}
    skip={()=>{setIncoming(null);if(text===offer.brief)setText('');setNotice('Recommendation skipped. Nothing was sent.');}}
    steer={()=>{
      const field=composer.current;
      if(field){field.focus();field.setSelectionRange(text.length,text.length);}
      setNotice('Edit the brief below, or choose Find public sources to change the recommendation.');
    }}/></div>:staged?<><span role="status"  className="max-w-full truncate text-ink-300">{staged.length?'Next message · '+staged.map(item=>item.name).join(', '):'Remove sources on Send'}</span>
    <button type="button" className="workspace-decision-link" disabled={busy} onClick={()=>setChanges(null)}>Discard changes</button></>:
    hasSources&&<button type="button" className="workspace-decision-link" disabled={busy} onClick={()=>setChanges({scope:sourceScope,items:[]})}>Remove public sources</button>}
   {picker===sourceScope&&chatVisible&&<PublicSourcePicker draftId={draftId} onClose={()=>setPicker('')} replacing={hasSources||!!staged?.length}
    brief={withChange('')} initialTopic={offer?.topic} canMake={!!engine&&!busy}
    onMake={(items,steering)=>{const message=withChange(steering);setPicker('');setIncoming(null);
     setChanges({scope:sourceScope,items});setText(message);void send({proposal:{items,message}});}}
    onSelect={(items,steering)=>{setIncoming(null);setChanges({scope:sourceScope,items});if(steering)setText(withChange(steering));setPicker('');}}/>}
  </div>}
  {usedRecording?.scope===recordingScope&&<p className="text-secondary">Recording · {usedRecording.duration} · Text used in this plan</p>}
  {recordingId&&<section className="chat-action-block chat-build-recording-context" aria-label="Recording context" tabIndex={0}>
    <strong>Recording context</strong>
    {recordingReading&&<p role="status">Preparing recording context on this Mac…</p>}
    {recordingReadError&&<p role="alert">{recordingReadError}</p>}
    {recordingContext&&<>
      <p>{recordingContext.detail.title} · {formatRecordingDuration(recordingContext.detail.durationMs)} · {recordingContext.added?'Added to your next message':'Not added'}</p>
      <Link className="workspace-decision-link" href={recordingPlayerHref(recordingId)}>Open recording to add notes</Link>
      <button type="button" className="workspace-decision-link" disabled={busy} onClick={()=>setRecordingReload(revision=>revision+1)}>Reload saved notes</button>
      <label className="block text-secondary">Text to use<textarea className="block w-full" rows={4} value={recordingContext.text} disabled={busy}
       onChange={event=>setRecordingContext({...recordingContext,text:event.target.value})}/></label>
      <p className="text-secondary">Check the wording before sending. Only this text goes to the planner. The recording stays on this Mac.</p>
      {recordingContext.notice&&<p role="status" className="text-secondary">{recordingContext.notice}</p>}
      {!recordingContext.text.trim()&&<p className="text-secondary">This recording has no notes or transcript yet.</p>}
      {!recordingContext.added&&<button type="button" className="btn-outline" disabled={busy||!recordingContext.text.trim()} onClick={()=>setRecordingContext({...recordingContext,added:true})}>Use in this plan</button>}
      {recordingContext.added&&<details><summary>Exact recording text to send</summary><pre className="whitespace-pre-wrap break-words">{recordingPlannerText(recordingContext.text)}</pre></details>}
    </>}
    <button type="button" className="workspace-decision-link" disabled={busy} onClick={()=>chat?.chooseRecording(recordingScope,null)}>Remove recording</button>
  </section>}
  <ChatComposer micIcon inlineAttachments attachmentPreview={attachmentPreview} attachedMessage={documents.length>0||files.length>0||!!attachedRecording?.text.trim()||!!(selected&&staged)} maxLength={Infinity} voiceScope={draftId||'creation-start'} standalone={starting} details={!chatLayout&&starting?draftDetails:undefined} value={text} onChange={setText} onSend={()=>void send()} disabled={isBuilt||isPending} sending={busy} sendDisabled={!draftId||!engine} textareaRef={composer} placeholder={starting?'Describe the job, paste the steps, or attach a playbook…':'Add a detail or ask for a change…'}
    recordScreen={tools?.recordScreen} toolNotice={tools?.recordingStatus}
    attachments={attachmentControls(tools?.recordingOptions)}/></>;
 const chatComposer=chatLayout&&chatVisible&&draftId&&!isBuilt&&!isPending&&chat?<NewReview key={recordingScope} presentation="training" chatPurpose="Build" ownerId={ownerId}
  onRecordingReady={id=>chat.chooseRecording(recordingScope,{id})} onRecordingStarted={id=>chat.watchRecording(recordingScope,{id})} renderTools={chatComposerWithTools}/>:chatComposerWithTools();
 const replyMessage=replyActivity?.draftId===draftId?replyActivity.message:null;
 const replyStatus=<p role="status" className={replyMessage?'flex items-center gap-2 text-reading text-ink-300':'sr-only'}>
  {replyMessage&&<><span aria-hidden="true" className="h-3.5 w-3.5 shrink-0 rounded-full border-2 border-ink-600 border-t-brand-500 motion-safe:animate-spin"/>{replyMessage}</>}
 </p>;
 const conversation = <aside className={!chatLayout&&!starting?"min-w-0 lg:sticky lg:top-6":"min-w-0"}>{!chatLayout&&starting?<>{replyStatus}{chatComposer}</>:<ChatFrame hideHeader={chatLayout} fillDock={chatLayout} contentSized={!chatLayout} scrollKey={data?.turns.at(-1)?.turnId+':'+data?.turns.at(-1)?.status+':'+(replyMessage??'')} title={CHAT_ASSISTANT_LABELS.Build} subtitle="Build your agent" details={chatLayout?undefined:draftDetails} composer={<>{buildCue}{chatComposer}</>}>
   {chatLayout&&history}
   {heldIndexMessage&&<div className="chat-action-block"><p className="whitespace-pre-wrap">{heldIndexMessage}</p><button type="button" className="btn-outline"
    onClick={()=>{setText(previous=>[previous,heldIndexMessage].filter(Boolean).join('\n\n'));setHeldIndexMessage(null);}}>Add to my draft message</button></div>}
   {chatLayout&&starting&&engine&&!offer&&<p className="mb-3 text-secondary text-ink-400">Describe the job or paste a playbook to start a plan.</p>}

   {data&&!data.withdrawn&&data.totalTurns>data.turns.length&&<p className="text-secondary text-ink-500">Showing recent exchanges. Earlier messages are saved in this draft.</p>}
   <ol aria-label="Agent creation conversation" className="space-y-6">{data?.turns.map(t=>{const message=visibleCreationMessage(t.message);return <li key={t.turnId} className="space-y-3">
    <ChatMessage role="user"><>{t.mode==='playbook'&&message.length>600?<details><summary>View full message</summary><p className="whitespace-pre-wrap">{message}</p></details>:<p className="text-reading whitespace-pre-wrap">{message}</p>}</></ChatMessage>{t.reply&&<ChatMessage role="assistant"><p className="text-reading whitespace-pre-wrap">{t.reply}</p></ChatMessage>}
    {!!t.brief?.publicReferences?.length&&<details className="text-secondary"><summary>Sources for this plan</summary>
     <ul className="mt-2 space-y-3">{t.brief.publicReferences.map((item,i)=><li key={i}>
      {!item.evidence&&<>Step {item.step}</>}<ReferenceCredit item={item}/>
      {item.evidence&&<ul className="mt-1 space-y-1">{item.evidence.uses.map(use=><li key={use.step+'-'+use.check+'-'+use.line}>
       Step {use.step} · Check {use.check} · {item.kind==='repository'?
        <a className="underline" href={item.url.replace('/tree/','/blob/')+'/'+item.evidence!.path+'#L'+use.line} target="_blank" rel="noopener noreferrer">Guide line {use.line} ↗</a>
        :<>Snapshot line {use.line}</>}
      </li>)}</ul>}
     </li>)}</ul>
    </details>}
    {t.status==='pending'&&<div className="space-y-2 text-reading text-ink-400">
     <p>Your message is saved. {!replyMessage&&'There’s no reply yet.'}</p>
     <div className="flex flex-wrap gap-x-4 gap-y-2">
      <button type="button" className="underline disabled:opacity-50" disabled={busy} onClick={()=>void load(draftId,true)}>Check for the reply</button>
      {t===pendingTurn&&t.planner&&!isBuilt&&planner?.prepareCreationTurn&&<button type="button" className="underline disabled:opacity-50" disabled={busy} onClick={()=>void send({resume:t})}>Resume this reply</button>}
     </div>
    </div>}
    {t.status==='failed'&&<p role="status" className="text-reading text-state-needs">Your message is saved. {t.reason==='creation_model_unavailable'?'Your connected account couldn’t use that model. Choose another model and retry.':'The reply couldn’t be prepared.'} {t===data.turns.at(-1)&&!isBuilt&&<button type="button" className="underline" disabled={busy||isPending} onClick={()=>void send({retry:t})}>Retry message</button>}</p>}
    {t.brief&&t.replyId!==selectedId&&<button type="button" className="text-ui text-ink-400 underline" disabled={busy||isBuilt} onClick={()=>choose(t)}>Use this saved draft</button>}
   </li>})}</ol>
   {replyStatus}
   {selected?.questions?.[0]&&!isBuilt&&<ChatChoices question={selected.questions[0]} choices={creationQuestionChoices(selected.answerOptions)} disabled={busy||isPending||!!staged} onChoose={value=>{if(value)void send({choice:value});else composer.current?.focus();}}/>}
  </ChatFrame>}</aside>;
 const plan = <div className={chatLayout?"build-plan-document":"min-w-0 space-y-5"}>
   {!chatLayout&&!starting&&<div className="flex items-center justify-between gap-4"><p className="text-reading uppercase tracking-[.18em] text-ink-500">Your agent, prepared with you{selected?.brief&&!isBuilt&&<span className="ml-3 rounded border border-ink-700 px-2 py-1 normal-case tracking-normal">Draft</span>}</p>
    {newDraftButton}</div>}
   {offer&&<section className="space-y-4 p-5" aria-label="Proposed agent">
    <p className="text-secondary text-ink-400">Private agent · {offer.topic}</p>
    <h2 className="font-display text-2xl font-medium">Here’s the job I’d build an agent for</h2>
    <p className="whitespace-pre-wrap break-words text-reading">{text||offer.brief}</p>
    <p className="text-ui text-ink-300">You can edit the brief in chat or change the sources. Choose Make it to review the plan.</p>
   </section>}
   {!selected?.brief&&!offer&&<div className={chatLayout?"p-5":"rounded-xl border border-ink-800 p-6"}><h2 className="text-xl font-medium">{data?.withdrawn?'This draft is withdrawn.':selected?'A few details, then your agent is ready.':'Start with the job you want done.'}</h2>
    <p className="mt-3 text-reading text-ink-400">{data?.withdrawn?'Choose New draft to start again. This draft can no longer prepare replies or queue a build.':selected?'Answer the next question in chat. Your goal, tools, input and output will appear here.':'Explain it in chat. Tukido will prepare the goal, tools, input and output for you. Nothing is built until you choose Build.'}</p></div>}
   {selected?.brief&&<>
    {([['The goal','goal',<><h2 className="text-lg font-medium">{selected.brief.name}</h2><p className="mt-3">{selected.brief.goal}</p></>],
     ['What it receives','inputs',<ul className="list-disc pl-4 space-y-2">{selected.brief.inputs.map((s,i)=><li key={i}>{s}</li>)}</ul>],
     ['What it delivers','outputs',<ul className="list-disc pl-4 space-y-2">{selected.brief.outputs.map((s,i)=><li key={i}>{s}</li>)}</ul>],
     ['Tools and methods','tools',<>
       {selected.brief.plan?.sources.map(source=><div key={source.name} className="mb-3"><strong>{source.name}</strong><p>{source.purpose}</p><p>Recommended · {source.routes[0]}{source.domain?' · '+(source.browserRead?.url||source.domain):''}</p>{source.routes.length>1&&<p>Users can also choose {source.routes.slice(1).join(' or ')} in Setup.</p>}</div>)}
       <ul className="space-y-2">{selected.tools.filter(t=>!selected.brief?.plan?.sources.some(s=>s.name.toLowerCase()===t.name.toLowerCase())).map(t=><li key={t.name}><strong>{t.name}</strong> · {t.requirement==='required'?'Required':'Preferred'}{t.purpose&&<p>{t.purpose}</p>}<p>{t.method&&t.method!=='Confirm in Setup'?'Suggested access: '+t.method:t.routes?.length?'Suggested access: '+t.routes[0]:'Access method to confirm in Setup'}</p>
       {!!t.routes?.filter(route=>route!==(t.method||t.routes?.[0])).length&&<p>Other supported methods: {t.routes.filter(route=>route!==(t.method||t.routes?.[0])).join(' or ')}</p>}
       {t.method&&t.method!=='Provided file'&&t.method!=='Confirm in Setup'&&!t.routes?.includes(t.method)&&<p>Setup must verify this method.</p>}</li>)}</ul>
       {!isBuilt&&!reviewedTools&&hasReviewedHubSource(savedSources)&&<div className="space-y-2 border-t border-ink-800 pt-3">
        <strong>A reviewed local tool matches your sources</strong>
        <p>Ask for a new plan to see the download and permissions. Your current plan stays available.</p>
        <button type="button" className="underline disabled:opacity-50" disabled={busy||isPending||!engine}
         onClick={()=>void send({choice:'Review a plan using the matching offline Tukido tools.'})}>Review local tools</button>
       </div>}
       {reviewedTools ? <div className="mt-4 space-y-2 border-t border-ink-800 pt-3">
        <strong>Reviewed tools for this agent</strong>
        {runtime==='hub-local.v1' ? <>
         <p>Desktop prepares both Hugging Face tools in one download of about 59 MB. The model reads a single handwritten digit from a PNG. The Space module converts RGB colors to hex. Both run offline. These tools keep files on your Mac.</p>
         <ul className="list-disc pl-4">{reviewedHubSources.map(tool=><li key={tool.kind}>
          <a className="underline" href={tool.url} target="_blank" rel="noopener noreferrer">{tool.label}</a>
         </li>)}</ul>
        </> : runtime==='github-matting.v1' ? <>
         <p>Replace the background behind a person with solid green. The local adapter uses the cut MP4 and keeps its audio.</p>
         <p>Desktop checks the <a className="underline" href="https://github.com/PeterL1n/RobustVideoMatting/releases/tag/v1.0.0" target="_blank" rel="noopener noreferrer">PeterL1n RobustVideoMatting model</a> (MobileNetV3, 15 MB) and its local tools before running. This requires a Mac with the reviewed matting runtime.</p>
        </> : runtime==='github-visual.v1' ? <>
         <p>For images and motion, Tukido prepares Python, NumPy, OpenCV, FFmpeg and the following modules. The first download is about 104 MB.</p>
         <ul className="list-disc pl-4">
          <li><a className="underline" target="_blank" rel="noopener noreferrer" href="https://github.com/python-pillow/Pillow/blob/89f1f4626a2aaf5f3d5ca6437f41def2998fbe09/src/PIL/ImageEnhance.py">Pillow 11.3.0 · ImageEnhance</a></li>
          <li><a className="underline" target="_blank" rel="noopener noreferrer" href="https://github.com/Zulko/moviepy/blob/f515b100e1fd069da6f29d5b01b1d42b52d8068d/moviepy/video/tools/drawing.py">MoviePy 2.2.1 · drawing functions</a></li>
         </ul>
        </> : <p>For saved web pages, Tukido prepares Python, <a className="underline" target="_blank" rel="noopener noreferrer" href="https://github.com/MechanicalSoup/MechanicalSoup/blob/a1315f094c1139243c1cc9b1e8a95c1f8c3185e3/mechanicalsoup/stateful_browser.py">MechanicalSoup 1.4.0</a> and Beautiful Soup. The first download is about 35 MB. This tool can’t visit live sites.</p>}
        <p>{runtime==='hub-local.v1' ? 'Requires Tukido Desktop 0.4.330 or later and macOS 14 or later' : runtime==='github-matting.v1' ? 'Requires a compatible Tukido Desktop and macOS 14 or later' : 'Requires Tukido Desktop 0.4.315 or later'} on an Apple silicon Mac. Approval adds these tools to the plan. Desktop checks the download before use. The tool runs offline in the job folder.</p>
        <p>Command access is separate. To change or skip these tools, say so in chat before building.</p>
       </div> : runtime==='blender-render.v1' ? <p>Tukido prepares Blender for local rendering.</p>
        : runtime==='python-map-render.v1' ? <p>Tukido prepares Python, Pillow, NumPy, OpenCV and FFmpeg on this Mac.</p>
        : runtime==='python-image-processing.v1'
        ? <p>Tukido prepares Python, Pillow and NumPy automatically on this Mac.</p>
        : !selected.tools.length&&!selected.brief.plan?.sources.length&&<p>No specific tool requested.</p>}
       {!!selected.brief.plan?.operations?.length&&<p className="mt-3">{selected.brief.plan.operations.join(' · ')}</p>}
     </>]] as const).map(([title,field,content])=><section key={field} className={chatLayout?"build-plan-row":"rounded-xl border border-ink-800 p-5 text-secondary leading-6 text-ink-300"}>
      <div className="mb-3 flex justify-between gap-3"><h3 className="text-ui font-medium uppercase tracking-wide text-ink-500">{title}</h3>{!canvasTarget&&<button type="button" disabled={busy||isBuilt} className="text-ui text-ink-400 underline" onClick={()=>change(field)}>Change in chat</button>}</div>{content}</section>)}
    {selected.brief.plan&&<section className={chatLayout?"build-plan-row space-y-3":"space-y-3 rounded-xl border border-ink-800 p-5"}>
     <div className="flex justify-between"><h3>Execution plan</h3>{!canvasTarget&&<button type="button" className="underline" disabled={busy||isBuilt} onClick={()=>change('the plan or allowed access methods')}>Change in chat</button>}</div>
     <ol className="list-decimal space-y-2 pl-5">{selected.brief.plan.steps.map((step,i)=>{
      const decisions=selected.brief!.plan!.decisions?.filter(d=>d.step===i+1);
      return <li key={i}>{step}
       {decisions?.map(decision=><div key={decision.check} className="my-2 space-y-1 border-l-2 border-ink-600 pl-3 text-secondary">
        {decision.appliesWhen&&<p><strong>Use this technique only when</strong> {decision.appliesWhen}. Otherwise leave it out of the result.</p>}
        {decision.practice&&<div className="space-y-1 rounded-lg bg-ink-800/60 p-3">
         <p className="font-medium text-primary">Proposed private comparison</p>
         <p>{decision.practice.sample}</p>
         <p>{decision.practice.compare}</p>
         <p className="text-xs text-secondary">The agent can try this during a run using approved inputs. This proposal does not save a preference.</p>
        </div>}
        <p><strong>Requires</strong> {decision.requires}</p>
        <p><strong>If evidence is missing</strong> {decision.unknown} Skip both branches.</p>
        <p><strong>If</strong> {decision.when}, {decision.then}</p>
        <p><strong>Otherwise</strong> {decision.otherwise}</p>
        <p className="text-ink-300">Check {decision.check} · {selected.brief!.plan!.checks[decision.check-1]}</p>
       </div>)}
      </li>;
     })}</ol>
     {selected.brief.plan.runInputs && (['start','after_review'] as const).map(stage=>{
       const inputs=selected.brief!.plan!.runInputs!.filter(field=>field.collection===stage);
       const approvals=stage==='after_review'?selected.brief!.plan!.reviewPoints||[]:[];
       return (inputs.length>0||approvals.length>0) && <div key={stage}><h4 className="font-medium">{stage==='start'?'Before the run':'During the run'}</h4><ul className="list-disc pl-5">
        {inputs.map(f=><li key={f.key}>{f.label}{f.required===false&&!/\boptional\b/i.test(f.label)?' (optional)':''}{stage==='after_review'&&selected.brief!.plan!.reviewAfterStep?` (after step ${selected.brief!.plan!.reviewAfterStep})`:''}</li>)}
        {approvals.map(point=><li key={point.afterStep}>{point.question} (after step {point.afterStep})</li>)}
       </ul></div>;
     })}
     <h4>Checks before delivery</h4><ul className="list-disc pl-5">{selected.brief.plan.checks.map((check,i)=><li key={i}>{check}</li>)}</ul>
     {selected.brief.plan.evaluations?.length&&<details className="rounded-lg border border-ink-700 p-3">
      <summary className="cursor-pointer font-medium">Review {3*selected.brief.plan.evaluations.length} test cases · Not run</summary>
      <p className="mt-2 text-secondary text-ink-400">These examples stay in your draft. If an expected result looks wrong, tell Builder what to change before approving.</p>
      <p className="mt-1 text-secondary text-ink-400">The agent checks its draft against your input before delivery. Tukido Judge automatically reviews the finished work in a separate session using your connected subscription. The agent fixes and rechecks supported drafts locally without new purchases.</p>
      {selected.brief.plan.evaluations.map(row=><section key={row.step+"/"+row.check} className="mt-3 space-y-2 border-t border-ink-700 pt-3 [overflow-wrap:anywhere]">
       <h4 className="font-medium">Step {row.step} · Check {row.check}</h4>
       <dl className="space-y-2 text-secondary">
        {[[row.fact,row.expected],[row.changedFact,row.changedExpected],['unknown',row.missingExpected]].map(([fact,expected],i)=>
         <div key={i}><dt>{row.setup.split('[VALUE]')[0]}<strong>{fact}</strong>{row.setup.split('[VALUE]')[1]}</dt>
          <dd className="mt-1 border-l-2 border-ink-600 pl-3">Expected · {expected}</dd></div>)}
       </dl>
      </section>)}
     </details>}
    </section>}
    {!!savedSources?.length&&<section className="build-plan-row space-y-3" aria-label="Public sources">
     <h3>Public sources</h3>
     <p className="text-secondary text-ink-400">Planning references only. These credits grant no access and install no software.</p>
     <ul className="space-y-4">{savedSources.map((item,i)=><li className="space-y-1" key={i}>
      <strong className="text-secondary">Step {item.step}</strong><ReferenceCredit item={item}/>
     </li>)}</ul>
    </section>}
    {selected.brief.plan?.githubSource&&<section className="build-plan-row space-y-2"
     aria-label={selected.brief.plan.githubSource.selection?'Optional project files':'Required project files'}>
     <h3>{selected.brief.plan.githubSource.selection?'Optional project files':'Required project files'}</h3>
     {selected.brief.plan.githubSource.selection
      ? <p>{selected.brief.plan.githubSource.selection.label} defaults to {selected.brief.plan.githubSource.selection.defaultOption}. Choose {selected.brief.plan.githubSource.selection.repositoryOption} to download and verify these files for the run.</p>
      : <p>Tukido downloads and verifies these files before preparing the renderer.</p>}
     <p>{selected.brief.plan.githubSource.owner}/{selected.brief.plan.githubSource.repository} · {selected.brief.plan.githubSource.license}</p>
     <p className="break-all font-mono text-secondary">{selected.brief.plan.githubSource.commit}</p>
     <details>
      <summary>Review {selected.brief.plan.githubSource.files.length} file hashes</summary>
      <ul className="mt-2 space-y-1">
       {selected.brief.plan.githubSource.files.map(file=><li key={file.path} className="break-all">
        <span>{file.path} </span><code className="text-secondary">{file.sha256}</code>
       </li>)}
      </ul>
     </details>
    </section>}
    {selected.trainingNotes.length>0&&<section className="rounded-xl border border-emerald-900/70 bg-emerald-950/10 p-5 text-secondary"><h3 className="font-medium">Keep for training</h3>
     <ul className="mt-3 list-disc pl-4 space-y-2 text-ink-300">{selected.trainingNotes.map((s,i)=><li key={i}>{s}</li>)}</ul><p className="mt-3 text-reading text-ink-500">Private notes are preserved with this creation draft. They are excluded from the agent’s build instructions and have not been admitted as learnings.</p></section>}

    {!chatLayout&&exactRequest}
    {!isBuilt&&!canvasTarget&&<div className="flex flex-wrap items-center gap-4">
     <button type="button" className="text-ui text-ink-400 underline disabled:opacity-40" disabled={busy||!previousPrepared} onClick={undo}>Undo last change</button>
</div>}
   </>}
   {isBuilt&&!data?.withdrawn&&<div role="status" className="rounded-xl border border-emerald-800 p-5 text-secondary"><p>{data?.buildCanRetry?'The build failed. Your approved draft and attachments are saved.':connected?'Your approved build request is saved. Follow its status in Build.':'Your build request is saved. Connect Claude or Codex in Setup to build it.'}</p>{!chatLayout && data?.buildCanRetry && data.buildRequestId && <button type="button" className="btn-primary mt-3" disabled={busy} onClick={async()=>{
     const identity=draftId;setBusy(true);setError('');
     try{await retrySavedBuild(data.buildRequestId!);if(active.current===identity)await load(identity);}
     catch{if(active.current===identity)setError('Could not confirm the retry. Refresh build status.');}
     finally{if(active.current===identity)setBusy(false);}
   }}>Retry build</button>}{!connected&&<Link className="mr-5 mt-3 inline-block underline" href="/install">Connect Claude or Codex</Link>}</div>}
  </div>;

 const status=<>
  {notice&&<p role="status" className="text-reading text-ink-400">{notice}</p>}
  {error&&<p role="alert" className="rounded-lg border border-amber-700 p-3 text-reading">{error.replaceAll('_',' ')}</p>}
 </>;
 return <section className={chatLayout||starting?"space-y-4":"grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_340px]"}>
  {conversation}
  {chatLayout&&chatVisible&&status}
  {canvasTarget ? createPortal(<div className="space-y-4">
    {ideaCard}{plan}
    {!chatVisible&&<button type="button" className="btn-outline" onClick={onEditPlan}>{CHAT_ASSISTANT_LABELS.Build}</button>}
    {!chatVisible&&status}
  </div>,canvasTarget) : !chatLayout&&<>{plan}{status}</>}
 </section>;
}
