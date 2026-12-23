import { test } from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../../../lib/test/render.ts';
import fixture from '../../../test-fixtures/generated/capability-admission.v1.json' with { type: 'json' };

const REQUEST = '414249d0-3715-4493-a45c-1f070724b502';
const RUN = 'f2eb0cae-2093-4626-8c49-f84bf4b71383';
const PATH = `/api/v2/me/run-requests/${REQUEST}/control-plane-retry`;
const GRANT = '5b1f6c2e-2c1b-4b1e-9a3e-1f1f1f1f1f1f';
const VERSION = 'c3350000-0000-4000-8000-000000000010';
const CLAIM = /No work or provider action started/;
const ELIGIBLE = { ok: true, eligible: true, alreadyQueued: false, grantId: GRANT, workflowVersionId: VERSION, drainRetryEpoch: 2,
  inputBindingsDigest: 'b'.repeat(64), failureCode: 'child_exited_before_attachment',
  // server-owned authority that must never be echoed back
  failedLaunchAttemptId: '70230697-2bc9-4fbc-9a76-827e601ccd52', failedFencingEpoch: 4, intentDigest: 'c'.repeat(64) };
const button = (r: Awaited<ReturnType<typeof render>>, text: string) => {
  const found = [...r.document.querySelectorAll('button')].find(b => b.textContent === text);
  assert.ok(found, `missing button ${text}`);
  return found;
};
const settle = async (r: Awaited<ReturnType<typeof render>>) => { await r.act(async () => { await new Promise(res => setTimeout(res, 20)); }); };
const NO_LOCAL_BRIDGE = { localInputReauthorizationState: async () => ({ ok: true, applicable: false }) };
const backend = (opts: { eligibility?: unknown; post?: (init: unknown) => unknown }) => (path: string, init: unknown) => {
  const method = (init as { method?: string })?.method || 'GET';
  if (path !== PATH) throw new Error(`unexpected path ${path}`);
  if (method === 'GET') return opts.eligibility ?? ELIGIBLE;
  return opts.post ? opts.post(init) : { ok: true, requeued: true, alreadyQueued: false, drainRetryEpoch: 3, grantId: GRANT };
};

test('a saved prelaunch storage refusal offers a local review without redeeming the retry grant', async () => {
  const card = fixture.scenarios.workspace_disk_short.verdict.setupRequired;
  let posts = 0;
  const opened: string[] = [];
  const r = await render('control-plane-retry.tsx', { requestId: REQUEST, runId: RUN }, {
    backend: backend({ eligibility: { ...ELIGIBLE, failureCode: 'capability_setup_required',
      workflowVersionId: card.agent.workflow_version_id, setupRequired: card }, post: () => { posts++; } }),
    bridge: { ...NO_LOCAL_BRIDGE, executionMachineId: async () => card.machine.id,
      openStorageReview: async (id: string) => { opened.push(id); return { ok: true }; } },
  });
  try {
    await settle(r);
    assert.match(r.text(), /At the last check on Mac mini/);
    const link = r.getByText('Check current space in Setup').getAttribute('href');
    assert.ok(link?.includes('/machine/' + card.machine.id + '/version/' + card.agent.workflow_version_id));
    await r.click(button(r, 'Find removable Tukido files'));
    assert.deepEqual(opened, [card.machine.id]);
    assert.equal(posts, 0);
  } finally { r.cleanup(); }
});

test('paid prelaunch recovery uses the same owner grant, without a parent no-work claim', async () => {
  const r = await render('control-plane-retry.tsx', { requestId: REQUEST, runId: RUN }, {
    backend: backend({ eligibility: { ...ELIGIBLE, failureCode: 'paid_prelaunch_recovery' } }), bridge: NO_LOCAL_BRIDGE,
  });
  try {
    await settle(r);
    assert.match(r.text(), /Resume the same approved paid batch/);
    assert.match(r.text(), /does not approve a new batch/);
    assert.doesNotMatch(r.text(), CLAIM);
    await r.click(button(r, 'Retry safely'));
    await r.click(button(r, 'Queue the same request'));
    await settle(r);
    assert.deepEqual(JSON.parse(JSON.stringify(r.calls.backend[1].init)), { jwt: 'test-jwt', method: 'POST', body: { grantId: GRANT } });
    assert.match(r.text(), /No extra paid authority was created/);
    assert.doesNotMatch(r.text(), CLAIM);
  } finally { r.cleanup(); }
});

