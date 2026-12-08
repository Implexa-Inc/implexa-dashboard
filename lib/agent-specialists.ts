import { canStartPlan, parsePlanResponse, startOutcomePlan } from './outcome-production.ts';
import type { ArtifactBinding, WorkflowInputContract } from './workflow-input-contract.ts';

export type SpecialistOption = { agentId: string; name: string; slot: string; connected: boolean } & (
  { available: true; versionId: string } | { available: false; versionId: null }
);

export function acceptsSpecialist(contract: WorkflowInputContract | null) {
  const required = contract?.fields.filter(field => field.required);
  if (required?.length !== 1 || required[0].key !== 'presenter_video'
      || required[0].kind !== 'file' || required[0].cardinality !== 'one') return false;
  return contract?.fields.some(field => !field.required && field.kind === 'file'
    && field.cardinality === 'one' && ['map_clip', 'project_bundle'].includes(field.key)) ?? false;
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
  if (!Array.isArray(payload.options)) throw new Error('Connected agents could not be checked.');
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
  const payload = await specialistAction({
    action: 'prepare', idempotency_key: idempotencyKey, goal: `Complete the video using ${name}.`,
    ...(note ? { run_instructions: note } : {}),
    quality: 'balanced', max_budget_credits: 100,
    consequential_action_ceiling: { max_provider_calls: 0, max_spend_minor: 0, currency: 'USD' },
    input_references: [{
      kind: 'artifact', id: input.artifactId, digest: input.sha256,
      description: input.displayName, input_type: 'presenter_video', input_session_id: inputSessionId,
    }],
    specialists: { primary_version_id: primaryVersionId, version_ids: selected },
  });
  const outcome = parsePlanResponse(payload);
  const handoff = outcome?.kind === 'plan' ? outcome.intent.agent_handoff : undefined;
  if (outcome?.kind !== 'plan' || handoff?.consumer_version_id !== primaryVersionId
      || JSON.stringify(handoff.specialist_version_ids) !== JSON.stringify(selected)
      || !canStartPlan(outcome.plan)) {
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
