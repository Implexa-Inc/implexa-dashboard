import assert from 'node:assert/strict';
import {test} from 'node:test';
import {render, type Rendered} from '../lib/test/render.ts';

const element = <T extends HTMLElement>(r: Rendered, selector: string) => {
  const result = r.document.querySelector<T>(selector);
  assert.ok(result, selector);
  return result;
};
const tab = (r: Rendered, label: string) => element(r, `[data-chat-tab="${label}"]`);
const panel = (r: Rendered) => element(r, '#tukido-chat-panel');
const launcher = (r: Rendered) => element(r, '.tukido-chat-launcher');
const currentDraft = (r: Rendered) => element<HTMLInputElement>(r, 'section[role=tabpanel]:not([hidden]) input');
async function type(r: Rendered, value: string, input = currentDraft(r)) {
  await r.act(() => {
    Object.getOwnPropertyDescriptor(r.window.HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new r.window.Event('input', {bubbles:true}));
  });
}
const ctl = (r: Rendered, name: string) => element(r, `button[aria-label="${name}"]`);

test('background work does not open chat, switch a tab, or retarget a private draft', async t => {
  const messages: Array<[string, string]> = [];
  const props = {path:'/training/first', coach:'First agent', run:'Run 1', sent:(subject: string, note: string) => messages.push([subject, note])};
  const r = await render('../../../test/fixtures/tukido-chat.tsx', props);
  t.after(() => r.cleanup());
  assert.equal(panel(r).hidden, true);
  await r.rerender({...props, count:3});
  assert.equal(panel(r).hidden, true);
  assert.match(launcher(r).textContent!, /3/);
  await r.click(launcher(r));
  assert.equal(tab(r, 'Coach').getAttribute('aria-selected'), 'true');
  assert.equal(tab(r, 'Coach').querySelector('[aria-label="2 coaching decisions"]')?.textContent, '2');
  await type(r, 'Private draft');
  currentDraft(r).focus();
  await r.rerender({...props, count:4});
  assert.equal(tab(r, 'Coach').getAttribute('aria-selected'), 'true');
  assert.equal(r.document.activeElement, currentDraft(r));
  assert.equal(tab(r, 'Work').querySelector('[aria-label="4 items need attention"]')?.textContent, '4');
  await r.click(tab(r, 'Work'));
  assert.equal(tab(r, 'Work').getAttribute('aria-selected'), 'true');
  const revision = element<HTMLInputElement>(r,'#run-revision input');
  assert.equal(revision.value, 'Suggested edit');
  await type(r, '', revision);
  await r.click(tab(r, 'Coach'));
  assert.equal(currentDraft(r).value, 'Private draft');
  await r.rerender({...props, path:'/training/second', coach:'Second agent'});
  assert.equal(currentDraft(r).value, '');
  await type(r, 'Another agent note');
  await r.click(element(r, '#tukido-chat-content-Coach button'));
  assert.deepEqual(messages, [['Second agent', 'Another agent note']]);
  await r.rerender(props);
  assert.equal(currentDraft(r).value, 'Private draft');
  await r.click(tab(r, 'Work'));
  assert.equal(revision.value, '', 'clearing a suggestion remains an explicit blank draft');
  await r.rerender({...props, owner:'different-owner'});
  await r.click(launcher(r));
  assert.equal(currentDraft(r).value, '', 'an account switch discards the prior owner’s unsent draft');
});

test('keyboard resizing, floating and closing keep the same run action and draft', async t => {
  const r = await render('../../../test/fixtures/tukido-chat.tsx', {path:'/runs/one', run:'Current result', sent:()=>{}});
  t.after(() => r.cleanup());
  await r.click(launcher(r));
  assert.equal(tab(r, 'Work').getAttribute('aria-selected'), 'true');
  const input = element<HTMLInputElement>(r,'#run-revision input');
  await type(r, 'Keep this note', input);
  const separator = element(r, '[role="separator"]');
  await r.act(() => separator.dispatchEvent(new r.window.KeyboardEvent('keydown', {key:'ArrowLeft', bubbles:true})));
  assert.equal(separator.getAttribute('aria-valuenow'), '400');
  await r.click(r.getByText(/^Float$/));
  assert.equal(panel(r).closest('[data-chat-mode]')?.getAttribute('data-chat-mode'), 'popover');
  assert.equal(element(r,'#run-revision input'), input);
  await r.click(ctl(r, 'Close chat'));
  assert.equal(panel(r).hidden, true);
  assert.equal(r.document.activeElement, launcher(r));
  await r.click(launcher(r));
  assert.equal(element(r,'#run-revision input'), input);
  assert.equal(input.value, 'Keep this note');
  assert.deepEqual(JSON.parse(r.window.localStorage.getItem('tukido.chat-layout:owner')!), {mode:'popover', width:400});
  assert.doesNotMatch(JSON.stringify(Object.entries(r.window.localStorage)), /Keep this note/);
  await r.act(() => tab(r, 'Work').dispatchEvent(new r.window.KeyboardEvent('keydown', {key:'ArrowRight', bubbles:true})));
  assert.equal(tab(r, 'Coach').getAttribute('aria-selected'), 'true');
});