test('paid expired lease retirement is explicit and never claims process death or no work', async () => {
  const r = await render('control-plane-retry.tsx', { requestId: REQUEST, runId: RUN }, {
    backend: backend({ eligibility: { ...ELIGIBLE, failureCode: 'paid_prelaunch_recovery', leaseRetirementRequired: true } }), bridge: NO_LOCAL_BRIDGE,
  });
  try {
    await settle(r);
    assert.match(r.text(), /does not prove that an unknown process died/);
    assert.doesNotMatch(r.text(), CLAIM);
    await r.click(button(r, 'Retry safely'));
    assert.match(r.text(), /Retire the expired lease and queue the same approved batch/);
    await r.click(button(r, 'Queue the same request'));
    await settle(r);
    assert.deepEqual(JSON.parse(JSON.stringify(r.calls.backend[1].init)), { jwt: 'test-jwt', method: 'POST', body: { grantId: GRANT } });
    assert.match(r.text(), /No extra paid authority was created/);
  } finally { r.cleanup(); }
});

test('paid issued-contract recovery confirms one extra slot and preserves history without claiming death', async () => {
  const r = await render('control-plane-retry.tsx', { requestId: REQUEST, runId: RUN }, {
    backend: backend({ eligibility: { ...ELIGIBLE, failureCode: 'paid_unacknowledged_lease_retirement', leaseRetirementRequired: true } }), bridge: NO_LOCAL_BRIDGE,
  });
  try {
    await settle(r);
    assert.match(r.text(), /received its tool contract but never acknowledged process start/);
    assert.match(r.text(), /contract and history remain preserved/);
    assert.match(r.text(), /does not prove that an unknown process died/);
    assert.doesNotMatch(r.text(), /never completed its mandatory tool-contract issuance/);
    assert.doesNotMatch(r.text(), CLAIM);
    await r.click(button(r, 'Retry safely'));
    assert.match(r.text(), /use the one additional recovery/);
    await r.click(button(r, 'Queue the same request'));await settle(r);
    assert.deepEqual(JSON.parse(JSON.stringify(r.calls.backend[1].init)), { jwt: 'test-jwt', method: 'POST', body: { grantId: GRANT } });
    assert.match(r.text(), /No extra paid authority was created/);
  } finally { r.cleanup(); }
});

test('closed paid owner recovery confirms one extra slot without pretending lease or process death',async()=>{
  const r=await render('control-plane-retry.tsx',{requestId:REQUEST,runId:RUN},{
    backend:backend({eligibility:{...ELIGIBLE,failureCode:'paid_owner_closed_prelaunch_recovery',leaseRetirementRequired:false}}),bridge:NO_LOCAL_BRIDGE,
  });
  try {
    await settle(r);assert.match(r.text(),/attempt is already closed/);
    assert.match(r.text(),/recorded failure cause is unknown/);assert.match(r.text(),/does not prove process death/);
    assert.doesNotMatch(r.text(),CLAIM);assert.doesNotMatch(r.text(),/Retire the expired lease/);
    await r.click(button(r,'Retry safely'));assert.match(r.text(),/one additional recovery for this closed attempt/);
    await r.click(button(r,'Queue the same request'));await settle(r);
    assert.deepEqual(JSON.parse(JSON.stringify(r.calls.backend[1].init)),{jwt:'test-jwt',method:'POST',body:{grantId:GRANT}});
    assert.match(r.text(),/No extra paid authority was created/);
  }finally{r.cleanup();}
});

