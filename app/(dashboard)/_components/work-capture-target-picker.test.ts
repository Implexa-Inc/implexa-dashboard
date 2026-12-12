import test from 'node:test';
import assert from 'node:assert/strict';
import {render} from '../../../lib/test/render.ts';

const selected = '10000000-0000-4000-8000-000000000001';
const versionId = '20000000-0000-4000-8000-000000000002';
const props = {
  slug:'capture-agent', name:'Capture agent', isActive:true, workflowVersionId:versionId,
  inputContractDigest:'a'.repeat(64),
  inputContract:{version:'workflow-input-contract.v1',fields:[{key:'tukido_work_capture',
    label:'Work delivery to capture', description:'Choose a verified delivery.', kind:'text',
    cardinality:'one', required:true, freshEachRun:true, order:1}]},
};
const target = {runId:selected,label:'Test delivery',deliveredAt:'2026-12-12T00:00:00Z'};
const settings = {schema:[],answers:{},note:'',runInputDefaults:{tukido_work_capture:selected}};
const backend = (path:string) => path.startsWith('/api/v2/agent-training/agents/') ? {ok:true,home:{
  agent:{currentVersionId:versionId},
  successorProjection:{contractVersion:'agent-training-successor-projection.v1',
    activeVersionId:versionId,eligiblePredecessor:null},
  managerTrainingRequirements:{contractVersion:'manager-reference-training-readiness.v1',
    scope:'workflow_version_quality_references',workflowVersionId:versionId,classified:false,
    requiredPairs:[],fulfilledPairs:[],missingPairs:[],readiness:'not_applicable',reason:null},
}} : settings;

test('the Run form requires an explicit Work choice even with one delivery and a saved value', async () => {
  let listReads = 0;
  const view = await render('agent-actions.tsx', props, {
    bridge:{workCaptureProtocolVersion:1},
    backend:path=>path==='/api/v2/me/run-admission' ? {ok:true,admitted:true}
      : path==='/api/v2/me/run-requests' ? {ok:true,request:{id:'synthetic-capture-request'}}
      : backend(path),
    fetch:async input=>{
      assert.equal(input,'/api/runs/capture-targets');
      listReads++;
      return Response.json({ok:true,targets:[target]});
    },
  });
  try {
    await view.click(view.getByText('▶ Run now'));
    assert.equal(listReads,1);
    const picker = view.document.querySelector<HTMLSelectElement>('select[aria-label="Choose what to capture"]')!;
    const run = view.getByText('▶ Run now') as HTMLButtonElement;
    assert.equal(picker.value,'');
    assert.equal(run.disabled,true);
    assert.equal(view.calls.backend.some(call=>call.path==='/api/v2/me/run-requests'),false);
    await view.act(()=>{
      picker.value=selected;
      picker.dispatchEvent(new view.window.Event('change',{bubbles:true}));
    });
    assert.equal(picker.value,selected);
    assert.equal(run.disabled,false);
    await view.click(run);
    const requests = view.calls.backend.filter(call=>call.path==='/api/v2/me/run-requests');
    assert.equal(requests.length,1);
    const submitted = requests[0].init as {body:{inputBindings:{tukido_work_capture:string}}};
    assert.equal(submitted.body.inputBindings.tukido_work_capture,selected);
  } finally {view.cleanup();}
});

test('an empty eligible list offers recheck while Run stays disabled',async()=>{
  let reads=0;
  const view = await render('agent-actions.tsx',props,{
    bridge:{workCaptureProtocolVersion:1},backend,
    fetch:async()=>Response.json({ok:true,targets:++reads===1?[]:[target]}),
  });
  try {
    await view.click(view.getByText('▶ Run now'));
    assert.match(view.text(),/There are no verified deliveries/);
    assert.ok((view.getByText('▶ Run now') as HTMLButtonElement).disabled);
    await view.click(view.getByText('Check again'));
    assert.equal(reads,2);
    assert.equal(view.document.querySelector<HTMLSelectElement>('select[aria-label="Choose what to capture"]')?.value,'');
    assert.ok((view.getByText('▶ Run now') as HTMLButtonElement).disabled);
  } finally {view.cleanup();}
});
