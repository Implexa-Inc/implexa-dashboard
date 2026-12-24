'use client';

import { productionStartMessage } from './implexa-judge-policy';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  OUTCOME_INPUT_TYPES, OUTCOME_QUALITIES, declaredOutcomeInputs, isOutcomeInputKey, isStandardOutcomeInput,
  formatMinor, parseHandoffAgents, parseTeamReview, parsePlanResponse, retainsTaskChoice, startOutcomePlan,
  type OutcomeAgentHandoff, type OutcomeHandoffAgent,
  type OutcomeInputType, type OutcomeQuality, type OutcomeTaskChoice, type PlanOutcome,
} from '@/lib/outcome-production';
import { desktopBridge, type RunInputProgress } from './run-attachments';
import { resolvePickerResult, type ArtifactBinding, type WorkflowInputField } from '@/lib/workflow-input-contract';
import OutcomePlanCard from './outcome-plan-card';
import RunInputVerificationProgress from './run-input-verification-progress';
import {useTukidoChatDraft, WorkPageAction} from './tukido-chat-context';

type VerifiedArtifact = ArtifactBinding & {
  inputSessionId: string;
  inputType: OutcomeInputType;
};

type PlanPhase =
  | { phase: 'idle' }
  | { phase: 'planning' }
  | { phase: 'plan'; outcome: PlanOutcome }
  | { phase: 'invalid'; message: string; minimumWorkCredits?: number }
  | { phase: 'unavailable'; message: string };

const UNAVAILABLE_COPY = 'Tukido couldn’t confirm a plan right now. Nothing started. Try again to check which agents are available.';
const TASK_CONFLICT = 'Tukido couldn’t confirm your selected task and its outputs. Change the task or edit the brief before starting.';
const UNCONFIRMED_START_COPY = 'We couldn’t confirm the start. Press Start production again to retry the same Backend production and plan digest.';
const MAX_ARTIFACTS = 10;
const MAX_OUTCOME_GOAL = 2000;
const MAX_RUN_INSTRUCTIONS = 2000;

export function canonicalOutcomeText(value: string) {
  // OutcomeIntent.v1 canonicalizes whitespace before digesting. Mirror that
  // normalization for exact response-identity checks.
  return value.replace(/\s+/g, ' ').trim();
}
function pickerField(inputType: OutcomeInputType): WorkflowInputField {
  return {
    key: inputType, label: inputType.replaceAll('_', ' '),
    description: 'A verified artifact this outcome starts from.',
    kind: 'file', required: false, cardinality: 'many', order: 0,
  };
}

type TeamCheck = ReturnType<typeof parseTeamReview> | 'loading';

function useTeamReview(pair?: OutcomeAgentHandoff) {
  const [result, setResult] = useState<{ key: string; review: TeamCheck }>();
  const [check, setCheck] = useState(0);
  const { producer_version_id, consumer_version_id, input_type } = pair ?? {};
  const key = JSON.stringify([producer_version_id, consumer_version_id, input_type, check]);
  useEffect(() => {
    if (!producer_version_id || !consumer_version_id || !input_type) {
      setResult(undefined);
      return;
    }
    let current = true;
    const selection = { producer_version_id, consumer_version_id, input_type };
    void fetch('/api/outcome-productions', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'agent_handoffs', agent_handoff: selection }),
    }).then(async response => {
      const review = parseTeamReview(response.ok ? await response.json() : null, selection);
      if (current) setResult({ key, review });
    }).catch(() => { if (current) setResult({ key, review: 'unavailable' }); });
    return () => { current = false; };
  }, [producer_version_id, consumer_version_id, input_type, key]);

  const review: TeamCheck = result?.key === key ? result.review : 'loading';
  const blocked = !!pair && (review === 'loading' || review === 'unavailable'
    || (typeof review === 'object' && review.commandSetupRequired.length > 0));
  return { review, blocked, recheck: () => setCheck(n => n + 1) } as const;
}

