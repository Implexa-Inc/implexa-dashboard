import test from 'node:test';
import assert from 'node:assert/strict';
import {buildSync} from 'esbuild';
import {runInNewContext} from 'node:vm';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {NextResponse} from 'next/server.js';
import {render,type Rendered} from '../../../../lib/test/render.ts';
const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`,VERSION=id(1),SESSION=id(2),SOURCE=id(3),H='a'.repeat(64);
const source={sourceId:SOURCE,localName:'Cambrian demonstration',metadata:{sha256:H,mediaType:'video/mp4',durationMs:324000}};
// The UI failure fixture is produced by the actual BFF handler. Only auth and
// its failed transport are synthetic; the HTTP status/headers/body are unchanged.
async function producedReadFailure(sessionId=SESSION){
 const code=buildSync({entryPoints:[fileURLToPath(new URL('../../../api/agent-training/chat/route.ts',import.meta.url))],bundle:true,platform:'node',format:'cjs',write:false,
  external:['next/server','@/lib/supabase/server'],alias:{'@/lib/trainer-questions':fileURLToPath(new URL('../../../../lib/trainer-questions.ts',import.meta.url))}}).outputFiles[0].text;
 const module={exports:{} as {GET:(request:Request)=>Promise<Response>}};
 runInNewContext(code,{module,exports:module.exports,process:{env:{}},URL,AbortSignal,TextDecoder,Uint8Array,
  console:{info(){},warn(){}},require:(name:string)=>name==='next/server'?{NextResponse}
   :name==='@/lib/supabase/server'?{createClient:()=>({auth:{getSession:async()=>({data:{session:{access_token:'synthetic-session'}}})}})}:assert.fail(name),
  fetch:async()=>{throw Error('Synthetic unavailable transport');}});
 return module.exports.GET(new Request(`https://dashboard.invalid/api/agent-training/chat?sessionId=${sessionId}`));
}
const context=()=>({agent:{id:id(4),name:'Video agent',slug:'video-agent',versionId:VERSION},researchMethodPresent:true,directionScopeContract:'training-direction-scope.v1',creativeDirectionOptions:['Animation-heavy','Cinematic B-roll-heavy','Balanced','No B-rolls'],
 boundMethods:[{stageIndex:2,source:'community',slug:'implexa-inc-reference-research-assessment',contentDigest:H}],
 source:{sourceId:SOURCE,sha256:H},availableActions:['none','analyse_taste','review_method','test_agent']});
const turn=(patch={})=>({turnId:id(5),versionId:VERSION,sourceId:SOURCE,sourceSha256:H,message:'Please review this recording.',createdAt:'2026-10-31T12:00:00Z',
 status:'answered',answer:'The research method is already attached. We can review taste.',action:'analyse_taste',reason:null,...patch});
