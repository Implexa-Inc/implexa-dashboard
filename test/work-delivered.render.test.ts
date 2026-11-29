import {test} from 'node:test';
import assert from 'node:assert/strict';
import {render} from '../lib/test/render.ts';
const item={id:'result-id',slug:'agent-a',source:'manual',name:'Video agent',why:null,output_markdown:'The delivered output.',ran_at:'2026-11-21T12:00:00Z',pending:false,stepsState:null,holdKind:null,state:{state:'completed',label:'Done',attention:false,tone:'ok'},verification:'not_recorded',feedbackQuestions:null,feedbackAnswers:null,feedbackAt:null,recommendations:null,judgment:null};
test('the separate Inbox keeps its existing preview and can still open the full run',async()=>{
 const r=await render('../inbox/inbox-list.tsx',{initialItems:[item],basePath:'/inbox',heading:null},{backend:()=>({ok:true}),fetch:(async()=>Response.json({})) as typeof fetch});
 try{
  await r.act(async()=>{});
  await r.click(r.getByText('View'));
  assert.equal(r.calls.replace.at(-1),'/inbox?run=result-id');
  assert.ok(r.document.querySelector('[role="dialog"] a[href="/runs/result-id"]'));
 }finally{r.cleanup();}
});

test('full Delivered loads older rows with the existing cursor and keeps the current rows',async()=>{
 const first={id:'run-1',skill_slug:'agent-a',status:'completed',review_status:'approved',ran_at:'2026-11-22T12:00:00Z'};
 const older={...first,id:'run-older',ran_at:'2026-11-20T12:00:00Z'};
 const cursor={ranAt:first.ran_at,id:first.id};
 const calls:URL[]=[];
 const needs={needGrant:[],missed:[],signIns:[],stalled:[],attentionItems:[],homeAttention:[],pendingReviews:0,homeCount:0,total:0,partial:false,truncated:false,unavailableSources:[]};
 const queue={items:[],live:true,total:0,visibleCount:0,truncated:false,sources:{}};
 const r=await render('../work/_components/work-feed.tsx',{view:'delivered',needs,queue,names:{},reviewDetails:{},warning:null},{
  exportName:'WorkList',backend:()=>({items:[]}),fetch:(async path=>{
   const url=new URL(String(path),'https://dashboard.test');calls.push(url);
   return Response.json(url.search?{rows:[older],nextCursor:null}:{rows:[first],nextCursor:cursor});
  }) as typeof fetch,
 });
 try{
  assert.match(r.text(),/Accepted/);
  await r.click(r.getByText('Load older results'));
  assert.equal(calls[1].searchParams.get('before'),cursor.ranAt);
  assert.equal(calls[1].searchParams.get('id'),cursor.id);
  assert.deepEqual(Array.from(r.document.querySelectorAll('.work-item-row a'),a=>a.getAttribute('href')),['/runs/run-1','/runs/run-older']);
  assert.equal(r.queryByText('Load older results'),null);
 }finally{r.cleanup();}
});
