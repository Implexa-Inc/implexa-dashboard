import test from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../../../lib/test/render.ts';

test('Work previews the exact saved review file and approves that gate on the same run', async t=>{
  const runId='playbook-run', gateId='current-gate', snapshotId='saved-file';
  const previews: unknown[]=[];
  const view=await render('./run-continue-box.tsx',{
    runId,agentName:'Cartoon Shorts',pending:true,
    checkpoint:{id:gateId,question:'Approve the design?',files:[{id:snapshotId,name:'design.png'}]},
  },{bridge:{previewPlaybookCheckpoint:async (selection: unknown)=>{
    previews.push(JSON.parse(JSON.stringify(selection))); return {ok:true};
  }}});
  t.after(()=>view.cleanup());
  assert.match(view.text(),/Approve the design\?/);
  assert.equal(view.document.querySelectorAll('textarea').length,0);
  await view.click(view.getByText('design.png'));
  assert.deepEqual(previews,[{runId,gateId,snapshotId}]);
  assert.equal(view.calls.backend.length,0);
  assert.equal(view.calls.refresh,0);
  await view.click(view.getByText('Approve and continue'));
  assert.equal(view.calls.backend.length,1);
  assert.deepEqual(JSON.parse(JSON.stringify((view.calls.backend[0].init as {body:unknown}).body)),
    {kind:'continue',runId,source:'dashboard',playbookCheckpointGateId:gateId});
  assert.match(view.text(),/This run will continue from the saved checkpoint/);
  assert.equal(view.calls.refresh,1);
  assert.deepEqual(view.calls.push,[]);
});
