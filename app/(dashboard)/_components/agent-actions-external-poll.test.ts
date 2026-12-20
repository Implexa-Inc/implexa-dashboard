// node --test "app/(dashboard)/_components/agent-actions-external-poll.test.ts"
// (Node 22.6+ strips the types natively)
//
// REGRESSION GUARD — the agent detail page's "Run now" button must discover a
// run queued on a DIFFERENT surface, not just follow one it already knew about.
//
// What broke (2026-07-18): <RunContinueBox/> on /runs/[id] queues a kind='continue'
// run-request. The agent page's <AgentActions/> has an "externally-observed
// in-flight run" poll specifically meant to catch this (its own comment: "queued/
// running came from the SERVER... Track it via the live feed instead"). But that
// poll effect was gated `if (state !== 'queued' && state !== 'running') return;`
// — so it only ever RAN if `state` was already queued/running. Since `state`
// starts at 'idle' whenever the server-computed `inFlight` prop was null (i.e.
// whenever nothing was queued yet AT PAGE LOAD), the poll never started, so it
// could never discover a run that got queued afterward from a different page.
// Founder hit this directly: queued a continue from the run page's pop-up, closed
// it, came back to the agent page (still mounted the whole time) — button still
// said "Run now".
//
// Fix: the poll now runs unconditionally from mount (empty dependency array), so
// it can DISCOVER an external run, not just follow one already known. This file
// pins the source structure directly (this codebase's established pattern for a
// .tsx file with no JSX-shaped test path — see runs/[id]/continue-affordance.test.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render } from '../../../lib/test/render.ts';
import queue from '../../../lib/test/fixtures/confirmed-work-queue.json' with { type: 'json' };

const src = readFileSync(join(import.meta.dirname, 'agent-actions.tsx'), 'utf8');

function externalPollEffectBody() {
  const anchor = 'Externally-observed in-flight run:';
  const start = src.indexOf(anchor);
  assert.ok(start !== -1, 'the externally-observed in-flight run effect and its comment must still exist');
  const end = src.indexOf('\n  }, [', start);
  assert.ok(end !== -1, 'could not find the end of the external-poll useEffect');
  const depsEnd = src.indexOf(');', end);
  return src.slice(start, depsEnd + 2);
}

test('the external-poll effect runs unconditionally from mount, not gated on state already being queued/running', () => {
  const body = externalPollEffectBody();
  // The regression: an early return keyed on `state` at the TOP of the effect
  // (before the interval is even created) means it never starts polling from idle.
  assert.doesNotMatch(
    body,
    /^\s*if \(state !== 'queued' && state !== 'running'\) return;/m,
    'must not early-return on state before creating the interval — that is exactly what stopped it discovering an externally-queued run',
  );
  // The effect must depend on mount only (`[]`), not on `state` — depending on
  // `state` would tear the interval down and lose its `misses` counter on every
  // status flip, and (before this fix) is what let the top-of-effect gate above
  // suppress it from ever starting while idle.
  assert.match(body, /\}, \[\]\);\s*$/, 'the external-poll effect must have an empty dependency array (runs once, from mount)');
});

test('the external-poll effect reads current state via stateRef, not a stale closure, when deciding to reset to idle', () => {
  const body = externalPollEffectBody();
  assert.match(
    body,
    /stateRef\.current === 'queued' \|\| stateRef\.current === 'running'/,
    'the reset-to-idle branch must check stateRef.current (kept fresh by a separate effect), not `state` captured in the mount-once closure',
  );
});

test('a run-request started from THIS component still defers to its own dedicated poll', () => {
  const body = externalPollEffectBody();
  // Two guards must survive: one at effect setup (skip entirely if a request was
  // already in flight from this exact component when it mounted) and one INSIDE
  // the interval tick (so a request started here mid-poll doesn't get double-tracked).
  assert.match(body, /if \(requestId\.current\) return;\s*\/\/ user-initiated runs use the poll above/,
    'effect-setup guard must survive');
  const tickGuardCount = (body.match(/if \(requestId\.current\) return;/g) || []).length;
  assert.equal(tickGuardCount, 2, 'the requestId guard must appear both at effect setup AND inside each interval tick');
});

