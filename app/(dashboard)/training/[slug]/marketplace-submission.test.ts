import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {render,type Rendered} from '../../../../lib/test/render.ts';
const V='12000000-0000-4000-8000-000000000001';
function fixture(){return {ok:true,contractVersion:'marketplace-submission.v1',agent:{id:'family',versionId:V,name:'Studio'},bindingDigest:'b'.repeat(64),canSubmit:true,
 tools:[{id:'runway',name:'Runway',required:false,provider:'runway',canInclude:true,accessMode:'api'}],engines:['codex'],
 samples:[{id:'sample',runId:'run',sha256:'a'.repeat(64),relativePath:'video.mp4',role:'final_output',status:'validated',sizeBytes:100,mtime:null,validatedAt:'2026-11-13',date:'2026-11-13'}],
 defaults:{name:'Video studio',studioName:'My studio',category:'Video production',input:'Raw video',output:'Finished video',servicePriceCents:5000,pricePeriod:'per_run',sampleIds:[],sampleReleaseConsent:false,tools:[{id:'runway',mode:'customer_connects',credits:60,markupPercent:0}]},
 draft:null,runwayPrice:{creditsPerClip:60,centsPerCredit:1,currency:'USD',model:'gen4.5',durationSeconds:5,sourceUrl:'https://docs.dev.runwayml.com/guides/pricing/',checkedAt:'2026-11-13',validUntil:'2099-11-20'}};}
