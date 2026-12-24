// node --test lib/review-room-spatial.test.ts
//
// THE REAL SURFACE, RENDERED AND CLICKED.
//
// Mounts the actual <ReviewRoom /> in jsdom with a desktop preview bridge faked at the
// window boundary, drives the actual annotation overlay with pointer and keyboard
// events, and intercepts the actual `fetch`. What these tests settle beyond argument:
// the click pauses and freezes the EXACT frame; the anchor that leaves the browser is
// byte-for-byte the backend's v2 shape; the letterbox is dead space; transport stays
// outside the picture; a saved issue immediately requests its evidence; and the send action
// stays locked until every capture is validated.

import { test, before, beforeEach, afterEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { JSDOM } from 'jsdom';

register(new URL('../scripts/dom-test-loader.mjs', import.meta.url), {data:{stubs:{'next/link':['test','support','stubs','next-link.tsx']}}});

// Loaded dynamically in before() — a static .tsx import would resolve before the
// loader registration above takes effect.
let SPATIAL_HINT_COPY: string;

const RUN_ID = '11111111-1111-4111-8111-111111111111';
const SESSION_ID = 'aaaaaaaa-1111-4111-8111-111111111111';
const VID = 'bbbbbbbb-1111-4111-8111-111111111111';
const IMG = 'bbbbbbbb-2222-4222-8222-222222222222';
const SHA_V = 'd'.repeat(64);
const SHA_I = 'e'.repeat(64);
const ISSUE_ID = 'dddddddd-1111-4111-8111-111111111111';
const TOKEN_URL = `implexa-artifact://preview/${'a'.repeat(32)}`;

const artifacts = [
  {
    id: VID, runId: RUN_ID, relativePath: 'out/final.mp4', role: 'final_output',
    status: 'validated', sha256: SHA_V, sizeBytes: 100, mtime: '2026-08-08T09:00:00Z', validatedAt: '2026-08-08T09:00:00Z',
  },
  {
    id: IMG, runId: RUN_ID, relativePath: 'refs/board.png', role: 'source',
    status: 'validated', sha256: SHA_I, sizeBytes: 50, mtime: '2026-08-08T09:00:00Z', validatedAt: '2026-08-08T09:00:00Z',
  },
];

const storedSpatialAnchor = {
  version: 2, type: 'visual_spatial',
  observedArtifactId: VID, observedArtifactSha256: SHA_V,
  intent: { mode: 'change_observed_artifact' },
  temporal: { startMs: 3000, endMs: null },
  geometry: { kind: 'point', coordinateSpace: 'normalized_visual_content_v1', x: 0.25, y: 0.75, width: null, height: null },
  sourceFrame: { visualWidth: 1600, visualHeight: 900 },
};
const storedSpatialIssue = {
  id: ISSUE_ID, sessionId: SESSION_ID, runId: RUN_ID, artifactId: VID,
  kind: 'visual', anchor: storedSpatialAnchor, anchorDigest: 'f'.repeat(64),
  body: 'tighten this card', status: 'draft', submittedRequestId: null,
  createdAt: '2026-08-08T10:00:00Z', updatedAt: null,
};

type Call = { url: string; body: Record<string, unknown> };

let React: typeof import('react');
let createRoot: typeof import('react-dom/client').createRoot;
let act: (cb: () => void | Promise<void>) => Promise<void>;
let ReviewRoom: unknown;
let dom: JSDOM;
let container: HTMLElement;
let root: { render: (n: unknown) => void; unmount: () => void };
let calls: Call[];
let issueCounter: number;
/** What evidence_status answers — the test's dial for the gate. */
let evidenceReply: Record<string, unknown>;

before(async () => {
  dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://dashboard.test/review/x' });
  const put = (name: string, value: unknown) =>
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  for (const name of ['window', 'document', 'navigator', 'HTMLElement', 'HTMLTextAreaElement',
    'HTMLVideoElement', 'HTMLImageElement', 'HTMLSelectElement', 'HTMLInputElement',
    'Element', 'Node', 'MouseEvent', 'KeyboardEvent', 'Event', 'getComputedStyle']) {
    put(name, (dom.window as unknown as Record<string, unknown>)[name]);
  }
  put('IS_REACT_ACT_ENVIRONMENT', true);
  // The desktop preview bridge, faked at the SAME boundary the app reads it from — so
  // the real decidePreview/requestPreview/parsePreviewUrl path runs, token and all.
  (dom.window as unknown as Record<string, unknown>).implexaDesktop = {
    createArtifactPreview: async () => ({ ok: true, url: TOKEN_URL }),
    revokeArtifactPreview: async () => {},
  };

  React = await import('react');
  ({ createRoot } = await import('react-dom/client'));
  const testUtils = await import('react-dom/test-utils');
  act = (testUtils as unknown as { act: typeof act }).act;
  ReviewRoom = (await import('../app/(dashboard)/_components/review-room.tsx') as { default: unknown }).default;
  ({ SPATIAL_HINT_COPY } = await import('../app/(dashboard)/_components/review-spatial-overlay.tsx') as { SPATIAL_HINT_COPY: string });
});

after(() => { dom?.window?.close(); });

// A failed assertion mid-test must not leak the mounted room: its evidence-status
// poll interval would keep the event loop alive and turn one red test into a hang
// that swallows the assertion message.
afterEach(async () => {
  try { await act(async () => { root?.unmount(); }); } catch { /* already unmounted */ }
});

beforeEach(() => {
  calls = [];
  issueCounter = 0;
  evidenceReply = { ok: true, state: 'ready', issues: [] };
  container = dom.window.document.createElement('div');
  dom.window.document.body.appendChild(container);
  (globalThis as Record<string, unknown>).fetch = async (url: string, init: { body?: string }) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    calls.push({ url: String(url), body });
    const reply = (() => {
      switch (body.action) {
        case 'create_issue': {
          issueCounter += 1;
          return {
            ok: true,
            issue: {
              id: `eeeeeeee-000${issueCounter}-4111-8111-111111111111`,
              sessionId: body.sessionId, runId: RUN_ID, artifactId: body.artifactId,
              kind: body.kind, anchor: body.anchor, anchorDigest: '9'.repeat(64),
              body: body.body, status: 'draft', submittedRequestId: null,
              createdAt: '2026-08-08T11:00:00Z', updatedAt: null,
            },
          };
        }
        case 'request_evidence':
          return { ok: true, created: true, evidence: { id: 'ev-1', status: 'pending', ready: false } };
        case 'evidence_status':
          return evidenceReply;
        case 'ensure_session':
          return { ok: true, session: { id: SESSION_ID, runId: RUN_ID, state: 'draft', selectedArtifactId: null, submittedRequestId: null, submittedIssueIds: null, compiledBrief: null, acceptedAt: null } };
        default:
          return { ok: true };
      }
    })();
    return { status: 200, json: async () => reply } as unknown as Response;
  };
});

