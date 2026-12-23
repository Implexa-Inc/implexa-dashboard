import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {render, type Rendered} from '../lib/test/render.ts';
import {videoEditRequest} from '../lib/review-video-edit.ts';
import {evidenceGate} from '../lib/review-evidence-status.ts';

// Captured readVideoEditDraft calls from the Desktop producer with the actual
// Backend SDK registry + disposable full-schema PostgreSQL. No user data.
type Pair = {
  input: {reference:string; ownerId:string; runId:string; artifacts:{id:string;sha256:string}[]};
  output: {ok:true; artifactId:string; correction:string; atMs:number|null};
};
const [timed, whole]: Pair[] = JSON.parse(readFileSync(new URL('../lib/test/fixtures/video-edit-desktop.json',import.meta.url),'utf8'));
// Captured alongside the Desktop input from Backend run-review.service with its
// review-db.fixture. ensureDraftSession and createIssue, then requestIssueEvidence,
// markEvidenceUnavailable, requestIssueEvidence again and recordIssueEvidence.
// Each status is the service's own getSessionEvidence projection.
const [frame, general] = JSON.parse(readFileSync(new URL('../lib/test/fixtures/video-edit-review.json',import.meta.url),'utf8'));
const {ownerId,runId,artifacts:files} = whole.input;
const artifactId = whole.output.artifactId;
const artifacts = files.map(file=>({...file,runId,relativePath:file.id===artifactId?'out/orbit.mp4':'out/editable.zip',
  role:'final_output',status:'validated',sizeBytes:100,mtime:null,validatedAt:'2026-12-18T12:00:00Z'}));
const room = {
  runId, runMarkup:true, agentName:'Orbit', agentSlug:'orbit', production:null,
  issues:[], session:null, reviewArtifacts:[], isApprovalHold:false, initialArtifactId:artifactId,
  sources:{issues:'ready', artifacts:'ready', session:'ready', evidence:'ready', reviewer_resolutions:'ready', review_artifacts:'ready'},
  artifacts,
};
const link = (pair:Pair)=>({reference:pair.input.reference,ownerId,runId,artifactId});
const props = (pair:Pair, changes:Record<string,unknown>={})=>({
  path:'/review/'+runId,owner:ownerId,sent:()=>assert.fail('unexpected send'),
  revisionPilot:{...room, videoEdit:link(pair), ...changes},
});
const fixture='../../../test/fixtures/tukido-chat.tsx';
const bridge = {
  createArtifactPreview:async()=>({ok:true,url:'implexa-artifact://preview/'+'a'.repeat(32)}),
  revokeArtifactPreview:async()=>{},
};
const field=(r:Rendered)=>r.document.querySelector<HTMLTextAreaElement>('textarea[placeholder="What should change here?"], #revision-chat-message');
async function type(r:Rendered, value:string){
  const el=field(r);assert.ok(el);
  await r.act(()=>{
    Object.getOwnPropertyDescriptor(r.window.HTMLTextAreaElement.prototype,'value')!.set!.call(el,value);
    el.dispatchEvent(new r.window.Event('input',{bubbles:true}));
  });
}

async function loadVideo(r:Rendered, width=1280, height=720){
  const video=r.document.querySelector('video');assert.ok(video);
  await r.act(()=>{
    Object.defineProperties(video,{
      duration:{value:2},videoWidth:{value:width,configurable:true},videoHeight:{value:height,configurable:true},
    });
    video.pause=()=>{};
    video.dispatchEvent(new r.window.Event('loadedmetadata'));
  });
  return video;
}

test('only the exact validated video and all final digests cross the bridge',()=>{
  const other={...artifacts[1],id:'unused',role:'supporting'};
  assert.deepEqual(videoEditRequest(link(whole),[other,...artifacts,{...other,role:'final_output',status:'rejected'}]),whole.input);
  for(const bad of [{reference:'td_000000000000'},{artifactId:files[1].id},{runId:ownerId},{ownerId:''}]){
    assert.equal(videoEditRequest({...link(whole),...bad},artifacts),null);
  }
  for(const bad of [{sha256:null},{sha256:'short'},{runId:ownerId},{id:artifactId}]){
    assert.equal(videoEditRequest(link(whole),[artifacts[0],{...artifacts[1],...bad}]),null);
  }
});

