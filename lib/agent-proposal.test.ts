import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { transformSync } from 'esbuild';
import * as projection from './agent-proposal.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readProposal, proposalInstallation, proposalPost, validProposalHandle } from './agent-proposal.ts';
import { render } from './test/render.ts';

const handle = 'x'.repeat(150), accountId = '11111111-1111-4111-8111-111111111111';
const workflowId = '22222222-2222-4222-8222-222222222222';
const workflowVersionId = '33333333-3333-4333-8333-333333333333';
const inputContractDigest = 'a'.repeat(64), workflowSlug = 'motion-fixture';
const pin = { handle, accountId, workflowId, workflowVersionId, inputContractDigest, workflowSlug,
  expiresAt: '2099-01-01T00:00:00.000Z' };
const proposal = { ...pin, name: 'Motion', rentalCents: 0, maxBudgetCredits: 0, executionEngines: ['codex'] };
const inputContract = { version: 1, fields: [
  { key:'orbit_base', label:'Base', description:'Two seconds', kind:'file', required:true, freshEachRun:true,
    cardinality:'one', order:1, accept:{mediaTypes:['video/mp4'],extensions:[]} },
  { key:'project_repository_choice', label:'Motion style', description:'Style', kind:'choice', required:false,
    freshEachRun:true, cardinality:'one', order:2, options:['Standard motion','D3 eased motion'] },
] };
const review = { ok:true, status:'awaiting_review', proposal };
test('proposal validates exact budget, expiry, client-safe handle and readback', () => {
  assert.equal(readProposal(review,handle,accountId).state,'review');
  for(const value of ['a'.repeat(119), 'a'.repeat(801), handle+'/x', handle+'?key',handle+'%2f']) assert.equal(validProposalHandle(value),false);
  for(const patch of [{rentalCents:10},{maxBudgetCredits:null},{executionEngines:['claude']},{inputContractDigest:''},{expiresAt:'bad'}])
    assert.equal(readProposal({...review,proposal:{...proposal,...patch}},handle,accountId).state,'unavailable');
  assert.equal(readProposal(review,handle,accountId,Date.parse(pin.expiresAt)).state,'expired');
  assert.equal(readProposal({...review,requestId:workflowId},handle,accountId).state,'unavailable');
  for (const key of ['requestId','preparationId','runId']) {
    const receipt = readProposal({ok:true,status:'consumed',[key]:workflowId,workUrl:'https://example.invalid'},handle,accountId);
    assert.deepEqual(receipt,key==='runId'?{state:'submitted',runId:workflowId}:{state:'submitted'});
  }
});
test('only the installed, active, reviewed version continues', () => {
  const offer = {id:workflowId,slug:workflowSlug,version:{id:workflowVersionId,inputContractDigest},ownership:'Available',nativeFirstRun:true,
    marketplaceSource:'generated',readiness:{state:'Available'},testedCompatibility:{executionEngines:['codex']}};
  assert.equal(proposalInstallation(pin,offer),'acquire');
  const installed = {...offer,ownership:'Hired',readiness:{state:'Needs setup'},
    acquisition:{lifecycle:'installed',activeVersionId:workflowVersionId,pinnedVersionId:workflowVersionId}};
  assert.equal(proposalInstallation(pin,installed),'installed');
  for (const patch of [{blockedByBuyer:true},{rentalCents:1},{ownership:'Owned'},{nativeFirstRun:false},
    {version:{id:workflowId}},{version:{id:workflowVersionId,inputContractDigest:'b'.repeat(64)}},{acquisition:{...installed.acquisition,activeVersionId:workflowId}}])
    assert.equal(proposalInstallation(pin,{...installed,...patch}),'blocked');
});
const selection = {inputKey:'orbit_base', requiredMachineId:'test-mac', selectionId:workflowId, sizeBytes:9000,
  fileExtension:'.mp4',mediaType:'video/mp4',displayName:'private.mp4'};