async function setup(t:any,options:{turns?:any[];offlineOnce?:boolean;wrongContext?:boolean;historical?:boolean;embedded?:boolean;guided?:boolean;active?:boolean}={}){
 const calls:any[]=[],actions:any[]=[];let saved=options.turns||[],posts=0;
 const props={guided:options.guided,embedded:options.embedded,active:options.active,sessionId:SESSION,versionId:VERSION,slug:'video-agent',sources:[source],selectedSourceId:SOURCE,disabled:options.historical===true,
  onSelectSource:()=>{},onAction:async(...args:any[])=>{actions.push(args);}};
 const r=await render('../training/[slug]/training-chat.tsx',props,{fetch:(async(url:string,init:any={})=>{
  calls.push({url,init});let c=context();if(options.wrongContext)c.agent.versionId=id(99);
  if(init.method==='POST'){posts++;const b=JSON.parse(init.body);saved=[turn({turnId:b.turnId,message:b.message})];
   if(options.offlineOnce&&posts===1)throw Error('private upstream text');
   return {ok:true,json:async()=>({ok:true,contractVersion:b.directionScopeContract?'training-chat.v2':'training-chat.v1',canSend:true,turn:saved[0],context:c})};}
  return {ok:true,json:async()=>({ok:true,contractVersion:url.includes('directionScopeContract=')?'training-chat.v2':'training-chat.v1',canSend:!options.historical,turns:saved,totalTurns:saved.length,context:options.historical?null:c})};
 }) as typeof fetch});t.after(()=>r.cleanup());
 return {r,calls,actions,props};
}
async function type(r:Rendered,text:string){
 const e=r.document.querySelector('textarea')!;
 await r.act(()=>{Object.getOwnPropertyDescriptor(r.window.HTMLTextAreaElement.prototype,'value')!.set!.call(e,text);e.dispatchEvent(new r.window.Event('input',{bubbles:true}));});
}
test('a real BFF read refusal offers an explicit GET-only retry without claiming a version mismatch',async t=>{
 const failure=await producedReadFailure();assert.equal(failure.status,503);
 const calls:any[]=[];let finishRetry:(value:Response)=>void=()=>{};
 const retry=new Promise<Response>(resolve=>{finishRetry=resolve;});
 const r=await render('../training/[slug]/training-chat.tsx',{embedded:true,sessionId:SESSION,versionId:VERSION,slug:'video-agent',sources:[],selectedSourceId:null,disabled:false,onSelectSource:()=>{},onAction:async()=>assert.fail('no action')},{
  fetch:(async(url:string,init:any={})=>{calls.push({url,init});return calls.length===1?failure.clone():retry;}) as typeof fetch});
 t.after(()=>r.cleanup());
 assert.match(r.text(),/This conversation couldn’t load/);assert.doesNotMatch(r.text(),/matches the active agent version/);
 assert.equal((r.getByText('Send') as HTMLButtonElement).disabled,true);
 assert.equal(calls.length,1);await r.click(r.getByText('Retry loading conversation'));
 assert.equal(calls.length,2);assert.match(r.text(),/Loading this conversation/);
 assert.equal((r.getByText('Send') as HTMLButtonElement).disabled,true);
 await r.act(async()=>{finishRetry(failure.clone());await new Promise(resolve=>setImmediate(resolve));});
 assert.match(r.text(),/This conversation couldn’t load/);assert.ok(r.getByText('Retry loading conversation'));
 assert.equal(calls.length,2);assert.equal(calls.some(call=>call.init.method==='POST'),false);
});
test('a failed refresh disables an earlier ready composer and preserves unsent wording',async t=>{
 const fixtureRoot=new URL('../../../../lib/test/fixtures/training-owner-context/',import.meta.url),bytes=readFileSync(new URL('chat-ready.json',fixtureRoot));
 const provenance=JSON.parse(readFileSync(new URL('provenance.json',fixtureRoot),'utf8')).chatCapture;
 assert.equal(createHash('sha256').update(bytes).digest('hex'),provenance.fixtureFiles.find((file:any)=>file.file==='chat-ready.json').sha256);
 const ready=JSON.parse(bytes.toString()),sessionId=provenance.sessionId,reads:any[]=[],failure=await producedReadFailure(sessionId);
 assert.equal(ready.status,200);assert.equal(ready.body.canSend,true);
 const r=await render('../training/[slug]/training-chat.tsx',{embedded:true,sessionId,versionId:ready.body.context.agent.versionId,slug:ready.body.context.agent.slug,sources:[],selectedSourceId:null,disabled:false,onSelectSource:()=>{},onAction:async()=>assert.fail('no action')},{
  fetch:(async(url:string,init:any={})=>{reads.push({url,init});return reads.length===1?new Response(JSON.stringify(ready.body),{status:ready.status,headers:ready.headers}):failure.clone();}) as typeof fetch});
 t.after(()=>r.cleanup());await type(r,'Keep this unsent teaching.');
 assert.equal((r.getByText('Send') as HTMLButtonElement).disabled,false);
 await r.click(r.getByText('Refresh saved messages'));
 assert.equal((r.getByText('Send') as HTMLButtonElement).disabled,true);
 assert.equal(r.document.querySelector('textarea')!.value,'Keep this unsent teaching.');
 assert.match(r.text(),/This conversation couldn’t load/);
 await r.click(r.getByText('Retry loading conversation'));
 assert.equal(reads.length,3);assert.equal(reads.some(read=>read.init.method==='POST'),false);
 assert.equal(r.document.querySelector('textarea')!.value,'Keep this unsent teaching.');
});
test('opening chat shows server-bound method and disclosure without calling a provider or existing action',async t=>{
 const {r,calls,actions}=await setup(t);assert.equal(calls.length,0);
 await r.click(r.getByText('Open conversation'));
 assert.match(r.text(),/Reference research assessment is already attached/);assert.match(r.text(),/aaaaaaaaaaaa/);
 assert.match(r.text(),/No recording frames or transcript are sent by this chat/);assert.equal(calls.length,1);assert.equal(actions.length,0);
});
test('the shared Coach tab reads on first open and preserves the exact conversation across visibility changes',async t=>{
 const {r,calls,props}=await setup(t,{embedded:true,active:false,turns:[turn()]});
 assert.equal(calls.length,0);
 await r.rerender({...props,active:true});
 assert.equal(calls.length,1);
 assert.match(r.text(),/Please review this recording/);
 await type(r,'My unsent note');
 await r.rerender(props);
 await r.rerender({...props,active:true});
 assert.equal(calls.length,1);
 assert.equal(r.document.querySelector('textarea')?.value,'My unsent note');
});
test('a normal Send preserves raw wording and only an explicit current action click enters existing flow',async t=>{
 const {r,calls,actions}=await setup(t);await r.click(r.getByText('Open conversation'));await type(r,'  What does my recording teach?  ');
 await r.click(r.getByText('Send'));const posts=calls.filter(c=>c.init.method==='POST');assert.equal(posts.length,1);
 const b=JSON.parse(posts[0].init.body);assert.equal(b.message,'  What does my recording teach?  ');assert.equal(b.sourceId,SOURCE);assert.equal(b.expectedActiveVersionId,VERSION);
 assert.equal(b.consent,true);assert.equal(actions.length,0);
 await r.click(r.getByText('Analyze the recording’s taste'));assert.deepEqual(JSON.parse(JSON.stringify(actions)),[['analyse_taste',{versionId:VERSION,sourceId:SOURCE,sourceSha256:H}]]);
 assert.equal(calls.filter(c=>c.init.method==='POST').length,1);
});
test('reload/refresh restores a saved conversation without POST; stale version actions cannot execute',async t=>{
 const {r,calls,actions,props}=await setup(t,{turns:[turn()]});await r.click(r.getByText('Open conversation'));
 assert.match(r.text(),/Please review this recording/);await r.click(r.getByText('Refresh saved messages'));
 assert.equal(calls.some(c=>c.init.method==='POST'),false);
 await r.rerender({...props,versionId:id(99),disabled:true});
 assert.equal(actions.length,0);assert.equal(calls.some(c=>c.init.method==='POST'),false);
});
test('unconfirmed Send preserves the question and refresh recovers the saved reply without a model retry',async t=>{
 const {r,calls}=await setup(t,{offlineOnce:true});await r.click(r.getByText('Open conversation'));await type(r,'Keep this wording.');await r.click(r.getByText('Send'));
 await r.act(async()=>{await new Promise(resolve=>setImmediate(resolve));});
 assert.match(r.text(),/Refresh saved messages before sending again/);assert.equal(r.document.querySelector('textarea')!.value,'Keep this wording.');
 const refresh=Array.from(r.document.querySelectorAll('button')).find(b=>b.textContent==='Refresh saved messages')!;
 assert.equal(refresh.disabled,false);
 await r.click(refresh);await r.act(async()=>{await new Promise(resolve=>setImmediate(resolve));});assert.match(r.text(),/The research method is already attached/);
 assert.equal(calls.filter(c=>c.init.method==='POST').length,1);assert.doesNotMatch(r.text(),/private upstream text/);
});
test('wrong server context cannot enable Send or a source/version-bound action',async t=>{
 const {r,calls,actions}=await setup(t,{turns:[turn()],wrongContext:true});await r.click(r.getByText('Open conversation'));
 assert.match(r.text(),/This conversation couldn’t load/);assert.equal((r.getByText('Send') as HTMLButtonElement).disabled,true);
 assert.equal(calls.length,1);assert.equal(actions.length,0);
});
test('historical conversation can open and restore messages while Send and actions remain unavailable',async t=>{
 const {r,calls,actions}=await setup(t,{turns:[turn()],historical:true});
 assert.equal((r.getByText('Open conversation') as HTMLButtonElement).disabled,false);
 await r.click(r.getByText('Open conversation'));assert.match(r.text(),/Please review this recording/);
 assert.equal((r.getByText('Send') as HTMLButtonElement).disabled,true);
 assert.equal((r.getByText('Analyze the recording’s taste') as HTMLButtonElement).disabled,true);
 assert.equal(calls.length,1);assert.equal(actions.length,0);
});


