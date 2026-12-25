import test from 'node:test';import assert from 'node:assert/strict';import {webcrypto} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {render} from '../../../../lib/test/render.ts';
const U=(n:number)=>`80000000-0000-4000-8000-${String(n).padStart(12,'0')}`,H='a'.repeat(64);
const c={id:U(1),shareDigest:H,createdAt:'2026-11-21T18:00:00Z',canSuggest:true,teaching:null};
const guidance={judgment:'Explain the visual relationship.',appliesWhen:'Applies when related scenes change.',instruction:'Unfold the transition smoothly with narration.'};
const proposal={ok:true,contractVersion:'customer-contribution-draft.v2',id:c.id,shareDigest:H,status:'suggested',guidance,scopeSuggestion:{property:'motion_rhythm',relation:'rejected'}};
const props={slug:'video-craft',ownerId:U(9),sessionId:U(10) as string|null,versionId:U(3),disabled:false,onStart:async()=>{},onSaved:()=>{},onOwnExample:()=>{}};
const response=(value:any)=>({ok:true,json:async()=>value});
const list=()=>response({ok:true,contractVersion:'customer-training-inbox.v2',items:[c]});

test('review automatically drafts general guidance without reading or displaying any customer material',async()=>{
 const actions:any[]=[],saved:string[]=[];
 const r=await render('../training/[slug]/customer-training-inbox.tsx',{...props,onSaved:()=>saved.push('review')},{fetch:(async(_url:any,init:any={})=>{
  if(!init.method)return list();const body=JSON.parse(init.body);actions.push(body);
  return response(body.action==='draft'?proposal:{ok:true,contractVersion:'customer-contribution-teaching.v1',recordId:U(20),recordDigest:H});
 }) as typeof fetch});Object.defineProperty(r.window,'crypto',{value:webcrypto});
 try{
  assert.equal(actions.length,0);await r.click(r.getByText('Review suggestion →'));assert.deepEqual(actions.map(x=>x.action),['draft']);assert.equal(r.document.querySelector('img'),null);assert.deepEqual(saved,[]);
  await r.click(r.getByText('Review as training'));assert.deepEqual(actions.map(x=>x.action),['draft','prepare']);assert.deepEqual(saved,['review']);
  const prepared=actions[1];assert.equal(prepared.content.instruction,Object.values(guidance).join(' '));assert.equal(prepared.content.contractVersion,'agent-text-teaching.v1');assert.equal(prepared.image,undefined);assert.equal(prepared.ownerId,undefined);
  assert.match(r.text(),/Teaching suggestion saved/);assert.equal(r.queryByText('Review as training'),null);
 }finally{r.cleanup();}
});
test('choosing an owned example dismisses the suggestion without admitting guidance',async()=>{
 const actions:string[]=[],own:string[]=[];
 const r=await render('../training/[slug]/customer-training-inbox.tsx',{...props,onOwnExample:()=>own.push('open')},{fetch:(async(_url:any,init:any={})=>{if(!init.method)return list();const body=JSON.parse(init.body);actions.push(body.action);return response(body.action==='draft'?proposal:{ok:true});}) as typeof fetch});
 try{await r.click(r.getByText('Review suggestion →'));await r.click(r.getByText('Teach with my own example instead'));assert.deepEqual(actions,['draft','dismiss']);assert.deepEqual(own,['open']);}finally{r.cleanup();}
});
test('changing version ignores an old in-flight generalization and releases the new view',async()=>{
 let resolveOld!:(value:any)=>void,drafts=0;
 const r=await render('../training/[slug]/customer-training-inbox.tsx',props,{fetch:(async(_url:any,init:any={})=>{if(!init.method)return list();drafts++;if(drafts===1)return new Promise(resolve=>{resolveOld=resolve;});return response(proposal);}) as typeof fetch});
 try{await r.click(r.getByText('Review suggestion →'));await r.rerender({...props,versionId:U(30)});await r.act(()=>resolveOld(response(proposal)));assert.equal(r.document.querySelector('textarea'),null);await r.click(r.getByText('Review suggestion →'));await r.act(async()=>{await Promise.resolve();});assert.equal(drafts,2);assert.ok(r.document.querySelector('textarea'),r.text());assert.equal((r.document.querySelector('textarea') as HTMLTextAreaElement).value,Object.values(guidance).join(' '));assert.equal(r.document.querySelector('img'),null);}finally{r.cleanup();}
});
test('starting the first session preserves general guidance without retaining customer material',async()=>{
 const actions:any[]=[],starts:string[]=[],saved:string[]=[];
 const p={...props,sessionId:null as string|null,onStart:async()=>{starts.push('start');},onSaved:()=>saved.push('review')};
 const r=await render('../training/[slug]/customer-training-inbox.tsx',p,{fetch:(async(_url:any,init:any={})=>{if(!init.method)return list();const body=JSON.parse(init.body);actions.push(body);return response(body.action==='draft'?proposal:{ok:true,contractVersion:'customer-contribution-teaching.v1',recordId:U(20),recordDigest:H});}) as typeof fetch});Object.defineProperty(r.window,'crypto',{value:webcrypto});
 try{await r.click(r.getByText('Review suggestion →'));const before=(r.document.querySelector('textarea') as HTMLTextAreaElement).value;await r.click(r.getByText('Continue to training'));assert.deepEqual(starts,['start']);await r.rerender({...p,sessionId:U(10)});assert.equal((r.document.querySelector('textarea') as HTMLTextAreaElement).value,before);assert.equal(r.document.querySelector('img'),null);await r.click(r.getByText('Review as training'));assert.deepEqual(actions.map(x=>x.action),['draft','prepare']);assert.equal(actions[1].sessionId,U(10));assert.deepEqual(saved,['review']);}finally{r.cleanup();}
});
test('a source-bearing or legacy inbox response is refused rather than rendered',async()=>{
 for(const contract of ['customer-training-inbox.v1','customer-training-inbox.v2']){
  const r=await render('../training/[slug]/customer-training-inbox.tsx',props,{fetch:(async()=>response({ok:true,contractVersion:contract,items:[{...c,excerpt:'PRIVATE-CUSTOMER-CANARY',image:'data:image/png;base64,private'}]})) as typeof fetch});
  try{assert.match(r.text(),/couldn’t load/);assert.doesNotMatch(r.text(),/PRIVATE-CUSTOMER-CANARY/);assert.equal(r.document.querySelector('img'),null);assert.equal(r.queryByText('Review suggestion →'),null);}finally{r.cleanup();}
 }
});
test('source-bearing model responses are refused and never enable teaching',async()=>{
 const r=await render('../training/[slug]/customer-training-inbox.tsx',props,{fetch:(async(_url:any,init:any={})=>!init.method?list():response({...proposal,image:'PRIVATE-CUSTOMER-CANARY'})) as typeof fetch});
 try{await r.click(r.getByText('Review suggestion →'));assert.match(r.text(),/could not be verified/);assert.doesNotMatch(r.text(),/PRIVATE-CUSTOMER-CANARY/);assert.equal(r.document.querySelector('img'),null);assert.equal(r.queryByText('Review as training'),null);}finally{r.cleanup();}
});

