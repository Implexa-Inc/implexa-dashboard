'use client';
import {useEffect,useRef,useState} from 'react';
import {verifiedGroups,type ReviewGroup,contributionRequest,isTrainerContribution,isCustomerGuidance,type TrainerContribution as Contribution,type CustomerGuidance as Draft,UUID} from '@/lib/customer-training-contributions';
import {TrainingInfo} from './training-workspace';
import {deriveTrainingStages,type TrainingPropertyCode} from '@/lib/training-local-ingress';


export default function CustomerTrainingInbox({groupSource,slug,ownerId,sessionId,versionId,disabled,onStart,onSaved,onOwnExample,selectedId,selectedDigest,onBlockingChange}:{groupSource?:Contribution;selectedDigest?:string;onBlockingChange?:(blocked:boolean)=>void;selectedId?:string;slug:string;ownerId:string;sessionId:string|null;versionId:string|null;disabled:boolean;onStart:()=>Promise<void>;onSaved:()=>void;onOwnExample:()=>void}){
 // The server decision supplies an exact id and digest even without the local
 // training bridge. In that case we can inspect an approved text lesson only.
 const previewOnly=versionId===null;
 const base=`${ownerId}:${slug}:${versionId}:${selectedId}:${selectedDigest}`,scope=useRef({base,sessionId,epoch:0});
 // Starting the first session is a handoff, not a new teaching context.
 // A different existing session or owner/version invalidates pending work.
 if(scope.current.base!==base||(scope.current.sessionId!==sessionId&&scope.current.sessionId!==null))scope.current.epoch++;
 scope.current.base=base;scope.current.sessionId=sessionId;
 const [refresh,setRefresh]=useState(0);
 const identity=`${base}:${scope.current.epoch}:${refresh}`,live=useRef(identity);live.current=identity;
 const [items,setItems]=useState<Contribution[]>([]),[loaded,setLoaded]=useState(false),[opened,setOpened]=useState<string|null>(null),[draft,setDraft]=useState<Draft|null>(null),[instruction,setInstruction]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const flight=useRef<symbol|null>(null),pending=useRef<{key:string;body:Record<string,unknown>}|null>(null);
 useEffect(()=>{let active=true;flight.current=null;setBusy(false);setLoaded(false);setItems([]);setOpened(null);setDraft(null);setError('');pending.current=null;
  if(!UUID.test(ownerId)||(!previewOnly&&!UUID.test(versionId||''))||
     (previewOnly&&(!UUID.test(selectedId||'')||!/^[a-f0-9]{64}$/.test(selectedDigest||'')))){
   setError('The selected suggestion could not be verified. Refresh Coach.');return()=>{active=false;};
  }
  if(previewOnly&&selectedId&&selectedDigest){
   // The inbox is paginated. Resolve the selected receipt directly, including
   // an older item beyond the first page, and recheck withdrawal on the server.
   void review({id:selectedId,shareDigest:selectedDigest});
   return()=>{active=false;};
  }
  // A grouped recommendation may predate the newest 20 individual suggestions.
  // The existing draft and preparation writers recheck source and version.
  if(groupSource&&groupSource.id===selectedId&&groupSource.shareDigest===selectedDigest){
   setItems([groupSource]);setLoaded(true);return()=>{active=false;};
  }
  void contributionRequest({action:'list',slug}).then(value=>{if(!active)return;if(value.contractVersion!=='customer-training-inbox.v2'||!Array.isArray(value.items)||!value.items.every(isTrainerContribution))throw Error('Customer suggestions could not be verified.');if(selectedId&&!value.items.some((entry:Contribution)=>entry.id===selectedId&&(!selectedDigest||entry.shareDigest===selectedDigest))){
   setError('This suggestion is no longer in your inbox. Refresh Coach.');return;
  }
  setItems(value.items);setLoaded(true);}).catch(()=>{if(active)setError('Customer suggestions couldn’t load.');});return()=>{active=false;};},[identity]);
 async function work(fn:(expected:string)=>Promise<void>){if(flight.current)return;const token=Symbol();flight.current=token;setBusy(true);setError('');const expected=identity;try{await fn(expected);}catch(e){if(live.current===expected)setError(e instanceof Error?e.message:'Please try again.');}finally{if(flight.current===token){flight.current=null;if(live.current===expected)setBusy(false);}}}
 async function review(c:Contribution|Pick<Contribution,'id'|'shareDigest'>){await work(async expected=>{
  setOpened(c.id);setDraft(null);setInstruction('');
  if('teaching' in c&&(c.teaching||!c.canSuggest))return;
  const value=await contributionRequest({action:'draft',id:c.id,shareDigest:c.shareDigest,...(previewOnly?{textOnly:true}:{})});
  if(live.current!==expected)return;
  if(!isCustomerGuidance(value,c))throw Error('The general suggestion could not be verified. No customer source is displayed.');
  setDraft(value);setInstruction(value.guidance?value.scopeSuggestion?[value.guidance.judgment,value.guidance.appliesWhen,value.guidance.instruction].join(' '):value.guidance.instruction:'');
 });}
 async function save(c:Contribution){if(previewOnly)return;if(!sessionId){await work(async()=>{await onStart();});return;}await work(async expected=>{
  if(!versionId||!instruction.trim()||!draft?.guidance||pending.current&&pending.current.body.id!==c.id)return;
  const property=draft.scopeSuggestion?.property,body={action:'prepare',id:c.id,shareDigest:c.shareDigest,sessionId,expectedActiveVersionId:versionId,
   content:{contractVersion:'agent-text-teaching.v1',category:property?'taste':'method_preference',instruction,properties:property?[property]:[],applicability:{stages:property?deriveTrainingStages(property):['planning','build'],taskFacts:[],exceptions:[],priority:50}}};
  if(pending.current&&JSON.stringify(pending.current.body)!==JSON.stringify(body))throw Error('Retry the pending save before changing the guidance.');
  pending.current||={key:crypto.randomUUID(),body};const value=await contributionRequest(pending.current.body,pending.current.key);
  if(value.contractVersion!=='customer-contribution-teaching.v1'||!UUID.test(value.recordId||'')||!/^[a-f0-9]{64}$/.test(value.recordDigest||''))throw Error('Save is unconfirmed. Retry this guidance.');
  if(live.current!==expected)return;pending.current=null;setItems(old=>old.map(x=>x.id===c.id?{...x,teaching:{recordId:value.recordId,recordDigest:value.recordDigest}}:x));setOpened(null);onSaved();
 });}
 useEffect(()=>{onBlockingChange?.(!!pending.current);},[busy,identity,onBlockingChange]);
 useEffect(()=>{const selected=items.find(c=>c.id===selectedId);if(selected&&opened!==selectedId&&!busy&&!pending.current)void review(selected);},[selectedId,items,busy]);
 if(previewOnly)return <section aria-label="Customer training suggestions" className="space-y-3">
  <h3 className="text-lg font-medium">Suggestion from a customer</h3>
  {error?<><p role="alert">{error}</p><button type="button" className="underline" onClick={()=>setRefresh(n=>n+1)}>Check again</button></>
   :busy||opened!==selectedId?<p role="status">Checking the shared lesson…</p>
   :draft?.guidance?<><p className="text-secondary text-ink-400">{draft.guidance.appliesWhen}</p>
    <p className="text-reading">{draft.guidance.instruction}</p>
    <p className="text-secondary text-ink-400">The customer shared this lesson only. Open Coach in Tukido Desktop to adapt and test it.</p></>
   :<p>Open this suggestion in Tukido Desktop to review it.</p>}
 </section>;
 if(loaded&&!items.length)return null;
 return <section aria-label="Customer training suggestions" className="space-y-3">
  {(items.length>0||error)&&<h3 className="text-lg font-medium">Suggestions from customers</h3>}
  {items.filter(c=>!selectedId||c.id===selectedId).map(c=><article key={c.id} className="space-y-3 rounded-xl border border-ink-700 p-4">
   <p className="text-reading text-ink-500">Customer learning opportunity <TrainingInfo label="About customer suggestions">Customers can offer a general lesson directly or allow private AI analysis of a marked frame. You see the guidance alone. Review it before you decide whether to teach it.</TrainingInfo></p><p className="text-reading ">A customer’s feedback may help improve future runs.</p>{c.teaching&&<p className="text-secondary text-ink-400">Teaching suggestion saved</p>}
   {opened!==c.id?<button type="button" className="text-ui text-action-accent" disabled={busy||disabled} onClick={()=>void review(c)}>Review suggestion →</button>:<>
    {c.teaching?<button type="button" className="text-ui text-action-accent" onClick={onSaved}>Review saved training →</button>:!draft?<p className="text-reading text-ink-400">{busy?'Preparing a general suggestion…':c.canSuggest?'The suggestion could not be prepared. Try again or teach your own example.':'This feedback has not authorized AI drafting. Teach your own example instead.'}{c.canSuggest&&!busy&&<button type="button" className="ml-2 underline" onClick={()=>void review(c)}>Try again</button>}</p>:draft.status==='suggested'&&draft.guidance?<>
     <p className="text-secondary text-ink-500">Review and adapt the guidance. Customer source material stays private.</p>
     <textarea aria-label="Reusable guidance from this customer suggestion" maxLength={2000} value={instruction} disabled={busy||!!pending.current} onChange={e=>setInstruction(e.target.value)} className="min-h-24 w-full rounded-lg border border-ink-700 bg-ink-950 p-3 text-ui"/>
     <button type="button" className="btn-primary" disabled={busy||disabled||!instruction.trim()} onClick={()=>void save(c)}>{sessionId?'Review as training':'Continue to training'}</button>
    </>:<p className="text-reading text-ink-400">This needs your judgment. Chat or record your own example to teach it.</p>}
    <div className="flex gap-4">{!c.teaching&&<button type="button" disabled={busy||disabled||!!pending.current} className="text-ui text-ink-400 underline" onClick={()=>void work(async expected=>{await contributionRequest({action:'dismiss',id:c.id,shareDigest:c.shareDigest});if(live.current!==expected)return;setItems(xs=>xs.filter(x=>x.id!==c.id));onOwnExample();})}>Teach with my own example instead</button>}
     <button type="button" disabled={busy||!!pending.current} className="text-ui text-ink-500" onClick={()=>void work(async expected=>{await contributionRequest({action:'dismiss',id:c.id,shareDigest:c.shareDigest});if(live.current===expected)setItems(xs=>xs.filter(x=>x.id!==c.id));})}>{c.teaching?'Hide suggestion':'Dismiss'}</button></div>
   </>}
  </article>)}
  {busy&&<p role="status" className="text-secondary text-ink-400">Working…</p>}{error&&<div role="alert" className="text-secondary text-state-needs"><p>{error}</p>{!loaded&&<button type="button" disabled={busy} className="text-ui underline" onClick={()=>setRefresh(v=>v+1)}>Retry customer suggestions</button>}</div>}
 </section>;
}