test('proposal rejects stale file authority or unapproved bindings',()=>{
  const data = {accountId,slug:workflowSlug, versionId:workflowVersionId,digest:inputContractDigest,contract:inputContract,
    machineId:'test-mac',sessionId:workflowId,bindings:{},selections:{orbit_base:{...selection,inputSessionId:workflowId}}};
  assert.deepEqual(proposalPost(pin,data).inputBindings,{});
  for (const patch of [{accountId:workflowId},{machineId:'another'},{versionId:workflowId},{digest:'b'.repeat(64)},
    {sessionId:workflowVersionId},{bindings:{note:'extra'}},{bindings:{project_repository_choice:'unapproved'}},{selections:{}}])
    assert.throws(()=>proposalPost(pin,{...data,...patch}));
});
const refusals = {
  conflict:[409,{reason:'agent_review_engine_conflict'},/saved choice is Claude/,'Open Setup'],
  codex:[409,{reason:'agent_review_codex_required'},/setting up Codex/,'Open AI engine settings'],
  changed:[409,{reason:'agent_review_changed'},/requirements changed/,null],
  expired:[410,{reason:'agent_review_expired'},/proposal expired/,null],
  setup:[409,{setupRequired:{code:'setup_required',items:[]}},/Finish this agent’s setup/,'Open Setup'],
  preflight:[409,{setupRequired:{code:'setup_required',items:[]}},/Finish this agent’s setup/,'Open Setup'],
  ambiguous:[503,{reason:'agent_review_engine_conflict'},/couldn’t confirm/,'Check proposal'],
  unknown:[409,{reason:'other'},/couldn’t confirm/,'Check proposal'],
} as const;
for (const scenario of ['confirm','account switch','response lost','incorrect receipt',...Object.keys(refusals)]) {
  const refusal=refusals[scenario as keyof typeof refusals];
  const refuse=()=>{throw Object.assign(Error('private diagnostic'),{status:refusal[0],body:refusal[1]});};
  test('real picker and explicit confirmation · '+scenario,async()=>{
    let owner=accountId;
    const starts: unknown[]=[], posts: any[]=[];
    const r=await render('agent-actions.tsx',{slug:workflowSlug,workflowVersionId,inputContractDigest,inputContract,
      proposal:pin,isActive:true,consumerMarketplace:true,presentation:'dock',runLabel:'Choose video'},{
      auth:{getSession:async()=>({data:{session:{user:{id:owner},access_token:'test'}}}),getUser:async()=>({data:{user:{id:owner}}})},
      bridge:{executionMachineId:async()=>'test-mac', pickRunInput:async()=>assert.fail('direct picker'),
        pickDeferredRunInput:async({inputSessionId})=>({...selection,inputSessionId,ok:true}),
        startRunInputPreparation:async(input)=>{starts.push(input);return {ok:true};}},
      backend:(path,init:any)=>{
        if(path.startsWith('/api/v2/agent-training/agents/'))return {ok:true,home:{agent:{currentVersionId:workflowVersionId},
          successorProjection:{contractVersion:'agent-training-successor-projection.v1',activeVersionId:workflowVersionId,eligiblePredecessor:null},
          managerTrainingRequirements:{contractVersion:'manager-reference-training-readiness.v1',scope:'workflow_version_quality_references',workflowVersionId,
            classified:false,requiredPairs:[],fulfilledPairs:[],missingPairs:[],readiness:'not_applicable',reason:null}}};
        if(path.includes('/setup'))return {schema:[],answers:{},note:'',runInputDefaults:{}};
        if(path==='/api/v2/me/run-admission')return scenario==='preflight'?refuse():{ok:true,admitted:true};
        if(path==='/api/v2/me/run-requests'){
          posts.push(JSON.parse(JSON.stringify(init.body)));
          if(refusal)return refuse();
          if(scenario==='incorrect receipt')return {ok:true,request:{id:workflowId}};
          if(scenario==='response lost')throw Error('lost response');
          return {ok:true,preparing:true,preparation:{id:workflowId}};
        }
        return {ok:true};
      }
    });
    try{
      await r.click(r.getByText('Choose video'));
      assert.doesNotMatch(r.text(),/Advanced|Notes for this agent|Instructions for this run|Open in Claude/);
      assert.equal(r.getByText('Confirm and run').disabled,true);
      await r.click(r.getByText('Choose file'));
      const select=r.document.querySelector('select[aria-label="Motion style"]');
      assert.ok(select);
      await r.act(()=>{select.value='D3 eased motion';select.dispatchEvent(new r.window.Event('change',{bubbles:true}));});
      assert.equal(posts.length,0);
      if(scenario==='account switch')owner=workflowId;
      await r.click(r.getByText('Confirm and run'));
      assert.equal(posts.length,['account switch','preflight'].includes(scenario)?0:1,r.text());
      assert.equal(starts.length,scenario==='confirm'?1:0,r.text());
      if(refusal){
        const [,,copy,action]=refusal;
        assert.match(r.text(),copy);
        assert.doesNotMatch(r.text(),/private diagnostic/);
        if(action)assert.ok(r.getByText(action));
        if(action==='Open Setup'){
          assert.equal(r.getByText(action).getAttribute('href'),null);
          await r.click(r.getByText(action));
          assert.deepEqual(r.calls.push,[]);
          assert.equal(r.calls.refresh,scenario==='conflict'?0:1);
          assert.equal(r.calls.backend.filter(c=>c.path.endsWith('/executor') && (c.init as any).method==='POST').length,0);
          assert.equal(posts.length,scenario==='preflight'?0:1);
        }
        if(!['setup','preflight'].includes(scenario))assert.equal(r.getByText('Confirm and run').disabled, !action || action==='Check proposal');
        if(action!=='Check proposal')assert.doesNotMatch(r.text(),/Check proposal/);
      }
      if(scenario==='response lost'||scenario==='incorrect receipt'){
        assert.ok(r.getByText('Check proposal'));
        assert.equal(r.getByText('Confirm and run').disabled,true);
      }
      if(posts.length)assert.deepEqual(posts[0],{
        agentProposalHandle:handle,workflowSlug,workflowVersionId,inputContractDigest,kind:'run',source:'dashboard',
        inputSessionId:posts[0].inputSessionId,inputBindings:{project_repository_choice:'D3 eased motion'},
        requiredMachineId:'test-mac',executionMachineId:'test-mac',
        deferredInputManifest:{orbit_base:{selectionId:workflowId,sizeBytes:9000,fileExtension:'.mp4',mediaType:'video/mp4'}}});
    }finally{r.cleanup();}
  });
}

