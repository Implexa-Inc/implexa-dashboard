import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { trainingContinuityStatus, trainingCarryCoversSession, prepareTrainingRun, managerTrainingRunPreflight, trainingSuccessorAdoptionActionAvailable, trainingSuccessorAdoptionPreview,
  trainingSuccessorAdoptionReceipt, trainingProposedAdoptionPreview, preparedTrainingTestQuery } from './manager-training-run-preflight.ts';

const TARGET = '33333333-3333-4333-8333-333333333333';
const SOURCE = '22222222-2222-4222-8222-222222222222';
const PAIR = { stage: 'planning', property: 'layout_variety', relation: 'accepted' };
test('prepared Training links and preflight cannot silently degrade into an ordinary run',()=>{
 assert.deepEqual(preparedTrainingTestQuery(undefined,undefined),{state:'none'});
 for(const [id,hash]of [[TARGET,undefined],[undefined,'a'.repeat(64)],['bad','a'.repeat(64)],[TARGET,['a'.repeat(64)]]])assert.deepEqual(preparedTrainingTestQuery(id,hash),{state:'invalid'});
 const binding={testPreparationId:SOURCE,preparationDigest:'a'.repeat(64)};
 assert.equal(preparedTrainingTestQuery(SOURCE,binding.preparationDigest).state,'prepared');
 assert.equal(managerTrainingRunPreflight(home('reference_training_ready'),TARGET,binding).state,'unavailable');
 const response={ok:true,contractVersion:'prepared-agent-training-preflight.v1',agentFamilyId:SOURCE,workflowVersionId:TARGET,
  managerTrainingRequirements:home('reference_training_ready').home.managerTrainingRequirements,trainingTest:binding};
 assert.equal(managerTrainingRunPreflight(response,TARGET,binding).state,'ready');
 assert.equal(managerTrainingRunPreflight(response,TARGET).state,'unavailable','the new contract is for an explicit prepared test only');
 assert.equal(managerTrainingRunPreflight({...response,trainingTest:{...binding,preparationDigest:'b'.repeat(64)}},TARGET,binding).state,'unavailable');
});

function home(readiness: 'reference_training_ready' | 'coach_reference_training_required' = 'coach_reference_training_required') {
  return {
    ok: true,
    home: {
      agent: { currentVersionId: TARGET },
      successorProjection: {
        contractVersion: 'agent-training-successor-projection.v1', activeVersionId: TARGET,
        eligiblePredecessor: { sessionId: '11111111-1111-4111-8111-111111111111', baseVersionId: SOURCE, acceptedLocalRecordCount: 1 },
      },
      managerTrainingRequirements: {
        contractVersion: 'manager-reference-training-readiness.v1', scope: 'workflow_version_quality_references',
        workflowVersionId: TARGET, classified: true, requiredPairs: [PAIR],
        fulfilledPairs: readiness === 'reference_training_ready' ? [PAIR] : [],
        missingPairs: readiness === 'reference_training_ready' ? [] : [PAIR], readiness,
        reason: readiness === 'reference_training_ready' ? null : 'manager_required_reference_training_missing',
      },
    },
  };
}

test('accepts only exact active-version readiness and exposes explicit predecessor recovery', () => {
  assert.deepEqual(managerTrainingRunPreflight(home('reference_training_ready'), TARGET).state, 'ready');
  assert.deepEqual(managerTrainingRunPreflight(home(), TARGET), {
    state: 'training_required', requirements: home().home.managerTrainingRequirements,
    hasEligiblePredecessor: true, successorAdoption: null,
  });
});

test('installed customers use only the exact aggregate and cannot inherit owner training actions', () => {
  const response = { ok: true, contractVersion: 'installed-agent-training-preflight.v1',
    agentFamilyId: '11111111-1111-4111-8111-111111111111', workflowVersionId: TARGET,
    managerTrainingRequirements: home('reference_training_ready').home.managerTrainingRequirements };
  assert.equal(managerTrainingRunPreflight(response, TARGET).state, 'ready');
  const absent = { ...response, managerTrainingRequirements: home().home.managerTrainingRequirements };
  assert.deepEqual(managerTrainingRunPreflight(absent, TARGET), { state: 'training_required',
    requirements: absent.managerTrainingRequirements, installedCustomer: true,
    hasEligiblePredecessor: false, successorAdoption: null });
  const optional = { ...response, managerTrainingRequirements: { ...response.managerTrainingRequirements,
    requiredPairs: [], fulfilledPairs: [], missingPairs: [], readiness: 'not_applicable', reason: null } };
  assert.equal(managerTrainingRunPreflight(optional, TARGET).state, 'ready');
  for (const bad of [{ ...response, workflowVersionId: SOURCE }, { ...response, home: home().home },
    { ...response, agentFamilyId: 'invalid' }, { ...response, contractVersion: 'unknown' },
    { ...response, managerTrainingRequirements: { ...response.managerTrainingRequirements, workflowVersionId: SOURCE } }]) {
    assert.equal(managerTrainingRunPreflight(bad, TARGET).state, 'unavailable');
  }
});

