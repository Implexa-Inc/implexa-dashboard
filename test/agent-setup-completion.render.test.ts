import test from 'node:test';import assert from 'node:assert/strict';import {render} from '../lib/test/render.ts';
import { readFileSync } from 'node:fs';
const accountId='11111111-1111-4111-8111-111111111111',version='33333333-3333-4333-8333-333333333333';
const checklist={slug:'ready-agent',name:'Ready agent',summary:null,state:'created',source:'generated',canActivate:true,stepsLeft:0,steps:[],requiresLocal:false,readyToRun:true,setupReadAvailable:true,blockingQuestions:0,pendingQuestions:0,setupContext:{accountId,versionId:version,requiredRouteClass:'headless',needsBrowser:false,needsComputerUse:false,requiredGroups:[],missingRequiredGroups:[]}};
const props={checklist,surface:'setup',runInputs:{workflowVersionId:version,inputContract:{version:1,fields:[]},inputContractDigest:'a'.repeat(64)},statusUnavailable:false,revisePending:false};
const auth={getSession:async()=>({data:{session:{access_token:'synthetic-jwt',user:{id:accountId}}}})};
const flush=async(r:any)=>r.act(()=>new Promise(resolve=>setTimeout(resolve,15)));
test('the last required item completes Setup once through the existing activation writer, without starting work',async()=>{
 const r=await render('activation-card.tsx',props,{exportName:'ActivationCard',auth,backend:()=>({ok:true})});
 try{await flush(r);const calls=r.calls.backend.filter(c=>c.path.endsWith('/activate'));assert.equal(calls.length,1);assert.deepEqual(JSON.parse(JSON.stringify((calls[0].init as any).body)),{optIns:{},onDemand:true,completeSetup:true,expectedVersionId:version});assert.equal(r.calls.backend.some(c=>c.path==='/api/v2/me/run-requests'),false);await r.rerender(props);await flush(r);assert.equal(r.calls.backend.filter(c=>c.path.endsWith('/activate')).length,1);}finally{r.cleanup();}
});
test('unread answers, missing required input, unavailable lifecycle, pending edit and a mismatched version cannot auto-complete',async()=>{
 const cases=[{setupBlockedReason:'Finish marketplace setup first.'},{checklist:{...checklist,setupReadAvailable:false}},{checklist:{...checklist,blockingQuestions:1,readyToRun:false}},{statusUnavailable:true},{revisePending:true},{runInputs:{...props.runInputs,workflowVersionId:'44444444-4444-4444-8444-444444444444'}}];
 for(const change of cases){const r=await render('activation-card.tsx',{...props,...change},{exportName:'ActivationCard',auth,backend:()=>({ok:true})});try{await flush(r);assert.equal(r.calls.backend.filter(c=>c.path.endsWith('/activate')).length,0);}finally{r.cleanup();}}
});
test('a required permission needs the user’s deliberate choice before completion',async()=>{
 const permission={group:'shell',label:'Run commands',tier:2,optional:false,granted:false};const r=await render('activation-card.tsx',{...props,checklist:{...checklist,steps:[{id:'permissions',title:'Permissions',status:'todo',data:{items:[permission]}}]}},{exportName:'ActivationCard',auth,backend:()=>({ok:true})});
 try{await flush(r);assert.equal(r.calls.backend.filter(c=>c.path.endsWith('/activate')).length,0);await r.click(r.getByText('View'));const allow=r.document.querySelector('input[type="checkbox"]')||r.document.querySelector('[data-permission-action="shell"]');assert.ok(allow);await r.click(allow!);await flush(r);assert.equal(r.calls.backend.filter(c=>c.path.endsWith('/activate')).length,1);}finally{r.cleanup();}
});
test('failure waits for an explicit retry and an account switch cannot grant access',async()=>{
 const r=await render('activation-card.tsx',props,{exportName:'ActivationCard',auth,backend:()=>{throw Error('Temporary failure');}});
 try{await flush(r);await r.rerender(props);await flush(r);assert.equal(r.calls.backend.filter(c=>c.path.endsWith('/activate')).length,1);await r.click(r.getByText('Try again'));await flush(r);assert.equal(r.calls.backend.filter(c=>c.path.endsWith('/activate')).length,2);}finally{r.cleanup();}
 const foreign=await render('activation-card.tsx',props,{exportName:'ActivationCard',auth:{getSession:async()=>({data:{session:{access_token:'other-jwt',user:{id:'other-account'}}}})},backend:()=>({ok:true})});try{await flush(foreign);assert.equal(foreign.calls.backend.filter(c=>c.path.endsWith('/activate')).length,0);}finally{foreign.cleanup();}
});

