import {readFileSync} from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,webcrypto} from 'node:crypto';
import {render} from '../../../lib/test/render.ts';
const U=(n:number)=>`80000000-0000-4000-8000-${String(n).padStart(12,'0')}`,H='a'.repeat(64);
const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=','base64'),image=`data:image/png;base64,${bytes.toString('base64')}`;
const evidence={evidenceId:U(2),sha256:createHash('sha256').update(bytes).digest('hex'),sizeBytes:bytes.length,width:1,height:1,mediaType:'image/png',timeMs:100};
const issue={id:U(3),body:'Show meaningful geography.',anchor:{version:2},sessionId:U(4),runId:U(5),artifactId:U(6),kind:'content',status:'draft',submittedRequestId:null,createdAt:null,reviewerResolution:null};
const contribution={id:U(7),agentFamilyId:U(8),producingVersionId:U(9),shareDigest:H,excerpt:issue.body,evidence,createdAt:new Date().toISOString(),expiresAt:new Date(Date.now()+86400000).toISOString(),storedAt:new Date().toISOString(),withdrawnAt:null,dismissedAt:null,referenceOnly:true};
test('customer reviews exact note and frame before explicit sharing; retries preserve share identity and withdrawal is separate',async()=>{
 const requests:any[]=[],native:any[]=[],preview={ok:true,contractVersion:'customer-feedback-share-context.v1',receipt:{customerId:U(1),issueId:issue.id,excerpt:issue.body,evidence,assistedDraftingAllowed:true,assistedDraftingProvider:'anthropic'},shareDigest:H,image,trainerName:'the trainer',agentName:'Video Studio'};
 let lose=true;
 const r=await render('customer-feedback-sharing.tsx',{issue,ownerId:U(1)},{bridge:{customerContributionEvidenceContractVersion:'1',trainingLocal:async(op:string,args:any)=>{native.push({op,args});return preview;}},fetch:(async(_url:any,init:any)=>{requests.push(init);const body=JSON.parse(init.body);if(body.action==='share'&&lose){lose=false;throw Error('lost');}return {ok:true,json:async()=>({ok:true,contribution:body.action==='withdraw'?{...contribution,withdrawnAt:new Date().toISOString()}:contribution})};}) as typeof fetch});
 // The click handler verifies the frame asynchronously. One timer turn
 // does not guarantee the Web Crypto operation has finished under load.
 let checked: Promise<ArrayBuffer> | undefined;
 Object.defineProperty(r.window,'crypto',{value:{subtle:{
   digest(...args: Parameters<typeof webcrypto.subtle.digest>) {
     checked = webcrypto.subtle.digest(...args);
     return checked;
   },
 }}});
 try{
  await r.click(r.getByText('Suggest an improvement to the trainer'));assert.equal(requests.length,0);assert.equal(native.length,0);
  await r.click(r.getByText('Review what will be shared'));
  assert.ok(checked);
  await r.act(()=>checked);
  assert.equal(native.length,1);assert.equal(requests.length,0);assert.equal(r.document.querySelector('img')?.getAttribute('src'),image);assert.match(r.text(),/Anthropic’s AI to analyze/);assert.match(r.text(),/cannot see your note, screenshot or actual run/);
  await r.click(r.getByText('Suggest general improvements'));assert.equal(requests.length,1);
  await r.click(r.getByText('Suggest general improvements'));assert.equal(requests.length,2);assert.equal(requests[0].headers['Idempotency-Key'],requests[1].headers['Idempotency-Key']);
  const sent=JSON.parse(requests[1].body);assert.equal(sent.consent,true);assert.equal(sent.excerpt,issue.body);assert.equal(sent.image,image);assert.equal(sent.ownerId,undefined);
  assert.match(r.text(),/trainer receives general guidance, not your source material/);await r.click(r.getByText('Withdraw this suggestion'));assert.equal(JSON.parse(requests[2].body).action,'withdraw');
 }finally{r.cleanup();}
});
test('missing Desktop route leaves feedback private and makes zero share requests',async()=>{
 let calls=0;const r=await render('customer-feedback-sharing.tsx',{issue,ownerId:U(1)},{fetch:(async()=>{calls++;throw Error('must not share');}) as typeof fetch});
 try{await r.click(r.getByText('Suggest an improvement to the trainer'));await r.click(r.getByText('Review what will be shared'));assert.match(r.text(),/Update Tukido Desktop/);assert.equal(calls,0);assert.equal(r.queryByText('Suggest general improvements'),null);}finally{r.cleanup();}
});