test('adoption preview is exact, version-bound, and exposes only newly adoptable records', () => {
  const preview = {
    contractVersion: 'manager-training-successor-adoption-preview.v1', targetWorkflowVersionId: TARGET,
    sourceWorkflowVersionId: SOURCE, eligibleRecordCount: 5, alreadyAdoptedRecordCount: 2,
    newlyAdoptableRecordCount: 3, eligibleRouteCount: 4, readiness: 'adoption_available', reason: null,
  };
  assert.deepEqual(trainingSuccessorAdoptionPreview(preview, TARGET), preview);
  for (const invalid of [
    { ...preview, extra: true },
    { ...preview, targetWorkflowVersionId: SOURCE },
    { ...preview, newlyAdoptableRecordCount: 5 },
    { ...preview, reason: 'task_identity_changed' },
  ]) assert.equal(trainingSuccessorAdoptionPreview(invalid, TARGET), null);
  const zeroRoutes = trainingSuccessorAdoptionPreview({ ...preview, eligibleRouteCount: 0 }, TARGET);
  assert.ok(zeroRoutes, 'zero is valid in the frozen preview contract');
  assert.equal(trainingSuccessorAdoptionActionAvailable(zeroRoutes), false, 'zero compatible routes cannot offer a carry action');
});

test('adoption receipt must echo exact preview authority and prove target readiness', () => {
  const preview = trainingSuccessorAdoptionPreview({
    contractVersion: 'manager-training-successor-adoption-preview.v1', targetWorkflowVersionId: TARGET,
    sourceWorkflowVersionId: SOURCE, eligibleRecordCount: 2, alreadyAdoptedRecordCount: 0,
    newlyAdoptableRecordCount: 2, eligibleRouteCount: 1, readiness: 'adoption_available', reason: null,
  }, TARGET)!;
  const ids = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'];
  const receipt = {
    ok: true, contractVersion: 'manager-training-successor-adoption.v1', created: true,
    agentSlug: 'visual-compositor', targetWorkflowVersionId: TARGET, sourceWorkflowVersionId: SOURCE,
    adoptedRecordCount: 2, adoptionReceiptIds: ids, eligibleRouteCount: 1,
    adoptionSetDigest: 'a'.repeat(64), managerTrainingRequirements: home('reference_training_ready').home.managerTrainingRequirements,
  };
  assert.deepEqual(trainingSuccessorAdoptionReceipt(receipt, 'visual-compositor', preview), receipt);
  for (const invalid of [
    { ...receipt, sourceWorkflowVersionId: TARGET },
    { ...receipt, adoptedRecordCount: 1 },
    { ...receipt, eligibleRouteCount: 2 },
    { ...receipt, adoptionReceiptIds: [...ids].reverse() },
    { ...receipt, managerTrainingRequirements: home().home.managerTrainingRequirements },
  ]) assert.equal(trainingSuccessorAdoptionReceipt(invalid, 'visual-compositor', preview), null);
});

test('fails closed on stale, malformed, or widened training projections', () => {
  const candidates = [
    null,
    { ...home(), extra: true }, // root widening is harmless; nested authority is what is exact
    { ...home(), home: { ...home().home, successorProjection: { ...home().home.successorProjection, activeVersionId: SOURCE } } },
    { ...home(), home: { ...home().home, managerTrainingRequirements: { ...home().home.managerTrainingRequirements, workflowVersionId: SOURCE } } },
    { ...home(), home: { ...home().home, managerTrainingRequirements: { ...home().home.managerTrainingRequirements, extra: true } } },
  ];
  assert.equal(managerTrainingRunPreflight(candidates[0], TARGET).state, 'unavailable');
  assert.equal(managerTrainingRunPreflight(candidates[1], TARGET).state, 'training_required');
  for (const candidate of candidates.slice(2)) {
    assert.equal(managerTrainingRunPreflight(candidate, TARGET).state, 'unavailable');
  }
});

