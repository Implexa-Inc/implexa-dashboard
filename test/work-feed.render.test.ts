import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {render} from '../lib/test/render.ts';

const liveStatusCapture=JSON.parse(readFileSync(new URL('../lib/test/fixtures/work-live-status.json',import.meta.url),'utf8'));
const emptyNeeds={needGrant:[],missed:[],signIns:[],stalled:[],attentionItems:[],homeAttention:[],pendingReviews:0,homeCount:0,total:0,partial:false,truncated:false,unavailableSources:[]};
const queue={items:[],truncated:false,total:0,visibleCount:0,sources:{review_endpoint:'ready'},live:true};
const base={view:'activity',needs:emptyNeeds,queue,names:{},reviewDetails:{},warning:null};
const live={runId:'running-id',requestId:'running-request',scheduledSkillId:null,skillSlug:'video-agent',source:'manual',status:'running',liveness:'alive',since:'2026-11-21T12:00:00Z',headline:'A real run title',currentStepIndex:2,totalSteps:6,currentStepLabel:'Choosing visuals'};
const fetchSummary=(async()=>Response.json({rows:[],nextCursor:null})) as typeof fetch;

async function flush(r:Awaited<ReturnType<typeof render>>){await r.act(async()=>{await new Promise(resolve=>setTimeout(resolve,20));});}

test('Work composes one counted list with source-specific actions and the original Stop confirmation',async()=>{
 const judge={attentionId:'judge-id',sourceType:'judge_block',sourceId:'judgment',runId:'running-id',agentSlug:'video-agent',agentName:'Video agent',whatHappened:'A decision is needed',requiredAction:'provide_information',actionDetail:'Choose the next treatment',primaryAction:{kind:'provide_information',targetType:'judge_block',targetId:'judgment',label:'Provide information'},reasons:[],createdAt:null,seenAt:null,resolvedAt:null};
 const r=await render('../work/_components/work-feed.tsx',{...base,needs:{...emptyNeeds,needGrant:[{slug:'grant-agent',name:'Grant agent',reason:'Connect this account'}],homeAttention:[judge]}},{exportName:'WorkList',fetch:fetchSummary,backend:path=>path.startsWith('/api/v2/scheduled-skills/live')?{items:[live]}:{ok:true}});
 try{
  await flush(r);
  assert.equal(r.document.querySelectorAll('[aria-label="Work items"] .work-item-row').length,2,'Judge/live aliases are one row; setup remains a separate action');
  assert.equal(r.document.querySelectorAll('[aria-label="Work items"] .work-row-title').length,2);
  assert.ok(r.document.querySelector('a[href="/workflows/grant-agent/activate"]'));
  assert.ok(r.queryByText('Provide information'));
  assert.equal(r.document.querySelector('.work-agent-at-desk'),null,'a pending decision suppresses motion for the same run');
  const stop=r.document.querySelector('button[aria-label="Stop this run"]');assert.ok(stop,'deduplication retains the live Stop control');
  await r.click(stop!);
  assert.ok(r.queryByText('Stop this run?'));
  assert.equal(r.calls.backend.filter(call=>call.path.endsWith('/cancel')).length,0,'opening the dialog does not stop anything');
  const active=r.document.querySelector('[aria-label="Work filters"] a[aria-current="page"]');
  assert.match(active?.textContent||'',/Active\s*2/);
  assert.ok(r.document.querySelector('a[href="/work?view=running"]'));
 }finally{r.cleanup();}
});

test('Work review rows deduplicate root/latest live aliases and preserve their controls',async()=>{
 const item={rootRunId:'root-id',latestRunId:'running-id',slug:'video-agent',reason:'new_result',holdKind:null,judgeVerdict:null,unresolvedIssueCount:2,versionCount:2,lineageAvailable:true,latestAt:null};
 const r=await render('../work/_components/work-feed.tsx',{...base,view:'review',queue:{...queue,items:[item]},names:{'video-agent':'Video agent'},reviewDetails:{'root-id':'2 versions · 2 open issues'}},{exportName:'WorkList',fetch:fetchSummary,backend:path=>path.startsWith('/api/v2/scheduled-skills/live')?{items:[live]}:{ok:true}});
 try{
  await flush(r);
  assert.equal(r.document.querySelectorAll('[aria-label="Work items"] .work-item-row').length,1);
  assert.ok(r.document.querySelector('.work-row-actions > a[href="/runs/running-id"]'));
  assert.ok(r.document.querySelector('button[aria-label="Stop this run"]'));
  assert.match(r.text(),/2 versions · 2 open issues/);
 }finally{r.cleanup();}
});

