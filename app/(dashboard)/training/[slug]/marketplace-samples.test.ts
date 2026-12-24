import test from 'node:test';import assert from 'node:assert/strict';import {webcrypto} from 'node:crypto';import {render} from '../../../../lib/test/render.ts';
const V='86000000-0000-4000-8000-000000000003',ID='86000000-0000-4000-8000-000000000004';
for(const {apiUrl,origin} of [
 {apiUrl:null,origin:'https://core.implexa.ai'},
 {apiUrl:'https://core.test/',origin:'https://core.test'},
])test(`MOV uploads go directly to ${origin} with session auth; retry reuses custody and never repeats the successful binary upload`,async t=>{
 // WebCrypto runs outside React. Wait for the component's completion signal
 // on each attempt, including the failed preparation before the retry.
 let finished: () => void;
 async function submit() {
   const done = new Promise<void>(resolve => { finished = resolve; });
   let timer: ReturnType<typeof setTimeout> | undefined;
   try {
     await r.act(async () => {
       (r.getByText('Add example') as HTMLButtonElement).click();
       await Promise.race([done, new Promise<never>((_, reject) => {
         timer = setTimeout(() => reject(new Error('upload remained busy')), 3000);
       })]);
     });
   } finally { clearTimeout(timer); }
 }
 const requests:any[]=[],uploads:any[]=[],changed:any[]=[],busy:boolean[]=[];let stored=false,prepared=false;
 const r=await render('../training/[slug]/marketplace-samples.tsx',{slug:'studio',versionId:V,uploads:[],onChanged:async(id?:string)=>{changed.push(id);},onBusy:(value:boolean)=>{busy.push(value);if(!value)finished();}},{apiUrl,fetch:(async(url:string,init:any)=>{const body=JSON.parse(init.body);requests.push({url,body,key:init.headers['Idempotency-Key']});if(url.includes('reserve'))return {ok:true,json:async()=>({ok:true,contractVersion:'marketplace-sample-media.v1',sample:{id:ID,state:stored?'uploaded':'reserved'}})};if(!prepared){prepared=true;return {ok:false,json:async()=>({ok:false,reason:'sample_request_unconfirmed'})};}return {ok:true,json:async()=>({ok:true,contractVersion:'marketplace-sample-media.v1',sample:{id:ID,state:'ready'}})};}) as typeof fetch});t.after(()=>r.cleanup());
 Object.defineProperty(r.window,'crypto',{value:webcrypto,configurable:true});r.window.URL.createObjectURL=()=> 'blob:synthetic-file';r.window.URL.revokeObjectURL=()=>{};
 class XHR{upload:any={};headers:any={};status=200;responseText='{"ok":true}';onload:any;onerror:any;ontimeout:any;onabort:any;timeout=0;method='';url='';open(method:string,url:string){this.method=method;this.url=url;}setRequestHeader(k:string,v:string){this.headers[k]=v;}send(file:File){stored=true;uploads.push({url:this.url,method:this.method,headers:this.headers,file});this.upload.onprogress({lengthComputable:true,loaded:8,total:8});this.onload();}abort(){this.onabort?.();}}
 (r.window as any).XMLHttpRequest=XHR;
 const file=new r.window.File(['synthetic'], 'Recording.mov',{type:'video/quicktime'});Object.defineProperty(file,'arrayBuffer',{value:async()=>new Uint8Array([1,2,3,4]).buffer});
 const picker=r.document.querySelector('input[type="file"]')!;assert.match(picker.getAttribute('accept')!,/\.mov/);
 await r.act(()=>{Object.defineProperty(picker,'files',{value:[file],configurable:true});picker.dispatchEvent(new r.window.Event('change',{bubbles:true}));});
 await r.click(r.getByText('I own this example and it contains no customer material.').closest('label')!.querySelector('input')!);
 await submit();assert.equal(uploads.length,1);assert.match(r.text(),/could not confirm the upload/);assert.equal((r.getByText('Add example') as HTMLButtonElement).disabled,false);
 await submit();assert.equal(uploads.length,1);assert.equal(uploads[0].method,'PUT');assert.equal(uploads[0].url,`${origin}/api/v2/agent-training/marketplace-samples/${ID}/upload`);assert.equal(uploads[0].headers.Authorization,'Bearer test-jwt');assert.equal(uploads[0].file,file);assert.equal(uploads[0].headers['Content-Length'],undefined,'browser owns Content-Length');
 const reserves=requests.filter(x=>x.url.includes('reserve'));assert.equal(reserves.length,2);assert.equal(reserves[0].key,reserves[1].key);assert.equal(reserves[0].body.metadata.mediaType,'video/quicktime');assert.equal(reserves[0].body.metadata.attestation,true);assert.deepEqual(requests.filter(x=>x.url.includes('prepare')).map(x=>x.body),[{startMs:0,endMs:60000},{startMs:0,endMs:60000}]);assert.deepEqual(changed,[undefined,ID]);assert.deepEqual(busy,[true,false,true,false]);assert.match(r.text(),/Example ready/);
});