async function setup(t:any,options:{canSubmit?:boolean;postFailure?:boolean}={}){
 const calls:any[]=[];const c=fixture();if(options.canSubmit!==undefined)c.canSubmit=options.canSubmit;
 const props={slug:'studio',versionId:V};
 const r=await render('../training/[slug]/marketplace-submission.tsx',props,{fetch:(async(url:string,init:any={})=>{
  calls.push({url,init});if(init.method==='POST')return {ok:!options.postFailure,json:async()=>options.postFailure?{ok:false,reason:'listing_revision_changed'}:JSON.parse(init.body).action==='suggest'?{ok:true,bindingDigest:c.bindingDigest,copy:{name:'AI video wording',category:'Video',input:'Your raw video',output:'A finished edit'}}:{ok:true,submission:{revision:JSON.parse(init.body).expectedRevision+1,state:'submitted'}}};
  return {ok:true,json:async()=>c};
 }) as typeof fetch});t.after(()=>r.cleanup());return {r,calls,props};
}
async function input(r:Rendered,el:HTMLInputElement|HTMLSelectElement,value:string){
 await r.act(()=>{const proto=el.tagName==='SELECT'?r.window.HTMLSelectElement.prototype:r.window.HTMLInputElement.prototype;
 Object.getOwnPropertyDescriptor(proto,'value')!.set!.call(el,value);el.dispatchEvent(new r.window.Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));});
}
test('the listing page pre-fills a private draft without writes',async t=>{
 const {r,calls}=await setup(t);
 assert.equal(calls.length,1);assert.equal((r.document.querySelector('input') as HTMLInputElement).value,'Video studio');
 assert.equal((r.getByText('Submit for review') as HTMLButtonElement).disabled,true);assert.equal(calls.some(c=>c.init.method==='POST'),false);
});
test('included tool calculator shows 100 credits plus 20 percent as 1.20, separately from service price',async t=>{
 const {r,calls}=await setup(t);
 await input(r,r.document.querySelector('[aria-label="Runway access"]') as HTMLSelectElement,'included');
 await input(r,r.document.querySelector('[aria-label="Runway credits per run"]') as HTMLInputElement,'100');await input(r,r.document.querySelector('[aria-label="Runway markup percent"]') as HTMLInputElement,'20');
 assert.match(r.text(),/\$1\.20/);assert.match(r.text(),/Funding setup required/);await r.click(r.getByText('Preview listing'));assert.match(r.text(),/\$50\.00/);assert.match(r.text(),/\$1\.20 per run/);
 assert.equal(calls.some(c=>c.init.method==='POST'),false);
});
test('sample consent and explicit confirmation gate one version-pinned listing action',async t=>{
 const {r,calls}=await setup(t);
 const checks=Array.from(r.document.querySelectorAll('input[type="checkbox"]'));await r.click(checks[0]);await r.click(checks.at(-1)!);
 await r.click(r.getByText('Submit for review'));assert.equal(calls.some(c=>c.init.method==='POST'),false);await r.click(r.getByText('Make public & submit'));const posts=calls.filter(c=>c.init.method==='POST');assert.equal(posts.length,1);
 const b=JSON.parse(posts[0].init.body);assert.equal(b.action,'submit');assert.equal(b.expectedRevision,0);assert.equal(b.bindingDigest,'b'.repeat(64));assert.equal(b.listing.sampleReleaseConsent,true);
 assert.equal(b.makeListed,true);assert.match(r.text(),/agent is public and your listing is submitted/);assert.equal(calls.some(c=>/publication|sponsored|generate|credential/.test(c.url)),false);
});
test('an untested version can save a draft but cannot submit',async t=>{
 const {r,calls}=await setup(t,{canSubmit:false});assert.match(r.text(),/Test and publish this version/);
 assert.equal(r.getByText('Review the public version in Coach').getAttribute('href'),'/training/studio#public-version');
 await r.click(r.getByText('Save draft'));assert.equal(JSON.parse(calls.find(c=>c.init.method==='POST').init.body).action,'save');
});
test('conflict retains edits and switching versions closes the prior offer',async t=>{
 const {r,props}=await setup(t,{postFailure:true});
 await r.click(r.getByText('Save draft'));assert.match(r.text(),/saved elsewhere/);assert.equal((r.document.querySelector('input') as HTMLInputElement).value,'Video studio');
 await r.rerender({...props,versionId:'12000000-0000-4000-8000-000000000002'});assert.equal(r.document.querySelector('[role="dialog"]'),null);
});
test('AI suggests editable wording without saving, changing price or granting a tool',async t=>{
 const {r,calls}=await setup(t);await r.click(r.getByText('✦ Write it for me'));
 assert.equal((r.document.querySelector('input') as HTMLInputElement).value,'AI video wording');assert.equal((r.document.querySelector('[aria-label="Service price (USD)"]') as HTMLInputElement).value,'50');
 assert.equal((r.document.querySelector('[aria-label="Runway access"]') as HTMLSelectElement).value,'customer_connects');
 assert.deepEqual(calls.filter(c=>c.init.method==='POST').map(c=>JSON.parse(c.init.body)),[{action:'suggest',bindingDigest:'b'.repeat(64)}]);
 assert.match(r.text(),/Review it before saving/);
});
test('invalid tool prices stay unavailable in both editor and preview',async t=>{
 const {r}=await setup(t);await input(r,r.document.querySelector('[aria-label="Runway access"]') as HTMLSelectElement,'included');
 const number=r.document.querySelector('[aria-label="Runway credits per run"]') as HTMLInputElement;await input(r,number,'0');assert.match(r.text(),/Unavailable/);
 await r.click(r.getByText('Preview listing'));assert.match(r.text(),/price unavailable/);assert.doesNotMatch(r.text(),/\$0\.00 per run|NaN/);
});

