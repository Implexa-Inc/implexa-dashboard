'use client';

import {
  canStartPlan, formatMinor, PRODUCTION_REVIEW_NOTICE,
  type NoEligible, type OutcomeIntent, type OutcomePlan, type PlanOutcome,
} from '@/lib/outcome-production';
import type { RunInputProgress } from './run-attachments';
import {WorkPageAction} from './tukido-chat-context';
import RunInputVerificationProgress from './run-input-verification-progress';

function NoEligiblePanel({ noEligible }: { noEligible: NoEligible }) {
  return (
    <section role="status" aria-label="No eligible agent" className="card p-5 border-amber-500/40">
      <h3 className="text-ui font-semibold text-state-needs">No eligible agent for this outcome</h3>
      <p className="text-reading text-ink-300 mt-1">{noEligible.message}</p>
      {noEligible.exclusions.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {noEligible.exclusions.map((x) => (
            <li key={`${x.agentName}-${x.reasonCode}`} className="text-secondary text-ink-400">
              <span className="text-ink-200">{x.agentName}</span> — {x.detail}
            </li>
          ))}
        </ul>
      )}
      <p className="text-secondary text-ink-500 mt-3">Nothing was started and nothing will run.</p>
    </section>
  );
}

function humanize(value: string) {
  return value.replaceAll('_', ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function nodePurpose(node: OutcomePlan['nodes'][number], final: boolean) {
  const outputs = node.agent?.output_types || [];
  if (final) return `Delivers the final ${outputs.map(humanize).join(' and ') || 'outcome'}.`;
  return `Creates ${outputs.map(humanize).join(' and ') || 'the working material'} for the next agent.`;
}

function inputSummary(node: OutcomePlan['nodes'][number], plan: OutcomePlan, inputLabels?: ReadonlyMap<string, string>) {
  const required = node.agent?.required_input_types || [];
  if (required.length === 0) return 'No required input';
  const producedEarlier = new Map<string, number>();
  for (const earlier of plan.nodes.slice(0, node.ordinal)) {
    for (const output of earlier.agent?.output_types || []) producedEarlier.set(output, earlier.ordinal + 1);
  }
  const unresolved = new Set(plan.unresolved_missing_assets.map((item) => item.kind));
  return required.map((input) => {
    const sourceStep = producedEarlier.get(input);
    const label = inputLabels?.get(input) ?? humanize(input);
    if (sourceStep) return `${label} (from step ${sourceStep})`;
    if (unresolved.has(input)) return `${label} (you provide)`;
    return `${label} (provided)`;
  }).join(', ');
}

function PlanBody({ intent, plan, onStart, onProvideInput, starting, providingInput, startError, verificationProgress, cancelingVerification, onCancelVerification, runInstructions, onRunInstructionsChange, instructionsDirty, instructionsError, onApplyRunInstructions, savedPlanHref, inputLabels }: {
  intent: OutcomeIntent;
  plan: OutcomePlan;
  onStart: () => void;
  onProvideInput: (kind: string) => void;
  starting: boolean;
  providingInput: boolean;
  startError: React.ReactNode;
  verificationProgress?: RunInputProgress | null;
  cancelingVerification?: boolean;
  onCancelVerification?: () => void;
  runInstructions: string;
  onRunInstructionsChange: (value: string) => void;
  instructionsDirty: boolean;
  instructionsError: string | null;
  onApplyRunInstructions: () => void;
  savedPlanHref?: string;
  inputLabels?: ReadonlyMap<string, string>;
}) {
  const setup = plan.pairSetup;
  const startable = canStartPlan(plan) && !instructionsDirty && !instructionsError;
  const ceiling = intent.consequential_action_ceiling;
  const missingInputs = plan.unresolved_missing_assets.length > 0;
  const canApplyInstructions = !instructionsError && instructionsDirty && !missingInputs;
  const hasAction = missingInputs || startable || canApplyInstructions;
  const savedPlanLink = savedPlanHref && <a href={savedPlanHref} className="workspace-decision-link">Open saved plan</a>;
  return (
    <section aria-label="Recommended plan" className="workspace-columns" data-actions={hasAction}>
      <div className="card p-5">
      <div className="flex items-baseline justify-between gap-3">
        <div>
          <h3 className="text-ui font-semibold text-ink-50">Recommended {plan.nodes.length === 1 ? 'agent' : 'agent chain'}</h3>
          <p className="text-secondary text-ink-400 mt-1">
            {plan.nodes.length === 1 ? 'One agent can deliver this outcome.' : `${plan.nodes.length} agents will work in this order.`}
          </p>
        </div>
      </div>

      <ol className="mt-4 space-y-3" aria-label="Agent chain">
        {plan.nodes.map((node) => (
          <li key={node.workflow_version_id} className="border border-ink-800 rounded-lg p-4">
            <div className="flex items-baseline justify-between gap-3">
              <div className="text-secondary font-medium text-ink-100">
                {node.ordinal + 1}. {node.agent?.name || node.slug || `Agent ${node.workflow_id.slice(0, 8)}`}
              </div>
              <span className="text-secondary text-ink-400">Up to {node.budget_credits.toLocaleString()} Work credits</span>
            </div>
            <p className="text-reading text-ink-300 mt-2">
              {nodePurpose(node, node.ordinal === plan.nodes.length - 1)}
            </p>
            {node.agent && (
              <div className="mt-3 grid gap-2 sm:grid-cols-2 text-secondary">
                <p className="text-ink-400"><span className="text-ink-200">Needs:</span> {inputSummary(node, plan, inputLabels)}</p>
                <p className="text-ink-400"><span className="text-ink-200">Produces:</span> {node.agent.output_types.map(humanize).join(', ')}</p>
              </div>
            )}
            <p className="text-reading text-ink-500 mt-3">
              Up to {Math.round(node.max_duration_ms / 60000)} min · {node.max_retries} {node.max_retries === 1 ? 'retry' : 'retries'} · {node.max_invocations.toLocaleString()} invocations maximum
            </p>
          </li>
        ))}
      </ol>

      {intent.agent_handoff && !intent.agent_handoff.specialist_version_ids && (
        <section aria-label="Combination checks" className="mt-4 space-y-2 rounded-lg border border-ink-800 p-4 text-secondary text-ink-300">
          <h4 className="font-medium text-ink-200">Before you use this pair</h4>
          <p>{setup
            ? setup.resources === 'checked'
              ? 'Both agents met their computer requirements when this plan was prepared.'
              : 'Desktop reported compatible tools for both agents. Other resource requirements are unspecified.'
            : 'Check both agents in Setup on the computer holding your file.'}</p>
          {setup?.commands && <p>Command access is enabled for this plan. Check each agent’s permissions in Setup.</p>}
          {setup?.hub && <p>The local Hugging Face tools include MNIST-12 for single-digit PNGs and Color Palette Generator for RGB lists. Check the input and command access in Setup.</p>}
          {setup?.matting && <p>PeterL1n/RobustVideoMatting uses the MobileNetV3 model. Review its GPL-3.0 repository license and model terms. The cut needs one H.264 video and one AAC track in MP4. Desktop checks the actual streams.</p>}
          <p>{setup?.destinationReview === 'external_access_declared' && 'This pair declares access to external tools or sites. '}Local-only processing is unverified. Check where data can go before sharing a sensitive file.</p>
          <p>For a first test, choose a small sample you can share. Review the handoff, finished result and Judge verdict in Work before reusing this pair.</p>
        </section>
      )}

      <div className="mt-4 rounded-lg border border-ink-800 p-4">
        <p className="text-secondary font-medium text-ink-200">Plan limits</p>
        <ul className="mt-2 space-y-1 text-secondary text-ink-300">
          <li>Planning budget: {plan.budget.max_budget_credits.toLocaleString()} credits</li>
          <li>Provider calls: {ceiling.max_provider_calls.toLocaleString()} maximum</li>
          <li>Consequential spend: {formatMinor(ceiling.max_spend_minor, ceiling.currency)} maximum</li>
          <li>Up to {plan.stop_conditions.max_nodes} agents, one at a time</li>
        </ul>
        <p className="mt-2 text-secondary">These are limits. The final charge is unknown until the work settles.</p>
        <details className="mt-3 text-secondary text-ink-500"><summary>Plan details</summary>
          {plan.scorer_version} · plan {plan.digest.slice(0, 12)}
        </details>
      </div>

      <div className="mt-4 rounded-lg border border-ink-800 p-4">
        <label htmlFor="outcome-run-instructions" className="text-ui font-medium text-ink-200">
          Run instructions <span className="font-normal text-ink-500">(optional)</span>
        </label>
        <p className="text-secondary text-ink-500 mt-1">Add direction for this production only. It will be bound into the plan and sent to every agent in the chain.</p>
        <textarea
          id="outcome-run-instructions"
          value={runInstructions}
          onChange={(event) => onRunInstructionsChange(event.target.value)}
          disabled={providingInput || starting}
          rows={3}
          maxLength={2000}
          placeholder="e.g. Keep the final video 16:9, use cinematic pacing, and cite sourced visuals."
          className="mt-2 w-full rounded-lg bg-ink-900 border border-ink-700 px-3 py-2.5 text-ui text-ink-50 placeholder:text-ink-500 focus:outline-none focus:border-ink-500 disabled:opacity-50"
        />
        {instructionsError && <p role="status" className="mt-2 text-secondary text-state-fail">{instructionsError}</p>}
        {!instructionsError && instructionsDirty && plan.unresolved_missing_assets.length > 0 && (
          <p className="mt-2 text-secondary text-state-needs">These instructions will be bound when you add the required input.</p>
        )}
        {!instructionsDirty && runInstructions.trim() && <p className="mt-2 text-secondary text-state-ok">Included in this plan.</p>}
      </div>

      {!hasAction && <div className="mt-4 text-secondary text-ink-400">
        <p>This plan cannot start yet.</p>
        {startError && <p role="status" className="text-state-fail">{startError}</p>}
        {savedPlanLink}
      </div>}
      </div>
      {hasAction && <aside className="workspace-actions" aria-label="Plan actions">
      <WorkPageAction anchor="outcome-plan-action" label="Work plan" action={missingInputs ? 'Add the required input' : canApplyInstructions ? 'Apply instructions to plan' : 'View the plan'}>
      <div className="workspace-decision" data-tone={missingInputs?'needs':undefined}>
        <h3 className="workspace-decision-heading">{missingInputs ? 'Add the required inputs' : startable ? 'Ready to start' : 'Update the plan'}</h3>
      {missingInputs && (
        <div role="status" aria-label="Missing inputs">
          <p className="workspace-decision-copy">Add these files before the plan can start.</p>
          {plan.unresolved_missing_assets.map((item) => (
            <div key={`${item.kind}-${item.description}`} className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <p className="text-secondary text-ink-300">{inputLabels?.get(item.kind) ?? item.description}</p>
              <button
                type="button"
                onClick={() => onProvideInput(item.kind)}
                disabled={providingInput || !!instructionsError}
                className="rounded-lg border border-amber-500/50 px-3 py-2 text-ui font-medium text-state-needs hover:border-amber-400 disabled:opacity-50"
              >
                {providingInput ? 'Verifying…' : `Add ${inputLabels?.get(item.kind) ?? humanize(item.kind)}`}
              </button>
            </div>
          ))}
          {verificationProgress && onCancelVerification && (
            <RunInputVerificationProgress progress={verificationProgress} canceling={!!cancelingVerification} onCancel={onCancelVerification} />
          )}
        </div>
      )}

      {startError && <p role="status" className="mt-3 text-reading text-state-fail">{startError}</p>}
      {startable && <p className="workspace-decision-copy">{PRODUCTION_REVIEW_NOTICE}</p>}
      {startable && <button type="button" onClick={onStart} disabled={starting} className="btn-primary">{starting ? 'Starting…' : 'Start production'}</button>}
      {canApplyInstructions && <button type="button" onClick={onApplyRunInstructions} className="btn-primary">Apply instructions to plan</button>}
      {savedPlanLink}
      </div>
      </WorkPageAction>
      </aside>}
    </section>
  );
}

export default function OutcomePlanCard({ outcome, onStart, onProvideInput, starting, providingInput, startError, verificationProgress, cancelingVerification, onCancelVerification, runInstructions, onRunInstructionsChange, instructionsDirty, instructionsError, onApplyRunInstructions, savedPlanHref, inputLabels }: {
  outcome: PlanOutcome;
  onStart: () => void;
  onProvideInput: (kind: string) => void;
  starting: boolean;
  providingInput: boolean;
  startError: React.ReactNode;
  verificationProgress?: RunInputProgress | null;
  cancelingVerification?: boolean;
  onCancelVerification?: () => void;
  runInstructions: string;
  onRunInstructionsChange: (value: string) => void;
  instructionsDirty: boolean;
  instructionsError: string | null;
  onApplyRunInstructions: () => void;
  savedPlanHref?: string;
  inputLabels?: ReadonlyMap<string, string>;
}) {
  if (outcome.kind === 'no_eligible') return <NoEligiblePanel noEligible={outcome.noEligible} />;
  if (outcome.kind === 'no_match') {
    return <section role="status" aria-label="No matching outcome" className="card p-5 border-amber-500/40"><h3 className="text-ui font-semibold text-state-needs">No matching outcome</h3><p className="text-reading text-ink-300 mt-1">{outcome.message}</p></section>;
  }
  if (outcome.kind === 'needs_input') {
    return <section role="status" aria-label="Input required" className="card p-5 border-amber-500/40"><h3 className="text-ui font-semibold text-state-needs">One input is still needed</h3><p className="text-reading text-ink-300 mt-1">{outcome.question}</p><p className="text-secondary text-ink-500 mt-3">Add a verified artifact above and label it as {outcome.missingInputTypes.join(' or ')}. Nothing was started.</p></section>;
  }
  if (outcome.kind !== 'plan') return null;
  return <PlanBody inputLabels={inputLabels} intent={outcome.intent} plan={outcome.plan} onStart={onStart} onProvideInput={onProvideInput} starting={starting} providingInput={providingInput} startError={startError} verificationProgress={verificationProgress} cancelingVerification={cancelingVerification} onCancelVerification={onCancelVerification} runInstructions={runInstructions} onRunInstructionsChange={onRunInstructionsChange} instructionsDirty={instructionsDirty} instructionsError={instructionsError} onApplyRunInstructions={onApplyRunInstructions} savedPlanHref={savedPlanHref} />;
}