async function mount(over: Record<string, unknown> = {}) {
  // A remount inside one test (the gate tests re-mount to change the poll's answer)
  // must not abandon the previous root: an orphaned room keeps its evidence poll
  // interval alive forever, and the file never exits.
  if (root) { try { await act(async () => { root.unmount(); }); } catch { /* fresh */ } }
  root = createRoot(container) as unknown as typeof root;
  await act(async () => {
    root.render(React.createElement(ReviewRoom as never, {
      runId: RUN_ID,
      agentName: 'Chapter cutter',
      artifacts,
      production: null,
      issues: [],
      session: {
        id: SESSION_ID, runId: RUN_ID, selectedArtifactId: null,
        state: 'draft', submittedRequestId: null, submittedIssueIds: null,
        compiledBrief: null, acceptedAt: null,
      },
      sources: { issues: 'ready', artifacts: 'ready', session: 'ready', evidence: 'ready', reviewer_resolutions: 'ready', review_artifacts: 'ready' },
      isApprovalHold: false,
      initialArtifactId: VID,
      ...over,
    }));
  });
  // The preview effect awaits the bridge; flush it so the player exists.
  await act(async () => { await Promise.resolve(); });
}

/**
 * Make the jsdom video element measurable and controllable: 1600×900 source in an
 * 800×600 element at viewport (10, 20) — the letterboxed geometry the pure tests use,
 * so both layers agree about what (50%, 50%) means.
 */
function rigVideo(el: HTMLVideoElement, { currentTime = 1.656 } = {}) {
  const state = { currentTime, pauses: 0, seeks: [] as number[] };
  Object.defineProperty(el, 'videoWidth', { configurable: true, get: () => 1600 });
  Object.defineProperty(el, 'videoHeight', { configurable: true, get: () => 900 });
  Object.defineProperty(el, 'currentTime', {
    configurable: true,
    get: () => state.currentTime,
    set: (v: number) => { state.currentTime = v; state.seeks.push(v); },
  });
  el.getBoundingClientRect = () => ({
    left: 10, top: 20, width: 800, height: 600, right: 810, bottom: 620, x: 10, y: 20, toJSON: () => ({}),
  } as DOMRect);
  el.pause = () => { state.pauses += 1; };
  return state;
}

function rigImage(el: HTMLImageElement) {
  Object.defineProperty(el, 'naturalWidth', { configurable: true, get: () => 1080 });
  Object.defineProperty(el, 'naturalHeight', { configurable: true, get: () => 1920 });
  el.getBoundingClientRect = () => ({
    left: 0, top: 0, width: 270, height: 480, right: 270, bottom: 480, x: 0, y: 0, toJSON: () => ({}),
  } as DOMRect);
}

const overlay = () => container.querySelector('[data-testid="spatial-overlay"]') as HTMLElement;
const video = () => container.querySelector('video') as HTMLVideoElement;
const text = () => container.textContent || '';
const buttons = () => [...container.querySelectorAll('button')] as HTMLButtonElement[];

const fire = async (el: HTMLElement, type: string, opts: Record<string, unknown> = {}) => {
  await act(async () => {
    el.dispatchEvent(new dom.window.MouseEvent(type, { bubbles: true, cancelable: true, button: 0, ...opts }));
  });
};
const key = async (el: HTMLElement, k: string, opts: Record<string, unknown> = {}) => {
  await act(async () => {
    el.dispatchEvent(new dom.window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: k, ...opts }));
  });
};
const media = async (el: HTMLElement, type: string) => {
  await act(async () => { el.dispatchEvent(new dom.window.Event(type, { bubbles: true })); });
};

function fullscreenFixture() {
  const proto = dom.window.HTMLElement.prototype;
  const requestDescriptor = Object.getOwnPropertyDescriptor(proto, 'requestFullscreen');
  const exitDescriptor = Object.getOwnPropertyDescriptor(dom.window.document, 'exitFullscreen');
  const elementDescriptor = Object.getOwnPropertyDescriptor(dom.window.document, 'fullscreenElement');
  let element: Element | null = null;
  const state = { exits: 0, exit: async () => { change(null); } };
  function change(next: Element | null) {
    element = next;
    dom.window.document.dispatchEvent(new dom.window.Event('fullscreenchange'));
  }
  Object.defineProperty(dom.window.document, 'fullscreenElement', { configurable: true, get: () => element });
  proto.requestFullscreen = async function () { change(this); };
  dom.window.document.exitFullscreen = async () => { state.exits++; await state.exit(); };
  return { state, change, restore: () => {
    for (const [target, name, descriptor] of [[proto, 'requestFullscreen', requestDescriptor], [dom.window.document, 'exitFullscreen', exitDescriptor], [dom.window.document, 'fullscreenElement', elementDescriptor]] as const) {
      if (descriptor) Object.defineProperty(target, name, descriptor);
      else Reflect.deleteProperty(target, name);
    }
  } };
}
// THE COMPOSER'S OWN BOX — never a bare textarea query: once a draft is saved the
// footer's revision-note textarea exists too, and existence assertions against
// "any textarea" answer the wrong question. Booleans only in assertions: a failed
// assert over a DOM node makes node:assert serialize the whole jsdom graph.
const composerBox = () => container.querySelector('textarea[placeholder="What should change here?"]') as HTMLTextAreaElement | null;
const typeBody = async (value: string) => {
  const box = composerBox()!;
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, 'value')!.set!;
    setter.call(box, value);
    box.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });
};
const clickButton = async (re: RegExp) => {
  const b = buttons().find((x) => re.test(x.textContent || x.getAttribute('aria-label') || ''));
  assert.ok(b, `no button matching ${re}`);
  await fire(b!, 'click');
};

async function mountVideo(over: Record<string, unknown> = {}) {
  await mount(over);
  const state = rigVideo(video());
  await media(video(), 'loadedmetadata');
  return state;
}

// ── discoverability ─────────────────────────────────────────────────────────

test('video transport is outside the whole annotatable picture; the outside (i) hint remains', async () => {
  await mountVideo();
  assert.ok(overlay(), 'the annotation overlay must exist over the player');
  assert.match(text(), new RegExp(SPATIAL_HINT_COPY.slice(0, 30)));
  assert.equal(overlay().style.bottom, '0px', 'external transport leaves no image strip excluded');
  assert.equal(video().hasAttribute('controls'), false, 'native controls cannot cover feedback');
  const transport = container.querySelector('[data-testid="playback-controls"]')!;
  assert.equal(video().parentElement!.contains(transport), false, 'controls are outside the picture/overlay wrapper');
  assert.ok(transport.querySelector('input[aria-label="Seek video"]'));
  root.unmount();
});

test('audio keeps its native controls and gets no picture overlay or video transport', async () => {
  await mount({ artifacts: [{ ...artifacts[0], relativePath: 'out/audio.mp3' }] });
  assert.ok(container.querySelector('audio[controls]'));
  assert.equal(overlay(), null);
  assert.equal(container.querySelector('[data-testid="playback-controls"]'), null);
});

test('feedback near the bottom of the full video freezes the same source-normalized geometry', async () => {
  const state = await mountVideo();
  video().getBoundingClientRect = () => ({ left: 10, top: 20, width: 800, height: 450, right: 810, bottom: 470, x: 10, y: 20, toJSON: () => ({}) } as DOMRect);
  await media(video(), 'loadedmetadata');
  await fire(overlay(), 'pointerdown', { clientX: 410, clientY: 465 });
  assert.equal(state.pauses, 1);
  state.currentTime = 8;
  await fire(overlay(), 'pointerup', { clientX: 410, clientY: 465 });
  await typeBody('bottom-edge note'); await clickButton(/^Save issue$/);
  const anchor = calls.find((c) => c.body.action === 'create_issue')!.body.anchor as typeof storedSpatialAnchor;
  assert.equal(anchor.temporal.startMs, 1656);
  assert.equal(anchor.observedArtifactId, VID); assert.equal(anchor.observedArtifactSha256, SHA_V);
  assert.equal(anchor.geometry.x, 0.5); assert.ok(Math.abs(anchor.geometry.y - 445 / 450) < 0.000001);
});