test('bounded closed class shows count and posts only the opaque grant',async()=>{
  const r=await render('control-plane-retry.tsx',{requestId:REQUEST,runId:RUN},{
    backend:backend({eligibility:{...ELIGIBLE,failureCode:'paid_owner_closed_prelaunch_recovery',noWorkEvidence:{ownerRecoveryIndex:1,ownerRecoveryLimit:5}}}),bridge:NO_LOCAL_BRIDGE,
  });
  try{
    await settle(r);assert.match(r.text(),/Owner recovery 1 of 5/);assert.match(r.text(),/any paid claim blocks/);
    assert.doesNotMatch(r.text(),CLAIM);assert.doesNotMatch(r.text(),/one additional owner-approved recovery/);
    await r.click(button(r,'Retry safely'));assert.match(r.text(),/Use owner recovery 1 of 5/);
    await r.click(button(r,'Queue the same request'));await settle(r);
    assert.deepEqual(JSON.parse(JSON.stringify(r.calls.backend[1].init)),{jwt:'test-jwt',method:'POST',body:{grantId:GRANT}});
    assert.match(r.text(),/No extra paid authority was created/);
  }finally{r.cleanup();}
});

test('settled batch resume describes reuse, not no-submission, and posts only the opaque grant',async()=>{
  const r=await render('control-plane-retry.tsx',{requestId:REQUEST,runId:RUN},{backend:backend({eligibility:{...ELIGIBLE,
    failureCode:'paid_settled_batch_resume',noWorkEvidence:{ownerRecoveryIndex:3,ownerRecoveryLimit:5,priorWorkerStarted:true,globalNoActionProven:false}}}),
    bridge:{localInputReauthorizationState:async()=>({ok:true,applicable:false,paidSettlementArchiveChecked:true})}});
  try{
    await settle(r);assert.match(r.text(),/reusing those settled clips/);assert.match(r.text(),/remaining unclaimed items/);
    assert.match(r.text(),/Owner recovery 3 of 5/);assert.doesNotMatch(r.text(),CLAIM);
    assert.doesNotMatch(r.text(),/proved no managed paid submission|any paid claim blocks|No managed paid execution claim was issued/);
    await r.click(button(r,'Retry safely'));await r.click(button(r,'Queue the same request'));await settle(r);
    assert.deepEqual(JSON.parse(JSON.stringify(r.calls.backend[1].init)),{jwt:'test-jwt',method:'POST',body:{grantId:GRANT}});
    assert.match(r.text(),/No extra paid authority was created/);
  }finally{r.cleanup();}
});
test('same-request paid outbox must finish local recovery before the grant can be consumed',async()=>{
  const observed: unknown[]=[];
  const r=await render('control-plane-retry.tsx',{requestId:REQUEST,runId:RUN},{backend:backend({eligibility:{...ELIGIBLE,
    failureCode:'paid_settled_batch_resume'}}),bridge:{localInputReauthorizationState:async(...args:unknown[])=>{
      observed.push(args);return{ok:false,error:'paid_action_settlement_recovery_pending'};}}});
  try{
    await settle(r);await r.click(button(r,'Retry safely'));await r.click(button(r,'Queue the same request'));await settle(r);
    assert.deepEqual(JSON.parse(JSON.stringify(observed)),[[RUN,REQUEST]]);
    assert.equal(r.calls.backend.length,1,'no grant-consuming POST while local evidence is pending');
    assert.match(r.text(),/recovering and archiving the existing paid clip/);assert.match(r.text(),/Nothing was queued/);
  }finally{r.cleanup();}
});
test('render-only recovery describes no further purchases and requires the loaded render readiness before consuming the grant',async()=>{
  const eligibility={...ELIGIBLE,failureCode:'paid_settled_batch_resume',noWorkEvidence:{renderOnly:true,ownerRecoveryIndex:5,ownerRecoveryLimit:5}};
  for(const state of [
    {ok:false,error:'paid_action_render_recovery_pending'},
    {ok:true,applicable:false,paidSettlementArchiveChecked:true},
    {ok:true,applicable:false,paidSettlementArchiveChecked:true,paidRenderReadinessChecked:true,paidRenderBindingVersion:0},
    {ok:true,applicable:false,paidSettlementArchiveChecked:true,paidRenderReadinessChecked:true,paidRenderBindingVersion:1},
  ]){
    const r=await render('control-plane-retry.tsx',{requestId:REQUEST,runId:RUN},{backend:backend({eligibility}),
      bridge:{localInputReauthorizationState:async(runId:string,requestId?:string)=>{
        assert.equal(runId,RUN);assert.equal(requestId,REQUEST);return state;}}});
    try{
      await settle(r);assert.match(r.text(),/All approved clips are settled/);assert.match(r.text(),/No media purchase is authorized/);
      assert.match(r.text(),/Owner recovery 5 of 5/);assert.doesNotMatch(r.text(),/remaining unclaimed items/);assert.doesNotMatch(r.text(),CLAIM);
      await r.click(button(r,'Retry safely'));await r.click(button(r,'Queue the same request'));await settle(r);
      if('paidRenderBindingVersion' in state&&state.paidRenderBindingVersion===1){
        assert.deepEqual(JSON.parse(JSON.stringify(r.calls.backend[1].init)),{jwt:'test-jwt',method:'POST',body:{grantId:GRANT}});
        assert.match(r.text(),/queued for rendering and delivery/);assert.doesNotMatch(r.text(),CLAIM);
      }else{assert.equal(r.calls.backend.length,1);assert.match(r.text(),/nothing was queued/i);}
    }finally{r.cleanup();}
  }
});
test('render-only readiness is rechecked after reconnecting the original input',async()=>{
  let reads=0;
  const r=await render('control-plane-retry.tsx',{requestId:REQUEST,runId:RUN},{backend:backend({eligibility:{...ELIGIBLE,
    failureCode:'paid_settled_batch_resume',noWorkEvidence:{renderOnly:true}}}),bridge:{
      localInputReauthorizationState:async()=>({ok:true,applicable:true,required:++reads===1,paidSettlementArchiveChecked:true,
        paidRenderReadinessChecked:true,paidRenderBindingVersion:reads===1?1:null}),
      reauthorizeRunInputs:async()=>({ok:true})}});
  try{await settle(r);await r.click(button(r,'Retry safely'));await r.click(button(r,'Queue the same request'));await settle(r);
    assert.equal(reads,2);assert.equal(r.calls.backend.filter(c=>(c.init as {method?:string}).method==='POST').length,0);
  }finally{r.cleanup();}
});
test('an older app cannot silently skip the settled-batch local archive check',async()=>{
  const r=await render('control-plane-retry.tsx',{requestId:REQUEST,runId:RUN},{backend:backend({eligibility:{...ELIGIBLE,
    failureCode:'paid_settled_batch_resume'}}),bridge:NO_LOCAL_BRIDGE});
  try{
    await settle(r);await r.click(button(r,'Retry safely'));await r.click(button(r,'Queue the same request'));await settle(r);
    assert.equal(r.calls.backend.length,1);assert.match(r.text(),/cannot confirm that paid settlement recovery finished/);
    assert.match(r.text(),/nothing was queued/);
  }finally{r.cleanup();}
});
test('ordinary retry does not opt into the paid outbox preflight',async()=>{
  let observed=false;
  const r=await render('control-plane-retry.tsx',{requestId:REQUEST,runId:RUN},{backend:backend({}),bridge:{
    localInputReauthorizationState:async(runId:string,requestId?:string)=>{
      assert.equal(runId,RUN);assert.equal(requestId,undefined);observed=true;return{ok:true,applicable:false};}}});
  try{
    await settle(r);await r.click(button(r,'Retry safely'));await r.click(button(r,'Queue the same request'));await settle(r);
    assert.equal(observed,true);assert.equal(r.calls.backend.length,2);assert.match(r.text(),/Queued again safely/);
  }finally{r.cleanup();}
});

