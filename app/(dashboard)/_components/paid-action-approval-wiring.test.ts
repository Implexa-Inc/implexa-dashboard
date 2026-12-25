import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { classifyHeldApprovalSurface, parsePaidActionApprovalRead } from '../../../lib/paid-action-approval.ts';
import snapshot from '../../../lib/test/fixtures/work-run-page.json' with { type: 'json' };

const root = process.cwd();
const page = readFileSync(join(root, 'app/(dashboard)/runs/[id]/page.tsx'), 'utf8');
const inbox = readFileSync(join(root, 'app/(dashboard)/inbox/inbox-list.tsx'), 'utf8');
const review = readFileSync(join(root, 'app/(dashboard)/_components/review-room.tsx'), 'utf8');
const generic = readFileSync(join(root, 'app/(dashboard)/_components/run-actions.tsx'), 'utf8');

test('run detail reads the authenticated backend summary and never renders generic RunActions for a paid hold', () => {
  assert.match(page, /const detail = await callBackend\(`\/api\/v2\/runs\/\$\{encodeURIComponent\(r\.id\)\}`, \{ jwt: session\.access_token \}\)/);
  assert.match(page, /parsePaidActionApprovalRead\(detail, r\.id\)/);
  assert.match(page, /\{heldApprovalSurface === 'paid_action' && \(\s*<div[^>]*>\s*<PaidActionApproval/);
  const decision = page.slice(page.indexOf('const heldRunDecision'), page.indexOf('const heldRunControls')).replace(/\s+/g, ' ');
  const unavailable = "{(heldApprovalSurface === 'unavailable' || heldApprovalSurface === 'generic' && effectiveHoldKind === 'approval_before_action' && stagePreview.state === 'unavailable') && (";
  assert.ok(decision.includes(unavailable), 'both unreadable projections must show the alert');
  assert.match(decision.split(unavailable)[1], /^\s*<div[^>]*role="alert">.*?Approval details unavailable.*?href=\{`\/runs\/\$\{encodeURIComponent\(r\.id\)\}`\}[^>]*>Reload approval details/);
  assert.equal(page.match(/<RunActions\s/g)?.length, 1, 'only one generic action surface');
  const ordinary = "{heldApprovalSurface === 'generic' && (effectiveHoldKind !== 'approval_before_action' || stagePreview.state === 'not_applicable') && !playbookCheckpoint && (";
  assert.ok(decision.includes(ordinary), 'exclude paid approvals, stage previews and playbook checkpoints');
  assert.match(decision.split(ordinary)[1], /^\s*<div[^>]*>\s*\{playbookCheckpointFollowUp \? .*?: <RunActions runId=\{r\.id\}/);
  assert.match(page, /nonPaidApprovalVerified=\{paidActionApproval\.state === 'not_applicable'\}/,
    'ordinary owner approvals must be released only by the authenticated null paid-action projection');
});

test('the authenticated run detail selects the exact paid hold and fails closed on an unreadable or mismatched read', () => {
  // Same GET /runs/:id captures as the run page rendering tests.
  const { row, paid, detail } = snapshot;
  const surface = (response: unknown, id = row.id) => classifyHeldApprovalSurface({
    held: true, pending: true, holdKind: 'approval_before_action',
    paidActionApproval: parsePaidActionApprovalRead(response, id),
  });
  assert.equal(surface(paid), 'paid_action');
  assert.equal(surface(detail), 'generic');
  assert.equal(surface(undefined), 'unavailable');
  assert.equal(surface(paid, row.user_id), 'unavailable');
});

test('inbox and Review Room route approval holds to exact run detail instead of guessing paid versus ordinary', () => {
  const reviewLink = inbox.slice(inbox.indexOf("if (light === 'amber')"), inbox.indexOf('// green ='));
  assert.match(reviewLink, /<Link\s+href=\{runHref\(it\.id\)\}[\s\S]*?Review\s*<\/Link>/);
  assert.ok(inbox.includes('`/runs/${encodeURIComponent(id)}`'));
  assert.doesNotMatch(inbox, /<RunActions|<RunContinueBox|<PaidActionApproval/);
  assert.match(review, /showApproveNextAction[\s\S]*?href=\{`\/runs\/\$\{runId\}`\}[\s\S]*?Approve next action/);
  assert.match(generic, /holdKind === 'approval_before_action'[\s\S]*?Review exact paid batch/,
    'even a future accidental generic caller must fail closed to exact review');
  assert.match(generic, /holdKind === 'approval_before_action' && !nonPaidApprovalVerified/,
    'the generic continuation must require explicit non-paid authority');
  assert.match(generic, /Approve cut plan/,
    'a verified cut-plan checkpoint must present the concrete approval action');
  assert.match(generic, /const cutPlanApproval = nonPaidApprovalVerified[\s\S]*?stepsState\?\.some\(\(step\) => \/\\bcut\[- \]plan\\b\/i\.test\(step\.label \|\| ''\)\)/,
    'a recorded review step remains the approval subject after its heartbeat marks the step done');
  assert.match(generic, /primaryAction === 'answer'[\s\S]*?: cutPlanApproval[\s\S]*?\? 'Approve cut plan'/,
    'the exact cut-plan label outranks the generic continuation action');
});
