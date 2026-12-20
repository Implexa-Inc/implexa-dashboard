import assert from 'node:assert/strict';
import {test} from 'node:test';
import {render, type Rendered} from '../lib/test/render.ts';
import {fixtureArtifacts, fixtureIssues, submitFixture} from '../lib/review-multi-file-fixture.ts';
import {emptyCard} from '../lib/review-recorder.ts';

const element = <T extends HTMLElement>(r: Rendered, selector: string) => {
  const result = r.document.querySelector<T>(selector);
  assert.ok(result, selector);
  return result;
};
const activeArea = (r: Rendered) => panel(r).querySelector('.tukido-chat-content:not([hidden])')?.getAttribute('aria-label');
const panel = (r: Rendered) => element(r, '#tukido-chat-panel');
const launcher = (r: Rendered) => element(r, '.tukido-chat-launcher');
const currentDraft = (r: Rendered) => element<HTMLInputElement>(r, '.tukido-chat-content:not([hidden]) input');
async function type(r: Rendered, value: string, input = currentDraft(r)) {
  await r.act(() => {
    Object.getOwnPropertyDescriptor(r.window.HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new r.window.Event('input', {bubbles:true}));
  });
}
const ctl = (r: Rendered, name: string) => element(r, `button[aria-label="${name}"]`);

test('background work keeps context and focus, and private drafts remain account and subject scoped', async t => {
  const props={path:'/training/first',coach:'First agent',run:'Unrelated run',sent:()=>{}};
  const r=await render('../../../test/fixtures/tukido-chat.tsx',props);
  t.after(()=>r.cleanup());
  assert.equal(activeArea(r),'Coach');
  assert.equal(panel(r).querySelector('[role=tablist]'),null);
  assert.equal(panel(r).querySelector('#tukido-chat-content-Work input'),null);
  await r.click(ctl(r,'Close chat'));
  await r.rerender({...props,count:3});
  assert.equal(panel(r).hidden,true);
  assert.equal(launcher(r).textContent?.trim(),'Ask Coach Assistant');
  await r.click(launcher(r));
  await type(r,'Private draft');
  currentDraft(r).focus();
  await r.rerender({...props,count:4});
  assert.equal(r.document.activeElement,currentDraft(r));
  assert.equal(element(r,'.tukido-chat-title').textContent,'Ask Coach Assistant');
  assert.equal(element(r,'.tukido-chat-subject').textContent,'Coaching First agent');
  assert.equal(panel(r).getAttribute('aria-labelledby'),'tukido-chat-title');
  await r.rerender({...props,path:'/training/second',coach:'Second agent'});
  assert.equal(currentDraft(r).value,'');
  await type(r,'Another agent note');
  await r.rerender(props);
  assert.equal(currentDraft(r).value,'Private draft');
  await r.rerender({...props,owner:'different-owner'});
  assert.equal(currentDraft(r).value,'');
});

test('the resize separator and closing preserve the same run action and draft',async t=>{
  const r=await render('../../../test/fixtures/tukido-chat.tsx',{path:'/runs/one',run:'Current result',sent:()=>{}});
  t.after(()=>r.cleanup());
  assert.equal(activeArea(r),'Work');
  const input=element<HTMLInputElement>(r,'#run-revision input');
  await type(r,'Keep this note',input);
  const separator=element(r,'[role=separator]');
  await r.act(()=>separator.dispatchEvent(new r.window.KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true})));
  assert.equal(separator.getAttribute('aria-valuenow'),'400');
  assert.equal(r.queryByText('Float'),null);
  await r.click(ctl(r,'Close chat'));
  assert.equal(panel(r).hidden,true);
  await r.click(launcher(r));
  assert.equal(element(r,'#run-revision input'),input);
  assert.equal(input.value,'Keep this note');
  assert.deepEqual(JSON.parse(r.window.localStorage.getItem('tukido.chat-layout:owner')!),{manual:true,width:400});
  assert.doesNotMatch(JSON.stringify(Object.entries(r.window.localStorage)),/Keep this note/);
});

test('moving between product areas follows the page without opening chat or losing a draft', async t => {
  const props = {path:'/training/video', coach:'Video agent', sent:()=>{}};
  const r = await render('../../../test/fixtures/tukido-chat.tsx', props);
  t.after(() => r.cleanup());
  await type(r,'Keep this coaching draft');
  await r.rerender({...props,path:'/runs/example',run:'Running job',coach:undefined});
  assert.equal(activeArea(r),'Work');
  assert.equal(element(r,'.tukido-chat-title').textContent,'Ask Worker Assistant');
  assert.equal(element(r,'.tukido-chat-subject').textContent,'Run Running job');
  await r.rerender({...props,path:'/settings',coach:undefined});
  assert.equal(panel(r).hidden,true,'an account page has no attached thread');
  await r.rerender(props);
  assert.equal(activeArea(r),'Coach');
  assert.equal(currentDraft(r).value,'Keep this coaching draft');
  await r.click(ctl(r,'Close chat'));
  await r.rerender({...props,path:'/workflows',coach:undefined});
  assert.equal(panel(r).hidden,true);
  assert.equal(launcher(r).textContent?.trim(),'Ask Builder Assistant');
});

