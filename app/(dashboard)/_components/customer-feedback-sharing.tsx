'use client';
import {useEffect,useRef,useState} from 'react';
import type {ReviewIssue} from '@/lib/review';
import {useRouter} from 'next/navigation';
import {useTukidoChat} from './tukido-chat-context';
import {lessonParticipation,type Participation,contributionRequest,isContribution,verifiedReviewLessons,updateLessonConsent,
  type Contribution,type ReviewLesson,type ReviewLessonsReply} from '@/lib/customer-training-contributions';
import {teachingDigest} from '@/lib/training-teaching-draft';
import {TrainingDialog} from '../training/[slug]/training-workspace';

export default function CustomerFeedbackSharing({issue,ownerId}:{issue:ReviewIssue;ownerId:string}){
 const identity=`${ownerId}:${issue.id}:${issue.body}:${JSON.stringify(issue.anchor)}`,live=useRef(identity);live.current=identity;
 const [open,setOpen]=useState(false),[excerpt,setExcerpt]=useState(issue.body),[preview,setPreview]=useState<any>(null),[shared,setShared]=useState<Contribution|null>(null),[busy,setBusy]=useState(false),[pending,setPending]=useState(false),[error,setError]=useState('');
 const flight=useRef<symbol|null>(null);
 useEffect(()=>{flight.current=null;setBusy(false);setOpen(false);setExcerpt(issue.body);setPreview(null);setShared(null);setPending(false);setError('');},[identity]);
 async function work(fn:()=>Promise<void>){if(flight.current)return;const token=Symbol();flight.current=token;setBusy(true);setError('');const expected=identity;
  try{await fn();}catch(e){if(live.current===expected)setError(e instanceof Error?e.message:'Please try again.');}finally{if(flight.current===token){flight.current=null;if(live.current===expected)setBusy(false);}}}
 async function review(){const expected=identity;await work(async()=>{
  if(!excerpt.trim()||!issue.body.includes(excerpt))throw Error('Keep only the exact part of your saved note that you want to share.');
  const bridge=(window as any).implexaDesktop;
  if(bridge?.customerContributionEvidenceContractVersion!=='1')throw Error('Update Tukido Desktop to share this saved frame. Your feedback stays private.');
  const value=await bridge.trainingLocal('readCustomerContributionEvidence',{issueId:issue.id,excerpt,expectedOwnerId:ownerId});
  if(!value?.ok)throw Error(value?.reason==='customer_feedback_frame_unavailable'?'The saved frame is not ready yet. Wait a moment, then review again.':'This result has no verified trainer-linked frame to share. Your note stays private.');
  const receipt=value?.receipt,e=receipt?.evidence;
  if(!value?.ok||value.contractVersion!=='customer-feedback-share-context.v1'||receipt.customerId!==ownerId||receipt.issueId!==issue.id||receipt.excerpt!==excerpt||receipt.assistedDraftingAllowed!==true||receipt.assistedDraftingProvider!=='anthropic'
   ||typeof value.image!=='string'||!value.image.startsWith('data:image/png;base64,')||value.image.length>2800000||!e||await teachingDigest(Uint8Array.from(atob(value.image.slice(22)),c=>c.charCodeAt(0)))!==e.sha256)throw Error('The saved frame could not be verified. Reopen this note and try again.');
  if(live.current===expected){setPreview(value);if(isContribution(value.existingContribution)&&value.existingContribution.storedAt)setShared(value.existingContribution);}
 });}
 async function share(){const expected=identity;await work(async()=>{
  if(!preview||preview.receipt.excerpt!==excerpt)return;setPending(true);
  const value=await contributionRequest({action:'share',issueId:issue.id,excerpt,shareDigest:preview.shareDigest,consent:true,image:preview.image},`customer-feedback:v1:${issue.id}:${preview.shareDigest}`);
  if(!isContribution(value.contribution)||value.contribution.shareDigest!==preview.shareDigest||!value.contribution.storedAt||value.contribution.withdrawnAt)throw Error('Sharing is unconfirmed. Retry the same note.');
  if(live.current===expected){setPending(false);setShared(value.contribution);}
 });}
 return <><button type="button" className="mt-2 text-ui text-action-accent underline" onClick={()=>setOpen(true)}>Suggest an improvement to the trainer</button>
 <TrainingDialog open={open} onClose={()=>{if(!busy)setOpen(false);}} title={shared?'Suggestion shared':'Help improve this agent'} maxWidth="max-w-xl">
  {shared?<div className="space-y-3"><p className="text-reading">{shared.withdrawnAt?'This shared example has been withdrawn.':'Your feedback is available for private AI analysis. The trainer receives general guidance, not your source material, and decides what should become training.'}</p>{!shared.withdrawnAt&&<button type="button" disabled={busy} className="text-ui underline" onClick={()=>void work(async()=>{const value=await contributionRequest({action:'withdraw',id:shared.id,shareDigest:shared.shareDigest});if(!isContribution(value.contribution)||!value.contribution.withdrawnAt)throw Error('Withdrawal is unconfirmed. Retry.');if(live.current!==identity)return;setShared(null);setPreview(null);setOpen(false);})}>Withdraw this suggestion</button>}</div>:<div className="space-y-4">
   <p className="text-reading text-ink-300">Share only the part that could help other customers. Keep your brand and personal preferences private.</p>
   <textarea aria-label="Feedback to share" value={excerpt} maxLength={2000} disabled={busy||pending} onChange={e=>{setExcerpt(e.target.value);setPreview(null);}} className="min-h-24 w-full rounded-lg border border-ink-700 bg-ink-950 p-3 text-ui"/>
   {preview?<><img src={preview.image} alt="Exact saved frame for private AI analysis" className="max-h-64 rounded-lg object-contain"/><p className="text-reading">Allow Anthropic’s AI to analyze this note and frame privately to suggest general improvements for {preview.agentName}. {preview.trainerName} can review the general guidance, but cannot see your note, screenshot or actual run. Nothing becomes public footage or a sample.</p><button type="button" disabled={busy} className="btn-primary" onClick={()=>void share()}>Suggest general improvements</button></>:<button type="button" disabled={busy||!excerpt.trim()} className="btn-primary" onClick={()=>void review()}>Review what will be shared</button>}
  </div>}
  {busy&&<p role="status" className="mt-3 text-secondary text-ink-400">Working…</p>}{error&&<p role="alert" className="mt-3 text-reading text-state-needs">{error}</p>}
 </TrainingDialog></>;
}