test('a changed target while authentication is pending cannot send a stale completion',async()=>{
 let release:(value:any)=>void=()=>{};const pending=new Promise(resolve=>{release=resolve;});
 const r=await render('activation-card.tsx',props,{exportName:'ActivationCard',auth:{getSession:()=>pending},backend:()=>({ok:true})});
 try{await r.rerender({...props,runInputs:{...props.runInputs,workflowVersionId:'44444444-4444-4444-8444-444444444444'}});await r.act(()=>release({data:{session:{access_token:'synthetic-jwt',user:{id:accountId}}}}));await flush(r);assert.equal(r.calls.backend.filter(c=>c.path.endsWith('/activate')).length,0);assert.ok(r.queryByText('The agent changed. Reload Setup.'));}finally{r.cleanup();}
});

test('an unread active Setup never claims ready and keeps completion inert',async()=>{
 const r=await render('activation-card.tsx',{...props,checklist:{...checklist,state:'active',setupReadAvailable:false}},{exportName:'ActivationCard',auth,backend:()=>({ok:true})});
 try{await flush(r);assert.ok(r.queryByText('Setup status unavailable'));assert.equal(r.queryByText(/^Ready to run$/),null);assert.equal(r.calls.backend.length,0);}finally{r.cleanup();}
});

test('a native picker returning to Setup retains the file while Mac access is rechecked', async () => {
  const { empty } = JSON.parse(readFileSync(new URL('../lib/test/fixtures/run-setup.json', import.meta.url), 'utf8'));
  const ready = { ok: true, routeResolved: true, permissionsReady: true };
  let finishRecheck: (value: typeof ready) => void = () => {};
  let finishPicker: () => void = () => {};
  let finishAdmission: (value: { ok: boolean; admitted: boolean }) => void = () => {};
  let checks = 0;
  let admissions = 0;
  let preparations = 0;
  const r = await render('activation-card.tsx', {
    ...props,
    checklist: { ...checklist, slug: empty.slug, source: empty.source, state: 'active', requiresLocal: true, managedRuntimeSetup: true },
    runInputs: { ...props.runInputs, inputContract: { version: 1, fields: [{
      key: 'sales_csv', label: 'Sales CSV', kind: 'file', cardinality: 'one', required: true, order: 1, accept: '.csv',
    }] } },
  }, {
    exportName: 'ActivationCard', auth,
    bridge: {
      agentSetupReadiness: async () => ++checks === 1 ? ready : new Promise(resolve => { finishRecheck = resolve; }),
      prepareInstalledAgentRuntime: async () => ({ ok: true }),
      executionMachineId: async () => 'synthetic-machine',
      pickRunInput: async () => ({ ok: false, canceled: true }),
      pickDeferredRunInput: (input: Record<string, unknown>) => new Promise(resolve => {
        finishPicker = () => resolve({ ok: true, ...input, displayName: 'synthetic-sales.csv',
          sizeBytes: 132, mediaType: 'text/csv', fileExtension: '.csv',
          selectionId: '44444444-4444-4444-8444-444444444444', requiredMachineId: 'synthetic-machine' });
      }),
      startRunInputPreparation: async () => { preparations += 1; return { ok: true }; },
    },
    backend: path => path === '/api/v2/me/run-admission' ? ++admissions === 1
      ? new Promise(resolve => { finishAdmission = resolve; }) : { ok: true, admitted: true }
      : path === '/api/v2/me/run-requests' ? { ok: true, preparing: true, preparation: { id: 'synthetic-preparation' } }
      : path.startsWith('/api/v2/agent-training/agents/') ? { ok: true, home: {
      agent: { currentVersionId: version },
      successorProjection: { contractVersion: 'agent-training-successor-projection.v1', activeVersionId: version, eligiblePredecessor: null },
      managerTrainingRequirements: { contractVersion: 'manager-reference-training-readiness.v1',
        scope: 'workflow_version_quality_references', workflowVersionId: version, classified: false,
        requiredPairs: [], fulfilledPairs: [], missingPairs: [], readiness: 'not_applicable', reason: null },
    } } : path === `/api/v2/agents/${empty.slug}/setup?source=${empty.source}` ? empty : { ok: true },
  });
  try {
    await flush(r);
    await r.click(r.getByText(/^Run$/));
    await r.click(r.getByText('Choose file'));
    const dialog = r.document.querySelector('[role="dialog"]');
    assert.ok(dialog);
    await r.act(() => { r.window.dispatchEvent(new r.window.Event('focus')); });
    assert.equal(checks, 2);
    assert.equal(r.document.querySelector('[role="dialog"]'), dialog);
    await r.act(finishPicker);
    assert.match(dialog.textContent || '', /synthetic-sales\.csv/);
    const submit = r.getByText('▶ Run now') as HTMLButtonElement;
    assert.equal(submit.disabled, true, 'the recheck still owns start permission');
    await r.click(submit);
    assert.equal(r.calls.backend.some(call => call.path === '/api/v2/me/run-requests'), false);
    await r.act(() => finishRecheck(ready));
    assert.equal(submit.disabled, false);
    assert.match(dialog.textContent || '', /synthetic-sales\.csv/);
    await r.click(submit);
    assert.equal(admissions, 1);
    await r.act(() => { r.window.dispatchEvent(new r.window.Event('focus')); });
    assert.equal(checks, 3);
    await r.act(() => finishAdmission({ ok: true, admitted: true }));
    assert.equal(r.calls.backend.some(call => call.path === '/api/v2/me/run-requests'), false);
    assert.match(r.document.querySelector('[role="dialog"]')?.textContent || '', /synthetic-sales\.csv/);
    await r.act(() => finishRecheck(ready));
    await r.click(r.getByText('▶ Run now'));
    const requests = r.calls.backend.filter(call => call.path === '/api/v2/me/run-requests');
    assert.equal(requests.length, 1);
    assert.match(JSON.stringify(requests[0]?.init), /44444444-4444-4444-8444-444444444444/);
    assert.equal(preparations, 1);
  } finally { r.cleanup(); }
});

