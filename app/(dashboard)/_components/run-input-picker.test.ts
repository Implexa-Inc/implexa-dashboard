import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { agentActionContext, getAgentDetail } from '../../../lib/agent-detail.ts';
import { render } from '../../../lib/test/render.ts';
import fixture from '../../../lib/test/fixtures/coaching-run-inputs.json' with { type: 'json' };

// Keep the resolver and serialization guards alongside rendered form tests.
//
// The 2026-08-05 regression was a silent `return` on every non-success. These
// guards exist so it cannot come back.

const src = readFileSync(new URL('./agent-actions.tsx', import.meta.url), 'utf8');

test('the picker result is routed through the tested resolver, not re-decided inline', () => {
  assert.match(src, /resolvePickerResult/, 'the component imports and uses the resolver');
  assert.match(src, /const outcome = resolvePickerResult\(result, field, selection\);/);
  assert.match(src, /bindInputValue\(previous, field, outcome\.binding\)/,
    'binding goes through the keyed helper, so a file can never be stored positionally');
  assert.doesNotMatch(src, /if \(!result\?\.ok \|\| !result\.artifactId/,
    'the old silent-drop guard must not return');
});

test('a cancel is a no-op and a failure is surfaced', () => {
  assert.match(src, /if \(outcome\.kind === 'canceled'\) \{[\s\S]*?verifySavedFileInputs\(\[field\], sessionId\);[\s\S]*?return;[\s\S]*?\}/,
    'a cancel leaves the current binding intact and restores verification of an untouched saved default');
  assert.match(src, /if \(outcome\.kind === 'failed'\) \{ setInputError\(field\.key, outcome\.message\); return; \}/,
    'a failure is recorded against the field the user was filling in');
});

test('the error is actually rendered next to its field', () => {
  assert.match(src, /\{inputErrors\[field\.key\] && \(/, 'the message renders per field');
  assert.match(src, /role="alert"/, 'and is announced, not just coloured');
  assert.match(src, /setInputError\(field\.key, null\);[\s\S]*?const sessionId = inputSessionRef\.current \|\| crypto\.randomUUID\(\);[\s\S]*?const result = await bridge\.pickRunInput\(/,
    'a fresh attempt clears the previous error before it freezes the session and starts');
});

test('a bound file shows its filename and that it is verified and keyed', () => {
  assert.match(src, /\{item\.displayName\}/, 'the filename is shown');
  assert.match(src, /verified, bound to \{field\.key\}/,
    'the bound state names the contract key, so upload order is visibly irrelevant');
  assert.match(src, /field\.cardinality === 'many' \? 'Add file' : \(artifacts\.length \|\| deferred\) \? 'Replace file' : 'Choose file'/,
    'the button reads Replace once a file is bound, never still Choose file — including a file bound from the saved setup, which arrives as a default rather than through the picker');
});

test('declared folder-capable fields expose a distinct folder snapshot choice', () => {
  assert.match(src, /async function chooseTypedInput\(field: WorkflowInputField, selection: 'file' \| 'directory' = 'file'\)/);
  assert.match(src, /selection,/,
    'the requested picker kind must cross the Desktop bridge boundary');
  assert.match(src, /acceptsDirectorySnapshot\(field\)[\s\S]*?chooseTypedInput\(field, 'directory'\)[\s\S]*?Choose folder/,
    'folder selection is gated on the explicit capability rather than ZIP acceptance or suggestive prose');
});

async function openRun(bridge: Record<string, unknown> = {}) {
  const { detail } = fixture;
  const props = agentActionContext(await getAgentDetail(detail.slug, 'synthetic', {
    fetchImpl: async () => Response.json(detail),
  }));
  const version = props.workflowVersionId;
  const r = await render('agent-actions.tsx', props, {
    bridge: { executionMachineId: async () => 'fixture-mac', pickRunInput: async () => ({ canceled: true }), ...bridge },
    backend: path => {
      if (path.startsWith('/api/v2/agent-training/agents/')) return { ok: true, home: {
        agent: { currentVersionId: version },
        successorProjection: { contractVersion: 'agent-training-successor-projection.v1', activeVersionId: version, eligiblePredecessor: null },
        managerTrainingRequirements: { contractVersion: 'manager-reference-training-readiness.v1',
          scope: 'workflow_version_quality_references', workflowVersionId: version, classified: false,
          requiredPairs: [], fulfilledPairs: [], missingPairs: [], readiness: 'not_applicable', reason: null },
      } };
      if (path.includes('/setup')) return { schema: [{ key: 'format', question: 'Format', kind: 'text', optional: false }],
        answers: {}, note: '', runInputDefaults: {} };
      if (path.endsWith('/run-admission')) return { ok: true, admitted: true };
      if (path.endsWith('/run-requests')) return { ok: true, preparing: true, preparation: { id: 'fixture-preparation' } };
      throw Error('Unexpected test call ' + path);
    },
  });
  await r.click(r.getByText('▶ Run now'));
  return r;
}

test('the Run Inputs modal and cards leave room for long contract copy', async t => {
  const r = await openRun();
  t.after(r.cleanup);
  const card = r.document.querySelector('[role="dialog"] > .w-full.max-w-2xl');
  const description = r.getByText(fixture.detail.workflow.input_contract.fields[0].description);
  const actions = r.getByText('Choose file').parentElement!;
  assert.ok(card?.contains(description));
  assert.ok(actions.contains(r.getByText('Choose folder')));
  assert.ok(actions.matches('.flex.flex-wrap'));
  assert.equal(description.nextElementSibling, actions, 'file and folder controls follow the full description');
  assert.ok(!description.parentElement!.matches('.flex:not(.flex-col),.grid'), 'no side-by-side column for controls');
});

test('removing a file clears its error and takes the value out of THIS run', () => {
  // A removal writes an override, not a mutation of the saved answer: the file
  // leaves this run and stays saved for the next one. It must still clear the
  // field's error, or a stale failure message outlives the value it described.
  assert.match(src, /setInputError\(field\.key, null\);\s*\n\s*\/\/[^\n]*\n\s*\/\/[^\n]*\n\s*if \(field\.cardinality === 'many'\) \{/,
    'a removal must not leave a stale failure message behind');
  assert.doesNotMatch(src, /setInputDefaults\(\(previous\) => \{[\s\S]{0,200}?delete next\[field\.key\]/,
    'removing a file for one run must never delete what Setup saved');
});

test('required typed inputs still gate the Run button', async t => {
  assert.match(src, /if \([\s\S]*?blankRequired\.length \|\| missingRequiredForRun\(\)\.length[\s\S]*?\|\| Object\.keys\(preparingInputRef\.current\)\.length\) return;/,
    'the synchronous submit boundary must refuse while a folder snapshot is still being prepared');
  let finish!: (canceled?: boolean) => void;
  let picks = 0;
  const starts: unknown[] = [];
  const r = await openRun({
    pickDeferredRunInput: ({ inputSessionId }: { inputSessionId: string }) => new Promise(resolve => {
      picks++;
      finish = canceled => resolve(canceled ? { ok: false, canceled: true }
        : { ...fixture.selection, inputSessionId, requiredMachineId: 'fixture-mac' });
    }),
    startRunInputPreparation: async (value: unknown) => { starts.push(value); return { ok: true }; },
  });
  t.after(r.cleanup);
  const run = r.getByText('Save & run') as HTMLButtonElement;
  const answer = r.document.querySelector<HTMLInputElement>('[role=dialog] input[type=text]')!;
  const setAnswer = (value: string) => r.act(() => {
    Object.getOwnPropertyDescriptor(r.window.HTMLInputElement.prototype, 'value')!.set!.call(answer, value);
    answer.dispatchEvent(new r.window.Event('input', { bubbles: true }));
  });
  await setAnswer('Summary');
  assert.ok(run.disabled, 'the required file is missing');
  await setAnswer('');
  await r.click(r.getByText('Choose file'));
  await r.act(() => finish());
  assert.ok(run.disabled, 'the setup answer is missing');
  await setAnswer('Summary');
  assert.equal(run.disabled, false, 'a retained file is enough before hashing');
  const replace = r.getByText('Replace file') as HTMLButtonElement;
  await r.act(() => { replace.click(); replace.click(); run.click(); });
  assert.equal(picks, 2, 'only one replacement picker opens even before React disables the buttons');
  assert.ok(!r.calls.backend.some(c => c.path.endsWith('/run-requests') || c.path.endsWith('/run-admission')),
    'a same-tick Run click cannot queue the previous selection');
  assert.ok(run.disabled && replace.disabled && r.getByText('Choose folder').matches(':disabled'));
  await r.act(() => finish(true));
  assert.equal(run.disabled, false);
  assert.equal(starts.length, 0);
  await r.click(run);
  const writes = r.calls.backend.filter(c => c.path.endsWith('/run-requests'));
  assert.equal(writes.length, 1);
  const { body } = writes[0].init as { body: { workflowVersionId: string; inputContractDigest: string } };
  assert.equal(body.workflowVersionId, fixture.detail.workflow.workflow_version_id);
  assert.equal(body.inputContractDigest, fixture.detail.workflow.input_contract_digest);
  assert.deepEqual(JSON.parse(JSON.stringify(starts)), [{ preparationId: 'fixture-preparation', selectionIds: [fixture.selection.selectionId] }]);
});

test('only digest identity crosses the wire — never a local path', () => {
  assert.match(src, /inputBindings: serializeArtifactBindings\(opts\?\.inputBindingsOverride \?\? inputBindings\)/,
    'the run-create payload is the stripped serialization, not raw component state');
  assert.match(src, /deferredInputManifest:[\s\S]*selectionId: value\.selectionId[\s\S]*sizeBytes: value\.sizeBytes/,
    'a selected large file crosses only as opaque identity and bounded metadata before hashing');
  assert.doesNotMatch(src, /deferredInputManifest:[\s\S]{0,400}(?:path|sha256):/,
    'the deferred manifest cannot carry a local path or invent a digest before reading bytes');
});

test('background selection is fail-closed to cardinality one', () => {
  assert.match(src, /selection === 'file' && field\.key !== 'project_bundle' && field\.cardinality === 'one' && bridge\.pickDeferredRunInput/,
    'v1 must not turn a many-file contract into a replacing scalar selection');
  assert.match(src, /field\.cardinality === 'many' \? 'Add file'/,
    'many-file fields retain the existing append/register picker');
});
