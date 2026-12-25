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
    offer:{stage:4,count:12,options:[{engine:'claude',reason:null},{engine:'codex',reason:'limited'}]}},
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