test('moving between product areas follows the page without opening chat or losing a draft', async t => {
  const props = {path:'/training/video', coach:'Video agent', sent:()=>{}};
  const r = await render('../../../test/fixtures/tukido-chat.tsx', props);
  t.after(() => r.cleanup());
  await r.click(launcher(r));
  await type(r,'Keep this coaching draft');
  await r.rerender({...props,path:'/runs/example',run:'Running job',coach:undefined});
  assert.equal(tab(r,'Work').getAttribute('aria-selected'),'true');
  await r.rerender({...props,path:'/settings',coach:undefined});
  assert.equal(tab(r,'Work').getAttribute('aria-selected'),'true','an account page retains the current section');
  await r.rerender(props);
  assert.equal(tab(r,'Coach').getAttribute('aria-selected'),'true');
  assert.equal(currentDraft(r).value,'Keep this coaching draft');
  await r.click(ctl(r,'Close chat'));
  await r.rerender({...props,path:'/workflows',coach:undefined});
  assert.equal(panel(r).hidden,true);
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
  assert.equal(panel(r).hidden, true);
  const canvas = element(r, '[aria-label="Agent plan"]');
  assert.match(canvas.textContent!, /Video editor/);
  const buildCard=element(r,'[aria-label="Build actions"]');
  assert.ok(canvas.contains(buildCard));
  assert.match(buildCard.querySelector('button.btn-primary')?.textContent ?? '', /Build this agent/);
  assert.ok(buildCard.contains(r.getByText('Copy to a new draft')));
  assert.ok(buildCard.contains(r.getByText('Draft history')));
  assert.equal(Array.from(r.document.querySelectorAll('button')).filter(b => b.textContent === 'Build this agent').length, 1);
  await r.click(r.getByText('Open Build chat'));
  assert.equal(tab(r, 'Build').getAttribute('aria-selected'), 'true');
  assert.equal(r.document.querySelectorAll('#tukido-chat-content-Build textarea').length, 1);
  await r.click(r.getByText(/^Float$/));
  await r.click(r.getByText(/^View plan$/));
  assert.equal(panel(r).hidden, true);
  assert.equal(r.document.activeElement, canvas);
  await r.click(launcher(r));
  await r.rerender({...props, path:'/workflows'});
  assert.match(element(r, '#tukido-chat-content-Build').textContent!, /Video editor/);
  assert.equal(requests.filter(path => path === '/api/agents/creation-draft').length, 1);
  assert.ok(!requests.includes('/api/agents/create'));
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
  const canvas=element(r,'[aria-label="Agent plan"]');
  assert.equal(canvas.querySelector('.workspace-columns')?.getAttribute('data-actions'),'false');
  assert.equal(canvas.querySelector('[aria-label="Build actions"]'),null);
  await r.click(r.getByText('Open Build chat'));
  assert.ok(panel(r).querySelector('select[aria-label="Saved drafts"]'));
});

