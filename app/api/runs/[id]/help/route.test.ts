import assert from 'node:assert/strict';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';
import {fileURLToPath} from 'node:url';
import {buildSync} from 'esbuild';

const runId = '11111111-1111-4111-8111-111111111111';
const reference = '22222222-2222-4222-8222-222222222222';
const endpoint = `https://dashboard.test/api/runs/${runId}/help`;
type Handler = (request: Request, context: {params: {id: string}}) => Promise<Response>;
const code = buildSync({
  entryPoints: [fileURLToPath(new URL('./route.ts', import.meta.url))], bundle: true,
  platform: 'node', format: 'cjs', write: false,
  external: ['@/lib/supabase/server', '@/lib/api'],
}).outputFiles[0].text;

function route(signedIn = true) {
  const calls: {path: string; input: Record<string, unknown>}[] = [];
  const module = {exports: {} as {GET: Handler; POST: Handler}};
  runInNewContext(code, {module, exports: module.exports, Response, URL, require(name: string) {
    if (name === '@/lib/supabase/server') return {createClient:()=>({auth:{
      getSession:async()=>({data:{session:signedIn ? {access_token:'test-session'} : null}}),
    }})};
    if (name === '@/lib/api') return {
      BackendError: Error,
      async callBackend(path: string, input: Record<string, unknown>) {
        calls.push({path,input});
        return {help:{kind:'product_incident',reference,savedStep:1,providerPrompt:'private prompt',triage:'private triage'}};
      },
    };
    throw Error(name);
  }});
  return {...module.exports,calls};
}

test('Run help validates owner login and request origin, and relays only safe fields', async () => {
  const params = {params:{id:runId}};
  const guest = route(false);
  assert.equal((await guest.GET(new Request(endpoint),params)).status,401);
  assert.equal(guest.calls.length,0);
  const authed = route();
  assert.equal((await authed.POST(new Request(endpoint,{method:'POST',headers:{origin:'https://elsewhere.test'}}),params)).status,403);
  assert.equal(authed.calls.length,0);
  const forged = await authed.POST(new Request(endpoint,{
    method:'POST',headers:{origin:'https://dashboard.test'},body:'{"forgedIncident":true}',
  }),params);
  assert.equal(forged.status,400);
  assert.equal(authed.calls.length,0);
  const result = await authed.POST(new Request(endpoint,{
    method:'POST',headers:{origin:'https://dashboard.test'},body:JSON.stringify({question:'  Where did it stop?  '}),
  }),params);
  assert.equal(authed.calls.length,1);
  assert.equal(authed.calls[0].path,`/api/v2/runs/${runId}/help`);
  assert.equal(authed.calls[0].input.method,'POST');
  assert.equal(JSON.stringify(authed.calls[0].input.body),JSON.stringify({question:'Where did it stop?'}));
  assert.deepEqual(await result.json(),{help:{kind:'product_incident',reference,savedStep:1}});
  assert.equal(result.headers.get('cache-control'),'private, no-store');
});