test('embedded Training companion restores privately with GET only and stays the same conversation across layout changes',async t=>{
 const {r,calls,actions,props}=await setup(t,{embedded:true,turns:[turn()]});
 assert.equal(r.queryByText('Open conversation'),null);
 assert.match(r.text(),/Please review this recording/);
 assert.equal(r.document.querySelectorAll('textarea').length,1);
 assert.equal(calls.length,1);assert.equal(calls[0].init.method,undefined);
 await type(r,'Keep this unsent feedback while I review the example.');
 await r.rerender({...props,busy:true});
 assert.equal(r.document.querySelector('textarea')!.value,'Keep this unsent feedback while I review the example.');
 assert.equal(calls.length,1);assert.equal(actions.length,0);
});

test('selected feedback is an explicit target, never sent by opening; Send binds target and clears it after save',async t=>{
 const {r,calls,props}=await setup(t,{guided:true,embedded:true});
 const target={kind:'feedback',id:id(40),digest:H},request={key:'first-target',target,prompt:'Please prepare a learning from the selected feedback.'};
 let saved=0;await r.rerender({...props,request,onSaved:()=>saved++});
 assert.equal(calls.filter(c=>c.init.method==='POST').length,0);assert.equal(saved,0);
 assert.match(r.text(),/Nothing is sent until Send/);
 await r.click(r.getByText('Send'));const b=JSON.parse(calls.find(c=>c.init.method==='POST').init.body);
 assert.deepEqual(b.target,target);assert.equal(b.changesContract,'guided-training-changes.v1');assert.equal(saved,1);
 assert.equal(r.queryByText('Cancel'),null);
 await type(r,'Prefer fewer labels.');await r.click(r.getByText('Send'));
 const normal=JSON.parse(calls.filter(c=>c.init.method==='POST').at(-1).init.body);assert.equal(normal.target,null);
});
test('switching selected targets changes idempotency identity and a version switch drops an unsent target',async t=>{
 const {r,calls,props}=await setup(t,{guided:true,embedded:true});
 await r.rerender({...props,request:{key:'target-one',target:{kind:'record',id:id(40),digest:H},prompt:'Prefer quieter emphasis.'}});
 await r.rerender({...props,request:{key:'target-two',target:{kind:'record',id:id(41),digest:H},prompt:'Prefer quieter emphasis.'}});
 await r.click(r.getByText('Send'));assert.equal(JSON.parse(calls.find(c=>c.init.method==='POST').init.body).target.id,id(41));
 await r.rerender({...props,versionId:id(90),disabled:true});assert.equal(r.queryByText('Cancel'),null);
});

