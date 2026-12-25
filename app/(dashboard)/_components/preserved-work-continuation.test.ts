import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const source = readFileSync(join(import.meta.dirname, 'preserved-work-continuation.tsx'), 'utf8');

test('queues the existing managed continuation contract against the exact parent run', () => {
  assert.match(source, /callBackend\('\/api\/v2\/me\/run-requests'/);
  assert.match(source, /kind: 'continue'/);
  assert.match(source, /runId,/);
  assert.match(source, /note: PRESERVED_WORK_CONTINUATION_NOTE/);
  assert.match(source, /source: 'dashboard'/);
});

test('the recovery intent preserves completed work and never claims completion', () => {
  assert.match(source, /Desktop-validated preserved work/);
  assert.match(source, /Verify and reuse every completed artifact/);
  assert.match(source, /do not repeat paid provider calls/);
  assert.match(source, /Resume at the first pending step/);
  assert.match(source, /QA, Judge, and Manager proof/);
  assert.doesNotMatch(source, /Mark as done|status:\s*'completed'|record_scheduled_run/);
});

test('success opens Running and a refusal keeps the continuation actionable', async () => {
  const {render}=await import('../../../lib/test/render.ts');
  let refused=true;
  const page=await render('preserved-work-continuation.tsx',{runId:'parent-run'},{backend:()=>{
    if(refused)throw new Error('Offline');
    return {ok:true,request:{id:'new-request'}};
  }});
  try{
    const button=page.getByText('Continue preserved work');
    await page.click(button);
    assert.equal(page.calls.push.length,0);
    assert.match(page.document.querySelector('[role="alert"]')?.textContent||'',/Could not continue/);
    assert.equal((button as HTMLButtonElement).disabled,false);
    refused=false;
    await page.click(button);
    assert.deepEqual(page.calls.push,['/work?view=running']);
  }finally{page.cleanup();}
});

test('the user chooses the engine and confirms once without sending a manifest or budget', async () => {
  const {render}=await import('../../../lib/test/render.ts');
  const page=await render('preserved-work-continuation.tsx',{runId:'parent-run',
    offer:{requiresLocalSource:false,stage:4,count:12,options:[{engine:'claude',reason:null},{engine:'codex',reason:'limited'}]}},
    {backend:()=>({ok:true,requestId:'child'})});
  try{
    assert.match(page.document.body.textContent||'',/12 saved clips/);
    assert.doesNotMatch(page.document.body.textContent||'',/Continue with Codex/);
    await page.click(page.getByText('Continue with Claude'));
    await page.click(page.getByText('Back'));
    assert.equal(page.calls.backend.length,0);
    await page.click(page.getByText('Continue with Claude'));
    await page.click(page.getByText('Confirm and continue with Claude'));
    assert.equal(page.calls.backend.length,1);
    assert.deepEqual(JSON.parse(JSON.stringify((page.calls.backend[0].init as any).body)),
      {kind:'continue',source:'dashboard',runId:'parent-run',finishEngine:'claude'});
    assert.deepEqual(page.calls.push,['/work?view=running']);
  }finally{page.cleanup();}
});

for (const engine of ['Claude','Codex']) test('retained audio requires an explicit decision with '+engine, async()=>{
  const {render}=await import('../../../lib/test/render.ts');
  const page=await render('preserved-work-continuation.tsx',{runId:'parent-run',
    // Offer from the native retained-finish PostgreSQL lifecycle.
    offer:JSON.parse(readFileSync(join(import.meta.dirname,'../../../lib/test/fixtures/retained-audio.json'),'utf8'))},
    {backend:()=>({ok:true,requestId:'child'}),bridge:{localInputReauthorizationState:async()=>sample.ready}});
  try {
    const confirm=()=>page.getByText('Confirm and continue with '+engine) as HTMLButtonElement;
    await page.click(page.getByText('Continue with '+engine));
    assert.ok(confirm().disabled);
    const pick=(i:number)=>page.click(page.document.querySelectorAll('input')[i] as HTMLInputElement);
    await pick(1);
    await page.click(page.getByText('Back'));
    await page.click(page.getByText('Continue with '+engine));
    assert.ok(confirm().disabled);
    await pick(engine==='Claude'?1:0);
    await page.click(confirm());
    assert.equal(page.calls.backend.length,1);
    assert.deepEqual(JSON.parse(JSON.stringify((page.calls.backend[0].init as any).body)),
      {kind:'continue',source:'dashboard',runId:'parent-run',finishEngine:engine.toLowerCase(),finishChoices:{audio:engine==='Claude'?'mix':'preserve'}});
  } finally {page.cleanup();}
});

// Captured from signed Desktop 0.4.335 localRunInputReauthorizationState
// and reauthorizeLocalRunInputs using the restart recovery fixture.
const sample=JSON.parse(readFileSync(join(import.meta.dirname,'../../../lib/test/fixtures/retained-source.json'),'utf8'));
for (const scenario of ['absent','offline','cancel','mismatch','lost-again','reconnect','lost-at-confirm']) {
  test('retained work checks local access before submission: '+scenario,async()=>{
    const {render}=await import('../../../lib/test/render.ts');
    let ready=scenario==='lost-at-confirm';
    const page=await render('preserved-work-continuation.tsx',{runId:'parent-run',
      offer:{requiresLocalSource:true,stage:4,count:12,options:[{engine:'claude',reason:null}]}},
      {backend:()=>({ok:true}),bridge:scenario==='absent'?{}:{
        localInputReauthorizationState:async(id:string)=>{
          assert.equal(id,'parent-run');
          if(scenario==='offline') throw Error('offline');
          return ready?sample.ready:sample.missing;
        },
        reauthorizeRunInputs:async(id:string)=>{
          assert.equal(id,'parent-run');
          ready=scenario==='reconnect';
          return sample[scenario]||sample.restored;
        }
      }});
    try {
      if(!ready) assert.equal(page.queryByText('Continue with Claude'),null);
      if(['absent','offline'].includes(scenario)){
        assert.ok(page.queryByText('Check file access again'));
      } else if(!ready) {
        await page.click(page.getByText('Reconnect original source'));
        assert.equal(page.calls.backend.length,0);
        if(scenario==='mismatch') assert.match(page.document.body.textContent||'',/exact original source/);
      }
      if(ready){
        await page.click(page.getByText('Continue with Claude'));
        if(scenario==='lost-at-confirm') ready=false;
        await page.click(page.getByText('Confirm and continue with Claude'));
      }
      if(!ready) assert.equal(page.queryByText('Continue with Claude'),null);
      assert.equal(page.calls.backend.length,Number(scenario==='reconnect'));
      assert.equal(page.calls.push.length,Number(scenario==='reconnect'));
    } finally {page.cleanup();}
  });
}
