import test from 'node:test';
import assert from 'node:assert/strict';
import { render } from '../../../lib/test/render.ts';

test('a saved edit queues the two verified files and one brief after the original source is checked', async () => {
  const runId = '77fd8675-1b02-4881-a59f-c43012d98d9f';
  const phases: string[] = [];
  const rendered = await render('checkpoint-saved-edit.tsx', { runId }, {
    bridge: {
      pickRunInput: async (opts: { inputKey: string; inputSessionId?: string }) => {
        phases.push(`pick:${opts.inputKey}`);
        if (opts.inputKey === 'checkpoint_edit_project') assert.equal(opts.inputSessionId, 'one-session');
        return { ok: true, storageMode: 'managed_copy', inputSessionId: 'one-session', artifactId: opts.inputKey,
          displayName: opts.inputKey.endsWith('video') ? 'Saved.mp4' : 'Project.zip' };
      },
      localInputReauthorizationState: async () => {
        phases.push('verify-original');
        return { ok: true, applicable: true, required: false };
      },
    },
    backend: (_path, init) => {
      if (init?.method === 'POST') { phases.push('queue'); return { ok: true, queued: true }; }
      return { ok: true, eligible: true };
    },
  });
  try {
    await rendered.click(rendered.getByText(/^Resume with saved edit$/));
    assert.equal((rendered.getByText(/^Resume this edit$/) as HTMLButtonElement).disabled, true);
    await rendered.click(rendered.getByText(/^First cut \(MP4\)$/));
    await rendered.click(rendered.getByText(/^Editable project \(ZIP\)$/));
    const note = rendered.document.querySelector('textarea')!;
    const set = Object.getOwnPropertyDescriptor(rendered.window.HTMLTextAreaElement.prototype, 'value')!.set!;
    await rendered.act(() => {
      set.call(note, 'Keep the animations. Match the gray pins to the narration.');
      note.dispatchEvent(new rendered.window.Event('input', { bubbles: true }));
      note.dispatchEvent(new rendered.window.Event('change', { bubbles: true }));
    });
    await rendered.click(rendered.getByText(/^Resume this edit$/));
    assert.deepEqual(phases, ['pick:checkpoint_edit_video', 'pick:checkpoint_edit_project', 'verify-original', 'queue']);
    const sent = rendered.calls.backend.find(c => c.init?.method === 'POST');
    assert.equal(sent?.path, `/api/v2/me/runs/${runId}/checkpoint-edit`);
    assert.deepEqual(JSON.parse(JSON.stringify(sent?.init?.body)), {
      inputSessionId: 'one-session', videoArtifactId: 'checkpoint_edit_video', projectArtifactId: 'checkpoint_edit_project',
      brief: 'Keep the animations. Match the gray pins to the narration.',
    });
    assert.match(rendered.text(), /Edit queued/);
  } finally { rendered.cleanup(); }
});

// Captured from the PostgreSQL 17 producer through 0784 in
// scripts/checkpoint-owner-recovery.postgres.test.js, owner engine choice.
const receipt = {"runId":"ec120000-0000-4000-8000-000000075201","requestId":"ec120000-0000-4000-8000-000000075200","preview":{"ok":true,"offer":{"from":"codex","engine":"claude","limited":true,"resumeStep":2,"fencingEpoch":2,"checkpointDigest":"9f07c05503df664d24d583e2e948baa4788d98b7db56475a1efa017a785ad3f5"}},"committed":{"ok":true,"selected":true}};

test('Work asks before switching and submits only the reviewed engine and checkpoint',async()=>{
  const {runId,requestId,preview,committed}=receipt;
  const rendered=await render('checkpoint-saved-edit.tsx',{runId,requestId},{
    exportName:'CheckpointEngineChoice',
    backend:(path,init)=>{
      assert.equal(path,`/api/v2/me/runs/${runId}/checkpoint-engine/${requestId}`);
      return init?.method==='POST'?committed:preview;
    },
  });
  try {
    assert.match(rendered.text(),/Codex reached its usage limit/);
    await rendered.click(rendered.getByText(/^Switch to Claude$/));
    assert.match(rendered.text(),/Claude from step 2/);
    await rendered.click(rendered.getByText(/^Cancel$/));
    assert.equal(rendered.calls.backend.length,1);
    await rendered.click(rendered.getByText(/^Switch to Claude$/));
    await rendered.click(rendered.getByText(/^Confirm Claude$/));
    assert.equal(rendered.calls.backend.length,2);
    assert.equal(rendered.calls.backend[1].init?.method,'POST');
    assert.deepEqual(JSON.parse(JSON.stringify(rendered.calls.backend[1].init?.body)),
      {engine:'claude',checkpointDigest:preview.offer.checkpointDigest});
    assert.match(rendered.text(),/Claude selected for step 2/);
  } finally {rendered.cleanup();}
});
test('a failed checkpoint lookup is unavailable and never a switch offer',async()=>{
  const {runId,requestId}=receipt;
  const rendered=await render('checkpoint-saved-edit.tsx',{runId,requestId},{
    exportName:'CheckpointEngineChoice',backend:()=>{throw Error('offline');},
  });
  try {
    assert.match(rendered.text(),/Couldn’t confirm/);
    assert.doesNotMatch(rendered.text(),/Switch to/);
  } finally {rendered.cleanup();}
});