test('the create page and the dock share one saved builder and one build action', async t => {
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const turn = {turnId:id(2), message:'Build a video editor.', baseReplyId:null, createdAt:'2026-11-28T12:00:00Z',
    status:'answered', replyId:id(3), replyDigest:'a'.repeat(64), reply:'The draft is ready.',
    brief:{name:'Video editor',goal:'Edit footage',inputs:['Source MP4'],outputs:['Playable video'],tools:[]},
    trainingNotes:[],questions:[],buildIntent:'Edit footage and deliver a playable video.',toolPreferences:[],tools:[],
    model:'codex:gpt-6.2-sol',reason:null};
  const requests: string[] = [];
  const props = {path:'/create', owner:id(1), sent:()=>{}};
  const r = await render('../../../test/fixtures/tukido-chat.tsx', props, {
    fetch: async raw => {
      const url = new URL(String(raw), 'https://dashboard.test');
      requests.push(url.pathname);
      if (url.pathname === '/api/agents/creation-draft') return Response.json({
        ok:true, contractVersion:'agent-creation-brief.v1', draftId:url.searchParams.get('draftId'), turns:[turn],
        totalTurns:1, buildRequestId:null, recentDrafts:[{draft_id:id(4),updated_at:'2026-11-28T12:00:00Z',withdrawn:false}],
      });
      return Response.json({ok:true, work:null, canTrain:true});
    },
  });
  t.after(() => r.cleanup());
  assert.equal(panel(r).hidden,false);
  assert.equal(element(r,'.tukido-chat-title').textContent,'Ask Builder Assistant');
  assert.equal(element(r,'.tukido-chat-subject').textContent,'Building an agent');
  const canvas=element(r,'[aria-label="Agent plan"]');
  assert.match(canvas.textContent!,/Video editor/);
  assert.ok(canvas.querySelector('.build-plan-document'));
  const action=element(r,'[aria-label="Build approval"]');
  assert.ok(panel(r).contains(action));
  assert.match(action.querySelector('.btn-primary')?.textContent??'',/Build this agent/);
  assert.equal(canvas.querySelector('.btn-primary'),null);
  assert.ok(element(r,'#tukido-chat-content-Build .build-thread-history').contains(r.getByText('Copy to a new draft')));
  await r.click(ctl(r,'Close chat'));
  const openBuilder = Array.from(canvas.querySelectorAll('button'))
    .find(button => button.textContent === 'Ask Builder Assistant');
  assert.ok(openBuilder);
  await r.click(openBuilder);
  assert.equal(activeArea(r),'Build');
  assert.equal(r.document.querySelectorAll('#tukido-chat-content-Build textarea').length,1);
  await r.rerender({...props,path:'/workflows'});
  assert.equal(element(r,'#tukido-chat-content-Build .tukido-build-thread').hidden,true);
  assert.equal(requests.filter(path => path === '/api/agents/creation-draft').length, 1);
  assert.ok(!requests.includes('/api/agents/create'));
});

test('Agents index Send prepares one fresh draft through the existing planner', async t=>{
  const draftVersion={ok:true,contractVersion:'agent-creation-brief.v1',turns:[],totalTurns:0,buildRequestId:null};
  const messages:string[]=[];
  const props={path:'/workflows',sent:()=>{}};
  const r=await render('../../../test/fixtures/tukido-chat.tsx',props,{
    fetch:async raw=>{
      const url=new URL(String(raw),'https://dashboard.test');
      return Response.json({...draftVersion,draftId:url.searchParams.get('draftId')});
    },
    bridge:{
      creationPlannerOptions:async()=>({ok:true,defaultEngine:'codex',engines:[{engine:'codex',connected:true,defaultModel:null}]}),
      prepareCreationTurn:async({turn}:{turn:{draftId:string;message:string}})=>{
        messages.push(turn.message);
        return {...draftVersion,draftId:turn.draftId};
      },
    },
  });
  t.after(()=>r.cleanup());
  await r.click(launcher(r));
  const field=element<HTMLTextAreaElement>(r,'#tukido-new-agent-message');
  await r.act(()=>{
    Object.getOwnPropertyDescriptor(r.window.HTMLTextAreaElement.prototype,'value')!.set!.call(field,'Prepare a weekly digest');
    field.dispatchEvent(new r.window.Event('input',{bubbles:true}));
  });
  await r.click(ctl(r,'Send message'));
  assert.ok(r.calls.push.includes('/create'));
  assert.deepEqual(messages,[]);
  await r.rerender({...props,path:'/create'});
  assert.deepEqual(messages,['Prepare a weekly digest']);
  assert.equal(panel(r).querySelector('[aria-label="Build approval"]'),null);
});