const labels={default:'Default for this context',option:'Keep as an option',dismiss:'Dismiss'};
export function SharedLessonReview({version=null,onPrepare,disabled=false}:{
 version?:string|null;onPrepare?:(source:Contribution)=>void;disabled?:boolean;
}){
 const [filter,setFilter]=useState<'active'|'option'|'dismiss'>('active');
 const [groups,setGroups]=useState<ReviewGroup[]|null>(null);
 const [busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const mounted=useRef(false),flight=useRef(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 const owner=version!==null;
 const inView=(g:ReviewGroup)=>filter==='active'?g.review===null||g.review==='default':g.review===filter;
 async function refresh(action?:Record<string,unknown>){
  if(flight.current)return;
  flight.current=true;setBusy(true);setError('');setNotice('');
  try{
   const receipt=action?await contributionRequest(action):null;
   if(!mounted.current)return;
   if(receipt?.source){
    if(!owner||!onPrepare||action?.choice!=='default'||!isTrainerContribution(receipt.source))throw Error('The training source could not be verified.');
    onPrepare(receipt.source);
   }
   if(action)setNotice(action.action==='delegateGroup'?'Review access updated.':owner?'Review saved. Live training is unchanged.':'Recommendation sent to the trainer.');
   const data=await contributionRequest({action:'lessonGroups',version});
   if(mounted.current)setGroups(verifiedGroups(data,version));
  }catch(e){
   if(mounted.current){setGroups(null);setError(e instanceof Error?e.message:'Shared lesson evidence is unavailable.');}
  }finally{flight.current=false;if(mounted.current)setBusy(false);}
 }
 const count=(n:number,word:string)=>n+' '+word+(n===1?'':'s');
 return <details className="my-4 rounded-xl border border-ink-700 p-4" onToggle={e=>{if(e.currentTarget.open)void refresh();}}>
  <summary className="cursor-pointer font-medium">{owner?'Shared lesson recommendations':'Lessons I’m invited to review'}</summary>
  <div className="mt-3 space-y-4">
   <p className="text-secondary text-ink-400">{owner?'Review shared lessons before testing them as defaults. Only the trainer can apply and publish training.':'Recommend which lessons the trainer should test. Your access is limited to the subjects you’ve been invited to review.'}</p>
   {busy&&<p role="status">Checking shared lessons…</p>}
   {notice&&<p role="status">{notice}</p>}
   {error&&<p role="alert">{error}</p>}
   {!busy&&<button type="button" className="text-ui underline" onClick={()=>void refresh()}>Refresh evidence</button>}
   {!busy&&groups?.length===0&&<p>{owner?'No contributors have opted into group review for this version.':'No shared lessons are assigned to you.'}</p>}
   {!!groups?.length&&<p className="text-secondary text-ink-400">Independent agreement carries the most weight. Accepted edits on different files and prior results on the same subject also count. Requests for changes lower priority. These outcomes describe whole edits and can have other causes.</p>}
   {!busy&&!!groups?.length&&<div className="flex flex-wrap gap-3">
    {(['active','option','dismiss'] as const).map(key=><button type="button" key={key} className="text-ui underline disabled:no-underline"
      aria-pressed={filter===key} onClick={()=>setFilter(key)} disabled={filter===key}>
      {{active:'For review',option:'Options',dismiss:'Dismissed'}[key]}
    </button>)}
   </div>}
   {!busy&&!!groups?.length&&!groups.some(inView)&&<p>No lessons in this view.</p>}
   {!busy&&groups?.filter(inView).map(g=><article key={g.snapshot} className="rounded-xl border border-ink-700 bg-ink-950/40 p-4 space-y-3">
    <p className="text-secondary text-ink-400">{!owner&&g.slug+' · '}{g.subject.replaceAll('_',' ')} · {g.context}</p>
    <h3 className="text-reading font-medium">{g.instruction}</h3>
    <p>{count(g.people,'contributor')} · {count(g.edits,'edit')} · {count(g.inputs,'distinct reviewed file')}</p>
    <p className="text-secondary text-ink-400">{g.accepted} accepted · {g.changed} with changes requested · {g.results-g.accepted-g.changed} without a decision</p>
    {!!g.experienced&&<p>{count(g.experienced,'contributor')} with an earlier accepted edit on another file for this subject.</p>}
    {!!g.alternatives&&<p className="text-state-needs">Compare the other suggestions for this context before choosing a default.</p>}
    {!!g.advice.length&&<p>Reviewer recommendations · {g.advice.map(a=>labels[a]).join(' · ')}</p>}
    {g.review&&<p>Your choice · {labels[g.review]}</p>}
    {owner&&g.prepared&&<p>A teaching draft already exists. Review it in training.</p>}
    <div className="flex flex-wrap gap-3">
     {(['default','option','dismiss'] as const).map(choice=>
      <button key={choice} type="button" className={choice==='default'?'btn-outline':'text-ui underline'}
       disabled={busy||disabled||(choice===g.review&&!(owner&&choice==='default'&&!g.prepared))}
       onClick={()=>void refresh({action:'reviewGroup',version:g.version,snapshot:g.snapshot,choice,owner})}>
       {choice==='default'?owner&&!g.prepared?'Review as default':owner?'Mark as default candidate':'Recommend as default':labels[choice]}</button>)}
    </div>
    {owner&&g.volunteers.length>0&&<details><summary className="cursor-pointer text-ui">Delegate review for {g.subject.replaceAll('_',' ')}</summary>
     <p className="my-2 text-secondary text-ink-400">Reviewers can see group summaries for this subject and version and recommend a choice. They cannot see identities or files, or publish training.</p>
     {g.volunteers.map(v=><div key={v.revision} className="flex flex-wrap gap-3 items-center py-1">
      <span>Volunteer {v.code}</span>
      <button type="button" className="text-ui underline" disabled={busy||disabled}
       onClick={()=>void refresh({action:'delegateGroup',version:g.version,snapshot:g.snapshot,revision:v.revision,delegated:!v.delegated})}>
       {v.delegated?'Revoke review access':'Allow subject review'}</button>
     </div>)}
    </details>}
   </article>)}
  </div>
 </details>;
}
