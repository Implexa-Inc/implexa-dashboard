import {test} from 'node:test';
import assert from 'node:assert/strict';
import {render} from '../lib/test/render.ts';
const agent=(slug:string,extra:Record<string,unknown>={})=>({slug,name:slug==='owned'?'My agent':'Another agent',source:'generated',section:'on_demand',category:{key:'video',label:'Video',emoji:''},...extra});
test('known owners get the existing edit-chat and training paths; unknown ownership never inherits source fallback',async()=>{
 const r=await render('agents-list.tsx',{agents:[agent('owned',{canTrain:true}),agent('unknown')],availableAgents:[]});
 try{
  const menus=Array.from(r.document.querySelectorAll('button[aria-label="More actions"]'));
  await r.click(menus[0]);assert.ok(r.document.querySelector('a[href="/training/owned"]'));assert.ok(r.document.querySelector('a[href="/training/owned?chat=edit"]'));
  await r.click(menus[0]);await r.click(menus[1]);assert.equal(r.document.querySelector('a[href="/training/unknown"]'),null);
  assert.equal(r.calls.backend.length,0,'opening a menu never edits or trains');
  assert.doesNotMatch(r.text(),/Readiness|Tested engine/);
 }finally{r.cleanup();}
});
test('Agent actions can be opened, traversed, and closed from the keyboard',async()=>{
 const r=await render('agents-list.tsx',{agents:[agent('owned',{canTrain:true})]});
 try{
  const button=r.document.querySelector<HTMLButtonElement>('button[aria-label="More actions"]')!;
  const press=(key:string)=>r.act(()=>r.document.activeElement?.dispatchEvent(new r.window.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true})));
  button.focus();
  await press('ArrowDown');
  assert.equal(r.document.activeElement?.textContent,'Edit agent');
  await press('ArrowDown');
  assert.equal(r.document.activeElement?.textContent,'Coach this agent');
  await press('End');
  assert.match(r.document.activeElement?.textContent||'',/^Archive/);
  await press('Escape');
  assert.equal(r.document.activeElement,button);
  assert.equal(r.document.querySelector('[role="menu"]'),null);
  assert.equal(r.calls.backend.length,0);
 }finally{r.cleanup();}
});
test('drafts can be archived, and Pause retains the original stop-schedule operation',async()=>{
 const r=await render('agents-list.tsx',{agents:[agent('owned',{canTrain:true,section:'scheduled'}),agent('draft',{section:'not_activated',canTrain:true})]},{backend:()=>({ok:true})});
 try{
  await r.click(r.document.querySelector('button[aria-label="More actions"]')!);
  const pause=Array.from(r.document.querySelectorAll('[role="menuitem"]')).find(node=>node.textContent?.startsWith('Pause'));assert.ok(pause);
  await r.click(pause!);assert.equal(r.calls.backend.at(-1)?.path,'/api/v2/me/workflows/deactivate');
  const draftGroup=Array.from(r.document.querySelectorAll('summary')).find(node=>node.textContent?.startsWith('Drafts'));assert.ok(draftGroup);await r.click(draftGroup!);
  const draftRow=Array.from(r.document.querySelectorAll('li')).find(node=>node.querySelector('a[href*="/workflows/draft"]'));assert.ok(draftRow);
  await r.click(draftRow!.querySelector('button[aria-label="More actions"]')!);
  const archive=Array.from(r.document.querySelectorAll('[role="menuitem"]')).find(node=>node.textContent?.startsWith('Archive'));assert.ok(archive);await r.click(archive!);
  assert.equal(r.calls.backend.at(-1)?.path,'/api/v2/me/workflows/dismiss');
 }finally{r.cleanup();}
});

test('a just-installed private agent is visible and opens the exact Setup tab', async () => {
 const r = await render('agents-list.tsx', { agents: [agent('sales-report', {
  name: 'Sales report', section: 'not_activated', installedFromInvitation: true,
 })] });
 try {
  const row = r.document.querySelector('section[aria-label="Installed agents"] li.agent-roster-row');
  assert.ok(row);
  assert.match(row.textContent || '', /Sales report/);
  assert.doesNotMatch(r.text(), /Drafts|Turn on|No agents yet/);
  const action = row.querySelector('a.agent-run');
  assert.equal(action?.textContent, 'Finish setup');
  assert.equal(action?.getAttribute('href'), '/workflows/sales-report?source=generated&tab=setup');
  assert.equal(r.calls.backend.length, 0);
 } finally { r.cleanup(); }
});

test('active roster is capped, Run keeps the normal agent gate, and result links remain separate',async()=>{
 const agents=Array.from({length:10},(_,i)=>agent(`video-${i}`,{lastRun:{id:`run-${i}`,status:'completed',runState:'completed',ranAt:`2026-11-${String(10+i).padStart(2,'0')}T12:00:00Z`}}));
 const r=await render('agents-list.tsx',{agents});
 try{assert.equal(r.document.querySelectorAll('.agent-roster-row').length,8);const row=r.document.querySelector('.agent-roster-row')!;assert.equal(row.querySelector('a.agent-run')?.textContent,'Run');assert.match(row.querySelector('a.agent-run')?.getAttribute('href')||'',/\/workflows\/video-9\?source=generated&run=1/);assert.equal(row.querySelector('.agent-last-run')?.getAttribute('href'),'/runs/run-9');await r.click(r.getByText('Show all 10'));assert.equal(r.document.querySelectorAll('.agent-roster-row').length,10);assert.equal(r.calls.backend.length,0);}finally{r.cleanup();}
});
test('Your agents keeps favorites and leaves run attention to Work',async()=>{
 const agents=Array.from({length:6},(_,i)=>agent(`agent-${i}`,{favorite:true,needsIntervention:true,interventionReason:'Connect the account'}));
 const r=await render('agents-list.tsx',{agents});
 try{assert.equal(r.document.querySelectorAll('.agent-need-card').length,0);assert.doesNotMatch(r.text(),/Needs you|Connect the account/);assert.equal(r.document.querySelectorAll('.agent-favorite-card').length,4);}finally{r.cleanup();}
 const missing=await render('agents-list.tsx',{agents:[],rosterKnown:false});try{assert.doesNotMatch(missing.text(),/No agents yet/);assert.equal(missing.document.querySelector('input[type="search"]'),null);assert.equal(missing.document.querySelector('[aria-label="Filter your agents"]'),null);}finally{missing.cleanup();}
});