test('switching annotations while native preview is pending does not leave the new note busy',async()=>{
 let resolveOld!:(value:any)=>void;
 const r=await render('customer-feedback-sharing.tsx',{issue,ownerId:U(1)},{bridge:{customerContributionEvidenceContractVersion:'1',trainingLocal:async()=>new Promise(resolve=>{resolveOld=resolve;})}});
 Object.defineProperty(r.window,'crypto',{value:webcrypto});
 try{
  await r.click(r.getByText('Suggest an improvement to the trainer'));await r.click(r.getByText('Review what will be shared'));
  await r.rerender({issue:{...issue,id:U(30),body:'A different saved note.'},ownerId:U(1)});
  await r.act(()=>resolveOld({ok:false,reason:'customer_feedback_frame_unavailable'}));
  await r.click(r.getByText('Suggest an improvement to the trainer'));assert.equal((r.getByText('Review what will be shared') as HTMLButtonElement).disabled,false);
  assert.equal((r.document.querySelector('textarea') as HTMLTextAreaElement).value,'A different saved note.');assert.equal(r.document.querySelector('img'),null);
 }finally{r.cleanup();}
});

// Exact service replies captured from the real PostgreSQL customer review
// integration test. They contain only fixed template copy and synthetic ids.
const fixture=JSON.parse(readFileSync(new URL('../../../lib/test/fixtures/review-lessons.json',import.meta.url),'utf8'));
const {runId}=fixture.agent;
const reply=(value:unknown)=>({ok:true,json:async()=>value} as Response);
test('Work previews a verified edit privately, sends one explicit consent, then withdraws it',async()=>{
 const requests:Record<string,unknown>[]=[];
 const r=await render('customer-feedback-sharing.tsx',{runId},{exportName:'ReviewLessons',fetch:async(_,init)=>{
   const body=JSON.parse(String(init?.body));requests.push(body);
   return reply(body.action==='lessons'?fixture.agent:body.action==='shareLesson'?fixture.shared:fixture.withdrawn);
 }});
 try {
   assert.match(r.text(),/Keep the speaker visible/);
   assert.equal(requests.length,1);
   await r.click(r.getByText('Contribute to this agent…'));
   assert.match(r.text(),/no payout for sharing/);
   assert.equal(requests.length,1);
   await r.click(r.getByText('Keep private'));
   assert.equal(requests.length,1);
   await r.click(r.getByText('Contribute to this agent…'));
   await r.click(r.getByText('Send for trainer review'));
   assert.deepEqual(requests[1],{action:'shareLesson',runId,digest:fixture.shared.digest,consent:true});
   assert.match(r.text(),/Shared for trainer review/);
   await r.click(r.getByText('Withdraw lesson'));
   await r.click(r.getByText('Confirm withdrawal'));
   assert.deepEqual(requests[2],{action:'withdrawLesson',runId,digest:fixture.shared.digest});
   assert.match(r.text(),/Withdrawn from future use/);
   assert.doesNotMatch(r.text(),/13:10|Private XYZ|[a-f0-9]{64}/);
   assert.equal(r.queryByText('Contribute to this agent…'),null);
 }finally{r.cleanup();}
});
test('a single private lesson invites neither publishing nor building',async()=>{
 const r=await render('customer-feedback-sharing.tsx',{runId},{exportName:'ReviewLessons',fetch:async()=>reply(fixture.single)});
 try{
   assert.match(r.text(),/Private to this result/);
   assert.doesNotMatch(r.text(),/Contribute to this agent|Review (agent|specialist) idea/);
   await r.click(r.getByText('Learn more'));
   assert.match(r.text(),/Individual lessons don’t earn payouts/);
 }finally{r.cleanup();}
});
for(const kind of ['specialist','agent']){
 test('Review the '+kind+' idea, then hand only the approved brief to Build',async()=>{
   const calls:string[]=[];
   const r=await render('../../../lib/test/fixtures/review-lesson-build.tsx',{runId},{fetch:async(url,init)=>{
     if(String(url).includes('customer-contributions')){
       calls.push(JSON.parse(String(init?.body)).action);
       return reply(fixture[kind]);
     }
     if(init?.method==='POST')calls.push('unexpected post');
     return new Response(null,{status:503});
   }});
   try{
     assert.match(r.text(),/earn from paid rentals/);
     await r.click(r.getByText('How sharing works'));
     assert.match(r.text(),/sharing a lesson earns no payment on its own/);
     assert.deepEqual(calls,['lessons']);
     const proceed=r.document.querySelector<HTMLElement>('[role="dialog"] button.btn-primary');
     assert.ok(proceed);
     await r.click(proceed);
     const brief=fixture[kind].build.brief;
     assert.ok(r.document.body.textContent?.includes(brief));
     assert.deepEqual(r.calls.push,[]);
     await r.click(r.getByText('Approve draft and open Build'));
     assert.deepEqual(r.calls.push,['/create']);
     assert.deepEqual(calls,['lessons']);
     (r.window as any).__implexaTestPath='/create';
     await r.rerender({runId});
     assert.ok(r.document.body.textContent?.includes(brief),'Build should display the exact approved idea');
     assert.deepEqual(calls,['lessons']);
   }finally{r.cleanup();}
 });
}
test('a mismatched read or failed acknowledgment cannot claim an empty result or successful sharing',async()=>{
 let calls=0;
 const r=await render('customer-feedback-sharing.tsx',{runId},{exportName:'ReviewLessons',fetch:async()=>{
   calls++;
   if(calls===1)return reply({...fixture.agent,runId:U(98)});
   if(calls===2){
     const invalid=structuredClone(fixture.agent);
     invalid.lessons[0].digest=[invalid.lessons[0].digest];
     return reply(invalid);
   }
   return reply(calls===3?fixture.agent:fixture.withdrawn);
 }});
 try{
   assert.match(r.text(),/couldn’t check/);
   await r.click(r.getByText('Check again'));
   assert.match(r.text(),/couldn’t check/);
   await r.click(r.getByText('Check again'));
   await r.click(r.getByText('Contribute to this agent…'));
   await r.click(r.getByText('Send for trainer review'));
   assert.match(r.text(),/couldn’t confirm/);
   assert.doesNotMatch(r.text(),/Shared for trainer review/);
 }finally{r.cleanup();}
});

