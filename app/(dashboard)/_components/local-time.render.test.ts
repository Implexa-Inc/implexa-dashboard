import assert from 'node:assert/strict';
import test from 'node:test';
import { render } from '../../../lib/test/render.ts';

test('the relative time clock pauses when hidden and catches up when visible', async () => {
  const iso = new Date().toISOString();
  const rendered = await render('local-time.tsx', { iso, mode: 'waiting' });
  const { document, window } = rendered;
  let hidden = true;
  Object.defineProperty(document, 'hidden', { get: () => hidden });
  const handles = new Set<number>();
  let nextHandle = 1;
  window.setInterval = (_callback, delay) => {
    assert.equal(delay, 60_000);
    handles.add(nextHandle);
    return nextHandle++;
  };
  const clearInterval = window.clearInterval.bind(window);
  window.clearInterval = (id) => { if (id !== undefined && !handles.delete(id)) clearInterval(id); };
  const publishVisibility = () => rendered.act(() => document.dispatchEvent(new window.Event('visibilitychange')));

  try {
    await publishVisibility();
    assert.equal(rendered.text(), 'Waiting now');
    hidden = false;
    await publishVisibility();
    await publishVisibility();
    assert.equal(handles.size, 1);

    hidden = true;
    await publishVisibility();
    assert.equal(handles.size, 0);
    window.Date.now = () => Date.parse(iso) + 3 * 60_000;
    assert.equal(rendered.text(), 'Waiting now');

    hidden = false;
    await publishVisibility();
    assert.equal(rendered.text(), 'Waiting 3 min');
    assert.equal(document.querySelector('time')?.getAttribute('datetime'), iso);
    assert.equal(handles.size, 1);
  } finally {
    rendered.cleanup();
  }
  assert.equal(handles.size, 0);
});