test('Work never claims all-clear while live work is loading or unreadable',async()=>{
 let release:(value:unknown)=>void=()=>{};
 const pending=new Promise(resolve=>{release=resolve;});
 const r=await render('../work/_components/work-feed.tsx',base,{exportName:'WorkList',fetch:fetchSummary,backend:path=>path.startsWith('/api/v2/scheduled-skills/live')?pending:{ok:true}});
 try{
  assert.equal(!!r.queryByText('No active agent runs right now'),false);
  await r.act(async()=>{release({items:[]});});await flush(r);
  assert.ok(r.queryByText('No active agent runs right now'));
 }finally{r.cleanup();}
 const failed=await render('../work/_components/work-feed.tsx',{...base,view:'needs',needs:{...emptyNeeds,partial:true}},{exportName:'WorkList',fetch:fetchSummary,backend:()=>{throw new Error('offline');}});
 try{
  await flush(failed);
  assert.equal(!!failed.queryByText('Nothing needs you right now'),false);
  assert.match(failed.text(),/Live status is unavailable/);
  assert.match(failed.text(),/Some actions may be missing/);
 }finally{failed.cleanup();}
});

test('live work renders while server sources are pending; later streamed actions fill the same list',async()=>{
 const r=await render('../../../test/fixtures/work-streaming.tsx',{}, {fetch:fetchSummary,backend:path=>path.startsWith('/api/v2/scheduled-skills/live')?{items:[live]}:{ok:true}});
 try{
  await flush(r);
  assert.match(r.text(),/A real run title/,'live progress does not wait for a slow server action or review source');
  assert.match(r.text(),/Step 2 of 6 · Choosing visuals/);
  assert.match(r.text(),/Checking actions and reviews/);
  assert.doesNotMatch(r.text(),/Some work couldn’t be checked|No active agent runs/,'loading is not a failed or empty read');
  const props={needs:{...emptyNeeds,needGrant:[{slug:'grant-agent',name:'Grant agent',reason:'Connect this account'}]},review:{queue,names:{},reviewDetails:{},warning:null}};
  await r.rerender(props);await flush(r);
  assert.equal(r.document.querySelectorAll('[aria-label="Work items"] .work-item-row').length,1);
  assert.equal(r.document.querySelectorAll('.work-running-summary li').length,1);
  assert.match(r.text(),/A real run title/);
  assert.ok(r.document.querySelector('a[href="/workflows/grant-agent/activate"]'));
  assert.doesNotMatch(r.text(),/Checking actions and reviews/);
  assert.equal(r.calls.backend.filter(call=>call.path.startsWith('/api/v2/scheduled-skills/live')).length,1,'streaming a source does not mount another live poller');
 }finally{r.cleanup();}
});

