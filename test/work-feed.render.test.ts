import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {render,type Rendered} from '../lib/test/render.ts';
import {parseProductionResponse} from '../lib/outcome-production.ts';

const capture=JSON.parse(readFileSync(new URL('../lib/test/fixtures/work-live-status.json',import.meta.url),'utf8'));
const outcomeCapture=JSON.parse(readFileSync(new URL('../test-fixtures/generated/outcome-orchestration.json',import.meta.url),'utf8'));
const needs={needGrant:[],missed:[],signIns:[],stalled:[],attentionItems:[],homeAttention:[],pendingReviews:0,homeCount:0,total:0,partial:false,truncated:false,unavailableSources:[]};
const queue={items:[],truncated:false,total:0,visibleCount:0,sources:{review_endpoint:'ready'},live:true};
const base={view:'activity',needs,queue,names:{'video-agent':'Video Studio'},reviewDetails:{},warning:null};
const live={runId:'run-1',requestId:'request-1',scheduledSkillId:null,skillSlug:'video-agent',source:'manual',status:'running',liveness:'alive',since:'2026-11-21T12:00:00Z',headline:'Editing the interview',currentStepIndex:2,totalSteps:6,currentStepLabel:'Choosing visuals'};
const result={rootRunId:'root-2',latestRunId:'result-2',slug:'video-agent',reason:'new_result',holdKind:null,judgeVerdict:null,unresolvedIssueCount:2,versionCount:2,lineageAvailable:true,latestAt:'2026-11-20T12:00:00Z'};
const approval={...result,rootRunId:'approval',latestRunId:'approval',reason:'approval',holdKind:'approval_before_action'};
const attention={attentionId:'judge-id',sourceType:'judge_block',sourceId:'judgment',runId:'choice',agentSlug:'video-agent',agentName:'Video Studio',whatHappened:'Private diagnostic wording',requiredAction:'provide_information',actionDetail:'Private diagnostic wording',primaryAction:{kind:'provide_information',targetType:'judge_block',targetId:'judgment',label:'Provide information'},reasons:[],createdAt:'2026-11-21T12:00:00Z',seenAt:null,resolvedAt:null};
const delivered={id:'result-1',skill_slug:'video-agent',status:'completed',ran_at:'2026-11-22T12:00:00Z',outputName:'interview.mp4'};
const feedFile='../work/_components/work-feed.tsx';
const flush=(r:Rendered)=>r.act(()=>new Promise(resolve=>setTimeout(resolve,20)));
const list=(r:Rendered,phase:string)=>Array.from(r.document.querySelectorAll(`.work-rows>li[data-phase="${phase}"]`));
const body=(r:Rendered,phase:string)=>list(r,phase).map(row=>row.textContent).join(' ');
const match=(r:Rendered,phase:string,selector:string)=>list(r,phase).map(row=>row.querySelector(selector)).find(Boolean);
const fetchRows=(rows:unknown[]) => (async()=>Response.json({rows,nextCursor:null})) as typeof fetch;

function overlappingHistory(overlapCount:number){
 const older={...delivered,id:'older-result',outputName:'older-result.mp4'};
 const overlap=Array.from({length:overlapCount},(_,i)=>({...delivered,id:`already-shown-${i}`}));
 const reviewQueue={...queue,items:overlap.map(row=>({...result,rootRunId:row.id,latestRunId:row.id}))};
 const pages=[[delivered],...overlap.map(row=>[row]),[older]];
 const reads:number[]=[];
 const fetch:typeof globalThis.fetch=async input=>{
  const key=new URL(String(input),'https://dashboard.test').searchParams.get('id');
  const index=key?Number(key.replace('page-','')):0;
  reads.push(index);
  assert.ok(pages[index]);
  return Response.json({
   rows:pages[index],
   nextCursor:index<pages.length-1?{id:`page-${index+1}`,ranAt:delivered.ran_at}:null,
  });
 };
 return {fetch,reads,reviewQueue};
}