test('fullscreen annotation waits for this player to exit before showing the composer, preserving the down-frame', async () => {
  const full = fullscreenFixture();
  try {
    const state = await mountVideo();
    await fire(container.querySelector('button[aria-label="Enter fullscreen"]')! as HTMLElement, 'click');
    const player = container.querySelector('[data-testid="review-playback"]')!;
    assert.equal(document.fullscreenElement, player);
    let completeExit!: () => void;
    full.state.exit = () => new Promise<void>((resolve) => { completeExit = () => { full.change(null); resolve(); }; });
    await fire(overlay(), 'pointerdown', { clientX: 410, clientY: 320 });
    state.currentTime = 8;
    await fire(overlay(), 'pointerup', { clientX: 410, clientY: 320 });
    assert.equal(full.state.exits, 1); assert.equal(composerBox(), null, 'the outside composer waits for exit');
    await act(async () => { completeExit(); });
    assert.equal(document.fullscreenElement, null); assert.ok(composerBox());
    assert.equal(player.contains(composerBox()), false, 'composer is now outside fullscreen and visible');
    assert.match(text(), /Pin · 00:01\.656/);
  } finally { full.restore(); }
});

test('refused fullscreen exit keeps the gesture and a visible notice; later Escape reveals it exactly once', async () => {
  const full = fullscreenFixture();
  try {
    await mountVideo();
    await fire(container.querySelector('button[aria-label="Enter fullscreen"]')! as HTMLElement, 'click');
    full.state.exit = async () => { throw new Error('inert exit refusal'); };
    await fire(overlay(), 'pointerdown', { clientX: 410, clientY: 320 });
    await fire(overlay(), 'pointerup', { clientX: 410, clientY: 320 });
    assert.equal(composerBox(), null);
    const player = document.fullscreenElement!;
    assert.match(player.querySelector('[role="alert"]')!.textContent!, /feedback is preserved.*Exit fullscreen/);
    await act(async () => { full.change(null); });
    assert.ok(composerBox()); assert.match(text(), /Pin · 00:01\.656/);
    await typeBody('preserved fullscreen note'); await clickButton(/^Save issue$/);
    assert.equal(calls.filter((c) => c.body.action === 'create_issue').length, 1);
  } finally { full.restore(); }
});

test('annotation never exits a different component’s fullscreen', async () => {
  const full = fullscreenFixture();
  try {
    await mountVideo();
    const other = document.createElement('div');
    await act(async () => { full.change(other); });
    await fire(overlay(), 'pointerdown', { clientX: 410, clientY: 320 });
    await fire(overlay(), 'pointerup', { clientX: 410, clientY: 320 });
    assert.equal(full.state.exits, 0); assert.equal(document.fullscreenElement, other);
  } finally { full.restore(); }
});

// ── the primary path: click → pause → freeze → exact anchor → evidence ──────

test('REPRO: a click pauses the video, freezes the exact frame, and saves the EXACT v2 anchor', async () => {
  const state = await mountVideo();
  // Center of the visual content: element (10,20) + content offset (0,75) + (400,225).
  await fire(overlay(), 'pointerdown', { clientX: 410, clientY: 320 });
  assert.equal(state.pauses, 1, 'starting an annotation must pause playback immediately');
  await fire(overlay(), 'pointerup', { clientX: 410, clientY: 320 });
  assert.match(text(), /Pin · 00:01\.656 · \(50%, 50%\)/, 'the composer states the frozen place');

  // Playback moving on — and even a scrub — must not drag the frozen claim along.
  state.currentTime = 5.2;
  await media(video(), 'timeupdate');
  await media(video(), 'seeked');
  assert.match(text(), /Pin · 00:01\.656 · \(50%, 50%\)/, 'the freeze survived playback and seeking');

  await typeBody('make this card smaller');
  await clickButton(/^Save issue$/);

  const create = calls.find((c) => c.body.action === 'create_issue')!;
  assert.ok(create, 'no create_issue reached the wire');
  assert.equal(create.body.artifactId, VID);
  // THE LOAD-BEARING ASSERTION: byte-for-byte the backend 0155 shape.
  assert.deepEqual(create.body.anchor, {
    version: 2,
    type: 'visual_spatial',
    observedArtifactId: VID,
    observedArtifactSha256: SHA_V,
    intent: { mode: 'change_observed_artifact' },
    temporal: { startMs: 1656, endMs: null },
    geometry: {
      kind: 'point', coordinateSpace: 'normalized_visual_content_v1',
      x: 0.5, y: 0.5, width: null, height: null,
    },
    sourceFrame: { visualWidth: 1600, visualHeight: 900 },
  });

  // And the saved issue immediately asks for its screenshot evidence.
  const evidence = calls.find((c) => c.body.action === 'request_evidence')!;
  assert.ok(evidence, 'a saved spatial issue must request evidence');
  assert.equal(evidence.body.issueId, 'eeeeeeee-0001-4111-8111-111111111111');
  root.unmount();
});

test('a drag beyond the threshold saves a RECT; sub-threshold wobble stays a POINT', async () => {
  await mountVideo();
  await fire(overlay(), 'pointerdown', { clientX: 410, clientY: 320 });
  await fire(overlay(), 'pointermove', { clientX: 490, clientY: 380 });
  await fire(overlay(), 'pointerup', { clientX: 490, clientY: 380 });
  await typeBody('this whole area');
  await clickButton(/^Save issue$/);
  const rect = (calls.find((c) => c.body.action === 'create_issue')!.body.anchor as {
    geometry: Record<string, unknown>;
  }).geometry;
  assert.equal(rect.kind, 'rect');
  assert.equal(rect.x, 0.5);
  assert.equal(rect.y, 0.5);
  assert.equal(rect.width, 0.1);
  assert.ok(Math.abs(Number(rect.height) - 60 / 450) < 1e-6);

  // A 4px wobble is a point, not a sliver rectangle.
  await fire(overlay(), 'pointerdown', { clientX: 410, clientY: 320 });
  await fire(overlay(), 'pointerup', { clientX: 414, clientY: 322 });
  assert.match(text(), /Pin · /, 'sub-threshold travel must read as a point');
  root.unmount();
});

test('a click on the letterbox neither pauses nor opens a composer', async () => {
  const state = await mountVideo();
  // y=40 is inside the element (top 20) but above the picture (content top 95).
  await fire(overlay(), 'pointerdown', { clientX: 410, clientY: 40 });
  await fire(overlay(), 'pointerup', { clientX: 410, clientY: 40 });
  assert.equal(state.pauses, 0, 'a letterbox press must not pause — it marks nothing');
  assert.equal(!!composerBox(), false, 'no composer for a bar click');
  root.unmount();
});

// ── keyboard access ─────────────────────────────────────────────────────────

