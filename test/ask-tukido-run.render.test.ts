import assert from 'node:assert/strict';
import {test} from 'node:test';
import {render} from '../lib/test/render.ts';

const runId = '11111111-1111-4111-8111-111111111111';
const reference = '22222222-2222-4222-8222-222222222222';
const props = {runId, actionAnchor:`run-recovery-${runId}`, prompt: {
  message:'This run stopped before delivery.', actionLabel:'View recovery options',
}};

test('product help shows only the public status and saved checkpoint, with no customer AI action', async t => {
  const requests: string[] = [];
  const r = await render('./ask-tukido-run', props, {fetch: async (url, request) => {
    assert.equal(url, `/api/runs/${runId}/help`);
    requests.push(request?.method ?? 'GET');
    return Response.json({help:{kind:'product_incident', reference, savedStep:1,
      diagnostics:'private product internals', triage:'private Claude answer'}});
  }});
  t.after(() => r.cleanup());
  await r.act(() => {});
  assert.match(r.text(), /Step 1 was saved/);
  assert.match(r.text(), /reported the issue/);
  assert.doesNotMatch(r.text(), /private product internals|private Claude answer/);
  assert.equal(r.queryByText('Ask your AI to explain'), null);
  assert.equal(r.queryByText('Resume from planning'), null);
  assert.equal(r.getByText('View recovery options').getAttribute('href'), `#${props.actionAnchor}`);
  assert.deepEqual(requests, ['GET']);
});

test('agent diagnosis waits for the explicit click and shows the owner explanation', async t => {
  const requests: string[] = [];
  const r = await render('./ask-tukido-run', props, {fetch: async (_url, request) => {
    requests.push(request?.method ?? 'GET');
    return Response.json({help:request?.method === 'POST'
      ? {kind:'agent_explained', explanation:'The outline ended before the export.'}
      : {kind:'agent_help_available'}});
  }});
  t.after(() => r.cleanup());
  await r.act(() => {});
  assert.deepEqual(requests, ['GET']);
  assert.equal(r.queryByText('Ask Tukido'), null);
  assert.match(r.text(), /This run stopped before delivery/);
  await r.click(r.getByText('Ask your AI to explain'));
  assert.match(r.text(), /Explain what happened/);
  assert.match(r.text(), /The outline ended before the export/);
  assert.deepEqual(requests, ['GET','POST']);
});

test('product help uses the existing native check before offering the same-run resume', async t => {
  const requestId = '33333333-3333-4333-8333-333333333333';
  const launchAttemptId = '44444444-4444-4444-8444-444444444444';
  const decisionDigest = 'a'.repeat(64);
  const ownerSession = 'synthetic-owner-session';
  const calls: string[][] = [];
  const r = await render('./ask-tukido-run', {...props, planningRecovery:{
    intentId:'known-intent', requestId, continuationAttemptId:launchAttemptId,
    lastCompletedStage:1, nextStage:2, materializationState:'verified', attemptLifecycleState:'attempt_opened',
  }}, {
    auth: {getSession:async()=>({data:{session:{access_token:ownerSession}}})},
    bridge: {
      createCheckpointRecovery: async (...args: string[]) => {
        calls.push(args);
        return {ok:true,runId,requestId,launchAttemptId,decisionDigest,
          disclosure:'Server-fenced; local actions between bind and retirement are unverified.'};
      },
      resumeCheckpointRecovery: async (...args: string[]) => {
        calls.push(args);
        return {ok:true,continuationRequestId:requestId,historical:false};
      },
    },
    fetch:async()=>Response.json({help:{kind:'product_incident',reference,savedStep:1}}),
  });
  t.after(() => r.cleanup());
  await r.act(() => {});
  assert.equal(r.queryByText('Resume from planning'),null);
  await r.click(r.getByText('Check saved planning checkpoint'));
  assert.deepEqual(calls,[[runId,requestId,launchAttemptId]]);
  await r.click(r.getByText('Resume from planning'));
  assert.deepEqual(calls[1],[runId,requestId,launchAttemptId,decisionDigest,ownerSession]);
  assert.match(r.text(),/Continuation queued from the preserved checkpoint/);
  assert.doesNotMatch(r.text(),new RegExp(ownerSession));
});