test('one history click skips already represented runs and keeps them for later display',async()=>{
 const history=overlappingHistory(5);
 const props={...base,queue:history.reviewQueue};
 const r=await render(feedFile,props,{exportName:'WorkList',fetch:history.fetch,backend:()=>({items:[]})});
 try{
  assert.deepEqual(history.reads,[0]);
  await r.click(r.getByText('Load older results'));
  assert.deepEqual(history.reads,[0,1,2,3,4,5,6]);
  assert.equal(match(r,'delivered','a[href="/runs/older-result"]')?.textContent,'Open');
  assert.equal(match(r,'delivered','a[href="/runs/already-shown-0"]')?.textContent,'Review');
  assert.match(r.text(),/reached the end of your results/);
  assert.equal(r.queryByText('Load older results'),null);
  await r.rerender({...props,queue});
  assert.equal(match(r,'delivered','a[href="/runs/already-shown-0"]')?.textContent,'Open');
 }finally{r.cleanup();}
});

test('a fully covered batch stops after eight older pages and the next click continues',async()=>{
 const history=overlappingHistory(8);
 const r=await render(feedFile,{...base,queue:history.reviewQueue},{exportName:'WorkList',fetch:history.fetch,backend:()=>({items:[]})});
 try{
  await r.click(r.getByText('Load older results'));
  assert.deepEqual(history.reads,[0,1,2,3,4,5,6,7,8]);
  assert.match(r.text(),/No additional results in this batch/);
  assert.equal(match(r,'delivered','a[href="/runs/older-result"]'),undefined);
  await r.click(r.getByText('Load older results'));
  assert.deepEqual(history.reads,[0,1,2,3,4,5,6,7,8,9]);
  assert.equal(match(r,'delivered','a[href="/runs/older-result"]')?.textContent,'Open');
  assert.equal(r.queryByText('No additional results in this batch.'),null);
 }finally{r.cleanup();}
});

test('a failed history scan can retry its original cursor without changing visible work',async()=>{
 const history=overlappingHistory(2);
 let failOnce=true;
 const fetch:typeof globalThis.fetch=async(input,init)=>{
  const response=await history.fetch(input,init);
  if(failOnce&&history.reads.at(-1)===2){
   failOnce=false;
   return Response.json({error:'unavailable'},{status:503});
  }
  return response;
 };
 const r=await render(feedFile,{...base,queue:history.reviewQueue},{exportName:'WorkList',fetch,backend:()=>({items:[]})});
 try{
  await r.click(r.getByText('Load older results'));
  assert.deepEqual(history.reads,[0,1,2]);
  assert.equal(match(r,'delivered','a[href="/runs/result-1"]')?.textContent,'Open');
  await r.click(r.getByText('Try again'));
  assert.deepEqual(history.reads,[0,1,2,1,2,3]);
  assert.equal(match(r,'delivered','a[href="/runs/older-result"]')?.textContent,'Open');
 }finally{r.cleanup();}
});

