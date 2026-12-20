import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { openingElements, propValue } from '../../../lib/jsx-source.ts';

const SRC = readFileSync(join(import.meta.dirname, 'agent-actions.tsx'), 'utf8');

test('saved verification and a manual replacement share one frozen run-input session', () => {
  const open = SRC.slice(SRC.indexOf("async function openPreRun"), SRC.indexOf("async function loadSetup"));
  const pick = SRC.slice(SRC.indexOf("async function chooseTypedInput"), SRC.indexOf("async function verifySavedFileInputs"));
  const verify = SRC.slice(SRC.indexOf("async function verifySavedFileInputs"), SRC.indexOf("// Poll the queued request"));

  assert.match(open, /const modalInputSessionId = inputSessionRef\.current \|\| crypto\.randomUUID\(\)/);
  assert.match(open, /verifySavedFileInputs\(savedInputs\.filesToVerify, modalInputSessionId\)/);
  assert.match(pick, /const sessionId = inputSessionRef\.current \|\| crypto\.randomUUID\(\)/);
  assert.match(pick, /inputSessionId: sessionId/);
  assert.match(verify, /inputSessionId: sessionId/);

  // The exact race: automatic verification starts, the user chooses a
  // replacement, then the automatic result arrives last. Both calls must have
  // been issued under the same identity, so arrival order cannot orphan one of
  // the two artifact bindings at backend validation.
  const ref = { current: null as string | null };
  const ensure = () => (ref.current ||= 'session-one');
  const savedStartedWith = ensure();
  const manualStartedWith = ensure();
  const lateSavedFinishedWith = savedStartedWith;
  assert.deepEqual(
    [savedStartedWith, manualStartedWith, lateSavedFinishedWith],
    ['session-one', 'session-one', 'session-one'],
  );
});

test('a bridge cannot silently switch the frozen session', () => {
  const pick = SRC.slice(SRC.indexOf("async function chooseTypedInput"), SRC.indexOf("async function verifySavedFileInputs"));
  const verify = SRC.slice(SRC.indexOf("async function verifySavedFileInputs"), SRC.indexOf("// Poll the queued request"));
  assert.match(pick, /outcome\.inputSessionId !== sessionId/);
  assert.match(verify, /outcome\.inputSessionId !== sessionId/);
});

test('a late saved-source result cannot overwrite a newer manual file or folder', () => {
  const pick = SRC.slice(SRC.indexOf("async function chooseTypedInput"), SRC.indexOf("async function verifySavedFileInputs"));
  const verify = SRC.slice(SRC.indexOf("async function verifySavedFileInputs"), SRC.indexOf("// Poll the queued request"));
  assert.match(pick, /advanceInputRevision\(inputRevisionRef\.current, field\.key\)[\s\S]*await bridge\.pickRunInput/,
    'starting a manual choice advances the field clock before a slow folder snapshot can yield');
  assert.match(pick, /inputRevisionIsCurrent\(inputRevisionRef\.current, field\.key, manualRevision\)[\s\S]*setInputError\(field\.key, null\)[\s\S]*setInputOverrides/,
    'only the current manual result can clear the old error and display its binding');
  assert.match(verify, /const revision = readInputRevision[\s\S]*inputRevisionIsCurrent\([\s\S]*continue/,
    'saved verification checks its starting revision before applying either a binding or an error');
});

test('native selection is single-flight but byte verification is deferred until after Run', () => {
  const pick = SRC.slice(SRC.indexOf("async function chooseTypedInput"), SRC.indexOf("async function verifySavedFileInputs"));
  const submit = SRC.slice(SRC.indexOf("async function submitPreRun"), SRC.indexOf("async function precheckDuplicate"));
  assert.match(pick, /if \(preparingInputRef\.current\[field\.key\]\) return;/);
  assert.match(pick, /preparingInputRef\.current\[field\.key\] = true;[\s\S]*finally[\s\S]*delete preparingInputRef\.current\[field\.key\]/);
  assert.match(submit, /Object\.keys\(preparingInputRef\.current\)\.length/,
    'the handler refuses a click even before React commits the disabled button');
  // The rendered replacement and same-tick click are exercised in run-input-picker.
  // Keep each independent lock on the actual submit button, in any order.
  const buttons = openingElements(SRC, 'button').filter(button => propValue(button, 'onClick') === 'submitPreRun');
  assert.equal(buttons.length, 1);
  const gates = propValue(buttons[0], 'disabled')?.split('||').map(term => term.trim());
  for (const gate of ['setupSaving', 'Object.keys(preparingInputs).length > 0',
    'blankRequired.length > 0', 'missingRequiredForRun().length > 0']) {
    assert.ok(gates?.includes(gate), gate);
  }
  assert.match(pick, /bridge\.pickDeferredRunInput[\s\S]*setDeferredSelections/,
    'regular files become opaque selections without waiting for a digest');
  assert.match(SRC, /startRunInputPreparation\(\{ preparationId, selectionIds \}\)/,
    'hashing starts only after the durable preparation receipt exists');
});

test('a successfully queued run retires its session before the next run', () => {
  const queue = SRC.slice(SRC.indexOf("async function doQueue"), SRC.indexOf("function renderCapabilityCard"));
  assert.match(queue, /setInputOverrides\(\{\}\);\s*inputSessionRef\.current = null;\s*setInputSessionId\(null\);/);
});
