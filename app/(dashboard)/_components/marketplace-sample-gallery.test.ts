import test from 'node:test';import assert from 'node:assert/strict';import {render} from '../../../lib/test/render.ts';
import generated from '../../../test-fixtures/generated/agent-marketplace-slice1.json' with {type:'json'};
const video={slug:'beta-video-studio',sampleOnly:true,name:'The Video Studio',category:'Video',input:'A raw recorded video',outcome:'A finished YouTube video',tasteVariants:3,runCount:140,deliveryRate:89,supportedEngines:['Claude','Codex'],averageGrade:86,monthlyUsd:8,trial:'First run free',owner:{handle:'Sample trainer',agentCount:3,averageGrade:83},artwork:'video'};
const actual={id:'12000000-0000-4000-8000-000000000001',slug:'trained-studio',versionId:'12000000-0000-4000-8000-000000000002',revision:5,name:'Real trained studio',studioName:'Actual studio',category:'Video',input:'A raw video',output:'An edited video',servicePriceCents:5000,pricePeriod:'per_run',engines:['claude','codex'],sampleCount:1,samplePlayback:'not_hosted',billing:'not_enabled',funding:'not_activated',tools:[]};
test('sample listings retain a safe preview without fabricated prices, performance, trainer ratings or acquisition',async()=>{
 const r=await render('marketplace-sample-gallery.tsx',{listings:[video]});
 try{assert.match(r.text(),/Sample listing/);assert.doesNotMatch(r.text(),/89%|140|86\/100|\$50|unlimited|Certified|Best match/);await r.click(r.getByText('Preview sample'));assert.match(r.text(),/illustrative, not available to run/);assert.equal(r.calls.backend.length,0);await r.click(r.getByText('Done'));await r.click(r.getByText('List'));assert.equal(r.document.querySelector('[data-view]')?.getAttribute('data-view'),'list');}finally{r.cleanup();}
});
test('both Agents tabs always show; each tab has one shared Build action',async()=>{
 for(const selected of ['mine','find']){const r=await render('agent-home-frame.tsx',{selected,count:'58',children:'Existing content'});try{assert.equal(r.document.querySelectorAll('nav a').length,2);assert.equal(r.document.querySelector('a[aria-current="page"]')?.textContent?.trim(),selected==='mine'?'Your agents 58':'Expert Agents Marketplace');assert.equal(r.document.querySelectorAll('a[href="/create"]').length,1);assert.equal(r.document.querySelector('details'),null);}finally{r.cleanup();}}
});
test('real approved cards replace duplicate samples and open existing permission-aware setup directly',async()=>{
 const r=await render('marketplace-sample-gallery.tsx',{listings:[video],approved:{status:'ready',listings:[actual]},discovery:{status:'ready',agents:[{...generated.available,slug:actual.slug}]}});
 try{assert.equal(r.document.querySelectorAll('article').length,1);assert.match(r.text(),/Real trained studio|Actual studio/);assert.match(r.text(),/Planned price/);assert.doesNotMatch(r.text(),/The Video Studio|89%|Try for free/);assert.equal(r.getByText('Real trained studio').getAttribute('href'),'/workflows/trained-studio?source=generated');assert.equal(r.document.querySelectorAll('article a').length,1);assert.ok(r.document.querySelector('article .marketplace-card-art [data-cover-theme="motion"]'));assert.equal(r.document.querySelector('article img'),null);assert.equal(r.document.querySelector('.marketplace-grid aside'),null);assert.equal(r.calls.backend.length,0);assert.equal(r.document.querySelector('[role="dialog"]'),null);}finally{r.cleanup();}
});
test('unavailable catalogs stay unavailable rather than asserting an empty marketplace',async()=>{
 const r=await render('marketplace-sample-gallery.tsx',{listings:[video],approved:{status:'unavailable',listings:[]},discovery:{status:'unavailable',agents:[],reason:'timeout'}});
 try{assert.match(r.text(),/Some trained agents couldn’t be loaded/);assert.doesNotMatch(r.text(),/No results yet|The Video Studio/);assert.equal(r.document.querySelector('a[href*="/workflows/"]'),null);}finally{r.cleanup();}
});
test('one search filters authoritative admitted agents and approved listings without acquiring either',async()=>{
 const r=await render('marketplace-sample-gallery.tsx',{listings:[],approved:{status:'ready',listings:[actual]},discovery:{status:'ready',agents:[{...generated.available,id:'another',name:'Proof Reader',job:'Review a draft'}]}});
 try{const search=r.document.querySelector('input')!;await r.act(()=>{Object.getOwnPropertyDescriptor(r.window.HTMLInputElement.prototype,'value')!.set!.call(search,'Proof Reader');search.dispatchEvent(new r.window.Event('input',{bubbles:true}));});assert.match(r.text(),/Proof Reader/);assert.doesNotMatch(r.text(),/Real trained studio/);assert.equal(r.document.querySelector('article h3 a')?.getAttribute('href'),`/workflows/${generated.available.slug}`);assert.equal(r.calls.backend.length,0);}finally{r.cleanup();}
});