test('Needs-you rows sort newest first and the live feed supersedes its startup snapshot',async()=>{
 const judge={attentionId:'old',sourceType:'judge_block',sourceId:'judgment',runId:'old-judge',agentSlug:'old-video-agent',agentName:'old-video-agent',whatHappened:'Internal verification detail with TOOL_KEY and frozen proof',requiredAction:'provide_information',actionDetail:'Raw internal detail',primaryAction:{kind:'provide_information',targetType:'judge_block',targetId:'judgment',label:'Provide information'},reasons:[],createdAt:'2026-11-20T12:00:00Z',seenAt:null,resolvedAt:null};
 const needs={...emptyNeeds,homeAttention:[judge],stalled:[{id:'new-stall',slug:'new-video-agent',name:'new-video-agent',at:'2026-11-21T12:00:00Z'},{id:'running-id',slug:'video-agent',name:'Video agent',at:'2026-11-21T12:00:00Z'}]};
 const r=await render('../work/_components/work-feed.tsx',{...base,view:'needs',needs},{exportName:'WorkList',fetch:fetchSummary,backend:path=>path.startsWith('/api/v2/scheduled-skills/live')?{items:[{...live,status:'needs_attention',since:'2026-11-21T13:00:00Z'}]}:{ok:true}});
 try{
  await flush(r);
  const titles=Array.from(r.document.querySelectorAll('[aria-label="Work items"] .work-row-title')).map(node=>node.textContent);
  assert.deepEqual(titles,['A real run title','Old Video Agent']);
  assert.equal(r.document.querySelector('a[href="/runs/new-stall"]'),null);
  const subs=Array.from(r.document.querySelectorAll('.work-row-sub')).map(node=>node.textContent).join(' ');
  assert.doesNotMatch(subs,/TOOL_KEY|frozen proof|Raw internal detail/);
  assert.match(subs,/needs information/);
  assert.match(r.document.querySelector('.work-row-details')?.textContent||'',/Internal verification detail|This run stopped/);
  const inputAction=Array.from(r.document.querySelectorAll('button')).find(node=>node.textContent==='Provide information');
  assert.ok(inputAction?.className.includes('btn-outline'));
 }finally{r.cleanup();}
});

test('Work renders the producer’s distinct interruptions and refreshes status after an outage',async()=>{
 let liveReads=0;
 const needs={...emptyNeeds,stalled:[{id:'recovered-interruption',slug:'synthetic-video-agent',name:'Video agent',at:'2026-11-26T17:45:00Z'}]};
 // Synthetic server-component props model a review snapshot from before the
 // failure. The live status that overrides it comes from the actual producer.
 const outstanding={rootRunId:'failed-run',latestRunId:'failed-run',slug:'synthetic-video-agent',reason:'new_result',
  holdKind:null,judgeVerdict:null,unresolvedIssueCount:0,versionCount:1,lineageAvailable:true,latestAt:null};
 const r=await render('../work/_components/work-feed.tsx',{...base,needs,queue:{...queue,items:[outstanding]}},{exportName:'WorkList',fetch:fetchSummary,backend:path=>{
  if(!path.startsWith('/api/v2/scheduled-skills/live'))throw new Error('Unexpected read '+path);
  if(++liveReads===1)throw new Error(liveStatusCapture.unavailable.body.error);
  return liveStatusCapture.live.body;
 }});
 try{
  await flush(r);
  assert.match(r.text(),/Live status is unavailable/);
  assert.match(r.text(),/Last recorded as stalled/);
  assert.equal(r.document.querySelector('.work-row-actions > a[href="/runs/failed-run"]')?.textContent,'Open run');
  const button=r.getByText('Try again');
  await r.click(button);await flush(r);
  assert.equal(liveReads,2);
  assert.doesNotMatch(r.text(),/Live status is unavailable|Last recorded as stalled/);
  assert.equal(r.document.querySelector('.work-agent-at-desk'),null,'the captured quiet run and interruptions are still');
  assert.equal(r.document.querySelector('.work-row-actions > a[href="/runs/failed-run"]')?.textContent,'Check run');
  for(const id of ['stalled-first','stalled-second','failed-run','quiet-run']){
   assert.ok(r.document.querySelector(`a[href="/runs/${id}"]`),id);
  }
  for(const id of ['recovered-interruption','dismissed-interruption']){
   assert.equal(r.document.querySelector(`a[href="/runs/${id}"]`),null,id);
  }
  const rows=Array.from(r.document.querySelectorAll('[aria-label="Work items"] .work-item-row'));
  for(const id of ['stalled-first','stalled-second']){
   assert.match(rows.find(row=>row.querySelector(`a[href="/runs/${id}"]`))?.textContent||'',/Stalled/);
  }
  assert.match(rows.find(row=>row.querySelector('a[href="/runs/failed-run"]'))?.textContent||'',/Failed/);
  assert.match(r.document.querySelector('.work-running-summary a[href="/runs/quiet-run"]')?.textContent||'',/No recent progress reported/);
 }finally{r.cleanup();}
});

