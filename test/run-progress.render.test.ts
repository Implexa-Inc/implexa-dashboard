import test from 'node:test';
import assert from 'node:assert/strict';
import {render} from '../lib/test/render.ts';
import { readFileSync } from 'node:fs';
import {deriveRunState,parseRunProjectCheck,presentationFor} from '../lib/run-state.ts';
const steps=[{index:1,label:'Read footage',status:'done'},{index:2,label:'Choose treatment',status:'running'},{index:3,label:'Build the video',status:'pending'}];
test('the progress dial uses real steps and the recorded run estimate, without invented step timings',async()=>{
 const r=await render('run-steps-list.tsx',{steps,progress:{state:'running',note:'Comparing the scene options',elapsedMs:192000,expectedMs:1800000}});
 try{assert.ok(r.document.querySelector('svg[aria-label="1 of 3 steps complete"]'));assert.match(r.text(),/Step 2 of 3/);assert.match(r.text(),/Choose treatment/);assert.match(r.text(),/About 27 min left/);assert.match(r.text(),/3:12/);assert.equal(r.document.querySelectorAll('.run-progress-steps li').length,3);assert.equal(r.document.querySelectorAll('.run-progress-orbit').length,1);assert.doesNotMatch(r.text(),/usually take|1 min|8 min|credits|charged/);assert.equal(r.calls.backend.length,0);}finally{r.cleanup();}
});
for(const state of ['waiting','stalled','failed'])test(`${state} names its exact state and never shows an active orbit`,async()=>{
 const r=await render('run-steps-list.tsx',{steps,progress:{state,note:'Read the run details'}});
 try{assert.match(r.text(),state==='failed'?/Failed at step 2 of 3/:state==='stalled'?/Interrupted · step 2 of 3/:/Needs you · step 2 of 3/);assert.equal(r.document.querySelector('.run-progress-orbit'),null);assert.equal(r.document.querySelector('.run-progress-steps li:nth-child(2) small')?.textContent,state==='failed'?'Failed':state==='stalled'?'Interrupted':'Needs you');assert.doesNotMatch(r.text(),/min left|usually take|Stopped/);}finally{r.cleanup();}
});
test('unknown steps and missing estimate do not become invented step counts or a countdown',async()=>{
 const r=await render('run-steps-list.tsx',{steps:[],progress:{state:'queued'}});
 try{assert.equal(r.document.querySelector('h2')?.textContent,'Waiting to start');assert.equal(r.document.querySelector('.run-progress-ring'),null);assert.doesNotMatch(r.text(),/of 6|0 of 0|min left|elapsed/i);assert.equal(r.document.querySelector('ol'),null);}finally{r.cleanup();}
});
test('quiet and held runs show no countdown or active motion, then a fresh progress read restores it',async()=>{
 const start = new Date(Date.now()-75*60_000).toISOString();
 const r=await render('run-step-checklist.tsx',{
  runId:'quiet-run',initialSteps:steps,initialRunState:'running',presentation:'running',
  startedAt:start,lastProgressAt:start,expectedMs:90*60_000,initialNow:Date.now(),
 },{backend:()=>({item:{run_state:'running',steps_state:steps,last_progress_at:new Date().toISOString()}})});
 try{
  assert.match(r.text(),/Waiting for the first progress update/);
  assert.doesNotMatch(r.text(),/min left|elapsed/i);
  assert.equal(r.document.querySelector('.run-progress-orbit'),null);
  await r.act(()=>new Promise(resolve=>setTimeout(resolve,1100)));
  assert.ok(r.document.querySelector('.run-progress-orbit'));
  assert.match(r.text(),/min left/);
 }finally{r.cleanup();}
 const held=await render('run-steps-list.tsx',{steps:[],progress:{state:'waiting',elapsedMs:10*86_400_000,startedAt:start}});
 try{assert.match(held.text(),/Waiting for you/);assert.doesNotMatch(held.text(),/10d|elapsed|min left/i);}finally{held.cleanup();}
 const lastUpdate=new Date(Date.now()-12*60_000).toISOString();
 const quiet=await render('run-steps-list.tsx',{steps,progress:{state:'running',quiet:'quiet',lastProgressAt:lastUpdate}});
 try{assert.match(quiet.text(),/Last progress update/);assert.equal(quiet.document.querySelector('time')?.dateTime,lastUpdate);}finally{quiet.cleanup();}
});