test('guided test suggestion reviews the snapshot gate rather than bypassing it through the normal run page',async t=>{
 const {r,calls,actions}=await setup(t,{guided:true,embedded:true,turns:[turn({action:'test_agent'})]});
 const b=r.getByText('Review the private update’s test');assert.equal(b.tagName,'BUTTON');
 await r.click(b);assert.equal(actions[0][0],'test_agent');assert.equal(calls.some(c=>c.init.method==='POST'),false);
 assert.equal(r.document.querySelector('a[href*="/workflows/"]'),null);
});

test('an imported AI creation note is never labelled as trainer speech or an unfinished provider call',async t=>{
 const {r,calls}=await setup(t,{guided:true,embedded:true,turns:[turn({sourceKind:'creation_notes',status:'pending',answer:null,action:'none'})]});
 assert.match(r.text(),/Creation note/);assert.match(r.text(),/No chat reply was requested/);
 assert.doesNotMatch(r.text(),/You:|Reply not yet confirmed/);assert.equal(calls.some(c=>c.init.method==='POST'),false);
});

test('a structural edit is reviewed with the owner message and queues only after confirmation',async t=>{
 const {r,calls}=await setup(t,{guided:true,turns:[turn({message:'Add an optional tool step.',answer:'MODEL-REPLY-NOT-AN-EDIT',action:'none',canProposeEdit:true})]});
 const posts:any[]=[];const base=r.window.fetch;r.window.fetch=(async(url:any,init:any={})=>{if(String(url).includes('/chat-edit?')){posts.push(JSON.parse(init.body));return {ok:true,json:async()=>({ok:true,application:'edit_queued',requestId:id(70)})};}return base(url,init);}) as typeof fetch;
 await r.click(r.getByText('Open conversation'));await r.click(r.getByText('Review agent change →'));
 const dialog=r.document.querySelector('[role="dialog"][aria-label="Review agent change"]')!;assert.ok(dialog);
 assert.equal(dialog.querySelector('textarea')!.value,'Add an optional tool step.');assert.equal(posts.length,0);assert.equal(calls.some(c=>c.init.method==='POST'),false);
 await r.click([...dialog.querySelectorAll('button')].find(b=>b.textContent==='Apply change')!);
 assert.deepEqual(posts,[{turnId:id(5),expectedActiveVersionId:VERSION,note:'Add an optional tool step.'}]);assert.doesNotMatch(JSON.stringify(posts),/MODEL-REPLY/);assert.match(dialog.textContent||'',/Edit request queued/);
});
test('historical edit suggestions cannot open a revision confirmation',async t=>{
 const {r}=await setup(t,{guided:true,historical:true,turns:[turn({action:'none',canProposeEdit:true})]});await r.click(r.getByText('Open conversation'));
 assert.equal(r.queryByText('Review agent change →'),null);assert.equal(r.document.querySelector('[role="dialog"]'),null);
});