// Produced by the 0752 integration test with synthetic IDs, key and frozen time.
const fixture = {"handle":"R5KzRTNqVWVduPFStL1H7YNqYl04rrDSYqhew_PNWpG7SjeCwnuwRoF7zM5hu1T7KePddbPRQmLcPsdZs2akBFsiZml4dHVyZSIsIjExZDM3NGVhLThmNGItNGJjYy1iN2ZlLTQxOTQyNzYwZmFjNSIsMTc5NzYzMDM4MjY2MSwiMDc4YzIyMDctODgxNS00OWMzLThlNTMtMzY5N2UyNWQzYmQ3IiwiNGM4MDAzNDAtZWExZC00YWM1LWJlMWItODlkOGM5YWQ4N2RkIiwiYTkyYjdiZWMyZTczZjA4ZTQ3NmU3YmZlYThjZWNmM2JiYzJjZWU5YTI0M2RhYWFkOTFjOTMyY2M5NzI4NzM5OCIsImNlNTUzNTc5MmEwMGE4ZjM3NjZiYzBlMWIwMTRkNzUzNWJhMDZjYTNjNWQwMTc5MjhjZmYxM2YzM2E1ODE3YjQiLFsiZWRpdGFibGVfcHJvamVjdCIsIm1wNCIsInByZXNlcnZlX2F1ZGlvIiwidmVyaWZpY2F0aW9uX3JlcG9ydCJdXQ","review":{"ok":true,"status":"awaiting_review","proposal":{"workflowId":"078c2207-8815-49c3-8e53-3697e25d3bd7","workflowVersionId":"4c800340-ea1d-4ac5-be1b-89d8c9ad87dd","workflowSlug":"synthetic-marketplace-buyer","inputContractDigest":"a92b7bec2e73f08e476e7bfea8cecf3bbc2cee9a243daaad91c932cc97287398","name":"Synthetic Marketplace Agent","expiresAt":"2026-12-18T21:46:22.661Z","maxBudgetCredits":0,"rentalCents":0,"executionEngines":["codex"],"reviewOutputs":["editable_project","mp4","preserve_audio","verification_report"]}}};
test('0752 producer response displays reviewed outputs before expiry', () => {
  const expiry = Date.parse(fixture.review.proposal.expiresAt);
  const accepted = readProposal(fixture.review, fixture.handle, accountId, expiry - 1);
  assert.equal(accepted.state, 'review');
  assert.deepEqual(accepted.outputs, ['Editable project','MP4 video','Keep original audio','Verification report']);
  assert.equal(readProposal(fixture.review, fixture.handle, accountId, expiry).state, 'expired');
  assert.equal(readProposal({...review, proposal:{...proposal, reviewOutputs:['unknown']}}, handle, accountId).state,'unavailable');
});
test('adding the pinned version stays on the proposal with no implicit run or audition',async()=>{
  const agent = {id:workflowId,slug:workflowSlug,version:{id:workflowVersionId,inputContractDigest},ownership:'Available',nativeFirstRun:true,
    marketplaceSource:'generated',readiness:{state:'Available'},testedCompatibility:{executionEngines:['codex']}};
  const r=await render('agent-resume.tsx',{agent,surface:'proposal',proposalAccountId:accountId},{
    auth:{getSession:async()=>({data:{session:{user:{id:accountId},access_token:'test'}}})},
    backend:()=>({ok:true}),
  });
  try {
    assert.equal(r.calls.backend.length,0);
    await r.click(r.getByText('Use agent'));
    assert.deepEqual(r.calls.backend.map(c=>c.path),['/api/v2/agents/discovery/'+workflowId+'/acquire']);
    assert.equal((r.calls.backend[0].init as any).body.versionId,workflowVersionId);
    assert.equal(r.calls.refresh,1);
    assert.deepEqual(r.calls.push,[]);
  }finally{r.cleanup();}
});
test('proposal review uses the setup gate and cannot fall through to an ordinary Run button', async()=>{
  for (const readyToRun of [false,true]) {
    const r=await render('activation-card.tsx',{surface:'setup',proposal:pin,consumerMarketplace:true,
      statusUnavailable:false,revisePending:false,runInputs:{workflowVersionId,inputContract,inputContractDigest},
      checklist:{slug:workflowSlug,name:'Motion',state:'active',source:'generated',steps:[],
        setupContext:{accountId,versionId:workflowVersionId,requiredRouteClass:'headless'},
        readyToRun,setupReadAvailable:true,requiresLocal:false}
    },{exportName:'ActivationCard',backend:()=>({ok:true})});
    try {
      assert.equal(r.text().includes('Choose video'),readyToRun,r.text());
      assert.doesNotMatch(r.text(),/Run now|Run anyway/);
      assert.ok(!r.calls.backend.some(c=>c.path.endsWith('run-requests')));
    }finally{r.cleanup();}
  }
});