test('sharing a lesson alone never adds it to group review, and the contributor can leave separately', async()=>{
 const group=JSON.parse(readFileSync(new URL('../../../lib/test/fixtures/shared-lesson-review.json',import.meta.url),'utf8'));
 const requests:any[]=[];
 const ui=await render('customer-feedback-sharing.tsx',{runId},{exportName:'ReviewLessons',fetch:async(_,init)=>{
  const body=JSON.parse(String(init?.body));requests.push(body);
  if(body.action==='lessons')return reply(fixture.agent);
  if(body.action==='shareLesson')return reply(fixture.shared);
  if(body.action==='participation')return reply(group.consent);
  if(body.action==='setParticipation')return reply(group.off);
  throw Error('Unexpected action');
 }});
 try{
  await ui.click(ui.getByText('Contribute to this agent…'));
  await ui.click(ui.getByText('Send for trainer review'));
  assert.deepEqual(requests.map(x=>x.action),['lessons','shareLesson']);
  const details=ui.getByText('Shared lesson settings').closest('details')!;
  await ui.act(async()=>{details.open=true;await new Promise(resolve=>setTimeout(resolve,20));});
  assert.match(ui.text(),/You offered to review/);
  await ui.click(ui.getByText('Trainer only'));
  assert.deepEqual(requests.at(-1),{action:'setParticipation',runId,digest:fixture.shared.digest,mode:'off',revision:group.consent.revision});
  assert.doesNotMatch(ui.text(),/You offered to review/);
  assert.match(ui.text(),/Withdraw lesson/);
 }finally{ui.cleanup();}
});