const VERSION = '33333333-3333-4333-8333-333333333333';
async function renderAnother(inFlight: 'running' | 'queued', duplicate = false, statusUnavailable = false,trainingTest:{testPreparationId:string;preparationDigest:string}|null=null,extra:Record<string,unknown>={},control:{readStatus?:()=>string;loadSetup?:()=>unknown;readAdmission?:()=>unknown;deferred?:boolean;preparationState?:()=>string;preparationId?:()=>string;preparedRequestId?:()=>string|null;requestFailure?:boolean}={}) {
  return render('agent-actions.tsx', {
    slug: 'video-agent', isActive: true, inFlight, statusUnavailable,trainingTest,
    workflowVersionId: VERSION, inputContractDigest: 'c'.repeat(64),
    inputContract: { version: 1, fields: [{ key: 'brief', label: 'Brief', kind: 'text',
      cardinality: 'one', required: true, order: 1 }] },...extra,
  }, { ...(control.deferred?{bridge:{executionMachineId:async()=>'synthetic-machine',pickRunInput:async()=>({ok:false,canceled:true}),pickDeferredRunInput:async(input:any)=>({ok:true,...input,selectionId:'44444444-4444-4444-8444-444444444444',displayName:'presenter.mp4',sizeBytes:1024,mediaType:'video/mp4',fileExtension:'.mp4',requiredMachineId:'synthetic-machine'}),startRunInputPreparation:async()=>({ok:true})}}:{}),backend: path => {
    if (path.startsWith('/api/v2/agent-training/agents/')) {const value={ ok: true, home: {
      agent: { currentVersionId: VERSION },
      successorProjection: { contractVersion: 'agent-training-successor-projection.v1',
        activeVersionId: VERSION, eligiblePredecessor: null },
      managerTrainingRequirements: { contractVersion: 'manager-reference-training-readiness.v1',
        scope: 'workflow_version_quality_references', workflowVersionId: VERSION,
        classified: false, requiredPairs: [], fulfilledPairs: [], missingPairs: [],
        readiness: 'not_applicable', reason: null },
    } };const query=new URL(path,'https://fixture.invalid').searchParams;const selected=query.has('testPreparationId')?{testPreparationId:query.get('testPreparationId'),preparationDigest:query.get('preparationDigest')}:trainingTest;return selected?{ok:true,contractVersion:'prepared-agent-training-preflight.v1',agentFamilyId:'11111111-1111-4111-8111-111111111111',workflowVersionId:VERSION,
      managerTrainingRequirements:value.home.managerTrainingRequirements,trainingTest:selected}:value;}
    if (path.includes('/setup')&&control.loadSetup)return control.loadSetup();
    if (path==='/api/v2/me/run-input-preparations/fresh-request')return {ok:true,preparation:{id:control.preparationId?.()||'fresh-request',state:control.preparationState?.()||'working',runRequestId:control.preparedRequestId?control.preparedRequestId():'fresh-request'}};
    if (path==='/api/v2/me/run-requests/'+(control.deferred?'fresh-request':queue.run.request.id))return {request:{status:control.readStatus?.()||'pending',...(control.requestFailure?{failure_reason:'prelaunch_refused'}:{})}};
    if (path.includes('/setup')) return { schema: [{ key: 'format', question: 'Format', kind: 'text', optional: true }],
      answers: { format: '16:9' }, note: '', runInputDefaults: { brief: 'same preserved input' } };
    if (path.includes('/run-precheck')) return { ok: true, fingerprint: 'same-fingerprint',
      duplicate: duplicate ? { message: 'The same input has an open run.', runId: 'existing-run' } : null };
    if (path === '/api/v2/me/run-admission') return control.readAdmission ? control.readAdmission() : { ok: true, admitted: true };
    if (path === '/api/v2/me/run-requests') return control.deferred?{ok:true,preparing:true,preparation:{id:'fresh-request'}}:queue.run;
    return { ok: true };
  } });
}

