import test from 'node:test';
import assert from 'node:assert/strict';
import {render} from '../../../../lib/test/render.ts';
const draft={id:'one',digest:'a'.repeat(64),judgment:'Use a map when location explains the point.',appliesWhen:'When geography matters.',example:'This map grounds the comparison.',category:'layout variety',relation:'accepted',renderEvidence:'Exact saved frame'};
const component='../training/[slug]/training-draft-bundle.tsx';
const openButton=(r:any)=>[...r.document.querySelectorAll('button')].find((el:any)=>el.textContent?.startsWith('Apply selected lesson')||/^Apply \d+ selected lessons$/.test(el.textContent||'')) as HTMLButtonElement;
const confirmButton=(r:any)=>[...r.document.querySelectorAll('button')].find((el:any)=>el.textContent==='Apply these lessons as shown') as HTMLButtonElement;
const dialog=(r:any)=>r.document.querySelector('[role="dialog"][aria-label="Apply these lessons?"]') as HTMLElement;

test('preselected lessons require one batch review showing exact example, category and each distinct relation',async()=>{
 const applied:any[]=[],drafts=[draft,{...draft,id:'two',relation:'rejected',judgment:'Avoid repeated text.'},{...draft,id:'three',relation:'contrast'},{...draft,id:'four',relation:'exception'}];
 const r=await render(component,{drafts,busy:false,onApply:(ids:string[])=>applied.push(ids),onEdit:()=>{}});
 try{
  assert.match(r.text(),/4 selected/);assert.equal(r.document.querySelectorAll('input[type=checkbox]').length,4,'only cheap Include choices remain');assert.equal(r.document.querySelector('[aria-label^="Confirm example use"]'),null);
  assert.equal(openButton(r).disabled,false);await r.click(openButton(r));assert.equal(applied.length,0);
  const summary=dialog(r)!;assert.ok(summary);assert.equal(summary.querySelectorAll('li').length,4);assert.match(summary.textContent||'',/Exact saved frame/);assert.match(summary.textContent||'',/layout variety/);
  for(const label of ['keep this','avoid this','use this as a contrast','use this as an exception'])assert.match(summary.textContent||'',new RegExp(label));
  await r.click(confirmButton(r));assert.deepEqual(JSON.parse(JSON.stringify(applied)),[['one','two','three','four']]);assert.equal(dialog(r),null);
 }finally{r.cleanup();}
});

test('the confirmation applies its frozen set and newly extracted lessons cannot sneak into it',async()=>{
 const applied:any[]=[],props={drafts:[draft],busy:false,onApply:(ids:string[])=>applied.push(ids),onEdit:()=>{}};
 const r=await render(component,props);
 try{
  await r.click(openButton(r));await r.rerender({...props,drafts:[draft,{...draft,id:'new',judgment:'A newly extracted lesson.'}]});
  assert.equal(dialog(r).querySelectorAll('li').length,1);assert.doesNotMatch(dialog(r).textContent||'',/newly extracted/);assert.equal(confirmButton(r).disabled,false);
  const confirm=confirmButton(r);await r.click(confirm);await r.click(confirm);assert.deepEqual(JSON.parse(JSON.stringify(applied)),[['one']],'a stale duplicate click cannot apply twice');
 }finally{r.cleanup();}
});

for(const change of [{digest:'b'.repeat(64)},{relation:'rejected'},{judgment:'Updated exact wording.'}])test(`changed ${Object.keys(change)[0]} blocks the frozen review until current lessons are shown again`,async()=>{
 const applied:any[]=[],props={drafts:[draft],busy:false,onApply:(ids:string[])=>applied.push(ids),onEdit:()=>{}},r=await render(component,props);
 try{
  await r.click(openButton(r));await r.rerender({...props,drafts:[{...draft,...change}]});
  assert.equal(confirmButton(r).disabled,true);assert.match(dialog(r).textContent||'',/A selected lesson changed/);await r.click(confirmButton(r));assert.equal(applied.length,0);
  await r.click(r.getByText('Review current lessons'));assert.equal(confirmButton(r).disabled,false);await r.click(confirmButton(r));assert.deepEqual(JSON.parse(JSON.stringify(applied)),[['one']]);
 }finally{r.cleanup();}
});

test('unknown scope stays unselected and held; Include, Review and cancellation remain cheap',async()=>{
 const edits:string[]=[],applied:any[]=[],props={drafts:[draft,{...draft,id:'unknown',relation:undefined}],busy:false,onApply:(ids:string[])=>applied.push(ids),onEdit:(id:string)=>edits.push(id)};
 const r=await render(component,props);
 try{
  const boxes=[...r.document.querySelectorAll('input[type=checkbox]')] as HTMLInputElement[];assert.equal(boxes[0].checked,true);assert.equal(boxes[1].checked,false);assert.equal(boxes[1].disabled,true);assert.match(r.text(),/classification needs review/);
  await r.click([...r.document.querySelectorAll('button')].find(button=>button.textContent==='Review')!);assert.deepEqual(edits,['one']);assert.equal(dialog(r),null);
  await r.click(openButton(r));await r.click(r.getByText('Keep reviewing'));assert.equal(applied.length,0);assert.equal(dialog(r),null);
  await r.click(boxes[0]);assert.equal(openButton(r).disabled,true);
 }finally{r.cleanup();}
});

test('removing all proposed lessons invalidates an already-open confirmation',async()=>{
 const applied:any[]=[],props={drafts:[draft],busy:false,onApply:(ids:string[])=>applied.push(ids),onEdit:()=>{}},r=await render(component,props);
 try{await r.click(openButton(r));await r.rerender({...props,drafts:[]});assert.ok(dialog(r));assert.equal(confirmButton(r).disabled,true);assert.match(dialog(r).textContent||'',/lesson changed/);assert.equal(applied.length,0);}finally{r.cleanup();}
});