const recordingOwner='11111111-1111-4111-8111-111111111111';
const chatRecordingId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
function chatRecordingFixture(note?:string){
  const calls:{operation:string;args:Record<string,unknown>}[]=[];
  const callbacks=new Set<(event:unknown)=>void>();
  let ready=false;
  const summary={recordingId:chatRecordingId,title:'Demo',origin:'recorded',state:'ready',failureReason:null,
    createdAt:'2026-11-28T12:00:00Z',durationMs:2000,sizeBytes:500,width:1280,height:720,hasMicrophone:true,hasPointerTrack:false,momentCount:note?1:0};
  const moments=note?[{momentId:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',createdAt:summary.createdAt,startMs:1000,endMs:2000,region:null,
    card:{...emptyCard(),whatToDo:note}}]:[];
  const bridge={reviewRecorderContractVersion:'2',chatRecordingContractVersion:'1',
    onReviewRecorderChanged:(callback:(event:unknown)=>void)=>{callbacks.add(callback);return()=>callbacks.delete(callback);},
    reviewRecorder:async(operation:string,args:Record<string,unknown>)=>{
      calls.push({operation,args});
      if(operation==='list')return {ok:true,recordings:ready?[summary]:[],library:{usedBytes:500,limitBytes:10000000000}};
      if(operation==='status')return {ok:true,active:null};
      if(operation==='start')return {ok:true,recordingId:chatRecordingId};
      if(operation==='get')return {ok:true,recording:{...summary,state:ready?'ready':'recording',pointerTrack:null,moments}};
      if(operation==='transcribeRecording')return {ok:true,recordingId:chatRecordingId,text:'Show the totals as a chart.'};
      if(operation==='attachReviewRecording')return {ok:true,recordingId:chatRecordingId,artifact:{runId:args.runId,artifactId:chatRecordingId,purpose:'supporting',sha256:'b'.repeat(64)}};
      throw Error(operation);
    }};
  return {bridge,calls,finish:()=>{ready=true;for(const callback of callbacks)callback({ownerId:recordingOwner,recordingId:chatRecordingId,state:'ready'});}};
}

test('Build reopens a recording under its original draft and only explicit Send forwards the accepted text',async t=>{
  const recording=chatRecordingFixture();
  const plannerMessages:string[]=[];
  const draftResponse=(draftId:string|null)=>({ok:true,contractVersion:'agent-creation-brief.v1',draftId,turns:[],totalTurns:0,buildRequestId:null});
  const props={path:'/create',owner:recordingOwner,sent:()=>{}};
  const r=await render('../../../test/fixtures/tukido-chat.tsx',props,{
    fetch:async raw=>Response.json(draftResponse(new URL(String(raw),'https://dashboard.test').searchParams.get('draftId'))),
    bridge:{...recording.bridge,creationPlannerOptions:async()=>({ok:true,defaultEngine:'codex',engines:[{engine:'codex',connected:true,defaultModel:null}]}),
      prepareCreationTurn:async({turn}:{turn:{draftId:string;message:string}})=>{plannerMessages.push(turn.message);return draftResponse(turn.draftId);}},
  });
  t.after(()=>r.cleanup());
  const record = ctl(r,'Record screen');
  assert.equal(record.textContent?.trim(), '');
  assert.equal(record.getAttribute('title'), 'Record screen');
  assert.ok(record.querySelector('svg[aria-hidden="true"]'));
  await r.click(record);
  await r.rerender({...props,path:'/work'});
  await r.act(()=>recording.finish());
  assert.deepEqual(plannerMessages,[]);
  assert.equal(panel(r).hidden,true);
  assert.match(element(r,'.chat-recording-saved-toast').textContent??'',/original Build draft/);
  assert.equal(element(r,'#tukido-chat-content-Work').querySelector('[aria-label="Recording context"]'),null);
  await r.rerender(props);
  await r.click(r.getByText('Use in this plan'));
  assert.deepEqual(plannerMessages,[]);
  assert.match(element(r,'[aria-label="Recording context"]').textContent??'',/Added to your next message/);
  await r.click(ctl(r,'Send message'));
  assert.deepEqual(plannerMessages,['Recording notes and transcript for this plan (reference material):\nTranscript\nShow the totals as a chart.']);
  assert.ok(recording.calls.every(call=>call.args.expectedOwnerId===recordingOwner));
});

test('a completed build keeps saved drafts accessible without a middle card', async t => {
  const draftId='11111111-1111-4111-8111-111111111111';
  const r=await render('../../../test/fixtures/tukido-chat.tsx',{path:'/create',sent:()=>{}},{
    fetch:async(raw)=>{
      const url=new URL(String(raw),'https://dashboard.test');
      if(url.pathname!=='/api/agents/creation-draft')return Response.json({ok:true});
      return Response.json({ok:true,contractVersion:'agent-creation-brief.v1',draftId:url.searchParams.get('draftId'),
        turns:[],totalTurns:0,buildRequestId:draftId,recentDrafts:[{draft_id:draftId,updated_at:'2026-11-28T12:00:00Z',withdrawn:false}]});
    },
  });
  t.after(()=>r.cleanup());
  assert.equal(panel(r).querySelector('[aria-label="Build approval"]'),null);
  assert.ok(panel(r).querySelector('select[aria-label="Saved drafts"]'));
});