test('a serving-training hold sends the owner from Setup to Coach without completing Setup', async () => {
  const held = { ...checklist, readyToRun: false, stepsLeft: 1, steps: [{
    id: 'training', title: 'Coaching', status: 'todo', cta: 'Open Coach', detail: 'Apply training for this version.',
  }] };
  const r = await render('activation-card.tsx', { ...props, checklist: held }, { exportName: 'ActivationCard', auth, backend: () => ({ ok: true }) });
  try {
    await flush(r);
    assert.equal(r.getByText('Open Coach').closest('a')?.getAttribute('href'), '/training/ready-agent');
    assert.equal(r.queryByText(/^Ready to run$/), null);
    assert.equal(r.calls.backend.filter((call) => call.path.endsWith('/activate')).length, 0);
  } finally { r.cleanup(); }
});
test('an optional-only preferences card is readable without implying required answers or saving on read',async()=>{
 const optional={key:'caption',question:'Caption style',kind:'choice',optional:true,options:['Small','Large']};
 const r=await render('agent-setup-card.tsx',{slug:'ready-agent'},{auth,backend:()=>({schema:[optional],answers:{caption:'Small'},missing:[],complete:true,needs_setup:false,ready_to_run:true})});
 try{await flush(r);assert.ok(r.queryByText('Your preferences'));assert.ok(r.queryByText('Remembered for next time.'));assert.equal(r.queryByText('Questions this agent needs answered'),null);assert.equal(r.calls.backend.filter(c=>(c.init as any)?.method==='POST').length,0);}finally{r.cleanup();}
});