function optionalHome() {
  const result = home();
  Object.assign(result.home.managerTrainingRequirements, {
    readiness: 'not_applicable', reason: null, requiredPairs: [], fulfilledPairs: [], missingPairs: [],
  });
  return { ...result, home: { ...result.home, successorAdoption: {
    contractVersion: 'manager-training-successor-adoption-preview.v1', targetWorkflowVersionId: TARGET,
    sourceWorkflowVersionId: SOURCE, eligibleRecordCount: 5, alreadyAdoptedRecordCount: 0,
    newlyAdoptableRecordCount: 5, eligibleRouteCount: 10, readiness: 'adoption_available', reason: null,
  } } };
}

test('optional training offers explicit carryover, without making empty or adopted training mandatory', () => {
  const value = optionalHome();
  const gate = managerTrainingRunPreflight(value, TARGET);
  assert.equal(gate.state, 'training_required');
  assert.ok(gate.state === 'training_required' && gate.optional === true);
  assert.equal(managerTrainingRunPreflight({ ...value, home: { ...value.home, successorAdoption: undefined } }, TARGET).state, 'ready');
  for (const count of [0, 5]) {
    const adopted = { ...value.home.successorAdoption, eligibleRecordCount: count,
      alreadyAdoptedRecordCount: count, newlyAdoptableRecordCount: 0,
      eligibleRouteCount: count ? 10 : 0, readiness: 'already_adopted' };
    assert.equal(managerTrainingRunPreflight({ ...value, home: { ...value.home, successorAdoption: adopted } }, TARGET).state, 'ready');
  }
  const malformed = { ...value.home.successorAdoption, targetWorkflowVersionId: SOURCE };
  assert.equal(managerTrainingRunPreflight({ ...value, home: { ...value.home, successorAdoption: malformed } }, TARGET).state, 'unavailable');
  const noRoute = { ...value.home.successorAdoption, eligibleRouteCount: 0,
    readiness: 'not_compatible', reason: 'training_successor_adoption_incomplete' };
  assert.equal(managerTrainingRunPreflight({ ...value, home: { ...value.home, successorAdoption: noRoute } }, TARGET).state, 'ready');
  const mandatory = { ...home(), home: { ...home().home, successorAdoption: noRoute } };
  const mandatoryGate = managerTrainingRunPreflight(mandatory, TARGET);
  assert.equal(mandatoryGate.state, 'training_required');
  assert.ok(mandatoryGate.state === 'training_required' && !mandatoryGate.optional);
});

test('optional adoption receipt proves the same exact counts and genuine zero requirements', () => {
  const value = optionalHome();
  const preview = trainingSuccessorAdoptionPreview(value.home.successorAdoption, TARGET)!;
  const ids = Array.from({ length: 5 }, (_, i) => `${String(i+1).repeat(8)}-${String(i+1).repeat(4)}-4${String(i+1).repeat(3)}-8${String(i+1).repeat(3)}-${String(i+1).repeat(12)}`);
  const receipt = { ok: true, contractVersion: 'manager-training-successor-adoption.v1', created: true,
    agentSlug: 'visual-compositor', targetWorkflowVersionId: TARGET, sourceWorkflowVersionId: SOURCE,
    adoptedRecordCount: 5, adoptionReceiptIds: ids, eligibleRouteCount: 10, adoptionSetDigest: 'a'.repeat(64),
    managerTrainingRequirements: value.home.managerTrainingRequirements };
  assert.ok(trainingSuccessorAdoptionReceipt(receipt, 'visual-compositor', preview));
  for (const invalid of [{ ...receipt, adoptedRecordCount: 4 }, { ...receipt, eligibleRouteCount: 9 },
    { ...receipt, managerTrainingRequirements: { ...receipt.managerTrainingRequirements, reason: 'unavailable' } },
    { ...receipt, managerTrainingRequirements: { ...receipt.managerTrainingRequirements, classified: false, requiredPairs: [PAIR] } },
    { ...receipt, managerTrainingRequirements: { ...receipt.managerTrainingRequirements, workflowVersionId: SOURCE } }]) {
    assert.equal(trainingSuccessorAdoptionReceipt(invalid, 'visual-compositor', preview), null);
  }
});

