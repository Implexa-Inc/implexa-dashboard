import { canStartPlan, parsePlanResponse, startOutcomePlan } from './outcome-production.ts';
import type { ArtifactBinding, WorkflowInputContract } from './workflow-input-contract.ts';

export type SpecialistOption = { agentId: string; name: string; slot: string; connected: boolean } & (
  { available: true; versionId: string; slug: string; slotKey: string } | { available: false; versionId: null }
);

export function acceptsSpecialist(contract: WorkflowInputContract | null) {
  const required = contract?.fields.filter(field => field.required);
  if (required?.length !== 1 || required[0].key !== 'presenter_video'
      || required[0].kind !== 'file' || required[0].cardinality !== 'one') return false;
  return contract?.fields.some(field => !field.required && field.kind === 'file'
    && field.cardinality === 'one' && (['map_clip', 'project_bundle'].includes(field.key)
      || /^specialist_[a-z0-9]+(?:_[a-z0-9]+)*_clip$/.test(field.key))) ?? false;
}

export async function specialistAction(body: Record<string, unknown>) {
  const response = await fetch('/api/outcome-productions', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.ok !== true) {
    throw new Error(typeof payload?.error === 'string' ? payload.error : 'Tukido could not confirm this action. Try again.');
  }
  return payload;
}

export async function loadSpecialists(primaryVersionId: string): Promise<SpecialistOption[]> {
  const payload = await specialistAction({ action: 'specialists', primaryVersionId });
  if (!Array.isArray(payload.options) || payload.options.some((option: SpecialistOption) =>
    !option || (option.available && (typeof option.slug !== 'string' || typeof option.slotKey !== 'string')))) {
    throw new Error('Connected agents could not be checked.');
  }
  return payload.options;
}

export async function setSpecialist(primaryVersionId: string, specialistId: string, connected: boolean) {
  await specialistAction({ action: 'connect_specialist', primaryVersionId, specialistId, connected });
}

export type SpecialistRunPlan = { productionId: string; digest: string };

export async function runWithSpecialists({
  primaryVersionId, versions, name, input, inputSessionId, note, idempotencyKey, prepared, rememberPlan,
}: {
  primaryVersionId: string; versions: string[]; name: string; input: ArtifactBinding;
  inputSessionId: string; note?: string; idempotencyKey: string;
  prepared?: SpecialistRunPlan;
  rememberPlan: (plan: SpecialistRunPlan) => void;
}) {
  if (prepared) return startSpecialistPlan(prepared);
  const selected = [...versions].sort();
  const direction = note?.trim().replace(/\s+/g, ' ') || '';
  const payload = await specialistAction({
    action: 'prepare', idempotency_key: idempotencyKey, goal: `Complete the video using ${name}.`,
    ...(direction ? { run_instructions: direction } : {}),
    quality: 'balanced', max_budget_credits: 100,
    consequential_action_ceiling: { max_provider_calls: 0, max_spend_minor: 0, currency: 'USD' },
    input_references: [{
      kind: 'artifact', id: input.artifactId, digest: input.sha256,
      description: input.displayName, input_type: 'presenter_video', input_session_id: inputSessionId,
    }],
    specialists: { primary_version_id: primaryVersionId, version_ids: selected },
  });
  const outcome = parsePlanResponse(payload);
  if (outcome?.kind === 'plan' && (outcome.intent.run_instructions ?? '') !== direction) {
    throw new Error('Tukido couldn’t confirm your creative direction. Review the note and try again.');
  }
  const single = outcome?.kind === 'plan' ? outcome.intent.agent_handoff : undefined;
  const handoffs = outcome?.kind === 'plan' ? outcome.intent.specialist_handoffs : undefined;
  const exact = selected.length === 1
    ? single?.consumer_version_id === primaryVersionId && single.producer_version_id === selected[0]
      && single.specialist_version_ids?.length === 1
    : handoffs?.length === selected.length && handoffs.every((handoff, ordinal) =>
      handoff.consumer_version_id === primaryVersionId && handoff.producer_version_id === selected[ordinal]);
  if (outcome?.kind !== 'plan' || !exact || !canStartPlan(outcome.plan)) {
    throw new Error('Tukido could not prepare this run with the selected specialists.');
  }
  const plan = { productionId: outcome.productionId, digest: outcome.plan.digest };
  rememberPlan(plan);
  return startSpecialistPlan(plan);
}

async function startSpecialistPlan(plan: SpecialistRunPlan) {
  const started = await startOutcomePlan(plan.productionId, plan.digest);
  if (!started.confirmed) throw new Error(started.refusal || 'Start could not be confirmed. Try again with the same selection.');
  return plan.productionId;
}