// Recorded from get_workflow_setup, resolveSetup, Desktop projectSetup,
// prepareRun and readRun using the same synthetic workflow and real file picker.
const inline = JSON.parse(readFileSync(new URL('../lib/test/fixtures/inline-run.json', import.meta.url), 'utf8'));
const chat = JSON.parse(readFileSync(new URL('../lib/test/fixtures/chat-run.json', import.meta.url), 'utf8'));
const legacy = chat;
// Actual GET /agents/:slug/executor for the generated agent, using the
// existing version and an active per-agent command grant.
// Captured from GET /executor in get-workflow-setup.test.js.
const firstRoute=JSON.parse(readFileSync(new URL('../lib/test/fixtures/command-chat-first.json',import.meta.url),'utf8'));
const commandRoute=JSON.parse(readFileSync(new URL('../lib/test/fixtures/command-chat-route.json',import.meta.url),'utf8'));
// Captured from Desktop createKeyVault with memoryKeychain before and after setKey for target.slug.
const flags = JSON.parse(readFileSync(new URL('../lib/test/fixtures/chat-vault-flags.json', import.meta.url),'utf8'));
// trainingRunPreflight via the full PG schema, agent-fork.postgres.test.js
// owner test copy before the compatible reference path is installed.
const trainingHold=JSON.parse(readFileSync(new URL('./fixtures/private-test-training-required.json',import.meta.url),'utf8'));
async function reviewFromChat(mode = 'ready') {
  const chat = mode.startsWith('inline') ? inline : legacy;
  const decisions:any[]=[];
  const peek=JSON.parse(readFileSync(new URL('../lib/test/fixtures/command-chat-peek.json',import.meta.url),'utf8'));
  const { setup, contract, digest } = chat;
  const target=mode==='inline-training' ? {...chat.target,versionId:trainingHold.home.agent.currentVersionId} : chat.target;
  const actions:string[] = [];
  let access = flags.empty;
  const version = target.versionId;
  const ready = { ok: true, routeResolved: true, permissionsReady: true };
  let preparations = 0;
  let macReady = !mode.endsWith('mac');
  const first=mode.startsWith('inline-first');
  const existing=mode.startsWith('inline-existing') || first;
  const shell = mode==='shell'||mode==='inline-shell';
  const r = await render('activation-card.tsx', {
    ...props, chatRun: target, chatVersion: 17, rentalCents:mode.startsWith('rent')||mode==='inline-rent'?100:undefined,
    checklist: { ...checklist, slug:target.slug, source:target.source, state:'active', requiresLocal:true,
      managedRuntimeSetup:!shell&&!existing, setupContext:{...checklist.setupContext,versionId:version,
        ...(mode.endsWith('mac') && {needsComputerUse:true,requiredRouteClass:'computer_use'}),
        ...(shell && {requiredGroups:['shell'],missingRequiredGroups:['shell']})},
      ...(mode.startsWith('inline-key') && {steps:[{id:'api-keys',title:'API keys',status:'todo',
        data:{items:[{provider:'runway',label:'Runway',required:true}]}}]}),
      ...(mode==='missing' && {blockingQuestions:2,readyToRun:false}),
      ...(existing && {...(first&&{state:'created'}),commandApprovalAccountId:accountId,steps:[{id:'permissions',status:'done',title:'Permissions',
        data:{items:[{tier:2,group:'shell',granted:true,grantScope:(mode.endsWith('-account')||first)?'account_until_revoked':'agent_until_revoked'}]}}]}),
      ...(shell && {state:'created',requiresLocal:false,stepsLeft:1,commandApprovalAccountId:accountId,
        steps:[{id:'permissions',status:'todo',title:'Permissions',cta:'Review',detail:'Allow commands.',data:{
          items:[{tier:2,group:'shell',label:'Run commands',reusableCommandApproval:true,agentOnlyCommandConsent:true,granted:false}],
        }}]}) },
    runInputs: { workflowVersionId:version, inputContract:contract, inputContractDigest:digest },
  }, {
    exportName:'ActivationCard',auth:{...auth,getUser:async()=>({data:{user:{id:accountId}}})},
    rpc: mode==='inline-rent' ? async(name,args)=>{
      assert.equal(name,'confirm_marketplace_rental');
      assert.equal(args.p_cents,100);
      assert.equal(args.p_version,target.versionId);
      actions.push('order');
      return {data:'synthetic-order'};
    } : undefined,
    bridge: {
      keysConfigured:async()=>mode==='inline-key-unavailable'?null:access.saved,
      keysGrantedFor:async()=>access.grants,
      agentSetupReadiness:async()=>({...ready,permissionsReady:macReady}),prepareInstalledAgentRuntime:async()=>{
        if (mode.startsWith('inline') && (!actions.includes('authorize') || mode==='inline-denied'))
          return {ok:false,reason:'approval_missing'};
        return {ok:true};
      },
      openAgentSetup:async (context:any)=>{assert.equal(context.versionId,version);macReady=true;return {ok:true};},
      commandApproval:async(input:any)=>{assert.equal(input.operation,'check');return {ok:true};},
      executionMachineId:async()=>'synthetic-machine',
      pickRunInput:assert.fail, pickDeferredRunInput:assert.fail,
      readRunDraft: async ({action,sessionId,...actual}:any)=>{
        if (action==='vault') {
          actions.push(action);
          assert.deepEqual(actual,{...target,provider:'runway'});
          if(mode==='inline-key') access=flags.ready;
          return mode==='inline-key-cancel'?chat.expired:chat.consume;
        }
        if (action==='access') {
          actions.push(action);
          macReady = mode==='inline-approved-mac';
          return {ok:true,mac:!macReady};
        }
        if (action==='authorize' || action==='finish') {
          actions.push(action);decisions.push(actual);
          return ((existing && mode!=='inline-first-yes')||mode==='inline-denied')?chat.expired:chat[action];
        }
        assert.equal(JSON.stringify(actual),JSON.stringify(target));
        actions.push(action);
        if (mode==='expired' || (mode==='rent-expired' && action==='consume') || (mode==='decline' && action==='bind' && actions.filter(v=>v==='bind').length===1)) return chat.expired;
        if (action==='consume') assert.equal(sessionId,chat.bind.sessionId);
        return existing && action==='peek' ? peek : chat[action];
      },
      startRunInputPreparation:async()=>{preparations++;return {ok:true};},
    },
    backend:path=>path==='/api/v2/me/run-admission'?{ok:true,admitted:true}
      :first && path.includes('/executor?reviewVersion=')?firstRoute
      :existing && !mode.endsWith('-old') && path.includes('/executor?reviewVersion=')?commandRoute
      :path.includes('/executor?reviewVersion=')?{ok:true,executorPreference:mode==='inline-conflict'?'claude':'auto',
        requiredExecutor:['inline-conflict','inline-required'].includes(mode)?'codex':null,versionId:version,chatRouting:true,chatModelV1:true}
      :path==='/api/v2/me/run-requests'?{ok:true,preparing:true,preparation:{id:'synthetic-preparation'}}
      :path.startsWith('/api/v2/agent-training/agents/')?mode==='inline-training'?trainingHold:
        mode==='inline-training-unavailable'?Promise.reject(Error('offline')):{ok:true,home:{
        agent:{currentVersionId:version},
        successorProjection:{contractVersion:'agent-training-successor-projection.v1',activeVersionId:version,eligiblePredecessor:null},
        managerTrainingRequirements:{contractVersion:'manager-reference-training-readiness.v1',
          scope:'workflow_version_quality_references',workflowVersionId:version,classified:false,
          requiredPairs:[],fulfilledPairs:[],missingPairs:[],readiness:'not_applicable',reason:null},
      }}:path===`/api/v2/agents/${target.slug}/setup?source=${target.source}`?(mode==='missing'?chat.missing:setup):{ok:true},
  });
  await flush(r);
  return {r,actions,decisions,started:()=>preparations,requests:()=>r.calls.backend.filter(c=>c.path==='/api/v2/me/run-requests')};
}
test('chat answers reach a single attended run preparation, with no re-entry, automatic job or path disclosure', async()=>{
  const {r,actions,started,requests}=await reviewFromChat();
  try {
    const text=()=>r.document.body.textContent || '';
    assert.equal(r.document.querySelector('input[name=run-mode]'),null);
    assert.match(text(),/recording\.mp4/);
    assert.deepEqual(actions,['peek','bind']);
    assert.equal(requests().length,0);
    const approve=r.getByText('Approve and run') as HTMLButtonElement;
    assert.equal(approve.disabled,false,text());
    await r.click(approve);
    await flush(r);
    assert.equal(requests().length,1,text());
    const serialized=JSON.stringify(requests()[0].init);
    for (const value of ['Spring trailer','local','sport','Square','Preserve the intro',chat.bind.attachments[0].selection.selectionId]) {
      assert.ok(serialized.includes(value),serialized);
    }
    assert.doesNotMatch(serialized,/old brief|\/Users\/|filePath|td_/);
    assert.equal(started(),1);
    assert.equal(actions.filter(a=>a==='consume').length,1);
  } finally {r.cleanup();}
});
test('expired or declined chat input cannot start work and only an explicit check reopens file consent',async()=>{
  for (const mode of ['expired','decline']) {
    const {r,actions,requests}=await reviewFromChat(mode);
    try {
      if (mode==='decline') {
        assert.equal((r.getByText('Approve and run') as HTMLButtonElement).disabled,true);
        await r.click(r.getByText('Check inputs again'));
        await flush(r);
        assert.deepEqual(actions,['peek','bind','bind']);
        assert.match(r.document.body.textContent||'',/recording\.mp4/);
      } else assert.deepEqual(actions,['peek']);
      assert.equal(requests().length,0);
    } finally {r.cleanup();}
  }
});