function TeamReview({ review, recheck, first, next, input }: {
  review: TeamCheck; recheck: () => void; first: string; next: string; input: string;
}) {
  return <div role="status" aria-label="Team check" className="space-y-1 rounded-lg border border-ink-700 p-3 text-secondary">
    {review === 'loading' ? <p>Checking both installed versions…</p>
      : review === 'unavailable' ? <p>Team check unavailable. The final cost is unknown.{' '}
        <button type="button" className="underline" onClick={recheck}>Check again</button></p>
      : review === 'unconfirmed' ? <p>This pair has no confirmed private recommendation. Planning will check your selection. The final cost is unknown.</p>
      : <>
        <p className="font-medium">{first} → {next}</p>
        <p>The first agent produces a file the second accepts for “{input}”. Your file and this computer still need to be checked.</p>
        {review.commandSetupRequired.length > 0 && <div className="space-y-1">
          <p className="font-medium">Command access needed before planning</p>
          {review.commandSetupRequired.map(role => <p key={role}>In Your agents, open Setup for {role === 'producer' ? first : next} and review Run commands.</p>)}
          <button type="button" className="underline" onClick={recheck}>Check again</button>
        </div>}
        <p>At least {review.minWorkCredits} Work credits if both start. Each agent uses one credit per minute, rounded up.</p>
        <p>Paid-provider limit {formatMinor(review.providerLimitMinor, review.currency)}. The final cost, including any rental, is unknown.</p>
      </>}
  </div>;
}