test('poststart unclaimed recovery never claims no work, and future prelaunch retains unknown history',async()=>{
  for(const failureCode of ['paid_poststart_unclaimed','paid_owner_closed_prelaunch_recovery']) {
    const r=await render('control-plane-retry.tsx',{requestId:REQUEST,runId:RUN},{backend:backend({eligibility:{...ELIGIBLE,failureCode,
      noWorkEvidence:{ownerRecoveryIndex:2,ownerRecoveryLimit:5,priorWorkerStarted:true,globalNoActionProven:false}}}),bridge:NO_LOCAL_BRIDGE});
    try{
      await settle(r);assert.doesNotMatch(r.text(),CLAIM);assert.match(r.text(),/Owner recovery 2 of 5/);
      assert.match(r.text(),failureCode==='paid_poststart_unclaimed'?/worker started.*failed, empty result/i:/earlier worker ran/i);
      await r.click(button(r,'Retry safely'));await r.click(button(r,'Queue the same request'));await settle(r);
      assert.deepEqual(JSON.parse(JSON.stringify(r.calls.backend[1].init)),{jwt:'test-jwt',method:'POST',body:{grantId:GRANT}});
    }finally{r.cleanup();}
  }
});

test('eligible: the claim, the explicit distinction, confirmation, then POST with the grant only and the JWT', async () => {
  const r = await render('control-plane-retry.tsx', { requestId: REQUEST, runId: RUN }, { backend: backend({}), bridge: NO_LOCAL_BRIDGE });
  try {
    await settle(r);
    assert.equal(r.calls.backend.length, 1, 'one eligibility read');
    assert.equal(r.calls.backend[0].path, PATH);
    assert.deepEqual(JSON.parse(JSON.stringify(r.calls.backend[0].init)), { jwt: 'test-jwt' });
    assert.match(r.text(), /Retry safely — no work started previously/);
    assert.match(r.text(), CLAIM, 'affirmative eligibility may carry the claim');
    assert.match(r.text(), /Retry safely: same request and frozen inputs/);
    assert.match(r.text(), /Run again: creates a new request/);
    await r.click(button(r, 'Retry safely'));
    assert.equal(r.calls.backend.length, 1, 'opening the confirmation sends nothing');
    await r.click(button(r, 'Queue the same request'));
    await settle(r);
    assert.equal(r.calls.backend.length, 2);
    assert.equal(r.calls.backend[1].path, PATH);
    assert.deepEqual(JSON.parse(JSON.stringify(r.calls.backend[1].init)), { jwt: 'test-jwt', method: 'POST', body: { grantId: GRANT } });
    assert.doesNotMatch(JSON.stringify(r.calls.backend[1].init), /70230697|failedFencingEpoch|launchAttempt|fencingEpoch|proof|expected|digest|workflowVersion/i);
    assert.match(r.text(), /Queued again safely — same request, frozen inputs/);
    assert.equal(r.document.querySelectorAll('button').length, 0);
  } finally { r.cleanup(); }
});