const INTERMEDIATE = '44444444-4444-4444-8444-444444444444';
function ancestorHome() {
  const value = optionalHome();
  return { ...value, home: { ...value.home, successorAdoption: {
    ...value.home.successorAdoption, contractVersion: 'manager-training-successor-adoption-preview.v2',
    ancestorRecovery: { planDigest: 'b'.repeat(64), versionIds: [SOURCE, INTERMEDIATE, TARGET] },
  } } };
}

test('compatible ancestor training is offered before inputs even when no references are mandatory', () => {
  const value = ancestorHome();
  const gate = managerTrainingRunPreflight(value, TARGET);
  assert.equal(gate.state, 'training_required');
  assert.ok(gate.state === 'training_required' && gate.optional);
  assert.deepEqual(gate.state === 'training_required' && gate.successorAdoption, value.home.successorAdoption);
  assert.ok(trainingSuccessorAdoptionActionAvailable(gate.state === 'training_required' ? gate.successorAdoption : null));
});

test('ancestor preview refuses unbound plans, reordered endpoints, cycles and legacy contract smuggling', () => {
  const value = ancestorHome(), preview = value.home.successorAdoption;
  const invalid = [
    { ...preview, ancestorRecovery: undefined },
    { ...preview, ancestorRecovery: { ...preview.ancestorRecovery, extra: true } },
    { ...preview, ancestorRecovery: { ...preview.ancestorRecovery, planDigest: 'not-a-digest' } },
    ...[[SOURCE, TARGET], [TARGET, INTERMEDIATE, SOURCE], [SOURCE, TARGET, TARGET],
      [SOURCE, 'not-a-version', TARGET], [SOURCE, ...Array(64).fill(INTERMEDIATE), TARGET]]
      .map(versionIds => ({ ...preview, ancestorRecovery: { ...preview.ancestorRecovery, versionIds } })),
    { ...preview, contractVersion: 'manager-training-successor-adoption-preview.v1' },
    { ...preview, alreadyAdoptedRecordCount: 6, newlyAdoptableRecordCount: 0, readiness: 'already_adopted' },
    { ...preview, eligibleRecordCount: 0, newlyAdoptableRecordCount: 0, eligibleRouteCount: 0, readiness: 'already_adopted' },
  ];
  for (const malformed of invalid) {
    assert.equal(trainingSuccessorAdoptionPreview(malformed, TARGET), null);
    assert.equal(managerTrainingRunPreflight({ ...value, home: { ...value.home, successorAdoption: malformed } }, TARGET).state, 'unavailable');
  }
  const adopted = { ...preview, alreadyAdoptedRecordCount: 5, newlyAdoptableRecordCount: 0, readiness: 'already_adopted' };
  assert.equal(managerTrainingRunPreflight({ ...value, home: { ...value.home, successorAdoption: adopted } }, TARGET).state, 'ready');
  assert.equal(managerTrainingRunPreflight({ ...home(), home: { ...home().home, successorAdoption: adopted } }, TARGET).state, 'unavailable',
    'positive adoption counts cannot hide a missing mandatory teaching');
  assert.equal(trainingSuccessorAdoptionPreview(adopted, TARGET), null,
    'ancestor already-adopted status needs independently verified ready or zero requirements');
  assert.equal(trainingProposedAdoptionPreview({ ok: true, ...preview,
    expectedAdoptionDigest: preview.ancestorRecovery.planDigest, managerPolicyRemap: null,
    managerTrainingRequirements: value.home.managerTrainingRequirements }, SOURCE, TARGET), null,
  'active-target recovery must not become a proposed-revision adoption authority');
});

