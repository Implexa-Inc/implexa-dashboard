'use client';

import { useEffect, useRef, useState } from 'react';
import { createClient } from '@/lib/supabase/client';
import { callBackend } from '@/lib/api';

type Card = { title:string; message:string; details?:string; repeatOnce?:boolean };
type Pending = { id:string; envelope:string; owner:string; expires:number; card:Card };
type Action = 'read'|'approve'|'approve_repeat'|'decline';
const endpoint = '/api/v2/me/agent-command-approval/chat';
const handle = /^([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\.([a-zA-Z0-9_-]{43})$/;
const decode = (value:string) => Uint8Array.from(
  atob(value.replace(/-/g,'+').replace(/_/g,'/')), c=>c.charCodeAt(0));

// Never put the display key in a request, redirect URL, analytics or durable
// storage. Authentication and the server decision are separate from decryption.
async function decrypt(id:string, key:string, envelope:string):Promise<Card> {
  const bytes=decode(envelope);
  const secret=await crypto.subtle.importKey('raw',decode(key),'AES-GCM',false,['decrypt']);
  const clear=await crypto.subtle.decrypt({
    name:'AES-GCM',iv:bytes.slice(0,12),additionalData:new TextEncoder().encode(id),
  },secret,bytes.slice(12));
  const card=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(clear));
  if (!card || typeof card.title!=='string' || !card.title.trim() || typeof card.message!=='string'
      || !card.message.trim() || (card.details!==undefined && typeof card.details!=='string')) throw Error();
  return card;
}

const progressLabels:Record<string,string>={
  preparing:'Preparing your input…', queued:'Queued for your Mac.', running:'Running on your Mac…',
  verifying:'Checking the result…', delivered:'Your result is ready.', failed:'The run failed. Open Work for details.',
  cancelled:'Cancelled.', needs_action:'This run needs your attention. Open Work for details.',
  unavailable:'Your job was submitted. Progress is temporarily unavailable. Checking again…',
};
const work=/^https:\/\/app[.]implexa[.]ai\/runs\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

const labels:Record<string,string>={
  loading:'Checking this request…',
  login:'Sign in to the Tukido account that requested this review.',
  pending:'Review the details below. Only approve a request you made.',
  approved:'Approved. Waiting for the Mac to receive your decision…',
  consumed:'Your Mac received the approval. Waiting for the result…',
  submitted:'Job submitted. Open Work for progress.',
  completed:'This action is complete. Return to your chat for details.',
  declined:'Declined. No action was authorized.',
  expired:'This review expired. Return to chat for a fresh review of the same inputs.',
  stopped:'This link has closed. Check the original chat for the decision or a new confirmation. Do not submit twice.',
  signin:'Your browser needs a verified sign-in. Sign in again with the same Tukido account to continue this review.',
  mismatch:'This review is no longer available to this account. Check the original chat for expiry or sign in with the account that requested it.',
  damaged:'We couldn’t verify the complete link. Reopen the original link directly from chat, including everything after #.',
  embedded:'Open the complete link in a separate browser tab to review it securely.',
  unconfirmed:'The result is unconfirmed. Check Work before requesting anything again.',
  unavailable:'We couldn’t verify this review. Check your sign-in and connection, then reopen the original link.',
  invalid:'Open the complete review link from your chat.',
};

export default function ChatApproval() {
  const [state,setState]=useState('loading');
  const [pending,setPending]=useState<Pending|null>(null);
  const [login,setLogin]=useState('');
  const [repeat,setRepeat]=useState(false);
  const [progress,setProgress]=useState('');
  const [workUrl,setWorkUrl]=useState('/work');
  const [busy,setBusy]=useState(false);
  const [now,setNow]=useState(Date.now);
  const submit=useRef<((action:Action)=>void)|null>(null);
  useEffect(()=>{
    let active=true, sending=false, tracking=false;
    let viewer:string|undefined;
    let timer:ReturnType<typeof setTimeout>;
    let issued:Pending|null=null;
    const refresh=()=>window.location.reload();
    window.addEventListener('hashchange',refresh);
    async function load(action:Action) {
      if (!active || sending) return;
      sending=true;
      if (action!=='read') setBusy(true);
      try {
        if (window.top!==window.self) { setState('embedded'); return; }
        const fragment=window.location.hash.slice(1);
        const resume=new URLSearchParams(window.location.search).get('resume');
        const cache='tukido.review.';
        const raw=fragment || (resume && window.sessionStorage.getItem(cache+resume)) || '';
        const match=handle.exec(raw);
        if (!match || (!fragment && match[1]!==resume)) { setState('invalid'); return; }
        const [,id,key]=match;
        let loginRequested=false;
        function offerSignIn(reason:string) {
          loginRequested=true;
          if(!active) return;
          window.sessionStorage.setItem(cache+id,raw);
          setLogin('/login?next='+encodeURIComponent('/approve?resume='+id)+(reason==='login'?'':'&review=1'));
          setState(reason);
        }
        const {data:{session},error}=await createClient().auth.getSession();
        if (!active || error) throw Error();
        if (!session) {
          if (issued || action!=='read') throw Error();
          offerSignIn('login');
          return;
        }
        if (viewer && viewer!==session.user.id) throw Error();
        viewer=session.user.id;
        if (action==='approve_repeat' && issued?.card.repeatOnce!==true) throw Error();
        if (action!=='read' && (!issued || id!==issued.id || issued.owner!==session.user.id ||
            Date.now()>=issued.expires)) throw Error();
        const result=await callBackend(endpoint,{method:'POST',jwt:session.access_token,
          signal:AbortSignal.timeout(12000),body:{id,action,...(action!=='read' && {envelope:issued?.envelope})}}).catch(error=>{
          if(action!=='read'||tracking||issued) throw error;
          if(error?.status===401||error?.status===403) offerSignIn('signin');
          else if(error?.status===409) offerSignIn('mismatch');
          else throw error;
          return null;
        });
        if (result===null && loginRequested) return;
        if (!active || result?.ok!==true || (result.id!==id && result.state!=='expired')) throw Error();
        if (result.state==='pending') {
          if (action!=='read' || !Number.isFinite(Date.parse(result.expiresAt))) throw Error();
          const card=await decrypt(id,key,result.envelope).catch(()=>null);
          if (!card) { if(active) setState('damaged'); return; }
          if (!active) return;
          issued={id,envelope:result.envelope,owner:session.user.id,expires:Date.parse(result.expiresAt),card};
          setPending(issued);
          setNow(Date.now());
        } else {
          if (!['approved','consumed','submitted','completed','declined','stopped','unconfirmed','expired'].includes(result.state)) throw Error();
          setPending(null);
          if (result.state==='submitted' && result.progress) {
            const phase=result.progress.status;
            const status=typeof phase==='string' && Object.hasOwn(progressLabels,phase) ? phase : 'unavailable';
            setProgress(progressLabels[status]);
            if (typeof result.progress.workUrl==='string' && work.test(result.progress.workUrl))
              setWorkUrl(result.progress.workUrl);
            tracking=['preparing','queued','running','verifying','unavailable'].includes(status);
            if (tracking) timer=setTimeout(()=>void load('read'),status==='running'?15000:5000);
            else if (resume) window.sessionStorage.removeItem(cache+id);
          } else if (['approved','consumed'].includes(result.state)) {
            timer=setTimeout(()=>void load('read'),3000);
          } else if (resume) window.sessionStorage.removeItem(cache+id);
        }
        setState(result.state);
      } catch {
        if (active) {
          setPending(null);
          if (tracking) {
            setProgress(progressLabels.unavailable);
            timer=setTimeout(()=>void load('read'),15000);
          } else setState(action==='read'?'unavailable':'unconfirmed');
        }
      } finally { sending=false; if(active) setBusy(false); }
    }
    submit.current=load;
    void load('read');
    return ()=>{active=false;clearTimeout(timer);window.removeEventListener('hashchange',refresh);};
  },[]);
  useEffect(()=>{
    if (!pending) return;
    const timer=setInterval(()=>setNow(Date.now()),1000);
    return ()=>clearInterval(timer);
  },[pending]);
  const seconds=pending ? Math.ceil((pending.expires-now)/1000) : 0;
  const step=pending && seconds<=0?'expired':state;
  return <main className="min-h-screen bg-ink-950 text-ink-50 px-4 py-8 sm:py-16">
    <article className="mx-auto max-w-xl">
      <header className="mb-8 flex items-center justify-between">
        <span className="text-2xl font-serif">Tukido</span>
        <span className="text-sm text-ink-300">Chat request</span>
      </header>
      <h1 className="text-2xl font-medium break-words">{step==='pending'?pending?.card.title:'Review a request'}</h1>
      <p className="mt-3 text-ink-300" role="status">{step==='submitted' && progress ? progress : labels[step]}</p>
      {['unavailable','damaged','mismatch','expired','stopped','invalid','signin'].includes(step) &&
        <p className="mt-4 text-sm">In the original chat, ask Tukido to check the same request. If still pending, ask to show the confirmation in chat or on your Mac.</p>}
      {step==='unavailable' && <button type="button" className="mt-5 underline" disabled={busy}
        onClick={()=>{setState('loading');submit.current?.('read');}}>Check again</button>}
      {['login','signin','mismatch'].includes(step) && <a href={login} className="inline-block mt-6 px-6 py-3 rounded-xl bg-ink-50 text-ink-950">Sign in to review</a>}
      {step==='pending' && pending && <>
        <section className="mt-6 rounded-2xl bg-ink-800 border border-ink-700 px-4 py-5">
          <div dir="ltr" className="text-sm leading-6 whitespace-pre-wrap [overflow-wrap:anywhere]">
            {pending.card.message.split('\n').map((line,index)=>{
              const field=/^([a-zA-Z][a-zA-Z0-9_ ]{0,80}) = (.+)$/.exec(line);
              return field ? <div className="border-t border-ink-700 mt-3 pt-3" key={index}>
                <span className="text-xs text-ink-300 block mb-1">{field[1].replace(/_/g,' ')}</span>
                <bdi>{field[2]}</bdi>
              </div> : <div className={index===0?'text-base font-semibold mb-2':'mt-1'} key={index}>{line}</div>;
            })}
          </div>
          {pending.card.details && <details className="mt-4 text-sm">
            <summary className="cursor-pointer py-2">Review all changes</summary>
            <div className="whitespace-pre-wrap [overflow-wrap:anywhere]">{pending.card.details}</div>
          </details>}
        </section>
        <p className="my-5 text-sm text-ink-300">Keep the Mac online. This review expires in {Math.floor(seconds/60)}m {seconds%60}s.</p>
        {pending.card.repeatOnce===true && <label className="flex items-start gap-3 my-5 text-sm">
          <input type="checkbox" className="mt-1" checked={repeat} disabled={busy} onChange={e=>setRepeat(e.target.checked)} />
          Allow one more identical run in this chat within 10 minutes, with no paid actions.
        </label>}
        <div className="flex flex-col gap-3 sm:flex-row">
          <button type="button" disabled={busy} onClick={()=>submit.current?.(repeat?'approve_repeat':'approve')}
            className="py-3 px-4 bg-ink-50 rounded-xl text-ink-950 font-medium disabled:opacity-50">{busy?'Sending…':pending.card.title}</button>
          <button type="button" disabled={busy} onClick={()=>submit.current?.('decline')}
            className="py-3 px-5 border border-ink-500 rounded-xl">Decline</button>
        </div>
      </>}
      {['submitted','unconfirmed','stopped'].includes(step) && <a className="inline-block mt-6 underline" href={workUrl}>Open Work</a>}
    </article>
  </main>;
}