test('KEYBOARD: Enter places a center point, arrows nudge it, Escape cancels an empty draft', async () => {
  const state = await mountVideo();
  assert.equal(overlay().getAttribute('tabindex'), '0', 'the overlay must be focusable');
  await key(overlay(), 'Enter');
  assert.equal(state.pauses, 1, 'keyboard placement freezes like a click');
  assert.match(text(), /Pin · 00:01\.656 · \(50%, 50%\)/);
  await key(overlay(), 'ArrowRight');
  assert.match(text(), /\(51%, 50%\)/, 'an arrow nudges by one percent');
  await key(overlay(), 'ArrowUp', { shiftKey: true });
  assert.match(text(), /\(51%, 40%\)/, 'shift nudges by ten');
  await key(overlay(), 'Escape');
  assert.equal(!!composerBox(), false, 'Escape cancels the unsaved annotation');

  // But typed text is never silently discarded by Escape.
  await key(overlay(), 'Enter');
  await typeBody('half-written thought');
  await key(overlay(), 'Escape');
  assert.equal(!!composerBox(), true, 'typed text survives Escape — Cancel is the explicit act');
  root.unmount();
});

// ── freeze vs the world ─────────────────────────────────────────────────────

test('switching files clears an empty spatial composer and never retargets a saved issue', async () => {
  await mountVideo();
  await fire(overlay(), 'pointerdown', { clientX: 410, clientY: 320 });
  await fire(overlay(), 'pointerup', { clientX: 410, clientY: 320 });
  await typeBody('about the video');
  await clickButton(/^Save issue$/);
  const saved = calls.find((c) => c.body.action === 'create_issue')!;
  assert.equal(saved.body.artifactId, VID);

  // Open a fresh (empty) composer, then switch files: the draft must die with the
  // file it was aimed at, not follow the selection.
  await fire(overlay(), 'pointerdown', { clientX: 410, clientY: 320 });
  await fire(overlay(), 'pointerup', { clientX: 410, clientY: 320 });
  assert.equal(!!composerBox(), true);
  const select = container.querySelector('select') as HTMLSelectElement;
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, 'value')!.set!;
    setter.call(select, IMG);
    select.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  });
  await act(async () => { await Promise.resolve(); });
  assert.equal(!!composerBox(), false, 'an empty composer must not survive a file switch');
  // The issue saved against the video is untouched — same file, same place.
  assert.match(text(), /Pin 00:01\.656 \(50%, 50%\)/, 'the saved annotation keeps its frozen identity');
  root.unmount();
});

test('reopening an existing spatial issue seeks to its frozen timestamp and renders its numbered pin', async () => {
  const state = await mountVideo({ issues: [storedSpatialIssue] });
  await clickButton(/Pin 00:03\.000/);
  assert.deepEqual(state.seeks, [3], 'opening the issue must seek the player to the frozen frame');
  const pin = container.querySelector('[data-testid="spatial-pin-1"]');
  assert.ok(pin, 'the opened issue renders its numbered pin');
  root.unmount();
});

// ── the evidence gate on the real button ────────────────────────────────────

const sendButton = () => buttons().find((b) => /^Send \d+ unresolved \+ \d+ new change/.test((b.textContent || '').trim()))!;

test('GATE: Send stays locked while a capture is pending, offers retry on failure, unlocks on validated', async () => {
  evidenceReply = {
    ok: true, state: 'ready',
    issues: [{ issueId: ISSUE_ID, anchorDigest: 'f'.repeat(64), evidence: { status: 'pending', ready: false } }],
  };
  await mountVideo({ issues: [storedSpatialIssue] });
  await act(async () => { await Promise.resolve(); });
  assert.equal(sendButton().disabled, true, 'a pending capture must lock the send');
  assert.match(text(), /Capturing screenshot evidence/);

  // The capture fails: the lock stays, and a retry appears.
  evidenceReply = {
    ok: true, state: 'ready',
    issues: [{ issueId: ISSUE_ID, anchorDigest: 'f'.repeat(64), evidence: { status: 'unavailable', ready: false, reason: 'capture_failed' } }],
  };
  await mountVideo({ issues: [storedSpatialIssue] });
  await act(async () => { await Promise.resolve(); });
  assert.equal(sendButton().disabled, true);
  assert.match(text(), /capture failed/i);

  // Retry re-requests, the capture validates, and the SAME room unlocks.
  evidenceReply = {
    ok: true, state: 'ready',
    issues: [{ issueId: ISSUE_ID, anchorDigest: 'f'.repeat(64), evidence: { status: 'validated', ready: true, sha256: '9'.repeat(64) } }],
  };
  await clickButton(/Retry screenshot capture/);
  await act(async () => { await Promise.resolve(); });
  assert.ok(calls.some((c) => c.body.action === 'request_evidence' && c.body.issueId === ISSUE_ID),
    'retry must re-request the failed capture');
  assert.equal(sendButton().disabled, false, 'validated evidence unlocks the send');
  assert.match(text(), /Screenshot: verified/);
  root.unmount();
});

test('GATE: a v1-only review never waits on evidence', async () => {
  await mountVideo({
    issues: [{
      id: ISSUE_ID, sessionId: SESSION_ID, runId: RUN_ID, artifactId: VID,
      kind: 'timing', anchor: { version: 1, type: 'media_time', artifactSha256: SHA_V, timeStartMs: 5000, timeEndMs: null },
      anchorDigest: null, body: 'trim here', status: 'draft', submittedRequestId: null,
      createdAt: '2026-08-08T10:00:00Z', updatedAt: null,
    }],
  });
  assert.equal(sendButton().disabled, false, 'temporal-only feedback needs no captures');
  assert.equal(calls.filter((c) => c.body.action === 'evidence_status').length, 0,
    'no evidence poll for a review with nothing spatial');
  root.unmount();
});

// ── images and reference mode ───────────────────────────────────────────────

test('IMAGE: a click saves a temporal-null anchor against the image dimensions', async () => {
  await mount({ initialArtifactId: IMG });
  rigImage(container.querySelector('img') as HTMLImageElement);
  await media(container.querySelector('img') as HTMLImageElement, 'load');
  // Image 1080×1920 contained in 270×480: fills exactly (same aspect). Click 25%/25%.
  await fire(overlay(), 'pointerdown', { clientX: 67.5, clientY: 120 });
  await fire(overlay(), 'pointerup', { clientX: 67.5, clientY: 120 });
  assert.match(text(), /Pin · \(25%, 25%\)/, 'an image pin has no timestamp in its header');
  await typeBody('match this framing');
  await clickButton(/^Save issue$/);
  const anchor = calls.find((c) => c.body.action === 'create_issue')!.body.anchor as Record<string, unknown>;
  assert.equal(anchor.temporal, null, 'a still image freezes NO timestamp');
  assert.deepEqual(anchor.sourceFrame, { visualWidth: 1080, visualHeight: 1920 });
  assert.equal((anchor.geometry as { x: number }).x, 0.25);
  root.unmount();
});