test('Work chat follows the current run and its link focuses the existing action on that page', async t => {
  const messages: Array<[string, string]> = [];
  const original = {path:'/runs/one', run:'Revision', sent:(subject: string, note: string) => messages.push([subject, note])};
  const r = await render('../../../test/fixtures/tukido-chat.tsx', original);
  t.after(() => r.cleanup());
  assert.equal(panel(r).hidden,false);
  await type(r, 'Edit this', element<HTMLInputElement>(r,'#run-revision input'));
  const revisionLink = element(r,'#tukido-chat-content-Work a');
  assert.equal(revisionLink.getAttribute('href'),'#run-revision');
  await r.click(revisionLink);
  assert.equal(r.document.activeElement,element(r,'#run-revision'));
  await r.rerender({...original,path:'/runs/two',extraRun:'Approval'});
  assert.equal(r.document.querySelectorAll('#tukido-chat-content-Work input').length, 0);
  assert.equal(element(r, '.tukido-chat-subject').textContent,'Run Approval');
  assert.equal(r.document.querySelector('#run-revision'),null);
  const decision = element<HTMLInputElement>(r,'#run-decision input');
  assert.equal(decision.value, '');
  await r.click(element(r,'#tukido-chat-content-Work a[href="#run-decision"]'));
  assert.equal(panel(r).hidden,false);
  assert.equal(r.document.activeElement,element(r,'#run-decision'));
  await type(r, 'Approving these options', decision);
  await r.click(element(r, '#run-decision button'));
  assert.deepEqual(messages, [['Approval','Approving these options']]);
  await r.rerender(original);
  assert.equal(element<HTMLInputElement>(r,'#run-revision input').value, 'Edit this');
});

test('a returning signup idea uses the shared builder without sending or queueing on entry', async t => {
  const token = '3117537e-c3a7-45be-b962-422661a71849';
  const privateIdea = 'Turn weekly interviews into annotated transcripts';
  const key = `tukido.website-idea:${token}`;
  const reads: string[] = [];
  const r = await render('../../../test/fixtures/tukido-chat.tsx',{
    path:'/create', ideaToken:token, sent:()=>{},
  },{
    initialStorage:{[key]:JSON.stringify({text:privateIdea,expiresAt:Date.now()+10_000})},
    fetch:async (raw,init)=>{
      const url = new URL(String(raw),'https://dashboard.test');
      reads.push(`${init?.method ?? 'GET'} ${url.pathname}`);
      if(url.pathname==='/api/agents/creation-draft')return Response.json({
        ok:true, contractVersion:'agent-creation-brief.v1', draftId:url.searchParams.get('draftId'), turns:[], totalTurns:0, buildRequestId:null,
      });
      return Response.json({ok:true, canTrain:true, work:null});
    },
  });
  t.after(()=>r.cleanup());
  const composer = element<HTMLTextAreaElement>(r,'#tukido-chat-content-Build textarea');
  assert.equal(panel(r).hidden,false);
  assert.equal(composer.value,'');
  assert.match(element(r,'[aria-label="Build idea"]').textContent!, /weekly interviews/);
  await r.click(r.getByText(/^Use this idea$/));
  assert.equal(composer.value,privateIdea);
  assert.equal(r.document.querySelector('[aria-label="Build idea"]'),null);
  assert.equal(r.window.localStorage.getItem(key),null);
  assert.ok(reads.every(request=>request.startsWith('GET ')));
  assert.ok(reads.includes('GET /api/agents/creation-draft'));
});

test('Start work owns the planner and keeps its input in place when chat opens', async t => {
  const r = await render('../../../test/fixtures/tukido-chat.tsx', {path:'/work/start', sent:()=>{}});
  t.after(() => r.cleanup());
  const planner = element<HTMLTextAreaElement>(r,'#outcome-goal');
  assert.equal(panel(r).hidden,true);
  assert.ok(planner.closest('.tukido-chat-page'));
  assert.equal(panel(r).querySelector('#outcome-goal'),null);
  assert.equal(r.getByText('Work options').closest('details')?.open,false);
  await r.click(launcher(r));
  assert.equal(activeArea(r),'Work');
  assert.equal(element(r,'#outcome-goal'),planner);
  assert.equal(panel(r).querySelector('a[href="/work/start"]'),null);
  assert.equal(r.document.querySelectorAll('#outcome-goal').length,1);
});

for (const leaveWorkspace of [false,true]) test(leaveWorkspace
  ? 'a late Build reply leaves the next page on its own subject'
  : 'the first reply stays in the same Build thread', async t => {
  const writes: string[] = [];
  let returnReply: (()=>void)|undefined;
  const identity = (n:number) => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
  const draftReply = (draftId:string, turns:unknown[]) => ({
    ok:true, contractVersion:'agent-creation-brief.v1', draftId, turns,
    totalTurns:turns.length,buildRequestId:null,
    recentDrafts:[{draft_id:identity(7),updated_at:'2026-11-28T12:00:00Z',withdrawn:false}],
  });
  const goal = 'Edit my weekly interviews';
  const props = {path:'/create', owner:identity(1), count:3, sent:()=>{}};
  const r = await render('../../../test/fixtures/tukido-chat.tsx', props, {
    fetch:async raw => {
      const url = new URL(String(raw),'https://dashboard.test');
      return Response.json(draftReply(url.searchParams.get('draftId') ?? '',[]));
    },
    bridge:{
      creationPlannerOptions:async () => ({ok:true, defaultEngine:'codex',engines:[{engine:'codex',connected:true,defaultModel:null}]}),
      prepareCreationTurn:async ({turn}:{turn:{draftId:string;turnId:string;message:string}}) => {
        writes.push(turn.message);
        await new Promise<void>(resolve=>{returnReply=resolve;});
        return draftReply(turn.draftId,[{turnId:turn.turnId,message:turn.message,baseReplyId:null,createdAt:'2026-11-28T12:00:00Z',
          status:'answered',replyId:identity(3),replyDigest:'a'.repeat(64),reply:'Which output do you want?',
          brief:null,trainingNotes:[],questions:['Which output do you want?'],toolPreferences:[],tools:[],model:'codex:gpt-6.2-sol',reason:null}]);
      },
    },
  });
  t.after(() => r.cleanup());
  const workspace=element(r,'[aria-label="Agent plan"]');
  const input=element<HTMLTextAreaElement>(r,'#tukido-chat-content-Build textarea');
  assert.equal(panel(r).hidden,false);
  assert.equal(workspace.querySelector('textarea'),null);
  await r.act(() => {
    Object.getOwnPropertyDescriptor(r.window.HTMLTextAreaElement.prototype,'value')!.set!.call(input,goal);
    input.dispatchEvent(new r.window.Event('input',{bubbles:true}));
  });
  await r.click(element(r,'#tukido-chat-content-Build button[aria-label="Send message"]'));
  assert.deepEqual(writes,[goal]);
  if (leaveWorkspace) await r.rerender({...props,path:'/work'});
  await r.act(()=>returnReply?.());
  assert.equal(panel(r).hidden,leaveWorkspace);
  if(leaveWorkspace){
    assert.equal(activeArea(r),undefined);
    assert.equal(r.document.querySelector('.tukido-chat-launcher'),null);
    assert.doesNotMatch(element(r,'#tukido-chat-content-Work').textContent!,/Which output/);
    await r.rerender(props);
  }
  assert.match(element(r,'#tukido-chat-content-Build').textContent ?? '',/Which output do you want\?/);
  assert.equal(r.document.querySelectorAll('textarea').length,1);
});