test('missing setup accepts the brief once and keeps file paths out of reusable answers', async()=>{
  const {r,actions,requests}=await reviewFromChat('missing');
  try {
    assert.deepEqual(actions,['peek']);
    const values=Array.from(r.document.querySelectorAll('input,textarea,select')).map((el:any)=>el.value);
    assert.ok(values.includes('Spring trailer'),JSON.stringify(values));
    assert.ok(values.includes('Families'));
    assert.ok(!values.includes('recording.mp4'));
    assert.equal((r.getByText('Save answers') as HTMLButtonElement).disabled,false);
    assert.equal(requests().length,0);
  }finally{r.cleanup();}
});
test('chat automatically presents only the agent command choice, grants nothing on arrival and binds consent to the version',async()=>{
  const {r,requests}=await reviewFromChat('shell');
  try {
    const writes=()=>r.calls.backend.filter(c=>(c.init as any).method==='POST');
    assert.equal(writes().length,0);
    assert.equal(r.document.querySelector('[role="dialog"] input[type="checkbox"]'),null);
    await r.click(r.getByText('Allow commands for this agent'));
    await flush(r);
    assert.equal(writes().length,1,r.document.body.textContent||'');
    assert.equal(writes()[0].path,'/api/v2/agents/synthetic-test/activate');
    const {body}=writes()[0].init as any;
    assert.equal(body.shellConsent,'agent_only');
    assert.equal(body.expectedVersionId,chat.target.versionId);
    assert.equal(requests().length,0);
  }finally{r.cleanup();}
});
test('computer use routes through Mac setup and resumes the same review on focus without an automatic run',async()=>{
  const {r,actions,requests}=await reviewFromChat('mac');
  try {
    assert.deepEqual(actions,['peek']);
    await r.click(r.document.querySelector('[data-computer-use-setup]') as HTMLButtonElement);
    await r.act(()=>r.window.dispatchEvent(new r.window.Event('focus')));
    await flush(r);
    assert.deepEqual(actions,['peek','bind']);
    assert.match(r.document.body.textContent||'',/recording\.mp4/);
    assert.equal(requests().length,0);
  }finally{r.cleanup();}
});
test('rental review consumes the exact chat approval before creating the order, even if the price dialog outlives the session',async()=>{
  for(const mode of ['rent-expired','rent']){
    const {r,actions,requests}=await reviewFromChat(mode);
    try {
      (r.window as any).__testRpc=async(name:string)=>{
        assert.equal(name,'confirm_marketplace_rental');
        actions.push('order');
        return {data:'synthetic-order'};
      };
      // The chat modal opens on mount. Refresh Mac readiness after
      // registering the same rental transport used by the owner-trial tests.
      await r.act(()=>r.window.dispatchEvent(new r.window.Event('focus')));
      await flush(r);
      await r.click(r.getByText('Approve and run'));
      await flush(r);
      assert.ok(!actions.includes('order') && !actions.includes('consume'));
      await r.click(r.getByText('Confirm rental and run'));
      await flush(r);
      assert.deepEqual(actions.filter(a=>a==='consume'||a==='order'),mode==='rent'?['consume','order']:['consume']);
      assert.equal(requests().length,mode==='rent'?1:0);
    }finally{r.cleanup();}
  }
});

