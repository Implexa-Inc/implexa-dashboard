import { currentRunStep, type RunStep } from './run-state.ts';

export type RecoveryPresentation = {
  hasValidatedFinalOutput: boolean;
  runState: string | null | undefined;
  hasDeterministicContinuation: boolean;
};

export function unroutableRunHelp(output: string | null | undefined, agentSetupHref: string | null) {
  // Older Desktop versions sent several distinct blockers through one close reason.
  // Only known producer copy can select a specific screen. The link grants no access.
  const note = output?.trim().replace(/[‘’]/g, "'") ?? '';
  if (agentSetupHref && /^This run needs (?:[a-z_]+, )*Run commands on your computer(?:, [a-z_]+)*\. Open this agent's Setup and grant it for this agent; the grant remains until you revoke it\.$/.test(note)) {
    return {message: 'This run didn’t start because the agent needed permission to run commands. Open its Setup and review the required access, then return to this run.',
      actionLabel: 'Open agent setup', actionHref: agentSetupHref};
  }
  if (note === "This run needs an execution engine that isn't ready on this machine. Enable the required engine (or switch this agent's engine in Setup), then Continue to run it."
    || /^This run couldn't start: it needs an available execution engine, which isn't ready on this machine right now\.(?: Enable it \(or switch this agent's engine in Setup\), then Continue to run it\.)?$/.test(note)) {
    return {message: 'This run didn’t start because an AI engine wasn’t available at the time. Check Claude or Codex in AI engine settings, then return to this run.',
      actionLabel: 'Open AI engine settings', actionHref: '/settings/engines'};
  }
  return {message: 'Tukido flagged this run for review. Check its details before continuing.',
    actionLabel: 'Review continuation options', details: output?.trim().slice(0, 600) || undefined};
}

export function planningTimeoutIncident(value: unknown): {
  reference: string; checkpointRecorded: boolean; planningStageIndex: number | null; savedStageIndex: number | null;
} | null {
  if (!value || typeof value !== 'object') return null;
  const incident = value as Record<string, unknown>;
  if (incident.status !== 'recorded' || incident.stage !== 'planning' || incident.category !== 'database_timeout'
      || typeof incident.reference !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(incident.reference)
      || typeof incident.checkpointRecorded !== 'boolean') return null;
  const step = (index: unknown) => typeof index === 'number' && Number.isSafeInteger(index) && index > 0 && index <= 256 ? index : null;
  return { reference: incident.reference, checkpointRecorded: incident.checkpointRecorded,
    planningStageIndex: step(incident.planningStageIndex),
    savedStageIndex: incident.checkpointRecorded ? step(incident.savedStageIndex) : null };
}

export function closeReasonMessage(reason: string | null | undefined): string | null {
  if (reason === 'capability_setup_required:work_capture_target_unverified'
    || reason === 'capability_setup_required:work_capture_scope_invalid') {
    return 'Tukido couldn’t verify the selected Work delivery in this browser. Check the delivery and the Tukido browser sign-in before continuing.';
  }
  if (reason === 'capability_setup_required:attestation_unavailable') return 'Tukido could not verify setup on this Mac before starting the agent.';
  if (reason === 'capability_setup_required' || reason?.startsWith('capability_setup_required:')) {
    return 'Tukido paused this run before starting the agent because it could not verify the required setup.';
  }
  switch (reason) {
    case 'user_cancelled':
      return 'You stopped this run before it finished.';
    case 'manager_prelaunch_evidence_unavailable':
      return 'Tukido could not finish checking this agent’s coaching. Work did not start.';
    case 'exact_video_duration_mismatch':
      return 'The exported video did not match the exact duration in your brief.';
    case 'exact_video_duration_unverified':
      return 'Tukido could not verify that a final video matched the exact duration in your brief.';
    case 'continuation_successor_never_opened':
      return 'The continuation could not start. Earlier verified work is preserved.';
    case 'silence_ceiling_forced':
      return 'Tukido closed this run after a prolonged period without progress.';
    case 'orphaned_parent_gone':
      return 'Tukido closed the run after its routine was paused or removed.';
    case 'consequential_state_uncertain':
      return 'Tukido could not verify delivery. Check what was saved before starting another run.';
    case 'exit_code_nonzero':
      return 'The executor exited with an error.';
    case 'exit_signal':
      return 'The executor was stopped before it could finish.';
    case 'exit_timeout':
      return 'The executor reached its time limit.';
    case 'exit_clean_no_completion_signal':
      return 'The executor closed before reporting a result.';
    default:
      return null;
  }
}

export function workCaptureBlocker(note: string | null | undefined): {message: string; openSetup?: true} | null {
  const reason = note?.trimStart().match(/^(work_capture_[a-z_]+):/)?.[1];
  switch (reason) {
    case 'work_capture_page_not_approved':
      return {message:'Tukido blocked a page outside the approved capture screens. Use the approved Marketplace or select the intended Work delivery before trying again.'};
    case 'work_capture_target_unverified':
      return {message:'Tukido couldn’t verify the selected Work delivery in the Agent browser. Check that the delivery is still available and that you’re signed in to the same Tukido account.',openSetup:true};
    case 'work_capture_browser_unavailable':
      return {message:'Tukido couldn’t reopen an approved capture screen in the Agent browser. Open the agent’s Setup and verify its Tukido browser sign-in before trying again.',openSetup:true};
    case 'work_capture_view_changed':
      return {message:'The approved screen changed before Tukido could capture it. Reopen the intended screen in the Agent browser before trying again.'};
    case 'work_capture_tool_failed':
      return {message:'Tukido couldn’t capture the approved screen. Check the agent’s browser setup and the details in this run before trying again.',openSetup:true};
    default:
      return /^local_tool_failed: the previously healthy managed Tukido browser stopped responding to click, navigation and snapshot\./.test(note?.trimStart() ?? '')
        ? {message:'Studio signed in, then couldn’t open an approved capture screen. Review the capture details before trying again.'}
        : null;
  }
}

export function stoppedRunMessage({ explanation, steps, note }: {
  explanation: string | null; steps: readonly RunStep[]; note?: string | null;
}): string | null {
  const captureBlocker = workCaptureBlocker(note);
  if (explanation && (!captureBlocker || explanation !== closeReasonMessage('exit_code_nonzero'))) return explanation;
  const step = currentRunStep(steps);
  const position = step ? steps.indexOf(step) : -1;
  const stage = step && (step.status !== 'pending' || position > 0)
    ? `This run stopped ${step.status === 'pending' ? 'before' : 'at'} step ${position + 1} of ${steps.length}.`
    : null;
  if (captureBlocker) return stage ? `${stage} ${captureBlocker.message}` : captureBlocker.message;
  // Translate only the recognized report. Keep free-form diagnostics on the run trace.
  if (typeof note === 'string' && /^synthetic_qa_delivery_unverified:\s/.test(note.trimStart())) {
    const reason = 'The agent reported that it couldn’t verify a clearly labeled test delivery to capture. Prepare a labeled test delivery before trying again.';
    return stage ? `${stage} ${reason}` : reason;
  }
  return stage;
}

export function recoveredResultWarning(reason: string | null, steps: RunStep[]): string | null {
  if (reason !== 'owner_verified_export' && reason !== 'user_finalized_recovered'
    && reason !== 'user_finalized_brokered_recovered_artifact') return null;

  const failed = steps.find(step => step.status === 'failed' && step.label)?.label;
  const unfinished = steps.find(step => step.status === 'running' && step.label)?.label;
  if (failed) return `The run reported a failure at “${failed}.” The saved output was recovered.`;
  if (unfinished) return `The run was still working on “${unfinished}.” The saved output was recovered.`;
  return 'The run did not complete its normal delivery. The saved output was recovered.';
}

export function recoveredArtifactHeadline(input: RecoveryPresentation): string | null {
  if (!input.hasValidatedFinalOutput) return null;
  if (input.runState === 'failed' || input.runState === 'stalled') {
    return 'A validated final output was recovered from this run';
  }
  return null;
}

export function runProblemHeadline(input: RecoveryPresentation, failed: boolean): string {
  if (recoveredArtifactHeadline(input)) return 'The execution ended, but its verified result is available';
  if (input.hasDeterministicContinuation) return 'This run has a verified recovery path';
  return failed ? 'This run did not finish' : 'Progress interrupted';
}

export function suppressDuplicateRetry(input: RecoveryPresentation): boolean {
  return input.hasValidatedFinalOutput || input.hasDeterministicContinuation;
}