test('direction-aware chat pins the request and refuses a legacy response without losing the message',async t=>{
 for(const legacyReply of [false,true]){
  const calls:any[]=[],c={...context(),directionScopeContract:'training-direction-scope.v1'};let saved=0;
  const r=await render('../training/[slug]/training-chat.tsx',{guided:true,embedded:true,sessionId:SESSION,versionId:VERSION,slug:'video-agent',sources:[source],selectedSourceId:SOURCE,disabled:false,onSelectSource:()=>{},onAction:async()=>{},onSaved:()=>saved++},{fetch:(async(url:string,init:any={})=>{
   calls.push({url,init});if(init.method!=='POST')return {ok:true,json:async()=>({ok:true,contractVersion:'training-chat.v2',canSend:true,turns:[],totalTurns:0,context:c})};
   const body=JSON.parse(init.body);return {ok:true,json:async()=>({ok:true,contractVersion:legacyReply?'training-chat.v1':'training-chat.v2',canSend:true,turn:turn({turnId:body.turnId,message:body.message}),context:c})};
  }) as typeof fetch});t.after(()=>r.cleanup());
  await type(r,'Only for Cinematic B-roll-heavy: use relevant imagery.');await r.click(r.getByText('Send'));
  const posts=calls.filter(c=>c.init.method==='POST');assert.equal(posts.length,1);
  assert.equal(JSON.parse(posts[0].init.body).directionScopeContract,'training-direction-scope.v1');
  assert.equal(saved,legacyReply?0:1);
  if(legacyReply){assert.match(r.text(),/training chat response unconfirmed/);assert.match(r.document.querySelector('textarea')!.value,/Only for Cinematic/);}
 }
});