test('one overview sorts activity across statuses and links to the exact decision without performing it',async()=>{
 const interrupted={...attention,attentionId:'stalled-id',sourceType:'stalled_run',sourceId:'interrupted',runId:'interrupted',requiredAction:'continue_work'};
 const r=await render(feedFile,{...base,needs:{...needs,homeAttention:[attention,interrupted],attentionItems:[attention]},
  queue:{...queue,items:[result,approval]},reviewDetails:{'root-2':'2 versions'}},
 {exportName:'WorkList',fetch:fetchRows([delivered,{...delivered,id:'root-2'}]),backend:path=>path.startsWith('/api/v2/scheduled-skills/live')?
  {items:[live,{...live,runId:'choice',requestId:'choice-request',headline:'Choose an opening'},{...live,runId:'queued-with-id',requestId:'queued-request',headline:'Queued next',status:'queued'}]}:{ok:true}});
 try{
  await flush(r);
  assert.deepEqual(Array.from(r.document.querySelectorAll('.work-section h2'),n=>n.textContent),['Recent work']);
  assert.equal(r.document.querySelector('nav[aria-label="Work filters"]'),null);
  assert.deepEqual(Array.from(r.document.querySelectorAll('.work-section-head a'),n=>n.getAttribute('href')),[]);
  const choose=match(r,'needs','a[href^="/runs/choice"]');
  assert.equal(choose?.getAttribute('href'),'/runs/choice?keep=1&attention=1#run-attention-choice');
  assert.equal(choose?.textContent,'Choose');
  assert.match(choose?.className||'',/btn-success/);
  assert.equal(match(r,'needs','a[href="/runs/interrupted?keep=1#run-recovery-interrupted"]')?.textContent,'Open run');
  assert.equal(match(r,'needs','[data-state="interrupted"]')?.textContent,'Interrupted');
  assert.equal(match(r,'needs','a[href^="/runs/approval"]')?.textContent,'Approve');
  assert.doesNotMatch(r.text(),/Private diagnostic wording/);
  assert.equal(r.document.querySelectorAll('.work-item-row button,.work-item-row details,[role="dialog"]').length,0);
  for(const id of ['needs','running','delivered'])for(const row of list(r,id)){
   assert.equal(row.querySelectorAll('a').length,1);
   assert.equal(row.querySelector('.work-row-title a'),null);
  }
  const queuedWithRun=match(r,'running','a[href="/runs/queued-with-id"]');
  assert.ok(queuedWithRun,'an acknowledged reservation must link to its own Run controls');
  assert.doesNotMatch(queuedWithRun.closest('li')?.textContent||'',/Starts next/);
  assert.match(body(r,'running'),/Video Studio · Step 2 of 6 · Choosing visuals/);
  assert.doesNotMatch(body(r,'running'),/Working on your request/);
  assert.equal(match(r,'running','[role="progressbar"]')?.getAttribute('aria-valuenow'),'1');
  assert.deepEqual(list(r,'delivered').map(row=>row.querySelector('a')?.getAttribute('href')),['/runs/result-1','/runs/result-2']);
  assert.deepEqual(list(r,'delivered').map(row=>row.querySelector('a')?.textContent),['Open','Review']);
  assert.deepEqual(Array.from(list(r,'delivered')[1].querySelectorAll('.work-status-label'),node=>node.textContent),['Ready to review']);
  assert.equal(r.document.querySelector('.work-rows li a')?.getAttribute('href'),'/runs/result-1');
  assert.match(list(r,'needs')[0].textContent||'',/Needs you/);
  assert.match(list(r,'running').find(row=>row.textContent?.includes('Editing the interview'))?.textContent||'',/Running/);
  assert.ok(r.calls.backend.every(call=>!call.path.includes('/cancel')&&!call.path.includes('/resolve')));
 }finally{r.cleanup();}
});

test('confirmed stops, failures, and partial deliveries keep their status and exact run link in the activity list',async()=>{
 const failure={...live,runId:'failed-run',requestId:'failed-request',status:'failed',headline:'Failed interview'};
 const stopped={...failure,runId:'stopped-run',requestId:'stop-request',failureReason:'user_cancelled',headline:'Stopped interview'};
 const waiting={...live,runId:'input-run',requestId:'input-request',status:'waiting_approval',reviewStatus:'needs_input',headline:'Supply source footage'};
 const partial={...delivered,id:'partial-result',status:'partial'};
 const r=await render(feedFile,base,{exportName:'WorkList',fetch:fetchRows([partial]),backend:()=>({items:[failure,stopped,waiting]})});
 try{
  await flush(r);
  assert.equal(list(r,'stopped')[0].querySelector('.work-status-label')?.textContent,'Stopped');
  assert.match(body(r,'stopped'),/Stopped by you/);
  assert.equal(match(r,'stopped','a')?.getAttribute('href'),'/runs/stopped-run');
  assert.equal(match(r,'needs','[data-state="failed"]')?.textContent,'Failed');
  assert.equal(match(r,'needs','a[href^="/runs/failed-run"]')?.getAttribute('href'),'/runs/failed-run?keep=1#run-recovery-failed-run');
  assert.equal(match(r,'needs','a[href^="/runs/input-run"]')?.textContent,'Add input');
  assert.equal(match(r,'delivered','[data-state="partial"]')?.textContent,'Partly delivered');
  await r.rerender({...base,view:'needs'});
  assert.equal(r.document.querySelector('a[href^="/runs/stopped-run"]'),null);
 }finally{r.cleanup();}
});