test('row times are compact relative labels or short dates, with the precise timestamp retained',async()=>{
 const iso=new Date(Date.now()-10*60_000).toISOString();
 const r=await render('local-time.tsx',{iso});
 try{
  await flush(r);assert.match(r.text(),/10 min ago/);assert.equal(r.document.querySelector('time')?.dateTime,iso);
  await r.rerender({iso:'2025-04-03T12:00:00Z'});await flush(r);assert.equal(r.text(),'Apr 3');
 }finally{r.cleanup();}
});

test('the already-loaded caller names are shared with review and recent-result rows',async()=>{
 const r=await render('../work/_components/work-feed.tsx',{...base,needs:{...emptyNeeds,agentNames:{'private-video-agent':'My private studio'}}},{exportName:'WorkList',fetch:(async()=>Response.json({rows:[{id:'delivered',skill_slug:'private-video-agent',status:'completed',ran_at:'2026-11-21T12:00:00Z'}],nextCursor:null})) as typeof fetch,backend:()=>({items:[]})});
 try{
  await flush(r);
  const recent=r.document.querySelector('[aria-label="Recently delivered"] .work-row-title');assert.equal(recent?.textContent,'My private studio');
 }finally{r.cleanup();}
});

test('status headlines stay in folded details while Work titles identify the agent',async()=>{
 const headline='Needs you: semantic review at stage 5';
 const r=await render('../work/_components/work-feed.tsx',{...base,names:{'video-agent':'My Video Studio'}},{exportName:'WorkList',fetch:fetchSummary,backend:path=>path.startsWith('/api/v2/scheduled-skills/live')?{items:[{...live,status:'needs_attention',headline}]}:{ok:true}});
 try{
  await flush(r);
  assert.equal(r.document.querySelector('.work-row-title')?.textContent,'My Video Studio');
  assert.match(r.document.querySelector('.work-row-details')?.textContent||'',/Needs you: semantic review at stage 5/);
  assert.equal(r.document.querySelector('[aria-label="Work items"] .btn-primary'),null);
 }finally{r.cleanup();}
});