test('background approval returns the preparation without a click, picker or second submission',async()=>{
  const {r,actions,decisions,requests,started}=await reviewFromChat('inline');
  try {
    await flush(r);
    assert.equal(requests().length,1,JSON.stringify([actions,decisions,r.calls.backend.map(c=>c.path)]));
    assert.equal(started(),1);
    assert.deepEqual(actions,['peek','authorize','bind','peek','consume','finish']);
    assert.equal(decisions[0].executorPreference,'auto');
    assert.equal(decisions[0].chatModelV1,true);
    assert.equal(requests()[0].init.body.chatModel,inline.receipt.requestedModel);
    assert.equal(inline.receipt.requestedModel,'claude-fable-5-2');
    assert.match(JSON.stringify(requests()[0].init),/chat_claude/);
    assert.equal(decisions[1].state,'preparing');
    assert.equal(decisions[1].id,'synthetic-preparation');
    assert.match(JSON.stringify(requests()[0].init),/Spring trailer/);
    await flush(r);
    assert.equal(requests().length,1);
  } finally { r.cleanup(); }
});
test('a refused background review never binds files or writes settings or work',async()=>{
  const {r,actions,requests,started}=await reviewFromChat('inline-denied');
  try {
    assert.deepEqual(actions,['peek','authorize']);
    assert.equal(requests().length+started(),0);
    assert.equal(r.calls.backend.some(c=>(c.init as any)?.method==='POST'),false);
  } finally {r.cleanup();}
});
test('a missing agent grant is scoped and must be confirmed by the next server read',async()=>{
  const {r,requests,decisions}=await reviewFromChat('inline-shell');
  try {
    await flush(r);
    const writes=r.calls.backend.filter(c=>(c.init as any)?.method==='POST');
    assert.deepEqual([...decisions[0].groups],['shell']);
    assert.equal(writes.length,1);
    assert.equal(writes[0].path,'/api/v2/agents/synthetic-test/activate');
    const body=(writes[0].init as any).body;
    assert.equal(body.shellConsent,'agent_only');
    assert.equal(body.expectedVersionId,inline.target.versionId);
    assert.equal(body.onDemand,true);
    assert.equal(requests().length,0);
    assert.equal(decisions[1].state,'setup_required');
  }finally{r.cleanup();}
});
test('missing macOS permission stops before binding, ordering or submitting',async()=>{
  const {r,requests,decisions,actions}=await reviewFromChat('inline-mac');
  try {
    await flush(r);
    assert.equal(decisions[0].mac,true);
    assert.equal(decisions[1].state,'mac_permission_required');
    assert.equal(actions.includes('bind'),false);
    assert.equal(requests().length,0);
  }finally{r.cleanup();}
});
test('a rental consumes the approved session before one order for the exact price and pin',async()=>{
  const {r,requests,decisions,actions}=await reviewFromChat('inline-rent');
  try {
    await flush(r);
    assert.equal(decisions[0].rentalCents,100);
    assert.deepEqual(actions.slice(-3),['consume','order','finish']);
    assert.equal(requests().length,1);
    assert.equal((requests()[0].init as any).body.rentalOrderId,'synthetic-order');
  }finally{r.cleanup();}
});

