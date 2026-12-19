import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {render, type Rendered} from '../lib/test/render.ts';
import {videoEditRequest} from '../lib/review-video-edit.ts';

// Captured readVideoEditDraft calls from the Desktop producer with the actual
// Backend SDK registry + disposable full-schema PostgreSQL. No user data.
type Pair = {
  input: {reference:string; ownerId:string; runId:string; artifacts:{id:string;sha256:string}[]};
  output: {ok:true; artifactId:string; correction:string; atMs:number|null};
};
const [timed, whole]: Pair[] = JSON.parse(readFileSync(new URL('../lib/test/fixtures/video-edit-desktop.json',import.meta.url),'utf8'));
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
  const options=pair===whole?{customerOwnerId:ownerId}:{revisionChatPilot:true};
  const r=await render(fixture,props(pair,options),{
    bridge:{...bridge,readVideoEditDraft:async(input:unknown)=>{requests.push(JSON.parse(JSON.stringify(input)));return pair.output;}},
    fetch:async(raw,init)=>{
      if(!String(raw).endsWith('/api/review'))return Response.json({ok:true});
      const payload=JSON.parse(String(init?.body));writes.push(payload);
      const sessionId='33333333-3333-4333-8333-333333333333';
      if(payload.action==='ensure_session')return Response.json({ok:true,session:{id:sessionId,runId,state:'draft',selectedArtifactId:artifactId}});
      if(payload.action==='create_issue')return Response.json({ok:true,issue:{...payload,id:'44444444-4444-4444-8444-444444444444',runId,status:'draft',createdAt:'2026-12-18T12:00:00Z'}});
      return Response.json({ok:false});
    },
  });
  t.after(()=>r.cleanup());
  assert.deepEqual(requests,[pair.input]);
  if(pair.output.atMs!==null){
    const video=r.document.querySelector('video');assert.ok(video);
    await r.act(()=>{
      Object.defineProperty(video,'duration',{value:2});
      video.pause=()=>{};
      video.dispatchEvent(new r.window.Event('loadedmetadata'));
    });
    assert.equal(video.currentTime,0.8);
    assert.ok(r.getByText(/^Point comment · 00:00\.800$/), 'the note names the actual frame');
    await r.act(()=>{video.currentTime=1.7;video.dispatchEvent(new r.window.Event('timeupdate'));});
  }
  assert.equal(field(r)?.value,pair.output.correction);
  assert.match(r.document.body.textContent??'',pair===whole?/Remember preferences just for me/:/Always/);
  const changed=pair.output.correction+' Preserve audio.';
  await type(r,changed);
  await r.rerender(props(pair,{...options,artifacts:artifacts.map(a=>({...a}))}));
  assert.equal(field(r)?.value,changed);
  if(pair===timed)assert.ok(r.getByText(/^Point comment · 00:00\.800$/), 'the label stays on the saved frame after playback moves');
  assert.equal(requests.length,1);
  assert.deepEqual(writes,[]);
  for(const store of [r.window.localStorage,r.window.sessionStorage])assert.ok(!JSON.stringify(Object.entries(store)).includes(pair.output.correction));
  assert.ok(!r.window.location.href.includes(encodeURIComponent(pair.output.correction)));
  const save=pair===whole?r.getByText(/^Save feedback$/):r.document.querySelector('button[aria-label="Send message"]');
  assert.ok(save);await r.click(save as HTMLElement);
  assert.deepEqual(writes.map(x=>x.action),['ensure_session','create_issue']);
  assert.equal(writes[1].body,changed);
  assert.equal(writes[1].artifactId,artifactId);
  const anchor=writes[1].anchor as Record<string,unknown>;
  assert.equal(anchor.artifactSha256,files[0].sha256);
  assert.equal(anchor.type,pair===whole?'artifact':'media_time');
  if(pair===timed)assert.equal(anchor.timeStartMs,800);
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