test('owner cancellation is a neutral stop and a completed run leaves its last live note behind',async()=>{
 const info=deriveRunState({id:'run',skill_slug:'agent',ran_at:'2026-12-12T12:00:00Z',status:'failed',run_state:'failed',run_close_reason:'user_cancelled'});
 assert.equal(info.label,'Stopped');
 assert.equal(presentationFor(info).pulse,false);
 assert.doesNotMatch(presentationFor(info).classes,/text-state-fail/);
 for(const state of ['failed','completed']){
  const r=await render('run-steps-list.tsx',{steps,progress:{state,stoppedByUser:state==='failed',note:'Comparing scene options',elapsedMs:192000}});
  try{
   assert.match(r.text(),state==='failed'?/You stopped this run before it finished/:/Run complete/);
   assert.doesNotMatch(r.text(),/Comparing scene options|min left|elapsed/i);
   assert.equal(r.document.querySelector('.run-progress-orbit'),null);
   assert.equal(r.document.querySelector('[aria-current="step"]'),null);
  }finally{r.cleanup();}
 }
});
test('compact Production checklists retain every supplied row and no full progress panel',async()=>{
 const r=await render('run-steps-list.tsx',{steps,compact:true,heading:null});
 try{assert.equal(r.document.querySelectorAll('li').length,3);assert.match(r.text(),/Read footage/);assert.equal(r.document.querySelector('.run-progress-panel'),null);}finally{r.cleanup();}
});
test('the existing poller advances queued to running and a held state, with no additional reader or mutation',async()=>{
 let read=0;let nextPoll:(()=>void)|undefined;
 const r=await render('run-step-checklist.tsx',{runId:'preview-run',initialSteps:[],initialRunState:'queued',presentation:'queued'}, {backend:()=>({item:++read===1?{run_state:'running',review_status:'none',steps_state:steps,progress:{current:{note:'Choosing visual treatment'}}}:{run_state:'running',review_status:'needs_input',steps_state:steps,progress:{current:{note:'Please approve the next step'}}}})});
 const nativeTimeout=r.window.setTimeout.bind(r.window);
 r.window.setTimeout=((fn:any,ms?:number,...args:any[])=>{if(ms===6000){nextPoll=fn;return 6000;}return nativeTimeout(fn,ms,...args);}) as any;
 try{await r.act(()=>new Promise(resolve=>setTimeout(resolve,1100)));assert.equal(r.calls.backend.length,1);assert.match(r.text(),/Choosing visual treatment/);assert.ok(r.document.querySelector('.is-running.run-progress-panel'));assert.ok(nextPoll);await r.act(async()=>{await nextPoll!();});assert.equal(r.calls.backend.length,2);assert.ok(r.document.querySelector('.is-waiting.run-progress-panel'));assert.match(r.text(),/Please approve the next step/);assert.equal(r.document.querySelector('.run-progress-orbit'),null);assert.ok(r.calls.backend.every(call=>call.path==='/api/v2/scheduled-skills/runs/preview-run?reviewActivity=1'&&!(call.init as any)?.method));}finally{r.cleanup();}
});

