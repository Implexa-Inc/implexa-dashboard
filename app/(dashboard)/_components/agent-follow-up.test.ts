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