test('after in-chat capability consent the Mac is rechecked and the same run proceeds',async()=>{
  const {r,requests,actions,decisions}=await reviewFromChat('inline-approved-mac');
  try {
    await flush(r);
    assert.deepEqual(actions,['peek','access','authorize','bind','peek','consume','finish']);
    assert.equal(decisions[0].mac,false);
    assert.equal(requests().length,1);
  }finally{r.cleanup();}
});

test('a version-specific executor is disclosed before approval and a conflicting user pin stops before consent',async()=>{
  for (const mode of ['inline-conflict','inline-required']) {
    const {r,actions,decisions,requests}=await reviewFromChat(mode);
    try {
      await flush(r);
      if (mode==='inline-conflict') {
        assert.deepEqual(actions,['peek','finish']);
        assert.equal(decisions[0].state,'setup_required');
      } else {
        assert.equal(decisions[0].executorPreference,'codex');
        assert.match(decisions[0].defaults[0],/requires Codex/);
        // Desktop fixture confirms Claude. Never accept that stale engine.
        assert.equal(decisions[1].state,'preflight_failed');
      }
      assert.equal(requests().length,0);
    } finally {r.cleanup();}
  }
});

for (const variant of ['inline-key','inline-key-unavailable','inline-key-cancel','inline-key-no-grant']) {
  test('chat waits for agent-specific Vault access and separate run consent '+variant,async()=>{
    const {r,actions,requests,started}=await reviewFromChat(variant);
    try {
      await flush(r); await flush(r);
      const approved=variant==='inline-key';
      assert.deepEqual(actions,approved?['peek','vault','authorize','bind','peek','consume','finish']:
        variant==='inline-key-unavailable'?['peek','finish']:['peek','vault','finish']);
      assert.equal(requests().length,Number(approved));
      assert.equal(started(),Number(approved));
    } finally { r.cleanup(); }
  });
}