test('an ongoing review replaces the stale note and estimate until the next reported phase', async () => {
  const activityAt = new Date(Date.now() - 70_000).toISOString();
  const active = await render('run-steps-list.tsx', {
    steps,
    progress: { state: 'running', note: 'Waiting for review', expectedMs: 900000, elapsedMs: 720000,
      reviewActivity: { phase: 'reviewing', activityAt }, reviewUpdatedAgoMs: 70_000 },
  });
  try {
    assert.equal(active.document.querySelector('[role="status"]')?.textContent?.trim(), 'Independent review is in progress');
    assert.match(active.text(), /1 min agoLast review update/);
    assert.doesNotMatch(active.text(), /Waiting for review|min left/);
  } finally { active.cleanup(); }

  let read = 0;
  let nextPoll: (() => void) | undefined;
  const r = await render('run-step-checklist.tsx', {
    runId: 'video-run', initialSteps: steps, initialRunState: 'running', presentation: 'running',
    startedAt: new Date(Date.now() - 200_000).toISOString(), initialNote: 'Building the video',
  }, { backend: () => ({ item: {
    run_state: 'running', steps_state: steps, progress: { current: { note: 'Building the video' } },
    reviewActivity: ++read === 1 ? { phase: 'checking', activityAt } : null,
  } }) });
  const nativeTimeout = r.window.setTimeout.bind(r.window);
  r.window.setTimeout = ((fn: any, ms?: number, ...args: any[]) => {
    if (ms === 6000) { nextPoll = fn; return 6000; }
    return nativeTimeout(fn, ms, ...args);
  }) as any;
  try {
    await r.act(() => new Promise(resolve => setTimeout(resolve, 1100)));
    assert.match(r.text(), /Checking the result before delivery/);
    assert.doesNotMatch(r.text(), /Building the video/);
    assert.ok(nextPoll);
    await r.act(async () => { await nextPoll!(); });
    assert.match(r.text(), /Building the video/);
    assert.doesNotMatch(r.text(), /Checking the result before delivery/);
    assert.equal(r.calls.backend.length, 2);
  } finally { r.cleanup(); }
});

test('progress files show checked artifacts immediately while retaining exact existing file actions',async()=>{
 const calls:string[]=[];
 const r=await render('verified-artifacts.tsx',{progress:true,runId:'preview-run',artifacts:[{relativePath:'outputs/rough-cut.mp4',validatedPath:'/verified/work/outputs/rough-cut.mp4',role:'final_output',sizeBytes:2048}]},{bridge:{openPath:async(path:string)=>{calls.push(path);return{ok:true};}}});
 try{assert.match(r.text(),/Files so far/);assert.ok(r.document.querySelector('ul'));assert.equal(r.document.querySelector('details')?.open,false);assert.match(r.text(),/rough-cut.mp4/);await r.click(r.getByText('Open'));assert.deepEqual(calls,['/verified/work/outputs/rough-cut.mp4']);assert.equal(r.calls.backend.length,0);}finally{r.cleanup();}
});

test('interrupted runs show a recorded date instead of a misleading weeks-long elapsed timer',async()=>{
 const r=await render('run-steps-list.tsx',{steps:[],progress:{state:'stalled',elapsedMs:2300000000,startedAt:'2026-10-26T12:00:00Z',interruptedAt:'2026-10-27T12:00:00Z'}});
 try{assert.equal(r.document.querySelector('time')?.getAttribute('datetime'),'2026-10-27T12:00:00Z');assert.match(r.text(),/Oct 27, 2026/);assert.doesNotMatch(r.text(),/elapsed|26d|min left/);}finally{r.cleanup();}
});

