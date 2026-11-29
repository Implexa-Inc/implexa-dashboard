// node --test test/legacy-routes.render.test.ts
//
// The compatibility half of the navigation change, exercised by RUNNING the
// real route components rather than reading the redirect table.
//
// Removing Home and Review from navigation is only safe if every URL that used
// to point at them still resolves. The riskiest of those is not a nav click at
// all: result notification emails and desktop notifications address
// `/inbox?run=<id>`, and a redirect that drops `run` lands the reader on a list
// instead of the result they were told about.

import { test } from 'node:test';
import { registerHooks } from 'node:module';
import assert from 'node:assert/strict';
import './support/tsx-register.mjs';
import { anchors, navByLabel, textOf } from './support/dom.mjs';

const React = (await import('react')).default;
const { renderToStaticMarkup } = await import('react-dom/server');

type PageFn = (props: { searchParams?: Record<string, string | string[] | undefined> }) => unknown;
const reviewPage = ((await import('@/app/(dashboard)/review/page.tsx')) as { default: PageFn }).default;
const inboxPage  = ((await import('@/app/(dashboard)/inbox/page.tsx')) as { default: PageFn }).default;
const agentsPage = ((await import('@/app/(dashboard)/agents/page.tsx')) as { default: PageFn }).default;
const tabsMod    = await import('@/app/(dashboard)/work/_components/work-filter-tabs.tsx') as unknown as { default: (p: unknown) => unknown };
const unusedAgentsPageReads:Record<string,string>={
  '../_components/installed-agents': 'export default function InstalledAgents(){};export function InstalledAgentCount(){};export function loadInstalledRoster(){throw Error("Running alias must not read the roster");}',
  '@/lib/agent-marketplace-samples-server': 'export function getMarketplaceSamples(){};export function getApprovedMarketplaceListings(){};',
  '@/lib/agent-discovery': 'export function listAgentDiscovery(){};',
};
registerHooks({resolve(specifier,context,next){
  const source=context.parentURL?.endsWith('/workflows/page.tsx')&&unusedAgentsPageReads[specifier];
  return source?{url:`data:text/javascript,${encodeURIComponent(source)}`,shortCircuit:true}:next(specifier,context);
}});
const {default:workflowsPage}=await import('@/app/(dashboard)/workflows/page.tsx');
const {default:settingsPage}=await import('@/app/(dashboard)/settings/page.tsx');
const account=await import('./support/stubs/supabase-server.ts');

/**
 * Run a redirect page and return where it sent the user.
 *
 * Next signals a redirect by throwing an error carrying a `digest`; the stub in
 * test/support reproduces that contract, so a page that silently rendered
 * instead of redirecting fails here rather than passing quietly.
 */
function redirectTargetOf(page: PageFn, searchParams?: Record<string, string | string[] | undefined>): string {
  try {
    page({ searchParams });
  } catch (err) {
    const digest = (err as { digest?: string }).digest ?? '';
    const parts = digest.split(';');
    if (parts[0] === 'NEXT_REDIRECT') return parts[2];
    throw err;
  }
  throw new Error('the page returned instead of redirecting');
}

test('/review resolves into the Ready-for-review filter of Work', () => {
  assert.equal(redirectTargetOf(reviewPage), '/work?view=review');
});

test('/inbox resolves into the Delivered filter of Work', () => {
  assert.equal(redirectTargetOf(inboxPage), '/work?view=delivered');
});

test('a result deep link keeps its ?run= across the redirect', () => {
  // /inbox?run=<id> is what a result notification links to. Losing `run` here
  // is a silent regression: the page still renders, just not the thing the
  // reader clicked.
  assert.equal(
    redirectTargetOf(inboxPage, { run: 'run_9f2a1c' }),
    '/work?run=run_9f2a1c&view=delivered',
  );
});

test('an incoming ?view= cannot override the destination the legacy route means', () => {
  assert.equal(redirectTargetOf(inboxPage, { view: 'review' }), '/work?view=delivered');
  assert.equal(redirectTargetOf(reviewPage, { view: 'delivered' }), '/work?view=review');
});

test('/agents is a live forward alias for the Agents page', () => {
  assert.equal(redirectTargetOf(agentsPage), '/workflows');
  assert.equal(redirectTargetOf(agentsPage, { category: 'research' }), '/workflows?category=research');
});

test('the Agents Running bookmark opens Work’s Running filter',async()=>{
 account.__setSession({id:'test-owner'});
 account.__setRow('users',{id:'test-owner',organization_id:'test-org'});
 try {
  await assert.rejects(workflowsPage({searchParams:{tab:'running'}}),{
   digest:'NEXT_REDIRECT;replace;/work?view=running;307;',
  });
 }finally{account.__reset();}
});

test('Settings keeps every account, connection, computer, and privacy destination reachable',async()=>{
 account.__setSession({id:'test-owner'});
 account.__setRow('users',{id:'test-owner',organization_id:'test-org',email:'fixture@example.test'});
 account.__setRow('organizations',{name:'Test workspace',plan:'free'});
 try {
  const links=anchors(renderToStaticMarkup(await settingsPage())).map(link=>link.href);
  assert.deepEqual(links,[
   '/settings/account','/settings/billing','/settings/team','/settings/engines','/settings/local-vault',
   '/settings/connections','/settings/api-keys','/settings/run-environment','/settings/updates','/settings/data',
  ]);
 }finally{account.__reset();}
});

function renderTabs(current: string, review?: {count:number;complete:boolean}) {
  return renderToStaticMarkup(React.createElement(tabsMod.default as never, { current, counts:{review} }));
}

test('Work exposes its five filters as real, linkable URLs', () => {
  const html = renderTabs('activity');
  const nav = navByLabel(html, 'Work filters');
  assert.ok(nav, 'the filters must be a labelled navigation region');
  const links = anchors(nav.inner);
  assert.deepEqual(links.map((a) => a.href), ['/work', '/work?view=needs', '/work?view=review', '/work?view=running', '/work?view=delivered']);
  assert.deepEqual(links.map((a) => a.label), ['Active', 'Needs you', 'Ready for review', 'Running', 'Delivered']);
});

test('the selected filter is announced, and only one is', () => {
  for (const [current, label] of [['activity','Active'],['needs', 'Needs you'], ['review', 'Ready for review'], ['running','Running'],['delivered', 'Delivered']] as const) {
    const current_ = anchors(renderTabs(current)).filter((a) => a.attrs['aria-current'] === 'page');
    assert.equal(current_.length, 1);
    assert.equal(current_[0].label, label);
  }
});

test('the review filter distinguishes a known count, a partial count, and an unavailable count', () => {
  assert.match(renderTabs('needs',{count:3,complete:true}),/aria-label="3 items"/);
  assert.match(renderTabs('needs',{count:3,complete:false}),/aria-label="At least 3 items"/);
  assert.match(renderTabs('needs',{count:0,complete:false}),/aria-label="Count unavailable"/);
  assert.doesNotMatch(textOf(renderTabs('needs')),/\d/,'an unread count renders no number');
});