test('unified overview preserves all known rows and legacy filtered links',async()=>{
 const liveRows=Array.from({length:7},(_,i)=>({...live,runId:i===6?null:`run-${i}`,requestId:`request-${i}`,headline:`Run ${i}`,status:i===6?'queued':'running',since:`2026-11-21T12:0${i}:00Z`}));
 const deliveredRows=Array.from({length:7},(_,i)=>({...delivered,id:`result-${10+i}`}));
 const props={...base,needs:{...needs,needGrant:Array.from({length:7},(_,i)=>({slug:`setup-${i}`,name:`Setup ${i}`}))},queue:{...queue,items:[result]}};
 const r=await render(feedFile,props,{exportName:'WorkList',fetch:fetchRows(deliveredRows),backend:path=>path.startsWith('/api/v2/scheduled-skills/live')?{items:liveRows}:{ok:true}});
 try{
  await flush(r);
  assert.deepEqual(['needs','running','delivered'].map(id=>list(r,id).length),[7,7,8]);
  for(const view of ['needs','running','delivered','review']){
   await r.rerender({...props,view});await flush(r);
   assert.equal(r.document.querySelectorAll('.work-section').length,1);
   assert.equal(r.document.querySelector('.work-back')?.getAttribute('href'),'/work');
   assert.equal(r.document.querySelector('.work-section-head a'),null);
   assert.equal(list(r,view==='review'?'delivered':view).length,{needs:7,running:7,delivered:8,review:1}[view]);
  }
  await r.rerender({...props,view:'running'});
  assert.match(list(r,'running')[0]?.textContent||'',/Queued.*Starts next/);
  assert.equal(list(r,'running')[0]?.querySelector('a'),null,'there is no exact run page before a run is created');
  assert.equal(r.calls.backend.filter(call=>call.path.startsWith('/api/v2/scheduled-skills/live')).length,1);
 }finally{r.cleanup();}
});

test('a held plan is visible in Work with one link and no running claim',async()=>{
 const production=parseProductionResponse({ok:true,production:{
  ...outcomeCapture.productions.running, blockers:[{
   reasonCode:'work_training_required',detail:'Finish training in Coach.',agentSlug:'video-agent',
  }],
 }});
 assert.ok(production);
 assert.equal(production.blockers[0].agentSlug,'video-agent');
 const r=await render(feedFile,{...base,productions:{status:'ready',productions:[production]}},
  {exportName:'WorkList',fetch:fetchRows([]),backend:()=>({items:[]})});
 try{
  await flush(r);
  assert.equal(list(r,'running').length,0);
  assert.match(body(r,'needs'),/Finish training in Coach/);
  assert.deepEqual(list(r,'needs').flatMap(row=>Array.from(row.querySelectorAll('a'),a=>a.getAttribute('href'))),
   [`/runs/productions/${production.id}`]);
 }finally{r.cleanup();}
});

test('empty and single-section states keep the page quiet',async()=>{
 const settings={exportName:'WorkList',fetch:fetchRows([])};
 const empty=await render(feedFile,base,{...settings,backend:()=>({items:[]})});
 try{await flush(empty);assert.match(empty.text(),/No work yet\. Pick an agent to start\./);assert.equal(empty.document.querySelector('.work-section'),null);}
 finally{empty.cleanup();}
 const running=await render(feedFile,base,{...settings,backend:()=>({items:[live]})});
 try{await flush(running);assert.deepEqual(Array.from(running.document.querySelectorAll('.work-section h2'),n=>n.id),['work-list-heading']);assert.doesNotMatch(running.text(),/No work yet/);}
 finally{running.cleanup();}
});

test('Running shows its empty state even when unrelated history is limited or unread',async()=>{
 const props={...base,view:'running',needs:{...needs,truncated:true},queue:{...queue,truncated:true}};
 const r=await render(feedFile,props,{exportName:'WorkList',backend:()=>({items:[]})});
 try{
  await flush(r);
  assert.match(r.text(),/No work running right now/);
  assert.doesNotMatch(r.text(),/The full list is longer/);
  await r.rerender({...props,loadingNeeds:true,loadingReview:true});
  assert.match(r.text(),/No work running right now/);
  assert.doesNotMatch(r.text(),/Checking work/);
  await r.rerender({...props,productions:{status:'unavailable'}});
  assert.doesNotMatch(r.text(),/No work running right now/);
  assert.match(r.text(),/Some work couldn’t be checked/);
 }finally{r.cleanup();}
});

