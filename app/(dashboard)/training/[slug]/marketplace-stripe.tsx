'use client';

import {useEffect,useRef,useState} from 'react';
import {useSearchParams} from 'next/navigation';

type SellerState='loading'|'unavailable'|'not_connected'|'setup_required'|'ready';
const amount=(cents:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100);
const errorText:Record<string,string>={
  invalid_listing_name:'Remove private details from the listing name and save it again.',
  listing_changed:'The listing changed. Reload the saved draft and check the price.',
  stripe_setup_required:'Finish Stripe test setup before opening a checkout.',
  paid_per_run_required:'Save a per-run price of at least $0.50 to preview Checkout.',
  preview_rate_limited:'Too many previews were opened. Wait a minute and try again.',
  preview_already_closed:'This preview has ended. Start a fresh preview.',
};

export default function MarketplaceStripe({slug,submissionId,cents,period,dirty}:{
  slug:string;submissionId:string|null;cents:number;period:'per_run'|'per_month';dirty:boolean;
}){
  const params=useSearchParams();
  const returned=params.get('stripe');
  const returnId=params.get('preview');
  const [open,setOpen]=useState(Boolean(returned));
  const [state,setState]=useState<SellerState>('loading');
  const [message,setMessage]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const inFlight=useRef(false);
  const request=useRef<{submission:string;id:string}|null>(null);
  const endpoint=`/api/agent-training/marketplace-stripe?slug=${encodeURIComponent(slug)}`;

  useEffect(()=>{
    if(!open)return;
    const abort=new AbortController();
    setState('loading');setMessage('');setError('');
    async function read(){
      try {
        const response=await fetch(endpoint,{cache:'no-store',signal:abort.signal});
        const result=await response.json();
        if(!response.ok||!['unavailable','not_connected','setup_required','ready'].includes(result.state))throw Error();
        if(abort.signal.aborted)return;
        setState(result.state);
        if(returned==='refresh')setMessage('Your Stripe link expired. Continue setup to open a fresh link.');
        if(returned==='cancelled')setMessage('You returned from test checkout.');
        if(returned==='preview'&&returnId&&result.state!=='unavailable'){
          const reply=await fetch(`${endpoint}&preview=${encodeURIComponent(returnId)}`,{cache:'no-store',signal:abort.signal});
          const data=await reply.json();
          if(!reply.ok||!data.preview)throw Error();
          if(!abort.signal.aborted)setMessage(data.preview.state==='authorized'
            ?`Stripe confirmed a test authorization for ${amount(data.preview.amountCents)}.`
            :data.preview.state==='expired'?'The test authorization expired.':'Stripe hasn’t confirmed an authorization yet.');
        }
      } catch {
        if(!abort.signal.aborted)setError('Stripe test status couldn’t be checked. Reopen this section to retry.');
      }
    }
    void read();
    return()=>abort.abort();
  },[endpoint,open,returned,returnId]);

  async function start(action:'connect'|'preview'){
    if(inFlight.current)return;
    if(action==='preview'&&(!submissionId||dirty||state!=='ready'))return;
    const body:Record<string,string>={action};
    if(action==='preview'&&submissionId){
      if(request.current?.submission!==submissionId)request.current={submission:submissionId,id:crypto.randomUUID()};
      body.submissionId=submissionId;
      body.requestId=request.current.id;
    }
    inFlight.current=true;setBusy(true);setError('');
    try {
      const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      const result=await response.json();
      if(!response.ok||result.ok!==true){
        if(result.reason==='preview_already_closed')request.current=null;
        throw Error(errorText[result.reason]||'Stripe test setup couldn’t open. Try again.');
      }
      const url=new URL(result.url);
      const host=action==='connect'?'connect.stripe.com':'checkout.stripe.com';
      if(url.protocol!=='https:'||url.hostname!==host||url.port||url.username||url.password)throw Error('Stripe sent an invalid link.');
      window.location.assign(url.href);
    }catch(failure){
      setError(failure instanceof Error?failure.message:'Stripe test setup couldn’t open.');
    }finally{
      inFlight.current=false;setBusy(false);
    }
  }

  const canPreview=Boolean(submissionId)&&!dirty&&period==='per_run'&&cents>=50;
  return <details className="proof-disclosure" open={open} onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>Stripe test payments</summary>
    <div className="mt-3 space-y-3 text-secondary">
      <p>Connect a Stripe test account and preview the checkout for your saved per-run price. Test mode uses test cards and funds.</p>
      {message&&<p role="status">{message}</p>}
      {error&&<p role="alert" className="text-state-needs">{error}</p>}
      {state==='loading'&&!error&&<p role="status">Checking Stripe…</p>}
      {state==='unavailable'&&<p role="status">Stripe test mode is unavailable.</p>}
      {(state==='not_connected'||state==='setup_required')&&<button type="button" className="btn-secondary" disabled={busy} onClick={()=>void start('connect')}>
        {state==='setup_required'?'Continue Stripe test setup':'Connect Stripe test account'}
      </button>}
      {state==='ready'&&<>
        <p>Stripe test account connected.</p>
        {canPreview
          ?<button type="button" className="btn-secondary" disabled={busy} onClick={()=>void start('preview')}>Preview {amount(cents)} Stripe checkout</button>
          :<p>{dirty||!submissionId?'Save your listing price to preview checkout.':'Set a per-run price of at least $0.50 to preview checkout.'}</p>}
      </>}
    </div>
  </details>;
}
