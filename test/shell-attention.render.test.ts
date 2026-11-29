import { test } from 'node:test';
import assert from 'node:assert/strict';
import './support/tsx-register.mjs';
const { workAttentionBadge, primaryNavigation, mergeWorkCount } = await import('../lib/navigation.ts');

const empty = { needGrant: [], missed: [], signIns: [], homeAttention: [] };

test('Work badge counts the page actions, deduplicates Judge/live aliases and excludes historical/non-actionable rows', () => {
  const badge = workAttentionBadge({
    needGrant: [{ slug: 'agent-a' }], missed: [{ id: 'schedule-a' }], signIns: [{ domain: 'example.com' }],
    homeAttention: [{ attentionId: 'judge', runId: 'v2' }],
  }, [{ runId: 'v2', requestId: 'request', status: 'needs_attention' },
      { runId: 'v2', requestId: 'request', status: 'needs_attention' }], true);
  assert.deepEqual(badge, { count: 4, complete: true });
  const broadFeed = { ...empty, attentionItems: Array.from({ length: 70 }, (_, i) => ({ runId: `old-${i}`, attentionId: `old-${i}` })) };
  assert.equal(workAttentionBadge(broadFeed, [], true).count, 0, 'historical holds absent from the Work view do not inflate its badge');
  assert.equal(workAttentionBadge({...empty,stalled:[{id:'recent-stall'}]},[{runId:'recent-stall',status:'needs_attention'}],true).count,1,'bounded recent stalls share their live identity');
});

test('partial/unavailable sources never become an exact zero or an exact known total', () => {
  assert.deepEqual(workAttentionBadge(empty, [], false), { count: 0, complete: false });
  assert.deepEqual(workAttentionBadge(empty, [{ runId: 'one', status: 'waiting_approval' }], false), { count: 1, complete: false });
  assert.deepEqual(workAttentionBadge(empty, [], true), { count: 0, complete: true });
});

test('Coach navigation is a trainer capability', () => {
  assert.deepEqual(primaryNavigation(false).map((item) => item.label), ['Agents', 'Work']);
  assert.deepEqual(primaryNavigation(true).map((item) => item.label), ['Agents', 'Work', 'Coach']);
});

test('install instructions do not put disclosure hints inside paragraphs (hydration regression)', async () => {
  const React = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { default: InstallFlow } = await import('../app/(dashboard)/install/install-flow');
  const html = renderToStaticMarkup(React.createElement(InstallFlow, {
    hasKey: false, keyPrefix: null, coworkHooksLive: false, installCurl: null,
  }));
  assert.doesNotMatch(html, /<p\b[^>]*>(?:(?!<\/p>).)*<details\b/s);
});

