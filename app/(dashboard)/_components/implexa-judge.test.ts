import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render } from '../../../lib/test/render.ts';

const dir = join(process.cwd(), 'app', '(dashboard)', '_components');
const policy = readFileSync(join(dir, 'implexa-judge-policy.tsx'), 'utf8');
const card = readFileSync(join(dir, 'run-judgment-card.tsx'), 'utf8');
const activation = readFileSync(join(dir, 'activation-card.tsx'), 'utf8');
const workflow = readFileSync(join(process.cwd(), 'app', '(dashboard)', 'workflows', '[slug]', 'page.tsx'), 'utf8');
const runPage = readFileSync(join(process.cwd(), 'app', '(dashboard)', 'runs', '[id]', 'page.tsx'), 'utf8');

// Real implexa-judge.service getPolicy/setPolicy results over an in-memory
// policy row, a missing row and a synthetic read failure. No account or network.
import policies from '../../../test-fixtures/generated/judge-policy.json' with { type: 'json' };

test('activation and Setup offer one repair preference for all versions', () => {
  assert.match(activation, /<ImplexaJudgePolicy slug=\{checklist\.slug\} compact/);
  assert.doesNotMatch(activation, /!setupSurface && !checklist\.creativeReviewRequired/);
  assert.match(workflow, /<ImplexaJudgePolicy slug=\{workflow\.slug\}\/>/);
  assert.doesNotMatch(policy, /role="switch"|save\('off'\)/);
});

for (const preference of ['absent', 'observe', 'every_run', 'off'] as const) {
  test('automatic review and independent repair consent with ' + preference, async t => {
    const writes: string[] = [];
    const r = await render('implexa-judge-policy.tsx', { slug: 'test' }, {
      exportName: 'ImplexaJudgePolicy',
      backend(path, init) {
        assert.equal(path, '/api/v2/agents/test/judge-policy');
        const request = init as {method?:string; body?:{mode:string}};
        if (request.method !== 'POST') return policies[preference];
        const mode = request.body!.mode;
        writes.push(mode);
        return mode === 'observe' ? policies.save_observe : policies.save_every_run;
      },
    });
    t.after(r.cleanup);
    assert.equal(r.document.querySelector('[role=switch]'), null);
    assert.equal(r.calls.backend.length, 1);
    assert.equal(writes.length, 0);
    const checkbox = () => r.document.querySelector<HTMLInputElement>('input[type=checkbox]');
    if (preference === 'off') {
      assert.equal(checkbox(), null);
      await r.click(r.getByText('Turn on automatic review'));
      assert.deepEqual(writes, ['observe']);
    }
    assert.equal(r.queryByText('Turn on automatic review'), null);
    assert.match(r.text(), /automatically reviews finished work/);
    assert.equal(checkbox()?.checked, preference === 'every_run');
    await r.click(checkbox()!);
    assert.equal(checkbox()?.checked, preference !== 'every_run');
    assert.deepEqual(writes, preference === 'off' ? ['observe', 'every_run']
      : preference === 'every_run' ? ['observe'] : ['every_run']);
    assert.equal(r.calls.refresh, writes.length);
  });
}

test('failed policy read and ambiguous write require readback before another change', async t => {
  const replies = [policies.unavailable, policies.observe, policies.unavailable, policies.every_run];
  const r = await render('implexa-judge-policy.tsx', { slug: 'test' }, {
    exportName: 'ImplexaJudgePolicy', backend: () => replies.shift(),
  });
  t.after(r.cleanup);
  for (const checked of [false, true]) {
    assert.match(r.text(), /Couldn’t confirm your review and repair settings/);
    assert.equal(r.document.querySelector('input'), null);
    await r.click(r.getByText('Check again'));
    const repair = r.document.querySelector<HTMLInputElement>('input[type=checkbox]')!;
    assert.equal(repair.checked, checked);
    if (!checked) await r.click(repair);
  }
  assert.equal(r.calls.backend.filter(call => (call.init as {method?:string}).method === 'POST').length, 1);
});