test('a pending cached suggestion explains its status and retry only opens that contribution',async()=>{
 const actions:any[]=[];
 const r=await render('../training/[slug]/customer-training-inbox.tsx',props,{fetch:(async(_url:any,init:any={})=>{if(!init.method)return list();const body=JSON.parse(init.body);actions.push(body);return actions.length===1?{ok:false,json:async()=>({ok:false,reason:'contribution_suggestion_preparing'})}:response(proposal);}) as typeof fetch});
 try{await r.click(r.getByText('Review suggestion →'));assert.match(r.text(),/same saved result/);assert.equal(r.document.querySelector('textarea'),null);const retry=[...r.document.querySelectorAll('button')].find(button=>button.textContent==='Try again')!;assert.ok(retry);await r.click(retry);assert.equal(r.document.querySelector('img'),null);assert.equal((r.document.querySelector('textarea') as HTMLTextAreaElement).value,Object.values(guidance).join(' '));assert.deepEqual(actions,[{action:'draft',id:c.id,shareDigest:H},{action:'draft',id:c.id,shareDigest:H}]);}finally{r.cleanup();}
});

// Actual synthetic PostgreSQL → customerContributions textOnly response.
const sharedText=JSON.parse(readFileSync(new URL('../../../../lib/test/fixtures/customer-text-preview.json',import.meta.url),'utf8'));
const browser={...props,versionId:null,sessionId:null,selectedId:sharedText.id,selectedDigest:sharedText.shareDigest};
test('a browser can inspect the selected general lesson without a local source, editing or teaching',async()=>{
 const requests:any[]=[];
 const r=await render('../training/[slug]/customer-training-inbox.tsx',browser,{fetch:(async(_url:any,init:any)=>{
  requests.push(JSON.parse(init.body));return response(sharedText);
 }) as typeof fetch});
 try{
  assert.deepEqual(requests,[{action:'draft',id:sharedText.id,shareDigest:sharedText.shareDigest,textOnly:true}]);
  assert.ok(r.text().includes(sharedText.guidance.appliesWhen));
  assert.ok(r.text().includes(sharedText.guidance.instruction));
  assert.equal(r.document.querySelector('textarea,button,img,video'),null);
  assert.doesNotMatch(r.text(),/Review as training|Continue to training/);
 }finally{r.cleanup();}
});
test('web review refuses stale or source-bearing text and offers retry without requesting media',async()=>{
 for(const invalid of [{...sharedText,shareDigest:H},{...sharedText,excerpt:'PRIVATE-CANARY'}]){
  const requests:any[]=[];
  const r=await render('../training/[slug]/customer-training-inbox.tsx',browser,{fetch:(async(_url:any,init:any)=>{
   requests.push(JSON.parse(init.body));return response(requests.length===1?invalid:sharedText);
  }) as typeof fetch});
  try{
   assert.match(r.text(),/could not be verified/);
   assert.doesNotMatch(r.text(),/PRIVATE-CANARY/);
   assert.ok(!r.text().includes(sharedText.guidance.instruction));
   await r.click(r.getByText('Check again'));
   assert.ok(r.text().includes(sharedText.guidance.instruction));
   assert.equal(requests.length,2);
   assert.ok(requests.every(body=>body.textOnly&&body.action==='draft'&&body.id===sharedText.id));
  }finally{r.cleanup();}
 }
});