test('ancestor receipt must acknowledge the exact reviewed plan, not a direct or stale carryover', () => {
  const value = ancestorHome();
  const preview = trainingSuccessorAdoptionPreview(value.home.successorAdoption, TARGET)!;
  const receipt = {
    ok: true, contractVersion: 'manager-training-successor-adoption.v2', created: true,
    agentSlug: 'visual-compositor', targetWorkflowVersionId: TARGET, sourceWorkflowVersionId: SOURCE,
    adoptedRecordCount: 5, adoptionReceiptIds: Array.from({ length: 5 }, (_, i) => `${String(i+1).repeat(8)}-${String(i+1).repeat(4)}-4${String(i+1).repeat(3)}-8${String(i+1).repeat(3)}-${String(i+1).repeat(12)}`),
    eligibleRouteCount: 10, adoptionSetDigest: 'a'.repeat(64), expectedAdoptionDigest: 'b'.repeat(64),
    managerTrainingRequirements: value.home.managerTrainingRequirements,
  };
  assert.deepEqual(trainingSuccessorAdoptionReceipt(receipt, 'visual-compositor', preview), receipt);
  for (const malformed of [
    { ...receipt, expectedAdoptionDigest: 'c'.repeat(64) },
    { ...receipt, expectedAdoptionDigest: undefined },
    { ...receipt, contractVersion: 'manager-training-successor-adoption.v1' },
    { ...receipt, sourceWorkflowVersionId: INTERMEDIATE },
    { ...receipt, adoptedRecordCount: 4 },
    { ...receipt, targetWorkflowVersionId: INTERMEDIATE },
    { ...receipt, extra: true },
  ]) assert.equal(trainingSuccessorAdoptionReceipt(malformed, 'visual-compositor', preview), null);
  const legacy = trainingSuccessorAdoptionPreview(optionalHome().home.successorAdoption, TARGET)!;
  assert.equal(trainingSuccessorAdoptionReceipt(receipt, 'visual-compositor', legacy), null);
});

test('actual PostgreSQL ancestor producer bytes pass the public consumer boundary', () => {
  // Backend ceaa8804: existing optional-taste PostgreSQL harness capture.
  // Only the existing service projections are applied: remove internal `ok`
  // from preview/requirements and add the authenticated agent slug to receipt.
  const fixture = JSON.parse(readFileSync(new URL('../test/fixtures/manager-training-ancestor-adoption.v2.json', import.meta.url), 'utf8'));
  const { ok: _previewOk, ...wirePreview } = fixture.rpcPreview;
  const { ok: _requirementsOk, ...requirements } = fixture.rpcReceipt.managerTrainingRequirements;
  const target = wirePreview.targetWorkflowVersionId;
  const preview = trainingSuccessorAdoptionPreview(wirePreview, target, requirements);
  assert.ok(preview);
  assert.ok(trainingSuccessorAdoptionActionAvailable(preview));
  assert.equal(preview.eligibleRecordCount, 3);
  assert.equal(preview.contractVersion, 'manager-training-successor-adoption-preview.v2');
  const receipt = { ...fixture.rpcReceipt, agentSlug: 'synthetic-hiking-notes', managerTrainingRequirements: requirements };
  assert.deepEqual(trainingSuccessorAdoptionReceipt(receipt, receipt.agentSlug, preview), receipt);
  const { ok: _postOk, ...post } = fixture.postAdoptionPreview;
  const after = trainingSuccessorAdoptionPreview(post, target, requirements);
  assert.ok(after);
  assert.equal(trainingSuccessorAdoptionActionAvailable(after), false);
  assert.equal(after.readiness, 'already_adopted');
  assert.equal(trainingSuccessorAdoptionReceipt({ ...receipt, expectedAdoptionDigest: 'f'.repeat(64) }, receipt.agentSlug, preview), null);
});


test('continuity needs complete positive target-bound adoption, separate from mandatory readiness',()=>{
 const req=home('reference_training_ready').home.managerTrainingRequirements;
 const adopted={contractVersion:'manager-training-successor-adoption-preview.v1',sourceWorkflowVersionId:SOURCE,targetWorkflowVersionId:TARGET,
  eligibleRecordCount:1,alreadyAdoptedRecordCount:1,newlyAdoptableRecordCount:0,eligibleRouteCount:2,readiness:'already_adopted',reason:null};
 assert.deepEqual(trainingContinuityStatus(adopted,req,TARGET),{state:'carried',count:1});
 assert.equal(trainingCarryCoversSession(adopted,req,TARGET,SOURCE),true);
 assert.equal(trainingCarryCoversSession(adopted,req,TARGET,TARGET),false);
 for(const [proof,requirements] of [[undefined,req],[adopted,null],[{...adopted,eligibleRouteCount:0},req],
  [{...adopted,eligibleRecordCount:0,alreadyAdoptedRecordCount:0,eligibleRouteCount:0},req],
  [{...adopted,eligibleRecordCount:2,alreadyAdoptedRecordCount:1,newlyAdoptableRecordCount:1},req],
  [adopted,{...req,workflowVersionId:SOURCE}]]) {
   assert.deepEqual(trainingContinuityStatus(proof,requirements as typeof req,TARGET),{state:'unknown'});
 }
});

