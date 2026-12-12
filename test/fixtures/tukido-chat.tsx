import TrainingSource from '../../app/(dashboard)/training/[slug]/training-source';
import OutcomeProductionMonitor from '../../app/(dashboard)/_components/outcome-production-monitor';
import OutcomeEntry from '../../app/(dashboard)/_components/outcome-entry';
import ReviewRoom, {type ReviewRoomProps} from '../../app/(dashboard)/_components/review-room';
import type {Production} from '../../lib/outcome-production';
import type {ProductionDocumentChoice} from '../../lib/outcome-production-detail';
import NextAgentCards, {type Recommendation} from '../../app/(dashboard)/_components/next-agent-cards';
import TukidoChat from '../../app/(dashboard)/_components/tukido-chat';
import AskTukidoRun from '../../app/(dashboard)/_components/ask-tukido-run';
import RunActions from '../../app/(dashboard)/_components/run-actions';
import {ChatBuildCanvas, ChatBuildIdea, ChatPageAction, CoachThreadBlocks, useTukidoChatDraft, WorkPageAction} from '../../app/(dashboard)/_components/tukido-chat-context';
import {ShellNavigationProvider, WorkAttentionSync} from '../../app/(dashboard)/_components/sidebar';

function Note({subject, initial, sent}: {subject: string; initial: string; sent: (note: string) => void}) {
  const [note, setNote] = useTukidoChatDraft(subject, initial);
  return <>
    <input aria-label="Draft message" value={note} onChange={event => setNote(event.target.value)}/>
    <button type="button" onClick={() => sent(note)}>Send bound message</button>
  </>;
}

export default function ChatFixture({path, owner = 'owner', coach, run, extraRun, idea, ideaToken, recommendations, documentDecision, coachBrowserAgent, revisionPilot, helpRunId, helpReply = false, count = 0, sent}: {
  path: string; owner?: string; coach?: string; run?: string; extraRun?: string; idea?:string; ideaToken?:string; recommendations?:Recommendation[]; coachBrowserAgent?: string; documentDecision?: { production: Production; choice: ProductionDocumentChoice }; revisionPilot?: ReviewRoomProps; helpRunId?: string; helpReply?: boolean; count?: number; sent: (subject: string, note: string) => void;
}) {
  (globalThis as typeof globalThis & {__implexaTestPath?: string}).__implexaTestPath = path;
  return <ShellNavigationProvider key={owner} userId={owner}>
    <TukidoChat ownerId={owner} connected={false}>
      <WorkAttentionSync badge={{count, complete:true}}/>
      {helpReply ? <div className="px-8 py-10">
        <h1 className="text-2xl">{run}</h1>
        <p className="mt-3 text-ink-400">Waiting for your input</p>
      </div> : <h1>Product page</h1>}
      {coachBrowserAgent && <TrainingSource slug={coachBrowserAgent} ownerId={owner}/>}
      {documentDecision && <OutcomeProductionMonitor production={documentDecision.production} documentChoice={documentDecision.choice}/>}
      {revisionPilot && <><ReviewRoom {...revisionPilot}/>{revisionPilot.onApplyCoaching&&<ChatPageAction section="Coach" label={revisionPilot.agentName}>
        <CoachThreadBlocks/>
      </ChatPageAction>}</>}
      {recommendations&&<NextAgentCards runId="source-run" recommendations={recommendations}/>}
      {path==='/create' && <><ChatBuildIdea token={ideaToken} text={idea}/><ChatBuildCanvas/></>}
      {path==='/work/start' && <OutcomeEntry/>}
      {helpRunId&&<AskTukidoRun runId={helpRunId} actionAnchor="run-revision"
        inlineReply={helpReply}
        prompt={helpReply ? {message:'I need the source clip to continue.',actionLabel:'Add input'}
          : {message:'This run stopped before delivery.',actionLabel:'View recovery options'}}
        reply={helpReply ? <RunActions runId={helpRunId} agentName={run || 'Demo agent'}
          reviewStatus="needs_input" holdKind="needs_input" hasShipStep={false} inChat /> : undefined}/>}
      {run && !extraRun && <WorkPageAction anchor="run-revision" label={run} action="Ask for changes" shortcut={!helpRunId}>
        {!helpReply && <Note subject={run} initial="Suggested edit" sent={note => sent(run, note)}/>}
      </WorkPageAction>}
      {extraRun && <WorkPageAction anchor="run-decision" label={extraRun} action="Open run decision">
        <Note subject={extraRun} initial="" sent={note => sent(extraRun, note)}/>
      </WorkPageAction>}
      {coach && <ChatPageAction section="Coach" label={coach} action="Open private coaching" pending={2} complete>
        <Note subject={coach} initial="" sent={note => sent(coach, note)}/>
      </ChatPageAction>}
    </TukidoChat>
  </ShellNavigationProvider>;
}
