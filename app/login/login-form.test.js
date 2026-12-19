'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const React = require('react');
const { createRoot } = require('react-dom/client');
const { JSDOM } = require('jsdom');
const { transformSync } = require('esbuild');

const compiled = transformSync(readFileSync(join(__dirname, 'login-form.tsx'), 'utf8'), {
  loader: 'tsx', jsx: 'automatic', format: 'cjs',
}).code;

async function renderLogin(bridge, next = null, auth = {}, xEnabled = false) {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://example.invalid/login' });
  const previous = [global.window, global.document, global.IS_REACT_ACT_ENVIRONMENT];
  global.window = dom.window;
  global.document = dom.window.document;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const stubs = {
    'next/navigation': { useRouter: () => ({}) },
    'next/link': ({ children, ...props }) => React.createElement('a', props, children),
    '@/lib/supabase/client': { createClient: () => ({auth}) },
    '@/components/logo': { Logo: () => null },
    '@/components/password-input': (props) => React.createElement('input', { ...props, type: 'password' }),
    '@/app/(dashboard)/_components/api-key-row': {
      useDesktopBridge() {
        const [installedBridge, setInstalledBridge] = React.useState(null);
        React.useEffect(() => { setInstalledBridge(bridge); }, []);
        return installedBridge;
      },
    },
  };
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', compiled)(
    (name) => stubs[name] ?? require(name), mod, mod.exports,
  );
  const root = createRoot(document.getElementById('root'));
  await React.act(async () => root.render(React.createElement(mod.exports.default, {
    initialNext: next, initialError: null, xEnabled,
  })));
  return {
    button: (label) => [...document.querySelectorAll('button')].find((button) => button.textContent === label),
    close: async () => {
      await React.act(async () => root.unmount());
      dom.window.close();
      [global.window, global.document, global.IS_REACT_ACT_ENVIRONMENT] = previous;
    },
  };
}

test('Desktop login opens packaged account sign-in and allows retry if opening fails', async () => {
  let opens = 0;
  const page = await renderLogin({ openAccountSetup: async () => ({ ok: ++opens > 1 }) });
  try {
    assert.equal(opens, 0);
    assert.equal(page.button('Email me a sign-in link'), undefined);
    const signIn = page.button('Open Tukido Desktop sign-in');
    assert.ok(signIn);
    await React.act(async () => signIn.click());
    assert.match(document.body.textContent, /Could not open Tukido Desktop sign-in/);
    await React.act(async () => signIn.click());
    assert.equal(opens, 2);
    assert.doesNotMatch(document.body.textContent, /Could not open Tukido Desktop sign-in/);
  } finally { await page.close(); }
});

test('browser and older Desktop login retain normal email sign-in', async () => {
  for (const bridge of [null, { openSetup: async () => ({ ok: true }) }]) {
    const page = await renderLogin(bridge);
    try {
      assert.ok(page.button('Email me a sign-in link'));
      assert.equal(page.button('Continue with X'), undefined);
      assert.equal(page.button('Open Tukido Desktop sign-in'), undefined);
    } finally { await page.close(); }
  }
});

test('device approval login stays in its existing approval flow', async () => {
  const page = await renderLogin({ openAccountSetup: () => assert.fail('started a second sign-in') }, '/cli-auth?code=TEST-CODE&source=app');
  try {
    assert.equal(page.button('Open Tukido Desktop sign-in'), undefined);
    assert.equal(page.button('Email me a sign-in link'), undefined);
    assert.ok(page.button('Sign in with password'));
  } finally { await page.close(); }
});

test('Continue with X keeps the creator return destination',async()=>{
  let oauth;
  const page=await renderLogin(null,'/creator',{signInWithOAuth:async input=>{oauth=input;return {error:null};}},true);
  try {
    await React.act(async()=>page.button('Continue with X').click());
    assert.equal(oauth.provider,'x');
    assert.equal(new URL(oauth.options.redirectTo).searchParams.get('next'),'/creator');
  } finally {await page.close();}
});

test('a proposal explains the account check before showing any credential fields or provider buttons', async () => {
  const next = '/agent-proposals/return/' + crypto.randomUUID();
  let oauth;
  const page = await renderLogin(null, next, { signInWithOAuth: async input => { oauth = input; return { error: null }; } });
  try {
    assert.match(document.body.textContent, /Review a Tukido proposal/);
    assert.equal(document.querySelector('input, form, a'), null);
    assert.equal(page.button('Continue with Google'), undefined);
    assert.equal(oauth, undefined);
    await React.act(async () => page.button('Continue to Tukido sign-in').click());
    assert.ok(document.querySelector('input[autocomplete="current-password"]'));
    await React.act(async () => page.button('Continue with Google').click());
    assert.equal(new URL(oauth.options.redirectTo).searchParams.get('next'), next);
  } finally { await page.close(); }
});

test('review, auth and setup documents prevent embedding on other origins and suppress referrers', async () => {
  const routes = await require('../../next.config.js').headers();
  for (const source of ['/agent-proposals/:path*', '/login', '/signup', '/cli-auth', '/auth/:path*', '/get-app', '/install']) {
    const rule = routes.find(r => r.source === source);
    const headers = Object.fromEntries(rule.headers.map(h => [h.key, h.value]));
    assert.equal(headers['Referrer-Policy'], 'no-referrer');
    assert.equal(headers['X-Content-Type-Options'], 'nosniff');
    assert.match(headers['Content-Security-Policy'], /frame-ancestors 'self'/);
  }
});