test('stale authority is unknown, while actual teaching incompatibility needs review',()=>{
 const req=home('reference_training_ready').home.managerTrainingRequirements;
 const refusal={contractVersion:'manager-training-successor-adoption-preview.v1',sourceWorkflowVersionId:SOURCE,targetWorkflowVersionId:TARGET,
  eligibleRecordCount:0,alreadyAdoptedRecordCount:0,newlyAdoptableRecordCount:0,eligibleRouteCount:0,readiness:'not_compatible'};
 for(const reason of ['agent_active_version_changed','agent_not_owned']) {
  assert.deepEqual(trainingContinuityStatus({...refusal,reason},req,TARGET),{state:'unknown'});
 }
 for(const reason of ['task_identity_changed','manager_policy_changed','version_lineage_incompatible']) {
  assert.deepEqual(trainingContinuityStatus({...refusal,reason},req,TARGET),{state:'review',reason});
 }
});

function automaticCarryFixture(){
 const before=optionalHome();
 const after=structuredClone(before);
 Object.assign(after.home.successorAdoption,{readiness:'already_adopted',alreadyAdoptedRecordCount:5,newlyAdoptableRecordCount:0});
 const ids=Array.from({length:5},(_,i)=>`${String(i+1).repeat(8)}-${String(i+1).repeat(4)}-4${String(i+1).repeat(3)}-8${String(i+1).repeat(3)}-${String(i+1).repeat(12)}`);
 const receipt={ok:true,contractVersion:'manager-training-successor-adoption.v1',created:true,agentSlug:'video-craft',
  sourceWorkflowVersionId:SOURCE,targetWorkflowVersionId:TARGET,adoptedRecordCount:5,adoptionReceiptIds:ids,eligibleRouteCount:10,
  adoptionSetDigest:'a'.repeat(64),managerTrainingRequirements:before.home.managerTrainingRequirements};
 return {before,after,receipt};
}
test('normal owner Run carries existing compatible taste once, then rechecks before inputs',async()=>{
 const f=automaticCarryFixture(),events:string[]=[];let reads=0;
 const result=await prepareTrainingRun({slug:'video-craft',workflowVersionId:TARGET,
  read:async()=>{events.push('read');return reads++?f.after:f.before;},adopt:async(body,key)=>{
   events.push('write');assert.deepEqual(body,{expectedActiveVersionId:TARGET});
   assert.equal(key,`training-continuity:v1:${TARGET}`);return f.receipt;
  }});
 assert.equal(result.preflight.state,'ready');assert.equal(result.carryError,undefined);
 assert.deepEqual(events,['read','write','read']);
});
test('an exact adoption receipt and healthy served-owner readiness open the same Run form',async()=>{
 const f=automaticCarryFixture();
 const ready={ok:true,contractVersion:'owner-agent-training-preflight.v1',agentFamilyId:SOURCE,workflowVersionId:TARGET,
  managerTrainingRequirements:f.receipt.managerTrainingRequirements};
 for(const fresh of [ready,{...ready,workflowVersionId:SOURCE},{...ready,contractVersion:'installed-agent-training-preflight.v1'}]){
  let reads=0,posts=0;
  const result=await prepareTrainingRun({slug:'video-craft',workflowVersionId:TARGET,
   read:async()=>reads++?fresh:f.before,adopt:async()=>{posts++;return f.receipt;}});
  assert.equal(result.preflight.state,fresh===ready?'ready':'unavailable');
  assert.equal(result.carried,fresh===ready?true:undefined);
  assert.equal(posts,1);assert.equal(reads,2);
 }
});
test('carry retries retain the same durable identity after an uncertain response and reload',async()=>{
 const f=automaticCarryFixture(),keys:string[]=[];
 for(const malformed of [false,true]){
  const result=await prepareTrainingRun({slug:'video-craft',workflowVersionId:TARGET,read:async()=>f.before,
   adopt:async(_body,key)=>{keys.push(key);if(!malformed)throw Error('response lost');return {...f.receipt,adoptedRecordCount:4};}});
  assert.equal(result.preflight.state,'training_required');assert.ok(result.carryError);
 }
 assert.equal(keys.length,2);assert.equal(keys[0],keys[1]);
});
test('ready, incompatible, installed, prepared and explicitly skipped optional runs do not write',async()=>{
 const f=automaticCarryFixture();
 const incompatible=structuredClone(f.before);
 Object.assign(incompatible.home.successorAdoption,{readiness:'not_compatible',reason:'manager_policy_changed'});
 const installed={ok:true,contractVersion:'installed-agent-training-preflight.v1',agentFamilyId:SOURCE,workflowVersionId:TARGET,
  managerTrainingRequirements:f.before.home.managerTrainingRequirements};
 const binding={testPreparationId:SOURCE,preparationDigest:'a'.repeat(64)};
 const prepared={...installed,contractVersion:'prepared-agent-training-preflight.v1',trainingTest:binding};
 for(const [value,options] of [[f.after,{}],[incompatible,{}],[installed,{}],[prepared,{trainingTest:binding}],
  [f.before,{skipOptionalCarry:true}]] as const){
  let posts=0;await prepareTrainingRun({slug:'video-craft',workflowVersionId:TARGET,...options,
   read:async()=>value,adopt:async()=>{posts++;return f.receipt;}});assert.equal(posts,0);
 }
});
test('a successful carry cannot loop, ignore a moved version or rely on a missing fresh proof',async()=>{
 const f=automaticCarryFixture();
 for(const fresh of [f.before,{...f.after,home:{...f.after.home,successorAdoption:undefined}},
  {...f.after,home:{...f.after.home,agent:{currentVersionId:SOURCE}}}]){
  let reads=0,posts=0;const result=await prepareTrainingRun({slug:'video-craft',workflowVersionId:TARGET,
   read:async()=>reads++?fresh:f.before,adopt:async()=>{posts++;return f.receipt;}});
  assert.notEqual(result.preflight.state,'ready');assert.ok(result.carryError);assert.equal(posts,1);assert.equal(reads,2);
 }
});


