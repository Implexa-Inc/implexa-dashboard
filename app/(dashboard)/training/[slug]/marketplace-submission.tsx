'use client';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import Link from 'next/link';
import {TrainingInfo,RunImage,TrainingDialog as Modal} from './training-workspace';
import type {ReviewArtifact} from '@/lib/review';
import MarketplaceStripe from './marketplace-stripe';
import MarketplaceSamples,{sampleUrl,type UploadedSample} from './marketplace-samples';

type ToolOffer={id:string;mode:'customer_connects'|'included'|'not_offered';credits:number;markupPercent:number};
type Listing={name:string;studioName:string;category:string;input:string;output:string;servicePriceCents:number;pricePeriod:'per_run'|'per_month';sampleIds:string[];sampleReleaseConsent:boolean;tools:ToolOffer[]};
type Price={creditsPerClip:number;centsPerCredit:number;currency:string;model:string;durationSeconds:number;sourceUrl:string;checkedAt:string;validUntil:string};
type Context={ok:true;contractVersion:string;agent:{id:string;versionId:string;name:string};bindingDigest:string;canSubmit:boolean;
 publication?:{shared:boolean;status:'private'|'submitted'|'public_not_submitted'};
 tools:{id:string;name:string;required:boolean;provider:string|null;canInclude:boolean;canCustomerConnect:boolean;origin:string;accessMode:string}[];
 samples:((ReviewArtifact&{date:string;kind?:'run'})|UploadedSample)[];uploads?:UploadedSample[];engines:string[];defaults:Listing;runwayPrice:Price;
 draft:{id:string;revision:number;state:string;version_id:string;payload:{listing:Listing;bindingDigest:string};created_at:string}|null;
 submission:{id:string;revision:number;state:string;version_id:string;created_at:string}|null;
 submissionReview?:{status:string;decision?:string|null};
 review?:{status:string;id?:string;submissionId?:string;decision?:string|null;visibility?:string;hiddenReason?:string|null}};
const money=(cents:number)=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(cents/100);
const field='mt-2 w-full rounded-md border border-[var(--border-control)] bg-ink-900 p-3 text-ui text-ink-100';
const errors:Record<string,string>={listing_changed:'Your agent changed. Reload the saved draft to use its current setup.',listing_revision_changed:'This draft was saved elsewhere. Reload the saved draft before editing.',tested_publication_required:'Test and publish this version’s training before submitting.',sample_release_required:'Choose a sample and confirm you can show it.',tool_price_needs_refresh:'The tool rate needs a fresh check before this offer can be saved.',marketplace_submission_unavailable:'The listing could not be loaded or saved. Try again.',invalid_listing:'Check the listing fields and tool limits.',invalid_tool_price:'Use 60–10,000 whole API credits and 0–20% markup.'};