test('the running highlight uses one live reader and stays visible on every Work filter',async()=>{
 const r=await render('../work/_components/work-feed.tsx',base,{exportName:'WorkList',fetch:fetchSummary,backend:path=>path.startsWith('/api/v2/scheduled-skills/live')?{items:[live]}:{ok:true}});
 try {
  await flush(r);
  for (const view of ['activity','running','needs','review','delivered']){
   await r.rerender({...base,view});
   const summary=r.document.querySelector('section[aria-labelledby="work-running-heading"]');
   assert.match(summary?.textContent||'',/Running agents.*A real run title.*Video Agent/);
   assert.equal(summary?.querySelector('a')?.getAttribute('href'),'/runs/running-id');
   assert.equal(summary?.querySelector('.work-agent-at-desk')?.getAttribute('aria-hidden'),'true');
   assert.equal(summary?.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')??null,view==='running'?'1':null);
  }
  assert.equal(r.calls.backend.filter(call=>call.path.startsWith('/api/v2/scheduled-skills/live')).length,1);
 } finally {r.cleanup();}
});

test('a queued request is visible without the working animation',async()=>{
 const r=await render('../work/_components/work-feed.tsx',base,{exportName:'WorkList',fetch:fetchSummary,
  backend:path=>path.startsWith('/api/v2/scheduled-skills/live')?{items:[{...live,status:'queued',runId:null,liveness:null}]}:{ok:true}});
 try{
  await flush(r);
  const summary=r.document.querySelector('section[aria-labelledby="work-running-heading"]');
  assert.match(summary?.textContent||'',/Queued/);
  assert.equal(summary?.querySelector('li a'),null,'a request without a run page is announced without a misleading destination');
  assert.equal(summary?.querySelector('.work-agent-at-desk'),null);
 }finally{r.cleanup();}
});

test('the Work preview keeps separate jobs for the same agent and Running lists every job',async()=>{
 const jobs=Array.from({length:5},(_,i)=>({...live,requestId:`request-${i}`,runId:i===4?null:`run-${i}`,
  status:i===4?'queued':'running',headline:`Video job ${i}`,since:`2026-11-21T12:0${i}:00Z`}));
 const props={...base,names:{'video-agent':'My studio'}};
 const r=await render('../work/_components/work-feed.tsx',props,{exportName:'WorkList',fetch:fetchSummary,
  backend:path=>path.startsWith('/api/v2/scheduled-skills/live')?{items:[...jobs].reverse()}:{ok:true}});
 try{
  await flush(r);
  const summary=()=>r.document.querySelector('.work-running-summary');
  const runLinks=()=>Array.from(summary()?.querySelectorAll('li a[href^="/runs/"]')||[],link=>link.getAttribute('href'));
  assert.deepEqual(runLinks(),['/runs/run-0','/runs/run-1','/runs/run-2']);
  assert.equal(summary()?.querySelector('.work-running-link')?.textContent?.trim(),'2 more →');
  assert.equal(summary()?.querySelector('.work-running-link')?.getAttribute('href'),'/work?view=running');
  assert.equal(r.document.querySelector('[aria-label="Work items"]'),null,'no second copy of running jobs on Active');
  await r.rerender({...props,view:'running'});
  assert.deepEqual(runLinks(),['/runs/run-0','/runs/run-1','/runs/run-2','/runs/run-3']);
  assert.equal(summary()?.querySelectorAll('li').length,5);
  assert.match(summary()?.querySelector('li:last-child .work-row-state')?.textContent||'',/Queued/);
  assert.equal(summary()?.querySelector('li:last-child a')?.getAttribute('href'),'/workflows/video-agent?tab=runs');
  assert.equal(summary()?.querySelector('button[aria-label="Stop this run"]')?.closest('details')?.open,false);
  assert.equal(r.calls.backend.filter(call=>call.path.startsWith('/api/v2/scheduled-skills/live')).length,1);
 }finally{r.cleanup();}
});

test('the real Work background poll keeps focused rows in place',async()=>{
 let reads=0, complete=()=>{};
 const nextPoll=new Promise<void>(resolve=>{complete=resolve;});
 const first={...live,requestId:'first',runId:'first',since:'2026-11-21T12:00:00Z'};
 const second={...live,requestId:'second',runId:'second',since:'2026-11-21T12:01:00Z'};
 const r=await render('../work/_components/work-feed.tsx',base,{exportName:'WorkList',fetch:fetchSummary,backend:path=>{
  if(!path.startsWith('/api/v2/scheduled-skills/live'))return {ok:true};
  if(++reads===1)return {items:[first,second]};
  complete();
  return {items:[{...second,currentStepIndex:3},{...first,since:'2026-11-21T12:02:00Z'}]};
 }});
 try{
  const links=()=>Array.from(r.document.querySelectorAll<HTMLAnchorElement>('.work-running-preview[href]'));
  const before=links();
  assert.deepEqual(before.map(link=>link.getAttribute('href')),['/runs/first','/runs/second']);
  before[0].focus();
  await r.act(async()=>{await nextPoll;});
  assert.deepEqual(links(),before);
  assert.equal(r.document.activeElement,before[0]);
  assert.match(links()[1].textContent||'',/Step 3 of 6/);
 }finally{r.cleanup();}
});

test('a long review queue is distinct from an unavailable read',async()=>{
 const r=await render('../work/_components/work-feed.tsx',{...base,view:'review',warning:'List incomplete',queue:{...queue,truncated:true,total:null}},{exportName:'WorkList',fetch:fetchSummary,backend:path=>path.startsWith('/api/v2/scheduled-skills/live')?{items:[]}:{ok:true}});
 try {
  await flush(r);
  assert.match(r.text(),/Showing the most recent work/);
  assert.doesNotMatch(r.text(),/Some work couldn’t be checked/);
  assert.equal(r.queryByText('Try again'),null);
  assert.equal(r.queryByText('Nothing is waiting for review'),null);
 } finally {r.cleanup();}
});