test('a deferred file stays in the run form through admission and an explicit no-birth refusal', async () => {
  let finishFirstAdmission!: (value: unknown) => void;
  const firstAdmission = new Promise((resolve) => { finishFirstAdmission = resolve; });
  let admissions = 0;
  const r = await renderAnother('running', false, false, null, { inputContract: { version: 1, fields: [
    { key: 'brief', label: 'Presenter video', kind: 'file', cardinality: 'one', required: true, order: 1 },
  ] } }, { deferred: true, readAdmission: () => ++admissions === 1 ? firstAdmission : { ok: true, admitted: true } });
  let wakes = 0;
  r.window.addEventListener('tukido-work-queued', () => wakes++);
  const births = () => r.calls.backend.filter((call) => call.path === '/api/v2/me/run-requests');
  try {
    await r.click(r.getByText('Run another…'));
    await r.click(r.getByText('Choose file'));
    await r.click(r.getByText('Save & run'));
    const form = r.document.querySelector('[role=dialog]');
    assert.ok(form, 'the run form stays open until the admission result is known');
    assert.match(form.textContent ?? '', /presenter\.mp4/);
    assert.match(form.querySelector('[role=status]')?.textContent ?? '', /Checking this Mac/);
    assert.equal((r.getByText('Starting…') as HTMLButtonElement).disabled, true);
    const replace = r.getByText('Replace file');
    const instructions = form.querySelector('[aria-label="Instructions for this run"]')!;
    assert.ok(replace.matches(':disabled'));
    assert.ok(instructions.matches(':disabled'));
    assert.equal(births().length, 0);

    await r.act(async () => finishFirstAdmission({ ok: false, admitted: false, reason: 'machine_unavailable' }));
    assert.match(form.querySelector('[role=alert]')?.textContent ?? '', /Nothing was queued/);
    assert.match(form.textContent ?? '', /presenter\.mp4/);
    assert.equal(replace.matches(':disabled'), false);
    assert.equal(instructions.matches(':disabled'), false);
    assert.equal(births().length, 0);

    await r.click(r.getByText('Save & run'));
    assert.equal(births().length, 1);
    assert.equal(wakes, 0, 'background preparation is not a queued request');
    const body = (births()[0].init as { body: { deferredInputManifest: Record<string, { selectionId: string }> } }).body;
    assert.equal(body.deferredInputManifest.brief.selectionId, '44444444-4444-4444-8444-444444444444');
    assert.equal(r.document.querySelector('[role=dialog]'), null);
    assert.match(r.text(), /Preparing your file in the background/);
  } finally { r.cleanup(); }
});

test('Training follows deferred file preparation into the same request and reports terminal attention without another birth',async()=>{
 for(const outcome of ['completed','failed','cancelled','expired']){
  let refreshed=0,tick:()=>Promise<void>=async()=>{},phase='working',preparationId='fresh-request',preparedRequestId:string|null='fresh-request';
  const binding={testPreparationId:'11111111-1111-4111-8111-111111111111',preparationDigest:'b'.repeat(64)};
  const props={presentation:'training',onQueued:()=>refreshed++,inputContract:{version:1,fields:[{key:'brief',label:'Presenter video',kind:'file',cardinality:'one',required:true,order:1}]},trainingChoices:{pending:false,canTest:true,delivered:false,savedAvailable:true,busy:false,onPending:()=>{},onSaved:()=>{}}};
  const r=await renderAnother('running',false,false,null,props,{deferred:true,preparationState:()=>phase,preparationId:()=>preparationId,preparedRequestId:()=>preparedRequestId,readStatus:()=> 'done',requestFailure:true,loadSetup:()=>({schema:[],answers:{},note:'',runInputDefaults:{}})});
  try{
   r.window.setInterval=((f:()=>Promise<void>)=>{tick=f;return 123;}) as any;
   await r.rerender({...props,slug:'video-agent',isActive:true,workflowVersionId:VERSION,inputContractDigest:'c'.repeat(64),runRequest:{nonce:outcome,binding}});
   await r.click(r.getByText('Choose file'));await r.click(r.getByText('▶ Run now'));
   assert.match(r.text(),/Preparing your file in the background/);
   await r.act(()=>tick());assert.equal(r.calls.backend.some(c=>c.path==='/api/v2/me/run-requests/fresh-request'),false);
   if(outcome==='completed'){
    phase='completed';preparationId='another-preparation';await r.act(()=>tick());
    preparationId='fresh-request';for(const linked of [null,'another-request']){preparedRequestId=linked;await r.act(()=>tick());assert.match(r.text(),/Preparing your file in the background/);}
    assert.equal(r.calls.backend.some(c=>c.path==='/api/v2/me/run-requests/fresh-request'),false,'mismatched preparation links cannot switch the followed request');preparedRequestId='fresh-request';
   }
   phase=outcome;await r.act(()=>tick());
   if(outcome==='completed'){assert.match(r.text(),/File verified/);await r.act(()=>tick());assert.match(r.text(),/run needs attention/);assert.doesNotMatch(r.text(),/Run finished/);}
   else assert.match(r.text(),outcome==='cancelled'?/File preparation was cancelled/:/File preparation needs attention/);
   assert.equal(refreshed,2,'one queue notification and one terminal refresh');
   const births=r.calls.backend.filter(c=>c.path==='/api/v2/me/run-requests');assert.equal(births.length,1);assert.deepEqual(JSON.parse(JSON.stringify((births[0].init as any).body.trainingTest)),binding);
   assert.equal((r.getByText('Run with active training') as HTMLButtonElement).disabled,false);assert.equal(r.calls.push.length,0);
  }finally{r.cleanup();}
 }
});