test('REFERENCE MODE: observe the image, change the video — typed intent, exact identities', async () => {
  await mount({ initialArtifactId: IMG });
  rigImage(container.querySelector('img') as HTMLImageElement);
  await media(container.querySelector('img') as HTMLImageElement, 'load');
  await fire(overlay(), 'pointerdown', { clientX: 67.5, clientY: 120 });
  await fire(overlay(), 'pointerup', { clientX: 67.5, clientY: 120 });

  // Pick the video as the file this mark applies to.
  const applies = container.querySelector('select[aria-label="File this annotation applies to"]') as HTMLSelectElement;
  assert.ok(applies, 'a multi-file review offers the reference choice');
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, 'value')!.set!;
    setter.call(applies, VID);
    applies.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  });
  assert.match(text(), /Marked on refs\/board\.png as a reference/);
  assert.match(text(), /applies to out\/final\.mp4/);

  await typeBody('use this board framing for the title card');
  await clickButton(/^Save issue$/);
  const anchor = calls.find((c) => c.body.action === 'create_issue')!.body.anchor as Record<string, unknown>;
  assert.equal((anchor as { observedArtifactId: string }).observedArtifactId, IMG,
    'geometry belongs to the OBSERVED reference');
  assert.deepEqual(anchor.intent, {
    mode: 'reference_for_artifact', targetArtifactId: VID, targetArtifactSha256: SHA_V,
  });
  root.unmount();
});

test('audio clarification in the real ReviewRoom saves explicit evidence on the frozen reviewed anchor', async () => {
  await mount(); const state = rigVideo(video(), { currentTime: 33 }); await media(video(), 'timeupdate');
  await fire(buttons().find(b => /Point comment at/.test(b.textContent || ''))!, 'click');
  const select = container.querySelector('[aria-label="Issue type"]') as HTMLSelectElement;
  await act(async () => { Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, 'value')!.set!.call(select, 'audio'); select.dispatchEvent(new dom.window.Event('change', { bubbles: true })); });
  assert.match(text(), /Clarify audio evidence and timestamps/);
  await fire(buttons().find(b => b.textContent === 'Add context to comment')!, 'click');
  const listening = container.querySelector('[aria-label="Audio listening status"]') as HTMLSelectElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, 'value')!.set!.call(listening, 'listened');
    listening.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  });
  await fire(buttons().find(b => b.textContent === 'Update context in comment')!, 'click');
  state.currentTime = 55; await media(video(), 'timeupdate');
  await fire(buttons().find(b => b.textContent === 'Save issue')!, 'click');
  const saved = calls.find(c => c.body.action === 'create_issue')!.body;
  assert.equal(saved.kind, 'audio'); assert.equal(saved.artifactId, VID);
  assert.equal((saved.anchor as Record<string, unknown>).timeStartMs, 33000);
  assert.match(String(saved.body), /out\/final.mp4.*33.000s/);
  assert.match(String(saved.body), /listening at the reviewed anchor/);
  assert.doesNotMatch(String(saved.body), /Listening has not been confirmed/);
  assert.equal((String(saved.body).match(/Audio clarification for/g) || []).length, 1);
  assert.equal(calls.some(c => c.body.action === 'submit'), false, 'saving context cannot start a revision');
});

test('training voice note converts a frozen normalized rectangle to native integer coordinates', async () => {
 const native=(dom.window as unknown as {implexaDesktop:Record<string,unknown>}).implexaDesktop;
 const saved={...native},captured:any[]=[];
 Object.assign(native,{trainerCommentaryContractVersion:'1',reviewRecorder:async(op:string,args:any)=>{
  captured.push({op,args});if(op==='startVoiceNote')return {ok:true,voiceNoteId:ISSUE_ID};
  return {ok:true,voiceNote:{voiceNoteId:ISSUE_ID,state:'cancelled',attach:captured.find(call=>call.op==='startVoiceNote')?.args.attach,sha256:null,durationMs:null,failureReason:null}};
 }});
 try{
  await mount({trainingMode:true,trainingOwnerId:SESSION_ID});rigVideo(video());await media(video(),'loadedmetadata');
  await fire(overlay(),'pointerdown',{clientX:210,clientY:207.5});await fire(overlay(),'pointermove',{clientX:610,clientY:432.5});await fire(overlay(),'pointerup',{clientX:610,clientY:432.5});
  await clickButton(/Add a voice note/);
  const start=captured.find(call=>call.op==='startVoiceNote');assert.ok(start);assert.deepEqual(start.args.attach.mark.region,{x:250000,y:250000,width:500000,height:500000});
  assert.equal(start.args.attach.mark.frameMs,1656);assert.equal(start.args.expectedOwnerId,SESSION_ID);assert.equal(calls.some(c=>c.body.action==='create_issue'),false);
 }finally{for(const key of Object.keys(native))delete native[key];Object.assign(native,saved);}
});

test('training run voice keeps its frozen mark until explicit insert and then saves ordinary feedback', async () => {
 const native=(dom.window as unknown as {implexaDesktop:Record<string,unknown>}).implexaDesktop,saved={...native},captured:any[]=[];
 Object.assign(native,{trainerCommentaryContractVersion:'1',reviewRecorder:async(op:string,args:any)=>{
  captured.push({op,args});if(op==='startVoiceNote')return {ok:true,voiceNoteId:ISSUE_ID};
  if(op==='getVoiceNote')return {ok:true,voiceNote:{voiceNoteId:ISSUE_ID,state:'ready',attach:captured.find(call=>call.op==='startVoiceNote').args.attach,sha256:SHA_V,durationMs:1000,failureReason:null}};
  return {ok:true,transcript:{text:'Use a more meaningful visual here.',voiceNoteSha256:SHA_V,digest:SHA_V}};
 }});
 try{
  await mount({trainingMode:true,trainingOwnerId:SESSION_ID});const state=rigVideo(video());await media(video(),'loadedmetadata');
  await fire(overlay(),'pointerdown',{clientX:410,clientY:320});await fire(overlay(),'pointerup',{clientX:410,clientY:320});await clickButton(/Add a voice note/);
  assert.equal((container.querySelector('[aria-label="Voice note transcript"]') as HTMLTextAreaElement)?.value,'Use a more meaningful visual here.');
  assert.equal(buttons().find(b=>b.textContent==='Save issue')!.disabled,true);assert.equal(buttons().find(b=>b.textContent==='Cancel')!.disabled,true);
  state.currentTime=8;await fire(overlay(),'pointerdown',{clientX:210,clientY:207.5});await fire(overlay(),'pointerup',{clientX:210,clientY:207.5});
  assert.match(text(),/Pin · 00:01\.656 · \(50%, 50%\)/);assert.equal((container.querySelector('[aria-label="Voice note transcript"]') as HTMLTextAreaElement)?.value,'Use a more meaningful visual here.');
  await clickButton(/^Add to this note$/);await clickButton(/^Save issue$/);
  const issue=calls.find(c=>c.body.action==='create_issue')!.body;assert.equal(issue.body,'Use a more meaningful visual here.');assert.equal((issue.anchor as typeof storedSpatialAnchor).temporal.startMs,1656);
  assert.equal(calls.some(c=>c.body.action==='submit'),false);
 }finally{for(const key of Object.keys(native))delete native[key];Object.assign(native,saved);}
});

