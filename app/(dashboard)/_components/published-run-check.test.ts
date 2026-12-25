import assert from 'node:assert/strict';
import test from 'node:test';
import { publishedRunOption, prepareTrainingRun } from '../../../lib/manager-training-run-preflight.ts';
import { render } from '../../../lib/test/render.ts';
// Real Backend PostgreSQL publisher check with an additive specialist successor,
// plus Desktop pickDeferredRunInput on a local synthetic H.264 clip. The native
// session id is renewed on each pick. No credentials or content travel here.
import f from '../../../lib/test/fixtures/publisher-check-reads.json' with { type: 'json' };
import setup from '../../../lib/test/fixtures/run-setup.json' with { type: 'json' };

const parent = f.option.body;
const pin = parent.publishedRunCheck;
const option = publishedRunOption(parent, parent.agentFamilyId, parent.installedVersionId)!;
const accountId = '43000000-0000-4000-8000-000000002701';
const slug = setup.empty.slug;
test('a publisher can select only a fresh projection of a different release in the same family', () => {
  assert.deepEqual(option.publishedRunCheck, pin);
  assert.equal(publishedRunOption(parent, parent.installedVersionId, parent.agentFamilyId), null);
  for (const invalid of [null, f.ineligible.body, f.unavailable.body, f.runGate.body,
    {...parent, inputContract: {version:1, fields: [null]}},
    {...parent, inputContractDigest: ''}, {...parent, versionNumber: 0},
    {...parent, publishedRunCheck:{...pin, versionId:parent.installedVersionId}},
    {...parent, publishedRunCheck:{...pin, snapshotDigest:'stale'}},
    {...parent, publishedRunCheck:{...pin, trainingTest:true}}]) {
    assert.equal(publishedRunOption(invalid, parent.agentFamilyId, parent.installedVersionId), null);
  }
});

test('a buyer or wrong-family read cannot authorize a publisher check or trigger adoption', async () => {
  for (const gate of [setup.preflight, {...f.runGate.body, contractVersion:setup.preflight.contractVersion},
    {...f.runGate.body,agentFamilyId:parent.installedVersionId},f.unavailable.body]) {
    const result = await prepareTrainingRun({slug,workflowVersionId:pin.versionId,publishedFamily:parent.agentFamilyId,
      read:async()=>gate,adopt:async()=>assert.fail('No adoption')});
    assert.equal(result.preflight.state,'unavailable');
  }
});

async function openCheck(judgePolicy = 'observe') {
  const starts: unknown[] = [];
  let account = accountId;
  const r = await render('agent-actions.tsx', {
    name: 'Synthetic test', slug, isActive:true, presentation:'dock', runLabel:'Review inputs',
    activeVersionNumber:option.versionNumber, workflowVersionId:pin.versionId,
    inputContract:option.inputContract, inputContractDigest:option.inputContractDigest,
    publishedTarget:{judgePolicy, accountId, agentFamilyId:parent.agentFamilyId, pin},
  }, {
    auth:{getSession:async()=>({data:{session:{access_token:'synthetic', user:{id:account}}}})},
    bridge:{
      executionMachineId:async()=>f.selection.requiredMachineId,
      pickRunInput:async()=>assert.fail('No saved file'),
      pickDeferredRunInput:async({inputSessionId}:{inputSessionId:string})=>({...f.selection,inputSessionId}),
      startRunInputPreparation:async(value:unknown)=>{starts.push(value);return {ok:true}},
    },
    backend:path=>{
      if (path===`/api/v2/agent-training/agents/${slug}?scope=run&versionId=${pin.versionId}&publishedSnapshotDigest=${pin.snapshotDigest}`) return f.runGate.body;
      if (path.endsWith('/setup?source=generated')) return setup.empty;
      if (path.endsWith('/run-admission')) return f.admitted.body;
      if (path.endsWith('/run-requests')) return f.posted.body;
      throw Error('Unexpected call '+path);
    },
  });
  return {r, starts, switchAccount:()=>{account=parent.installedVersionId}};
}
for (const changed of [false,true]) test(changed ? 'account switch stops the handoff' : 'queues public inputs once through the ordinary admission and preparation flow', async t=>{
  const {r,starts,switchAccount} = await openCheck();
  t.after(r.cleanup);
  await r.click(r.getByText('Review inputs'));
  assert.match(r.document.body.textContent!, /Testing published version 1/);
  assert.doesNotMatch(r.document.body.textContent!, /Standing instructions|Open in Claude|Run installed version/);
  await r.click(r.getByText('Choose file'));
  if(changed) switchAccount();
  await r.click(r.getByText('▶ Run now'));
  const posts = r.calls.backend.filter(c=>(c.init as {method?:string}).method==='POST');
  assert.deepEqual(posts.map(c=>c.path), changed ? [] : ['/api/v2/me/run-admission','/api/v2/me/run-requests']);
  if (changed) return assert.equal(starts.length,0);
  const body = JSON.parse(JSON.stringify((posts[1].init as {body:unknown}).body));
  assert.deepEqual(body.publishedRunCheck,pin);
  assert.equal(body.workflowVersionId,pin.versionId);
  assert.equal(body.inputContractDigest,option.inputContractDigest);
  assert.equal(body.deferredInputManifest.presenter_video.selectionId,f.selection.selectionId);
  assert.equal(body.requiredMachineId,f.selection.requiredMachineId);
  assert.equal(body.trainingTest,undefined);
  assert.deepEqual(JSON.parse(JSON.stringify(starts)),[{preparationId:f.posted.body.preparation.id,selectionIds:[f.selection.selectionId]}]);
});

for (const [mode, label] of [
  ['automatic', 'fix and recheck open drafts locally'],
  ['observe', 'fix and recheck open drafts locally'],
  ['every_run', 'fix and recheck open drafts locally'],
  ['off', 'You previously turned off automatic review.'],
  ['unknown', 'Review and repair settings could not be verified.'],
]) test('published input review shows the existing quality setting for '+mode, async t => {
  const {r, starts} = await openCheck(mode);
  t.after(r.cleanup);
  await r.click(r.getByText('Review inputs'));
  assert.equal(r.text().includes('Tukido Judge automatically reviews finished work using your subscription'), mode==='automatic'||mode==='observe'||mode==='every_run');
  assert.ok(r.document.body.textContent!.includes(label));
  assert.equal(r.calls.backend.filter(c => (c.init as {method?:string}).method==='POST').length, 0);
  assert.equal(starts.length, 0);
});