test('finished Judge card leads with a real score and plain model limits',async()=>{
 const creative_grade={contractVersion:'creative-grade.v2',overallBand:'B',overallScore:85,summary:'Clear treatment.',calibration:'uncalibrated',relativePath:'video.mp4',artifactSha256:'a'.repeat(64),rubricDigest:'b'.repeat(64),dimensions:[],coverage:{durationMs:8000,timestampsMs:[],limitations:'Sampled review.',continuousPlaybackVerified:false}};
 const r=await render('run-judgment-card.tsx',{presentation:'finished',judgment:{verdict:'pass',summary:'Readable result.',creative_grade}},{exportName:'RunJudgmentCard'});
 try{assert.equal(r.document.querySelector('h2')?.textContent,'Judge: 85/100');assert.match(r.text(),/A model’s assessment. It can miss things./);assert.equal(r.document.querySelector('span.flex-none'),null);assert.ok(r.getByText('Review details'));}finally{r.cleanup();}
 const unknown=await render('run-judgment-card.tsx',{presentation:'finished',judgment:{verdict:'pass',summary:'Readable result.'}},{exportName:'RunJudgmentCard'});
 try{assert.equal(unknown.document.querySelector('h2')?.textContent,'Judge');assert.doesNotMatch(unknown.document.querySelector('h2')!.textContent!,/0\/100/);}finally{unknown.cleanup();}
});

// Captured from Backend listLiveStatus/getRunById using a real Desktop refusal
// through a disposable 0761 database. No project location is retained.
const project = JSON.parse(readFileSync(new URL('../lib/test/fixtures/run-project-checks.json', import.meta.url), 'utf8'));

test('a recorded project check interrupts the estimate without inventing a writer or a new tool action', async () => {
  const proof = parseRunProjectCheck(project.shapes.dependency);
  assert.equal(proof, 'dependency_changed');
  for (const state of ['running', 'stalled', 'completed', 'waiting', 'failed']) {
    const r = await render('run-steps-list.tsx', { steps, progress: {
      state, projectCheck: proof, note: 'Old worker note', elapsedMs: 2000, expectedMs: 60000,
    } });
    try {
      if (state === 'running' || state === 'stalled') {
        assert.match(r.text(), /A protected project dependency changed/);
        assert.doesNotMatch(r.text(), /min left|Old worker note|In progress|Retry|Remotion|No recent progress/);
        assert.equal(r.document.querySelector('.run-progress-orbit'), null);
      } else assert.doesNotMatch(r.text(), /dependency changed/);
    } finally { r.cleanup(); }
  }
});

test('generic, malformed, unavailable and absent checks never claim a dependency changed', async () => {
  assert.equal(parseRunProjectCheck(undefined), null);
  for (const [wire, message] of [
    [project.shapes.generic, /couldn’t verify the prepared project/],
    [project.shapes.unavailable, /check is unavailable/],
    [{ ...project.shapes.dependency, path: 'discard-me' }, /check is unavailable/],
    [{ ...project.shapes.dependency, reason: 'discard-me' }, /check is unavailable/],
  ] as const) {
    const r = await render('run-steps-list.tsx', { steps, progress: {
      state: 'running', quiet: 'quiet', projectCheck: parseRunProjectCheck(wire),
    } });
    try {
      assert.match(r.text(), message);
      assert.doesNotMatch(r.text(), /discard-me|dependency changed/);
    } finally { r.cleanup(); }
  }
});

test('the existing poller shows an exact refusal and clears it on review or a different run', async () => {
  const { detail } = project.live.running;
  const activityAt = new Date().toISOString();
  let read = 0;
  let timer: (() => unknown) | undefined;
  const r = await render('run-step-checklist.tsx', {
    runId: detail.id, initialSteps: steps, initialRunState: detail.run_state, presentation: 'running',
    startedAt: detail.started_at, initialNote: 'Previous status',
  }, { backend: () => ({ item: [
    detail,
    { ...detail, reviewActivity: { phase: 'checking', activityAt } },
    { ...detail, id: 'wrong-run' },
  ][read++] }) });
  const timeout = r.window.setTimeout.bind(r.window);
  r.window.setTimeout = ((fn: any, ms?: number, ...args: any[]) => {
    if (ms === 6000) { timer = fn; return 6000; }
    return timeout(fn, ms, ...args);
  }) as any;
  try {
    await r.act(() => new Promise(resolve => setTimeout(resolve, 1100)));
    assert.match(r.text(), /A protected project dependency changed/);
    assert.ok(timer);
    await r.act(async () => { await timer!(); });
    assert.match(r.text(), /Checking the result/);
    assert.doesNotMatch(r.text(), /dependency changed/);
    await r.act(async () => { await timer!(); });
    assert.doesNotMatch(r.text(), /dependency changed/);
    assert.equal(read, 3);
  } finally { r.cleanup(); }
});