test('a late guided-mode handshake reloads scope and preserves unsent wording without a legacy downgrade',async t=>{
 const calls:any[]=[],c=context();let release:any;
 const scopedReply=new Promise(resolve=>{release=resolve;});
 const legacy={...c};delete (legacy as any).directionScopeContract;delete (legacy as any).creativeDirectionOptions;
 const props={guided:false,embedded:true,sessionId:SESSION,versionId:VERSION,slug:'video-agent',sources:[source],selectedSourceId:SOURCE,disabled:false,onSelectSource:()=>{},onAction:async()=>{}};
 const r=await render('../training/[slug]/training-chat.tsx',props,{fetch:(async(url:string,init:any={})=>{
  calls.push({url,init});
  if(init.method==='POST'){const body=JSON.parse(init.body);return {ok:true,json:async()=>({ok:true,contractVersion:'training-chat.v2',canSend:true,turn:turn({turnId:body.turnId,message:body.message}),context:c})};}
  if(url.includes('directionScopeContract='))return scopedReply;
  return {ok:true,json:async()=>({ok:true,contractVersion:'training-chat.v1',canSend:true,turns:[],context:legacy})};
 }) as typeof fetch});t.after(()=>r.cleanup());
 await type(r,'Only for Cinematic B-roll-heavy: use relevant imagery.');
 await r.rerender({...props,guided:true});
 assert.equal(calls.filter(x=>x.url.includes('directionScopeContract=')).length,1);
 assert.equal((r.getByText('Send') as HTMLButtonElement).disabled,true);
 assert.match(r.document.querySelector('textarea')!.value,/Only for Cinematic/);
 assert.equal(calls.some(x=>x.init.method==='POST'),false);
 await r.act(async()=>{release({ok:true,json:async()=>({ok:true,contractVersion:'training-chat.v2',canSend:true,turns:[],context:c})});await new Promise(resolve=>setImmediate(resolve));});
 await r.click(r.getByText('Send'));
 const posts=calls.filter(x=>x.init.method==='POST');assert.equal(posts.length,1);
 const body=JSON.parse(posts[0].init.body);assert.equal(body.directionScopeContract,'training-direction-scope.v1');
 assert.equal(body.changesContract,'guided-training-changes.v1');assert.match(body.message,/Only for Cinematic/);
});

test('a guided reply with stale context cannot downgrade a subsequent teaching send',async t=>{
 const calls:any[]=[],c=context(),legacy={...context()};
 delete (legacy as any).directionScopeContract;delete (legacy as any).creativeDirectionOptions;
 const r=await render('../training/[slug]/training-chat.tsx',{guided:true,embedded:true,sessionId:SESSION,versionId:VERSION,slug:'video-agent',sources:[source],selectedSourceId:SOURCE,disabled:false,onSelectSource:()=>{},onAction:async()=>{}},{fetch:(async(url:string,init:any={})=>{
  calls.push({url,init});if(init.method!=='POST')return {ok:true,json:async()=>({ok:true,contractVersion:'training-chat.v2',canSend:true,turns:[],context:c})};
  const body=JSON.parse(init.body);return {ok:true,json:async()=>({ok:true,contractVersion:'training-chat.v2',canSend:true,turn:turn({turnId:body.turnId,message:body.message}),context:legacy})};
 }) as typeof fetch});t.after(()=>r.cleanup());
 await type(r,'Only for Cinematic B-roll-heavy: prefer relevant images.');await r.click(r.getByText('Send'));
 assert.equal(calls.filter(x=>x.init.method==='POST').length,1);
 await type(r,'Keep animation secondary in that direction.');await r.click(r.getByText('Send'));
 assert.equal(calls.filter(x=>x.init.method==='POST').length,1);
 assert.match(r.text(),/Refresh saved messages before sending this teaching/);
 assert.equal(r.document.querySelector('textarea')!.value,'Keep animation secondary in that direction.');
});

test('Change it quotes the bound lesson in chat and sends nothing until the trainer submits',async t=>{
 const {r,props,calls}=await setup(t,{guided:true,embedded:true});
 await r.rerender({...props,request:{key:'edit-quote',target:{kind:'record',id:id(40),digest:H},prompt:'Please revise the selected teaching. I would like to change: ',quote:'Keep related ideas visually connected.'}});
 assert.equal(r.document.querySelector('blockquote')?.textContent,'Keep related ideas visually connected.');assert.equal(calls.some(c=>c.init.method==='POST'),false);
 await r.click(r.getByText('Cancel'));assert.equal(r.document.querySelector('blockquote'),null);
});
