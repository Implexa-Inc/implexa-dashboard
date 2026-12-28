import {test} from 'node:test';
import assert from 'node:assert/strict';
import {render} from '../../../lib/test/render.ts';
// Captured from scripts/chat-video-review.postgres.test.js with the real
// producer setup, first append and MCP coach response in a disposable DB.
import fixture from '../../../lib/test/fixtures/agent-follow-up.json' with {type:'json'};

for (const loseReceipt of [false,true]) test('chat follow-up for a no-questions agent, lost receipt = '+loseReceipt, async t=>{
  const {setup,first,review}=fixture;
  const link=new URL(review.reviewUrl);
  const props={slug:setup.slug,source:setup.source,reviewVersion:link.searchParams.get('reviewVersion')};
  assert.equal(link.pathname,'/workflows/'+setup.slug);
  assert.equal(link.searchParams.get('source'),setup.source);
  assert.equal(link.searchParams.get('followUp'),'coach');
  assert.ok(props.reviewVersion);
  assert.ok(!link.href.includes('photos'));
  const requests:unknown[]=[];
  const r=await render('agent-setup-card.tsx',props,{backend:(path,init)=>{
    if(path.endsWith('/setup?source=generated'))return setup;
    requests.push(init);
    if(loseReceipt)throw Error('Connection closed');
    return first;
  }});
  t.after(r.cleanup);
  const input=r.document.querySelector('textarea')!;
  const submit=r.getByText('Save private note') as HTMLButtonElement;
  assert.ok(submit.disabled);
  await r.act(()=>{
    Object.getOwnPropertyDescriptor(r.window.HTMLTextAreaElement.prototype,'value')!.set!.call(input,first.note);
    input.dispatchEvent(new r.window.Event('input',{bubbles:true}));
  });
  assert.equal(requests.length,0);
  await r.click(submit);
  assert.equal(requests.length,1);
  assert.deepEqual(JSON.parse(JSON.stringify((requests[0] as {body:unknown}).body)),{
    source:setup.source,appendNote:{versionId:props.reviewVersion,previous:'',text:first.note}
  });
  if(loseReceipt){
    assert.match(r.text(),/Save unconfirmed/);
    assert.doesNotMatch(r.text(),/Saved in your notes/);
    assert.equal(input.value,first.note);
  }else{
    assert.match(r.text(),/Saved in your notes/);
    assert.equal(input.value,'');
  }
});

// GET, followed by saveUserConfig + resolveSetup using the backend
// workflow-revision-db fixture. Preserve the unrelated saved design answer.
import notes from '../../../lib/test/fixtures/private-note-setup.json' with {type:'json'};

for(const scenario of ['replace','changed','stale-receipt','embedded']){
  test('private notes without setup questions: '+scenario, async t=>{
    const {initial,updated}=notes;
    const {slug,source}=initial;
    let reads=0;
    const writes:unknown[]=[];
    const r=await render('agent-setup-card.tsx',{slug,source,editPrivateNote:scenario!=='embedded'},{
      backend:(path,init)=>{
        if(path.endsWith('/setup?source=generated')){
          reads++;
          return scenario==='changed' && reads>1 ? updated : initial;
        }
        assert.equal(path,'/api/v2/agents/'+slug+'/setup');
        writes.push(init?.body);
        return scenario==='stale-receipt' ? initial : updated;
      }});
    t.after(r.cleanup);
    const input=r.document.querySelector('textarea');
    if(scenario==='embedded'){
      assert.equal(input,null);
      return;
    }
    assert.ok(input);
    assert.equal(input.value,initial.note);
    const submit=r.getByText('Save private notes') as HTMLButtonElement;
    assert.equal(submit.disabled,true);
    await r.act(()=>{
      Object.getOwnPropertyDescriptor(r.window.HTMLTextAreaElement.prototype,'value')!.set!.call(input,updated.note);
      input.dispatchEvent(new r.window.Event('input',{bubbles:true}));
    });
    assert.equal(submit.disabled,false);
    await r.click(submit);
    assert.equal(reads,2);
    if(scenario==='changed'){
      assert.equal(writes.length,0);
      assert.match(r.text(),/notes changed/);
      return;
    }
    assert.deepEqual(JSON.parse(JSON.stringify(writes)),[{source,answers:{__agent_note:updated.note}}]);
    assert.equal(input.value,updated.note);
    if(scenario==='stale-receipt'){
      assert.match(r.text(),/Save unconfirmed/);
      assert.doesNotMatch(r.text(),/✓ Saved/);
    }else{
      assert.match(r.text(),/✓ Saved/);
      assert.equal(submit.disabled,true);
    }
  });
}