test('a recommendation keeps the Work subject while its existing modal asks the exact build question', async t => {
  const writes: Array<{url:string; body:any}> = [];
  const r = await render('../../../test/fixtures/tukido-chat.tsx',{
    path:'/runs/source-run', recommendations:[{id:'editor', title:'Weekly editor', intent:'Edit the weekly release', mode:'cron', cron:'0 15 * * 5', timezone:'America/Los_Angeles'}], sent:()=>{},
  },{
    fetch:async(raw,init)=>{
      const url=new URL(String(raw),'https://dashboard.test');
      if(init?.method==='POST')writes.push({url:url.pathname,body:JSON.parse(String(init.body))});
      if(url.pathname==='/api/agents/plan-preview')return Response.json({
        ok:true, decisionMode:'decide', proposedName:'Weekly editor', decision:{kind:'source',question:'Which inbox should the editor read?',
          options:[{id:'gmail',label:'Use Gmail'}]}, autoToolPreferences:['ffmpeg'], disclosures:[],
      });
      if(url.pathname==='/api/agents/create')return Response.json({ok:true,request:{id:'test-request'}});
      if(url.pathname==='/api/agents/creation-draft')return Response.json({
        ok:true,contractVersion:'agent-creation-brief.v1',draftId:url.searchParams.get('draftId'),turns:[],totalTurns:0,buildRequestId:null,
      });
      return Response.json({ok:true,canTrain:true,work:null});
    },
  });
  t.after(()=>r.cleanup());
  await r.click(r.getByText(/^Build it$/));
  assert.equal(activeArea(r),'Work');
  assert.match(element(r,'[role=dialog]').textContent!,/Which inbox/);
  assert.ok(!writes.some(call=>call.url==='/api/agents/create'));
  await r.click(r.getByText('Use Gmail'));
  const request=writes.find(call=>call.url==='/api/agents/create');
  assert.equal(request?.body.cron,'0 15 * * 5');
  assert.equal(request?.body.timezone,'America/Los_Angeles');
  assert.deepEqual(request?.body.toolPreferences,['gmail','ffmpeg']);
  assert.equal(writes.filter(call=>call.url==='/api/agents/create').length,1);
});

test('a production file decision is available on the page and quietly linked in Work chat', async t => {
  const fixture = (await import('../test-fixtures/generated/outcome-orchestration.json', { with: { type: 'json' } })).default;
  const r = await render('../../../test/fixtures/tukido-chat.tsx', {
    path: '/runs/productions/active', count: 2, sent: () => {},
    documentDecision: { production: fixture.productions.running, choice: {
      runId: '3c1c0000-0000-4000-8000-000000000003', expiresAt: '2026-11-29T01:00:00Z',
      options: [
        { artifactId: '3c1c0000-0000-4000-8000-000000000001', name: 'Opening A.md', sha256: 'a'.repeat(64) },
        { artifactId: '3c1c0000-0000-4000-8000-000000000002', name: 'Opening B.md', sha256: 'b'.repeat(64) },
      ],
    } },
  });
  t.after(() => r.cleanup());
  assert.equal(activeArea(r),'Work');
  const choice=element(r,'#tukido-chat-content-Work [aria-label="Choose a file to continue"]');
  const option=element<HTMLInputElement>(r,'#tukido-chat-content-Work input[value="3c1c0000-0000-4000-8000-000000000002"]');
  assert.match(option.closest('label')?.textContent??'',/Opening B.md/);
  assert.equal(choice.querySelector('.btn-primary'),null);
  await r.click(option);
  assert.ok(choice.contains(r.getByText('Use selected')));
  assert.match(element(r,'#production-document-choice').textContent!,/Opening B.md/);
});