test('actual published producer exposes historical funding separately and requires renewed sample consent',async t=>{
 const actual=JSON.parse(readFileSync(new URL('../../../../lib/__fixtures__/marketplace-submission-producer.v1.json',import.meta.url),'utf8')).context;
 const calls:any[]=[];const saved={...actual.defaults,sampleIds:[actual.samples[0].id],sampleReleaseConsent:true};
 actual.draft={id:'draft',revision:2,state:'draft',version_id:actual.agent.versionId,payload:{listing:saved,bindingDigest:actual.bindingDigest}};
 actual.submission={id:'submitted',revision:1,state:'submitted',version_id:actual.agent.versionId};
 const r=await render('../training/[slug]/marketplace-submission.tsx',{slug:'fixture',versionId:actual.agent.versionId},{fetch:(async(url:string,init:any={})=>{calls.push({url,init});return {ok:true,json:async()=>actual};}) as typeof fetch});t.after(()=>r.cleanup());
 assert.match(r.text(),/Revision 1 is submitted/);assert.match(r.text(),/Later edits are drafts/);
 const funded=actual.tools.find((t:any)=>t.origin==='funded_pilot_reference');const select=r.document.querySelector(`[aria-label="${funded.name} access"]`) as HTMLSelectElement;
 assert.equal(select.value,'not_offered');assert.equal(Array.from(select.options).some(o=>o.value==='customer_connects'),false);
 const consent=Array.from(r.document.querySelectorAll('input[type="checkbox"]')).at(-1) as HTMLInputElement;assert.equal(consent.checked,false);
 assert.equal((r.getByText('Submit for review') as HTMLButtonElement).disabled,true);await r.click(consent);assert.equal(consent.checked,true);
 const sample=r.document.querySelector('input[type="checkbox"]')!;await r.click(sample);assert.equal(consent.checked,false);
 assert.equal(calls.some(c=>c.init.method==='POST'),false);
});

test('listing metadata works in the web app without a local recording bridge or version prop',async t=>{
 const c=fixture();const r=await render('../training/[slug]/marketplace-submission.tsx',{slug:'studio',versionId:null},{fetch:(async()=>({ok:true,json:async()=>c})) as typeof fetch});t.after(()=>r.cleanup());
 assert.equal((r.document.querySelector('input') as HTMLInputElement).value,'Video studio');
});

test('owner takes down an approved listing through the single retract-and-private action',async()=>{
 const c:any=fixture();c.submission={id:'submission',revision:5};c.submissionReview={status:'ready',decision:'approved'};c.review={status:'ready',id:'review',submissionId:'submission',decision:'approved',visibility:'visible'};
 const calls:any[]=[];const r=await render('../training/[slug]/marketplace-submission.tsx',{slug:'studio',versionId:V},{fetch:(async(url:string,init:any={})=>{calls.push({url,init});return {ok:true,json:async()=>init.method==='POST'?{ok:true,reviewId:'retracted',decision:'owner_retracted'}:c};}) as typeof fetch});
 try{assert.match(r.text(),/approved for the beta marketplace/);await r.click(r.getByText('Take down listing'));await r.click(r.getByText('Take down'));
  const posts=calls.filter(x=>x.init.method==='POST');assert.equal(posts.length,1);assert.deepEqual(JSON.parse(posts[0].init.body),{action:'retract',makePrivate:true,submissionId:'submission',expectedReviewId:'review'});assert.match(r.text(),/agent and samples are no longer listed/);assert.equal(calls.some(x=>/publication|generate|training-changes/.test(x.url)),false);
 }finally{r.cleanup();}
});

for(const [visibility,hiddenReason,message] of [
 ['hidden','agent_or_sample_changed','published agent or selected sample changed'],
 ['hidden','agent_not_shared','This agent is private'],
 [null,null,'current visibility is unavailable'],
])test(`owner sees current ${visibility||'unavailable'} listing state instead of an unconditional approval`,async t=>{
 const c:any=fixture();c.submission={id:'submission',revision:5};c.submissionReview={status:'ready',decision:'approved'};
 c.review={status:'ready',id:'review',submissionId:'submission',decision:'approved',visibility,hiddenReason};
 const r=await render('../training/[slug]/marketplace-submission.tsx',{slug:'studio',versionId:V},{fetch:(async()=>({ok:true,json:async()=>c})) as typeof fetch});t.after(()=>r.cleanup());
 assert.match(r.text(),new RegExp(message));assert.doesNotMatch(r.text(),/is approved for the beta marketplace/);
});

