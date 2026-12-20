import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { projectRunArtifacts, withOwnerExportProvenance, resultSurface } from '../../../lib/run-artifact-projection.ts';
import { learningSourceNote,parseReviewPacketResponse,reviewResultProvenance } from '../../../lib/review.ts';
import { readMyWorkflows, ownedGeneratedWorkflow } from '../../../lib/workflow-catalog.ts';
import { getAgentDetail } from '../../../lib/agent-detail.ts';
import { render } from '../../../lib/test/render.ts';
import { buildSync } from 'esbuild';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

// Actual SQL writer + SELECT output from the existing full-schema/Desktop
// preparation producer, not an approximated successful API response.
const fixture=JSON.parse(readFileSync(new URL('../../../lib/test/fixtures/owner-export-postgres.json',import.meta.url),'utf8'));

for(const finished of [false,true])test(`owner export retains truthful provenance and exact Open path (finished=${finished})`,async()=>{
  const projected=projectRunArtifacts(fixture.artifacts);
  const artifacts=withOwnerExportProvenance(projected.verified,fixture.run.run_close_reason);
  const opened:string[]=[];
  const view=await render('verified-artifacts.tsx',{artifacts,finished},{bridge:{openPath:async(p:string)=>{opened.push(p);return{ok:true};}}});
  try{
    assert.match(view.text(),/Verified by an owner-authorized operator/);
    assert.match(view.text(),/interrupted execution remains ungraded/);
    assert.doesNotMatch(view.text(),/Checked on this Mac by Tukido/);
    assert.equal(artifacts[0].role,'other','display provenance grants no final-output authority');
    const files=view.queryByText(/View files \(/);if(files)await view.click(files);
    await view.click(view.getByText('Open'));
    assert.deepEqual(opened,[fixture.artifacts[0].validated_path]);
  }finally{view.cleanup();}
});

// Execute the same shared server component used by both real Review routes.
// The integration packet is actual producer output; only auth/framework and
// individual raw DB reads are stubbed, as in training-owner-context.test.ts.
const require=createRequire(import.meta.url);
const reviewRoom=()=>null;
const trainingRouteConfig=()=>null;
const nextLink=()=>null;
let routePacket:any, fallbackReason:any, fallbackError:any;
let routeCatalog: Awaited<ReturnType<typeof readMyWorkflows>> | undefined;
let routeDetail: any, routeContext: any;
const detailReads: string[]=[];
const routeReads:Array<{table:string;filters:Array<[string,unknown]>}>=[];
const built=buildSync({entryPoints:[resolve(import.meta.dirname,'review-room-page.tsx')],
  absWorkingDir:resolve(import.meta.dirname,'../../..'),bundle:true,write:false,
  platform:'node',format:'cjs',jsx:'automatic',packages:'external',
  external:['@/lib/supabase/server','@/lib/review','@/lib/agents-home','@/lib/workflow-catalog','@/lib/agent-detail','./review-room',
    './stage-competence-proof','./stage-manager-proof','./taste-fit-review']});
const serverModule={exports:{}};
const load=(name:string)=>{
  if(name==='next/navigation')return{redirect:(href:string)=>{throw Error('redirect:'+href);},notFound:()=>{throw Error('not-found');}};
  if(name==='next/link')return{__esModule:true,default:nextLink};
  if(name==='@/lib/review')return{getReviewPacket:async()=>routePacket,unavailableSources:()=>[],reviewResultProvenance,learningSourceNote};
  if(name==='@/lib/agents-home')return{getMyAgents:async()=>({status:'ready',active:[],needsActivation:[],drafts:[]})};
  if(name==='@/lib/workflow-catalog')return{readMyWorkflows:async()=>routeCatalog??({status:'ready',workflows:[{slug:routePacket.run?.slug,source:'generated'}]}),
    ownedGeneratedWorkflow:(owned:any,slug:string)=>routeCatalog?ownedGeneratedWorkflow(owned,slug):owned.workflows.find((row:any)=>row.slug===slug)};
  if(name==='@/lib/agent-detail')return{getAgentDetail:async(slug:string,token:string,opts:any)=>{
    if(!routeDetail)return {status:'unavailable'};
    return getAgentDetail(slug,token,{...opts,fetchImpl:async url=>{
      detailReads.push(new URL(String(url)).pathname);
      return Response.json(routeDetail.body,{status:routeDetail.status});
    }});
  },agentActionContext:()=>undefined};
  if(name==='next/server')return{NextResponse:{json:(body:unknown,init:any)=>({body,status:init.status})}};
  if(name==='@/lib/supabase/server')return{createClient:()=>({
    auth:{getSession:async()=>({data:{session:{user:{id:'synthetic-owner'},access_token:'synthetic-session'}}})},
    from:(table:string)=>{const call={table,filters:[] as Array<[string,unknown]>};routeReads.push(call);
      const query:any={select:()=>query,eq:(key:string,value:unknown)=>{call.filters.push([key,value]);return query;},
        neq:()=>query,abortSignal:(signal:AbortSignal)=>{assert.ok(signal);return query;},order:()=>query,limit:()=>query,
        maybeSingle:async()=>table==='skill_runs'?{data:fallbackReason===undefined?null:{run_close_reason:fallbackReason},error:fallbackError}:table==='run_review_issues'?{data:{run_id:fixture.runRecord.id},error:null}:{data:table==='run_learning_attempt_contexts'?routeContext:null,error:null}};
      return query;}
  })};
  if(name==='./review-room')return{__esModule:true,default:reviewRoom};
  if(name==='./training-route-host')return{TrainingRouteConfig:trainingRouteConfig};
  if(['./stage-competence-proof','./stage-manager-proof','./taste-fit-review'].includes(name))return{__esModule:true,default:()=>null};
  return require(name);
};
new Function('require','module','exports',built.outputFiles[0].text)(load,serverModule,serverModule.exports);
const sharedPage=(serverModule.exports as{default:(props:any)=>Promise<any>}).default;
function findType(node:any,type:any,matches:(node:any)=>boolean=()=>true):any{
  if(node?.type===type&&matches(node))return node;
  for(const child of [node?.props?.children].flat(Infinity)){
    if(child&&typeof child==='object'){
      const found=findType(child,type,matches);
      if(found)return found;
    }
  }
  return null;
}
function containsType(node:any,type:any):boolean{return !!findType(node,type);}

test('both direct Review routes redirect actual owner exports before mounting writable review',async()=>{
  routePacket=parseReviewPacketResponse(fixture.reviewPacket,fixture.runRecord.id);
  assert.equal(routePacket.run.closeReason,'owner_verified_export');
  for(const props of [{},{trainingSlug:routePacket.run.slug}]){
    routeReads.length=0;
    await assert.rejects(sharedPage({params:{runId:fixture.runRecord.id},...props}),new RegExp('redirect:/runs/'+fixture.runRecord.id));
    assert.deepEqual(routeReads,[],'canonical packet provenance requires no fallback DB read');
  }
});

test('older packets use exact owner-scoped provenance, and failures never mount ReviewRoom',async()=>{
  routePacket=structuredClone(parseReviewPacketResponse(fixture.reviewPacket,fixture.runRecord.id));delete routePacket.run.closeReason;
  for(const props of [{},{trainingSlug:routePacket.run.slug}]){
    fallbackReason='owner_verified_export';fallbackError=null;routeReads.length=0;
    await assert.rejects(sharedPage({params:{runId:fixture.runRecord.id},...props}),/redirect:\/runs\//);
    assert.deepEqual(routeReads,[{table:'skill_runs',filters:[['id',fixture.runRecord.id],['user_id','synthetic-owner']]}]);
    fallbackReason=undefined;fallbackError={code:'synthetic-outage'};
    const result=await sharedPage({params:{runId:fixture.runRecord.id},...props});
    assert.equal(result.type,'main');assert.equal(containsType(result,reviewRoom),false);
  }
});

test('explicit legacy-native provenance retains ordinary Review rendering and rejects malformed metadata',async()=>{
  routePacket=structuredClone(parseReviewPacketResponse(fixture.reviewPacket,fixture.runRecord.id));
  // Mutation is a negative/compatibility input, not a successful owner integration fixture.
  routePacket.run.closeReason=null;routeReads.length=0;
  const result=await sharedPage({params:{runId:fixture.runRecord.id}});
  const room=findType(result,reviewRoom);
  assert.equal(room?.props.runMarkup,true);
  assert.equal(room?.props.trainingMode,undefined);
  assert.equal(routeReads.some(x=>x.table==='skill_runs'),false);
  await assert.rejects(sharedPage({params:{runId:fixture.runRecord.id},
    trainingSlug:routePacket.run.slug,searchParams:{artifact:'existing/clip'}}),
  {message:`redirect:/review/${fixture.runRecord.id}?artifact=existing%2Fclip`});
  const malformed=structuredClone(fixture.reviewPacket);malformed.run.closeReason={unexpected:true};
  assert.equal(parseReviewPacketResponse(malformed,fixture.runRecord.id),null);
});

function actualEntry(entry:string):any{
 const result=buildSync({entryPoints:[resolve(import.meta.dirname,'../../..',entry)],absWorkingDir:resolve(import.meta.dirname,'../../..'),
  bundle:true,write:false,platform:'node',format:'cjs',jsx:'automatic',packages:'external',
  external:['@/lib/supabase/server','@/lib/review','@/lib/agents-home','@/lib/workflow-catalog','@/lib/agent-detail',
   './review-room','./stage-competence-proof','./stage-manager-proof','./taste-fit-review','./training-route-host']});
 const module={exports:{}};new Function('require','module','exports',result.outputFiles[0].text)(load,module,module.exports);return module.exports;
}
const trainingRoute=actualEntry('app/(dashboard)/training/[slug]/review/[runId]/page.tsx').default;
const workReviewRoute=actualEntry('app/(dashboard)/review/[runId]/page.tsx').default;
const issueRoute=actualEntry('app/(dashboard)/training/[slug]/review/issues/[issueId]/page.tsx').default;
const trainingRead=actualEntry('app/api/agent-training/run-review/route.ts').GET;
test('the actual Work entry opens markup on an owned native result',async()=>{
 const native=JSON.parse(readFileSync(new URL('../../../lib/test/fixtures/training-owner-context/review-packet.json',import.meta.url),'utf8')).body;
 routePacket=parseReviewPacketResponse(native,native.run.id);
 fallbackReason=null;fallbackError=null;routeReads.length=0;
 const result=await workReviewRoute({params:{runId:native.run.id},searchParams:{artifact:native.artifacts[0].id}});
 const room=findType(result,reviewRoom);
 assert.equal(room?.props.runMarkup,true);
 assert.equal(room?.props.trainingMode,undefined);
 assert.equal(room?.props.initialArtifactId,native.artifacts[0].id);
 assert.equal(room?.props.runId,native.run.id);
 await assert.rejects(trainingRoute({params:{runId:native.run.id,slug:native.run.slug},
  searchParams:{mode:'revise',artifact:native.artifacts[0].id}}),
 {message:`redirect:/review/${native.run.id}?artifact=${native.artifacts[0].id}`});
});

test('Work review separates owner advice from explicit, version-bound customer identity',async t=>{
 const response=(name:string)=>JSON.parse(readFileSync(new URL('../../../lib/test/fixtures/training-owner-context/'+name+'.json',import.meta.url),'utf8'));
 const native=response('review-packet').body;
 routePacket=parseReviewPacketResponse(native,native.run.id);
 fallbackReason=null;fallbackError=null;
 t.after(()=>{routeCatalog=undefined;routeDetail=undefined;routeContext=undefined;});
 const version=response('agent-detail-owner-false').body.workflow.workflow_version_id;
 for(const [source,detail,runVersion,expected,reads] of [
   ['owner-catalog','agent-detail-owner-false',version,'trainer',0],
   ['owner-catalog-unavailable','agent-detail-owner-false',version,'unavailable',0],
   ['owner-catalog-hidden','agent-detail-owner-false',null,'unavailable',0],
   ['owner-catalog-hidden','agent-detail-owner-false',native.run.id,'unavailable',1],
   ['owner-catalog-hidden','agent-detail',version,'unavailable',1],
   ['owner-catalog-hidden','agent-detail-owner-unknown',version,'unavailable',1],
   ['owner-catalog-hidden','agent-detail-unavailable',version,'unavailable',1],
   ['owner-catalog-hidden','agent-detail-owner-false',version,'private',1],
 ] as const){
  const {body,status}=response(source);
  routeDetail=response(detail);
  detailReads.length=0;
  // Raw RLS input, same synthetic run/version as the producer. All HTTP
  // boundaries above and below replay the real handler responses.
  routeContext=runVersion?{owner_id:'synthetic-owner',run_id:native.run.id,workflow_version_id:runVersion,context:{rules:[]},context_digest:'a'.repeat(64),launch_attempt_id:native.run.id}:null;
  routeCatalog=await readMyWorkflows('synthetic-session',{fetchImpl:async()=>Response.json(body,{status})});
  const result=await workReviewRoute({params:{runId:native.run.id}});
  const room=findType(result,reviewRoom);
  assert.equal(room?.props.reviewLearning,expected);
  assert.equal(room?.props.customerOwnerId,expected==='private'?'synthetic-owner':undefined);
  assert.deepEqual(detailReads,reads?['/api/v2/me/agents/owned/detail']:[]);
  assert.equal(room?.props.runMarkup,true,'ordinary revision remains available');
 }
});

test('completed video review defaults to the revision workspace and preserves explicit standard review',async()=>{
 const native=JSON.parse(readFileSync(new URL('../../../lib/test/fixtures/training-owner-context/review-packet.json',import.meta.url),'utf8')).body;
 routePacket=parseReviewPacketResponse(native,native.run.id);
 routePacket.run.runState='completed';
 const runId=native.run.id, finalId=native.artifacts[0].id, clipId='verified-generated-clip';
 const versionId='22222222-2222-4222-8222-222222222222';
 routePacket.artifacts.push({...routePacket.artifacts[0],id:clipId,role:'other',relativePath:'out/clip.mp4'});
 routePacket.lineage.versions.push({...routePacket.lineage.versions[0],runId:versionId,label:'Earlier version'});
 fallbackReason=null;fallbackError=null;
 const review=(searchParams?:{artifact?:string;revisionChat?:string;editDraft?:string})=>workReviewRoute({params:{runId},searchParams});
 const enabled=await review();
 assert.equal(enabled.props['data-revision-workspace'],'');
 assert.equal(findType(enabled,reviewRoom)?.props.revisionChatPilot,true);
 assert.equal(findType(enabled,reviewRoom)?.props.initialArtifactId,finalId);
 assert.equal(findType(enabled,nextLink,link=>link.props.href===`/review/${runId}?revisionChat=0`)?.props.children,'Use standard review');
 assert.equal(findType(await review({revisionChat:'1'}),reviewRoom)?.props.revisionChatPilot,true);

 const editDraft='td_ABCDEFGHJKLM';
 const linked=await review({artifact:finalId,editDraft});
 assert.deepEqual(findType(linked,reviewRoom)?.props.videoEdit,
  {reference:editDraft,artifactId:finalId,runId,ownerId:'synthetic-owner'});
 assert.equal(findType(await review({artifact:finalId,editDraft:'bad'}),reviewRoom)?.props.videoEdit,undefined);
 assert.equal(findType(await review({editDraft}),reviewRoom)?.props.videoEdit,undefined);
 assert.equal(findType(linked,nextLink,link=>link.props.href?.includes('editDraft')),null);
 const explicitVideo=await review({artifact:finalId});
 assert.ok(findType(explicitVideo,nextLink,link=>link.props.href===`/review/${runId}?artifact=${finalId}&revisionChat=0`));
 const standard=await review({artifact:finalId,revisionChat:'0'});
 assert.equal(standard.props['data-revision-workspace'],undefined);
 assert.equal(findType(standard,reviewRoom)?.props.revisionChatPilot,false);
 assert.equal(findType(standard,reviewRoom)?.props.initialArtifactId,finalId);
 assert.equal(findType(standard,nextLink,link=>link.props.href===`/review/${runId}?artifact=${finalId}`)?.props.children,'Use revision workspace');
 assert.ok(findType(standard,nextLink,link=>link.props.href===`/review/${versionId}?revisionChat=0`));

 const directClip=await review({artifact:clipId});
 assert.equal(findType(directClip,reviewRoom)?.props.revisionChatPilot,false);
 assert.equal(findType(directClip,reviewRoom)?.props.initialArtifactId,clipId);

 routePacket.run.holdKind='approval_before_action';
 const approval=await review({artifact:finalId,editDraft});
 assert.equal(findType(approval,reviewRoom)?.props.videoEdit,undefined);
 assert.equal(findType(approval,reviewRoom)?.props.revisionChatPilot,false);
 assert.equal(findType(approval,reviewRoom)?.props.isApprovalHold,true);
});

test('Coach opens the verified recovered video while Work routes to the revision editor',async()=>{
 const captured=JSON.parse(readFileSync(new URL('../../../lib/test/fixtures/recovered-export-spatial-postgres.json',import.meta.url),'utf8'));
 const raw=captured.annotatedDraft;
 routePacket=parseReviewPacketResponse(raw,raw.run.id);
 assert.equal(routePacket.run.closeReason,'owner_verified_export');
 assert.ok(routePacket.issues.some((issue:any)=>issue.purpose==='recovered_feedback'));
 const params={runId:raw.run.id,slug:raw.run.slug},issueId=routePacket.issues[0].id;
 const coach=await trainingRoute({params});
 assert.equal(findType(coach,trainingRouteConfig)?.props.value.annotationTarget.runId,params.runId);
 await assert.rejects(trainingRoute({params,searchParams:{mode:'revise'}}),{message:`redirect:/runs/${params.runId}?feedback=1`});
 await assert.rejects(workReviewRoute({params:{runId:params.runId}}),{message:`redirect:/runs/${params.runId}?feedback=1`});
 const request=(query:string)=>trainingRead(new Request(`https://dashboard.test/api/agent-training/run-review?slug=${params.slug}&${query}`));
 const response=await request(`runId=${params.runId}`);
 assert.equal(response.status,200);
 assert.equal(response.body.review.recoveredFeedback,true);
 assert.deepEqual(response.body.review.artifacts.map((artifact:any)=>artifact.id),[routePacket.run.recoveredFeedbackArtifactId]);
 assert.deepEqual(response.body.review.issues,[],'run-local Work notes never enter the Coach editor');
 const wrong=await request(`issueId=${issueId}`);
 assert.equal(wrong.status,404);assert.equal(wrong.body.review,undefined);
 delete routePacket.run.closeReason;fallbackReason=undefined;fallbackError={code:'outage'};
 assert.equal((await trainingRoute({params})).type,'main');
 const unavailable=await request(`runId=${params.runId}`);
 assert.equal(unavailable.status,503);assert.equal(unavailable.body.review,undefined);
});

test('saved exports without a verified feedback video offer the private run link',async()=>{
 routePacket=parseReviewPacketResponse(fixture.reviewPacket,fixture.runRecord.id);
 const params={runId:fixture.runRecord.id,slug:routePacket.run.slug};
 assert.equal((await trainingRoute({params})).type,'main');
 const response=await trainingRead(new Request(`https://dashboard.test/api/agent-training/run-review?slug=${params.slug}&runId=${params.runId}`));
 assert.equal(response.status,404);assert.equal(response.body.review,undefined);
});

test('ordinary artifacts retain the native verification wording',async()=>{
  const artifacts=withOwnerExportProvenance(projectRunArtifacts(fixture.artifacts).verified,null);
  const view=await render('verified-artifacts.tsx',{artifacts});
  try{
    assert.match(view.text(),/Checked on this Mac by Tukido/);
    assert.doesNotMatch(view.text(),/owner-authorized operator/);
    assert.equal(artifacts[0].provenance,undefined);
  }finally{view.cleanup();}
});


test('an unavailable provenance read never falls back to native verification copy',async()=>{
  const artifacts=withOwnerExportProvenance(projectRunArtifacts(fixture.artifacts).verified,null,false);
  const view=await render('verified-artifacts.tsx',{artifacts});
  try{
    assert.match(view.text(),/File provenance could not be checked/);
    assert.doesNotMatch(view.text(),/Checked on this Mac|Verified by an owner/);
  }finally{view.cleanup();}
});


test('a real live review packet for owner salvage renders only the private export branch',async()=>{
  const packet=parseReviewPacketResponse(fixture.reviewPacket,fixture.runRecord.id);
  assert.ok(packet?.live,'real producer packet is live despite the absence of an accepted Review session');
  assert.equal(packet.session,null);
  const surface=resultSurface({runId:fixture.runRecord.id,completed:fixture.runRecord.run_state==='completed',
    closeReason:fixture.runRecord.run_close_reason,provenanceAvailable:true,reviewLive:packet.live,reviewRunId:packet.run?.id});
  assert.equal(surface,'owner_export');
  const artifacts=withOwnerExportProvenance(projectRunArtifacts(fixture.artifacts).verified,fixture.runRecord.run_close_reason);
  const opened:string[]=[];
  const view=await render('verified-artifacts.tsx',{artifacts,runId:fixture.runRecord.id,children:fixture.runRecord.output_markdown},
    {exportName:'OwnerRecoveredExport',bridge:{openPath:async(p:string)=>{opened.push(p);return{ok:true};}}});
  try{
    assert.match(view.text(),/Recovery record/);
    assert.doesNotMatch(view.text(),/Ready for your review|Ask for changes|Request changes|Accept result|Agent’s notes/);
    assert.equal(Array.from(view.document.querySelectorAll('button,a')).some(node=>/share|accept|annotate|change/i.test(node.textContent||'')),false);
    const files=view.queryByText(/View files \(/);if(files)await view.click(files);
    await view.click(view.getByText('Open'));assert.deepEqual(opened,[fixture.artifacts[0].validated_path]);
  }finally{view.cleanup();}
  assert.equal(resultSurface({runId:fixture.runRecord.id,completed:true,closeReason:null,provenanceAvailable:false,
    reviewLive:packet.live,reviewRunId:packet.run?.id}),'files','an unavailable reason cannot activate generic Review');
});