for(const pair of [whole,timed])test('Desktop prefill is editable and private until human save, atMs='+pair.output.atMs,async t=>{
  const requests:unknown[]=[],writes:Record<string,unknown>[]=[];
  const review=pair===timed?frame:general;
  const options=pair===whole?{customerOwnerId:ownerId,reviewLearning:'private'}:{revisionChatPilot:true,reviewLearning:'trainer'};
  const r=await render(fixture,props(pair,options),{
    bridge:{...bridge,readVideoEditDraft:async(input:unknown)=>{requests.push(JSON.parse(JSON.stringify(input)));return pair.output;}},
    fetch:async(raw,init)=>{
      if(!String(raw).endsWith('/api/review'))return Response.json({ok:true});
      const payload=JSON.parse(String(init?.body));writes.push(payload);
      if(payload.action==='ensure_session')return Response.json(review.session);
      if(payload.action==='create_issue')return Response.json(review.saved);
      if(payload.action==='request_evidence')return Response.json(review.requested);
      if(payload.action==='evidence_status')return Response.json(review.pending);
      return Response.json({ok:false});
    },
  });
  t.after(()=>r.cleanup());
  assert.deepEqual(requests,[pair.input]);
  if(pair.output.atMs!==null){
    const video=await loadVideo(r);
    assert.match(r.text(),/capture this frame from the original video/);
    assert.equal(r.document.querySelector('[aria-label="File this annotation applies to"]'),null);
    Object.defineProperty(video,'videoWidth',{value:640});
    assert.equal(video.currentTime,0.8);
    assert.ok(r.getByText(/^Full frame · 00:00\.800$/), 'the note names the actual frame');
    await r.act(()=>{video.currentTime=1.7;video.dispatchEvent(new r.window.Event('timeupdate'));});
  }
  assert.equal(field(r)?.value,pair.output.correction);
  assert.match(r.document.body.textContent??'',pair===whole?/Remember preferences just for me/:/Always/);
  const changed=pair.output.correction+' Preserve audio.';
  await type(r,changed);
  await r.rerender(props(pair,{...options,artifacts:artifacts.map(a=>({...a}))}));
  assert.equal(field(r)?.value,changed);
  if(pair===timed)assert.ok(r.getByText(/^Full frame · 00:00\.800$/), 'the label stays on the saved frame after playback moves');
  assert.equal(requests.length,1);
  assert.deepEqual(writes,[]);
  for(const store of [r.window.localStorage,r.window.sessionStorage])assert.ok(!JSON.stringify(Object.entries(store)).includes(pair.output.correction));
  assert.ok(!r.window.location.href.includes(encodeURIComponent(pair.output.correction)));
  const save=pair===whole?r.getByText(/^Save feedback$/):r.document.querySelector('button[aria-label="Send message"]');
  assert.ok(save);await r.click(save as HTMLElement);
  assert.deepEqual(writes.filter(x=>x.action!=='evidence_status'),[
    {action:'ensure_session',runId,artifactId},
    {action:'create_issue',sessionId:review.session.session.id,artifactId,body:changed,kind:'content',anchor:review.saved.issue.anchor},
    ...(pair===timed?[{action:'request_evidence',issueId:frame.saved.issue.id}]:[]),
  ]);
  if(pair===timed){
    assert.match(r.text(),/Capturing screenshot evidence/);
    assert.ok(r.getByText(/^Full frame · 00:00\.800$/), 'saved issue still identifies the exact frame');
    assert.equal((r.getByText(/^Run revision$/) as HTMLButtonElement).disabled,true);
  }else{
    assert.equal(writes.length,2);
    assert.match(r.text(),/This revision request applies only to this result/);
    assert.match(r.text(),/Remember preferences just for me/);
    assert.doesNotMatch(r.text(),/Tukido applies it to future runs/);
  }
});

