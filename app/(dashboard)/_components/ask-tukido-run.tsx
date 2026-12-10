'use client';

import {useCallback, useEffect, useRef, useState} from 'react';
import {parseRunHelp, type RunHelp} from '@/lib/run-help';
import {ChatMessage} from './agent-chat';
import CheckpointedContinuationHistoryCard, {type CheckpointedContinuationItem} from './checkpointed-continuation-history';
import {ChatPageBlock, useTukidoChat} from './tukido-chat-context';

const agentCopy: Partial<Record<RunHelp['kind'], string>> = {
  decision: 'This run is waiting for your decision.',
  finished: 'This run has finished. You can open the result in Work.',
  stopped: 'This run was stopped. You can review its saved work.',
  in_progress: 'Work still lists this run as in progress. Open its progress to see what has been recorded.',
  agent_help_available: 'Your connected AI can review this run’s notes and explain what happened.',
  agent_help_queued: 'Your AI is checking this run. Its explanation will appear here.',
  agent_help_unavailable: 'Your AI couldn’t check this run. Review the recovery options in Work.',
  unavailable: 'Tukido couldn’t check this run right now.',
};

export default function AskTukidoRun({runId, actionAnchor, planningRecovery}: {
  runId: string; actionAnchor: string; planningRecovery?: CheckpointedContinuationItem;
}) {
  const chat = useTukidoChat();
  const [help, setHelp] = useState<RunHelp | null>(null);
  const [busy, setBusy] = useState(false);
  const [inquiryStarted, setInquiryStarted] = useState(0);
  const active = useRef<AbortController | null>(null);
  const visible = !chat || chat.visibleSection === 'Work';
  useEffect(() => () => active.current?.abort(), []);

  const read = useCallback(async (ask = false) => {
    if (active.current) return;
    const request = new AbortController();
    active.current = request;
    setBusy(true);
    try {
      const response = await fetch(`/api/runs/${encodeURIComponent(runId)}/help`, {
        method: ask ? 'POST' : 'GET', cache: 'no-store',
        signal: AbortSignal.any([request.signal, AbortSignal.timeout(12000)]),
      });
      const value = response.ok ? parseRunHelp((await response.json())?.help) : { kind: 'unavailable' } as const;
      if (!request.signal.aborted) {
        setHelp(value);
        if (value.kind === 'agent_help_queued') setInquiryStarted(previous => previous || Date.now());
        else setInquiryStarted(0);
      }
    } catch {
      if (!request.signal.aborted) setHelp({ kind: 'unavailable' });
    } finally {
      active.current = null;
      if (!request.signal.aborted) setBusy(false);
    }
  }, [runId]);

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
  const launch = () => {
    chat?.open('Work');
    void read();
  };
  const ask = <button type="button" className="btn-outline" disabled={busy} onClick={launch}>Ask Tukido</button>;

  return <>
    {chat && !visible && ask}
    <ChatPageBlock section="Work">
      <section className="space-y-3 px-4 py-3" aria-label="Ask Tukido about this run">
        {!help ? ask : <ChatMessage role="assistant">
          {help.kind === 'product_incident' ? <>
            <p>Tukido timed out while checking this agent’s coaching and reported the issue.</p>
            {help.savedStep !== null && <p>Step {help.savedStep} was saved.</p>}
            {planningRecovery && help.savedStep === planningRecovery.lastCompletedStage
              ? <CheckpointedContinuationHistoryCard history={{status:'available',items:[planningRecovery]}}
                runId={runId} planningStageIndex={planningRecovery.nextStage} actionOnly />
              : action('View recovery options')}
            <details className="text-secondary text-ink-400">
              <summary>Details</summary>
              <p>Incident reference <code>{help.reference}</code></p>
              {!planningRecovery && contact(help.reference)}
            </details>
          </> : help.kind === 'agent_explained' ? <>
            <p className="whitespace-pre-wrap break-words">{help.explanation}</p>
            {action('View recovery options')}
          </> : <>
            <p>{agentCopy[help.kind]}</p>
            {help.kind === 'agent_help_available'
              ? <button type="button" className="btn-primary" disabled={busy} onClick={() => void read(true)}>Ask your AI</button>
              : help.kind === 'unavailable' || help.kind === 'agent_help_queued'
                ? <button type="button" className="btn-outline" disabled={busy} onClick={() => {
                  setInquiryStarted(0);
                  void read();
                }}>Check again</button>
                : action(help.kind === 'decision' ? 'Open the decision'
                  : help.kind === 'agent_help_unavailable' ? 'View recovery options' : 'View run details')}
            {(help.kind === 'unavailable' || help.kind === 'agent_help_unavailable') &&
              <details className="text-secondary text-ink-400"><summary>Still need help?</summary>{contact()}</details>}
          </>}
        </ChatMessage>}
        {busy && <p className="text-secondary" role="status">Checking this run…</p>}
      </section>
    </ChatPageBlock>
  </>;
}
