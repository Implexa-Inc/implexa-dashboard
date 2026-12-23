import { canStartPlan, declaredSpecialistInputs, isStandardOutcomeInput, parseHandoffAgents, parsePlanResponse, parseWorkTerms, startOutcomePlan } from './outcome-production.ts';
import type { ArtifactBinding, WorkflowInputContract } from './workflow-input-contract.ts';

export type SpecialistOption = { agentId: string; name: string; slot: string; connected: boolean } & (
  { available: true; versionId: string; slug: string; slotKey: string } | { available: false; versionId: null }
);

function specialistSlot(key: string) {
  return ['map_clip', 'project_bundle'].includes(key) || (key.length <= 64
    && /^specialist_[a-z0-9]+(?:_[a-z0-9]+)*_(?:clip|pdf|csv|xlsx|pptx)$/.test(key));
}

export function specialistSource(contract: WorkflowInputContract | null) {
  const required = contract?.fields.filter(field => field.required);
  if (required?.length !== 1) return null;
  const [source] = required;
  if (source.kind !== 'file' || source.cardinality !== 'one' || specialistSlot(source.key)
      || source.accessKey || source.accept?.directorySnapshot || source.accept?.mutable) return null;
  return contract?.fields.some(field => !field.required && field.kind === 'file'
    && field.cardinality === 'one' && specialistSlot(field.key)) ? source : null;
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

export type SpecialistWorkTerms = Array<ReturnType<typeof parseWorkTerms>>;
export async function loadSpecialists(primaryVersionId: string): Promise<{options: SpecialistOption[]; terms: SpecialistWorkTerms}> {
  const payload = await specialistAction({ action: 'specialists', primaryVersionId });
  if ((payload.primaryVersionId !== undefined && payload.primaryVersionId !== primaryVersionId)
      || !Array.isArray(payload.options) || payload.options.some((option: SpecialistOption) =>
        !option || typeof option.agentId !== 'string' || typeof option.name !== 'string' || typeof option.slot !== 'string'
        || typeof option.connected !== 'boolean' || typeof option.available !== 'boolean'
        || (option.available && (typeof option.slug !== 'string' || typeof option.slotKey !== 'string'
          || typeof option.versionId !== 'string' || option.versionId === primaryVersionId))
        || (!option.available && option.versionId !== null))) {
    throw new Error('Connected agents could not be checked.');
  }
  const terms = payload.primaryVersionId === primaryVersionId && Array.isArray(payload.workTermsBySpecialist)
    ? payload.workTermsBySpecialist.slice(0, 10).map((raw: unknown, index: number) => parseWorkTerms(raw, index + 2)) : [];
  return { options: payload.options, terms };
}

export async function setSpecialist(primaryVersionId: string, specialistId: string, connected: boolean) {
  await specialistAction({ action: 'connect_specialist', primaryVersionId, specialistId, connected });
}

// Both the visible limit and the submitted request come from this selection.
export const SPECIALIST_WORK_LIMIT = 100;
export type SpecialistRunPlan = { productionId: string; digest: string };

export async function runWithSpecialists({
  primaryVersionId, versions, name, input, inputKey, inputSessionId, note, idempotencyKey, prepared, rememberPlan,
}: {
  primaryVersionId: string; versions: string[]; name: string; input: ArtifactBinding; inputKey: string;
  inputSessionId: string; note?: string; idempotencyKey: string;
  prepared?: SpecialistRunPlan;
  rememberPlan: (plan: SpecialistRunPlan) => void;
}) {
  if (prepared) return startSpecialistPlan(prepared);
  const selected = [...versions].sort();
  const agents = isStandardOutcomeInput(inputKey) ? [] : parseHandoffAgents(await specialistAction({ action: 'agent_handoffs' }));
  if (!agents || (!isStandardOutcomeInput(inputKey) && !declaredSpecialistInputs(agents, primaryVersionId, selected).has(inputKey))) {
    throw new Error('Check the selected agents and choose their shared source file again.');
  }
  const direction = note?.trim().replace(/\s+/g, ' ') || '';
  const payload = await specialistAction({
    action: 'prepare', idempotency_key: idempotencyKey, goal: `Complete the work using ${name}.`,
    ...(direction ? { run_instructions: direction } : {}),
    quality: 'balanced', max_budget_credits: SPECIALIST_WORK_LIMIT,
    consequential_action_ceiling: { max_provider_calls: 0, max_spend_minor: 0, currency: 'USD' },
    input_references: [{
      kind: 'artifact', id: input.artifactId, digest: input.sha256,
      description: input.displayName, input_type: inputKey, input_session_id: inputSessionId,
    }],
    specialists: { primary_version_id: primaryVersionId, version_ids: selected },
  });
  const outcome = parsePlanResponse(payload, agents);
  if (outcome?.kind === 'plan') {
    const [source] = outcome.intent.input_references;
    if (outcome.intent.input_references.length !== 1 || source.id !== input.artifactId
        || source.input_type !== inputKey || source.digest !== input.sha256 || source.input_session_id !== inputSessionId) {
      throw new Error('Tukido could not confirm your selected file. Nothing started.');
    }
  }
  if (outcome?.kind === 'plan' && (outcome.intent.run_instructions ?? '') !== direction) {
    throw new Error('Tukido couldn’t confirm your creative direction. Review the note and try again.');
  }
  if (outcome?.kind === 'plan' && (outcome.intent.max_budget_credits !== SPECIALIST_WORK_LIMIT
      || outcome.intent.consequential_action_ceiling.max_spend_minor !== 0
      || outcome.intent.consequential_action_ceiling.max_provider_calls !== 0)) {
    throw new Error('Tukido could not confirm your team’s spending limits. Nothing started.');
  }
  const single = outcome?.kind === 'plan' ? outcome.intent.agent_handoff : undefined;
  const handoffs = outcome?.kind === 'plan' ? outcome.intent.specialist_handoffs : undefined;
  const exact = selected.length === 1
    ? single?.consumer_version_id === primaryVersionId && single.producer_version_id === selected[0]
      && single.specialist_version_ids?.length === 1 && single.specialist_version_ids[0] === selected[0]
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

// A chat selection is a draft. Only the current installed, connected options
// can populate the ordinary Run form. An empty selection must be explicit.
export type TeamReview = { reference: string; ownerId: string };
type TeamRequest = TeamReview & { slug: string; primaryVersionId: string };
type TeamDesktop = { readTeamDraft?: (request: TeamRequest) => Promise<unknown> };

export async function readTeamSelection(request: TeamRequest, options: SpecialistOption[]) {
  if (!/^td_[A-HJ-NP-Z2-9]{12}$/.test(request.reference)) return null;
  try {
    const desktop = (window as Window & { implexaDesktop?: TeamDesktop }).implexaDesktop;
    const value = await desktop?.readTeamDraft?.(request);
    if (!value || typeof value !== 'object') return null;
    const draft = value as Record<string, unknown>;
    if (draft.ok !== true || draft.slug !== request.slug || draft.primaryVersionId !== request.primaryVersionId
        || !Array.isArray(draft.versionIds) || draft.versionIds.length > 10
        || typeof draft.direction !== 'string' || draft.direction.length > 2000 || /\p{C}/u.test(draft.direction)) return null;
    const slots = new Set<string>();
    const versionIds: string[] = [];
    for (const versionId of draft.versionIds) {
      const matches = options.filter(o => o.versionId === versionId);
      const option = matches[0];
      if (typeof versionId !== 'string' || matches.length !== 1 || !option?.available || !option.connected
          || versionId === request.primaryVersionId || slots.has(option.slotKey)) return null;
      slots.add(option.slotKey);
      versionIds.push(versionId);
    }
    return { versionIds, direction: draft.direction };
  } catch { return null; }
}
