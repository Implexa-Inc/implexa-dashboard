import {test} from 'node:test';
import assert from 'node:assert/strict';
import {render} from '../lib/test/render.ts';
const item={id:'result-id',slug:'agent-a',source:'manual',name:'Video agent',why:null,output_markdown:'The delivered output.',ran_at:'2026-11-21T12:00:00Z',pending:false,stepsState:null,holdKind:null,state:{state:'completed',label:'Done',attention:false,tone:'ok'},verification:'not_recorded',feedbackQuestions:null,feedbackAnswers:null,feedbackAt:null,recommendations:null,judgment:null};
test('My runs links the result and its action directly to Work, including held and failed runs',async()=>{
 for (const [row,action] of [
  [item,'View'],
  [{...item,pending:true,holdKind:'approval_before_action'},'Review'],
  [{...item,pending:true,holdKind:null},'Review'],
  [{...item,state:{...item.state,attention:true}},'View'],
 ] as const){
  const r=await render('../inbox/inbox-list.tsx',{initialItems:[row],heading:null},{path:'/workflows/agent-a?tab=runs'});
  try{
   assert.equal(r.getByText(action).closest('a')?.getAttribute('href'),'/runs/result-id');
   assert.equal(r.getByText('The delivered output.').closest('a')?.getAttribute('href'),'/runs/result-id');
   assert.equal(r.document.querySelector('[role="dialog"]'),null);
   assert.deepEqual(r.calls.replace,[]);
  }finally{r.cleanup();}
 }
});

test('the same-day picker links each run to its own result without a second popup',async()=>{
 const second={...item,id:'second-id',output_markdown:'Other result.'};
 const r=await render('../inbox/inbox-list.tsx',{initialItems:[item,second],heading:null},{path:'/workflows/agent-a?tab=runs'});
 try{
  await r.click(r.getByText(/Ran 2 times/));
  assert.deepEqual(Array.from(r.document.querySelectorAll('[role="dialog"] a'),a=>a.getAttribute('href')),['/runs/result-id','/runs/second-id']);
  assert.deepEqual(r.calls.replace,[]);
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