export default function OutcomeEntry() {
  const router = useRouter();
  const [goal, setGoal] = useTukidoChatDraft('outcome:new:goal');
  const [runInstructions, setRunInstructions] = useTukidoChatDraft('outcome:new:instructions');
  const [handoffAgents,setHandoffAgents]=useState<OutcomeHandoffAgent[]|null>(null);
  const [handoffLoad,setHandoffLoad]=useState<'idle'|'loading'|'error'>('idle');
  const [supportsTeamReview, setSupportsTeamReview] = useState(false);
  const [producerVersion,setProducerVersion]=useState('');
  const [consumerInput,setConsumerInput]=useState('');
  const [plannedRunInstructions, setPlannedRunInstructions] = useState('');
  const [quality, setQuality] = useState<OutcomeQuality>('balanced');
  const [deadline, setDeadline] = useState('');
  const [budgetCredits, setBudgetCredits] = useState('100');
  const [artifactType, setArtifactType] = useState<OutcomeInputType>('presenter_video');
  const [artifacts, setArtifacts] = useState<VerifiedArtifact[]>([]);
  const [selectedTask, setSelectedTask] = useState<OutcomeTaskChoice>();
  const [plan, setPlan] = useState<PlanPhase>({ phase: 'idle' });
  const [starting, setStarting] = useState(false);
  const [picking, setPicking] = useState(false);
  const [pickerError, setPickerError] = useState<string | null>(null);
  const [verificationProgress, setVerificationProgress] = useState<RunInputProgress | null>(null);
  const [cancelingVerification, setCancelingVerification] = useState(false);
  const [verificationSurface, setVerificationSurface] = useState<'inputs' | 'plan'>('inputs');
  const [startError, setStartError] = useState<React.ReactNode>(null);
  const reqId = useRef(0);
  const inputSessionId = useRef<string | undefined>(undefined);
  const pickerInFlight = useRef(false);
  const pendingInputKey = useRef<string | null>(null);
  const activeVerificationOperation = useRef<string | null>(null);
  const prepareInFlight = useRef<number | null>(null);
  const startInFlight = useRef(false);
  const prepareIdempotencyKey = useRef<string | undefined>(undefined);
  const handoffLoadInFlight = useRef(false);

  useEffect(() => {
    const bridge = desktopBridge();
    if (!bridge?.onRunInputProgress) return;
    const unsubscribe = bridge.onRunInputProgress((progress) => {
      if (!pickerInFlight.current || progress.inputKey !== pendingInputKey.current) return;
      const active = activeVerificationOperation.current;
      if (active && active !== progress.operationId) return;
      if (progress.phase === 'registering') {
        if (active === progress.operationId) setVerificationProgress(null);
        return;
      }
      if (progress.phase !== 'verifying_local' || progress.cancelable !== true) return;
      activeVerificationOperation.current = progress.operationId;
      setVerificationProgress(progress);
    });
    return () => { try { unsubscribe?.(); } catch { /* old Desktop listener */ } };
  }, []);

  function resetPlan(keepTask = false) {
    reqId.current += 1;
    prepareInFlight.current = null;
    prepareIdempotencyKey.current = undefined;
    if (!keepTask) setSelectedTask(undefined);
    setPlan((current) => current.phase === 'idle' ? current : { phase: 'idle' });
    setStartError(null);
  }
  function edit<T>(set: (value: T) => void) {
    return (value: T) => { resetPlan(); set(value); };
  }
  const editGoal = edit(setGoal);
  const editQuality = edit(setQuality);
  const editDeadline = edit(setDeadline);
  const editBudget = edit(setBudgetCredits);
  const editArtifacts = edit(setArtifacts);
  const producer=handoffAgents?.find(agent=>agent.versionId===producerVersion);
  const successors=producer?(handoffAgents??[]).filter(agent=>agent.familyId!==producer.familyId)
    .flatMap(agent=>agent.inputs.filter(input=>producer.outputs.includes(input.type))
      .map(input=>({agent,input,value:`${agent.versionId}:${input.type}`}))):[];
  const successor=successors.find(option=>option.value===consumerInput);
  const agentHandoff:OutcomeAgentHandoff|undefined=producer&&successor?{
    producer_version_id:producer.versionId,consumer_version_id:successor.agent.versionId,input_type:successor.input.type,
  }:undefined;
  const team = useTeamReview(supportsTeamReview ? agentHandoff : undefined);
  const agentInputs = declaredOutcomeInputs(handoffAgents ?? [], agentHandoff);
  const acceptsRole = (key: string) => isStandardOutcomeInput(key) || agentInputs.has(key);
  const invalidInput = artifacts.some(file => !acceptsRole(file.inputType));
  const missingLabels = new Map<string,string>();
  if (plan.phase === 'plan' && plan.outcome.kind === 'plan') {
    for (const node of plan.outcome.plan.nodes) {
      const installed = handoffAgents?.find(agent => agent.versionId === node.workflow_version_id && agent.familyId === node.workflow_id);
      for (const input of installed?.inputs ?? []) {
        if (agentInputs.has(input.type) && node.agent?.required_input_types.includes(input.type)) missingLabels.set(input.type, input.label);
      }
    }
  }

  async function loadHandoffAgents() {
    if(handoffAgents||handoffLoadInFlight.current)return;
    handoffLoadInFlight.current=true;
    setHandoffLoad('loading');
    try {
      const response=await fetch('/api/outcome-productions',{method:'POST',headers:{'content-type':'application/json'},
        body:JSON.stringify({action:'agent_handoffs'})});
      const payload = response.ok ? await response.json() : null;
      const agents = parseHandoffAgents(payload);
      if(!agents)throw Error('could not load installed agents');
      setSupportsTeamReview(payload?.supportsTeamReview === true);
      setHandoffAgents(agents);
      setHandoffLoad('idle');
    }catch{setHandoffLoad('error');}
    finally{handoffLoadInFlight.current=false;}
  }

  const parsedCredits = Number(budgetCredits);
  const minimumWorkCredits = Math.max(agentHandoff ? 2 : 1,
    plan.phase === 'invalid' ? (plan.minimumWorkCredits ?? 1) : 1);
  const needsWorkCredits = Number.isInteger(parsedCredits) && parsedCredits >= 1 && parsedCredits < minimumWorkCredits;
  const requestReady = goal.trim().length >= 8 && Number.isInteger(parsedCredits)
    && parsedCredits >= minimumWorkCredits && parsedCredits <= 100000
    && !team.blocked && !invalidInput && (!producerVersion || !!agentHandoff);
  const instructionsDirty = canonicalOutcomeText(runInstructions) !== plannedRunInstructions;
  const runInstructionsError = canonicalOutcomeText(runInstructions).length > MAX_RUN_INSTRUCTIONS
    ? `Run instructions must be at most ${MAX_RUN_INSTRUCTIONS.toLocaleString()} characters.`
    : null;

  async function addArtifact(expectedType?: OutcomeInputType, replan = false) {
    if (pickerInFlight.current) return;
    if (artifacts.length >= MAX_ARTIFACTS) {
      setPickerError(`One outcome can use at most ${MAX_ARTIFACTS} verified artifacts.`);
      return;
    }
    const bridge = desktopBridge();
    if (!bridge?.pickRunInput) {
      setPickerError('Open Tukido Desktop to add verified artifacts. Browser filenames are not accepted.');
      return;
    }
    const inputType = expectedType || artifactType;
    if (!acceptsRole(inputType)) {
      setPickerError('Choose a file input for the selected agents.');
      return;
    }
    if (!isStandardOutcomeInput(inputType) && artifacts.some(item => item.inputType === inputType)) {
      setPickerError('Remove the previous file before choosing another for this input.');
      return;
    }
    const field = pickerField(inputType);
    const brief = reqId.current;
    pickerInFlight.current = true;
    pendingInputKey.current = field.key;
    activeVerificationOperation.current = null;
    setPicking(true);
    setPickerError(null);
    setVerificationProgress(null);
    setCancelingVerification(false);
    setVerificationSurface(replan ? 'plan' : 'inputs');
    try {
      const raw = await bridge.pickRunInput({ inputKey: field.key, inputSessionId: inputSessionId.current, selection: 'file' }).catch(() => null);
      if (brief !== reqId.current) return;
      const result = resolvePickerResult(raw, field);
      if (result.kind === 'failed') setPickerError(result.message);
      if (result.kind === 'bound') {
        inputSessionId.current = result.inputSessionId;
        const next: VerifiedArtifact = {
          ...result.binding,
          inputSessionId: result.inputSessionId,
          inputType,
        };
        const duplicate = artifacts.some((artifact) => artifact.artifactId === next.artifactId && artifact.sha256 === next.sha256);
        const nextArtifacts = duplicate
          ? artifacts.map((artifact) => artifact.artifactId === next.artifactId && artifact.sha256 === next.sha256
            ? { ...artifact, inputType: next.inputType }
            : artifact)
          : [...artifacts, next];
        if (replan) {
          setArtifacts(nextArtifacts);
          // The verified input changes the canonical OutcomeIntent. A prepare
          // idempotency key is bound to one exact intent, so reusing the key
          // from the input-free recommendation is correctly refused by the
          // Backend as an integrity violation.
          prepareIdempotencyKey.current = undefined;
          await requestPlan(selectedTask, nextArtifacts);
        } else if (!duplicate) {
          resetPlan(true);
          setArtifacts(nextArtifacts);
        }
      }
    } finally {
      pickerInFlight.current = false;
      pendingInputKey.current = null;
      activeVerificationOperation.current = null;
      setPicking(false);
      setVerificationProgress(null);
      setCancelingVerification(false);
    }
  }

  async function cancelVerification() {
    const operationId = activeVerificationOperation.current;
    const bridge = desktopBridge();
    if (!operationId || !bridge?.cancelRunInputVerification || cancelingVerification) return;
    setCancelingVerification(true);
    const result = await bridge.cancelRunInputVerification(operationId).catch(() => null);
    if (!result?.ok) {
      setPickerError(result?.error || 'Tukido Desktop could not cancel this verification.');
      setCancelingVerification(false);
    }
  }

  async function requestPlan(choice = selectedTask, artifactOverride = artifacts) {
    if (team.blocked || prepareInFlight.current !== null) return;
    const instructionsForRequest = canonicalOutcomeText(runInstructions);
    const goalForRequest = canonicalOutcomeText(goal);
    if (goalForRequest.length > MAX_OUTCOME_GOAL) {
      setStartError(`Outcome must be at most ${MAX_OUTCOME_GOAL.toLocaleString()} characters.`);
      return;
    }
    if (instructionsForRequest.length > MAX_RUN_INSTRUCTIONS) {
      setStartError(`Run instructions must be at most ${MAX_RUN_INSTRUCTIONS.toLocaleString()} characters.`);
      return;
    }
    const mine = (reqId.current += 1);
    prepareInFlight.current = mine;
    const current = () => mine === reqId.current;
    setSelectedTask(choice);
    setPlan({ phase: 'planning' });
    setStartError(null);
    prepareIdempotencyKey.current ||= crypto.randomUUID();
    try {
      const res = await fetch('/api/outcome-productions', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          action: 'prepare', goal: goalForRequest,
          ...(instructionsForRequest ? { run_instructions: instructionsForRequest } : {}),
          quality,
          idempotency_key: prepareIdempotencyKey.current,
          deadline_at: deadline || null,
          max_budget_credits: parsedCredits,
          consequential_action_ceiling: { max_provider_calls: 0, max_spend_minor: 0, currency: 'USD' },
          input_references: artifactOverride.map((artifact) => ({
            kind: 'artifact', id: artifact.artifactId, digest: artifact.sha256,
            description: artifact.displayName, input_type: artifact.inputType,
            input_session_id: artifact.inputSessionId,
          })),
          ...(choice ? { clarification_task_key: choice.taskKey } : {}),
          ...(agentHandoff ? { agent_handoff: agentHandoff } : {}),
        }),
      });
      const body = await res.json().catch(() => null);
      if (!current()) return;
      if (!res.ok && res.status >= 400 && res.status < 500) {
        if (choice && body?.reason === 'invalid_clarification') {
          setPlan({ phase: 'invalid', message: TASK_CONFLICT });
          return;
        }
        const minimum = body?.minimumWorkCredits;
        const budget = body?.reason === 'budget_too_small_for_sequence'
          && Number.isSafeInteger(minimum) && minimum >= 2 && minimum <= 100000;
        setPlan({ phase: 'invalid', message: body && typeof body.error === 'string' ? body.error : 'That request was refused.',
          ...(budget ? { minimumWorkCredits: minimum } : {}) });
        return;
      }
      const outcome = res.ok ? parsePlanResponse(body, handoffAgents ?? []) : null;
      if (choice && (outcome?.kind === 'clarification_required'
        || (outcome?.kind === 'needs_input' && outcome.taskKey !== choice.taskKey)
        || (outcome?.kind === 'plan' && !retainsTaskChoice(choice, body.intent, outcome.plan)))) {
        setPlan({ phase: 'invalid', message: TASK_CONFLICT });
        return;
      }
      if (agentHandoff && outcome?.kind === 'clarification_required') {
        setPlan({ phase: 'invalid', message: 'Tukido couldn’t confirm the selected agent pair. Check your team and plan again.' });
        return;
      }
      if (outcome?.kind === 'plan') {
        if (outcome.intent.max_budget_credits !== parsedCredits || outcome.intent.consequential_action_ceiling.max_spend_minor !== 0
            || outcome.intent.consequential_action_ceiling.max_provider_calls !== 0) {
          setPlan({ phase: 'invalid', message: 'The plan did not retain your spending limits. Plan again before starting.' });
          return;
        }
        const selected = artifactOverride.filter(file => !isStandardOutcomeInput(file.inputType));
        const returned = outcome.intent.input_references.filter(ref => !isStandardOutcomeInput(ref.input_type));
        if (selected.length !== returned.length || selected.some(file => !returned.some(ref =>
          ref.input_type === file.inputType && ref.id === file.artifactId && ref.digest === file.sha256
          && ref.input_session_id === file.inputSessionId))) {
          setPlan({ phase: 'invalid', message: 'The plan did not retain your verified inputs. Check the files and plan again.' });
          return;
        }
        if (outcome.plan.unresolved_missing_assets.some(item => !isStandardOutcomeInput(item.kind))) void loadHandoffAgents();
      }
      if (outcome?.kind === 'plan' && (
        outcome.intent.goal !== goalForRequest
        || (outcome.intent.run_instructions || '') !== instructionsForRequest
        || JSON.stringify(outcome.intent.agent_handoff) !== JSON.stringify(agentHandoff)
      )) {
        setPlan({ phase: 'invalid', message: 'The prepared plan did not retain the exact run instructions. Plan again before starting.' });
        return;
      }
      if (outcome?.kind === 'plan') setPlannedRunInstructions(instructionsForRequest);
      setPlan(outcome ? { phase: 'plan', outcome } : { phase: 'unavailable', message: UNAVAILABLE_COPY });
    } catch {
      if (current()) setPlan({ phase: 'unavailable', message: UNAVAILABLE_COPY });
    } finally {
      if (prepareInFlight.current === mine) prepareInFlight.current = null;
    }
  }

  async function provideMissingInput(kind: string) {
    if (runInstructionsError) {
      setStartError(runInstructionsError);
      return;
    }
    if (!isOutcomeInputKey(kind) || (!isStandardOutcomeInput(kind) && !missingLabels.has(kind))) {
      setStartError('This input could not be verified for the planned agent. Check the agent and plan again.');
      return;
    }
    await addArtifact(kind, true);
  }

  async function applyRunInstructions() {
    if (runInstructionsError) {
      setStartError(runInstructionsError);
      return;
    }
    prepareIdempotencyKey.current = undefined;
    await requestPlan();
  }

  function updateRunInstructions(value: string) {
    setRunInstructions(value);
    setStartError(null);
  }

  async function startProduction() {
    if (team.blocked || startInFlight.current || instructionsDirty || runInstructionsError
      || plan.phase !== 'plan' || plan.outcome.kind !== 'plan') return;
    startInFlight.current = true;
    const selected = plan.outcome;
    const mine = reqId.current;
    const current = () => mine === reqId.current;
    setStarting(true);
    setStartError(null);
    try {
      const result = await startOutcomePlan(selected.productionId, selected.plan.digest);
      if (result.confirmed) {
        if (current()) {setGoal(''); setRunInstructions('');}
        router.push(`/runs/productions/${selected.productionId}`);
        return;
      }
      if (!current()) return;
      if (result.stale) {
        setPlan({ phase: 'invalid', message: 'That plan is no longer current. Plan again to get a fresh one.' });
      } else {
        setStartError(result.refusal || UNCONFIRMED_START_COPY);
      }
    } catch (error) {
      if (current()) setStartError(productionStartMessage(error, UNCONFIRMED_START_COPY));
    } finally {
      startInFlight.current = false;
      setStarting(false);
    }
  }

  const options = <>
        <fieldset>
          <legend className="text-secondary font-medium text-ink-200">Quality</legend>
          <div className="mt-1.5 grid sm:grid-cols-3 gap-2">{OUTCOME_QUALITIES.map((option) => (
            <label key={option.value} className={`rounded-lg border px-3 py-2.5 cursor-pointer ${quality === option.value ? 'border-brand-500 bg-brand-500/5' : 'border-ink-700 hover:border-ink-500'}`}>
              <span className="flex items-center gap-2"><input type="radio" name="outcome-quality" value={option.value} checked={quality === option.value} onChange={() => editQuality(option.value)} /><span className="text-secondary text-ink-100">{option.label}</span></span>
              <span className="block text-secondary text-ink-500 mt-1">{option.hint}</span>
            </label>
          ))}</div>
        </fieldset>

        <div className="grid sm:grid-cols-2 gap-4">
          <div><label htmlFor="outcome-deadline" className="block text-ui font-medium text-ink-200">Deadline <span className="text-ink-500 font-normal">(optional)</span></label><input id="outcome-deadline" type="datetime-local" value={deadline} onChange={(event) => editDeadline(event.target.value)} className="mt-1.5 w-full rounded-lg bg-ink-900 border border-ink-700 px-4 py-2.5 text-ui text-ink-50" /></div>
          <div><label htmlFor="outcome-budget" className="block text-ui font-medium text-ink-200">Work credit limit</label><input id="outcome-budget" type="number" min={minimumWorkCredits} max={100000} step={1} value={budgetCredits} onChange={(event) => editBudget(event.target.value)} className="mt-1.5 w-full rounded-lg bg-ink-900 border border-ink-700 px-4 py-2.5 text-ui text-ink-50" /><p className="text-secondary text-ink-500 mt-1">Each agent needs at least one Work credit. Paid-provider spending is capped at $0. The final cost is unknown.</p></div>
        </div>
  </>;

  const clarification = plan.phase === 'plan' && plan.outcome.kind === 'clarification_required' ? plan.outcome.clarification : null;
  const resultReady = !!clarification || plan.phase === 'plan' && plan.outcome.kind === 'plan';
  return (
    <div>
      <div className="workspace-columns" data-actions={!!clarification}>
      <details className="card max-w-3xl p-6 sm:p-8" open={!resultReady || undefined}>
      <summary hidden={!resultReady} className="cursor-pointer text-ui font-medium">Edit work brief</summary>
      <section aria-label="Work brief" className={resultReady ? 'pt-4' : undefined}>
      <h2 className="text-xl font-semibold tracking-tight text-ink-50">State the outcome</h2>
      <p className="text-reading text-ink-400 mt-1.5">Describe the result you need. Tukido can suggest a plan using your installed agents.</p>

      <div className="mt-5 space-y-4">
        <div>
          <label htmlFor="outcome-goal" className="block text-ui font-medium text-ink-200">What outcome do you need?</label>
          <textarea id="outcome-goal" value={goal} onChange={(event) => editGoal(event.target.value)} rows={3} maxLength={2000} placeholder="e.g. Use my approved video sections and editable project to produce a high-quality final master." className="mt-1.5 w-full rounded-lg bg-ink-900 border border-ink-700 px-4 py-3 text-ui text-ink-50 placeholder:text-ink-500 focus:outline-none focus:border-ink-500" />
        </div>

        <div>
          <span className="block text-secondary font-medium text-ink-200">Verified inputs</span>
          <p className="text-reading text-ink-500 mt-0.5">Optional. Tukido Desktop verifies each artifact; only its identity, digest, description, and input type are sent.</p>
          {artifacts.length > 0 && <ul className="mt-2 space-y-2">{artifacts.map((artifact) => (
            <li key={`${artifact.artifactId}-${artifact.sha256}`} className="flex flex-wrap items-center gap-2 text-secondary text-ink-300">
              <span className="truncate max-w-xs">{artifact.displayName}</span>
              <span className="rounded bg-ink-900 border border-ink-700 px-2 py-1 text-secondary">{agentInputs.get(artifact.inputType) ?? artifact.inputType.replaceAll('_', ' ')}</span>
              {artifact.storageMode === 'local_range_capability' && (
                <span className="basis-full text-secondary text-state-needs">Kept on its current drive — keep the drive connected and the file unchanged.</span>
              )}
              {artifact.storageMode === 'managed_copy' && (
                <span className="basis-full text-secondary text-ink-500">Copied into Tukido-managed storage for this run.</span>
              )}
              <button type="button" aria-label={`Remove ${artifact.displayName}`} onClick={() => editArtifacts(artifacts.filter((item) => item.artifactId !== artifact.artifactId))} className="text-ink-500 hover:text-ink-200">×</button>
            </li>
          ))}</ul>}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <select aria-label="Type of verified artifact to add" value={artifactType} onChange={(event) => setArtifactType(event.target.value as OutcomeInputType)} className="rounded bg-ink-900 border border-ink-700 px-2 py-1.5 text-ui text-ink-300">
              {OUTCOME_INPUT_TYPES.map((type) => <option key={type} value={type}>{type.replaceAll('_', ' ')}</option>)}
              {Array.from(agentInputs, ([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            {!handoffAgents && <button type="button" disabled={handoffLoad==='loading'} className="btn-outline" onClick={() => void loadHandoffAgents()}>
              {handoffLoad==='loading' ? 'Checking agent inputs…' : handoffLoad==='error' ? 'Retry agent inputs' : 'Show agent inputs'}
            </button>}
            <button type="button" onClick={() => addArtifact()} disabled={picking || artifacts.length >= MAX_ARTIFACTS} className="rounded-lg border border-ink-700 px-3 py-1.5 text-ui text-ink-300 disabled:opacity-50">{picking ? 'Verifying…' : 'Add verified artifact'}</button>
          </div>
          {handoffLoad === 'error' && <p role="status">Agent inputs could not be checked.</p>}
          {handoffAgents && !handoffAgents.some(agent => agent.inputs.some(input => !isStandardOutcomeInput(input.type)))
            && <p role="status">No additional file inputs are available.</p>}
          {invalidInput && <p role="status">Remove files that don’t match the selected agents before planning.</p>}
          {verificationSurface === 'inputs' && verificationProgress && (
            <RunInputVerificationProgress progress={verificationProgress} canceling={cancelingVerification} onCancel={cancelVerification} />
          )}
          {pickerError && <p role="status" className="mt-2 text-secondary text-state-fail">{pickerError}</p>}
        </div>

        <details><summary className="cursor-pointer text-ui">Work options</summary>
          <div className="mt-3 space-y-3">{options}
            <details onToggle={event=>{if(event.currentTarget.open)void loadHandoffAgents();}}>
              <summary className="cursor-pointer text-ui">Use two agents in order</summary>
              {handoffLoad==='loading'&&<p role="status">Checking your installed agents…</p>}
              {handoffLoad==='error'&&<button type="button" className="btn-outline" onClick={()=>void loadHandoffAgents()}>Retry checking agents</button>}
              {handoffAgents&&<div className="mt-2 space-y-2">
                <label className="block text-secondary">First agent
                  <select value={producerVersion} onChange={event=>{setConsumerInput('');edit(setProducerVersion)(event.target.value);}}
                    className="ml-2 rounded border border-ink-700 bg-ink-900 px-2 py-1">
                    <option value="">Choose automatically</option>
                    {handoffAgents.filter(agent=>handoffAgents.some(next=>next.familyId!==agent.familyId
                      && next.inputs.some(input=>agent.outputs.includes(input.type))))
                      .map(agent=><option key={agent.versionId} value={agent.versionId}>{agent.name}</option>)}
                  </select>
                </label>
                {producer&&<label className="block text-secondary">Next agent and its input
                  <select value={consumerInput} onChange={event=>edit(setConsumerInput)(event.target.value)}
                    className="ml-2 rounded border border-ink-700 bg-ink-900 px-2 py-1">
                    <option value="">Choose an agent</option>
                    {successors.map(({agent,input,value})=><option key={value} value={value}>{agent.name} · {input.label}</option>)}
                  </select>
                </label>}
                {supportsTeamReview && producer && successor && agentHandoff && <TeamReview
                  review={team.review} recheck={team.recheck} first={producer.name}
                  next={successor.agent.name} input={successor.input.label}/>}
                {producer && <button type="button" className="text-secondary underline"
                  onClick={() => { edit(setProducerVersion)(''); setConsumerInput(''); }}>Clear team selection</button>}
              </div>}
            </details>
          </div>
        </details>

        {needsWorkCredits && <div className="flex flex-wrap items-center gap-3">
          <p role="status" className="text-secondary">This plan needs at least {minimumWorkCredits} Work credits.</p>
          <button type="button" className="btn-outline" onClick={() => editBudget(String(minimumWorkCredits))}>
            Use {minimumWorkCredits} Work credits
          </button>
        </div>}
        {!resultReady && <button type="button" onClick={() => requestPlan()} disabled={!requestReady || picking || plan.phase === 'planning'} className="btn-primary">{plan.phase === 'planning' ? 'Planning…' : 'Plan this outcome'}</button>}
      </div>
      </section>
      </details>
      {clarification && <aside className="workspace-actions" aria-label="Planning decision">
        <WorkPageAction anchor="outcome-clarification" label="Start work" action="Answer the planning question"><section aria-label="Outcome clarification" className="workspace-decision" data-tone="needs">
          <h3 className="workspace-decision-heading">One question</h3>
          <p className="workspace-decision-copy">{clarification.question}</p>
          <p className="text-reading text-ink-400">Choose a task. Tukido will recommend an agent for it.</p>
          <div className="flex flex-wrap gap-2">{clarification.choices.map(choice => (
            <button key={choice.taskKey} type="button" disabled={team.blocked || picking} onClick={() => requestPlan(choice)} className="btn-outline">
              <span>{choice.label}</span>
              <span className="block text-secondary">{choice.outputTypes.map(type => type.replaceAll('_', ' ')).join(', ')}</span>
            </button>
          ))}</div>
        </section></WorkPageAction>
      </aside>}
      </div>

      {selectedTask && <div className="mt-4 flex flex-wrap items-center gap-3">
        <p role="status" aria-label="Selected task" className="text-reading">You chose {selectedTask.label}.</p>
        <button type="button" className="underline" disabled={picking || starting || plan.phase === 'planning'}
          onClick={() => resetPlan()}>Change task</button>
      </div>}
      {plan.phase === 'invalid' && !needsWorkCredits && <p role="status" className="mt-4 text-reading text-state-fail">{plan.message}</p>}
      {plan.phase === 'plan' && plan.outcome.kind === 'plan' && handoffLoad === 'error'
        && plan.outcome.plan.unresolved_missing_assets.some(item => !isStandardOutcomeInput(item.kind)) &&
        <p role="status">Agent inputs could not be checked. <button className="underline" type="button" onClick={() => void loadHandoffAgents()}>Check again</button></p>}
      {plan.phase === 'unavailable' && <div role="status" aria-label="Planning unavailable" className="mt-4 rounded-lg border border-amber-500/40 bg-amber-500/5 p-4"><p className="text-reading text-state-needs">{plan.message}</p></div>}
      {plan.phase === 'plan' && plan.outcome.kind !== 'clarification_required' && <div className="mt-5"><OutcomePlanCard inputLabels={missingLabels} outcome={plan.outcome} onStart={startProduction} onProvideInput={provideMissingInput} starting={starting} providingInput={picking} startError={startError} verificationProgress={verificationSurface === 'plan' ? verificationProgress : null} cancelingVerification={cancelingVerification} onCancelVerification={cancelVerification} runInstructions={runInstructions} onRunInstructionsChange={updateRunInstructions} instructionsDirty={instructionsDirty} instructionsError={runInstructionsError} onApplyRunInstructions={applyRunInstructions} savedPlanHref={plan.outcome.kind==='plan'?`/runs/productions/${plan.outcome.productionId}`:undefined} /></div>}
    </div>
  );
}