test('a restarted Desktop restores the exact local source before consuming the retry grant', async () => {
  let restored = false;
  let reconnects = 0;
  const r = await render('control-plane-retry.tsx', { requestId: REQUEST, runId: RUN }, {
    backend: backend({}),
    bridge: {
      localInputReauthorizationState: async () => ({ ok: true, applicable: true, required: !restored }),
      reauthorizeRunInputs: async () => { reconnects++; restored = true; return { ok: true, recovered: 1 }; },
    },
  });
  try {
    await settle(r);
    await r.click(button(r, 'Retry safely'));
    await r.click(button(r, 'Queue the same request'));
    await settle(r);
    assert.equal(reconnects, 1);
    assert.deepEqual(r.calls.backend.map((call) => call.path), [PATH, PATH]);
    assert.match(r.text(), /Queued again safely/);
  } finally { r.cleanup(); }
});

for (const recovery of [
  { result: { ok: false, canceled: true }, message: /selection canceled/i },
  { result: { ok: false, error: 'input_digest_mismatch' }, message: /does not match the original source/i },
  { result: { ok: false, error: 'read_failed' }, message: /Could not verify the original source/i },
]) {
  test(`a local source recovery refusal ${JSON.stringify(recovery.result)} never consumes the grant`, async () => {
    const r = await render('control-plane-retry.tsx', { requestId: REQUEST, runId: RUN }, {
      backend: backend({}),
      bridge: {
        localInputReauthorizationState: async () => ({ ok: true, applicable: true, required: true }),
        reauthorizeRunInputs: async () => recovery.result,
      },
    });
    try {
      await settle(r);
      await r.click(button(r, 'Retry safely'));
      await r.click(button(r, 'Queue the same request'));
      await settle(r);
      assert.match(r.document.querySelector('[role="alert"]')?.textContent || '', recovery.message);
      assert.equal(r.calls.backend.filter((call) => (call.init as { method?: string })?.method === 'POST').length, 0);
    } finally { r.cleanup(); }
  });
}