test('a prepared Training test keeps the ordinary inputs and admission, and carries its exact binding at birth',async()=>{
 const binding={testPreparationId:'11111111-1111-4111-8111-111111111111',preparationDigest:'b'.repeat(64)};
 const r=await renderAnother('running',false,false,binding);
 try{await r.click(r.getByText('Run another…'));await r.click(r.getByText('Save & run'));
  const preflight=r.calls.backend.find(c=>c.path.startsWith('/api/v2/agent-training/agents/'));
  assert.ok(preflight?.path.includes(`testPreparationId=${binding.testPreparationId}`));assert.ok(preflight?.path.includes(`preparationDigest=${binding.preparationDigest}`));
  const posts=r.calls.backend.filter(c=>c.path==='/api/v2/me/run-requests');assert.equal(posts.length,1);
  const body=(posts[0].init as any).body;assert.deepEqual(JSON.parse(JSON.stringify(body.trainingTest)),binding);
  assert.deepEqual(JSON.parse(JSON.stringify(body.inputBindings)),{brief:'same preserved input'});
  assert.equal(body.workflowVersionId,VERSION);assert.ok(r.calls.backend.some(c=>c.path==='/api/v2/me/run-admission'));
 }finally{r.cleanup();}
});

for (const status of ['running', 'queued'] as const) {
  test(`a separately observed ${status} run permits one new normal, version-bound submission`, async () => {
    const r = await renderAnother(status);
    let wakes = 0;
    r.window.addEventListener('tukido-work-queued', () => wakes++);
    try {
      await r.click(r.getByText('Run another…'));
      assert.match(r.text(), /does not stop, retry or change that run/);
      assert.ok(r.getByText('View existing runs'));
      assert.equal(wakes, 0);
      await r.click(r.getByText('Save & run'));
      assert.equal(wakes, 1);
      const paths = r.calls.backend.map(c => c.path);
      const pre = paths.findIndex(p => p.includes('/run-precheck'));
      const admission = paths.indexOf('/api/v2/me/run-admission');
      const created = paths.indexOf('/api/v2/me/run-requests');
      assert.ok(pre >= 0 && admission > pre && created > admission);
      const posts = r.calls.backend.filter(c => c.path === '/api/v2/me/run-requests');
      assert.equal(posts.length, 1);
      const body = (posts[0].init as { body: Record<string, unknown> }).body;
      assert.equal(body.workflowVersionId, VERSION);
      assert.equal(body.inputContractDigest, 'c'.repeat(64));
      assert.deepEqual(JSON.parse(JSON.stringify(body.inputBindings)), { brief: 'same preserved input' });
      assert.equal(body.force, undefined);
      assert.equal(r.queryByText('Run another…'), null, 'its own queued request remains locked');
      assert.ok(!paths.some(p => /cancel|stop/.test(p)), 'the first request is untouched');
    } finally { r.cleanup(); }
  });
}

test('another run still requires the existing duplicate confirmation before force', async () => {
  const r = await renderAnother('running', true);
  try {
    await r.click(r.getByText('Run another…'));
    await r.click(r.getByText('Save & run'));
    assert.equal(r.calls.backend.filter(c => c.path === '/api/v2/me/run-requests').length, 0);
    await r.click(r.getByText('Run again anyway'));
    const posts = r.calls.backend.filter(c => c.path === '/api/v2/me/run-requests');
    assert.equal(posts.length, 1);
    const body = (posts[0].init as { body: Record<string, unknown> }).body;
    assert.equal(body.force, true);
    assert.equal(body.inputFingerprint, 'same-fingerprint');
    assert.equal(body.workflowVersionId, VERSION);
    assert.deepEqual(JSON.parse(JSON.stringify(body.inputBindings)), { brief: 'same preserved input' });
    assert.equal(r.calls.backend.filter(c => c.path.includes('/run-precheck')).length, 1);
    assert.ok(r.calls.backend.some(c => c.path === '/api/v2/me/run-admission'));
    assert.ok(!r.calls.backend.some(c => /cancel|stop/.test(c.path)));
  } finally { r.cleanup(); }
});