test('the shared shell retains attention on visiting Work, refresh after resolving, and fail visibly', async () => {
  const { JSDOM } = await import('jsdom');
  const React = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { __setPathname } = await import('./support/stubs/next-navigation.ts');
  const { default: DashboardTopBar, ShellNavigationProvider, useShellWorkAttention,useShellActivityPublisher } = await import('../app/(dashboard)/_components/sidebar');
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/workflows', pretendToBeVisual: true });
  const before = { window: globalThis.window, document: globalThis.document, fetch: globalThis.fetch };
  const realNow = Date.now;
  let now = realNow();
  Date.now = () => now;
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
  let response: unknown = { ok: true, canTrain: true, work: { count: 3, complete: true }, running: 2, notifications:[{id:'live-run',section:'activity',phase:'running',label:'Editing · In progress',href:'/runs/live-run'}] };
  let heldRead: Promise<Response> | null = null;
  let calls = 0;
  globalThis.fetch = (async () => { calls++; return heldRead ?? Response.json(response); }) as typeof fetch;
  const root = createRoot(document.getElementById('root')!);
  const user = { displayName: 'Ada', email: 'ada@example.com', plan: 'free', isFoundingCreator: false };
  const AttentionProbe = () => {
    const badge = useShellWorkAttention();
    return badge ? React.createElement('output', {className:'attention-test', 'aria-label':
      badge.count ? `${badge.complete?'':'At least '}${badge.count} need you` : badge.complete?'No pending work':'Needs-you status unavailable'}) : null;
  };
  function WorkActivityProbe(){
    const publish=useShellActivityPublisher();
    React.useEffect(()=>publish?.('work',[
      {id:'live-run',section:'activity',phase:'running',label:'Editing · In progress',href:'/runs/live-run'},
      {id:'different-existing-delivery',section:'activity',phase:'delivered',label:'An older result',href:'/runs/existing'},
    ]),[publish]);
    return null;
  }
  const render = (key = 'initial', userId = 'account-one', onWork=false) => React.createElement(ShellNavigationProvider, { key, userId, children: React.createElement(React.Fragment, null,
    React.createElement(DashboardTopBar, { user }), React.createElement(AttentionProbe),onWork?React.createElement(WorkActivityProbe):null) });
  const badges = () => Array.from(document.querySelectorAll('.attention-test[aria-label="3 need you"]'));
  try {
    __setPathname('/settings');
    await React.act(async () => { root.render(render()); });
    assert.equal(calls, 1, 'one background read feeds the signed-in shell');
    assert.equal(badges().length, 1);
    assert.ok(document.querySelector('.app-notifications a[href="/runs/live-run"]'));
    assert.equal(document.querySelector('.app-notification-dot'),null);
    assert.equal(document.querySelector('.app-work-count')?.textContent,'3');
    assert.equal(document.querySelectorAll('a[href="/training"]').length, 1);

    __setPathname('/work');
    await React.act(async () => { root.render(render('initial','account-one',true)); });
    assert.equal(document.querySelector('.app-notification-dot'),null);
    assert.equal(document.querySelector('.app-notification-toast'),null,'navigating to Work may change the available rows without creating an arrival');
    assert.equal(badges().length, 1, 'opening Work does not acknowledge or resolve attention');
    assert.ok(document.querySelector('.app-notifications a[href="/runs/live-run"]'));
    assert.equal(calls, 1, 'navigation does not repeat the background reads');
    assert.ok(!Object.keys(window.localStorage).some((key) => key.startsWith('implexa.seen.')), 'no visit-based seen markers');
    await React.act(async () => { window.dispatchEvent(new dom.window.Event('focus')); });
    assert.equal(calls, 1, 'focus events have a minimum read gap');

    response = { ok: true, canTrain: false, work: { count: 0, complete: true } };
    now += 15_001;
    await React.act(async () => { window.dispatchEvent(new dom.window.Event('focus')); });
    assert.equal(calls, 1, 'Work never issues the shell read, even after its throttle period');
    __setPathname('/settings');
    await React.act(async () => { root.render(render()); });
    await React.act(async () => { window.dispatchEvent(new dom.window.Event('focus')); });
    assert.equal(document.querySelectorAll('.attention-test:not([aria-label="No pending work"])').length, 0);
    assert.equal(document.querySelectorAll('a[href="/training"]').length, 0);

    response = { ok: true, canTrain: null, work: { count: 2, complete: false } };
    now += 15_001;
    await React.act(async () => { window.dispatchEvent(new dom.window.Event('focus')); });
    assert.equal(document.querySelectorAll('.attention-test[aria-label="At least 2 need you"]').length, 1);

    response = { ok: false };
    now += 15_001;
    await React.act(async () => { window.dispatchEvent(new dom.window.Event('focus')); });
    assert.equal(document.querySelectorAll('.attention-test[aria-label="At least 2 need you"]').length, 1,'an unavailable refresh retains the known lower bound');

    response = { ok: true, canTrain: true, work: { count: 0, complete: true } };
    now += 15_001;
    await React.act(async () => { window.dispatchEvent(new dom.window.Event('focus')); });
    response = { ok: false };
    let settleRead!: (response: Response) => void;
    heldRead = new Promise((resolve) => { settleRead = resolve; });
    await React.act(async () => { root.render(render('fresh-load')); });
    assert.equal(document.querySelectorAll('.attention-test:not([aria-label="No pending work"])').length, 0, 'loading is not an unavailable question-mark badge');
    assert.equal(document.querySelectorAll('a[href="/training"]').length, 1, 'remembered trainer is available while the first read is pending');
    await React.act(async () => { settleRead(Response.json(response)); });
    heldRead = null;
    assert.equal(document.querySelectorAll('a[href="/training"]').length, 1, 'confirmed trainer survives a failed first refresh on a fresh load');

    response = {ok:true,canTrain:true,work:{count:20,complete:false}};
    now+=15_001;await React.act(async()=>window.dispatchEvent(new dom.window.Event('focus')));
    response = {ok:true,canTrain:true,work:{count:2,complete:false}};
    now+=15_001;await React.act(async()=>window.dispatchEvent(new dom.window.Event('focus')));
    assert.equal(document.querySelectorAll('.attention-test[aria-label="At least 20 need you"]').length,1,'a weaker partial read cannot shrink the session lower bound');
    await React.act(async()=>root.render(render('restored-account','account-one')));
    assert.equal(document.querySelectorAll('.attention-test[aria-label="At least 20 need you"]').length,1,'a remount restores the account-scoped session lower bound');
    response = { ok: true, canTrain: false, work: { count: 0, complete: true } };
    await React.act(async () => { root.render(render('other-account', 'account-two')); });
    assert.equal(document.querySelectorAll('.attention-test[aria-label="At least 20 need you"]').length,0,'another account cannot inherit the count');
    assert.equal(document.querySelectorAll('a[href="/training"]').length, 0, 'a verified new account cannot inherit the trainer hint');
    __setPathname('/training/my-agent');
    await React.act(async () => { root.render(render('other-account', 'account-two')); });
    assert.equal(document.querySelectorAll('a[href="/training"][aria-current="page"]').length, 1, 'a direct Coach visit always has a highlighted destination');
  } finally {
    await React.act(async () => { root.unmount(); });
    dom.window.close();
    Object.assign(globalThis, before);
    Date.now = realNow;
    delete (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT;
  }
});



test('a weaker shell background read cannot reduce a previously known lower bound',()=>{
 assert.deepEqual(mergeWorkCount({count:20,complete:true},{count:2,complete:false}),{count:20,complete:false});
 assert.deepEqual(mergeWorkCount({count:20,complete:false},null),{count:20,complete:false});
 assert.deepEqual(mergeWorkCount({count:20,complete:false},{count:23,complete:false}),{count:23,complete:false});
 assert.deepEqual(mergeWorkCount({count:20,complete:false},{count:0,complete:true}),{count:0,complete:true});
 assert.equal(mergeWorkCount(undefined,null),null);
});


test('Work publishes one count to the shared shell and a slower shell response cannot replace it',async()=>{
 const {JSDOM}=await import('jsdom');const React=await import('react');const {createRoot}=await import('react-dom/client');
 const {default:DashboardTopBar,ShellNavigationProvider,useShellWorkAttention,WorkAttentionSync,CoachOwnershipSync}=await import('../app/(dashboard)/_components/sidebar');
 const {__setPathname}=await import('./support/stubs/next-navigation.ts');
 const dom=new JSDOM('<div id="root"></div>',{url:'http://localhost/work',pretendToBeVisual:true});
 const before={window:globalThis.window,document:globalThis.document,fetch:globalThis.fetch};const realNow=Date.now;let now=realNow();Date.now=()=>now;
 Object.assign(globalThis,{window:dom.window,document:dom.window.document,IS_REACT_ACT_ENVIRONMENT:true});
 let calls=0;let finish:((response:Response)=>void)|undefined;globalThis.fetch=(()=>{calls++;return new Promise<Response>(resolve=>{finish=resolve;});}) as typeof fetch;
 const root=createRoot(document.getElementById('root')!);const user={displayName:'Review account',email:'review@example.com',plan:'free',isFoundingCreator:false};
 function AttentionProbe() {
   const badge=useShellWorkAttention();
   return badge?React.createElement('output',{className:'attention-test','aria-label':badge.count?`${badge.complete?'':'At least '}${badge.count} need you`:badge.complete?'No pending work':'Needs-you status unavailable'}):null;
 }
 const render=(count:number|null,complete=false,canTrain:boolean|null=null)=>React.createElement(ShellNavigationProvider,{userId:'review-account',children:React.createElement(React.Fragment,null,React.createElement(DashboardTopBar,{user}),React.createElement(AttentionProbe),count===null?null:React.createElement(WorkAttentionSync,{badge:{count,complete}}),React.createElement(CoachOwnershipSync,{canTrain}))});
 try{
  __setPathname('/settings');await React.act(async()=>root.render(render(null)));
  __setPathname('/work');await React.act(async()=>root.render(render(20,false,true)));
  assert.equal(document.querySelectorAll('a[href="/training"]').length,1,'Work supplies Coach ownership directly');
  assert.equal(document.querySelectorAll('.attention-test[aria-label="At least 20 need you"]').length,1);
  await React.act(async()=>finish?.(Response.json({ok:true,canTrain:true,work:{count:2,complete:false}})));
  assert.equal(document.querySelectorAll('.attention-test[aria-label="At least 20 need you"]').length,1,'the independent shell read cannot overwrite the current page count');
  await React.act(async()=>root.render(render(15)));
  assert.equal(document.querySelectorAll('.attention-test[aria-label="At least 15 need you"]').length,1);
  now+=15_001;await React.act(async()=>window.dispatchEvent(new dom.window.Event('focus')));
  assert.equal(calls,1,'Work already supplies attention; verified ownership does not need another whole attention read');
  await React.act(async()=>finish?.(Response.json({ok:false})));
  assert.equal(document.querySelectorAll('.attention-test[aria-label="At least 15 need you"]').length,1,'an unavailable background route does not contradict visible Work rows');
  __setPathname('/settings');await React.act(async()=>root.render(render(null)));
  assert.equal(document.querySelectorAll('.attention-test[aria-label="At least 15 need you"]').length,1,'leaving Work retains the last page count instead of jumping to the older shell read');
  now+=15_001;await React.act(async()=>window.dispatchEvent(new dom.window.Event('focus')));assert.equal(calls,2);
  await React.act(async()=>finish?.(Response.json({ok:true,canTrain:true,work:{count:2,complete:false}})));
  assert.equal(document.querySelectorAll('.attention-test[aria-label="At least 15 need you"]').length,1,'the lower partial read after leaving Work cannot erase the better session bound');
  now+=15_001;await React.act(async()=>window.dispatchEvent(new dom.window.Event('focus')));
  await React.act(async()=>finish?.(Response.json({ok:true,canTrain:true,work:{count:0,complete:true}})));
  assert.equal(document.querySelectorAll('.attention-test:not([aria-label="No pending work"])').length,0,'a subsequent independent confirmed read can update the retained count');
  window.sessionStorage.setItem('tukido.work-attention:review-account','20');
  await React.act(async()=>root.render(null));
  __setPathname('/work');const previousCalls=calls;
  await React.act(async()=>root.render(render(0,false,false)));
  assert.equal(calls,previousCalls,'a cold Work page issues no sidebar read');
  assert.equal(document.querySelectorAll('.attention-test[aria-label="Needs-you status unavailable"]').length,1,'a cached UI hint cannot override a fresh partial zero from the page');
  assert.equal(window.sessionStorage.getItem('tukido.work-attention:review-account'),null);
 }finally{await React.act(async()=>root.unmount());dom.window.close();Object.assign(globalThis,before);Date.now=realNow;}

});