test('a buyer hint does not grant sharing and an unknown audience never gets trainer advice',async t=>{
  const page=(reviewLearning?:string,customerOwnerId?:string)=>props(timed,{
    reviewLearning,customerOwnerId,videoEdit:undefined,session:frame.session.session,issues:[frame.saved.issue],
  });
  const r=await render(fixture,page('private'),{
    bridge,fetch:async()=>Response.json(frame.pending),
  });
  t.after(()=>r.cleanup());
  const noOffers=/Suggest an improvement to the trainer|Tukido applies it to future runs|Teach from this video in Coach/;
  assert.match(r.text(),/Remember preferences just for me/);
  assert.doesNotMatch(r.text(),noOffers);
  for(const [scope,customer] of [['unavailable',undefined],[undefined,undefined],['unavailable',ownerId]]){
    await r.rerender(page(scope,customer));
    assert.match(r.text(),/couldn’t verify learning options/);
    assert.doesNotMatch(r.text(),noOffers);
    assert.doesNotMatch(r.text(),/Remember preferences just for me/);
  }
  await r.rerender(page('private',ownerId));
  assert.match(r.text(),/Suggest an improvement to the trainer/);
});

for (const missing of [false,true]) test('saved frame stays blocked and retry reuses its issue after '+(missing?'transport failure':'failed capture'),async t=>{
  const writes:Record<string,unknown>[]=[];
  let attempts=0;
  const r=await render(fixture,props(timed,{revisionChatPilot:true}),{
    bridge:{...bridge,readVideoEditDraft:async()=>timed.output},
    fetch:async(raw,init)=>{
      if(!String(raw).endsWith('/api/review'))return Response.json({ok:true});
      const payload=JSON.parse(String(init?.body));
      if(payload.action==='evidence_status')return Response.json(attempts>1?frame.validated:missing?frame.missing:frame.failed);
      writes.push(payload);
      if(payload.action==='ensure_session')return Response.json(frame.session);
      if(payload.action==='create_issue')return Response.json(frame.saved);
      if(payload.action==='request_evidence'){
        attempts++;
        if(missing&&attempts===1)throw new Error('transport unavailable');
        return Response.json(attempts>1?frame.retry:frame.requested);
      }
      return Response.json({ok:false});
    },
  });
  t.after(()=>r.cleanup());
  await loadVideo(r);
  await type(r,frame.saved.issue.body);
  const send=r.document.querySelector('button[aria-label="Send message"]');assert.ok(send);
  await r.click(send);
  const run=()=>r.getByText(/^Run revision$/) as HTMLButtonElement;
  assert.equal(run().disabled,true);
  assert.match(r.text(),/Your feedback is saved. A screenshot capture failed/);
  await r.click(r.getByText(/^Retry screenshot capture$/));
  assert.equal(run().disabled,false);
  assert.equal(r.queryByText(/^Retry screenshot capture$/),null);
  assert.deepEqual(writes.map(x=>x.action),['ensure_session','create_issue','request_evidence','request_evidence']);
  assert.deepEqual(writes.slice(2),Array(2).fill({action:'request_evidence',issueId:frame.saved.issue.id}));
});

test('a different issue, anchor, video or time cannot release a saved frame',()=>{
  const check=(status:typeof frame.validated)=>evidenceGate({draftIssues:[frame.saved.issue],status});
  assert.equal(check(frame.validated).blocked,false);
  const stale=structuredClone(frame.validated);
  stale.issues[0].anchorDigest='e'.repeat(64);
  assert.equal(check(stale).blocked,true);
  for(const patch of [
    {issueId:runId},{anchorDigest:'f'.repeat(64)},{observedArtifactId:files[1].id},
    {observedArtifactSha256:files[1].sha256},{captureTimeMs:801},{captureTimeMs:null},{status:'pending'},
  ]){
    const bad=structuredClone(frame.validated);
    Object.assign(bad.issues[0].evidence,patch);
    assert.equal(check(bad).blocked,true,JSON.stringify(patch));
  }
});