test('multi-agent work has a row in the same sections and opens its existing monitor',async()=>{
 const production=parseProductionResponse({ok:true,production:outcomeCapture.productions.running});
 assert.ok(production);
 const blocked={...production,id:'blocked-production',
  children:production.children.map(child=>child.order===0?{...child,finishedAt:'2026-11-29T12:45:00Z'}:child),
  blockers:[{reasonCode:'document_choice_required',detail:'Choose a file'}]};
 const oldWork=Array.from({length:6},(_,i)=>({...attention,runId:`old-work-${i}`}));
 const props={...base,needs:{...needs,homeAttention:oldWork},productions:{status:'ready',productions:[production,blocked]}};
 const r=await render(feedFile,props,{exportName:'WorkList',fetch:fetchRows([]),backend:()=>({items:[]})});
 try{
  await flush(r);
  assert.equal(r.document.querySelectorAll('.work-section').length,1);
  assert.equal(match(r,'needs','li a')?.getAttribute('href'),'/runs/productions/blocked-production');
  assert.equal(match(r,'needs','li a')?.textContent,'Choose');
  assert.equal(list(r,'needs').length,7);
  assert.equal(match(r,'running','li a')?.getAttribute('href'),`/runs/productions/${production.id}`);
 }finally{r.cleanup();}
});

test('an unreadable source never claims empty, and a failing live read can be retried',async()=>{
 let reads=0;
 const r=await render(feedFile,{...base,needs:{...needs,stalled:[{id:'old',slug:'video-agent',name:'Video Studio',at:'2026-11-26T17:45:00Z'}]}},
 {exportName:'WorkList',fetch:fetchRows([]),backend:path=>{
  if(!path.startsWith('/api/v2/scheduled-skills/live'))return {ok:true};
  if(++reads===1)throw new Error('offline');
  return capture.live.body;
 }});
 try{
  await flush(r);
  assert.match(r.text(),/Some work couldn’t be checked/);
  assert.match(r.text(),/Last recorded as interrupted/);
  assert.equal(match(r,'needs','a[href="/runs/old?keep=1#run-recovery-old"]')?.textContent,'Open run');
  assert.doesNotMatch(r.text(),/No work yet/);
  await r.click(r.getByText('Try again'));await flush(r);
  assert.equal(reads,2);
  assert.doesNotMatch(r.text(),/Some work couldn’t be checked|Last recorded as interrupted/);
  for(const id of ['stalled-first','stalled-second','failed-run']){
   assert.equal(match(r,'needs',`a[href="/runs/${id}?keep=1#run-recovery-${id}"]`)?.textContent,'Open run',id);
  }
  assert.match(body(r,'running'),/No recent progress reported/);
  assert.match(body(r,'running'),/Checking progress/);
 }finally{r.cleanup();}
});

test('streamed sources preserve live rows and reuse the same poller',async()=>{
 const r=await render('../../../test/fixtures/work-streaming.tsx',{}, {fetch:fetchRows([]),backend:path=>path.startsWith('/api/v2/scheduled-skills/live')?{items:[live]}:{ok:true}});
 try{
  await flush(r);assert.match(body(r,'running'),/Editing the interview/);assert.match(r.text(),/Checking work/);
  await r.rerender({needs:{...needs,needGrant:[{slug:'grant',name:'Grant agent'}]},review:{queue,names:{},reviewDetails:{},warning:null},
   productions:{status:'absent'}});
  await flush(r);
  assert.match(body(r,'needs'),/Grant/);
  assert.doesNotMatch(r.text(),/Checking work/);
  assert.equal(r.calls.backend.filter(call=>call.path.startsWith('/api/v2/scheduled-skills/live')).length,1);
 }finally{r.cleanup();}
});

test('real background polls keep a focused row and stable order, then show the last known state when offline',async()=>{
 let reads=0, finishUpdate=()=>{},finishOutage=()=>{};
 const update=new Promise<void>(resolve=>{finishUpdate=resolve;});
 const outage=new Promise<void>(resolve=>{finishOutage=resolve;});
 const other={...live,requestId:'request-2',runId:'run-2',since:'2026-11-21T12:01:00Z',headline:'Second run',status:'queued'};
 const third={...live,requestId:'request-3',runId:'run-3',since:'2026-11-21T12:03:00Z',headline:'Third run',status:'queued'};
 const r=await render(feedFile,base,{exportName:'WorkList',fetch:fetchRows([]),backend:path=>{
  if(!path.startsWith('/api/v2/scheduled-skills/live'))return {ok:true};
  if(++reads===1)return {items:[live,other,third]};
  if(reads===2){finishUpdate();return {items:[{...third,status:'running',currentStepIndex:3},other,{...live,since:'2026-11-21T12:02:00Z'}]};}
  finishOutage();throw new Error('offline');
 }});
 try{
  const before=list(r,'running');
  const link=before[0].querySelector('a')!;
  await r.act(()=>link.focus());
  await r.act(()=>update);
  assert.deepEqual(list(r,'running'),before);
  assert.equal(r.document.activeElement,link);
  assert.match(body(r,'running'),/Step 3 of 6/);
  await r.act(()=>outage);
  assert.deepEqual(list(r,'running'),before);
  assert.equal(r.document.activeElement,link);
  assert.match(body(r,'running'),/Last seen running/);
  assert.equal(match(r,'running','[role="progressbar"]')??null,null);
 }finally{r.cleanup();}
});

