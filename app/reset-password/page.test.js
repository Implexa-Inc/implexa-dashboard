'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const React = require('react');
const { JSDOM } = require('jsdom');
const { transformSync } = require('esbuild');
const { AGENTS_MANAGE_HREF } = require('../../lib/navigation.ts');

const compiled = transformSync(readFileSync(join(__dirname, 'page.tsx'), 'utf8'), {
  loader: 'tsx', jsx: 'automatic', format: 'cjs',
}).code;

async function renderReset(t, { session = {}, error = null } = {}) {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://example.invalid/reset-password' });
  const previous = [global.window, global.document, global.IS_REACT_ACT_ENVIRONMENT];
  global.window = dom.window;
  global.document = dom.window.document;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const { createRoot } = require('react-dom/client');
  const routes = [], timers = [], updates = [];
  const supabase = { auth: {
    getSession: async () => ({ data: { session } }),
    updateUser: async (input) => { updates.push(input); return { error }; },
  } };
  const stubs = {
    'next/navigation': { useRouter: () => ({ replace: (href) => routes.push(href) }) },
    'next/link': ({ children, ...props }) => React.createElement('a', props, children),
    '@/lib/supabase/client': { createClient: () => supabase },
    '@/components/logo': { Logo: () => null },
    '@/lib/navigation': { AGENTS_MANAGE_HREF },
  };
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', 'setTimeout', compiled)(
    (name) => stubs[name] ?? require(name), mod, mod.exports, (callback) => timers.push(callback),
  );
  const root = createRoot(dom.window.document.getElementById('root'));
  t.after(async () => {
    await React.act(async () => root.unmount());
    dom.window.close();
    [global.window, global.document, global.IS_REACT_ACT_ENVIRONMENT] = previous;
  });
  await React.act(async () => root.render(React.createElement(mod.exports.default)));

  async function submit() {
    const form = document.querySelector('form');
    const setValue = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set;
    await React.act(async () => {
      for (const input of form.querySelectorAll('input')) {
        setValue.call(input, 'fixture-password');
        input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
      }
    });
    await React.act(async () => form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })));
  }
  return { routes, timers, updates, submit };
}

test('a successful password reset replaces the form with Your agents', async (t) => {
  const { routes, timers, updates, submit } = await renderReset(t);
  await submit();
  assert.deepEqual(updates, [{ password: 'fixture-password' }]);
  assert.match(document.body.textContent, /Password updated.*Opening your agents/);
  assert.equal(timers.length, 1);
  timers[0]();
  assert.deepEqual(routes, ['/workflows?tab=manage']);
});

test('a failed password reset stays on the form', async (t) => {
  const { routes, timers, updates, submit } = await renderReset(t, { error: { message: 'Reset failed' } });
  await submit();
  assert.equal(updates.length, 1);
  assert.match(document.body.textContent, /Reset failed/);
  assert.deepEqual(timers, []);
  assert.deepEqual(routes, []);
});
