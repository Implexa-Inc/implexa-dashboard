import {test} from 'node:test';
import assert from 'node:assert/strict';
import {render} from '../lib/test/render.ts';
const item={id:'result-id',slug:'agent-a',source:'manual',name:'Video agent',why:null,output_markdown:'The delivered output.',ran_at:'2026-11-21T12:00:00Z',pending:false,stepsState:null,holdKind:null,state:{state:'completed',label:'Done',attention:false,tone:'ok'},verification:'not_recorded',feedbackQuestions:null,feedbackAnswers:null,feedbackAt:null,recommendations:null,judgment:null};
test('Delivered opens the canonical run in one click and keeps optional feedback in More',async()=>{
 const r=await render('../inbox/inbox-list.tsx',{initialItems:[item],basePath:'/work?view=delivered',heading:null,workRows:true},{backend:()=>({ok:true}),fetch:(async()=>Response.json({})) as typeof fetch});
 try{
  await r.act(async()=>{});
  const row=r.document.querySelector('.work-item-row')!;
  assert.match(row.querySelector('.work-row-sub')?.textContent||'',/The delivered output/);
  const open=row.querySelector('.work-row-actions > a');
  assert.equal(open?.textContent,'Open run');
  assert.equal(open?.getAttribute('href'),'/runs/result-id');
  assert.equal(row.querySelectorAll('a').length,1);
  assert.equal(r.document.querySelector('[role="dialog"]'),null);
  const more=row.querySelector('details')!;
  assert.equal(more.open,false);
  assert.equal(more.querySelector('button')?.textContent,'Rate result');
  await r.click(more.querySelector('summary')!);
  await r.click(more.querySelector('button')!);
  assert.equal(r.calls.replace.length,0,'opening the focused rating does not open the old result overlay');
 }finally{r.cleanup();}
});

test('the separate Inbox keeps its existing preview and can still open the full run',async()=>{
 const r=await render('../inbox/inbox-list.tsx',{initialItems:[item],basePath:'/inbox',heading:null},{backend:()=>({ok:true}),fetch:(async()=>Response.json({})) as typeof fetch});
 try{
  await r.act(async()=>{});
  await r.click(r.getByText('View'));
  assert.equal(r.calls.replace.at(-1),'/inbox?run=result-id');
  assert.ok(r.document.querySelector('[role="dialog"] a[href="/runs/result-id"]'));
 }finally{r.cleanup();}
});