test('the authenticated page reopens only its server-confirmed Work result and ignores URL overrides', async()=>{
  const load = createRequire(import.meta.url);
  const source = readFileSync(new URL('../app/(dashboard)/agent-proposals/[handle]/page.tsx',import.meta.url),'utf8');
  const {code}=transformSync(source,{loader:'tsx',format:'cjs',jsx:'automatic'});
  const module={exports:{} as any};
  const calls:string[]=[];
  let session:any=null;
  let result:any={ok:true,status:'consumed',preparationId:workflowId,workUrl:'https://other.invalid/'};
  const mocks:Record<string,unknown>={
    'react/jsx-runtime':load('react/jsx-runtime'), 'next/link':'a',
    'next/navigation':{notFound:()=>{throw Error('missing')},redirect:(path:string)=>{throw Error('redirect '+path)}},
    '@/lib/supabase/server':{createClient:()=>({auth:{getSession:async()=>({data:{session}})}})},
    '@/lib/api':{callBackend:async(path:string,init:any)=>{
      calls.push(path);
      assert.equal(init.jwt,'session-test');
      assert.equal(init.method,undefined);
      return result;
    }},
    '@/lib/agent-proposal':projection,
    '@/lib/agent-detail':{},'@/lib/agent-discovery':{},'@/lib/workflow-catalog':{},
    '../../_components/activation-card':{},'../../_components/agent-resume':{},'./desktop-review':{},
  };
  new Function('module','require',code)(module,(name:string)=>mocks[name]??assert.fail(name));
  const visit=(value:string)=>module.exports.default({params:{handle:value},searchParams:{runId:workflowId,run:'1'}});
  await assert.rejects(visit('short'),/missing/);
  await assert.rejects(visit(handle),/redirect \/login/);
  assert.deepEqual(calls,[]);
  session={access_token:'session-test',user:{id:accountId}};
  const status=await visit(handle);
  assert.equal(status.props.children[0].props.children,'Request received');
  assert.equal(status.props.children[2].props.href,'/work');
  for(const terminal of ['failed','cancelled']){
    result={...result,status:terminal};
    const ended=await visit(handle);
    assert.match(ended.props.children[0].props.children,new RegExp(terminal));
    assert.match(ended.props.children[1].props.children,/No run started/);
  }
  result={...result,status:'consumed',runId:workflowVersionId};
  await assert.rejects(visit(handle),{message:'redirect /runs/'+workflowVersionId});
  assert.deepEqual(calls,Array(4).fill('/api/v2/me/agent-proposals/'+handle));
});