test('a retained continuation explains checks before any heartbeat and counts only confirmed checks',async()=>{
 const r=await render('run-step-checklist.tsx',{runId:'saved',initialSteps:[],initialRunState:'running',presentation:'running',savedThrough:2});
 try{
  assert.match(r.text(),/Preparing to check saved work/);
  assert.match(r.text(),/Steps 1–2 are saved.*continuing at step 3/);
  assert.equal(r.document.querySelector('.run-progress-ring'),null);
 }finally{r.cleanup();}
 const check=await render('run-steps-list.tsx',{steps,progress:{state:'running',savedThrough:2}});
 try{
  assert.match(check.text(),/Checking saved work · step 2 of 2/);
  assert.ok(check.document.querySelector('svg[aria-label="1 of 2 saved steps checked"]'));
  assert.match(check.text(),/Choose treatment/);
 }finally{check.cleanup();}
});
test('a resumed step, a hold and an incompatible prefix never masquerade as active checks',async()=>{
 for(const [state,savedThrough,expected] of [['running',1,/Continuing · step 2 of 3/],['waiting',2,/Needs you/],['running',3,/Step 2 of 3/]] as const){
  const r=await render('run-steps-list.tsx',{steps,progress:{state,savedThrough}});
  try{assert.match(r.text(),expected);assert.doesNotMatch(r.text(),/Checking saved work|will recheck/);}finally{r.cleanup();}
 }
});

test('teaching omissions and uncertainty precede a secondary grade',async()=>{
 // Captured verdict, summary and criteria_results from recordJudgment in Backend implexa-judge.test.js.
 const judgment=JSON.parse(readFileSync(new URL('./fixtures/teaching-review.backend.json',import.meta.url),'utf8'));
 const r=await render('run-judgment-card.tsx',{presentation:'finished',judgment},{exportName:'RunJudgmentCard'});
 try {
   const scope=r.document.querySelector('[aria-label="Teaching review"]')?.textContent || '';
   assert.match(scope,/1 missed · 1 unverified · 1 verified · 1 blocked · 1 outside scope/);
   const issues=r.document.querySelector('[aria-label="Observed issues"]')?.textContent || '';
   const limits=r.document.querySelector('[aria-label="Verification limits"]')?.textContent || '';
   assert.match(issues,/first line omits/);
   assert.doesNotMatch(issues,/closing detail/);
   assert.match(limits,/closing detail/);
   assert.doesNotMatch(limits,/first line omits/);
   assert.match(scope,/closing detail/);
   assert.match(scope,/decision about sharing/);
   assert.doesNotMatch(scope,/no gameplay/);
   assert.doesNotMatch(scope,/H1 is identified/);
   assert.equal(r.document.querySelector('h2')?.textContent,'What the review found');
 }finally{r.cleanup();}
});

test('required proof can be missing without a defect or a human blocker',async()=>{
 // Output of the Backend final verification gaps recordJudgment test.
 const judgment=JSON.parse(readFileSync(new URL('./fixtures/verification-gap.backend.json',import.meta.url),'utf8'));
 const r=await render('run-judgment-card.tsx',{presentation:'finished',judgment},{exportName:'RunJudgmentCard'});
 try {
   assert.match(r.text(),/Verification incomplete/);
   assert.match(r.text(),/Required evidence · Delivery — Missing file/);
   assert.doesNotMatch(r.text(),/Human action required|Observed issues|Repair needed/);
 }finally{r.cleanup();}
});