test('training feedback carries purpose while ordinary review writes keep the default revision contract',async()=>{
 for(const trainingMode of [false,true]){
  await mount({trainingMode});const state=rigVideo(video(),{currentTime:33});await media(video(),'timeupdate');
  await clickButton(/Point comment at/);await typeBody(trainingMode?'A future teaching.':'A revision request.');await clickButton(/^Save issue$/);
  const created=calls.filter(call=>call.body.action==='create_issue').at(-1)!.body;
  assert.equal(created.purpose,trainingMode?'training':undefined);assert.equal(Object.hasOwn(created,'purpose'),trainingMode);assert.equal(created.body,trainingMode?'A future teaching.':'A revision request.');
  assert.equal((created.anchor as {timeStartMs:number}).timeStartMs,33000);
 }
 assert.equal(calls.some(call=>call.body.action==='submit'),false);
});

test('ordinary review excludes training-only notes from its rail and revision composition',async()=>{
 const training={...storedSpatialIssue,id:'dddddddd-2222-4222-8222-222222222222',body:'Future-training-only note.',purpose:'training'};
 const revision={...storedSpatialIssue,body:'Please revise this output.',purpose:'revision'};
 await mount({issues:[training,revision]});
 assert.doesNotMatch(text(),/Future-training-only note/);assert.match(text(),/Please revise this output/);assert.match(sendButton().textContent||'',/^Send 0 unresolved \+ 1 new change$/);
 assert.equal(calls.some(call=>call.body.action==='submit'),false);
 await mount({issues:[training],trainingMode:true,onTeachIssue:()=>{}});assert.match(text(),/Future-training-only note/);assert.ok(buttons().find(button=>button.textContent==='Extract training'));
});

test('Coach can mark a recovered video by time and saves a full-frame coaching note',async()=>{
 const workNote={...storedSpatialIssue,body:'Keep this Work note private to its revision.',purpose:'recovered_feedback'};
 await mount({trainingMode:true,recoveredFeedback:true,onApplyCoaching:()=>{},issues:[workNote]});
 const state=rigVideo(video(),{currentTime:33});
 await media(video(),'loadedmetadata');await media(video(),'timeupdate');
 assert.doesNotMatch(text(),/Keep this Work note|Run revision from saved video|Accept result/);
 await clickButton(/^Select a range$/);
 state.currentTime=36;await media(video(),'timeupdate');
 await clickButton(/Set end/);await typeBody('Teach from this example.');await clickButton(/^Save coaching note$/);
 const saved=calls.find(call=>call.body.action==='create_issue')?.body;
 assert.equal(saved?.purpose,'training');
 const anchor=saved?.anchor as typeof storedSpatialAnchor;
 assert.equal(anchor.version,2);
 assert.deepEqual(anchor.temporal,{startMs:33000,endMs:36000});
 assert.deepEqual(anchor.geometry,{kind:'rect',coordinateSpace:'normalized_visual_content_v1',x:0,y:0,width:1,height:1});
 assert.equal(calls.some(call=>call.body.action==='request_evidence'),true);
});

test('Apply coaching sends only exact active current-run visual pairs and waits for draft or voice completion',async()=>{
 const secondId='dddddddd-3333-4333-8333-333333333333',dismissedId='dddddddd-4444-4444-8444-444444444444',textId='dddddddd-5555-4555-8555-555555555555',foreignId='dddddddd-6666-4666-8666-666666666666',previousRun='11111111-2222-4222-8222-222222222222';
 const first={...storedSpatialIssue,purpose:'training',body:'First exact visual note.'};
 const second={...storedSpatialIssue,id:secondId,artifactId:IMG,purpose:'training',body:'Second exact visual note.',anchor:{...storedSpatialAnchor,observedArtifactId:IMG,observedArtifactSha256:SHA_I,temporal:null,sourceFrame:{visualWidth:1080,visualHeight:1920}}};
 const dismissed={...first,id:dismissedId,status:'dismissed',body:'Do not extract this dismissed note.'};
 const nonvisual={...first,id:textId,body:'Nonvisual note needs a fresh mark.',anchor:{version:1,type:'artifact',artifactSha256:SHA_V}};
 const foreign={...first,id:foreignId,runId:previousRun,sessionId:SESSION_ID,body:'Carried note from a previous run.'};
 const stale={...first,id:'dddddddd-7777-4777-8777-777777777777',body:'Stale visual note.',anchor:{...storedSpatialAnchor,observedArtifactSha256:'0'.repeat(64)}};
 const batches:any[]=[];let release:(value:any)=>void=()=>{};
 const native=(dom.window as unknown as {implexaDesktop:Record<string,unknown>}).implexaDesktop,saved={...native};
 Object.assign(native,{trainerCommentaryContractVersion:'1',reviewRecorder:async(op:string)=>op==='listVoiceNotes'?{ok:true,voiceNotes:[]}:op==='startVoiceNote'?{ok:true,voiceNoteId:secondId}:op==='getVoiceNote'?new Promise(resolve=>release=resolve):{ok:false}});
 try{
  await mount({trainingMode:true,trainingOwnerId:SESSION_ID,issues:[first,second,dismissed,nonvisual,foreign,stale],session:{id:SESSION_ID,runId:RUN_ID,selectedArtifactId:null,state:'draft',submittedRequestId:null,submittedIssueIds:null,compiledBrief:null,acceptedAt:null,carriedIssueIds:[foreignId]},onApplyCoaching:(pairs:any[])=>batches.push(pairs)});
  const state=rigVideo(video());await media(video(),'loadedmetadata');
  const done=()=>buttons().find(button=>button.textContent==='Apply coaching')!;
  assert.equal(done().disabled,false);await fire(done(),'click');assert.equal(batches.length,1);
  assert.deepEqual(batches[0].map((pair:any)=>pair.issue.id).sort(),[ISSUE_ID,secondId].sort());
  assert.equal(batches[0].find((pair:any)=>pair.issue.id===ISSUE_ID).issue,first);assert.equal(batches[0].find((pair:any)=>pair.issue.id===ISSUE_ID).artifact,artifacts[0]);
  assert.equal(batches[0].find((pair:any)=>pair.issue.id===secondId).issue,second);assert.equal(batches[0].find((pair:any)=>pair.issue.id===secondId).artifact,artifacts[1]);
  assert.equal(calls.some(call=>call.body.action==='submit'||call.body.action==='create_issue'),false,'batch selection does not launch a revision or save another note');
  await fire(overlay(),'pointerdown',{clientX:410,clientY:320});await fire(overlay(),'pointerup',{clientX:410,clientY:320});assert.equal(done().disabled,true,'finish the open mark before extracting saved notes');
  await clickButton(/^Cancel$/);assert.equal(done().disabled,false);
  await fire(overlay(),'pointerdown',{clientX:410,clientY:320});await fire(overlay(),'pointerup',{clientX:410,clientY:320});await clickButton(/Add a voice note/);
  assert.equal(done().disabled,true,'pending voice cannot be skipped by the batch action');assert.equal(buttons().find(button=>button.textContent==='Cancel')!.disabled,true);assert.equal(batches.length,1);
  state.currentTime=9;await media(video(),'timeupdate');assert.equal(batches[0].find((pair:any)=>pair.issue.id===ISSUE_ID).issue.anchor.temporal.startMs,3000,'saved note pairs retain their own anchors');
 }finally{await act(async()=>release({ok:false,reason:'recording_not_found'}));for(const key of Object.keys(native))delete native[key];Object.assign(native,saved);}
});

