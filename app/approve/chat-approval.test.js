'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const React = require('react');
const { createRoot } = require('react-dom/client');
const { JSDOM } = require('jsdom');
const { transformSync } = require('esbuild');

// Exact synthetic thumbnail output from Desktop reviewRevision + reviewByOwner
// and Backend's agent-command-approval.postgres harness through migration 0791.
// No real review, polling proof, session credential or source file.
const fixture = require('./receipt.fixture.json');
const compiled=transformSync(readFileSync(__dirname+'/chat-approval.tsx','utf8'),
  {loader:'tsx',jsx:'automatic',format:'cjs'}).code;

for (const variant of ['approve','tampered','missing','login','changed owner','unverified','wrong account','unavailable','expired']) {
  test('phone owner review · '+variant, async t=>{
    const url=variant==='missing'?fixture.url.split('#')[0]:fixture.url;
    const dom=new JSDOM('<div id="root"></div>',{url});
    const previous=[global.window,global.document,global.IS_REACT_ACT_ENVIRONMENT];
    global.window=dom.window;global.document=dom.window.document;global.IS_REACT_ACT_ENVIRONMENT=true;
    const root=createRoot(document.getElementById('root'));
    const calls=[];
    let owner='owner';
    t.after(async()=>{
      await React.act(async()=>root.unmount());
      [global.window,global.document,global.IS_REACT_ACT_ENVIRONMENT]=previous;
      dom.window.close();
    });
    const mocks={
      '@/lib/supabase/client':{createClient:()=>({auth:{getSession:async()=>({data:{
        session:variant==='login'?null:{user:{id:owner},access_token:'fixture-only'},
      }})}})},
      '@/lib/api':{callBackend:async(path,opts)=>{
        assert.equal(path,'/api/v2/me/agent-command-approval/chat');
        assert.ok(!JSON.stringify(opts).includes(url.split('.').at(-1)));
        calls.push(opts.body);
        if(variant==='unavailable' && calls.length===1) throw Error('network lost');
        if(variant==='unverified'||variant==='wrong account')
          throw Object.assign(Error('denied'),{status:variant==='unverified'?403:409});
        const result={...fixture[opts.body.action]};
        if (variant==='tampered')result.envelope='B'+result.envelope.substring(1);
        return result;
      }},
    };
    const exports={};
    new Function('module','require',compiled)(exports,s=>mocks[s]||require(s));
    const realTime=Date.parse(fixture.read.expiresAt);
    t.mock.method(Date,'now',()=>realTime+(variant==='expired'?1000:-120000));
    await React.act(async()=>root.render(React.createElement(exports.exports.default)));
    for(let i=0;i<20 && document.body.textContent.includes('Checking this request');i++)
      await React.act(async()=>new Promise(resolve=>setTimeout(resolve,10)));
    const button=document.querySelector('button');
    if (['approve','changed owner'].includes(variant)){
      assert.match(document.body.textContent,/youtube-thumbnails.zip/);
      assert.match(button.textContent,/Prepare a private test copy/);
      assert.deepEqual(calls,[{id:fixture.read.id,action:'read'}]);
      if(variant==='changed owner')owner='other';
      await React.act(async()=>{ button.click();button.click(); });
      if (variant==='approve'){
        assert.equal(calls.length,2);
        assert.deepEqual(calls[1],{id:fixture.read.id,action:'approve',envelope:fixture.read.envelope});
        assert.match(document.body.textContent,/Waiting for the Mac/);
      } else assert.equal(calls.length,1);
    } else if(variant==='unavailable'){
      assert.match(button.textContent,/Check again/);
      await React.act(async()=>button.click());
      for(let i=0;i<20 && !document.body.textContent.includes('youtube-thumbnails.zip');i++)
        await React.act(async()=>new Promise(resolve=>setTimeout(resolve,10)));
      assert.match(document.body.textContent,/youtube-thumbnails.zip/);
      assert.deepEqual(calls.map(c=>c.action),['read','read']);
    } else if(variant==='unverified'||variant==='wrong account'){
      assert.equal(button,null);
      const link=new URL(document.querySelector('a').href);
      assert.equal(link.searchParams.get('next'),'/approve?resume='+fixture.read.id);
      assert.equal(link.searchParams.get('review'),'1');
      assert.ok(!link.href.includes(fixture.url.split('.').at(-1)));
      assert.equal(calls.length,1);
    } else {
      assert.equal(button,null);
      assert.ok(calls.every(c=>c.action==='read'));
      if(variant==='login') {
        assert.equal(calls.length,0);
        assert.equal(new URL(document.querySelector('a').href).searchParams.get('next'),'/approve?resume='+fixture.read.id);
      } else assert.match(document.body.textContent,/couldn’t verify|expired|complete review link/);
    }
  });
}

// Captured with Desktop's actual owner review, the phone HTTP handler,
// migration 0792, the full-schema lifecycle producer and verifyRun. The
// approval fixture contains only synthetic inputs and an ephemeral key.
test('one phone decision follows its exact Work link through verification without another write',async t=>{
  const trace=require('./progress.fixture.json');
  const dom=new JSDOM('<div id="root"></div>',{url:trace.url});
  const previous=[global.window,global.document,global.IS_REACT_ACT_ENVIRONMENT];
  global.window=dom.window;global.document=dom.window.document;global.IS_REACT_ACT_ENVIRONMENT=true;
  const root=createRoot(document.getElementById('root'));
  t.after(async()=>{
    await React.act(async()=>root.unmount());
    [global.window,global.document,global.IS_REACT_ACT_ENVIRONMENT]=previous;
    dom.window.close();
  });
  const calls=[],polls=[];
  const sequence=[trace.pending,trace.approved,trace.queued,trace.verifying,trace.delivered];
  const mocks={
    '@/lib/supabase/client':{createClient:()=>({auth:{getSession:async()=>({data:{
      session:{user:{id:'owner'},access_token:'fixture-only'},
    }})}})},
    '@/lib/api':{callBackend:async(path,{body})=>{
      assert.equal(body.id,trace.pending.id);
      calls.push(body.action);
      return sequence.shift();
    }},
  };
  const mod={};
  new Function('module','require','setTimeout',compiled)(mod,s=>mocks[s]||require(s),fn=>polls.push(fn));
  t.mock.method(Date,'now',()=>Date.parse(trace.pending.expiresAt)-120000);
  await React.act(async()=>root.render(React.createElement(mod.exports.default)));
  for(let i=0;i<30 && !document.querySelector('button');i++)
    await React.act(async()=>new Promise(resolve=>setTimeout(resolve,10)));
  assert.equal(document.querySelector('input[type=checkbox]'),null);
  await React.act(async()=>document.querySelector('button').click());
  for (const phase of [/Queued/,/Checking the result/,/result is ready/]) {
    assert.equal(polls.length,1);
    await React.act(async()=>polls.shift()());
    assert.match(document.body.textContent,phase);
    assert.equal(document.querySelector('a').href,trace.delivered.progress.workUrl);
  }
  assert.deepEqual(calls,['read','approve','read','read','read']);
  assert.equal(polls.length,0);
});