export default function MarketplaceSubmission({slug,versionId}:{slug:string;versionId:string|null}){
 const [context,setContext]=useState<Context|null>(null),[listing,setListing]=useState<Listing|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[note,setNote]=useState(''),[revision,setRevision]=useState(0),[moreSamples,setMoreSamples]=useState(false),[submittedRevision,setSubmittedRevision]=useState<number|null>(null);
 const [dirty,setDirty]=useState(false);
 const [savedPriceRevision,setSavedPriceRevision]=useState<string|null>(null);
 const [samplePreview,setSamplePreview]=useState<{id:string;scope:string}|null>(null),[previewError,setPreviewError]=useState(false);
 const previewScope=`${slug}:${versionId}`,previewSample=samplePreview?.scope===previewScope?context?.samples.find(sample=>sample.kind==='uploaded'&&sample.id===samplePreview.id):undefined;
 const scope=useRef(0);const [uploadBusy,setUploadBusy]=useState(false),[confirmSubmit,setConfirmSubmit]=useState(false),[confirmUnlist,setConfirmUnlist]=useState(false);
 useEffect(()=>{void load();return()=>{scope.current++;};},[slug,versionId]);
 async function load(){
  const captured=++scope.current;setBusy(true);setError('');setNote('');setContext(null);setListing(null);setUploadBusy(false);setDirty(false);setSavedPriceRevision(null);setRevision(0);setSubmittedRevision(null);setMoreSamples(false);setSamplePreview(null);setPreviewError(false);
  try{const response=await fetch(`/api/agent-training/marketplace-submission?slug=${encodeURIComponent(slug)}`,{cache:'no-store'});const c=await response.json();
   if(captured!==scope.current)return;
   if(!response.ok||c.ok!==true||c.contractVersion!=='marketplace-submission.v1'||!c.agent?.versionId||(versionId&&c.agent.versionId!==versionId))throw Error(c.reason||'listing_changed');
   setContext(c);setRevision(c.draft?.revision||0);setSubmittedRevision(c.submission?.revision||null);
   const same=c.draft?.version_id===c.agent.versionId;
   const prior=same?c.draft.payload.listing:null;
   setSavedPriceRevision(same?c.draft.id:null);
   setListing(prior?{...prior,sampleReleaseConsent:false,sampleIds:prior.sampleIds.filter((id:string)=>c.samples.some((s:{id:string})=>s.id===id)),
    tools:c.defaults.tools.map((t:ToolOffer)=>{const saved=prior.tools.find((p:ToolOffer)=>p.id===t.id),tool=c.tools.find((x:{id:string})=>x.id===t.id);return saved?{id:saved.id,mode:saved.mode==='customer_connects'&&tool.canCustomerConnect===false?'not_offered':saved.mode,credits:saved.credits||60,markupPercent:saved.markupPercent||0}:t;})}:c.defaults);
   if(same&&c.draft.payload.bindingDigest!==c.bindingDigest)setNote('Your agent’s setup changed. Review this draft before saving it again.');
   else if(same&&c.draft.state==='submitted')setNote('Your agent is public and your listing is submitted for review.');
  }catch(e){if(captured===scope.current)setError(errors[(e as Error).message]||errors.marketplace_submission_unavailable);}
  finally{if(captured===scope.current)setBusy(false);}
 }
 async function refreshSamples(addedId?:string){
  const captured=scope.current;
  const response=await fetch(`/api/agent-training/marketplace-submission?slug=${encodeURIComponent(slug)}`,{cache:'no-store'}),c=await response.json();
  if(captured!==scope.current)return;
  if(!response.ok||c.ok!==true||c.contractVersion!=='marketplace-submission.v1'||c.agent?.versionId!==context?.agent.versionId)throw Error('listing_changed');
  // Refresh custody/binding only. Never replace unsaved service text or pricing.
  setContext(c);setDirty(true);setListing(l=>{if(!l)return l;const ids=l.sampleIds.filter(id=>c.samples.some((x:{id:string})=>x.id===id));if(addedId&&!ids.includes(addedId)&&ids.length<3)ids.push(addedId);return {...l,sampleIds:ids,sampleReleaseConsent:false};});
 }
 function moveSample(id:string,direction:-1|1){if(!listing)return;const ids=[...listing.sampleIds],index=ids.indexOf(id),next=index+direction;if(index<0||next<0||next>=ids.length)return;[ids[index],ids[next]]=[ids[next],ids[index]];change('sampleIds',ids);}
 function change<K extends keyof Listing>(key:K,value:Listing[K]){setNote('');setDirty(true);setListing(l=>l?{...l,[key]:value,...(key==='sampleIds'?{sampleReleaseConsent:false}:{})}:l);}
 function toolChange(id:string,patch:Partial<ToolOffer>){if(listing)change('tools',listing.tools.map(t=>t.id===id?{...t,...patch}:t));}
 async function save(action:'save'|'submit'){
  if(!context||!listing||uploadBusy)return;const captured=scope.current;setBusy(true);setError('');setNote('');
  try{const response=await fetch(`/api/agent-training/marketplace-submission?slug=${encodeURIComponent(slug)}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,expectedRevision:revision,bindingDigest:context.bindingDigest,listing,...(action==='submit'?{makeListed:true}:{})})});const result=await response.json();
   if(captured!==scope.current)return;
   if(result.publication==='public_not_submitted')setContext(c=>c?{...c,publication:{shared:true,status:'public_not_submitted'}}:c);
   if(!response.ok||result.ok!==true||!result.submission||result.submission.revision!==revision+1)throw Error(result.reason||'marketplace_submission_unavailable');
   setDirty(false);setSavedPriceRevision(result.submission.id??null);setRevision(result.submission.revision);if(action==='submit'){setSubmittedRevision(result.submission.revision);setContext({...context,publication:{shared:true,status:'submitted'},submission:{...result.submission},submissionReview:{status:'ready',decision:null}});}setNote(action==='submit'?'Your agent is public and your listing is submitted for review.':'Draft saved.');
  }catch(e){if(captured===scope.current)setError(errors[(e as Error).message]||errors.marketplace_submission_unavailable);}
  finally{if(captured===scope.current){setBusy(false);setConfirmSubmit(false);}}
 }
 async function retract(){
  if(!context)return;const captured=scope.current;setBusy(true);setError('');
  const reviewed=context.review?.id&&context.review.submissionId&&context.review.decision==='approved';
  try{const r=await fetch(`/api/agent-training/marketplace-submission?slug=${encodeURIComponent(slug)}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'retract',makePrivate:true,...(reviewed?{submissionId:context.review!.submissionId,expectedReviewId:context.review!.id}:{expectedVersionId:context.agent.versionId})})});const v=await r.json();
   if(captured!==scope.current)return;
   if(!r.ok||!v.ok){if(v.publication==='listing_retracted_agent_still_public')setNote('The listing is hidden, but the agent is still public. Retry Take down to finish.');throw Error();}
   setContext({...context,publication:{shared:false,status:'private'},review:context.review?{...context.review,decision:'owner_retracted',visibility:'hidden'}:undefined});setNote('Your agent and samples are no longer listed. Existing customer setups and completed work are kept; work already running is not cancelled.');
  }catch{if(captured===scope.current)setError('Could not confirm taking down the agent. Reload to check its current status, then retry.');}finally{if(captured===scope.current){setBusy(false);setConfirmUnlist(false);}}
 }
 async function polish(){
  if(!context)return;const captured=scope.current;setBusy(true);setError('');
  try{const response=await fetch(`/api/agent-training/marketplace-submission?slug=${encodeURIComponent(slug)}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'suggest',bindingDigest:context.bindingDigest})});const result=await response.json();
   if(captured!==scope.current)return;if(!response.ok||result.ok!==true||result.bindingDigest!==context.bindingDigest)throw Error(result.reason||'listing_suggestion_unavailable');
   setDirty(true);setListing(l=>l?{...l,...result.copy}:l);setNote('AI suggested the wording. Review it before saving.');
  }catch{if(captured===scope.current)setError('AI suggestions are unavailable right now. Your draft is unchanged; you can keep editing.');}
  finally{if(captured===scope.current)setBusy(false);}
 }
 return <div className="listing-layout">
  <section aria-label="Marketplace listing form" className="min-w-0 space-y-6">
   {busy&&!context&&<p role="status">Preparing your draft…</p>}
   {error&&<div role="alert" className="mb-4 space-y-3 text-secondary text-ink-200"><p>{error}</p>{context&&<p className="text-secondary text-ink-400">Reloading replaces unsaved edits with the saved draft.</p>}<button type="button" className="btn-outline" disabled={busy} onClick={()=>void load()}>{context?'Reload saved draft':'Try again'}</button></div>}
   {note&&<p role="status" className="mb-4 text-reading text-state-ok">{note}</p>}
   {context?.publication?.status==='public_not_submitted'&&<aside role="status" className="card text-secondary"><strong>Public, not yet submitted for review</strong><p className="mt-2 text-ink-400">Your agent is available by link. Review this listing and submit when ready.</p></aside>}
   {context&&listing&&<fieldset disabled={busy} className="space-y-6">
    {submittedRevision!==null&&<aside className="rounded-xl border border-ink-700 p-4 text-secondary text-ink-300">Revision {submittedRevision} {context.review?.submissionId===context.submission?.id&&context.review?.decision==='approved'?(context.review.visibility==='visible'?'is approved for the beta marketplace':context.review.visibility==='hidden'?'is approved but currently hidden':'is approved; current visibility is unavailable'):['rejected','revoked','owner_retracted'].includes(context.submissionReview?.decision||'')?'is kept off the marketplace':'is submitted for review'}.{revision>submittedRevision?' Later edits are drafts until you submit again.':''}{context.review?.status==='unavailable'?' Review status is temporarily unavailable.':''}</aside>}
    {context.review?.decision==='approved'&&context.review.submissionId!==context.submission?.id&&<p className="text-reading text-ink-300">Your earlier approved listing {context.review.visibility==='visible'?'remains visible':context.review.visibility==='hidden'?'is currently hidden':'has unavailable visibility'}.</p>}
    {context.review?.visibility==='hidden'&&<p className="text-reading text-state-needs">{context.review.hiddenReason==='agent_not_shared'?'This agent is private. Use the agent’s sharing settings before offering it to customers.':context.review.hiddenReason==='agent_or_sample_changed'?'The published agent or selected sample changed. Test and submit its current version for review.':'This listing is not currently available in the beta marketplace.'}</p>}
    {(context.publication?.shared||context.review?.decision==='approved')&&<button type="button" className="text-ui text-ink-400 underline" onClick={()=>setConfirmUnlist(true)}>Take down listing</button>}
    <p className="text-secondary text-ink-500">Drafted from your agent’s setup. Edit anything below.</p>
    <section className="card space-y-4"><ListingHeading number={1} done={!!(listing.name&&listing.studioName&&listing.category&&listing.input&&listing.output)}>What you’re offering</ListingHeading>
     <div className="flex items-center gap-2"><button type="button" className="btn-secondary" onClick={()=>void polish()}>✦ Write it for me</button><TrainingInfo label="About AI listing suggestions">Uses the saved service name, description, input labels and tool names with Tukido’s existing Claude service. It receives no training examples or keys, and changes only draft wording.</TrainingInfo></div>
     <div className="grid gap-4 sm:grid-cols-2">{([['name','Service name'],['studioName','Studio name'],['category','Category']] as const).map(([key,label])=><label key={key} className="text-ui text-ink-300">{label}<input className={field} maxLength={key==='name'?120:key==='studioName'?100:80} value={listing[key]} onChange={e=>change(key,e.target.value)}/></label>)}</div>
     {([['input','Customer provides'],['output','Customer receives']] as const).map(([key,label])=><label key={key} className="block text-ui text-ink-300">{label}<textarea className={field} rows={2} maxLength={600} value={listing[key]} onChange={e=>change(key,e.target.value)}/></label>)}

    </section>
    <section className="card space-y-4"><ListingHeading number={2} done={listing.sampleIds.length>0&&listing.sampleReleaseConsent}>Samples</ListingHeading>
     <p className="text-reading text-ink-400">Choose up to three examples. The first is your cover.</p>
     <MarketplaceSamples key={`${slug}:${context.agent.versionId}`} slug={slug} versionId={context.agent.versionId} uploads={context.uploads||[]} onChanged={refreshSamples} onBusy={setUploadBusy}/>
     {context.samples.length>0&&<div className="grid gap-3 sm:grid-cols-3">{[...context.samples].sort((a,b)=>{const ai=listing.sampleIds.indexOf(a.id),bi=listing.sampleIds.indexOf(b.id);return (ai<0?99:ai)-(bi<0?99:bi);}).filter((s,index)=>moreSamples||index<6||listing.sampleIds.includes(s.id)).map(sample=>{
      const selected=listing.sampleIds.indexOf(sample.id),uploaded=sample.kind==='uploaded';
      return <article key={sample.id} className="overflow-hidden rounded-xl border border-ink-700 p-3">
       {uploaded?<button type="button" className="block w-full" onClick={()=>{setPreviewError(false);setSamplePreview({id:sample.id,scope:previewScope});}} aria-label={`Preview ${sample.name}`}><img src={sampleUrl(sample.id)} alt={sample.name} className="aspect-video w-full rounded-lg object-cover"/></button>:<RunImage artifact={sample}/>}
       <label className="mt-3 flex items-start gap-2 text-ui"><input type="checkbox" checked={selected>=0} disabled={busy||uploadBusy||selected<0&&listing.sampleIds.length>=3} onChange={e=>change('sampleIds',e.target.checked?[...listing.sampleIds,sample.id]:listing.sampleIds.filter(id=>id!==sample.id))}/><span className="min-w-0 truncate" title={uploaded?sample.name:sample.relativePath.split('/').pop()}>{uploaded?sample.name:sample.relativePath.split('/').pop()}</span></label>
       <p className="mt-2 text-secondary text-ink-400">{uploaded?'Trainer-provided example':'Result from your agent'}{selected===0?' · Cover':''}</p>
       {selected>=0&&<div className="mt-3 flex gap-3 text-secondary"><button type="button" disabled={selected===0||uploadBusy} onClick={()=>moveSample(sample.id,-1)} aria-label={`Move ${uploaded?sample.name:'result'} earlier`}>← Earlier</button><button type="button" disabled={selected===listing.sampleIds.length-1||uploadBusy} onClick={()=>moveSample(sample.id,1)} aria-label={`Move ${uploaded?sample.name:'result'} later`}>Later →</button></div>}
      </article>;
     })}</div>}
     {context.samples.length>6&&<button type="button" className="text-ui text-ink-400 underline" onClick={()=>setMoreSamples(!moreSamples)}>{moreSamples?'Show fewer outputs':'Choose from more outputs'}</button>}
     <label className="flex items-start gap-3 text-ui text-ink-400"><input type="checkbox" className="mt-1" checked={listing.sampleReleaseConsent} onChange={e=>change('sampleReleaseConsent',e.target.checked)}/>I can show these selected examples when this listing is approved.</label>
     <p className="text-reading text-ink-500">Uploads stay private until approval. Unlisting hides them; removing an upload deletes its stored copy. Uploaded examples do not count as agent test proof.</p>
    </section>
    <section className="card space-y-4"><ListingHeading number={3} done={Number.isSafeInteger(listing.servicePriceCents)&&listing.servicePriceCents>=0}>Your price</ListingHeading>
     <div className="grid gap-4 sm:grid-cols-2"><label className="text-ui">Service price (USD)<input type="number" aria-label="Service price (USD)" min="0" max="10000" step="0.01" className={field} value={listing.servicePriceCents/100} onChange={e=>change('servicePriceCents',Math.round(Number(e.target.value)*100))}/></label><label className="text-ui">Charge per<select className={field} value={listing.pricePeriod} onChange={e=>change('pricePeriod',e.target.value as Listing['pricePeriod'])}><option value="per_run">Run</option><option value="per_month">Month</option></select></label></div>
     {listing.pricePeriod==='per_run'&&listing.servicePriceCents>0&&<p className="text-secondary">For approved creator rentals, each buyer confirms this price before running. The creator earns it on verified delivery.</p>}
     <MarketplaceStripe key={slug} slug={slug} submissionId={savedPriceRevision} cents={listing.servicePriceCents}
      period={listing.pricePeriod} dirty={dirty}/>
    </section>
    <section className="card space-y-4"><ListingHeading number={4} done={listing.tools.every(t=>t.mode!=='included'||estimateTool(t,context.runwayPrice).valid)}>Tools for your customers</ListingHeading>{context.tools.map(tool=>{
     const offer=listing.tools.find(t=>t.id===tool.id)!;const price=context.runwayPrice;
     const {cost,markup,valid}=estimateTool(offer,price);
     return <article key={tool.id} className="space-y-4 rounded-xl border border-ink-700 p-4"><header className="flex items-center gap-2"><h4 className="font-medium">{tool.name}</h4><span className="text-secondary text-ink-500">{tool.required?'Required':'Optional'}</span>{tool.origin==='funded_pilot_reference'&&<span className="text-secondary text-ink-500">Previously tested funded operation</span>}<TrainingInfo label={`About ${tool.name} funding`}>Included tool offers are reviewed separately. Saving or submitting does not grant your account, create a spending allowance or charge anyone. Credentials stay in the existing vault.</TrainingInfo></header>
      {<select aria-label={`${tool.name} access`} className={field} value={offer.mode} onChange={e=>toolChange(tool.id,{mode:e.target.value as ToolOffer['mode']})}>{tool.canCustomerConnect!==false&&<option value="customer_connects">Customer connects their account</option>}{tool.canCustomerConnect===false&&<option value="not_offered">Do not include this tool</option>}{tool.canInclude&&<option value="included">Include this tool for customers</option>}</select>}
      {offer.mode==='included'&&<><p className="text-secondary text-state-needs">Funding setup required before customers can use this offer.</p>{<div className="grid gap-4 sm:grid-cols-2"><label className="text-ui">API credits allowed per run<input type="number" aria-label={`${tool.name} credits per run`} min="60" max="10000" step="1" className={field} value={offer.credits} onChange={e=>toolChange(tool.id,{credits:Number(e.target.value)})}/></label><label className="text-ui">Your tool markup (0–20%)<input type="number" aria-label={`${tool.name} markup percent`} min="0" max="20" step="1" className={field} value={offer.markupPercent} onChange={e=>toolChange(tool.id,{markupPercent:Number(e.target.value)})}/></label></div>}
       <dl className="space-y-2 text-secondary"><div className="flex justify-between"><dt>Estimated provider cost ceiling</dt><dd>{valid?money(cost):'Unavailable'}</dd></div><div className="flex justify-between"><dt>Your tool markup</dt><dd>{valid?money(markup):'—'}</dd></div><div className="flex justify-between border-t border-ink-700 pt-3 font-medium"><dt>Maximum customer tool charge / run</dt><dd>{valid?money(cost+markup):'Unavailable'}</dd></div></dl>
       <details className="text-secondary leading-6 text-ink-500"><summary className="cursor-pointer">Rate details</summary><p className="text-reading">{price.model} · {price.durationSeconds}-second clips · {price.creditsPerClip} API credits each. This cap covers at most {valid?Math.floor(offer.credits/price.creditsPerClip):'—'} clips, subject to a separate allowance. These are API wallet credits, not web subscription credits.</p><p className="text-reading"><a className="underline" href={price.sourceUrl} target="_blank" rel="noreferrer">Official USD rate</a> checked {new Date(price.checkedAt).toLocaleDateString(undefined,{timeZone:'UTC'})}; valid until {new Date(price.validUntil).toLocaleDateString(undefined,{timeZone:'UTC'})} UTC. Markup rounds up to a cent. Tax is not included. Checkout and settlement are not enabled.</p></details>
      </>}
     </article>;
    })}{context.tools.length===0&&<p className="text-reading text-ink-400">No external account tools declared for this version.</p>}</section>
    <section className="card space-y-4"><ListingHeading number={5} done={context.canSubmit&&listing.sampleReleaseConsent&&listing.sampleIds.length>0}>Test and submit</ListingHeading>
    {context.canSubmit&&<p className="text-reading text-ink-400">This version is ready to submit. Review your preview and selected examples first.</p>}
    {!context.canSubmit&&<div className="space-y-3"><p className="text-reading text-state-needs">Test and publish this version before submitting. Choose which lessons to include, or publish just the agent definition.</p><Link className="btn-outline" href={`/training/${encodeURIComponent(slug)}#public-version`}>Review the public version in Coach</Link></div>}

    </section>
    <div className="listing-save-bar" aria-label="Listing actions"><div className="listing-save-inner"><p role="status">{busy?'Saving…':dirty?'Unsaved changes':context.submission?.revision===revision?'Submitted for review':context.draft||note==='Draft saved.'?'Draft saved':'Not saved yet'}</p><div className="flex flex-wrap gap-3"><a href="#listing-preview" className="btn-outline">Preview listing</a><button type="button" className="btn-secondary" disabled={busy||uploadBusy} onClick={()=>void save('save')}>Save draft</button><button type="button" className="btn-primary" disabled={busy||uploadBusy||!context.canSubmit||!listing.sampleReleaseConsent||listing.sampleIds.length===0} onClick={()=>setConfirmSubmit(true)}>{busy?'Saving…':'Submit for review'}</button></div></div></div>
   </fieldset>}
  </section>
  <aside id="listing-preview" tabIndex={-1} className="listing-preview card">
   <p className="text-secondary text-ink-400">Listing preview</p>
   {context&&listing&&(()=>{const cover=context.samples.find(s=>s.id===listing.sampleIds[0]);return cover?.kind==='uploaded'?<><img src={sampleUrl(cover.id)} alt="Listing cover" className="mt-4 aspect-video w-full rounded-lg object-cover"/><p className="mt-2 text-secondary text-ink-500">Trainer-provided example</p></>:cover?<RunImage artifact={cover}/>:<div className="mt-4 flex aspect-video items-center justify-center rounded-lg bg-ink-900 text-secondary text-ink-500">Choose your cover</div>;})()}
   <h2 className="mt-3 text-2xl font-display">{listing?.name||'Your trained agent'}</h2>
   {listing&&<><p className="mt-2 text-reading text-ink-400">{listing.studioName} · {listing.category}</p>
    <dl className="mt-6 space-y-5 text-secondary"><div><dt className="text-secondary text-ink-400">Customer provides</dt><dd className="mt-1">{listing.input}</dd></div><div><dt className="text-secondary text-ink-400">Customer receives</dt><dd className="mt-1">{listing.output}</dd></div><div><dt className="text-secondary text-ink-400">Planned price</dt><dd className="mt-1 text-lg">{money(listing.servicePriceCents)} {listing.pricePeriod==='per_run'?'per run':'per month'}</dd></div></dl>
    <ul className="mt-5 space-y-3 text-secondary">{context?.tools.map(tool=>{
     const offer=listing.tools.find(item=>item.id===tool.id);if(!offer)return null;
     const quote=estimateTool(offer,context.runwayPrice);
     return <li key={tool.id}><span className="block font-medium">{tool.name}</span><span className="text-secondary text-ink-400">{offer.mode==='included'?(quote.valid?`Proposed inclusion · up to ${money(quote.cost+quote.markup)} per run (estimate)`:'Proposed inclusion · price unavailable'):offer.mode==='not_offered'?'Not included in this offer':'Customer connects their account'}</span></li>;
    })}</ul>
    <p className="mt-6 border-t border-ink-700 pt-4 text-reading text-ink-400">Saving a draft keeps it private. Submit makes the agent public and sends this listing for review. Billing and tool funding are not enabled.</p>
   </>}
  </aside>
 {previewSample?.kind==='uploaded'&&<Modal open onClose={()=>setSamplePreview(null)} title="Example preview">{/^video\//.test(previewSample.mediaType)?<video controls preload="metadata" className="w-full rounded-lg" src={sampleUrl(previewSample.id,'preview')} onError={()=>setPreviewError(true)}/>:<img className="max-h-[70vh] w-full object-contain" src={sampleUrl(previewSample.id,'preview')} alt={previewSample.name} onError={()=>setPreviewError(true)}/>}<p className="mt-3 text-secondary text-ink-400">{previewSample.name}</p>{previewError&&<p role="alert" className="mt-3 text-reading text-state-needs">This preview couldn’t load. Close it and try again.</p>}</Modal>}
 <Modal open={confirmSubmit} onClose={()=>{if(!busy)setConfirmSubmit(false);}} title="Make public and submit?"><p className="text-reading text-ink-300">Your agent’s published definition becomes public now. Your listing text and selected examples will appear in the marketplace after approval. Your runs, private training and settings stay private.</p><div className="mt-5 flex flex-wrap gap-3"><button type="button" disabled={busy} className="btn-primary" onClick={()=>void save('submit')}>{busy?'Submitting…':'Make public & submit'}</button><button type="button" disabled={busy} className="btn-outline" onClick={()=>setConfirmSubmit(false)}>Cancel</button></div></Modal>
 <Modal open={confirmUnlist} onClose={()=>{if(!busy)setConfirmUnlist(false);}} title="Take down this listing?"><p className="text-reading text-ink-300">Make this agent private and hide its public page, listing and samples. Stored uploads are kept. Existing customers keep their saved setup and completed work. Work already running is not cancelled.</p><div className="mt-5 flex gap-3"><button type="button" disabled={busy} className="btn-primary" onClick={()=>void retract()}>Take down</button><button type="button" disabled={busy} className="btn-outline" onClick={()=>setConfirmUnlist(false)}>Cancel</button></div></Modal>
 </div>;
}

/** The training workspace stays light; draft reads begin only on the listing page. */
export function MarketplaceSubmissionEntry({slug,versionId,reviewPublicVersion}:{slug:string;versionId?:string|null;reviewPublicVersion?:ReactNode}) {
 return <section id="public-version" aria-label="Marketplace submission" className="card flex scroll-mt-28 flex-wrap items-center justify-between gap-5">
  <div><h2 className="text-lg font-medium">Make your agent public</h2><p className="mt-2 text-reading text-ink-400">Choose which lessons to include and test the version before publishing. Your runs stay private. A paid listing is optional.</p></div>
  <div className="flex flex-wrap items-center gap-3">{reviewPublicVersion}<Link className={reviewPublicVersion?'btn-outline':'btn-primary'} href={`/training/${encodeURIComponent(slug)}/listing${versionId?`?versionId=${encodeURIComponent(versionId)}`:''}`}>Prepare marketplace listing</Link></div>
 </section>;
}

function estimateTool(offer:ToolOffer,price:Price) {
 const cost=offer.credits*price.centsPerCredit,markup=Math.ceil(cost*offer.markupPercent/100);
 const valid=Date.now()<Date.parse(price.validUntil)&&Number.isSafeInteger(offer.credits)&&offer.credits>=60&&offer.credits<=10000&&Number.isInteger(offer.markupPercent)&&offer.markupPercent>=0&&offer.markupPercent<=20;
 return {cost,markup,valid};
}

function ListingHeading({number,done,children}:{number:number;done:boolean;children:React.ReactNode}){return <h2 className="text-xl font-display"><span className={`listing-step-number ${done?'complete':''}`} aria-label={done?`Step ${number} complete`:`Step ${number}`}>{done?'✓':number}</span>{children}</h2>;}
