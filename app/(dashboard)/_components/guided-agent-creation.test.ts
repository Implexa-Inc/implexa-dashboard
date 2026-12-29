import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {appendReferences,isCreationDraftRead,isSourceResults,visibleCreationMessage} from '../../../lib/agent-creation-brief.ts';
import {render,type Rendered} from '../../../lib/test/render.ts';
const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`,OWNER=id(1),H='a'.repeat(64);
const turn=(n:number,patch:any={})=>({turnId:id(n),message:'Create a presenter video editor.',baseReplyId:null,createdAt:'2026-10-31T12:00:00Z',status:'answered',
 replyId:id(n+100),replyDigest:H,reply:'Prepared; nothing has started.',brief:{name:'Video studio',goal:'Edit presenter footage.',inputs:['One raw video'],outputs:['Playable MP4'],tools:[{name:'Remotion',requirement:'required'}]},
 trainingNotes:['Prefer warm, quiet layouts.'],questions:[],buildIntent:'Edit presenter footage. Deliver MP4.',toolPreferences:['remotion'],tools:[{name:'Remotion',requirement:'required',supported:true}],model:'claude-haiku-5-5',reason:null,...patch});
async function type(r:Rendered,s:string){const e=r.document.querySelector('textarea')!;await r.act(()=>{Object.getOwnPropertyDescriptor(r.window.HTMLTextAreaElement.prototype,'value')!.set!.call(e,s);e.dispatchEvent(new r.window.Event('input',{bubbles:true}));});}
function holdReply(){
 let release!:()=>void;
 const promise=new Promise<void>(resolve=>{release=resolve;});
 return {promise,release};
}
async function setup(t:any,initial:any[]=[],bridge?:Record<string,unknown>|null,chatLayout=false,delays?:{planner?:Promise<void>;draftRecheck?:Promise<void>}){
 let turns=initial;const calls:any[]=[];let draftId='';
 const view=()=>({ok:true,contractVersion:'agent-creation-brief.v1',draftId,turns,totalTurns:turns.length,buildRequestId:null});
 const fakePlanner={
  creationPlannerOptions:async()=>({ok:true,defaultEngine:'codex',engines:[
   {engine:'codex',connected:true,defaultModel:'gpt-6.2-sol'},{engine:'claude',connected:true,defaultModel:null}]}),
  prepareCreationTurn:async(input:any)=>{
   const b=input.turn;
   calls.push({url:'desktop:creation-planner',init:{method:'POST',body:JSON.stringify(b)},planner:input});
   await delays?.planner;
   draftId=b.draftId;
   const prepared=turn(turns.length+2,{turnId:b.turnId,message:b.message,baseReplyId:b.baseReplyId,model:input.engine+':'+(input.model||'default')});
   turns=[...turns.filter(item=>item.turnId!==b.turnId),prepared];
   return view();
  },
 };
 const r=await render('./guided-agent-creation.tsx',{ownerId:OWNER,chatLayout,connected:chatLayout},{bridge:bridge===null?null:{...fakePlanner,...bridge},webCrypto:globalThis.crypto,fetch:(async(url:string,init:any={})=>{
  calls.push({url,init});
  if(url==='/api/agents/plan-preview')return {ok:true,json:async()=>({ok:true,decisionMode:'direct',autoToolPreferences:['ffmpeg'],disclosures:[]})};
  if(url==='/api/agents/create')return {ok:true,json:async()=>({ok:true,request:{id:id(99)}})};
  if(draftId)await delays?.draftRecheck;
  draftId=new URL(url,'https://test.invalid').searchParams.get('draftId')!;
  return {ok:true,json:async()=>view()};
 }) as typeof fetch});t.after(()=>r.cleanup());return {r,calls};
}
test('web Build shows the Desktop handoff beside Send and copies only the unsent text on request',async t=>{
 const {r,calls}=await setup(t,[],null,true);
 const copied:string[]=[];
 Object.defineProperty(r.window.navigator,'clipboard',{value:{writeText:async (text:string)=>{copied.push(text);}}});
 const open=r.document.querySelector('a[href="implexa://create"]');
 assert.ok(open,'Open Desktop should go directly to Build');
 assert.ok(!open.closest('details'),'the handoff must be visible outside History');
 assert.match(r.text(),/Tukido Desktop.*Claude or Codex/);
 assert.equal(r.document.querySelector<HTMLButtonElement>('[aria-label="Send message"]')!.disabled,true);
 assert.ok(!r.queryByText('Copy message'));
 const text='  Private plan\nUse the attached playbook.  ';
 await type(r,text);
 const picker=r.document.querySelector('input[type=file]')!;
 await r.act(()=>{
  Object.defineProperty(picker,'files',{value:[new r.window.File(['Private reference'],'brief.md')]});
  picker.dispatchEvent(new r.window.Event('change',{bubbles:true}));
 });
 assert.match(r.text(),/reattach/i);
 assert.deepEqual(copied,[]);
 await r.click(r.getByText('Copy message'));
 assert.deepEqual(copied,[text]);
 assert.equal(r.document.querySelector('textarea')!.value,text);
 assert.equal(open.getAttribute('href'),'implexa://create');
 assert.equal(calls.some(c=>c.init.method==='POST'),false);
});
for(const study of [true,false])test('public study is a local planning option, enabled='+study,async t=>{
 const {r,calls}=await setup(t,[],undefined,true);
 const control=r.document.querySelector('[aria-label="Research public examples"]')!;
 assert.equal(control.getAttribute('aria-pressed'),'true');
 if(!study)await r.click(control);
 await type(r,'Turn my videos into Reels');
 await r.click(r.document.querySelector('[aria-label="Send message"]')!);
 const [call]=calls.filter(c=>c.url==='desktop:creation-planner');
 assert.equal(call.planner.publicStudy===true,study);
 assert.equal('publicStudy' in call.planner.turn,false);
});
test('Desktop can recheck a disconnected planner and send the retained message once',async t=>{
 let connected=false;
 const {r,calls}=await setup(t,[],{creationPlannerOptions:async()=>({ok:true,engines:[{engine:'codex',connected}]})},true);
 const check=r.getByText('Check connection');
 assert.ok(!check.closest('details'),'connection recovery must be visible outside History');
 assert.ok(!r.document.querySelector('a[href="implexa://create"]'));
 await type(r,'Keep this draft');
 connected=true;
 await r.click(check);
 assert.equal(r.document.querySelector('textarea')!.value,'Keep this draft');
 assert.equal(calls.some(c=>c.init.method==='POST'),false);
 await r.click(r.document.querySelector('[aria-label="Send message"]')!);
 assert.deepEqual(calls.filter(c=>c.url==='desktop:creation-planner').map(c=>c.planner.turn.message),['Keep this draft']);
});
test('two connected engines without a default show a visible choice and keep one model control',async t=>{
 const {r,calls}=await setup(t,[],{creationPlannerOptions:async()=>({ok:true,engines:[
  {engine:'codex',connected:true},{engine:'claude',connected:true},
 ]})},true);
 const select=r.document.querySelector<HTMLSelectElement>('[aria-label="Planning engine"]')!;
 assert.ok(!select.closest('details'),'a required choice must be visible outside History');
 await type(r,'Choose the engine');
 await r.act(()=>{select.value='codex';select.dispatchEvent(new r.window.Event('change',{bubbles:true}));});
 assert.equal(r.document.querySelectorAll('[aria-label="Planning engine"]').length,1);
 assert.equal(r.document.querySelector<HTMLButtonElement>('[aria-label="Send message"]')!.disabled,false);
 assert.equal(calls.some(c=>c.init.method==='POST'),false);
});
test('creation opens with one blank chat, restores saved cards by GET and starts nothing',async t=>{
 const {r,calls}=await setup(t,[turn(2)]);assert.equal(r.document.querySelectorAll('textarea').length,1);assert.equal(r.document.querySelectorAll('input[aria-label="Planning model"]').length,1);
 assert.match(r.text(),/One raw video/);assert.match(r.text(),/Playable MP4/);assert.match(r.text(),/have not been admitted as learnings/);
 assert.equal(calls.length,1);assert.equal(calls[0].init.method,undefined);
 await r.click(r.getByText('Refresh saved draft'));assert.equal(calls.length,2);assert.equal(calls.some(c=>c.init.method==='POST'),false);
});
test('Send preserves words and exact selected base; edits and Undo never build or call another provider',async t=>{
 const {r,calls}=await setup(t,[turn(2)]);await type(r,'  Keep the task, but prefer FFmpeg.  ');await r.click(r.getByText('Send'));
 const posts=calls.filter(c=>c.url==='desktop:creation-planner');assert.equal(posts.length,1);
 const b=JSON.parse(posts[0].init.body);assert.equal(b.message,'  Keep the task, but prefer FFmpeg.  ');assert.equal(b.baseReplyId,id(102));assert.equal(b.consent,true);
 await r.click(r.getByText('Undo last change'));assert.match(r.text(),/Previous saved draft restored/);assert.equal(calls.filter(c=>c.init.method==='POST').length,1);
 assert.equal(calls.some(c=>c.url==='/api/agents/create'),false);
});
test('explicit Build passes only the chosen private-source reference and public intent through the existing gate',async t=>{
 const {r,calls}=await setup(t,[turn(2)]);await r.click(r.getByText('Build this agent'));
 await r.act(async()=>{await new Promise(resolve=>setImmediate(resolve));});
 const creates=calls.filter(c=>c.url==='/api/agents/create');assert.equal(creates.length,1);
 const body=JSON.parse(creates[0].init.body);assert.deepEqual(body.creationDraftBinding,{draftId:new URL(calls[0].url,'https://test.invalid').searchParams.get('draftId'),replyId:id(102),replyDigest:H});
 assert.equal(body.intent,'');assert.deepEqual(body.creationDraftFiles,[]);assert.equal(body.toolPreferences,undefined);assert.doesNotMatch(JSON.stringify(body),/warm, quiet|trainingNotes/);
 assert.match(r.text(),/Connect Claude or Codex in Setup to build it/);assert.equal(r.getByText('Connect Claude or Codex').getAttribute('href'),'/install');
});
test('a pending durable reply prevents duplicate Send and Build, but can still be read',async t=>{
 const {r,calls}=await setup(t,[turn(2),turn(3,{status:'pending',replyId:null,replyDigest:null,reply:null,brief:null,model:null,trainingNotes:[],questions:[],buildIntent:null,tools:[],toolPreferences:[]})]);
 assert.equal(r.queryByText('Build this agent'),null);assert.equal(r.document.querySelector('textarea')!.disabled,true);
 await r.click(r.getByText('Refresh saved draft'));assert.equal(calls.length,2);assert.equal(calls.some(c=>c.init.method==='POST'),false);
});
test('first Send shows the connected planner’s progress until its reply arrives',async t=>{
 const gate=holdReply();
 const {r,calls}=await setup(t,[],undefined,true,{planner:gate.promise});
 await type(r,'Prepare a private QA plan.');
 const send=r.document.querySelector<HTMLButtonElement>('[aria-label="Send message"]')!;
 await r.click(send);
 const progress=r.getByText('Preparing your plan with Codex…');
 assert.equal(progress.getAttribute('role'),'status');
 assert.ok(progress.querySelector('[aria-hidden="true"]'));
 assert.equal(send.disabled,true);
 await r.act(gate.release);
 assert.equal(r.queryByText('Preparing your plan with Codex…'),null);
 assert.match(r.text(),/Plan ready/);
 assert.equal(calls.filter(call=>call.url==='desktop:creation-planner').length,1);
});
test('a saved pending reply can be checked without starting work or resumed on the same turn',async t=>{
 const pending=turn(3,{status:'pending',replyId:null,replyDigest:null,reply:null,brief:null,model:null,trainingNotes:[],questions:[],buildIntent:null,tools:[],toolPreferences:[],planner:{engine:'codex',model:null}});
 const gate=holdReply(),recheck=holdReply();
 const {r,calls}=await setup(t,[pending],undefined,true,{planner:gate.promise,draftRecheck:recheck.promise});
 assert.match(r.text(),/Your message is saved\. There’s no reply yet\./);
 assert.equal(r.queryByText('Preparing your plan with Codex…'),null);
 await r.click(r.getByText('Check for the reply'));
 assert.equal(r.getByText('Checking for the reply…').getAttribute('role'),'status');
 assert.equal(r.queryByText('Preparing your plan with Codex…'),null);
 assert.equal(calls.filter(call=>call.init.method==='POST').length,0);
 await r.act(recheck.release);
 assert.equal(r.queryByText('Checking for the reply…'),null);
 const resume=r.getByText('Resume this reply') as HTMLButtonElement;
 assert.equal(resume.closest('details'),null);
 await r.click(resume);
 assert.equal(resume.disabled,true);
 assert.ok(r.getByText('Preparing your plan with Codex…'));
 const writes=calls.filter(call=>call.init.method==='POST');
 assert.equal(writes.length,1);
 assert.equal(writes[0].planner.phase,'resume');
 assert.equal(writes[0].planner.turn.turnId,pending.turnId);
 await r.act(gate.release);
 assert.equal(r.queryByText('Preparing your plan with Codex…'),null);
 assert.equal(r.queryByText('Resume this reply'),null);
});
test('Undo from a new branch selects its actual base, not the abandoned preceding list item',async t=>{
 const {r,calls}=await setup(t,[turn(2),turn(3,{baseReplyId:id(102),message:'Abandoned branch'}),turn(4,{baseReplyId:id(102),message:'Current branch'})]);
 await r.click(r.getByText('Undo last change'));await type(r,'Revise the restored draft.');await r.click(r.getByText('Send'));
 const post=calls.find(c=>c.url==='desktop:creation-planner');assert.equal(JSON.parse(post.init.body).baseReplyId,id(102));
});


test('a follow-up choice sends one answer and preserves the unsent composer draft',async t=>{
 const q=turn(3,{brief:null,questions:['Which campaign goal should this agent use?'],answerOptions:['Ask at the start of each run','Optimize for app installs'],reply:'The account choices are saved.',buildIntent:null,trainingNotes:[],tools:[],toolPreferences:[]});
 const {r,calls}=await setup(t,[turn(2),q]);
 assert.equal(r.queryByText('Build this agent'),null);
 assert.equal(r.queryByText('Recommend tools'),null);assert.equal(r.getByText('Type manually').previousElementSibling?.textContent,'Optimize for app installs');
 await type(r,'An unsent follow-up.');
 await r.click(r.getByText('Type manually'));
 assert.equal(r.document.activeElement,r.document.querySelector('textarea'));
 assert.equal(calls.some(c=>c.init.method==='POST'),false);
 await r.click(r.getByText('Ask at the start of each run (Recommended)'));
 const posts=calls.filter(c=>c.init.method==='POST');assert.equal(posts.length,1);
 const body=JSON.parse(posts[0].init.body);
 assert.equal(body.message,'Ask at the start of each run');assert.equal(body.baseReplyId,q.replyId);
 assert.equal(r.document.querySelector('textarea')!.value,'An unsent follow-up.');
 assert.equal(calls.some(c=>c.url==='/api/agents/create'),false);
});

test('an unsupported document leaves the typed draft editable and sends nothing',async t=>{
 const {r,calls}=await setup(t);
 assert.equal(r.document.querySelector('input[type=checkbox]'),null);
 await type(r,'Use this example');
 const picker=r.document.querySelector('input[type=file]')!;
 await r.act(()=>{
  Object.defineProperty(picker,'files',{value:[new r.window.File(['example'],'example.pdf')]});
  picker.dispatchEvent(new r.window.Event('change',{bubbles:true}));
 });
 assert.match(r.document.querySelector('[role=alert]')!.textContent!,/paste the relevant text/i);
 assert.equal(r.document.querySelector('textarea')!.value,'Use this example');
 assert.equal(calls.filter(c=>c.init.method==='POST').length,0);
});

test('the plus menu dismisses on Escape and opens the selected picker without sending',async t=>{
 let folderPicks=0;
 const {r,calls}=await setup(t,[],{pickFile:async()=>({canceled:true}),pickDirectory:async()=>{
  folderPicks++;return {ok:true,path:'/example/Footage'};
 }});
 const add=r.document.querySelector<HTMLButtonElement>('[aria-label="Add attachments"]')!;
 const options=r.document.querySelector<HTMLElement>('[aria-label="Attachment options"]')!;
 assert.equal(options.hidden,true);
 await r.click(add);assert.equal(options.hidden,false);
 await r.act(()=>{options.dispatchEvent(new r.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));});
 assert.equal(options.hidden,true);assert.equal(r.document.activeElement,add);
 await r.click(add);await r.click(r.getByText('Attach folder'));
 assert.equal(folderPicks,1);assert.equal(options.hidden,true);
 assert.ok(r.document.querySelector('[aria-label="Remove Footage"]'));
 assert.equal(calls.some(call=>call.init.method==='POST'),false);
});

test('a folder and a playbook use the same attachment menu and send only shareable context',async t=>{
 const {r,calls}=await setup(t,[],{pickDirectory:async()=>({ok:true,path:'/example/private/Footage'})});
 const add=r.document.querySelector('[aria-label="Add attachments"]')!;
 await r.click(add);
 const options=r.document.querySelector('[aria-label="Attachment options"]')!;
 assert.deepEqual(Array.from(options.querySelectorAll('button'),item=>item.textContent?.trim()),['Attach file','Attach folder']);
 await r.click(r.getByText('Attach folder'));
 const picker=r.document.querySelector('input[type=file]')!;
 await r.act(()=>{
  Object.defineProperty(picker,'files',{value:[new r.window.File(['Trim the introduction.'],'playbook.md')]});
  picker.dispatchEvent(new r.window.Event('change',{bubbles:true}));
 });
 await type(r,'Use the attached playbook.');
 await r.click(r.document.querySelector('[aria-label="Send message"]')!);
 for(let tries=0;tries<10&&!calls.some(call=>call.init.method==='POST');tries++){
  await r.act(()=>new Promise(resolve=>setTimeout(resolve,15)));
 }
 const post=calls.find(c=>c.url==='desktop:creation-planner');
 assert.ok(post,r.text());
 const {message}=JSON.parse(post.init.body);
 assert.match(message,/Use the attached playbook\./);
 assert.match(message,/Trim the introduction\./);
 assert.match(message,/names only.*Footage/);
 assert.doesNotMatch(message,/\/example\/private/);
});

const cue=(r:Rendered)=>r.document.querySelector('section[aria-label="Ask Builder Assistant"] [aria-label="Build approval"]');
test('the chat itself says the plan is ready and builds the same selected draft as the cards',async t=>{
 const {r,calls}=await setup(t,[turn(2)]);const box=cue(r)!;assert.ok(box,'the build cue sits inside the chat');
 assert.match(box.textContent||'',/Plan ready/);
 const button=box.querySelector('button')!;assert.equal(button.textContent,'Build this agent');
 assert.equal([...r.document.querySelectorAll('button')].filter(b=>b.textContent==='Build this agent').length,1,'only the chat block owns Build');
 await r.click(button);await r.act(async()=>{await new Promise(resolve=>setImmediate(resolve));});
 const creates=calls.filter(c=>c.url==='/api/agents/create');assert.equal(creates.length,1);
 assert.deepEqual(JSON.parse(creates[0].init.body).creationDraftBinding,{draftId:new URL(calls[0].url,'https://test.invalid').searchParams.get('draftId'),replyId:id(102),replyDigest:H});
 assert.equal(cue(r),null,'the cue leaves once the build is queued');
});
test('the chat cue never claims readiness without a prepared draft, while a reply is pending, or for an older selection',async t=>{
 const none=await setup(t,[turn(2,{brief:null,questions:['Which goal?'],answerOptions:['A','B'],buildIntent:null,trainingNotes:[],tools:[],toolPreferences:[]})]);
 assert.equal(cue(none.r),null);
 const open=await setup(t,[turn(2,{questions:['Which pitch should be scripted?'],answerOptions:['Pitch 1','Pitch 2']})]);
 assert.match(cue(open.r)!.textContent||'',/Answer the open question or build with this plan/);
 const pending=await setup(t,[turn(2),turn(3,{status:'pending',replyId:null,replyDigest:null,reply:null,brief:null,model:null,trainingNotes:[],questions:[],buildIntent:null,tools:[],toolPreferences:[]})]);
 assert.equal(cue(pending.r),null);
 const older=await setup(t,[turn(2),turn(3,{baseReplyId:id(102),message:'Make it shorter'})]);
 assert.match(cue(older.r)!.textContent||'',/Plan ready/);
 await older.r.click(older.r.getByText('Undo last change'));
 assert.match(cue(older.r)!.textContent||'',/This uses the earlier saved draft you selected\./);
});


test('connected default, model overrides and input timing reach the existing builder',async t=>{
 const old=turn(2);
 old.brief.plan={steps:['Pitch five ideas','Draft the script','Draw the character sheet','Render the final MP4'],
  sources:[],checks:['Playable vertical MP4'],reviewAfterStep:1,
  reviewPoints:[{afterStep:2,question:'Approve the script and titles?'},{afterStep:3,question:'Approve the design sheet?'}],
  runInputs:[{key:'target_length',label:'Video length (seconds)',kind:'seconds',collection:'start'},
   {key:'selected_pitch',label:'Choose one pitch',kind:'text',collection:'after_review'}]};
 const {r,calls}=await setup(t,[old]);
 assert.match(r.text(),/Before the run.*Video length/);
 assert.match(r.text(),/During the run.*Choose one pitch.*Approve the script and titles/);
 assert.match(r.text(),/Playable MP4/);
 const engine=r.document.querySelector<HTMLSelectElement>('[aria-label="Planning engine"]')!;
 const model=r.document.querySelector<HTMLInputElement>('[aria-label="Planning model"]')!;
 assert.equal(engine.value,'codex');
 assert.equal(model.placeholder,'Default (gpt-6.2-sol)');
 await r.act(()=>{
  Object.getOwnPropertyDescriptor(r.window.HTMLInputElement.prototype,'value')!.set!.call(model,'gpt-6.2-astra');
  model.dispatchEvent(new r.window.Event('input',{bubbles:true}));
 });
 await type(r,'Also draft the full script for the chosen pitch');
 await r.click(r.getByText('Send'));
 const request=calls.find(call=>call.url==='desktop:creation-planner');
 assert.equal(request.planner.model,'gpt-6.2-astra');
 assert.equal(request.planner.engine,'codex');
 assert.equal(calls.some(call=>call.url==='/api/agents/creation-draft'&&call.init.method==='POST'),false);
});

// Producer capture from Backend reviewSources and read, then Desktop
// generateCreationReply (Codex) and Backend connectedTurn. The local ledger,
// owner and signing identity were disposable. No live services during replay.
const captures=JSON.parse(readFileSync(new URL('../../../test/fixtures/creation-public-sources.json',import.meta.url),'utf8'));
const {review,saved}=captures;
test('review the compiled branches and exact citations before approval',async t=>{
 // Backend connectedTurn readback on PostgreSQL, ephemeral test signing identity.
 const data=JSON.parse(readFileSync(new URL('../../../test/fixtures/builder-guide-decision.json',import.meta.url),'utf8'));
 assert.ok(isCreationDraftRead(data,data.draftId));
 const r=await render('guided-agent-creation.tsx',{ownerId:OWNER},{
  webCrypto:{randomUUID:()=>data.draftId} as Crypto,
  bridge:{creationPlannerOptions:async()=>({ok:true,engines:[{engine:'codex',connected:true,defaultModel:null}]})},
  fetch:async()=>Response.json(data)
 });
 t.after(()=>r.cleanup());
 const first=data.turns[0],repo=first.brief!.publicReferences![1],rule=first.brief!.plan!.decisions![0];
 assert.ok(!visibleCreationMessage(first.message).includes('public references v1'));
 assert.ok(!r.text().includes('public references v1'));
 for(const clause of [rule.appliesWhen!,rule.requires,rule.when,rule.then,rule.otherwise,rule.unknown,'Snapshot line 9','Guide line 56'])
  assert.ok(r.text().includes(clause),clause);
 const cases=first.brief!.plan!.evaluations!;
 assert.equal(cases.length,2);
 assert.ok(r.text().includes('Review 6 test cases · Not run'));
 assert.ok(!r.text().includes('[VALUE]'));
 for(const c of cases){
  for(const result of [c.expected,c.changedExpected,c.missingExpected])assert.ok(r.text().includes(result));
 }
 const wrong=structuredClone(data);
 wrong.turns[0].brief!.plan!.evaluations![0].check=999;
 assert.equal(isCreationDraftRead(wrong,data.draftId),false);
 const ambiguous=structuredClone(data);
 ambiguous.turns[0].brief!.plan!.evaluations![0].changedFact='Unknown.';
 assert.equal(isCreationDraftRead(ambiguous,data.draftId),false);
 const link=r.document.querySelector('a[href*="/blob/"]');
 assert.equal(link?.getAttribute('href'),repo.url.replace('/tree/','/blob/')+'/skills/seo-page/SKILL.md#L56');
 assert.equal(link?.getAttribute('rel'),'noopener noreferrer');
 for(const change of [{path:'../other.md'},{uses:[{step:rule.step,line:0,check:rule.check}]},
  {uses:[{step:rule.step,line:56,check:rule.check+1}]}]){
  const bad=structuredClone(data);
  Object.assign(bad.turns[0].brief!.publicReferences![1].evidence!,change);
  assert.equal(isCreationDraftRead(bad,data.draftId),false);
 }
});
async function sourceView(t:any,results=[review]){
 const searches:any[]=[],turns:any[]=[],unexpected:string[]=[];
 const ids=[saved.draftId,saved.turns[0].turnId,captures.other.draftId];
 const r=await render('guided-agent-creation.tsx',{ownerId:OWNER},{
  webCrypto:{randomUUID:()=>ids.shift()||crypto.randomUUID()} as Crypto,
  bridge:{
   creationPlannerOptions:async()=>({ok:true,engines:[{engine:'codex',connected:true,defaultModel:null}]}),
   prepareCreationTurn:async({turn}:any)=>{turns.push(turn);return saved;},
  },
  fetch:async(url:any,init:any={})=>{
   if(url==='/api/agents/creation-draft?draftId='+saved.draftId&&!init.method)return Response.json(captures.initial);
   if(url==='/api/agents/creation-draft?draftId='+captures.other.draftId&&!init.method)return Response.json(captures.other);
   if(url==='/api/agents/creation-draft'&&init.method==='POST'){
    searches.push(JSON.parse(init.body));
    const result=results.shift();
    if(!result)throw Error('disconnected');
    return Response.json(result);
   }
   unexpected.push(url);
   throw Error('Unexpected request');
  },
 });
 t.after(()=>{r.cleanup();assert.deepEqual(unexpected,[]);});
 const search=async(value:string)=>{
  const field=r.document.querySelector<HTMLInputElement>('#build-public-topic')!;
  await r.act(()=>{
   Object.getOwnPropertyDescriptor(r.window.HTMLInputElement.prototype,'value')!.set!.call(field,value);
   field.dispatchEvent(new r.window.Event('input',{bubbles:true}));
  });
  await r.click(r.document.querySelector('[role="dialog"] button[type="submit"]')!);
 };
 return {r,search,searches,turns};
}
test('source review sends only the approved topic and credits the selected steps without a build',async t=>{
 const {r,search,turns,searches}=await sourceView(t);
 const prompt=visibleCreationMessage(saved.turns[0].message);
 await type(r,prompt);
 await r.click(r.getByText('Find public sources'));
 await search('https://example.invalid/private');
 assert.match(r.text(),/short public topic/);
 assert.deepEqual(searches,[]);
 await search(' SEO ');
 assert.deepEqual(searches,[{action:'sources',draftId:saved.draftId,topic:'seo'}]);
 const boxes=r.document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
 assert.equal(boxes.length,review.items.length);
 for(const box of boxes)assert.equal(box.checked,true);
 await r.click(r.getByText('Add to message'));
 assert.deepEqual(turns,[]);
 assert.equal(r.document.querySelector('textarea')!.value,prompt);
 assert.ok(!r.text().includes(review.items[0].receipt));
 await r.click(r.getByText('Send'));
 assert.equal(turns.length,1);
 assert.equal(turns[0].message,saved.turns[0].message.replace('references v1 ','references v1 guide.'));
 assert.equal(turns[0].turnId,saved.turns[0].turnId);
 assert.equal(turns[0].mode,'playbook');
 assert.ok(!r.text().includes('Tukido public references v1'));
 for(const item of saved.turns[0].brief.publicReferences){
  const link=r.document.querySelector('section[aria-label="Public sources"] a[href="'+item.url+'"]')!;
  assert.equal(link.getAttribute('rel'),'noopener noreferrer');
  assert.ok(link.closest('li')?.textContent?.includes('Step '+item.step));
  assert.ok(link.closest('li')?.textContent?.includes(item.author));
 }
 const build=r.getByText('Approve plan and build') as HTMLButtonElement;
 await r.click(r.getByText('Remove public sources'));
 assert.equal(build.disabled,true);
 await r.click(r.getByText('Discard changes'));
 assert.equal(build.disabled,false);
 await r.click(r.getByText('Remove public sources'));
 await r.click(r.getByText('Send'));
 assert.equal(turns.length,2);
 assert.ok(turns[1].message.endsWith('\n\nTukido public references v1 clear'));
 assert.equal(turns[1].baseReplyId,saved.turns[0].replyId);
 assert.equal(searches.length,1);
});
test('copying a draft drops unsent replacements',async t=>{
 const {r,search,turns}=await sourceView(t,[review,review]);
 await type(r,visibleCreationMessage(saved.turns[0].message));
 for(const index of [0,1]){
  await r.click(r.getByText('Find public sources'));
  await search('seo');
  const boxes=r.document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
  if(index===1)for(const [i,box] of Array.from(boxes).entries())if(i!==index)await r.click(box);
  await r.click(r.getByText('Add to message'));
  if(index===0)await r.click(r.getByText('Send'));
 }
 assert.ok(r.text().includes('Next message · '+review.items[1].name));
 await r.click(r.getByText('Copy to a new draft'));
 assert.ok(!r.queryByText('Discard changes'));
 assert.ok(!r.queryByText('Remove public sources'));
 await r.click(r.document.querySelector('button[aria-label="Send message"]')!);
 assert.equal(turns[1].draftId,captures.other.draftId);
 assert.doesNotMatch(turns[1].message,/Tukido public references/);
});
test('a failed public lookup cannot look like an empty search or send the draft',async t=>{
 const {r,search,turns}=await sourceView(t,[captures.none,captures.incomplete,null]);
 await r.click(r.getByText('Find public sources'));
 await search('seo');
 assert.match(r.text(),/No matching public sources/);
 await search('seo');
 assert.match(r.text(),/GitHub search is unavailable/);
 assert.doesNotMatch(r.text(),/No matching public sources/);
 await search('seo');
 assert.match(r.text(),/Source search is unavailable/);
 assert.doesNotMatch(r.text(),/No matching public sources/);
 assert.deepEqual(turns,[]);
});
test('source cards validate links, stamps and step indices before display',()=>{
 assert.equal(appendReferences('SEO',[review.items[0]]),'SEO\n\nTukido public references v1 '+review.items[0].receipt);
 assert.throws(()=>appendReferences(saved.turns[0].message,null),/reserved/);
 assert.equal(isSourceResults(review),true);
 assert.equal(isCreationDraftRead(saved,saved.draftId),true);
 for(const url of ['https://github.com@other.invalid/page','https://github.com/example?secret=1','javascript:alert(1)']){
  const altered=structuredClone(review);altered.items[0].url=url;
  assert.equal(isSourceResults(altered),false);
 }
 const changed=structuredClone(review);changed.items[1].commit='0'.repeat(40);
 assert.equal(isSourceResults(changed),false);
 const wrongStep=structuredClone(saved);wrongStep.turns[0].brief.publicReferences[0].step=0;
 assert.equal(isCreationDraftRead(wrongStep,saved.draftId),false);
});

// Captured with real discovery receipts, Desktop Codex planning and Backend
// projection using an ephemeral owner and synthetic public QA brief.
const adaptive=JSON.parse(readFileSync(new URL('../../../test/fixtures/adaptive-planning.json',import.meta.url),'utf8'));
async function fromMenu(t:any,expired=false,source=adaptive){
 const {initial,proposal}=source;
 const calls:any[]=[],unexpected:string[]=[];
 const reference='td_AAAABBBBCCCC';
 const r=await render('guided-agent-creation.tsx',{ownerId:OWNER},{
  path:'/create?proposal='+reference,webCrypto:{randomUUID:()=>captures.initial.draftId} as Crypto,
  bridge:{
   creationPlannerOptions:async()=>({ok:true,engines:[{engine:'codex',connected:true,defaultModel:null}]}),
   readAgentProposal:async(input:any)=>{
    assert.equal(input.ownerId,OWNER);assert.equal(input.reference,reference);
    return expired?{ok:false}:{ok:true,privatePlan:proposal};
   },
   prepareCreationTurn:async({turn}:any)=>{calls.push(turn);return adaptive.saved;},
  },
  fetch:async(url:any,init:any={})=>{
   for(const doc of [initial,captures.initial])if(url==='/api/agents/creation-draft?draftId='+doc.draftId&&!init.method)return Response.json(doc);
   unexpected.push(url);throw Error('Unexpected request');
  },
 });
 t.after(()=>{r.cleanup();assert.deepEqual(unexpected,[]);});
 return {r,calls};
}
test('a menu recommendation keeps its pinned sources when steered and requires explicit planning before Build',async t=>{
 const {r,calls}=await fromMenu(t);
 const {proposal,prompt}=adaptive;
 assert.ok(proposal.items.length>5);
 assert.ok(proposal.items.some((v:any)=>v.stars<1000));
 assert.equal(calls.length,0);
 assert.equal(r.document.querySelector('textarea')!.value,proposal.brief);
 assert.ok(!r.text().includes(proposal.items[0].receipt));
 assert.equal(r.document.querySelectorAll('section[aria-label="Private agent recommendation"] a').length,proposal.items.length);
 await r.click(r.getByText('Suggest a change'));
 assert.equal(r.document.activeElement?.tagName,'TEXTAREA');
 await type(r,prompt);
 await r.click(r.getByText(/^Make it$/));
 assert.equal(calls.length,1);
 assert.equal(calls[0].draftId,proposal.draftId);
 assert.equal(calls[0].message,adaptive.saved.turns[0].message.replace('references v1 ','references v1 guide.'));
 assert.equal(visibleCreationMessage(calls[0].message),prompt);
 assert.ok(!r.text().includes(proposal.items[6].receipt));
 assert.ok(isCreationDraftRead(adaptive.saved,proposal.draftId));
});
test('skipping a menu proposal leaves the planner idle and removes the brief',async t=>{
 const {r,calls}=await fromMenu(t);
 await r.click(r.getByText('Skip it'));
 assert.equal(r.document.querySelector('textarea')!.value,'');
 assert.ok(!r.text().includes(adaptive.proposal.items[0].name));
 assert.equal(calls.length,0);
});
test('an unavailable proposal never supplies text or silently enables Make it',async t=>{
 const {r,calls}=await fromMenu(t,true);
 assert.match(r.text(),/recommendation is unavailable/);
 assert.ok(!r.queryByText('Make it'));
 assert.equal(calls.length,0);
});
test('skipping public sources preserves an existing unsent message',async t=>{
 const {r,turns,search}=await sourceView(t);
 const original='Audit the local business listing and prioritize fixes.';
 await type(r,original);
 await r.click(r.getByText('Find public sources'));
 await search('seo');
 await r.click(r.getByText('Skip it'));
 assert.equal(r.document.querySelector('textarea')!.value,original);
 assert.equal(turns.length,0);
 assert.ok(!r.queryByText('Discard changes'));
});
test('Make it uses the exact offered set in one planner message and never calls create',async t=>{
 const {r,turns,search}=await sourceView(t);
 await type(r,visibleCreationMessage(saved.turns[0].message));
 await r.click(r.getByText('Find public sources'));
 await search('seo');
 await r.click(r.getByText(/^Make it$/));
 assert.equal(turns.length,1);
 assert.equal(turns[0].message,saved.turns[0].message.replace('references v1 ','references v1 guide.'));
});

test('two techniques on a single approved action retain separate examples, checks and citations',async t=>{
 // Real connected-turn readback with captured public guides and disposable signing keys.
 const data=JSON.parse(readFileSync(new URL('../../../test/fixtures/builder-marketing-decisions.json',import.meta.url),'utf8'));
 assert.ok(isCreationDraftRead(data,data.draftId));
 const r=await render('guided-agent-creation.tsx',{ownerId:OWNER},{
  webCrypto:{randomUUID:()=>data.draftId} as Crypto,
  bridge:{creationPlannerOptions:async()=>({ok:true,engines:[{engine:'codex',connected:true,defaultModel:null}]})},
  fetch:async()=>Response.json(data)
 });
 t.after(()=>r.cleanup());
 const plan=data.turns[0].brief!.plan!;
 assert.deepEqual(plan.decisions!.map(d=>[d.step,d.check]),[[2,1],[2,2]]);
 for(const d of plan.decisions!)assert.ok(r.text().includes(d.requires));
 for(const e of plan.evaluations!)assert.ok(r.text().includes(e.changedExpected));
 assert.match(r.text(), /Tukido Judge automatically reviews the finished work in a separate session using your connected subscription/);
 assert.match(r.text(), /The agent fixes and rechecks supported drafts locally without new purchases/);
 const wrong=structuredClone(data);
 wrong.turns[0].brief!.publicReferences![1].evidence!.uses[0].check=1;
 assert.equal(isCreationDraftRead(wrong,data.draftId),false);
});

// Backend connectedTurn output on ephemeral PostgreSQL. Both plans were
// generated and reviewed by Desktop's local planner on fictional requests.
const offlineTurns=JSON.parse(readFileSync(new URL('../../../test/fixtures/approved-github-tools.json',import.meta.url),'utf8'));
for(const [name,modules,volume] of [['film',['Pillow','moviepy'],'104 MB'],['seo',['MechanicalSoup'],'35 MB']] as const){
 test('the owner sees pinned modules and separate command consent before approving '+name,async t=>{
  const {r,calls}=await setup(t,[offlineTurns[name]]);
  const text=r.document.body.textContent||'';
  assert.match(text,/Reviewed tools for this agent/);
  assert.ok(text.includes(volume));
  assert.ok(text.includes('Command access is separate'));
  assert.ok(text.includes('Approve tools and build'));
  const links=Array.from(r.document.querySelectorAll('a')).map(a=>a.getAttribute('href')||'');
  for(const mod of modules)assert.ok(links.some(href=>href.includes('/'+mod+'/blob/')&&/[/]blob[/][a-f0-9]{40}[/]/.test(href)));
  assert.equal(calls.some(call=>call.init?.method==='POST'),false);
 });
}

test('a proposed comparison is visible and separate from saved preferences',async t=>{
 // Real connectedTurn output from the Desktop planner and ephemeral PostgreSQL.
 const data=JSON.parse(readFileSync(new URL('../../../test/fixtures/first-comparison.json',import.meta.url),'utf8'));
 const {r,calls}=await setup(t,data.turns);
 const practice=data.turns[0].brief.plan.decisions[0].practice;
 const text=r.document.body.textContent||'';
 assert.ok(text.includes('Proposed private comparison'));
 assert.ok(text.includes(practice.sample)&&text.includes(practice.compare));
 assert.ok(text.includes('does not save a preference'));
 assert.equal(calls.some(call=>call.init?.method==='POST'),false);
});

// M02N_PLAN_FIXTURE_OUT from the actual attended Desktop projector plus
// a Backend read of that same empty draft on temporary PostgreSQL.
for (const action of ['Plan local tool','Use as guide','Skip it']) {
 test('sequential tool recommendation · '+action,async t=>{
  const {initial,privatePlan:proposal}=JSON.parse(readFileSync(new URL('../../../test/fixtures/composition-brief.json',import.meta.url),'utf8'));
  const {r,calls}=await fromMenu(t,false,{initial,proposal});
  assert.ok(r.text().includes(proposal.selectedProject));
  assert.ok(r.document.querySelector('textarea')!.value.includes('input key video_master and media type video/mp4'));
  assert.equal(calls.length,0);
  await r.click(r.getByText(action));
  assert.equal(calls.length,action==='Skip it'?0:1);
  if(action==='Skip it')return;
  const message=calls[0].message;
  assert.ok(message.startsWith(proposal.brief));
  assert.equal(message.includes(proposal.items[0].receipt),action==='Use as guide');
  assert.equal(message.includes('Plan PeterL1n/RobustVideoMatting as a local tool'),action==='Plan local tool');
 });
}

// reviewSources outputs on replayed public API captures with a disposable signing key.
const directorySearch=JSON.parse(readFileSync(new URL('../../../test/fixtures/creation-discovery.json',import.meta.url),'utf8'));
async function chooseScope(r:any,scope:string){
 const select=r.document.querySelector('#build-public-scope');
 await r.act(()=>{
  select.value=scope;
  select.dispatchEvent(new r.window.Event('change',{bubbles:true}));
 });
}
test('extended search preserves source attribution and steers a signed description-only draft',async t=>{
 const {results}=directorySearch;
 const {r,search,turns,searches}=await sourceView(t,[results,results]);
 await type(r,'Make a marketing campaign plan.');
 await r.click(r.getByText('Find public sources'));
 await chooseScope(r,'expanded');
 assert.match(r.text(),/Hugging Face models and Spaces/);
 assert.deepEqual(searches,[]);
 await search('marketing');
 assert.deepEqual(searches,[{action:'sources',draftId:saved.draftId,topic:'marketing',include:'expanded'}]);
 assert.equal(turns.length,0);
 assert.match(r.text(),/Licenses and compatibility still need checking/);
 for(const item of results.items){
  const link=r.document.querySelector('a[href="'+item.url+'"]')!;
  assert.equal(link.getAttribute('rel'),'noopener noreferrer');
  assert.ok(link.closest('li')?.textContent?.includes(item.author));
  assert.ok(link.closest('li')?.textContent?.includes(item.license||'License unknown'));
 }
 await r.click(r.getByText('Skip it'));
 assert.deepEqual(turns,[]);
 await r.click(r.getByText('Find public sources'));
 await chooseScope(r,'expanded');
 const focus=r.document.querySelector('input[aria-label="Steer the recommendation"]');
 await r.act(()=>{
  Object.getOwnPropertyDescriptor(r.window.HTMLInputElement.prototype,'value')!.set!.call(focus,'Prioritize a reusable template.');
  focus!.dispatchEvent(new r.window.Event('input',{bubbles:true}));
 });
 await search('marketing');
 await r.click(r.getByText('Make it'));
 assert.equal(turns.length,1);
 assert.ok(turns[0].message.includes('Prioritize a reusable template.'));
 assert.ok(turns[0].message.endsWith('references v1 '+results.items.map((i:any)=>i.receipt).join('.')));
 assert.doesNotMatch(turns[0].message,/guide\./);
});
test('restricted and unavailable sources have no approval action and are never described as empty',async t=>{
 const {gated,partial}=directorySearch;
 const {r,search,turns}=await sourceView(t,[gated,partial]);
 await r.click(r.getByText('Find public sources'));
 await chooseScope(r,'models');
 await search('llama');
 assert.match(r.text(),/restricted models require separate access/);
 assert.doesNotMatch(r.text(),/No matching public sources|Make it|Add to message/);
 await chooseScope(r,'expanded');
 await search('marketing');
 assert.match(r.text(),/Hugging Face Spaces search is unavailable/);
 assert.doesNotMatch(r.text(),/No matching public sources|Make it|Add to message/);
 assert.deepEqual(turns,[]);
});
test('source scope and provenance are checked before using any displayed link',()=>{
 const {results}=directorySearch;
 assert.equal(isSourceResults(results,'expanded'),true);
 assert.equal(isSourceResults(results),false);
 assert.equal(isSourceResults(review,'expanded'),false);
 for(const modify of [
  (i:any)=>{i.url='https://example.invalid';},
  (i:any)=>{i.restriction='gated';},
  (i:any)=>{i.version='wrong';},
  (i:any)=>{i.provenance[0].url='file:///example';},
 ]){
  const malformed=structuredClone(results);
  modify(malformed.items.find((i:any)=>i.kind==='space'));
  assert.equal(isSourceResults(malformed,'expanded'),false);
 }
});

// Private connectedTurn runs against disposable PostgreSQL, with public
// selection receipt strings removed from visible messages.
const hubTurns=JSON.parse(readFileSync(new URL('../../../test/fixtures/hub-tools.json',import.meta.url),'utf8'));
for (const kind of ['model','space']) {
 test(kind+' discovery offers a separate local proposal without building',async t=>{
  const preview=hubTurns[kind+'Preview'];
  const {r,calls}=await setup(t,[preview]);
  assert.doesNotMatch(r.text(),/Approve tools and build/);
  const action=r.getByText('Review local tools');
  assert.ok(action);
  await r.click(action);
  const posted=calls.filter(c=>c.init?.method==='POST');
  assert.equal(posted.length,1);
  assert.equal(posted[0].url,'desktop:creation-planner');
  const body=JSON.parse(posted[0].init.body);
  assert.equal(body.baseReplyId,preview.replyId);
  assert.equal(body.message,'Review a plan using the matching offline Tukido tools.');
 });
 test(kind+' approval discloses both reviewed Hub revisions, scope, size and separate permission',async t=>{
  const {r,calls}=await setup(t,[hubTurns[kind]]);
  for (const text of ['59 MB','offline','macOS 14','Apple silicon','Apache-2.0','MIT','Command access is separate','Approve tools and build'])
   assert.ok(r.text().includes(text),text);
  const hrefs=Array.from(r.document.querySelectorAll('a')).map(a=>a.getAttribute('href'));
  for(const which of ['space','model'])assert.ok(hrefs.includes(hubTurns[which+'Preview'].brief.publicReferences[0].url));
  assert.ok(!calls.some(c=>c.init?.method==='POST'));
 });
}