test('an unavailable status read withdraws a previous verification without claiming failure or sending another request',async t=>{
  let check!:()=>Promise<void>,offline=false;
  const actions:string[]=[];
  const r=await render(fixture,props(timed,{revisionChatPilot:true}),{
    bridge:{...bridge,readVideoEditDraft:async()=>timed.output},
    fetch:async(raw,init)=>{
      if(!String(raw).endsWith('/api/review'))return Response.json({ok:true});
      const {action}=JSON.parse(String(init?.body));
      actions.push(action);
      if(action==='ensure_session')return Response.json(frame.session);
      if(action==='create_issue')return Response.json(frame.saved);
      if(action==='request_evidence')return Response.json(frame.requested);
      if(offline)throw new Error('offline');
      return Response.json(frame.validated);
    },
  });
  t.after(()=>r.cleanup());
  const set=r.window.setInterval.bind(r.window);
  Object.defineProperty(r.window,'setInterval',{value:(fn:()=>Promise<void>,ms:number)=>{
    if(ms===4000){check=fn;return 0;}
    return set(fn,ms);
  }});
  await loadVideo(r);
  await type(r,frame.saved.issue.body);
  const send=r.document.querySelector('button[aria-label="Send message"]');assert.ok(send);
  await r.click(send);
  const run=()=>r.getByText(/^Run revision$/) as HTMLButtonElement;
  assert.equal(run().disabled,false);
  offline=true;
  await r.act(check);
  assert.equal(run().disabled,true);
  assert.match(r.text(),/Couldn’t check screenshot evidence/);
  assert.doesNotMatch(r.text(),/Retry screenshot capture|Screenshot: verified/);
  offline=false;
  await r.act(check);
  assert.equal(run().disabled,false);
  assert.deepEqual(actions.filter(x=>x!=='evidence_status'),['ensure_session','create_issue','request_evidence']);
});

test('a verified timestamp without intrinsic video dimensions never becomes a text-only note',async t=>{
  const r=await render(fixture,props(timed),{bridge:{...bridge,readVideoEditDraft:()=>timed.output}});
  t.after(()=>r.cleanup());
  await loadVideo(r,0,0);
  assert.equal(field(r),null);
  assert.match(r.text(),/Couldn’t verify this edit/);
});

test('after prefill a changed companion blocks Save and preserves the draft',async t=>{
  const writes:unknown[]=[];
  const r=await render(fixture,props(timed),{
    bridge:{...bridge,readVideoEditDraft:()=>timed.output},
    fetch:async(raw,init)=>{
      if(String(raw).endsWith('/api/review'))writes.push(init?.body);
      return Response.json({ok:false});
    },
  });
  t.after(()=>r.cleanup());
  await loadVideo(r);
  await type(r,'Keep my edits');
  await r.rerender(props(timed,{artifacts:[artifacts[0],{...artifacts[1],sha256:'e'.repeat(64)}]}));
  await r.click(r.getByText(/^Save feedback$/));
  assert.deepEqual(writes,[]);
  assert.equal(field(r)?.value,'Keep my edits');
  assert.match(r.text(),/reviewed files or account changed/);
});

test('late Desktop read cannot overwrite text entered while waiting',async t=>{
  let resolve!:(value:unknown)=>void;
  const result=new Promise(done=>{resolve=done});
  const r=await render(fixture,props(whole,{revisionChatPilot:true}),{bridge:{...bridge,readVideoEditDraft:()=>result}});
  t.after(()=>r.cleanup());
  await type(r,'My unsaved feedback');
  await r.act(()=>resolve(whole.output));
  assert.equal(field(r)?.value,'My unsaved feedback');
  assert.match(r.document.body.textContent??'',/existing feedback/);
});

test('refused, invalid or misdirected replies fail closed and never display the correction',async t=>{
  let calls=0,reply:unknown;
  const r=await render(fixture,props(whole,{videoEdit:undefined}),{bridge:{...bridge,readVideoEditDraft:async()=>{calls++;return reply;}}});
  t.after(()=>r.cleanup());
  for(const patch of [{ok:false},{artifactId:files[1].id},{atMs:-1},{atMs:1.01},{atMs:86400001},{correction:'a'.repeat(1001)}]){
    reply={...whole.output,...patch};
    await r.rerender(props(whole,{videoEdit:{...link(whole),reference:'td_ABCDEFGHJKM'+'ABCDEFG'[calls]}}));
    assert.match(r.document.body.textContent??'',/Couldn’t verify this edit/);
    assert.equal(field(r),null);
    assert.ok(!r.document.body.textContent?.includes(whole.output.correction));
  }
  assert.equal(calls,6);
});