test('empty Find states use plain list-state wording, and an empty search does not promote a build card',async()=>{
 const r=await render('marketplace-sample-gallery.tsx',{listings:[]});
 try{assert.match(r.text(),/No results/);assert.match(r.text(),/No trained agents are listed yet/);assert.equal(r.document.querySelector('a[href="/create"]'),null);}finally{r.cleanup();}
});

 test('an approved cover opens its authenticated preview and labels uploaded examples honestly',async t=>{
 const cover={id:'12000000-0000-4000-8000-000000000099',kind:'uploaded',name:'Sample movie',mediaType:'video/mp4',width:320,height:180,durationMs:2000,provenance:'trainer_uploaded'};
 const r=await render('marketplace-sample-gallery.tsx',{listings:[],approved:{status:'ready',listings:[{...actual,samples:[cover],cover,samplePlayback:'hosted_examples'}]}});t.after(()=>r.cleanup());await r.click(r.document.querySelector('button[aria-label="Preview Real trained studio example"]')!);assert.match(r.document.querySelector('[role="dialog"]')!.textContent!,/not a verified result/);assert.match(r.document.querySelector('video')!.getAttribute('src')!,/id=12000000-0000-4000-8000-000000000099&variant=preview/);assert.equal(r.calls.backend.length,0);
 });

test('a runnable reviewed listing wins over its beta card and keeps its reviewed buyer copy',async t=>{
 const native={...generated.available,id:actual.id,slug:actual.slug,name:'Runnable Orbit',
  job:'A synthetic animation',nativeFirstRun:true,listing:{category:'Video',input:'One sample video',sampleCount:1}};
 const r=await render('marketplace-sample-gallery.tsx',{listings:[video],approved:{status:'ready',listings:[actual]},discovery:{status:'ready',agents:[native]}});
 t.after(()=>r.cleanup());
 assert.equal(r.document.querySelectorAll('article').length,1);
 assert.match(r.text(),/Runnable Orbit/);
 assert.match(r.text(),/One sample video/);
 assert.match(r.text(),/1 sample/);
 assert.doesNotMatch(r.text(),/Planned price/);
 assert.equal(r.getByText('Runnable Orbit').getAttribute('href'),'/workflows/trained-studio');
});

test('native cards reuse approved artwork only for the same discoverable version',async t=>{
 const cover={id:'12000000-0000-4000-8000-000000000003',name:'Map',kind:'uploaded',mediaType:'image/jpeg',provenance:'trainer_uploaded'};
 const base={...generated.available,nativeFirstRun:true,listing:{category:'Maps',input:'Locations',sampleCount:1}};
 for(const [state,versionId,wantCover] of [['discoverable',base.version.id,true],['link_only',base.version.id,false],['discoverable',actual.versionId,false]] as const){
  const agent={...base,slug:actual.slug,name:'Map example',ownership:'Owned',ownerMarketplacePreview:true,discovery:{state,featuredPosition:null}};
  const r=await render('marketplace-sample-gallery.tsx',{listings:[],approved:{status:'ready',listings:[{...actual,cover,versionId}]},discovery:{status:'ready',agents:[agent]}});
  try {const art=r.getByText('Map example').closest('article')!;
   assert.equal(Boolean(art.querySelector('img')),wantCover);
   if(wantCover)assert.ok(art.querySelector('img')?.getAttribute('src')?.includes(cover.id));
  } finally {r.cleanup();}
 }
});

test('published roles show the correct border hook and neutral labeled icon alongside covers',async t=>{
 const base={...generated.available,nativeFirstRun:true};
 const harness={...base,id:'studio-role',slug:'studio-role',name:'Raw Video Studio',agentKind:'harness'};
 const specialist={...base,id:'map-role',slug:'map-role',name:'Map Story',agentKind:'specialist'};
 const r=await render('marketplace-sample-gallery.tsx',{listings:[],discovery:{status:'ready',agents:[harness,specialist]}});
 t.after(()=>r.cleanup());
 for (const [label,kind] of [['Agent Harness','harness'],['Specialist Agent','specialist']]){
  const role=r.getByText(label);
  assert.equal(role.closest('article')?.getAttribute('data-agent-kind'),kind);
  assert.equal(role.querySelector('use')?.getAttribute('href'),`/brand/tukido-icons.svg#${kind}`);
  assert.ok(role.closest('article')?.querySelector('.marketplace-card-art-media'));
 }
});

