'use client';

import {useCallback, useEffect, useRef, useState, type ReactNode} from 'react';
import {MAX_RUN_QUESTION_LENGTH, parseRunHelp, type RunHelp} from '@/lib/run-help';
import {ChatComposer, ChatFrame, ChatMessage} from './agent-chat';
import CheckpointedContinuationHistoryCard, {type CheckpointedContinuationItem} from './checkpointed-continuation-history';
import {CHAT_ASSISTANT_LABELS, ChatPageBlock, useTukidoChat, useTukidoChatDraft} from './tukido-chat-context';

const agentCopy: Partial<Record<RunHelp['kind'], string>> = {
  finished: 'This run has finished. You can open the result in Work.',
  stopped: 'This run was stopped. You can review its saved work.',
  agent_help_queued: 'Your AI is checking this run. Its explanation will appear here.',
  agent_help_unavailable: 'Your AI couldn’t check this run. Review the recovery options in Work.',
  unavailable: 'I couldn’t refresh this run’s status.',
};

export type RunHelpPrompt = {message: string; actionLabel: string; actionHref?: string; details?: string};

export default function AskTukidoRun({runId, actionAnchor, prompt, reply, inlineReply = false, planningRecovery}: {
  runId: string; actionAnchor: string; prompt: RunHelpPrompt;
  reply?: ReactNode; inlineReply?: boolean; planningRecovery?: CheckpointedContinuationItem;
}) {
  const chat = useTukidoChat();
  const [help, setHelp] = useState<RunHelp | null>(null);
  const [busy, setBusy] = useState(false);
  const [inquiryStarted, setInquiryStarted] = useState(0);
  const [draft, setDraft] = useTukidoChatDraft(`run-help:${runId}`);
  const [localAnswer, setLocalAnswer] = useState<{question:string; answer:string} | null>(null);
  const [replyOpened, setReplyOpened] = useState(false);
  const focusReply = useCallback((element: HTMLDivElement | null) => {
    if (element && !element.contains(document.activeElement)) element.focus();
  }, []);
  const active = useRef<AbortController | null>(null);
  const visible = !chat || chat.visibleSection === 'Work';
  useEffect(() => () => {
    const request = active.current;
    active.current = null;
    request?.abort();
  }, []);

  const read = useCallback(async (question?: string) => {
    if (active.current) return;
    const request = new AbortController();
    active.current = request;
    setBusy(true);
    try {
      const response = await fetch(`/api/runs/${encodeURIComponent(runId)}/help`, {
        method: question ? 'POST' : 'GET', cache: 'no-store',
        ...(question ? {headers:{'Content-Type':'application/json'}, body:JSON.stringify({question})} : {}),
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(12000)]),
      });
      const value = response.ok ? parseRunHelp((await response.json())?.help) : { kind: 'unavailable' } as const;
      if (!request.signal.aborted) {
        setHelp(value);
        if (value.kind === 'agent_help_queued') setInquiryStarted(previous => previous || Date.now());
        else setInquiryStarted(0);
      }
      return value;
    } catch {
      if (!request.signal.aborted) setHelp({ kind: 'unavailable' });
    } finally {
      if (active.current === request) {
        active.current = null;
        if (!request.signal.aborted) setBusy(false);
      }
    }
  }, [runId]);

  useEffect(() => {
    if (visible) void read();
  }, [visible, read]);

  useEffect(() => {
    if (!visible || help?.kind !== 'agent_help_queued' || busy || !inquiryStarted
      || Date.now() - inquiryStarted > 120_000) return;
    const timer = window.setTimeout(() => void read(), 5000);
    return () => window.clearTimeout(timer);
  }, [busy, help, inquiryStarted, read, visible]);

  const action = (label: string) => <a className="btn-outline inline-flex" href={`#${actionAnchor}`} onClick={event => {
    const target = document.getElementById(actionAnchor);
    if (!target || !chat?.focusWorkspace || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    chat.focusWorkspace(target);
  }}>{label}</a>;
  const contact = (incident?: string) => <a className="underline" href={`mailto:support@implexa.ai?subject=${encodeURIComponent('Help with a Tukido run')}&body=${encodeURIComponent(incident
    ? `Tukido incident ${incident}` : `Tukido run ${runId}`)}`}>Contact Tukido support</a>;
  const productIncident = help?.kind === 'product_incident' ? help : null;
  const settled = help?.kind === 'finished' || help?.kind === 'stopped';
  const showReply = !!reply && (!help || help.kind === 'decision' || help.kind === 'unavailable');
  const replyComposer = inlineReply && showReply;
  const message = settled ? agentCopy[help.kind]
    : reply && !showReply ? 'This run’s status changed. Refresh its details to see the next step.' : prompt.message;
  const showRecordedPrompt = !settled && (!reply || showReply);
  const setupHref = showRecordedPrompt ? prompt.actionHref : undefined;
  const recordedQuestion = help?.kind === 'agent_help_queued' || help?.kind === 'agent_explained' ? help.question : null;
  const sendQuestion = async () => {
    const question = draft.trim();
    if (!question || !help || busy || active.current) return;
    if (help.kind === 'agent_help_available') {
      const result = await read(question);
      if ((result?.kind === 'agent_help_queued' || result?.kind === 'agent_explained') && result.question === question) setDraft('');
      return;
    }
    const answer = productIncident ? 'Tukido has reported this issue. The incident and the available recovery are shown above.'
      : help.kind === 'agent_explained' ? 'The AI explanation for this run is shown above. Use its recovery options to choose what happens next.'
      : help.kind === 'decision' ? 'This run needs a decision. Use the action above to see what it needs.'
      : agentCopy[help.kind] ?? message ?? 'Check the run status above for the next step.';
    setLocalAnswer({question, answer});
    setDraft('');
  };

  const openAction = setupHref
    ? <a className="btn-primary inline-flex" href={setupHref}>{prompt.actionLabel}</a>
    : showReply
      ? <button type="button" className="btn-primary" aria-expanded={replyOpened} onClick={() => setReplyOpened(true)}>{prompt.actionLabel}</button>
      : reply
        ? <a className="btn-outline inline-flex" href={`/runs/${encodeURIComponent(runId)}`}>Refresh run details</a>
        : action(settled ? 'View run details' : prompt.actionLabel);

  return <>
    {chat && !visible && <button type="button" className="btn-outline" onClick={() => chat.open('Work')}>{CHAT_ASSISTANT_LABELS.Work}</button>}
    <ChatPageBlock section="Work">
      <ChatFrame title="Run conversation" hideHeader fillDock scrollKey={`${help?.kind}:${recordedQuestion ?? ''}:${localAnswer?.question ?? ''}`}
        composer={replyComposer ? reply : <ChatComposer id={`run-help-message-${runId}`} value={draft} onChange={setDraft}
          onSend={() => void sendQuestion()} placeholder="Ask about this run…" maxLength={MAX_RUN_QUESTION_LENGTH}
          sending={busy && !!draft.trim()} sendDisabled={!help || busy || help.kind === 'agent_help_queued'} inlineAttachments micIcon />}>
        <ChatMessage role="assistant">
          {productIncident ? <>
            <p>Tukido timed out while checking this agent’s coaching and reported the issue.</p>
            {productIncident.savedStep !== null && <p>Step {productIncident.savedStep} was saved.</p>}
            {planningRecovery && productIncident.savedStep === planningRecovery.lastCompletedStage
              ? <CheckpointedContinuationHistoryCard history={{status:'available',items:[planningRecovery]}}
                runId={runId} planningStageIndex={planningRecovery.nextStage} actionOnly />
              : action('View recovery options')}
            <details className="text-secondary text-ink-400">
              <summary>Details</summary>
              <p>Incident reference <code>{productIncident.reference}</code></p>
              {!planningRecovery && contact(productIncident.reference)}
            </details>
          </> : <>
            <p className="whitespace-pre-wrap break-words">{message}</p>
            {showRecordedPrompt && prompt.details && <details className="text-secondary text-ink-400">
              <summary>Recorded run details</summary>
              <p className="whitespace-pre-wrap break-words">{prompt.details}</p>
            </details>}
            <div className="chat-message-actions">
              {(setupHref || (!replyComposer && !(showReply && replyOpened))) && openAction}
              {setupHref && showReply && !replyOpened && (
                <button type="button" className="btn-outline" aria-expanded={replyOpened} onClick={() => setReplyOpened(true)}>
                  Review continuation options
                </button>
              )}
            </div>
          </>}
        </ChatMessage>
        {!replyComposer && showReply && replyOpened && <div ref={focusReply} tabIndex={-1} aria-label="Reply with the missing input">{reply}</div>}
        {recordedQuestion && <ChatMessage role="user">{recordedQuestion}</ChatMessage>}
        {!productIncident && help?.kind === 'agent_explained' &&
          <ChatMessage role="assistant"><p className="whitespace-pre-wrap break-words">{help.explanation}</p></ChatMessage>}
        {!productIncident && help && ['unavailable', 'agent_help_queued', 'agent_help_unavailable'].includes(help.kind) &&
          <ChatMessage role="assistant">
            <p role="status">{agentCopy[help.kind]}</p>
            {help.kind !== 'agent_help_unavailable' &&
              <button type="button" className="btn-outline" disabled={busy} onClick={() => {
                setInquiryStarted(0);
                void read();
              }}>Check again</button>}
            {help.kind !== 'agent_help_queued' && contact()}
          </ChatMessage>}
        {busy && <p className="sr-only" role="status">Checking this run…</p>}
        {localAnswer && <><ChatMessage role="user">{localAnswer.question}</ChatMessage>
          <ChatMessage role="assistant"><p>{localAnswer.answer}</p></ChatMessage></>}
      </ChatFrame>
    </ChatPageBlock>
  </>;
}