test('active carry status is independent of the historical session while skip-review stays session-bound',()=>{
 const f=ancestorHome(),req=f.home.managerTrainingRequirements,preview=f.home.successorAdoption;
 const historical='99999999-9999-4999-8999-999999999999';
 assert.deepEqual(trainingContinuityStatus(preview,req,TARGET),{state:'available',count:5});
 assert.equal(trainingCarryCoversSession(preview,req,TARGET,historical),false);
 assert.equal(trainingCarryCoversSession(preview,req,TARGET,SOURCE),true);
 assert.equal(trainingCarryCoversSession(preview,req,TARGET,INTERMEDIATE),true);
 assert.equal(trainingCarryCoversSession(preview,req,TARGET,TARGET),false);
 const after={...preview,alreadyAdoptedRecordCount:5,newlyAdoptableRecordCount:0,readiness:'already_adopted'};
 assert.deepEqual(trainingContinuityStatus(after,req,TARGET),{state:'carried',count:5});
 assert.equal(trainingCarryCoversSession(after,req,TARGET,historical),false);
 for(const bad of [{...preview,targetWorkflowVersionId:historical}, {...preview,ancestorRecovery:{...preview.ancestorRecovery,planDigest:'bad'}}]){
  assert.deepEqual(trainingContinuityStatus(bad,req,TARGET),{state:'unknown'});
  assert.equal(trainingCarryCoversSession(bad,req,TARGET,SOURCE),false);
 }
});


test('owner applied-training aggregate stays version-bound and cannot admit missing required teaching',()=>{
 const ready={ok:true,contractVersion:'owner-agent-training-preflight.v1',agentFamilyId:SOURCE,workflowVersionId:TARGET,
  managerTrainingRequirements:home('reference_training_ready').home.managerTrainingRequirements};
 assert.equal(managerTrainingRunPreflight(ready,TARGET).state,'ready');
 assert.equal(managerTrainingRunPreflight({...ready,workflowVersionId:SOURCE},TARGET).state,'unavailable');
 assert.equal(managerTrainingRunPreflight({...ready,extra:true},TARGET).state,'unavailable');
 const required=managerTrainingRunPreflight({...ready,managerTrainingRequirements:home('coach_reference_training_required').home.managerTrainingRequirements},TARGET);
 assert.equal(required.state,'training_required');
 if(required.state==='training_required'){assert.equal(required.installedCustomer,undefined);assert.equal(required.successorAdoption,null);}
});