test('Judge copy discloses cross-engine preference, fresh fallback, and subscription use', () => {
  assert.match(policy, /Claude reviews Codex, or Codex reviews Claude/);
  assert.match(policy, /new session on the same engine/);
  assert.match(policy, /use your own subscriptions/);
});

test('AI judgment is visibly separate from evidence-based verification', () => {
  assert.match(card, /AI review/);
  // "Verified complete" was the badge's OLD label (2026-07-21 rename to
  // "Delivered" — plain "Verified" read as "Judge approved this" when in fact
  // Judge and the delivery badge are different axes; a run showed "Verified"
  // at the same time Judge's own verdict was `uncertain`). This card's own
  // disclaimer must reference the CURRENT badge wording, or the page ends up
  // pointing at a phrase that no longer exists anywhere on it.
  assert.match(card, /separate from the evidence-based “Delivered” badge/);
  assert.doesNotMatch(card, /Verified complete/);
});

test('Judge activation discloses bounded automatic repair and human escalation', () => {
  // The disclosure MOVED (2026-07-19) from the always-on description into the
  // auto-repair opt-in, because that is the only mode it is true in. The
  // requirement is unchanged: bounded passes + what escalates to a human must be
  // stated where the user makes the choice.
  assert.match(policy, /up to two repair passes/);
  assert.match(policy, /Missing inputs, new permissions, approvals, and consequential actions/);
  assert.match(policy, /come back to you/);
  assert.match(card, /Automatic repair stopped after/);
  assert.match(card, /Human action required/);
});

test('the run page reads the judgment-origin request rather than guessing repair progress', () => {
  assert.match(runPage, /\.eq\('judge_origin_judgment_id', judgment\.id\)/);
  assert.match(runPage, /<RunJudgmentPending phase="repair"/);
  assert.match(runPage, /repairRequest=\{repairRequest\}/);
});

// ── the agent-header Judge badge ─────────────────────────────────────────────

const slugPage = readFileSync(join(process.cwd(), 'app', '(dashboard)', 'workflows', '[slug]', 'page.tsx'), 'utf8');

test('the header discloses explicit opt-out and repair permissions, never a guessed setting', () => {
  assert.match(slugPage, /!judgeUnavailable && judgePolicy === 'off'/);
  assert.match(slugPage, /!judgeUnavailable && judgePolicy === 'every_run'/);
  assert.match(slugPage, /Automatic repairs allowed/);
  assert.match(slugPage, /Review and repair settings are unavailable/);
  const detailLib = readFileSync(join(process.cwd(), 'lib', 'agent-detail.ts'), 'utf8');
  assert.match(slugPage, /const judgePolicy = detail!\.judgePolicy/,
    'the badge reads the envelope policy, not its own table read');
  assert.match(detailLib, /judgePolicy: asStr\(body\.judgePolicy\)/,
    'the mapper degrades a missing/invalid policy to null, never to a fake mode');
});

// ── Pause must describe something that can actually happen ───────────────────

test('Pause is gated on the SHARED predicate, wired at both sites', () => {
  // The rule itself now lives in lib/schedule-trigger (behaviourally tested there,
  // including the watch/until regression). Here we only pin that this page uses it
  // — and uses it in BOTH places, since the fallback page renders Pause too.
  assert.match(slugPage, /import \{ isPausableRoutine \} from '@\/lib\/schedule-trigger';/);
  assert.equal((slugPage.match(/&& isPausableRoutine\(r\)\)/g) || []).length, 2,
    'the catalog page and the schedule-only fallback must gate identically');
  assert.doesNotMatch(slugPage, /r\.cron_expression \|\| r\.fire_at/,
    'requiring a clock hid Pause for watch/until routines, which carry cron_expression = null');
});