test('owner may remove an earlier approved listing while a newer proposal is rejected',async t=>{
 const c:any=fixture();c.submission={id:'new',revision:6};c.submissionReview={status:'ready',decision:'rejected'};
 c.review={status:'ready',id:'approval',submissionId:'old',decision:'approved',visibility:'visible'};const posts:any[]=[];
 const r=await render('../training/[slug]/marketplace-submission.tsx',{slug:'studio',versionId:V},{fetch:(async(url:string,init:any={})=>{if(init.method==='POST')posts.push(JSON.parse(init.body));return {ok:true,json:async()=>init.method==='POST'?{ok:true,reviewId:'retraction',decision:'owner_retracted'}:c};}) as typeof fetch});t.after(()=>r.cleanup());
 assert.match(r.text(),/Revision 6 is kept off/);assert.match(r.text(),/earlier approved listing remains visible/);
 await r.click(r.getByText('Take down listing'));await r.click(r.getByText('Take down'));assert.equal(posts[0].submissionId,'old');assert.equal(posts[0].expectedReviewId,'approval');
});

test('the Coach entry opens the listing page without loading private draft data',async t=>{
 const calls:string[]=[];
 const r=await render('../training/[slug]/marketplace-submission.tsx',{slug:'studio'},{exportName:'MarketplaceSubmissionEntry',fetch:(async(url:string)=>{calls.push(url);throw Error('entry must not load');}) as typeof fetch});t.after(()=>r.cleanup());
 const link=r.getByText('Prepare marketplace listing');
 assert.equal(link.tagName,'A');assert.equal(link.getAttribute('href'),'/training/studio/listing');
 assert.deepEqual(calls,[]);assert.equal(r.document.querySelector('[role="dialog"]'),null);
});

test('an unreadable initial draft has an explicit read-only retry',async t=>{
 let attempts=0;const posts:any[]=[];
 const r=await render('../training/[slug]/marketplace-submission.tsx',{slug:'studio',versionId:V},{fetch:(async(_url:string,init:any={})=>{if(init.method==='POST')posts.push(init);attempts++;return attempts===1?{ok:false,json:async()=>({reason:'marketplace_submission_unavailable'})}:{ok:true,json:async()=>fixture()};}) as typeof fetch});t.after(()=>r.cleanup());
 assert.ok(r.getByText('Try again'));assert.equal(r.document.querySelector('fieldset'),null);
 await r.click(r.getByText('Try again'));assert.equal(attempts,2);assert.equal(posts.length,0);
 assert.equal((r.document.querySelector('input') as HTMLInputElement).value,'Video studio');
});
test('the Coach entry preserves the trainer’s expected version in its link',async t=>{
 const r=await render('../training/[slug]/marketplace-submission.tsx',{slug:'studio',versionId:V},{exportName:'MarketplaceSubmissionEntry'});t.after(()=>r.cleanup());
 assert.equal(r.getByText('Prepare marketplace listing').getAttribute('href'),`/training/studio/listing?versionId=${V}`);
});

test('uploaded examples are explicitly labelled and cover order is the exact saved sample order',async t=>{
 const c:any=fixture();c.tools=[];c.defaults.tools=[];c.samples=[1,2].map(n=>({id:`sample-${n}`,kind:'uploaded',name:`Example ${n}.mp4`,mediaType:'video/mp4',provenance:'trainer_uploaded',sha256:'a'.repeat(64),posterSha256:'b'.repeat(64),date:'2026-11-21'}));
 const posts:any[]=[];const r=await render('../training/[slug]/marketplace-submission.tsx',{slug:'studio',versionId:V},{fetch:(async(_url:string,init:any={})=>{if(init.method==='POST')posts.push(JSON.parse(init.body));return {ok:true,json:async()=>init.method==='POST'?{ok:true,submission:{revision:1}}:c};}) as typeof fetch});t.after(()=>r.cleanup());
 assert.match(r.text(),/Uploaded examples do not count as agent test proof/);assert.match(r.text(),/Trainer-provided example/);
 const checks=r.document.querySelectorAll('input[type="checkbox"]');await r.click(checks[0]);await r.click(checks[1]);
 const earlier=r.document.querySelector('[aria-label="Move Example 2.mp4 earlier"]')!;await r.click(earlier);
 assert.match(r.document.querySelector('#listing-preview img')!.getAttribute('src')!,/id=sample-2/);
 await r.click(r.getByText('Save draft'));assert.deepEqual(posts[0].listing.sampleIds,['sample-2','sample-1']);
 assert.equal(posts[0].listing.sampleReleaseConsent,false);
});