const lessonStatus = {
  private:'Private to this result',
  available:'Private to this result',
  shared:'Shared for trainer review',
  reviewed:'Saved by the trainer for review',
  withdrawn:'Withdrawn from future use',
  expired:'Sharing has expired',
  dismissed:'Dismissed by the trainer',
};
type Dialog = 'learn'|'draft'|'buildInfo'|{lesson:ReviewLesson; share:boolean};

// Keep the delivered result usable while its optional coaching read settles.
function ParticipationControls({runId,digest}:{runId:string;digest:string}){
  const [state,setState]=useState<Participation|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState(false);
  async function check(mode?:Participation['mode']){
    if(busy)return;
    setBusy(true);setError(false);
    try{setState(await lessonParticipation(runId,digest,mode&&state?{mode,revision:state.revision}:undefined));}
    catch{setError(true);setState(null);}
    finally{setBusy(false);}
  }
  return <details className="text-secondary text-ink-400" onToggle={e=>{if(e.currentTarget.open)void check();}}>
    <summary className="cursor-pointer">Shared lesson settings</summary>
    <p className="my-2">Let the trainer and volunteer reviewers compare this lesson with others on the same subject. Counts include distinct contributors, files, accepted edits and requests for changes. Names, notes and files stay private.</p>
    {error?<p role="alert">Settings unavailable. <button className="underline" onClick={()=>void check()}>Check again</button></p>
    :!state?<p role="status">Checking settings…</p>:<>
      <p role="status">{state.mode==='off'?'Trainer only':state.mode==='count'?'Included in group review':state.delegated?'You can review this subject in Coach.':'You offered to review this subject.'}</p>
      <div className="my-2 flex flex-wrap gap-3">{(['off','count','volunteer'] as const).map(mode=>
        <button type="button" key={mode} disabled={busy||mode===state.mode} aria-pressed={mode===state.mode}
          className="underline disabled:no-underline" onClick={()=>void check(mode)}>
          {{off:'Trainer only',count:'Include in group review',volunteer:'Include and offer to review'}[mode]}
        </button>)}</div>
      <p>{state.code?'Your volunteer code is '+state.code+'. ':'Volunteers appear under a code. '} The trainer can invite you to recommend lessons for this version. Choosing trainer only removes this contribution from group review and ends its review access.</p>
    </>}
  </details>;
}
export function ReviewLessons({runId}:{runId:string}){
  return <ResultLessons key={runId} runId={runId}/>;
}
function ResultLessons({runId}:{runId:string}){
  const [result,setResult]=useState<ReviewLessonsReply|null>(null);
  const [refresh,setRefresh]=useState(0);
  const [failed,setFailed]=useState(false);
  const [modal,setModal]=useState<Dialog|null>(null);
  const [expanded,setExpanded]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const lock=useRef(false);
  const chat=useTukidoChat();
  const router=useRouter();
  useEffect(()=>{
    let live=true;
    setFailed(false);
    contributionRequest({action:'lessons',runId}).then(v=>{
      if(live)setResult(verifiedReviewLessons(v,runId));
    }).catch(()=>{if(live)setFailed(true);});
    return ()=>{live=false;};
  },[runId,refresh]);
  if(failed)return <p role="status" className="mt-4 text-secondary text-state-needs">
    We couldn’t check for reusable lessons. Your result is still available.{' '}
    <button className="underline" type="button" onClick={()=>setRefresh(n=>n+1)}>Check again</button>
  </p>;
  if(!result)return <p role="status" className="mt-4 text-secondary text-ink-400">Checking your edits for reusable lessons…</p>;
  if(!result.lessons.length)return null;
  const {lessons,build}=result;
  const kind=build?.kind==='agent'?'agent':'specialist';
  const open=(dialog:Dialog)=>{setError('');setModal(dialog);};
  const confirm=async(lesson:ReviewLesson,share:boolean)=>{
    if(lock.current)return;
    lock.current=true;setBusy(true);setError('');
    try{
      const state=await updateLessonConsent(runId,lesson,share);
      setResult(previous=>previous&&({...previous,lessons:previous.lessons.map(item=>
        item.digest===lesson.digest?{digest:item.digest,instruction:item.instruction,state}:item)}));
      setModal(null);
    }catch{
      setError('We couldn’t confirm this change. Retry here or reopen the result to check its status.');
    }finally{lock.current=false;setBusy(false);}
  };
  const selected=modal&&typeof modal==='object'?modal:null;
  return <section aria-label="Lessons from your edits" className="my-5 min-w-0 overflow-hidden rounded-2xl border border-ink-700 bg-ink-900/40">
    <div className="space-y-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-medium text-ink-100">{lessons.length===1?'One lesson worth reusing':lessons.length+' lessons worth reusing'}</h2>
        <button type="button" className="text-secondary text-action-accent underline" onClick={()=>open('learn')}>Learn more</button>
      </div>
      <p className="text-reading text-ink-400">Your feedback can help others who use this agent. Choose a lesson to offer the trainer, or keep it private. Contributing is voluntary.</p>
      {(expanded?lessons:lessons.slice(0,1)).map(item=>{
        const withdraw=['shared','reviewed','dismissed'].includes(item.state);
        return <article key={item.digest} className="space-y-2 rounded-xl border border-ink-700 border-l-2 border-l-action-accent bg-ink-950/40 p-4">
          {item.appliesWhen&&<p className="text-secondary text-ink-400">{item.appliesWhen}</p>}
          <p className="text-reading text-ink-100">{item.instruction}</p>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span role="status" className="text-secondary text-ink-400">{lessonStatus[item.state]}</span>
            {item.state==='available'&&<button type="button" className="btn-outline" onClick={()=>open({lesson:item,share:true})}>Contribute to this agent…</button>}
            {withdraw&&<button type="button" className="text-ui underline" onClick={()=>open({lesson:item,share:false})}>Withdraw lesson</button>}
          </div>
          {['shared','reviewed'].includes(item.state)&&<ParticipationControls runId={runId} digest={item.digest}/>}
        </article>;
      })}
      {lessons.length>1&&<button type="button" aria-expanded={expanded} className="text-ui text-action-accent" onClick={()=>setExpanded(!expanded)}>
        {expanded?'Show fewer lessons':'Show '+(lessons.length-1)+' more'}</button>}
      {lessons.some(l=>l.state==='available')&&<p className="text-secondary text-ink-400">
        Help the trainer improve this agent for everyone. If they use your lesson, Tukido keeps a record of your contribution.</p>}
    </div>
    {build&&<div className="space-y-2 border-t border-ink-700 p-5">
      <h3 className="text-base font-medium text-ink-100">{kind==='agent'?'Turn your editing process into an agent':'Turn your direction into a specialist'}</h3>
      <p className="text-reading text-ink-300">You shaped {build.count} decisions in this version. {kind==='agent'
        ?'Reuse your approach from the first cut through final checks.'
        :'Teach a specialist to make this kind of edit for others.'} If you publish an eligible agent, you can earn from paid rentals.</p>
      <div className="flex flex-wrap items-center gap-4 pt-1">
        <button type="button" className="btn-outline" onClick={()=>open('draft')}>Review {kind} idea</button>
        <button type="button" className="text-secondary text-action-accent underline" onClick={()=>open('buildInfo')}>How sharing works</button>
      </div>
    </div>}
    <TrainingDialog open={modal!==null} onClose={()=>{if(!busy)setModal(null);}} maxWidth="max-w-lg"
      title={modal==='learn'?'How your feedback travels':modal==='buildInfo'?'From private draft to Marketplace':modal==='draft'?'Your private '+kind+' idea':selected?.share?'Send this lesson to the trainer?':'Withdraw this lesson?'}>
      <div className="space-y-4 text-reading text-ink-300">
        {modal==='learn'&&<>
          <p>These suggestions come from changes marked as applied to a verified file. They don’t change the agent on their own.</p>
          <p>When you share, the trainer sees the general lesson. Your name, original note, footage and finished work stay private. The trainer can edit, test and publish the lesson with the agent.</p>
          <p>Tukido records the contribution so it can be traced to you. Individual lessons don’t earn payouts today. A separate agent you publish may qualify for paid rentals.</p>
          <p>You can withdraw from this result. Sharing expires after one year. Withdrawal stops future use and leaves past deliveries intact.</p>
        </>}
        {selected&&<>
          <div className="space-y-2 rounded-lg border border-ink-700 p-4">
            {selected.lesson.judgment&&<p>{selected.lesson.judgment}</p>}
            {selected.lesson.appliesWhen&&<p>{selected.lesson.appliesWhen}</p>}
            <p className="font-medium text-ink-100">{selected.lesson.instruction}</p>
          </div>
          {selected.share?<><p>Only this general lesson goes to the agent’s trainer. Your name, notes and files stay private. No outside AI service is needed.</p>
            <p>The trainer can adapt, test and publish it with this agent. Tukido records your contribution. There’s no payout for sharing a lesson today.</p>
            <p>Withdraw here anytime. Permission expires in one year.</p></>
            :<p>This stops future use. Existing deliveries stay intact. You can’t reshare this same edit after withdrawing it.</p>}
          <div className="flex flex-wrap gap-3">
            <button type="button" className="btn-primary" disabled={busy} onClick={()=>void confirm(selected.lesson,selected.share)}>
              {selected.share?'Send for trainer review':'Confirm withdrawal'}</button>
            <button type="button" className="btn-outline" disabled={busy} onClick={()=>setModal(null)}>{selected.share?'Keep private':'Cancel'}</button>
          </div>
          {busy&&<p role="status">Saving your choice…</p>}
        </>}
        {modal==='buildInfo'&&build&&<>
          <p>{kind==='specialist'?'A specialist handles one part of a job, like creating a video insert. Other agents can use its result when their inputs match.':'An agent takes a complete job from input to finished work. Your brief can combine direction on story, design and final checks.'}</p>
          <p>Review a private brief in Build. You can change it, train your {kind} and test it before you decide whether to publish.</p>
          <p>Eligible public agents can earn from paid rentals. Creating a draft or sharing a lesson earns no payment on its own.</p>
          <button type="button" className="btn-primary" onClick={()=>open('draft')}>Review {kind} idea</button>
        </>}
        {modal==='draft'&&build&&<>
          <p>Review the brief below. Only these general directions carry over to Build. Your footage and the original agent stay separate.</p>
          <p className="whitespace-pre-wrap rounded-lg border border-ink-700 p-4 text-ink-100">{build.brief}</p>
          <p>Start a private draft in Build. You decide when to send the brief, test it and publish it.</p>
          <button className="btn-primary" type="button" onClick={()=>{
            if(!chat){setError('Build is unavailable. Reopen this result in Tukido.');return;}
            chat.offerBuildIdea(build.brief);
            setModal(null);
            router.push('/create');
          }}>Approve draft and open Build</button>
        </>}
        {error&&<p role="alert" className="text-state-needs">{error}</p>}
      </div>
    </TrainingDialog>
  </section>;
}