test('Work chat follows the current run and its link focuses the existing action on that page', async t => {
  const messages: Array<[string, string]> = [];
  const original = {path:'/runs/one', run:'Revision', sent:(subject: string, note: string) => messages.push([subject, note])};
  const r = await render('../../../test/fixtures/tukido-chat.tsx', original);
  t.after(() => r.cleanup());
  assert.equal(panel(r).hidden,true);
  await type(r, 'Edit this', element<HTMLInputElement>(r,'#run-revision input'));
  await r.click(launcher(r));
  const revisionLink = element(r,'#tukido-chat-content-Work a');
  assert.equal(revisionLink.getAttribute('href'),'#run-revision');
  await r.click(revisionLink);
  assert.equal(r.document.activeElement,element(r,'#run-revision'));
  await r.rerender({...original,path:'/runs/two',extraRun:'Approval'});
  assert.equal(r.document.querySelectorAll('#tukido-chat-content-Work input').length, 0);
  assert.match(element(r, '#tukido-chat-content-Work .tukido-chat-subject').textContent!, /Approval/);
  assert.equal(r.document.querySelector('#run-revision'),null);
  const decision = element<HTMLInputElement>(r,'#run-decision input');
  assert.equal(decision.value, '');
  await r.click(r.getByText(/^Float$/));
  await r.click(element(r,'#tukido-chat-content-Work a[href="#run-decision"]'));
  assert.equal(panel(r).hidden,true);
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
  const composer = element<HTMLTextAreaElement>(r,'[aria-label="Agent plan"] textarea');
  assert.equal(panel(r).hidden,true);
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
  assert.equal(tab(r,'Work').getAttribute('aria-selected'),'true');
  assert.equal(element(r,'#outcome-goal'),planner);
  assert.equal(panel(r).querySelector('a[href="/work/start"]'),null);
  assert.equal(r.document.querySelectorAll('#outcome-goal').length,1);
});

for (const leaveWorkspace of [false,true]) test(leaveWorkspace
  ? 'a late Build reply adds a badge alongside pending work without opening chat on the next page'
  : 'a new agent starts in the workspace and the first saved reply opens the same draft in Build chat', async t => {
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
  const workspace = element(r,'[aria-label="Agent plan"]');
  const input = element<HTMLTextAreaElement>(r,'[aria-label="Agent plan"] textarea');
  assert.equal(panel(r).hidden,true);
  assert.ok(workspace.querySelector('select[aria-label="Saved drafts"]'));
  assert.equal(panel(r).querySelector('textarea'),null);
  await r.click(launcher(r));
  assert.equal(workspace.querySelector('textarea'),input);
  assert.equal(panel(r).querySelector('textarea'),null);
  await r.click(ctl(r,'Close chat'));
  await r.act(() => {
    Object.getOwnPropertyDescriptor(r.window.HTMLTextAreaElement.prototype,'value')!.set!.call(input,goal);
    input.dispatchEvent(new r.window.Event('input',{bubbles:true}));
  });
  await r.click(element(r,'[aria-label="Agent plan"] button[aria-label="Send message"]'));
  assert.deepEqual(writes,[goal]);
  if (leaveWorkspace) await r.rerender({...props,path:'/work'});
  await r.act(()=>returnReply?.());
  assert.equal(panel(r).hidden,leaveWorkspace);
  if (leaveWorkspace) {
    assert.ok(launcher(r).querySelector('[aria-label="Build update"]'));
    assert.ok(launcher(r).querySelector('[aria-label="3 items need attention"]'));
    await r.click(launcher(r));
    assert.equal(tab(r,'Work').getAttribute('aria-selected'),'true');
    assert.ok(tab(r,'Build').querySelector('[aria-label="New build update"]'));
    await r.click(tab(r,'Build'));
  } else {
    assert.equal(workspace.querySelector('textarea'),null);
  }
  assert.match(element(r,'#tukido-chat-content-Build').textContent ?? '',/Which output do you want\?/);
  assert.equal(r.document.querySelectorAll('textarea').length,1);
});

test('a recommended build asks its actual question in Build and carries the existing schedule', async t => {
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
  assert.equal(tab(r,'Build').getAttribute('aria-selected'),'true');
  assert.match(panel(r).textContent!,/Which inbox/);
  assert.equal(r.document.querySelector('[role="dialog"]'),null);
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
  assert.equal(panel(r).hidden, true);
  assert.equal(launcher(r).querySelector('[aria-label="3 items need attention"]')?.textContent, '3');
  const choice = element(r,'[aria-label="Choose a file"]');
  const select = element(r,'[aria-label="Choose a file"] select');
  assert.match(select.textContent!, /Opening B.md/);
  await r.click(launcher(r));
  assert.equal(tab(r, 'Work').getAttribute('aria-selected'), 'true');
  await r.click(element(r,'#tukido-chat-content-Work a'));
  assert.equal(r.document.activeElement,choice);
  assert.equal(r.document.querySelector('#tukido-chat-content-Work select'),null);
  assert.equal((r.getByText('Use this file') as HTMLButtonElement).disabled, true);
});

