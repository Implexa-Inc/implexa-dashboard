// node --test test/shell-navigation.render.test.ts
//
// RENDERED tests for the dashboard shell — the real components, rendered to the
// real server markup, inspected as HTML.
//
// The same navigation actually renders at each viewport. Assertions exercise
// its destinations, account options and keyboard contract.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './support/tsx-register.mjs';
import { anchors, navByLabel, findElements, textOf } from './support/dom.mjs';

const React      = (await import('react')).default;
const { renderToStaticMarkup } = await import('react-dom/server');
const routerStub = await import('./support/stubs/next-navigation.ts') as unknown as { __setPathname(p: string): void };
const sidebarMod = await import('@/app/(dashboard)/_components/sidebar.tsx') as unknown as {
  default: (p: unknown) => unknown;
};
const skipLinkMod = await import('@/app/(dashboard)/_components/skip-link.tsx') as unknown as { default: () => unknown };
const { PRIMARY_NAV } = await import('@/lib/navigation.ts');

const USER = {
  displayName: 'Ada', email: 'ada@example.com', plan: 'free', canTrain: true,
  isFoundingCreator: false, setupStatus: 'active' as const, lastSeenAt: null, isAdmin: false,
};

/** Render one shell surface at a given pathname. */
function renderShell(pathname: string, props: Record<string, unknown> = {}) {
  routerStub.__setPathname(pathname);
  return renderToStaticMarkup(React.createElement(sidebarMod.default as never, { user: USER, ...props }));
}

// ── Desktop ──────────────────────────────────────────────────────────────────

test('desktop: primary navigation renders exactly Agents, Work, Coach', () => {
  const html = renderShell('/work');
  const primary = navByLabel(html, 'Primary');
  assert.ok(primary, 'the top bar must expose a <nav aria-label="Primary">');

  const items = findElements(primary.inner, 'ul')[0];
  const links = anchors(items.outer);
  assert.deepEqual(links.map((a) => a.label), ['Agents', 'Work', 'Coach']);
  assert.deepEqual(links.map((a) => a.href), ['/workflows', '/work', '/training']);
});

test('desktop: Settings is secondary, not a fourth primary domain', () => {
  const html = renderShell('/work');
  const all = anchors(html);
  const settings = all.find((a) => a.label === 'Settings');
  assert.ok(settings, 'Settings must still be reachable');
  assert.equal(settings.href, '/settings');

  // It sits under the Account group, i.e. after the three primary items.
  const labels = all.map((a) => a.label);
  assert.ok(labels.indexOf('Settings') > labels.indexOf('Coach'));
});

test('desktop: Home and Review are gone from the shell entirely', () => {
  const html = renderShell('/work');
  const links = anchors(html);
  for (const banned of ['Home', 'Review', 'Results', 'Marketplace', 'Discover']) {
    assert.ok(!links.some((a) => a.label === banned), `"${banned}" must not render as a navigation link`);
  }
  for (const banned of ['/overview', '/review', '/inbox']) {
    assert.ok(!links.some((a) => a.href === banned), `${banned} must not be linked from the shell`);
  }
});

test('desktop: the logo resolves to the state-aware landing, never to Home', () => {
  const html = renderShell('/training');
  const logo = anchors(html).find((a) => a.attrs['aria-label'] === 'Tukido');
  assert.ok(logo, 'the brand link must exist');
  assert.equal(logo.href, '/start');
});

test('desktop: "Switch account" is gone (it submitted the same sign-out form)', () => {
  const html = renderShell('/work');
  assert.ok(!textOf(html).includes('Switch account'));
  assert.ok(textOf(html).includes('Sign out'), 'signing out must still be possible');
});

// ── Selected state ───────────────────────────────────────────────────────────

test('the selected domain is ANNOUNCED with aria-current, not only tinted', () => {
  // DESIGN.md §13.1 forbids carrying meaning in colour alone. A background tint
  // is invisible to a screen reader and to Windows high-contrast mode.
  for (const [pathname, expected] of [
    ['/work', 'Work'],
    ['/workflows', 'Agents'],
    ['/training', 'Coach'],
    ['/settings', 'Settings'],
  ] as const) {
    const html = renderShell(pathname);
    const current = anchors(html).filter((a) => a.attrs['aria-current'] === 'page');
    assert.equal(current.length, 1, `${pathname}: exactly one item may be current`);
    assert.equal(current[0].label, expected);
  }
});