test('the Work index suppresses the pane and launcher even after a run chat was open',async t=>{
  const props={path:'/runs/sample',sent:()=>{}};
  const r=await render('../../../test/fixtures/tukido-chat.tsx',props);
  t.after(()=>r.cleanup());
  assert.equal(activeArea(r),'Work');
  for(const path of ['/work','/work/']){
    await r.rerender({...props,path});
    assert.equal(panel(r).hidden,true);
    assert.equal(r.document.querySelector('.tukido-chat-launcher'),null);
    assert.equal(r.document.querySelector('.tukido-narrow-switch'),null);
  }
  await r.rerender(props);
  assert.equal(activeArea(r),'Work');
});

test('submitted reviews keep one seekable feedback list and recovery in Work, even without a composer', async t => {
  const {session} = submitFixture.fresh;
  const props = (revisionChatPilot: boolean) => ({
    path: '/review/' + session.runId, owner: recordingOwner, sent: () => {},
    revisionPilot: {
      runId: session.runId, agentName: 'Video Studio', agentSlug: 'studio', session,
      revisionChatPilot, reviewLearning: revisionChatPilot ? 'trainer' : 'private', runMarkup: true, production: null, isApprovalHold: false,
      artifacts: fixtureArtifacts, initialArtifactId: session.selectedArtifactId, reviewArtifacts: [],
      issues: fixtureIssues.map(issue => ({...issue, status: 'submitted', submittedRequestId: session.submittedRequestId})),
      sources: { issues: 'ready', artifacts: 'ready', session: 'ready', evidence: 'ready', reviewer_resolutions: 'ready', review_artifacts: 'ready' },
    },
  });
  const r = await render('../../../test/fixtures/tukido-chat.tsx', props(false));
  t.after(() => r.cleanup());
  for (const pilot of [false, true]) {
    await r.rerender(props(pilot));
    const work = element(r, '#tukido-chat-content-Work');
    assert.equal(work.querySelector('.tukido-chat-empty'), null);
    assert.equal(r.document.querySelectorAll('.result-note-list').length, 1);
    assert.equal(work.querySelectorAll('.result-note-list li').length, fixtureIssues.length);
    assert.equal(work.querySelector('#revision-chat-message'), null);
    assert.equal(element(r, '.tukido-chat-page').querySelector('.review-actions-footer'), null);
    assert.ok(work.contains(r.getByText('Open revision attempt')));
    assert.ok(work.contains(r.getByText('Add more feedback')));
    assert.equal(work.textContent?.includes('Remember preferences just for me'), !pilot);
    assert.doesNotMatch(work.textContent||'',/Suggest an improvement to the trainer|Tukido applies it to future runs/);
    await r.click(ctl(r, 'Close chat'));
    await r.click(r.getByText('Open feedback'));
    assert.equal(panel(r).hidden, false);
    assert.ok(work.contains(r.getByText('Your feedback')));
    assert.equal(element(r, '.tukido-chat-layout').dataset.narrowPage, 'chat');
    await r.click(element(r, '.result-note-list li button'));
    assert.equal(element(r, '.tukido-chat-layout').dataset.narrowPage, 'source');
  }
});

test('a future preference in Work offers the owner the exact result in Coach without saving a lesson', async t => {
  const runId = '11111111-1111-4111-8111-111111111111';
  const artifactId = '22222222-2222-4222-8222-222222222222';
  const sessionId = '33333333-3333-4333-8333-333333333333';
  const issueId = '44444444-4444-4444-8444-444444444444';
  const revisionPilot = {
    revisionChatPilot: true, runMarkup: true, runId, agentName: 'Video Studio', agentSlug: 'studio', production: null,
    session: { id: sessionId, runId, state: 'draft', selectedArtifactId: artifactId },
    reviewArtifacts: [], isApprovalHold: false, initialArtifactId: artifactId,
    sources: { issues: 'ready', artifacts: 'ready', session: 'ready', evidence: 'ready', reviewer_resolutions: 'ready', review_artifacts: 'ready' },
    artifacts: [{ id: artifactId, runId, relativePath: 'out/review.mp4', role: 'final_output', status: 'validated', sha256: 'a'.repeat(64), sizeBytes: 100, validatedAt: '2026-11-28T12:00:00Z' }],
  };
  const props = (body: string, customerOwnerId?: string, reviewLearning = customerOwnerId ? 'private' : 'trainer') => ({
    path: '/review/video', owner: recordingOwner, sent: () => {},
    revisionPilot: { ...revisionPilot, customerOwnerId, reviewLearning, issues: [{ id: issueId, runId, artifactId, sessionId,
      body, status: 'draft', purpose: 'revision', anchor: { kind: 'general' }, createdAt: '2026-11-28T12:00:00Z' }] },
  });
  const note = 'Loved the maps. Always do that for my real estate videos.';
  const r = await render('../../../test/fixtures/tukido-chat.tsx', props(note));
  t.after(() => r.cleanup());
  const link = () => r.document.querySelector('a[href^="/training/studio/review/"]');
  assert.equal(link()?.getAttribute('href'), `/training/studio/review/${runId}?artifact=${artifactId}`);
  await r.rerender(props(note, recordingOwner));
  assert.equal(link(), null);
  for (const scope of ['private','unavailable']) {
    await r.rerender(props(note, undefined, scope));
    assert.equal(!!link(), false, 'no sharing identity is not proof of ownership');
  }
  await r.rerender(props('Make the map bigger for this scene.'));
  assert.equal(link(), null);
});