test('an owner-corrected relation is attributed to the owner in both card and frozen summary',async()=>{
 const r=await render(component,{drafts:[{...draft,relation:'rejected',relationOrigin:'owner'}],busy:false,onApply:()=>{},onEdit:()=>{}});
 try{assert.match(r.text(),/Your choice: avoid this/);assert.doesNotMatch(r.text(),/Implexa suggests: avoid this/);await r.click(openButton(r));assert.match(dialog(r).textContent||'',/Your choice: avoid this/);assert.doesNotMatch(dialog(r).textContent||'',/Suggested by Implexa/);}finally{r.cleanup();}
});

for(const purpose of ['revision','training'] as const)test(`final confirmation shows the original ${purpose} note alongside its approved use`,async()=>{
 const sourceNote={body:'The diagram needs a clearer relationship, not just the word Connected.',purpose},r=await render(component,{drafts:[{...draft,sourceNote}],busy:false,onApply:()=>{},onEdit:()=>{}});
 try{await r.click(openButton(r));const summary=dialog(r).textContent||'';assert.match(summary,new RegExp(purpose==='revision'?'Sent for revision':'Training note'));assert.match(summary,/diagram needs a clearer relationship/);assert.match(summary,/keep this/);assert.match(summary,/layout variety/);}finally{r.cleanup();}
});
for(const change of [{body:'A different original note.'},{purpose:'training' as const}])test(`changed saved-note ${Object.keys(change)[0]} invalidates an already-open final confirmation`,async()=>{
 const sourceNote={body:'Please change this result.',purpose:'revision' as const},props={drafts:[{...draft,sourceNote}],busy:false,onApply:()=>assert.fail('stale note must not apply'),onEdit:()=>{}},r=await render(component,props);
 try{await r.click(openButton(r));await r.rerender({...props,drafts:[{...draft,sourceNote:{...sourceNote,...change}}]});assert.equal(confirmButton(r).disabled,true);assert.match(dialog(r).textContent||'',/A selected lesson changed/);assert.match(dialog(r).textContent||'',/Please change this result/);}finally{r.cleanup();}
});
test('long source feedback stays readable in the summary with its full original text available',async()=>{
 const body='A detailed original note. '.repeat(40),r=await render(component,{drafts:[{...draft,sourceNote:{body,purpose:'training'}}],busy:false,onApply:()=>{},onEdit:()=>{}});
 try{await r.click(openButton(r));const summary=dialog(r);assert.match(summary.textContent||'',/Training note/);assert.match(summary.textContent||'',/Full saved note/);assert.equal(summary.querySelector('details p')?.textContent,body);const label=[...summary.querySelectorAll('p')].find(p=>p.textContent==='Training note');assert.equal(label?.nextElementSibling?.textContent,body.slice(0,240)+'…');}finally{r.cleanup();}
});

test('a hidden review panel keeps selection while Apply and its frozen confirmation remain visible outside it',async()=>{
 const applied:any[]=[],counts:number[]=[],props={drafts:[draft,{...draft,id:'two',judgment:'A second exact lesson.',appliesWhen:'Applies when: geography matters.'}],busy:false,onApply:(ids:string[])=>applied.push(ids),onEdit:()=>{},onEligibleCountChange:(count:number)=>counts.push(count),applyContainer:null as HTMLElement|null};
 const r=await render(component,props);
 try{const target=r.document.createElement('div');r.document.body.append(target);await r.rerender({...props,applyContainer:target});const cards=r.document.getElementById('root')!;assert.match(cards.textContent||'',/Applies when geography matters/);assert.doesNotMatch(cards.textContent||'',/Applies when Applies when/);const checks=[...cards.querySelectorAll('input')];await r.click(checks[1]);cards.hidden=true;assert.equal(target.querySelectorAll('button').length,1);assert.match(target.textContent||'',/1 visual lesson selected/);assert.deepEqual(counts,[2],'badge count is eligible, not selected');await r.click(target.querySelector('button')!);const summary=dialog(r);assert.ok(summary);assert.ok(summary.closest('[hidden]')===null,'the final authority dialog cannot inherit hidden review visibility');assert.match(summary.textContent||'',/Use a map/);assert.doesNotMatch(summary.textContent||'',/A second exact lesson/);await r.click(confirmButton(r));assert.deepEqual(JSON.parse(JSON.stringify(applied)),[['one']]);cards.hidden=false;assert.equal((checks[1] as HTMLInputElement).checked,false);}finally{r.cleanup();}
});

test('equal eligible counts are reported to a new scoped owner without reusing its predecessor callback',async()=>{
 const first:number[]=[],second:number[]=[],props={drafts:[draft],busy:false,onApply:()=>{},onEdit:()=>{},onEligibleCountChange:(count:number)=>first.push(count)},r=await render(component,props);
 try{assert.deepEqual(first,[1]);await r.rerender({...props,drafts:[{...draft,id:'new-scope',digest:'b'.repeat(64)}],onEligibleCountChange:(count:number)=>second.push(count)});assert.deepEqual(second,[1]);assert.deepEqual(first,[1]);}finally{r.cleanup();}
});


test('general direction proposals are explicit in both the review card and final Apply confirmation',async()=>{
 const r=await render(component,{drafts:[{...draft,creativeDirections:[]}],busy:false,onApply:()=>{},onEdit:()=>{}});
 try{
  const scope='Applies to: every creative direction';
  assert.ok([...r.document.querySelectorAll('article p')].some(p=>p.textContent===scope));
  await r.click(openButton(r));
  assert.ok([...dialog(r).querySelectorAll('li p')].some(p=>p.textContent===scope));
 }finally{r.cleanup();}
});
