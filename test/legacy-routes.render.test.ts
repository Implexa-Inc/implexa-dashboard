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
import { anchors } from './support/dom.mjs';

const React = (await import('react')).default;
const { renderToStaticMarkup } = await import('react-dom/server');

type PageFn = (props: { searchParams?: Record<string, string | string[] | undefined> }) => unknown;
const reviewPage = ((await import('@/app/(dashboard)/review/page.tsx')) as { default: PageFn }).default;
const inboxPage  = ((await import('@/app/(dashboard)/inbox/page.tsx')) as { default: PageFn }).default;
const agentsPage = ((await import('@/app/(dashboard)/agents/page.tsx')) as { default: PageFn }).default;
const unusedAgentsPageReads:Record<string,string>={
  '../_components/installed-agents': 'export default function InstalledAgents(){};export function InstalledAgentCount(){};export function loadInstalledRoster(){throw Error("Running alias must not read the roster");}',
  '@/lib/agent-marketplace-samples-server': 'export function getMarketplaceSamples(){};export function getApprovedMarketplaceListings(){};',
  '@/lib/agent-discovery': 'export function listAgentDiscovery(){};',
};
const workPageReads:Record<string,string>={
  '@/lib/agents-home':'export async function getMyAgents(){return {status:"ready",active:[],needsActivation:[]};}',
  '@/lib/workflow-catalog':'export async function readMyWorkflows(){return {status:"ready",workflows:[]};} export async function listDismissedWorkflows(){return [];}',
  '@/lib/outcome-production-load':'export async function listOutcomeProductions(){return {status:"absent"};}',
  '@/lib/needs-you':'export async function loadNeedsYou(){}',
  '@/lib/review':'export function getReviewQueue(){} export function reviewQueueWarning(){} export function versionSummary(){} export function unresolvedIssueLabel(){}',
  '../_components/coach-ownership':'export default function CoachOwnership(){}',
};
registerHooks({resolve(specifier,context,next){
  const source=context.parentURL?.endsWith('/workflows/page.tsx')?unusedAgentsPageReads[specifier]
    :context.parentURL?.endsWith('/work/page.tsx')?workPageReads[specifier]:undefined;
  return source?{url:`data:text/javascript,${encodeURIComponent(source)}`,shortCircuit:true}:next(specifier,context);
}});
const {default:workflowsPage}=await import('@/app/(dashboard)/workflows/page.tsx');
const {default:settingsPage}=await import('@/app/(dashboard)/settings/page.tsx');
const {default:enginesPage}=await import('@/app/(dashboard)/settings/engines/page.tsx');
const {default:workPage}=await import('@/app/(dashboard)/work/page.tsx');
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

test('/review resolves into the unreviewed Delivered list of Work', () => {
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
  const html=renderToStaticMarkup(await settingsPage());
  assert.match(html,/manage expert recommendations on your Mac/);
  const links=anchors(html).map(link=>link.href);
  assert.deepEqual(links,[
   '/settings/account','/settings/billing','/settings/team','/settings/engines','/settings/local-vault',
   '/settings/connections','/settings/api-keys','/settings/run-environment','/settings/updates','/settings/data',
  ]);
 }finally{account.__reset();}
});
test('AI engines keeps the recommendations panel when the account report cannot be read',async()=>{
 account.__setSession({id:'test-owner'});
 account.__setError('user_execution_engines',new Error('read failed'));
 try {
  const page=await enginesPage();
  const client=React.Children.toArray(page.props.children.props.children).find(child=>
    React.isValidElement(child)&&Object.hasOwn(child.props,'reports'));
  assert.ok(React.isValidElement<{reports:unknown}>(client));
  assert.equal(client.props.reports,null);
  const html=renderToStaticMarkup(page);
  assert.match(html,/Expert recommendations/);
  assert.doesNotMatch(html,/Not fully connected|Setup needed|Manage on this Mac/);
 }finally{account.__reset();}
});
test('the real Work entry preserves overview, full-list and exact old result addresses',async()=>{
 account.__setSession({id:'test-owner'});
 account.__setRow('users',{id:'test-owner',organization_id:'test-org'});
 try {
  function getView(node: unknown):string|undefined {
   if(Array.isArray(node))return node.map(getView).find(Boolean);
   if(!React.isValidElement<{view?:string;children?:unknown}>(node))return;
   return node.props.view??getView(node.props.children);
  }
  for(const [input,view] of [[undefined,'activity'],['activity','activity'],['review','review'],['needs','needs'],['running','running'],['delivered','delivered']] as const){
   assert.equal(getView(await workPage({searchParams:{view:input}})),view);
  }
  const id='aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa';
  await assert.rejects(workPage({searchParams:{view:'delivered',run:id}}),{digest:`NEXT_REDIRECT;replace;/runs/${id};307;`});
  await assert.rejects(workPage({searchParams:{view:'agents'}}),{digest:'NEXT_REDIRECT;replace;/workflows?tab=manage;307;'});
 }finally{account.__reset();}
});