test('unreadable lifecycle state still withholds Run another', async () => {
  const r = await renderAnother('running', false, true);
  try { assert.equal(r.queryByText('Run another…'), null); assert.ok(r.getByText('Status unavailable')); }
  finally { r.cleanup(); }
});


test('Training opens the same Run dialog in place and cannot switch a prepared binding under it',async()=>{
 const binding={testPreparationId:'11111111-1111-4111-8111-111111111111',preparationDigest:'b'.repeat(64)};let queued=0;
 const props={slug:'video-agent',isActive:true,workflowVersionId:VERSION,inputContractDigest:'c'.repeat(64),inputContract:{version:1,fields:[{key:'brief',label:'Brief',kind:'text',cardinality:'one',required:true,order:1}]},presentation:'training',onQueued:()=>queued++,trainingChoices:{pending:true,canTest:true,delivered:false,savedAvailable:true,busy:false,onPending:()=>{},onSaved:()=>{}}};
 const r=await renderAnother('running',false,false,null,props);
 try{
  assert.ok(r.getByText('Run with new training (pending)'));assert.ok(r.getByText('Run with active training'));
  assert.equal(r.calls.backend.some(c=>c.path.includes('/agent-training/agents/')),false,'rendering starts nothing');
  await r.rerender({...props,runRequest:{nonce:'pending',binding}});
  assert.ok(r.getByText('Save & run'));assert.equal(r.calls.push.length,0);
  await r.rerender({...props,runRequest:{nonce:'switch-under-open-dialog',binding:null}});
  await r.click(r.getByText('Save & run'));
  const posts=r.calls.backend.filter(c=>c.path==='/api/v2/me/run-requests');assert.equal(posts.length,1);
  assert.deepEqual(JSON.parse(JSON.stringify((posts[0].init as any).body.trainingTest)),binding);
  assert.equal(r.calls.push.length,0,'queue confirmation stays on Training');assert.equal(queued,1);
 }finally{r.cleanup();}
});

test('controlled Training open cannot bypass unavailable, inactive, updating or required-setup gates',async()=>{
 for(const gate of [{statusUnavailable:true},{isActive:false},{revisePending:true},{blockingQuestions:1}]){
  const r=await renderAnother('running',false,false,null,{presentation:'training',...gate,runRequest:{nonce:'explicit',binding:null}});
  try{assert.equal(r.calls.backend.some(c=>c.path.includes('/agent-training/agents/')),false);assert.equal(r.document.querySelector('[role=dialog]'),null);assert.equal(r.calls.push.length,0);}finally{r.cleanup();}
 }
});

test('Training run choices reflect only the supplied serving state and saved mode clears a cancelled candidate',async()=>{
 const binding={testPreparationId:'11111111-1111-4111-8111-111111111111',preparationDigest:'b'.repeat(64)};
 const props={slug:'video-agent',isActive:true,workflowVersionId:VERSION,inputContractDigest:'c'.repeat(64),inputContract:{version:1,fields:[{key:'brief',label:'Brief',kind:'text',cardinality:'one',required:true,order:1}]},presentation:'training',trainingChoices:{pending:false,canTest:true,delivered:false,savedAvailable:true,busy:false,onPending:()=>{},onSaved:()=>{}}};
 const r=await renderAnother('running',false,false,null,props);
 try{
  assert.equal(r.queryByText('Run with new training (pending)'),null);assert.ok(r.getByText('Run with active training'));
  await r.rerender({...props,runRequest:{nonce:'candidate',binding}});await r.click(r.document.querySelector('[role=dialog] [aria-label=Close]')!);
  await r.rerender({...props,runRequest:{nonce:'saved',binding:null}});await r.click(r.getByText('Save & run'));
  const posts=r.calls.backend.filter(c=>c.path==='/api/v2/me/run-requests');assert.equal(posts.length,1);assert.equal((posts[0].init as any).body.trainingTest,undefined);
  const reads=r.calls.backend.filter(c=>c.path.includes('/agent-training/agents/'));assert.equal(reads.length,2);assert.equal(reads[1].path.includes('testPreparationId'),false);
 }finally{r.cleanup();}
});