test('the run help action opens the existing Work dock from the run page', async t => {
  const r = await render('../../../test/fixtures/tukido-chat.tsx',
    {path:`/runs/${runId}`,run:'Planning test',helpRunId:runId,sent:()=>{}}, {
      fetch:async()=>Response.json({help:{kind:'product_incident',reference,savedStep:1}}),
    });
  t.after(()=>r.cleanup());
  const panel = r.document.querySelector<HTMLElement>('#tukido-chat-panel');
  assert.ok(panel);
  await r.click(r.document.querySelector('button[aria-label="Close chat"]')!);
  assert.equal(panel.hidden,true);
  const trigger = Array.from(r.document.querySelectorAll('button')).find(button=>
    button.textContent==='Open run chat' && !panel.contains(button));
  assert.ok(trigger);
  await r.click(trigger);
  assert.equal(panel.hidden,false);
  assert.match(panel.textContent!,/Step 1 was saved/);
  assert.equal(panel.querySelectorAll('[aria-label="Run conversation"]').length,1);
});

test('an engine blocker opens setup first and keeps the separately chosen continuation in chat', async t => {
  const r = await render('./ask-tukido-run', {...props, prompt:{
    message:'This run needs an AI engine on this Mac.',
    actionLabel:'Open AI engine settings', actionHref:'/settings/engines',
  }, reply:'Existing continuation controls'}, {
    fetch:async()=>Response.json({help:{kind:'decision'}}),
  });
  t.after(() => r.cleanup());
  await r.act(() => {});
  assert.equal(r.getByText('Open AI engine settings').getAttribute('href'), '/settings/engines');
  assert.equal(r.queryByText('Add input'), null);
  assert.equal(r.queryByText('Existing continuation controls'), null);
  await r.click(r.getByText('Review continuation options'));
  assert.match(r.text(), /Existing continuation controls/);
  assert.equal(r.getByText('Open AI engine settings').getAttribute('href'), '/settings/engines');
  assert.deepEqual(r.calls.backend, []);
});

test('Work chat shows the question and opens the original run reply inside the conversation', async t => {
  const helpRequests: string[] = [];
  const r = await render('../../../test/fixtures/tukido-chat.tsx',
    {path:`/runs/${runId}`,run:'Animate test',helpRunId:runId,helpReply:true,sent:()=>{}}, {
      fetch:async (url, request) => {
        if (url === `/api/runs/${runId}/help`) helpRequests.push(request?.method ?? 'GET');
        return Response.json({help:{kind:'decision'}});
      },
      backend: async () => ({ok:true,request:{id:'queued-continuation'}}),
    });
  t.after(()=>r.cleanup());
  r.window.requestAnimationFrame = callback => r.window.setTimeout(() => callback(0), 0);
  await r.act(() => {});
  const panel = r.document.querySelector<HTMLElement>('#tukido-chat-panel')!;
  assert.match(panel.textContent!, /I need the source clip/);
  assert.doesNotMatch(panel.textContent!, /Ask Tukido/);
  assert.equal(r.document.querySelector('textarea[aria-label="Reply to this run"]'),null);
  assert.deepEqual(helpRequests,['GET']);
  await r.click(r.getByText('Add input'));
  const reply = panel.querySelector<HTMLTextAreaElement>('textarea[aria-label="Reply to this run"]')!;
  assert.ok(reply);
  assert.equal(r.document.querySelectorAll('textarea[aria-label="Reply to this run"]').length,1);
  const continuationCalls = () => r.calls.backend.filter(call => call.path === '/api/v2/me/run-requests');
  assert.deepEqual(continuationCalls(),[]);
  await r.act(() => {
    Object.getOwnPropertyDescriptor(r.window.HTMLTextAreaElement.prototype,'value')!.set!.call(reply,'Here is the requested source.');
    reply.dispatchEvent(new r.window.Event('input',{bubbles:true}));
  });
  await r.click(r.getByText('Send & continue'));
  assert.match(panel.textContent!, /The continuation is queued/);
  assert.equal(continuationCalls().length,1);
  assert.deepEqual(JSON.parse(JSON.stringify((continuationCalls()[0].init as {body:unknown}).body)),
    {kind:'continue',runId,note:'Here is the requested source.',source:'dashboard'});
  assert.deepEqual(helpRequests,['GET']);
  assert.deepEqual(r.calls.push,[]);
});