test('a deep link still marks its owning domain as current', () => {
  // Inside a Review Room, the shell must say "you are in Work" — not "nowhere".
  for (const [pathname, expected] of [
    ['/create', 'Agents'],
    ['/browse', 'Agents'],
    ['/workflows/daily-brief/activate', 'Agents'],
    ['/work/start', 'Work'],
    ['/review/run-abc123', 'Work'],
    ['/review/recordings/example', 'Work'],
    ['/inbox', 'Work'],
    ['/runs/9f2a', 'Work'],
    ['/runs/productions/example', 'Work'],
    ['/overview', 'Work'],
    ['/workflows/daily-brief', 'Agents'],
    ['/training/daily-brief/review/run-abc123', 'Coach'],
    ['/training/daily-brief/annotate/recordings/example', 'Coach'],
    ['/settings/billing', 'Settings'],
  ] as const) {
    const current = anchors(renderShell(pathname)).filter((a) => a.attrs['aria-current'] === 'page');
    assert.equal(current.length, 1, `${pathname}: expected exactly one current item`);
    assert.equal(current[0].label, expected, `${pathname} should light up ${expected}`);
  }
});

test('/workflows does not also light up Work (the /work prefix trap)', () => {
  const current = anchors(renderShell('/workflows')).filter((a) => a.attrs['aria-current'] === 'page');
  assert.deepEqual(current.map((a) => a.label), ['Agents']);
});

// ── Keyboard ─────────────────────────────────────────────────────────────────

test('keyboard: every destination is a real anchor left in the tab order', () => {
  const html = renderShell('/work');
  const primary = navByLabel(html, 'Primary');
  for (const a of anchors(primary.inner)) {
    assert.ok(a.href, 'a navigation item without href is not focusable');
    assert.ok(!('tabindex' in a.attrs), `${a.label} must not override the natural tab order`);
    assert.ok(!('disabled' in a.attrs), `${a.label} must not be disabled`);
  }
});

test('keyboard: every shell control renders a visible focus ring', () => {
  // focus-visible (not :focus) so a mouse click leaves no ring behind, and
  // ring-offset against the header background so it stays visible on the
  // selected row too.
  const html = renderShell('/work');
  const focusable = [...anchors(html), ...findElements(html, 'button').map((b) => ({ label: textOf(b.inner), attrs: b.attrs }))];
  for (const el of focusable) {
    const cls = el.attrs.class ?? '';
    assert.match(cls, /focus-visible:ring-2/, `"${el.label}" has no visible focus ring`);
    assert.match(cls, /focus-visible:ring-offset-/, `"${el.label}" focus ring has no offset`);
  }
});

test('keyboard: the skip link targets a focusable main region', () => {
  const html = renderToStaticMarkup(React.createElement(skipLinkMod.default as never));
  const [link] = anchors(html);
  assert.equal(link.href, '#main-content');
  assert.equal(link.label, 'Skip to main content');
  // Hidden until focused — it must not occupy visual space for sighted users.
  assert.match(link.attrs.class ?? '', /\bsr-only\b/);
  assert.match(link.attrs.class ?? '', /focus:not-sr-only/);
});

test('a single responsive top bar renders every reachable product domain', () => {
  const html = renderShell('/review/run-1');
  assert.equal(findElements(html, 'header').length, 1);
  assert.equal(findElements(html, 'aside').length, 0);
  const primary = navByLabel(html, 'Primary');
  assert.match(primary.attrs.class ?? '', /app-topbar-nav/);
  assert.deepEqual(anchors(primary.inner).map(a => a.href), PRIMARY_NAV.map(item => item.href));
  assert.deepEqual(anchors(html).filter(a => a.attrs['aria-current'] === 'page').map(a => a.label), ['Work']);
});

test('Admin and connection setup are reachable through the account menu', () => {
  const html = renderShell('/work', {user:{...USER,isAdmin:true,setupStatus:'never'}});
  const account = findElements(html, 'details').find(entry=>entry.attrs.class==='app-account-menu');
  assert.ok(account);
  assert.equal(anchors(account.inner).find(a=>a.label==='Admin')?.href,'/admin');
  assert.equal(anchors(account.inner).find(a=>a.label==='Connect your app')?.href,'/install');
});

// ── Badge ────────────────────────────────────────────────────────────────────

test('the Work badge waits for an authenticated background read (hydration-safe)', () => {
  const html = renderShell('/workflows');
  const work = anchors(html).find((a) => a.href === '/work');
  assert.ok(work);
  assert.equal(work.label, 'Work', 'server markup does not invent a count before the read');
});

test('marketplace discovery keeps the same top-level domains', () => {
  const html=renderShell('/browse');
  const primary=navByLabel(html,'Primary');
  assert.deepEqual(anchors(primary.inner).map(a=>a.label),['Agents','Work','Coach']);
  assert.deepEqual(anchors(primary.inner).filter(a=>a.attrs['aria-current']==='page').map(a=>a.label),['Agents']);
});