test('Training refreshes terminal or long-running test status and frees its local controls without asserting completion',async()=>{
 for(const outcome of ['done','cancelled','failed','poll_cap']){
  let refreshed=0,tick:()=>Promise<void>=async()=>{};
  const props={slug:'video-agent',isActive:true,workflowVersionId:VERSION,inputContractDigest:'c'.repeat(64),inputContract:{version:1,fields:[{key:'brief',label:'Brief',kind:'text',cardinality:'one',required:true,order:1}]},presentation:'training',onQueued:()=>refreshed++,trainingChoices:{pending:true,canTest:true,delivered:false,savedAvailable:true,busy:false,onPending:()=>{},onSaved:()=>{}}};
  const r=await renderAnother('running',false,false,null,props,{readStatus:()=>outcome});
  try{
   r.window.setInterval=((f:()=>Promise<void>)=>{tick=f;return 123;}) as any;
   await r.rerender({...props,runRequest:{nonce:outcome,binding:null}});await r.click(r.getByText('Save & run'));await r.click(r.getByText('Back to Coach'));
   const before=refreshed;if(outcome==='poll_cap'){const now=r.window.Date.now();r.window.Date.now=()=>now+301000;}
   await r.act(()=>tick());assert.equal(refreshed,before+1);
   assert.equal((r.getByText('Run with active training') as HTMLButtonElement).disabled,false);
   assert.equal(r.calls.push.length,0);assert.equal(r.queryByText('See delivered work'),null);
   if(outcome==='poll_cap')assert.match(r.text(),/Completion is not yet confirmed/);
  }finally{r.cleanup();}
 }
});

test('Training cannot change its binding while saved inputs are still loading',async()=>{
 let release:(v:any)=>void=()=>{};
 const binding={testPreparationId:'11111111-1111-4111-8111-111111111111',preparationDigest:'b'.repeat(64)},props={slug:'video-agent',isActive:true,workflowVersionId:VERSION,inputContractDigest:'c'.repeat(64),inputContract:{version:1,fields:[{key:'brief',label:'Brief',kind:'text',cardinality:'one',required:true,order:1}]},presentation:'training',trainingChoices:{pending:true,canTest:true,delivered:false,savedAvailable:true,busy:false,onPending:()=>{},onSaved:()=>{}}};
 const r=await renderAnother('running',false,false,null,props,{loadSetup:()=>new Promise(resolve=>{release=resolve;})});
 try{
  await r.rerender({...props,runRequest:{nonce:'candidate',binding}});
  await r.rerender({...props,runRequest:{nonce:'saved-during-load',binding:null}});
  await r.act(()=>release({schema:[],answers:{},note:'',runInputDefaults:{brief:'same preserved input'}}));
  await r.click(r.getByText('▶ Run now'));
  const posts=r.calls.backend.filter(c=>c.path==='/api/v2/me/run-requests');assert.equal(posts.length,1);assert.deepEqual(JSON.parse(JSON.stringify((posts[0].init as any).body.trainingTest)),binding);
 }finally{r.cleanup();}
});


test('Training feed completion uses the current refresh callback after the session becomes available',async()=>{
 let oldCalls=0,newCalls=0,nextTick:()=>Promise<void>=async()=>{};
 const props={slug:'video-agent',isActive:true,workflowVersionId:VERSION,presentation:'training',inFlight:'running',onQueued:()=>oldCalls++,trainingChoices:{pending:false,canTest:true,delivered:false,savedAvailable:true,busy:false,onPending:()=>{},onSaved:()=>{}}};
 const r=await renderAnother('running',false,false,null,props);
 try{
  Object.defineProperty(r.document,'hidden',{value:false,configurable:true});
  const nativeTimeout=r.window.setTimeout.bind(r.window);
  r.window.setTimeout=((callback:any,ms?:number,...args:any[])=>{if((ms||0)>=2000){nextTick=callback;return 123;}return nativeTimeout(callback,ms,...args);}) as any;
  await r.rerender({...props,onQueued:()=>newCalls++});
  await r.act(async()=>{await new Promise(resolve=>setTimeout(resolve,5050));});
  assert.ok(r.calls.backend.some(c=>c.path==='/api/v2/scheduled-skills/live'));
  await r.act(()=>nextTick());assert.equal(oldCalls,0);assert.equal(newCalls,1);
 }finally{r.cleanup();}
});