test('a missing Desktop bridge leaves a local-source retry unqueued', async () => {
  const r = await render('control-plane-retry.tsx', { requestId: REQUEST, runId: RUN }, {
    backend: backend({}),
  });
  try {
    await settle(r);
    await r.click(button(r, 'Retry safely'));
    await r.click(button(r, 'Queue the same request'));
    await settle(r);
    assert.match(r.text(), /Open this run in Tukido on the source Mac/);
    assert.equal(r.calls.backend.filter((call) => (call.init as { method?: string })?.method === 'POST').length, 0);
  } finally { r.cleanup(); }
});

test('an uncertain Desktop authority response fails closed before the retry grant', async () => {
  const r = await render('control-plane-retry.tsx', { requestId: REQUEST, runId: RUN }, {
    backend: backend({}),
    bridge: { localInputReauthorizationState: async () => ({ ok: false, error: 'unavailable' }) },
  });
  try {
    await settle(r);
    await r.click(button(r, 'Retry safely'));
    await r.click(button(r, 'Queue the same request'));
    await settle(r);
    assert.match(r.text(), /Could not queue the safe retry/);
    assert.equal(r.calls.backend.filter((call) => (call.init as { method?: string })?.method === 'POST').length, 0);
  } finally { r.cleanup(); }
});

test('Keep it paused cancels without a request; double activation is single-flight', async () => {
  let posts = 0;
  const r = await render('control-plane-retry.tsx', { requestId: REQUEST, runId: RUN }, { backend: backend({ post: () => { posts += 1; return new Promise(() => {}); } }), bridge: NO_LOCAL_BRIDGE });
  try {
    await settle(r);
    await r.click(button(r, 'Retry safely'));
    await r.click(button(r, 'Keep it paused'));
    button(r, 'Retry safely');
    assert.equal(r.calls.backend.length, 1);
    await r.click(button(r, 'Retry safely'));
    const confirm = button(r, 'Queue the same request');
    await r.act(async () => { confirm.click(); confirm.click(); });
    await settle(r);
    assert.equal(posts, 1, 'a second activation while in flight sends nothing');
    assert.equal(r.calls.backend.filter((c) => (c.init as { method?: string })?.method === 'POST').length, 1);
  } finally { r.cleanup(); }
});

for (const reply of [null, {}, { ok: true }, { requeued: true }, { ok: false, requeued: false, reason: 'control_plane_retry_grant_stale' },
  { ok: false, requeued: false, reason: 'external_action_recorded' }, 'throw']) {
  test(`unconfirmed reply ${JSON.stringify(reply)} is not a claimed queue and re-reads eligibility`, async () => {
    const r = await render('control-plane-retry.tsx', { requestId: REQUEST, runId: RUN }, { backend: backend({ post: () => { if (reply === 'throw') throw new Error('network'); return reply; } }), bridge: NO_LOCAL_BRIDGE });
    try {
      await settle(r);
      await r.click(button(r, 'Retry safely'));
      await r.click(button(r, 'Queue the same request'));
      await settle(r);
      assert.match(r.document.querySelector('[role="alert"]')?.textContent || '', /Could not queue the safe retry/);
      assert.doesNotMatch(r.text(), /Queued again safely/);
      assert.equal(r.calls.backend.length, 3, 'eligibility GET, POST, then eligibility GET again');
      assert.equal((r.calls.backend[2].init as { method?: string }).method ?? 'GET', 'GET');
    } finally { r.cleanup(); }
  });
}