test('web handoff uses the proposal path and never renders a runnable form on web',async()=>{
  const r=await render('../agent-proposals/[handle]/desktop-review.tsx',{handle,children:'Hidden form'},{});
  try {
    assert.equal(r.getByText('Open Tukido').getAttribute('href'),'implexa://agent-proposals/'+handle);
    assert.doesNotMatch(r.text(),/Hidden form/);
    assert.match(r.text(),/Implexa Inc/);
    assert.match(r.text(),/confirm the run separately/);
    assert.equal(r.document.querySelector('input, form, [download]'),null);
    assert.equal(r.calls.backend.length,0);
  }finally{r.cleanup();}
});

// Actual in-memory MCP and native publication from Backend's document review
// PostgreSQL test, plus Desktop pickDeferredRunInput on the synthetic ledger.
import documentReview from './test/fixtures/document-review.json' with { type: 'json' };
test('a reviewed ledger accepts only its fresh CSV and shows the exact PDF delivery', t => {
  const { review, handle, accountId, contract, selection } = documentReview;
  t.mock.method(Date, 'now', () => Date.parse(review.proposal.expiresAt) - 1000);
  const opened = readProposal(review, handle, accountId);
  assert.equal(opened.state, 'review');
  if (opened.state !== 'review') return;
  assert.deepEqual(opened.outputs, ['PDF document']);
  const pin = opened.pin;
  const data = { accountId, slug: pin.workflowSlug, versionId: pin.workflowVersionId, digest: pin.inputContractDigest,
    contract: contract as Parameters<typeof proposalPost>[1]['contract'], machineId: selection.requiredMachineId,
    sessionId: selection.inputSessionId, bindings: {}, selections: { ledger: selection } };
  const actual = proposalPost(pin, data);
  assert.equal(actual.deferredInputManifest.ledger.mediaType, 'text/csv');
  assert.equal(actual.deferredInputManifest.ledger.fileExtension, '.csv');
  assert.ok(!JSON.stringify(actual).includes(selection.displayName));
  for (const changed of [{ fileExtension: '.pdf' }, { mediaType: 'application/pdf' }, { inputKey: 'other' }]) {
    assert.throws(() => proposalPost(pin, { ...data, selections: { ledger: { ...selection, ...changed } } }));
  }
  assert.throws(() => proposalPost({ ...pin, inputFormats: undefined }, data));
  for (const inputFormats of [[], [['text/csv', '.zip']], [['https://example.invalid', '.csv']], [['text/csv']]]) {
    assert.equal(readProposal({ ...review, proposal: { ...review.proposal, inputFormats } }, handle, accountId).state, 'unavailable');
  }
});
