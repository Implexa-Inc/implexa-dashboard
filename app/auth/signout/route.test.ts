import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { buildSync } from 'esbuild';

const requireModule = createRequire(import.meta.url);
const serverClient = '@/lib/supabase/server';

test('Dashboard sign-out only ends the current browser session, including account switch', async () => {
  const signOuts: { scope: string }[] = [];
  const source = buildSync({ entryPoints: [new URL('./route.ts', import.meta.url).pathname], bundle: true,
    write: false, platform: 'node', format: 'cjs', packages: 'external', external: [serverClient] }).outputFiles[0].text;
  const module = { exports: {} as { POST: (request: Request) => Promise<Response> } };
  new Function('require', 'module', 'exports', source)((name: string) => name === serverClient ? {
    createClient: () => ({ auth: { async signOut(options: { scope: string }) { signOuts.push(options); } } }),
  } : requireModule(name), module, module.exports);
  const appOrigin = 'https://app.example.invalid';
  const send = (origin: string, fields: Record<string, string>) => module.exports.POST(new Request(`${appOrigin}/auth/signout`, {
    method: 'POST', headers: { Origin: origin }, body: new URLSearchParams(fields),
  }));

  const ordinary = await send(appOrigin, {});
  assert.equal(ordinary.status, 303);
  assert.equal(ordinary.headers.get('location'), `${appOrigin}/login`);
  const changeAccount = await send(appOrigin, { desktopSignInCode: 'ABCD-2345' });
  assert.equal(changeAccount.status, 303);
  assert.equal(new URL(changeAccount.headers.get('location')!).searchParams.get('next'), '/cli-auth?code=ABCD-2345&source=app');
  const crossSite = await send('https://other.example.invalid', { desktopSignInCode: 'ABCD-2345' });
  assert.equal(crossSite.status, 403);
  assert.deepEqual(signOuts, [{ scope: 'local' }, { scope: 'local' }]);
});
