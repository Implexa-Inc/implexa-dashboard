'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { browser, optional } = require('../../../lib/test/fixtures/setup-runtime.json');

// Frozen Veed declarations in getActivationChecklist. Only the optional
// declaration includes executionToolRequiredness=optional and a fallback.
async function tools(t, req) {
  const { render } = await import('../../../lib/test/render.ts');
  const r = await render('activation-requirements.tsx', { slug: 'compositor', req },
    { exportName: 'ActivationRequirements' });
  t.after(r.cleanup);
  assert.match(r.text(), /Veed/);
  assert.equal(r.document.querySelector('a[href="null"]'), null);
  assert.doesNotMatch(r.text(), /Get it|Add API key|✓ signed in|Confirm account statement/);
  return r.text();
}

test('unconnected optional tool remains visible but is skipped without implying a connection', async t => {
  const text = await tools(t, optional);
  assert.match(text, /Optional/);
  assert.match(text, /Unconnected optional tools will be skipped/);
  assert.match(text, /The agent will use its fallback/);
  assert.doesNotMatch(text, /Everything’s set up|✓ Browser access ready/);
});

test('unconnected required tool keeps its requirement and does not claim ready or fallback', async t => {
  const text = await tools(t, browser);
  assert.match(text, /Required/);
  assert.doesNotMatch(text, /Required service connections are ready|Everything’s set up|The agent will use its fallback/);
});