// The fixture is the service response captured from the disposable PostgreSQL
// customer contribution test. It contains only synthetic, consented evidence.
const collective=JSON.parse(readFileSync(new URL('../../../../lib/test/fixtures/shared-lesson-review.json',import.meta.url),'utf8'));
async function showGroups(data:any,version:string|null=U(61)){
 const requests:any[]=[],drafts:any[]=[];
 const ui=await render('../training/[slug]/customer-training-inbox.tsx',{version,onPrepare:(v:any)=>drafts.push(v)},{
  exportName:'SharedLessonReview',
  fetch:(async(_url:any,init:any)=>{
    const body=JSON.parse(init.body);requests.push(body);
    return response(body.action==='lessonGroups'?data:collective.savedChoice);
  }) as typeof fetch,
 });
 const details=ui.document.querySelector('details')!;
 await ui.act(async()=>{details.open=true;await new Promise(resolve=>setTimeout(resolve,20));});
 return {ui,requests,drafts};
}
test('group counts distinguish people, files and whole-edit outcomes and open only the training editor',async()=>{
 const {ui,requests,drafts}=await showGroups(collective.combined);
 try{
  assert.match(ui.text(),/5 contributors · 6 edits · 5 distinct reviewed files/);
  assert.match(ui.text(),/4 accepted · 1 with changes requested · 1 without a decision/);
  assert.match(ui.text(),/Volunteer /);
  await ui.click(ui.getByText('Review as default'));
  assert.deepEqual(requests.map(r=>r.action),['lessonGroups','reviewGroup','lessonGroups']);
  assert.equal(requests[1].snapshot,collective.combined.groups[0].snapshot);
  assert.deepEqual(drafts,[collective.savedChoice.source]);
 }finally{ui.cleanup();}
});
test('a delegated reviewer sees recommendations without contributor controls or publication actions',async()=>{
 const {ui,requests}=await showGroups(collective.assigned,null);
 try{
  assert.deepEqual(requests,[{action:'lessonGroups',version:null}]);
  assert.match(ui.text(),/Recommend as default/);
  assert.doesNotMatch(ui.text(),/Volunteer |Review as default|Allow subject review/);
 }finally{ui.cleanup();}
});
test('refuse a source-bearing response or a trainer projection in delegated review',async()=>{
 const bad=structuredClone(collective.assigned);
 bad.groups[0].customerId='PRIVATE-IDENTITY';
 for(const value of [bad,collective.combined]){
  const {ui}=await showGroups(value,null);
  try{
   assert.match(ui.text(),/could not be verified/);
   assert.doesNotMatch(ui.text(),/PRIVATE-IDENTITY|No shared lessons|Keep the speaker/);
  }finally{ui.cleanup();}
 }
});