test('finished result reuses the trusted viewer but refuses a session without the selected file',async()=>{
 await mount({finishedView:{reviewHref:`/review/${RUN_ID}`,changes:React.createElement('div',null,'Existing change request')}});
 assert.ok(video());assert.equal(overlay(),null,'pinning remains in the dedicated Review Room');
 assert.equal(container.querySelector('select[aria-label="Result file"]'),null,'one result does not need a duplicate chooser');
 assert.equal(container.querySelector('.finished-markup')?.getAttribute('href'),`/review/${RUN_ID}`);
 assert.equal(calls.some(c=>c.body.action==='accept'||c.body.action==='submit'),false,'opening the page is read-only');
 const changes=container.querySelector('details.finished-changes');
 assert.ok(changes);assert.equal(changes.hasAttribute('open'),false);
 assert.match(changes.textContent||'',/Existing change request/);
 await clickButton(/^Accept result$/);
 assert.deepEqual(calls.filter(c=>c.body.action==='ensure_session').map(c=>c.body),[{action:'ensure_session',runId:RUN_ID,artifactId:VID}]);
 assert.equal(calls.some(c=>c.body.action==='accept'),false);
 assert.equal(calls.some(c=>c.body.action==='submit'),false);
 assert.match(text(),/selected file changed/);
 assert.doesNotMatch(text(),/Free up local storage/);
});

test('finished acceptance stays unavailable when review authority or existing notes need attention',async()=>{
 const finishedView={reviewHref:`/review/${RUN_ID}`,changes:React.createElement('button',null,'DIRECT-CONTINUE')};
 for(const over of [{issues:[storedSpatialIssue]},{sources:{issues:'unavailable',artifacts:'ready',session:'ready',reviewer_resolutions:'ready',review_artifacts:'ready'}},{sources:{issues:'ready',artifacts:'ready',session:'ready',reviewer_resolutions:'unavailable',review_artifacts:'ready'}}]){
  await mount({finishedView,...over});assert.equal(buttons().some(b=>b.textContent==='Accept result'),false);assert.equal(buttons().some(b=>b.textContent==='DIRECT-CONTINUE'),false,'plain continuation cannot omit saved or unverified review notes');
 }
 assert.equal(calls.some(c=>c.body.action==='accept'||c.body.action==='submit'),false);
});

test('finished file choice switches the same artifact-bound viewer without editing feedback',async()=>{
 await mount({artifacts:[artifacts[0],{...artifacts[1],role:'final_output'}],finishedView:{reviewHref:`/review/${RUN_ID}`,changes:null}});
 await act(async()=>{const select=container.querySelector('select[aria-label="Result file"]')! as HTMLSelectElement;Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype,'value')!.set!.call(select,IMG);select.dispatchEvent(new dom.window.Event('change',{bubbles:true}));});
 await act(async()=>{await Promise.resolve();});
 assert.ok(container.querySelector('img[alt]'));
 assert.equal(calls.some(c=>['accept','submit','create_issue'].includes(String(c.body.action))),false);
});

test('a finished text-only run shows the existing written output without inventing an artifact',async()=>{
 await mount({artifacts:[],finishedView:{reviewHref:`/review/${RUN_ID}`,changes:null,fallbackResult:React.createElement('p',null,'READ-ONLY-WRITTEN-RESULT')}});
 assert.match(text(),/READ-ONLY-WRITTEN-RESULT/);assert.doesNotMatch(text(),/No artifact selected/);assert.equal(container.querySelector('video'),null);
 assert.equal(calls.some(c=>['accept','submit','create_issue'].includes(String(c.body.action))),false);
});

// ── item 16: the shared annotation timeline on the training result page ─────────────
// Real <ReviewRoom trainingMode/>, real timeline, real pointer/keyboard events, and the
// real anchor that leaves the browser. The bar is rigged 600px wide over a 60 s clip,
// so 10px is one second.
const timelineBar = () => container.querySelector('.recording-timeline') as HTMLElement;
async function mountTrainingTimeline(over: Record<string, unknown> = {}, currentTime = 5) {
  await mount({ trainingMode: true, ...over });
  const state = rigVideo(video(), { currentTime });
  Object.defineProperty(video(), 'duration', { configurable: true, get: () => 60 });
  await media(video(), 'loadedmetadata'); await media(video(), 'durationchange');
  timelineBar().getBoundingClientRect = () => ({ left: 0, top: 700, width: 600, height: 72, right: 600, bottom: 772, x: 0, y: 700, toJSON: () => ({}) } as DOMRect);
  return state;
}
const dragBar = async (fromX: number, toX: number) => {
  await fire(timelineBar(), 'pointerdown', { clientX: fromX });
  await fire(timelineBar(), 'pointermove', { clientX: (fromX + toX) / 2 });
  await fire(timelineBar(), 'pointermove', { clientX: toX });
  await fire(timelineBar(), 'pointerup', { clientX: toX });
};
const lastCreated = () => calls.filter((call) => call.body.action === 'create_issue').at(-1)!.body;

test('timeline drag marks the same range anchor as Select a range then Set end', async () => {
  const state = await mountTrainingTimeline();
  state.currentTime = 10; await media(video(), 'timeupdate');
  await clickButton(/^Select a range$/);
  state.currentTime = 20; await media(video(), 'timeupdate');
  await clickButton(/Set end/);
  await typeBody('Hold this section longer.'); await clickButton(/^Save issue$/);
  const viaButtons = lastCreated();

  await dragBar(100, 200);
  assert.equal(composerBox() !== null, true, 'the drag opens the note');
  assert.equal(state.currentTime, 10, 'the picture moves to the start of the dragged range');
  await typeBody('Hold this section longer.'); await clickButton(/^Save issue$/);
  const viaDrag = lastCreated();
  assert.notEqual(viaDrag, viaButtons);
  assert.deepEqual(viaDrag.anchor, viaButtons.anchor);
  assert.deepEqual({ start: (viaDrag.anchor as any).timeStartMs, end: (viaDrag.anchor as any).timeEndMs }, { start: 10000, end: 20000 });
  assert.equal(viaDrag.kind, viaButtons.kind); assert.equal(viaDrag.artifactId, viaButtons.artifactId); assert.equal(viaDrag.purpose, 'training');
});

test('timeline click jumps, the round handle scrubs, and hovering previews the time without moving the picture', async () => {
  const state = await mountTrainingTimeline();
  await fire(timelineBar(), 'pointerdown', { clientX: 300 }); await fire(timelineBar(), 'pointerup', { clientX: 300 });
  assert.equal(state.currentTime, 30); assert.equal(composerBox(), null, 'a click is a jump, never a note');
  const handle = container.querySelector('.timeline-playhead-handle') as HTMLElement;
  assert.equal(handle !== null, true);
  const before = state.seeks.length;
  await fire(handle, 'pointerdown', { clientX: 300 });
  await fire(handle, 'pointermove', { clientX: 380 }); await fire(handle, 'pointermove', { clientX: 450 });
  await fire(handle, 'pointerup', { clientX: 450 });
  assert.deepEqual(state.seeks.slice(before), [38, 45], 'every move of the handle seeks');
  assert.equal(composerBox(), null, 'scrubbing never starts a range');
  const seeks = state.seeks.length;
  await fire(timelineBar(), 'pointermove', { clientX: 120 });
  assert.equal(container.querySelector('.timeline-hover')?.textContent, '0:12');
  assert.equal(state.seeks.length, seeks, 'hover does not seek');
  assert.equal(container.querySelector('input[aria-label="Seek video"]') !== null, true, 'the native slider stays for keyboard and screen readers');
  assert.match(container.querySelector('[data-testid="timeline-hint"]')?.textContent || '', /round handle to scrub, or drag across it to mark a range\. Press M/);
});

