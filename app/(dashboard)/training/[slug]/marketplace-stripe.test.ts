import test from 'node:test';
import assert from 'node:assert/strict';
import {render} from '../../../../lib/test/render.ts';

test('checkout preview follows the trainer’s saved revision and waits for unsaved pricing edits',async t=>{
 const calls:Array<{url:string,body:any}>=[];
 const props={slug:'trainer-agent',submissionId:'revision-2',cents:1450,period:'per_run',dirty:true};
 const r=await render('../training/[slug]/marketplace-stripe.tsx',props,{fetch:(async(url:string,init?:RequestInit)=>{
   if(!init?.body)return Response.json({ok:true,state:'ready'});
   calls.push({url,body:JSON.parse(init.body as string)});
   return Response.json({ok:false,reason:'listing_changed'},{status:409});
 }) as typeof fetch});
 t.after(()=>r.cleanup());
 await r.click(r.getByText('Stripe test payments'));
 await r.act(()=>new Promise(resolve=>setTimeout(resolve,20)));
 assert.match(r.text(),/Save your listing price/);
 assert.equal(r.queryByText('Preview $14.50 Stripe checkout'),null);
 await r.rerender({...props,dirty:false});
 await r.click(r.getByText('Preview $14.50 Stripe checkout'));
 assert.equal(calls.length,1);
 assert.equal(calls[0].url,'/api/agent-training/marketplace-stripe?slug=trainer-agent');
 assert.equal(calls[0].body.submissionId,'revision-2');
 assert.deepEqual(Object.keys(calls[0].body).sort(),['action','requestId','submissionId']);
 assert.match(r.text(),/Reload the saved draft/);
});