test('Work chat offers one next action when no run is open', async (t) => {
  const props = { path: '/work', sent: () => {} };
  const r = await render('../../../test/fixtures/tukido-chat.tsx', props);
  t.after(() => r.cleanup());
  await r.click(launcher(r));
  const work = element(r, '#tukido-chat-content-Work');
  assert.equal(work.querySelector('a')?.getAttribute('href'), '/work/start');
  assert.equal(work.querySelectorAll('a').length, 1);
  await r.rerender({ ...props, count: 2 });
  assert.equal(tab(r, 'Work').getAttribute('aria-selected'), 'true');
  assert.match(work.querySelector('a')?.textContent || '', /View work that needs you/);
  assert.equal(work.querySelectorAll('a').length, 1);
});

test('revision chat saves an exact timestamp and leaves the only Run revision action beside the video', async t => {
  const runId='11111111-1111-4111-8111-111111111111', artifactId='22222222-2222-4222-8222-222222222222';
  const sessionId='33333333-3333-4333-8333-333333333333', issueId='44444444-4444-4444-8444-444444444444';
  const requests:Record<string,unknown>[]=[];
  const revisionPilot = {
    revisionChatPilot:true, runMarkup:true, runId, agentName:'Video Studio', production:null,
    session:null, issues:[], reviewArtifacts:[], isApprovalHold:false, initialArtifactId:artifactId, currentVersionLabel:'Original',
    sources:{issues:'ready',artifacts:'ready',session:'ready',evidence:'ready',reviewer_resolutions:'ready',review_artifacts:'ready'},
    artifacts:[{id:artifactId,runId,relativePath:'out/review.mp4',role:'final_output',status:'validated',sha256:'a'.repeat(64),sizeBytes:100,validatedAt:'2026-11-28T12:00:00Z'}],
  };
  const r = await render('../../../test/fixtures/tukido-chat.tsx',{path:'/review/video',revisionPilot,sent:()=>{}},{
    bridge:{
      createArtifactPreview:async()=>({ok:true,url:`implexa-artifact://preview/${'a'.repeat(32)}`}),
      revokeArtifactPreview:async()=>{},
    },
    fetch:async(raw,init)=>{
      if(!String(raw).endsWith('/api/review'))return Response.json({ok:true});
      const payload=JSON.parse(String(init?.body));
      requests.push(payload);
      if(payload.action==='ensure_session')return Response.json({ok:true,session:{id:sessionId,runId,state:'draft',selectedArtifactId:artifactId}});
      if(payload.action==='create_issue')return Response.json({ok:true,issue:{...payload,id:issueId,runId,status:'draft',createdAt:'2026-11-28T12:00:00Z'}});
      return Response.json({ok:false});
    },
  });
  t.after(()=>r.cleanup());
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
  assert.equal(workspace.hasAttribute('data-revision-action'),true);
  assert.equal(preview.parentElement,workspace);
  assert.ok(preview.classList.contains('revision-pilot-action'));
  assert.match(preview.textContent ?? '',/Original.*08:34.*Cover the webcam error.*None requested/);
  const runButton=r.getByText(/^Run revision$/);
  assert.ok(preview.contains(runButton) && !work.contains(runButton));
  assert.equal(r.queryAllByText(/^Run revision$/).length,1);
  assert.equal((runButton as HTMLButtonElement).disabled,false);
});

test('delivered results use a decision card until acceptance or a submitted revision',async t=>{
  const runId='11111111-1111-4111-8111-111111111111', sessionId='22222222-2222-4222-8222-222222222222';
  const result={runId,agentName:'Video Studio',production:null,issues:[],reviewArtifacts:[],artifacts:[],isApprovalHold:false,
    sources:{issues:'ready',artifacts:'ready',session:'ready',evidence:'ready',reviewer_resolutions:'ready'},
    finishedView:{reviewHref:'/review/video'}};
  const props={path:'/runs/video',sent:()=>{}};
  for(const state of ['draft','accepted','submitted']){
    const r=await render('../../../test/fixtures/tukido-chat.tsx',{...props,revisionPilot:{...result,session:{id:sessionId,runId,state}}});
    t.after(()=>r.cleanup());
    const layout=element(r,'.finished-run-layout');
    const card=layout.querySelector('.finished-decision');
    assert.equal(layout.getAttribute('data-actions'),String(state==='draft'));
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
  await r.click(r.getByText('Coach in chat'));
  const coach = element(r, '#tukido-chat-content-Coach');
  assert.match(coach.textContent || '', /Continue in Tukido Desktop/);
  assert.doesNotMatch(coach.textContent || '', /Start private training/);
  const link = coach.querySelector('a');
  assert.ok(link);
  assert.equal(link.getAttribute('href'), 'implexa://training/video-studio');
});