test('a voluntary chat lesson becomes an editable method draft without a visual or auto-publication', async()=>{
 // From the customerContributions service in training-continuity-contributions.postgres.test.js.
 const {entry,draft,prepared}={"entry":{"id":"1cbdd7d4-35f3-47a2-9ba3-90d9ebca3298","shareDigest":"80cfd2555f369ac7205f4f7300aeba674998a1ab4d82c417a4075e7951f1e341","createdAt":"2026-12-24T22:50:40.567385-08:00","canSuggest":true,"teaching":null},"draft":{"ok":true,"contractVersion":"customer-contribution-draft.v3","id":"1cbdd7d4-35f3-47a2-9ba3-90d9ebca3298","shareDigest":"80cfd2555f369ac7205f4f7300aeba674998a1ab4d82c417a4075e7951f1e341","status":"suggested","guidance":{"judgment":"A contributor suggested this method in chat.","appliesWhen":"Review when it applies before teaching it.","instruction":"Check currency and totals before grouping rows."},"scopeSuggestion":null},"prepared":{"ok":true,"contractVersion":"customer-contribution-teaching.v1","recordId":"dd5e53d5-2436-4432-adc4-20b20c0863bb","recordDigest":"28433ad8b592ae9f89a579ea7b33b76a04a1f12bf9b6fbda8d6732af90256e05"}};
 const actions:any[]=[],saved:string[]=[];
 const r=await render('../training/[slug]/customer-training-inbox.tsx',{...props,onSaved:()=>saved.push('review')},{fetch:(async(_url:any,init:any={})=>{
  if(!init.method)return response({ok:true,contractVersion:'customer-training-inbox.v2',items:[entry]});
  const body=JSON.parse(init.body);actions.push(body);return response(body.action==='draft'?draft:prepared);
 }) as typeof fetch});Object.defineProperty(r.window,'crypto',{value:webcrypto});
 try{
  await r.click(r.getByText('Review suggestion →'));
  assert.equal(r.document.querySelector('textarea')?.value,draft.guidance.instruction);
  assert.deepEqual(saved,[]);
  await r.click(r.getByText('Review as training'));
  assert.deepEqual(actions.map(x=>x.action),['draft','prepare']);
  assert.equal(actions[1].content.category,'method_preference');
  assert.deepEqual(actions[1].content.properties,[]);
  assert.equal(actions[1].content.instruction,draft.guidance.instruction);
  assert.deepEqual(saved,['review']);
 }finally{r.cleanup();}
});