test('a refusal after the click that says work may have occurred removes the claim on re-read', async () => {
  let reads = 0;
  const r = await render('control-plane-retry.tsx', { requestId: REQUEST, runId: RUN }, { bridge: NO_LOCAL_BRIDGE, backend: (path: string, init: unknown) => {
    const method = (init as { method?: string })?.method || 'GET';
    if (method === 'POST') return { ok: false, requeued: false, reason: 'external_action_recorded' };
    reads += 1;
    return reads === 1 ? ELIGIBLE : { ok: false, eligible: false, reason: 'external_action_recorded' };
  } });
  try {
    await settle(r);
    assert.match(r.text(), CLAIM);
    await r.click(button(r, 'Retry safely'));
    await r.click(button(r, 'Queue the same request'));
    await settle(r);
    assert.doesNotMatch(r.text(), CLAIM, 'the claim disappears once the server says an external action may have occurred');
    assert.match(r.text(), /work or an external action may have occurred/);
    assert.equal(r.document.querySelectorAll('button').length, 0);
  } finally { r.cleanup(); }
});

test('already queued on the server renders the queued receipt and no button', async () => {
  const r = await render('control-plane-retry.tsx', { requestId: REQUEST, runId: RUN }, { backend: backend({ eligibility: { ok: true, eligible: true, alreadyQueued: true } }) });
  try {
    await settle(r);
    assert.match(r.text(), /Queued again safely/);
    assert.equal(r.document.querySelectorAll('button').length, 0);
  } finally { r.cleanup(); }
});

// NEGATIVE RENDERING: for every refused or uncertain evidence state, the no-work
// claim must not appear anywhere on the page, and nothing can be posted.
const WORK_MAY_HAVE_OCCURRED = ['consequential_work_recorded', 'external_action_recorded', 'artifact_recorded', 'review_mutation_recorded',
  'attempt_not_terminal', 'attempt_runtime_unverified', 'attempt_outcome_ambiguous', 'attempt_authority_unknown',
  'not_control_plane_attachment_failure', 'surfaced_attempt_mismatch'];
for (const reason of WORK_MAY_HAVE_OCCURRED) {
  test(`${reason}: disabled, says work may have occurred, never claims no work, Run again stays separate`, async () => {
    const r = await render('control-plane-retry.tsx', { requestId: REQUEST, runId: RUN }, { backend: backend({ eligibility: { ok: false, eligible: false, reason } }) });
    try {
      await settle(r);
      assert.doesNotMatch(r.text(), CLAIM, `no-work claim leaked for ${reason}`);
      assert.doesNotMatch(r.text(), /no work started previously/i);
      assert.match(r.text(), /Retry safely is unavailable because work or an external action may have occurred:/);
      assert.match(r.text(), /Run again: creates a new request/);
      assert.equal(r.document.querySelectorAll('button').length, 0);
      assert.equal(r.calls.backend.length, 1);
    } finally { r.cleanup(); }
  });
}
const PROMISE_NOT_KEEPABLE = ['workflow_version_unpinned', 'workflow_version_unavailable', 'workflow_version_foreign', 'workflow_version_not_applied',
  'input_contract_identity_mismatch', 'continuation_parent_unavailable', 'bootstrap_retry_cap_reached', 'execution_lifecycle_deadline_exhausted', 'control_plane_retry_already_advanced'];