test('other accounts, training, holds, wrong files and incomplete review packets never read a draft',async t=>{
  let reads=0;
  const r=await render(fixture,props(whole,{videoEdit:undefined}),{bridge:{...bridge,readVideoEditDraft:()=>{reads++;return whole.output;}}});
  t.after(()=>r.cleanup());
  const blocked=[{trainingMode:true},{recoveredFeedback:true},{isApprovalHold:true},{runMarkup:false},
    {videoEdit:{...link(whole),ownerId:runId}},{videoEdit:{...link(whole),artifactId:files[1].id}},
    {session:{id:ownerId,runId,state:'draft',selectedArtifactId:files[1].id}},
    {sources:{...room.sources,artifacts:'unavailable'}},{session:{id:ownerId,runId,state:'accepted'}}];
  for(const [index,changes] of blocked.entries()){
    await r.rerender(props(whole,{...changes,videoEdit:{...link(whole),...changes.videoEdit,reference:'td_ABCDEFGHJKM'+'ABCDEFGHJ'[index]}}));
    assert.equal(reads,0,JSON.stringify(changes));
    assert.equal(field(r),null);
  }
});

test('a changed ZIP invalidates a pending read even when the MP4 is byte-identical',async t=>{
  let resolve!:(value:unknown)=>void;
  const result=new Promise(done=>{resolve=done});
  const r=await render(fixture,props(whole),{bridge:{...bridge,readVideoEditDraft:()=>result}});
  t.after(()=>r.cleanup());
  await r.rerender(props(whole,{artifacts:[artifacts[0],{...artifacts[1],sha256:'e'.repeat(64)}]}));
  await r.act(()=>resolve(whole.output));
  assert.equal(field(r),null);
  assert.match(r.document.body.textContent??'',/Couldn’t verify this edit/);
});

test('a timestamp outside the loaded video never becomes a note at a different moment',async t=>{
  const r=await render(fixture,props(timed),{bridge:{...bridge,readVideoEditDraft:()=>timed.output}});
  t.after(()=>r.cleanup());
  const video=r.document.querySelector('video');assert.ok(video);
  await r.act(()=>{
    Object.defineProperty(video,'duration',{value:0.7});
    video.dispatchEvent(new r.window.Event('loadedmetadata'));
  });
  assert.equal(field(r),null);
  assert.match(r.document.body.textContent??'',/Couldn’t verify this edit/);
});

for(const reuse of [false,true])test('chat review keeps original input access explicit · '+(reuse?'reuse':'files only'),async t=>{
  const sent:Record<string,unknown>[]=[];
  const r=await render(fixture,props(timed,{revisionChatPilot:true}),{
    bridge:{...bridge,readVideoEditDraft:async()=>timed.output},
    fetch:async(raw,init)=>{
      if(!String(raw).endsWith('/api/review'))return Response.json({ok:true});
      const payload=JSON.parse(String(init?.body));
      switch(payload.action){
        case 'ensure_session':return Response.json(frame.session);
        case 'create_issue':return Response.json(frame.saved);
        case 'request_evidence':return Response.json(frame.requested);
        case 'evidence_status':return Response.json(frame.validated);
        case 'submit':sent.push(payload);throw new Error('stop at submit boundary');
        default:throw new Error('unexpected action '+payload.action);
      }
    },
  });
  t.after(()=>r.cleanup());
  await loadVideo(r);
  await type(r,frame.saved.issue.body);
  const send=r.document.querySelector('button[aria-label="Send message"]');assert.ok(send);
  await r.click(send);
  const preview=r.document.querySelector('[aria-label="Revision preview"]');assert.ok(preview);
  const selection=preview.querySelector<HTMLInputElement>('input[type="checkbox"]');
  assert.ok(selection);
  assert.equal(selection.checked,true);
  if(reuse){
    await r.click(selection);
    assert.equal(selection.checked,false);
    assert.match(preview.textContent??'',/reuse the original inputs/i);
  }
  assert.equal(sent.length,0);
  await r.click(r.getByText(/^Run revision$/));
  assert.equal(sent.length,1);
  assert.equal(sent[0].revisionMode,reuse?'inherit':'selected_files');
  assert.equal(sent[0].sessionId,frame.session.session.id);
});
