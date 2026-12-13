import assert from 'node:assert/strict';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';
import {fileURLToPath} from 'node:url';
import {buildSync} from 'esbuild';

const endpoint = 'https://dashboard.test/api/runs/capture-targets';
const runId = 'a1111111-1111-4111-8111-111111111111';
const ownerId = '22222222-2222-4222-8222-222222222222';
const code = buildSync({
  entryPoints:[fileURLToPath(new URL('./route.ts',import.meta.url))],bundle:true,
  platform:'node',format:'cjs',write:false,external:['@/lib/supabase/server','@/lib/api'],
}).outputFiles[0].text;

function route(result:unknown, signedIn=true) {
  const module = {exports:{} as {GET:(request:Request)=>Promise<Response>}};
  const calls:string[] = [];
  runInNewContext(code,{module,exports:module.exports,Response,URL,require(name:string){
    if(name==='@/lib/supabase/server')return {createClient:()=>({auth:{
      getSession:async()=>({data:{session:signedIn?{access_token:'fixture',user:{id:ownerId}}:null}}),
    }})};
    if(name==='@/lib/api')return {BackendError:Error,callBackend:async(path:string)=>{
      calls.push(path);
      return result;
    }};
    throw Error(name);
  }});
  return {...module.exports,calls};
}

test('Work capture proxy requires the exact current session and exposes only capture metadata',async()=>{
  const target = new Request(`${endpoint}?runId=${runId.toUpperCase()}`);
  const guest = route(null,false);
  assert.equal((await guest.GET(target)).status,401);
  assert.deepEqual(guest.calls,[]);
  const wrongOwner = route({ok:true,runId,ownerId:runId});
  assert.equal((await wrongOwner.GET(target)).status,503);
  const exact = route({ok:true,runId,ownerId,privatePath:'/synthetic/private'});
  const verified = await exact.GET(target);
  assert.deepEqual(exact.calls,[`/api/v2/runs/capture-targets?runId=${runId}`]);
  assert.deepEqual(await verified.json(),{ok:true,runId,ownerId});
  assert.equal(verified.headers.get('cache-control'),'private, no-store');
  const deliveredAt = '2026-12-12T00:00:00Z';
  const list = route({ok:true,targets:[{runId,label:'Test',deliveredAt,privatePath:'/synthetic/private'}]});
  assert.deepEqual(await (await list.GET(new Request(endpoint))).json(),{ok:true,targets:[{runId,label:'Test',deliveredAt}]});
});