test('Featured and Hiring For are separate from All and shared-link listings are absent', async t => {
 const featured = {...generated.available, id:'featured', slug:'featured', name:'Featured proof',
  discovery:{state:'discoverable',featuredPosition:2}};
 const visible = {...generated.available, id:'visible', slug:'visible', name:'Available proof',
  discovery:{state:'discoverable',featuredPosition:null}};
 const linked = {...generated.available, id:'linked', slug:'linked', name:'Link only proof',
  discovery:{state:'link_only',featuredPosition:null}};
 const r = await render('marketplace-sample-gallery.tsx', {listings:[], discovery:{status:'ready',
  agents:[featured, visible, linked], hiring:{status:'ready',briefs:[
   {id:'brief',title:'Caption workflow',category:'Video',description:'Produce an accessible caption track.'}
  ]}}});
 t.after(()=>r.cleanup());
 assert.match(r.text(),/Featured proof/);
 assert.match(r.text(),/Available proof/);
 assert.doesNotMatch(r.text(),/Link only proof|Caption workflow/);
 await r.click(r.getByText('Featured & Hiring For'));
 assert.match(r.text(),/Featured proof/);
 assert.match(r.text(),/Caption workflow/);
 assert.doesNotMatch(r.text(),/Available proof|Link only proof/);
 await r.click(r.getByText('All agents').closest('button')!);
 assert.match(r.text(),/Available proof/);
});

test('when nothing is featured, eligible listings stay visible as available agents',async t=>{
 const agent={id:'available',slug:'available',name:'Available video studio',job:'An edited video',
  builder:{name:'Studio'},listing:{category:'Video',input:'Clips'},capabilities:[]};
 const shared={...agent,id:'private-link',slug:'private-link',name:'Share-only studio',discovery:{state:'link_only',featuredPosition:null}};
 const r=await render('marketplace-sample-gallery.tsx',{listings:[],discovery:{status:'ready',agents:[agent,shared],hiring:{status:'ready',briefs:[]}}});
 t.after(()=>r.cleanup());
 await r.click(r.getByText('Featured & Hiring For'));
 assert.match(r.text(),/Available agents/);
 assert.ok(r.getByText('Available video studio'));
 assert.doesNotMatch(r.text(),/Share-only studio|Featured agents/);
});

test('search finds a specialist by its supported installed agent and excludes link-only listings', async t => {
 const match = { name:'Raw Video Studio', versionId:actual.versionId, slot:'Maps' };
 const map = {...generated.available,id:'maps',slug:'maps',name:'Map Story',specialistMatches:[match]};
 const privateMap = {...map,id:'private-map',slug:'private-map',name:'Private map',discovery:{state:'link_only',featuredPosition:null}};
 const r = await render('marketplace-sample-gallery.tsx', {listings:[],discovery:{status:'ready',agents:[map,privateMap]}});
 t.after(()=>r.cleanup());
 const search = r.document.querySelector('input')!;
 await r.act(() => {
   Object.getOwnPropertyDescriptor(r.window.HTMLInputElement.prototype,'value')!.set!.call(search,'Raw Video Studio');
   search.dispatchEvent(new r.window.Event('input',{bubbles:true}));
 });
 assert.ok(r.getByText('Map Story'));
 assert.ok(r.getByText('Works with your Raw Video Studio · Maps'));
 assert.doesNotMatch(r.text(),/Private map/);
});


test('a trainer sees their own shared-link listings in All while other link-only rows stay hidden', async t => {
 const own = {...generated.available,id:'own-link',slug:'own-link',name:'My shared editor',ownership:'Owned',
   ownerMarketplacePreview:true,discovery:{state:'link_only',featuredPosition:null}};
 const other = {...own,id:'other-link',slug:'other-link',name:'Other shared editor',ownership:'Hired'};
 const r = await render('marketplace-sample-gallery.tsx', {listings:[],discovery:{status:'ready',agents:[own,other]}});
 t.after(()=>r.cleanup());
 assert.ok(r.getByText('My shared editor'));
 assert.ok(r.getByText('Your listing · Shared by link'));
 assert.doesNotMatch(r.text(),/Other shared editor/);
 await r.click(r.getByText('Featured & Hiring For'));
 assert.doesNotMatch(r.text(),/My shared editor/);
});


test('an already shared owner agent can open its listing while review is pending', async t => {
 const r = await render('marketplace-sample-gallery.tsx', {listings:[],discovery:{status:'ready',agents:[],
   ownShared:[{id:'raw',slug:'raw-video-studio',name:'Raw Video Studio'}]}});
 t.after(()=>r.cleanup());
 assert.ok(r.getByText('Your agent · Shared by link'));
 assert.equal(r.getByText('Prepare listing').getAttribute('href'),'/training/raw-video-studio/listing');
 assert.doesNotMatch(r.text(),/Works with/);
 await r.click(r.getByText('Featured & Hiring For'));
 assert.doesNotMatch(r.text(),/Raw Video Studio/);
});