test('revision chat saves an exact timestamp and leaves the only Run revision action beside the video', async t => {
  const runId='11111111-1111-4111-8111-111111111111', artifactId='22222222-2222-4222-8222-222222222222';
  const sessionId='33333333-3333-4333-8333-333333333333', issueId='44444444-4444-4444-8444-444444444444';
  const requests:Record<string,unknown>[]=[];
  const recording=chatRecordingFixture('Follow this camera framing.');
  const revisionPilot = {
    revisionChatPilot:true, runMarkup:true, runId, agentName:'Video Studio', production:null,
    session:null, issues:[], reviewArtifacts:[], isApprovalHold:false, initialArtifactId:artifactId, currentVersionLabel:'Original',
    sources:{issues:'ready',artifacts:'ready',session:'ready',evidence:'ready',reviewer_resolutions:'ready',review_artifacts:'ready'},
    artifacts:[{id:artifactId,runId,relativePath:'out/review.mp4',role:'final_output',status:'validated',sha256:'a'.repeat(64),sizeBytes:100,validatedAt:'2026-11-28T12:00:00Z'}],
  };
  const r = await render('../../../test/fixtures/tukido-chat.tsx',{path:'/review/video',owner:recordingOwner,revisionPilot,sent:()=>{}},{
    bridge:{
      ...recording.bridge,
      createArtifactPreview:async()=>({ok:true,url:`implexa-artifact://preview/${'a'.repeat(32)}`}),
      revokeArtifactPreview:async()=>{},
    },
    fetch:async(raw,init)=>{
      if(!String(raw).endsWith('/api/review'))return Response.json({ok:true});
      const payload=JSON.parse(String(init?.body));
      requests.push(payload);
      if(payload.action==='ensure_session')return Response.json({ok:true,session:{id:sessionId,runId,state:'draft',selectedArtifactId:artifactId}});
      if(payload.action==='create_issue')return Response.json({ok:true,issue:{...payload,id:issueId,runId,status:'draft',createdAt:'2026-11-28T12:00:00Z'}});
      if(payload.action==='submit')return Response.json({ok:true,requestId:issueId,issueCount:1});
      return Response.json({ok:false});
    },
  });
  t.after(()=>r.cleanup());
  await r.click(ctl(r,'Close chat'));
  assert.equal(panel(r).hidden,true);
  const workspace = element(r,'.revision-pilot-grid');
  assert.equal(workspace.hasAttribute('data-revision-action'),false);
  assert.equal(workspace.querySelector('[aria-label="Revision preview"]'),null);
  const video=element<HTMLVideoElement>(r,'video');
  await r.act(()=>{
    video.currentTime=514.125;
    video.dispatchEvent(new r.window.Event('timeupdate',{bubbles:true}));
  });
  await r.click(r.getByText(/Point comment at 08:34/));
  assert.equal(panel(r).hidden,false);
  const work=element(r,'#tukido-chat-content-Work');
  const composer=element<HTMLTextAreaElement>(r,'#revision-chat-message');
  assert.ok(work.contains(composer));
  assert.equal(r.document.querySelectorAll('textarea').length,1);
  const feedback='Cover the webcam error and keep the dialogue.';
  await r.act(()=>{
    Object.getOwnPropertyDescriptor(r.window.HTMLTextAreaElement.prototype,'value')!.set!.call(composer,feedback);
    composer.dispatchEvent(new r.window.Event('input',{bubbles:true}));
  });
  await r.click(ctl(r,'Send message'));
  assert.deepEqual(requests.map(p=>p.action),['ensure_session','create_issue']);
  assert.equal(requests[1].artifactId,artifactId);
  assert.equal(requests[1].body,feedback);
  assert.match(JSON.stringify(requests[1].anchor),/514125/);
  const preview=element(r,'[aria-label="Revision preview"]');
  assert.equal(workspace.hasAttribute('data-revision-action'),false);
  assert.ok(work.contains(preview));
  const list = element(r,'.result-note-list');
  assert.ok(work.contains(list) && !workspace.contains(list));
  assert.match(list.textContent ?? '', /Cover the webcam error/);
  assert.ok(list.compareDocumentPosition(composer) & r.window.Node.DOCUMENT_POSITION_FOLLOWING);
  assert.ok(preview.compareDocumentPosition(composer) & r.window.Node.DOCUMENT_POSITION_FOLLOWING);
  assert.ok(preview.classList.contains('revision-pilot-action'));
  assert.match(preview.textContent ?? '',/Original.*08:34.*Cover the webcam error.*None requested/);
  const runButton=r.getByText(/^Run revision$/);
  assert.ok(preview.contains(runButton) && work.contains(runButton));
  assert.equal(r.queryAllByText(/^Run revision$/).length,1);
  assert.equal((runButton as HTMLButtonElement).disabled,false);
  await r.click(ctl(r,'Record screen'));
  await r.act(()=>recording.finish());
  const pending=element(r,'[aria-label="Revision recording"]');
  assert.match(pending.textContent??'',/Not sent/);
  assert.ok(!recording.calls.some(call=>call.operation==='attachReviewRecording'));
  await r.click(r.getByText('Remove recording'));
  assert.equal(r.document.querySelector('[aria-label="Revision recording"]'),null);
  assert.ok(!recording.calls.some(call=>call.operation==='attachReviewRecording'));
  await r.click(ctl(r,'Record screen'));
  await r.click(r.getByText(/^Run revision$/));
  assert.deepEqual(recording.calls.filter(call=>call.operation==='attachReviewRecording').map(call=>({...call.args})),[
    {expectedOwnerId:recordingOwner,recordingId:chatRecordingId,runId,sessionId,targetArtifactId:artifactId},
  ]);
  assert.deepEqual(requests.map(p=>p.action),['ensure_session','create_issue','submit']);
  assert.match(String(requests.at(-1)?.revisionNote),/0:01: Follow this camera framing/);
});