test('a recovered server roster replaces the prior empty view without remounting',async()=>{
 const r=await render('agents-list.tsx',{agents:[],rosterKnown:false});
 try{assert.doesNotMatch(r.text(),/No agents yet/);await r.rerender({agents:[agent('recovered',{name:'Recovered agent'})],rosterKnown:true});assert.match(r.text(),/Recovered agent/);assert.equal(r.document.querySelectorAll('.agent-roster-row').length,1);assert.doesNotMatch(r.text(),/No agents yet/);}finally{r.cleanup();}
});

test('archive and rollback keep the collection header count consistent with the visible roster',async()=>{
 let fail=false;
 const r=await render('../../../test/fixtures/agent-collection.tsx',{agents:[agent('first',{name:'First'}),agent('second',{name:'Second'})]},{backend:()=>{if(fail)throw new Error('unavailable');return {ok:true};}});
 try{
  const count=()=>r.document.querySelector('nav[aria-label="Agents views"] a')?.textContent?.trim();
  assert.equal(count(),'Your agents 2');
  await r.click(r.document.querySelector('button[aria-label="More actions"]')!);
  await r.click(Array.from(r.document.querySelectorAll('[role="menuitem"]')).find(n=>n.textContent?.startsWith('Archive'))!);
  assert.equal(count(),'Your agents 1');
  fail=true;await r.click(r.document.querySelector('button[aria-label="More actions"]')!);
  await r.click(Array.from(r.document.querySelectorAll('[role="menuitem"]')).find(n=>n.textContent?.startsWith('Archive'))!);
  assert.equal(count(),'Your agents 1');assert.match(r.text(),/Could not archive/);
 }finally{r.cleanup();}
});

test('empty and no-match states offer the designed actions and preserve the searched phrase',async()=>{
 const empty=await render('agents-list.tsx',{agents:[]});
 try{assert.ok(empty.document.querySelector('.collection-empty-enso'));assert.match(empty.text(),/No agents yet/);assert.ok(empty.document.querySelector('.collection-empty a[href="/create"]'));assert.ok(empty.document.querySelector('.collection-empty a[href="/workflows?tab=rent"]'));}finally{empty.cleanup();}
 const r=await render('agents-list.tsx',{agents:[agent('owned')]});
 try{const search=r.document.querySelector('input[type="search"]')!;await r.act(()=>{Object.getOwnPropertyDescriptor(r.window.HTMLInputElement.prototype,'value')!.set!.call(search,'invoice');search.dispatchEvent(new r.window.Event('input',{bubbles:true}));});assert.match(r.text(),/Your agent doesn’t match “invoice”/);await r.click(r.getByText('Clear search and filters'));assert.equal(r.document.querySelector('.collection-empty'),null);assert.equal(r.document.querySelectorAll('.agent-roster-row').length,1);}finally{r.cleanup();}
});

test('the archived panel keeps its live warning and explicit stop/restore actions',async()=>{
 const r=await render('agents-list.tsx',{agents:[],archived:[{slug:'old-agent',name:'Archived agent',source:'generated',isLive:true}]});
 try{const toggle=r.document.querySelector('button[aria-controls="archived-agents"]')!;assert.ok(toggle.closest('.agent-collapsed-group'));assert.equal(toggle.getAttribute('aria-expanded'),'false');await r.click(toggle);assert.equal(toggle.getAttribute('aria-expanded'),'true');assert.match(r.text(),/Still live/);assert.ok(r.queryByText('Stop it'));assert.ok(r.queryByText('Restore'));assert.equal(r.calls.backend.length,0,'opening the archive never stops or restores an agent');}finally{r.cleanup();}
});

test('a ready agent whose schedule is off keeps a visible Run action',async()=>{
 const r=await render('agents-list.tsx',{agents:[agent('ready-clock-off',{scheduleOff:true})]});
 try{const row=r.document.querySelector('.agent-roster-row')!;assert.match(row.textContent||'',/Schedule off/);assert.equal(row.querySelector('a.agent-run')?.textContent,'Run');assert.match(row.querySelector('a.agent-run')?.getAttribute('href')||'',/run=1/);assert.equal(r.queryByText('Paused'),null);assert.equal(r.calls.backend.length,0);}finally{r.cleanup();}
});

test('a scheduled agent keeps its next-run time and points to the exact current run',async()=>{
 const r=await render('agents-list.tsx',{agents:[agent('scheduled-studio',{section:'scheduled',
  nextRunAt:'2026-11-29T18:00:00Z',lastRun:{id:'known-current-run',status:'running',runState:'running',ranAt:'2026-11-28T18:00:00Z'}})]});
 try{
  const row=r.document.querySelector('.agent-roster-row');
  assert.match(row?.querySelector('.agent-when')?.textContent||'',/Next:.*On a schedule/);
  assert.equal(row?.querySelector('a.agent-state')?.getAttribute('href'),'/runs/known-current-run');
  assert.equal(row?.querySelector('a.agent-state')?.textContent,'Running');
  assert.equal(row?.querySelector('.agent-last-run'),null);
 }finally{r.cleanup();}
});