for (const reason of PROMISE_NOT_KEEPABLE) {
  test(`${reason}: disabled with its explanation, never claims no work, nothing can be posted`, async () => {
    const r = await render('control-plane-retry.tsx', { requestId: REQUEST, runId: RUN }, { backend: backend({ eligibility: { ok: false, eligible: false, reason } }) });
    try {
      await settle(r);
      assert.doesNotMatch(r.text(), CLAIM, `no-work claim leaked for ${reason}`);
      assert.doesNotMatch(r.text(), /no work started previously/i);
      assert.match(r.text(), /Retry safely is unavailable: /);
      if (reason === 'execution_lifecycle_deadline_exhausted') assert.match(r.text(), /time limit for this request has passed/i);
      assert.doesNotMatch(r.text(), /work or an external action may have occurred/);
      assert.match(r.text(), /Run again: creates a new request/);
      assert.equal(r.document.querySelectorAll('button').length, 0);
      assert.equal(r.calls.backend.length, 1);
    } finally { r.cleanup(); }
  });
}
for (const eligibility of [{ ok: false, eligible: false, reason: 'request_not_found' }, { ok: false, eligible: false, reason: 'request_still_pending' },
  { ok: false, eligible: false, reason: 'request_cancelled' }, { ok: false, eligible: false, reason: 'unknown_future_reason' },
  { eligible: true, alreadyQueued: false, grantId: GRANT, workflowVersionId: VERSION },
  { ok: true, eligible: true, alreadyQueued: false, workflowVersionId: VERSION },
  { ok: true, eligible: true, alreadyQueued: false, grantId: GRANT, workflowVersionId: null }, 'throw']) {
  test(`${JSON.stringify(eligibility)} renders nothing — and therefore no claim`, async () => {
    const r = await render('control-plane-retry.tsx', { requestId: REQUEST, runId: RUN }, { backend: () => { if (eligibility === 'throw') throw new Error('down'); return eligibility; } });
    try { await settle(r); assert.equal(r.text().trim(), ''); assert.equal(r.calls.backend.length, 1); } finally { r.cleanup(); }
  });
}

test('safe retry of a tool-setup refusal checks the original Mac before consuming the same grant', async () => {
  const accountId = '33cfeef8-785b-4588-8abc-cf30c4d4313e';
  const eligibility = { ...ELIGIBLE, failureCode: 'managed_runtime_setup_required',
    setupRequired: { code: 'setup_required', reason: 'managed_runtime_setup_required',
      machine: { id: 'source-mac', online: true }, agent: { slug: 'maps', workflow_version_id: VERSION }, items: [] } };
  const checks: unknown[] = [];
  let setupOk = false;
  const r = await render('control-plane-retry.tsx', { requestId: REQUEST, runId: RUN }, {
    auth: { getSession: async () => ({ data: { session: { access_token: 'test-jwt', user: { id: accountId } } } }) },
    backend: backend({ eligibility }), bridge: { ...NO_LOCAL_BRIDGE,
      prepareInstalledAgentRuntime: async (...args: unknown[]) => {
        checks.push(JSON.parse(JSON.stringify(args)));
        return setupOk ? { ok: true } : { ok: false, reason: 'different_mac' };
      },
    },
  });
  try {
    await settle(r);
    assert.equal(r.document.querySelector('a')?.getAttribute('href'), '/workflows/maps/setup');
    await r.click(button(r, 'Retry safely'));
    await r.click(button(r, 'Queue the same request'));
    await settle(r);
    assert.match(r.text(), /original Mac before retrying/);
    assert.equal(r.calls.backend.length, 1);
    setupOk = true;
    await r.click(button(r, 'Queue the same request'));
    await settle(r);
    const check = [{ slug: 'maps', accountId, versionId: VERSION, machineId: 'source-mac' }, 'check'];
    assert.deepEqual(checks, [check, check]);
    assert.deepEqual(JSON.parse(JSON.stringify(r.calls.backend[1].init)), { jwt: 'test-jwt', method: 'POST', body: { grantId: GRANT } });
  } finally { r.cleanup(); }
});