test('the compact Coach notes select nearby markers on the current file and can open the full notes',async t=>{
  const runId='11111111-1111-4111-8111-111111111111', artifactId='22222222-2222-4222-8222-222222222222';
  const sessionId='33333333-3333-4333-8333-333333333333';
  const issues=[0,3,8,10,12,14,30].map(second=>({
    id:`note-${second}`,sessionId,runId,artifactId:second===10?'other-file':artifactId,
    purpose:'training' as const,kind:'timing',anchor:{type:'media_time',timeStartMs:second*1000,sha256:'a'.repeat(64)},
    body:`Example at ${second} seconds`,status:'draft',submittedRequestId:null,createdAt:null,reviewerResolution:null,
  }));
  const r=await render('../../../test/fixtures/tukido-chat.tsx',{path:'/training/video/review/sample',sent:()=>{},revisionPilot:{
    trainingMode:true,runId,agentName:'Video Studio',session:null,production:null,issues,reviewArtifacts:[],isApprovalHold:false,initialArtifactId:artifactId,
    sources:{issues:'ready',artifacts:'ready',session:'ready',evidence:'ready',reviewer_resolutions:'ready',review_artifacts:'ready'},
    artifacts:[{id:artifactId,runId,relativePath:'out/review.mp4',role:'final_output',status:'validated',sha256:'a'.repeat(64),sizeBytes:100,validatedAt:'2026-11-28T12:00:00Z'}],
    onApplyCoaching:()=>assert.fail('Opening notes must never apply coaching'),
  }},{bridge:{createArtifactPreview:async()=>({ok:true,url:`implexa-artifact://preview/${'a'.repeat(32)}`}),revokeArtifactPreview:async()=>{}}});
  t.after(()=>r.cleanup());
  const video=element<HTMLVideoElement>(r,'video');
  await r.act(()=>{
    video.currentTime=11;
    video.dispatchEvent(new r.window.Event('timeupdate',{bubbles:true}));
  });
  const nearby=element(r,'[aria-label="Notes near the playhead"]');
  const times=Array.from(nearby.querySelectorAll('li button span:first-child'),node=>node.textContent);
  assert.deepEqual(times,['0:08','0:12','0:14']);
  const full=element<HTMLDetailsElement>(r,'.chat-notes-disclosure');
  assert.equal(full.open,false);
  const more=nearby.querySelector<HTMLButtonElement>('li:last-child button');
  assert.match(more?.textContent??'',/more/);
  assert.ok(more);
  await r.click(more);
  assert.equal(full.open,true);
});

test('delivered results keep the decision in chat until acceptance or a submitted revision',async t=>{
  const runId='11111111-1111-4111-8111-111111111111', sessionId='22222222-2222-4222-8222-222222222222';
  const result={runId,agentName:'Video Studio',production:null,issues:[],reviewArtifacts:[],artifacts:[],isApprovalHold:false,
    sources:{issues:'ready',artifacts:'ready',session:'ready',evidence:'ready',reviewer_resolutions:'ready'},
    finishedView:{reviewHref:'/review/video'}};
  const props={path:'/runs/video',sent:()=>{}};
  for(const state of ['draft','accepted','submitted']){
    const r=await render('../../../test/fixtures/tukido-chat.tsx',{...props,revisionPilot:{...result,session:{id:sessionId,runId,state}}});
    t.after(()=>r.cleanup());
    const layout=element(r,'.finished-run-layout');
    const card=panel(r).querySelector('.finished-decision');
    assert.equal(layout.getAttribute('data-actions'),'false');
    assert.equal(!!card,state==='draft');
    const link=element(r,'.finished-markup');
    assert.equal(link.getAttribute('href'),'/review/video');
    assert.ok((card||element(r,'.finished-after-result')).contains(link));
    assert.ok(element(r,'.finished-after-result').contains(r.getByText('Versions')));
  }
});

test('Coach explains the Desktop requirement when the browser cannot open a local coaching session', async (t) => {
  const props = { path: '/training/video-studio', sent: () => {} };
  const r = await render('../../../test/fixtures/tukido-chat.tsx', props);
  t.after(() => r.cleanup());
  (r.window as unknown as { process: unknown }).process = { env: { NEXT_PUBLIC_DESKTOP_APP_LIVE: 'true' } };
  await r.rerender({ ...props, coachBrowserAgent: 'video-studio' });
  const coach = element(r, '#tukido-chat-content-Coach');
  assert.match(coach.textContent || '', /Continue in Tukido Desktop/);
  assert.doesNotMatch(coach.textContent || '', /Start private training/);
  const link = coach.querySelector('a');
  assert.ok(link);
  assert.equal(link.getAttribute('href'), 'implexa://training/video-studio');
});