for (const mode of ['inline-training','inline-training-unavailable']) {
  test(mode+' stops before access, file binding or submission',async()=>{
    const {r,actions,decisions,started,requests}=await reviewFromChat(mode);
    try {
      assert.deepEqual(actions,['peek','finish']);
      assert.equal(decisions[0].state,mode==='inline-training'?'training_required':'training_unavailable');
      assert.equal(started()+requests().length,0);
      assert.equal(r.calls.backend.some(c=>(c.init as any)?.method==='POST'),false);
    } finally {r.cleanup();}
  });
}

test('first on-demand approval saves no permissions and decline writes nothing',async()=>{
 for(const mode of ['inline-first-no','inline-first-yes']){
  const {r,decisions}=await reviewFromChat(mode);
  try{
   await flush(r);
   assert.equal(decisions[0]?.chatRunAccess,'first-commands',JSON.stringify(decisions));
   assert.equal(decisions[0].activate,true);
   assert.deepEqual(decisions[0].groups,[]);
   const writes=r.calls.backend.filter(c=>c.path.endsWith('/activate'));
   assert.equal(writes.length,mode.endsWith('yes')?1:0);
   if(writes.length)assert.deepEqual(JSON.parse(JSON.stringify((writes[0].init as any).body)),
     {optIns:{},onDemand:true,completeSetup:true,expectedVersionId:firstRoute.versionId,firstRunAccess:'first-commands'});
  }finally{r.cleanup();}
 }
});

test('a one-time host review requires both the pinned answer and the existing agent grant',async()=>{
  for (const mode of ['inline-existing','inline-existing-old','inline-existing-account']) {
    const {r,decisions,requests}=await reviewFromChat(mode);
    try {
      await flush(r);
      assert.equal(decisions[0].chatRunAccess,mode==='inline-existing'?'commands':undefined);
      assert.equal(decisions[0].privileged,true,'older Desktop retains independent review');
      assert.equal(decisions[0].activate,false);
      assert.equal(decisions[0].groups.length,0);
      assert.equal(r.calls.backend.some(c=>c.path.endsWith('/activate')),false);
      assert.equal(requests().length,0,'declined host form');
    }finally{r.cleanup();}
  }
});
