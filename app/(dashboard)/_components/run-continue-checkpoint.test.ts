import test from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../../../lib/test/render.ts';
import { parsePlaybookGithubIssueTitle } from '../../../lib/playbook-github-issue-title.ts';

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

test('the private GitHub preview shows the actual title change and sends its exact approval digest', async t=>{
  const action={repository:'fixture/private-sandbox',issueNumber:2,beforeTitle:'Before approval',
    afterTitle:'Approved title',approvalDigest:'a'.repeat(64),state:'pending',receipt:null};
  const connectorAction=parsePlaybookGithubIssueTitle(action);
  assert.ok(connectorAction);
  const view=await render('./run-continue-box.tsx',{
    runId:'same-work-run',agentName:'GitHub pilot',pending:true,
    checkpoint:{id:'github-gate',question:'Apply this title change?',files:[],connectorAction},
  });
  t.after(()=>view.cleanup());
  assert.match(view.text(),/fixture\/private-sandbox #2/);
  assert.match(view.text(),/Before approval/);
  assert.match(view.text(),/Approved title/);
  assert.equal(view.calls.backend.length,0);
  await view.click(view.getByText('Approve title change'));
  assert.deepEqual(JSON.parse(JSON.stringify((view.calls.backend[0].init as {body:unknown}).body)),{
    kind:'continue',runId:'same-work-run',source:'dashboard',playbookCheckpointGateId:'github-gate',
    connectorApprovalDigest:action.approvalDigest,
  });
  const receipt={eventId:99,eventAt:'2026-12-01T00:00:12Z',title:action.afterTitle};
  assert.equal(parsePlaybookGithubIssueTitle({...action,state:'verified',receipt})?.receipt?.eventId,99);
  assert.equal(parsePlaybookGithubIssueTitle({...action,state:'verified',receipt:{...receipt,title:'Mismatch'}}),null);
});