test('the picker prioritizes recently used agents, caps at six, and only opens normal start and setup links',async()=>{
 const agents=Array.from({length:8},(_,i)=>({slug:`agent-${i}`,name:`Agent ${i}`,source:'generated',ready:i!==7,lastUsed:`2026-11-21T12:0${i}:00Z`}));
 const r=await render('../work/_components/work-start-agents.tsx',{agents});
 try{
  const items=Array.from(r.document.querySelectorAll('.work-start-agents a'));
  assert.deepEqual(items.map(link=>link.textContent?.trim()),['Agent 7','Agent 6','Agent 5','Agent 4','Agent 3','Agent 2','All agents']);
  assert.equal(items[0].getAttribute('href'),'/workflows/agent-7/activate?source=generated');
  assert.equal(items[1].getAttribute('href'),'/workflows/agent-6?source=generated&run=1');
  assert.equal(r.calls.backend.length,0);
  await r.rerender({agents:[]});
  assert.equal(r.document.querySelector('.work-start-agents'),null);
  assert.deepEqual(Array.from(r.document.querySelectorAll('a'),link=>link.getAttribute('href')),['/create','/workflows?tab=rent']);
 }finally{r.cleanup();}
});

test('setup questions appear in Work and combine with an existing setup action for the same agent',async t=>{
 const r=await render(feedFile,{...base,needs:{
  ...needs,needGrant:[{slug:'grant',name:'Grant agent'}],
  setupQuestions:[{slug:'grant',name:'Grant agent',count:2},{slug:'question',name:'Question agent',count:1}],
 }},{exportName:'WorkList',fetch:fetchRows([]),backend:()=>({items:[]})});
 t.after(()=>r.cleanup());
 await flush(r);
 assert.equal(list(r,'needs').length,2);
 const grant=match(r,'needs','a[href="/workflows/grant/activate"]');
 assert.match(grant?.closest('li')?.textContent||'',/2 setup questions/);
 const question=match(r,'needs','a[href="/workflows/question?tab=setup#agent-setup"]');
 assert.equal(question?.textContent,'Answer');
});

test('Work uses the same recorded project check on active and stalled runs', async () => {
  const { live } = JSON.parse(readFileSync(new URL('../lib/test/fixtures/run-project-checks.json', import.meta.url), 'utf8'));
  for (const { card } of [live.running, live.stalled]) {
    const r = await render(feedFile, base, {
      exportName: 'WorkList', fetch: fetchRows([]), backend: () => ({ items: [card] }),
    });
    try {
      await flush(r);
      assert.match(r.text(), /A protected project dependency changed/);
      assert.doesNotMatch(r.text(), /No progress was confirmed|No recent progress reported/);
      assert.match(r.document.querySelector('a[href*="' + card.runId + '"]')?.getAttribute('href') ?? '', /^\/runs\//);
    } finally { r.cleanup(); }
  }
});

import judge from '../test-fixtures/generated/production-judge.json' with {type:'json'};

test('team reviews in progress stay out of Needs you while repair and review holds require attention', async t => {
 const r=await render(feedFile,base,{exportName:'WorkList',fetch:fetchRows([]),backend:()=>({items:[]})});
 t.after(r.cleanup);
 for(const kind of ['pending','repair','review','unavailable'] as const){
  const production={...judge.monitor,blockers:[judge[kind]]};
  await r.rerender({...base,productions:{status:'ready',productions:[production]}});
  const active=kind==='pending';
  assert.equal(list(r,active?'needs':'running').length,0);
  assert.equal(list(r,'delivered').length,0);
  assert.ok(body(r,active?'running':'needs').includes(judge[kind].detail));
 }
});