test('removing an uploaded sample refreshes custody without discarding unsaved service edits',async t=>{
 const c:any=fixture();const id='12000000-0000-4000-8000-000000000099';c.uploads=[{id,name:'Example.mp4',kind:'uploaded',state:'ready'}];c.samples=[{...c.uploads[0],sha256:'a'.repeat(64),posterSha256:'b'.repeat(64)}];c.defaults.sampleIds=[id];
 let removed=false;const posts:any[]=[];const r=await render('../training/[slug]/marketplace-submission.tsx',{slug:'studio',versionId:V},{fetch:(async(url:string,init:any={})=>{if(init.method==='POST'){posts.push({url,body:JSON.parse(init.body)});if(url.includes('action=remove')){removed=true;return {ok:true,json:async()=>({ok:true})};}return {ok:true,json:async()=>({ok:true,submission:{revision:1}})};}return {ok:true,json:async()=>removed?{...c,samples:[],uploads:[],bindingDigest:'c'.repeat(64)}:c};}) as typeof fetch});t.after(()=>r.cleanup());
 r.window.confirm=()=>true;await input(r,r.document.querySelector('input') as HTMLInputElement,'My unsaved service');await r.click(r.getByText('Remove stored upload'));assert.equal(posts.length,0);await r.click(r.getByText('Delete stored copy'));
 assert.equal((r.document.querySelector('input') as HTMLInputElement).value,'My unsaved service');assert.equal(r.document.querySelector('#listing-preview img'),null);
 await r.click(r.getByText('Save draft'));const saved=posts.find(x=>x.body.action==='save').body;assert.equal(saved.bindingDigest,'c'.repeat(64));assert.equal(saved.listing.name,'My unsaved service');assert.deepEqual(saved.listing.sampleIds,[]);assert.equal(saved.listing.sampleReleaseConsent,false);
});

test('private uploaded previews stay inside the signed-in page and close on scope changes',async()=>{
 for(const mediaType of ['video/mp4','image/png']){
  const calls:any[]=[],c=fixture();
  const sample={id:'12000000-0000-4000-8000-000000000090',kind:'uploaded',name:'Owned example',mediaType,provenance:'trainer_uploaded',state:'ready'};
  c.samples=[sample as any];
  const props={slug:'studio',versionId:V};
  const r=await render('../training/[slug]/marketplace-submission.tsx',props,{fetch:(async(url:string,init:any={})=>{calls.push({url,init});return {ok:true,json:async()=>c};}) as typeof fetch});
  try{
   const preview=r.document.querySelector('button[aria-label="Preview Owned example"]')!;
   assert.ok(preview);assert.equal(r.document.querySelector('a[target="_blank"]'),null);
   await r.click(preview);const dialog=r.document.querySelector('[role="dialog"]')!;
   const media=dialog.querySelector(mediaType.startsWith('video/')?'video':'img')!;
   assert.equal(media.getAttribute('src'),`/api/agent-training/marketplace-samples?id=${sample.id}&variant=preview`);
   assert.equal(dialog.querySelector('video')?.hasAttribute('autoplay')||false,false);
   await r.act(()=>media.dispatchEvent(new r.window.Event('error')));assert.match(dialog.textContent||'',/preview couldn’t load/);
   await r.click(dialog.querySelector('button[aria-label="Close"]')!);assert.equal(r.document.querySelector('[role="dialog"]'),null);
   await r.click(preview);await r.rerender({...props,slug:'different-owner-agent'});assert.equal(r.document.querySelector('[role="dialog"]'),null);
   assert.equal(calls.some(call=>call.init.method==='POST'),false,'preview never saves or publishes');
  }finally{r.cleanup();}
 }
});