test('an open range adjusts by its ends and Save sends the adjusted anchor; saved notes have no handles', async () => {
  await mountTrainingTimeline({ issues: [{ ...storedSpatialIssue, purpose: 'training' }] });
  assert.equal(container.querySelectorAll('.moment-resize').length, 0, 'a saved note changes only through Edit and Save');
  await dragBar(100, 200);
  const ends = () => [...container.querySelectorAll('.moment-resize')] as HTMLElement[];
  assert.equal(ends().length, 2);
  await key(ends()[1], 'ArrowRight');
  await fire(ends()[0], 'pointerdown', { clientX: 100 }); await fire(ends()[0], 'pointermove', { clientX: 124 }); await fire(ends()[0], 'pointerup', { clientX: 124 });
  // Neither end can cross the other or leave the clip.
  await fire(ends()[1], 'pointerdown', { clientX: 201 }); await fire(ends()[1], 'pointermove', { clientX: 5000 }); await fire(ends()[1], 'pointerup', { clientX: 5000 });
  await fire(ends()[0], 'pointerdown', { clientX: 124 }); await fire(ends()[0], 'pointermove', { clientX: 5000 }); await fire(ends()[0], 'pointerup', { clientX: 5000 });
  await typeBody('Adjusted range.'); await clickButton(/^Save issue$/);
  const anchor = lastCreated().anchor as any;
  assert.deepEqual({ start: anchor.timeStartMs, end: anchor.timeEndMs }, { start: 59900, end: 60000 });
  assert.equal(anchor.type, 'media_time');
});

test('training note opens in the notes column and M marks the current frame; ordinary review is unchanged', async () => {
  const state = await mountTrainingTimeline({}, 33);
  await key(dom.window.document.body, 'm');
  assert.equal(composerBox() !== null, true, 'M opens a note');
  assert.equal(state.pauses > 0, true);
  assert.equal(composerBox()!.closest('aside') !== null, true, 'the note falls back to the notes column, never under the player');
  assert.equal(composerBox()!.closest('aside')!.querySelector('h2')!.compareDocumentPosition(composerBox()!) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING, dom.window.Node.DOCUMENT_POSITION_FOLLOWING);
  assert.equal(composerBox()!.closest('aside')!.querySelector('.result-note-list')!.compareDocumentPosition(composerBox()!) & dom.window.Node.DOCUMENT_POSITION_PRECEDING, dom.window.Node.DOCUMENT_POSITION_PRECEDING, 'above the saved notes');
  assert.equal(dom.window.document.activeElement === composerBox(), true, 'focused without a scrolling autofocus');
  assert.equal(composerBox()!.hasAttribute('autofocus'), false);
  // The four live-only fields are present, under More options.
  const more = composerBox()!.closest('.result-note')!.querySelector('details.result-note-more') as HTMLDetailsElement;
  assert.equal(more.open, false); assert.equal(more.querySelector('select[aria-label="Issue type"]') !== null, true);
  assert.match(more.textContent || '', /Feedback applies to: out\/final\.mp4/);
  await key(composerBox()!, 'm');
  await typeBody('Typed m while writing.'); await clickButton(/^Save issue$/);
  assert.equal((lastCreated().anchor as any).timeStartMs, 33000);
  assert.equal(calls.filter((call) => call.body.action === 'create_issue').length, 1);

  await mount({ trainingMode: false }); rigVideo(video(), { currentTime: 12 }); await media(video(), 'timeupdate');
  await key(dom.window.document.body, 'm');
  assert.equal(composerBox(), null, 'M is a Training shortcut only');
  assert.equal(container.querySelector('.recording-timeline'), null, 'ordinary review keeps the native slider');
  await clickButton(/Point comment at/);
  assert.equal(composerBox()!.closest('aside'), null); assert.equal(composerBox()!.closest('section') !== null, true);
  assert.equal(container.querySelector('details.result-note-more'), null);
});

test('training rail says notes and shows the time; exact position, type and screenshot progress stay reachable', async () => {
  const training = { ...storedSpatialIssue, purpose: 'training' };
  // The reply shape is the one the existing GATE test uses for the same endpoint.
  evidenceReply = { ok: true, state: 'ready', issues: [{ issueId: ISSUE_ID, anchorDigest: 'f'.repeat(64), evidence: { status: 'pending', ready: false } }] };
  await mount({ trainingMode: true, issues: [training], onTeachIssue: () => {} }); rigVideo(video()); await media(video(), 'loadedmetadata');
  await act(async () => { await Promise.resolve(); });
  const rail = container.querySelector('aside') as HTMLElement, row = rail.querySelector('li') as HTMLElement;
  const heading = rail.querySelector('h2')!.parentElement!.textContent || '', group = rail.querySelector('h3')!.textContent || '';
  assert.equal(heading, 'Your teaching notes1 note'); assert.equal(group, 'out/final.mp41 note');
  const title = row.querySelector('button') as HTMLButtonElement;
  assert.equal(title.textContent, '0:03'); assert.equal(title.title, 'Pin 00:03.000 (25%, 75%)');
  assert.match(row.textContent || '', /draft/);
  const extract = [...row.querySelectorAll('button')].find((button) => button.textContent === 'Extract training')!;
  assert.match(extract.className, /text-state-running/); assert.doesNotMatch(extract.className, /text-action-accent/);
  const more = row.querySelector('details.result-note-more') as HTMLDetailsElement;
  assert.equal(more.open, false); assert.match(more.textContent || '', /Type: visual/); assert.match(more.textContent || '', /Screenshot: capturing…/);
  assert.equal([...row.children].some((child) => child.tagName === 'P' && /Screenshot:/.test(child.textContent || '')), false, 'routine screenshot progress is not a headline');

  await mount({ trainingMode: true, issues: [] });
  assert.match(text(), /No notes yet\. Move to a moment and add feedback\./);

  await mount({ issues: [{ ...storedSpatialIssue, purpose: 'revision' }] });
  const ordinary = container.querySelector('aside') as HTMLElement;
  assert.match(ordinary.textContent || '', /1 issue/); assert.match(ordinary.textContent || '', /Pin 00:03\.000 \(25%, 75%\)/);
  assert.equal(ordinary.querySelector('details.result-note-more'), null);
});

test('a failed screenshot stays in plain sight on a training note', async () => {
  evidenceReply = { ok: true, state: 'ready', issues: [{ issueId: ISSUE_ID, anchorDigest: 'f'.repeat(64), evidence: { status: 'unavailable', ready: false, reason: 'capture_failed' } }] };
  await mount({ trainingMode: true, issues: [{ ...storedSpatialIssue, purpose: 'training' }] }); rigVideo(video()); await media(video(), 'loadedmetadata');
  await act(async () => { await Promise.resolve(); });
  const row = container.querySelector('aside li') as HTMLElement;
  assert.equal([...row.children].some((child) => child.tagName === 'P' && /Screenshot: failed/.test(child.textContent || '')), true);
  assert.doesNotMatch(row.querySelector('details.result-note-more')!.textContent || '', /Screenshot/);
});
