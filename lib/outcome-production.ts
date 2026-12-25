/**
 * lib/outcome-production.ts — the Dashboard's read side of the Outcome
 * Orchestration control-plane contract (OUTCOME_ORCHESTRATION_MVP spec,
 * Session A → Session B).
 *
 * PURE and fail-closed, mirroring lib/live-feed.ts: every parser returns the
 * typed object or `null`, and `null` means UNREADABLE — the caller must render
 * "we can't show this", never an empty/all-clear state. The backend owns
 * ranking, budgets, and plan preparation; nothing here recomputes, ranks,
 * sums, or fills in a default for a missing contract field. Raw scores are not
 * part of the wire contract and are never displayed — only reason codes and
 * the backend's own human-readable reasons.
 */

import { notifyWorkQueued } from './run-request-receipt.ts';

export type OutcomeQuality = 'fast' | 'balanced' | 'best';
const MAX_OUTCOME_SPECIALISTS = 10;
export const MAX_OUTCOME_NODES = MAX_OUTCOME_SPECIALISTS + 1;

/** Value is identity, label is display — never persist a label. */
export const OUTCOME_QUALITIES: ReadonlyArray<{ value: OutcomeQuality; label: string; hint: string }> = [
  { value: 'fast', label: 'Fast', hint: 'Quickest eligible path.' },
  { value: 'balanced', label: 'Balanced', hint: 'Weighs quality against time and cost.' },
  { value: 'best', label: 'Best', hint: 'Strongest evidence of accepted outcomes.' },
];

export function isOutcomeQuality(v: unknown): v is OutcomeQuality {
  return v === 'fast' || v === 'balanced' || v === 'best';
}

export type InputRef = { id: string; kind: string; name: string; digest: string };

export const OUTCOME_INPUT_TYPES = ['project_bundle', 'presenter_video', 'image', 'document'] as const;
export type OutcomeInputType = typeof OUTCOME_INPUT_TYPES[number] | (string & { readonly declaredRole: unique symbol });
export function isStandardOutcomeInput(key: string): boolean {
  return OUTCOME_INPUT_TYPES.some(type => type === key);
}
export type OutcomeInputReference = {
  kind: 'artifact';
  id: string;
  digest: string;
  description: string;
  input_type: OutcomeInputType;
  input_session_id: string;
};

export function suggestOutcomeInputType(displayName: string, mediaType?: string): OutcomeInputType {
  const name = displayName.toLowerCase();
  const media = (mediaType || '').toLowerCase();
  if (name.endsWith('.zip') || /project[-_ ]bundle/.test(name) || media === 'application/zip' || media === 'application/x-zip-compressed') return 'project_bundle';
  if (media.startsWith('video/') || /\.(mp4|mov|m4v|webm|avi|mkv)$/i.test(name)) return 'presenter_video';
  if (media.startsWith('image/') || /\.(png|jpe?g|gif|webp|heic|avif|tiff?)$/i.test(name)) return 'image';
  return 'document';
}

export type OutcomeIntent = {
  goal: string;
  run_instructions?: string;
  agent_handoff?: OutcomeAgentHandoff;
  specialist_handoffs?: OutcomeAgentHandoff[];
  input_references: OutcomeInputReference[];
  quality: OutcomeQuality;
  deadline_at: string | null;
  max_budget_credits: number;
  consequential_action_ceiling: {
    max_provider_calls: number;
    max_spend_minor: number;
    currency: 'USD';
  };
};

export type OutcomeAgentHandoff = {producer_version_id:string;consumer_version_id:string;input_type:string;specialist_version_ids?:string[]};
export type OutcomeHandoffAgent = {versionId:string;familyId:string;name:string;
  outputs:string[];inputs:Array<{type:string;label:string}>};

export type PlanNode = {
  ordinal: number;
  role: string;
  workflow_id: string;
  workflow_version_id: string;
  slug: string | null;
  agent: {
    name: string;
    task_key: string | null;
    task_label: string;
    required_input_types: string[];
    output_types: string[];
  } | null;
  budget_credits: number;
  max_duration_ms: number;
  max_retries: number;
  max_invocations: number;
};

export type OutcomePlan = {
  pairSetup?: {
    resources: 'checked' | 'unclassified';
    destinationReview: 'external_access_declared' | 'executor_unverified';
    commands: boolean;
    matting: boolean;
    hub?: boolean;
  };
  digest: string;
  contract_version: string;
  scorer_version: string;
  weight_set_digest: string;
  intent_digest: string;
  quality: OutcomeQuality;
  deadline_at: string | null;
  nodes: PlanNode[];
  budget: {
    max_budget_credits: number;
    allocations: Array<{ ordinal: number; budget_credits: number }>;
  };
  unresolved_missing_assets: Array<{ kind: string; description: string }>;
  stop_conditions: {
    max_nodes: number;
    sequential_only: boolean;
    on_child_failure: string;
    on_budget_exhausted: string;
    on_cancel: string;
  };
};

export type NoEligible = {
  reasonCode: string;
  message: string;
  exclusions: Array<{ agentName: string; reasonCode: string; detail: string }>;
};

export type OutcomeTaskChoice = { taskKey: string; label: string; outputTypes: string[] };
export type PlanOutcome =
  | { kind: 'clarification_required'; clarification: { question: string; choices: OutcomeTaskChoice[] } }
  | { kind: 'plan'; productionId: string; intent: OutcomeIntent; plan: OutcomePlan }
  | { kind: 'no_match'; reason: string; message: string }
  | { kind: 'needs_input'; taskKey: string; question: string; missingInputTypes: string[] }
  | { kind: 'no_eligible'; noEligible: NoEligible };

export type ProductionChild = {
  runId: string | null;
  requestId: string | null;
  order: number;
  agentName: string;
  agentVersionId: string;
  state: string;
  startedAt: string | null;
  finishedAt: string | null;
  budgetAllocationCredits: number;
  spentCredits: number;
  blocker: { reasonCode: string; detail: string } | null;
};

export type Production = {
  id: string;
  workItemId: string;
  activityAt?: string | null;
  state: string;
  /**
   * Whether this production has settled and therefore HAS a receipt.
   *
   * The backend is the authority. `state` is an open vocabulary that will grow,
   * so a consumer that decides settlement by listing terminal state strings
   * silently drops the receipt — the whole account of what was spent and what
   * came back — for every state it has not heard of yet.
   */
  settled: boolean;
  planId: string | null;
  planDigest: string | null;
  goal: string;
  quality: OutcomeQuality;
  budget: { reservedCredits: number; spentCredits: number; maxBudgetCredits: number };
  progress: { completedNodes: number; totalNodes: number };
  reviewRequired?: boolean;
  blockers: Array<{ reasonCode: string; detail: string; agentSlug?: string; runId?: string }>;
  canCancel: boolean;
  children: ProductionChild[];
};

export type ChildReceipt = {
  runId: string | null;
  requestId: string | null;
  order: number;
  costCredits: number;
  durationSeconds: number | null;
  artifactDigests: string[];
  verification: string;
  judge: string;
  outcome: string;
};

export type ProductionReceipt = {
  productionId: string;
  workItemId: string;
  receiptDigest: string;
  scorerVersion: string;
  weightSetDigest: string;
  planId: string;
  planDigest: string;
  selectedPath: Array<{ order: number; agentName: string; agentVersionId: string; versionNumber: string }>;
  budget: { reservedCredits: number; spentCredits: number; maxBudgetCredits: number };
  durationSeconds: number | null;
  childReceipts: ChildReceipt[];
  artifacts: Array<{ id: string; runId: string; name: string; relativePath: string; kind: string; digest: string }>;
  review: { state: string };
  outcome: { type: 'success' | 'partial' | 'failure'; reasonCode: string; detail: string | null };
};

// ── strict readers ────────────────────────────────────────────────────
// A drifted body must come back `null`, never a best-effort object. These are
// deliberately verbose: each contract field is asserted for presence AND type,
// because "missing" and "empty" mean different things everywhere downstream.

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const strOrNull = (v: unknown): v is string | null => v === null || str(v);

/**
 * A well-formed ISO-4217 code — exactly what Intl.NumberFormat accepts.
 *
 * This is checked HERE rather than at the point of formatting because
 * `toLocaleString` throws RangeError on anything else, and a throw inside
 * render takes the page down. Every other kind of contract drift in this
 * module degrades to an honest "we can't show this" status; without this
 * check, a currency of "US" or "$" would be the one drift that crashes
 * instead.
 */
const currency = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z]{3}$/.test(v);

function readRange(v: unknown): [number, number] | null {
  if (!Array.isArray(v) || v.length !== 2 || !num(v[0]) || !num(v[1])) return null;
  return [v[0], v[1]];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HANDOFF_TYPE = /^[a-z][a-z0-9_]{0,63}$/;

export function isOutcomeInputKey(value: unknown): value is OutcomeInputType {
  return typeof value === 'string' && HANDOFF_TYPE.test(value) && value !== 'constructor' && value !== 'prototype';
}

export function parseWorkTerms(value: unknown, agentCount: number) {
  if (!isObj(value) || value.costVerified !== false || value.totalWorkCredits !== null || value.rentalCents !== null
      || value.minWorkCredits !== agentCount || value.workCreditMs !== 60000
      || value.providerLimitMinor !== 0 || value.currency !== 'USD') return null;
  return { minWorkCredits: value.minWorkCredits, providerLimitMinor: value.providerLimitMinor, currency: value.currency };
}

// This is an advisory read. Neither an absent result nor a changed pin
// proves eligibility, a price, or permission to prepare a plan.
export function parseTeamReview(value: unknown, pair: OutcomeAgentHandoff) {
  if (!isObj(value) || value.ok !== true) return 'unavailable';
  const review = value.teamReview;
  if (review === null) return 'unconfirmed';
  if (!isObj(review) || review.producerVersionId !== pair.producer_version_id
      || review.consumerVersionId !== pair.consumer_version_id || review.basis !== 'verified_file_handoff'
      || !Array.isArray(review.checksPending)
      || !['file', 'machine', 'quote', 'confirmation'].every(item => (review.checksPending as unknown[]).includes(item))) {
    return 'unavailable';
  }
  const terms = parseWorkTerms(review, 2);
  if (!terms) return 'unavailable';
  const roles = review.commandSetupRequired;
  const pending = review.checksPending.includes('permissions');
  if (roles === undefined && !pending) return { ...terms, commandSetupRequired: [] };
  if (!pending || !Array.isArray(roles) || !roles.length || roles.length > 2
      || new Set(roles).size !== roles.length || !roles.every(role => role === 'producer' || role === 'consumer')) {
    return 'unavailable';
  }
  return { ...terms, commandSetupRequired: roles };
}

export function parseHandoffAgents(value:unknown):OutcomeHandoffAgent[]|null {
  if(!isObj(value)||value.ok!==true||!Array.isArray(value.agents))return null;
  const agents:OutcomeHandoffAgent[]=[];
  const versions = new Set<string>();
  for(const agent of value.agents){
    if(!isObj(agent)||!str(agent.versionId)||!UUID.test(agent.versionId)||!str(agent.familyId)||!UUID.test(agent.familyId)
      ||!str(agent.name)||!Array.isArray(agent.outputs)||!agent.outputs.every(str)||!Array.isArray(agent.inputs)
      ||agent.inputs.length>24||versions.has(agent.versionId))return null;
    versions.add(agent.versionId);
    const inputs:OutcomeHandoffAgent['inputs']=[];
    for(const input of agent.inputs){
      if(!isObj(input)||!isOutcomeInputKey(input.type)||inputs.some(item=>item.type===input.type)
        ||!str(input.label)||!input.label.trim()||input.label.length>120||/[\u0000-\u001f\u007f]/.test(input.label))return null;
      inputs.push({type:input.type,label:input.label});
    }
    agents.push({versionId:agent.versionId,familyId:agent.familyId,name:agent.name,outputs:agent.outputs,inputs});
  }
  return agents;
}

// The authenticated handoff projection exposes required, single-file inputs.
// In an explicit pair the connecting file comes from the producer, never the picker.
export function declaredOutcomeInputs(agents: OutcomeHandoffAgent[], pair?: OutcomeAgentHandoff) {
  const labels = new Map<string, string>();
  const conflicts = new Set<string>();
  if (pair) {
    const first = agents.find(agent => agent.versionId === pair.producer_version_id);
    const last = agents.find(agent => agent.versionId === pair.consumer_version_id);
    if (!first || !last || first.familyId === last.familyId || !first.outputs.includes(pair.input_type)
        || !last.inputs.some(input => input.type === pair.input_type)) return labels;
    agents = [first, last];
  }
  for (const { inputs } of agents) for (const { type, label } of inputs) {
    if (isStandardOutcomeInput(type) || type === pair?.input_type || !isOutcomeInputKey(type)) continue;
    if (labels.has(type) && labels.get(type) !== label) conflicts.add(type);
    labels.set(type, label);
  }
  for (const key of conflicts) labels.delete(key);
  return labels;
}

// A connected team shares one source. The connecting clip is an optional
// output of each specialist and must never become a picker role.
export function declaredSpecialistInputs(agents: OutcomeHandoffAgent[], primary: string, specialists: string[]) {
  const labels = new Map<string, string>();
  const ids = [primary, ...specialists];
  const team = ids.map(id => agents.find(agent => agent.versionId === id));
  const source = team[0]?.inputs[0];
  if (!source || !specialists.length || new Set(team.map(agent => agent?.familyId)).size !== ids.length
      || team.some(agent => agent?.inputs.length !== 1 || agent.inputs[0].type !== source.type)) return labels;
  labels.set(source.type, source.label);
  return labels;
}

function parseAgentHandoff(value:unknown):OutcomeAgentHandoff|null {
  if(!isObj(value)||!str(value.producer_version_id)||!UUID.test(value.producer_version_id)
    ||!str(value.consumer_version_id)||!UUID.test(value.consumer_version_id)
    ||value.producer_version_id===value.consumer_version_id||!str(value.input_type)||!HANDOFF_TYPE.test(value.input_type))return null;
  const selection = value.specialist_version_ids;
  if (selection !== undefined && (!Array.isArray(selection) || selection.length < 1 || selection.length > MAX_OUTCOME_SPECIALISTS
    || selection.some(id => typeof id !== 'string' || !UUID.test(id) || id === value.consumer_version_id)
    || new Set(selection).size !== selection.length || !selection.includes(value.producer_version_id))) return null;
  return {producer_version_id:value.producer_version_id,consumer_version_id:value.consumer_version_id,input_type:value.input_type,
    ...(selection ? { specialist_version_ids: selection as string[] } : {}) };
}
function parseSpecialistHandoffs(value: unknown): OutcomeAgentHandoff[] | null {
  if (!Array.isArray(value) || value.length < 2 || value.length > MAX_OUTCOME_SPECIALISTS) return null;
  const handoffs: OutcomeAgentHandoff[] = [];
  for (const item of value) {
    const handoff = parseAgentHandoff(item);
    if (!handoff || handoff.specialist_version_ids || handoffs.some(prior =>
      prior.consumer_version_id !== handoff.consumer_version_id || prior.input_type === handoff.input_type
      || prior.producer_version_id.localeCompare(handoff.producer_version_id) >= 0)) return null;
    handoffs.push(handoff);
  }
  return handoffs;
}
const SHA256 = /^[a-f0-9]{64}$/i;
const integer = (v: unknown): v is number => Number.isSafeInteger(v);

function readOutcomeInputRefs(v: unknown, declared: ReadonlyMap<string,string>): OutcomeInputReference[] | null {
  if (!Array.isArray(v)) return null;
  const out: OutcomeInputReference[] = [];
  for (const raw of v) {
    if (!isObj(raw) || raw.kind !== 'artifact' || !str(raw.id) || !UUID.test(raw.id)) return null;
    if (!str(raw.digest) || !SHA256.test(raw.digest) || !str(raw.description)) return null;
    if (!isOutcomeInputKey(raw.input_type) || (!isStandardOutcomeInput(raw.input_type) && !declared.has(raw.input_type))) return null;
    if (!str(raw.input_session_id) || !UUID.test(raw.input_session_id)) return null;
    out.push({ kind: 'artifact', id: raw.id, digest: raw.digest, description: raw.description, input_type: raw.input_type as OutcomeInputType, input_session_id: raw.input_session_id });
  }
  return out;
}

export function parseIntent(v: unknown, agents: OutcomeHandoffAgent[] = []): OutcomeIntent | null {
  if (!isObj(v) || !str(v.goal) || !isOutcomeQuality(v.quality)) return null;
  if (v.run_instructions !== undefined && !str(v.run_instructions)) return null;
  if (!integer(v.max_budget_credits) || v.max_budget_credits < 0 || !strOrNull(v.deadline_at ?? null)) return null;
  const ceiling = v.consequential_action_ceiling;
  const agentHandoff=v.agent_handoff===undefined?null:parseAgentHandoff(v.agent_handoff);
  if(v.agent_handoff!==undefined&&!agentHandoff)return null;
  const specialistHandoffs = v.specialist_handoffs === undefined ? null : parseSpecialistHandoffs(v.specialist_handoffs);
  if (v.specialist_handoffs !== undefined && (!specialistHandoffs || agentHandoff)) return null;
  const declared = specialistHandoffs
    ? declaredSpecialistInputs(agents, specialistHandoffs[0].consumer_version_id, specialistHandoffs.map(h => h.producer_version_id))
    : agentHandoff?.specialist_version_ids
      ? declaredSpecialistInputs(agents, agentHandoff.consumer_version_id, agentHandoff.specialist_version_ids)
      : declaredOutcomeInputs(agents, agentHandoff ?? undefined);
  const inputReferences = readOutcomeInputRefs(v.input_references, declared);
  if (!inputReferences || !isObj(ceiling)) return null;
  if (!integer(ceiling.max_provider_calls) || ceiling.max_provider_calls < 0) return null;
  if (!integer(ceiling.max_spend_minor) || ceiling.max_spend_minor < 0 || ceiling.currency !== 'USD') return null;
  return {
    goal: v.goal,
    ...(typeof v.run_instructions === 'string' ? { run_instructions: v.run_instructions } : {}),
    ...(agentHandoff?{agent_handoff:agentHandoff}:{}),
    ...(specialistHandoffs ? { specialist_handoffs: specialistHandoffs } : {}),
    input_references: inputReferences, quality: v.quality,
    deadline_at: (v.deadline_at as string | null) ?? null,
    max_budget_credits: v.max_budget_credits,
    consequential_action_ceiling: {
      max_provider_calls: ceiling.max_provider_calls,
      max_spend_minor: ceiling.max_spend_minor,
      currency: 'USD',
    },
  };
}

function readNode(v: unknown): PlanNode | null {
  if (!isObj(v) || !integer(v.ordinal) || !str(v.role) || !str(v.workflow_id) || !UUID.test(v.workflow_id)) return null;
  if (!str(v.workflow_version_id) || !UUID.test(v.workflow_version_id) || (v.slug !== null && !str(v.slug))) return null;
  if (!integer(v.budget_credits) || v.budget_credits < 0 || !integer(v.max_duration_ms) || v.max_duration_ms < 0) return null;
  if (!integer(v.max_retries) || v.max_retries < 0 || !integer(v.max_invocations) || v.max_invocations < 0) return null;
  let agent: PlanNode['agent'] = null;
  if (v.agent !== undefined) {
    if (!isObj(v.agent) || !str(v.agent.name) || !str(v.agent.task_label)) return null;
    if (v.agent.task_key !== null && !str(v.agent.task_key)) return null;
    if (!Array.isArray(v.agent.required_input_types) || !v.agent.required_input_types.every(str)) return null;
    if (!Array.isArray(v.agent.output_types) || !v.agent.output_types.every(str)) return null;
    agent = {
      name: v.agent.name,
      task_key: v.agent.task_key as string | null,
      task_label: v.agent.task_label,
      required_input_types: v.agent.required_input_types as string[],
      output_types: v.agent.output_types as string[],
    };
  }
  return {
    ordinal: v.ordinal, role: v.role, workflow_id: v.workflow_id,
    workflow_version_id: v.workflow_version_id, slug: v.slug as string | null,
    agent,
    budget_credits: v.budget_credits, max_duration_ms: v.max_duration_ms,
    max_retries: v.max_retries, max_invocations: v.max_invocations,
  };
}

export function parsePlan(v: unknown): OutcomePlan | null {
  if (!isObj(v) || !str(v.contract_version) || !str(v.scorer_version) || !str(v.weight_set_digest)) return null;
  if (!str(v.intent_digest) || !SHA256.test(v.intent_digest) || !isOutcomeQuality(v.quality)) return null;
  if (!strOrNull(v.deadline_at ?? null)) return null;
  const rawDigest = v.digest ?? v.plan_digest ?? v.planDigest;
  if (!str(rawDigest) || !SHA256.test(rawDigest)) return null;
  if (!Array.isArray(v.nodes) || v.nodes.length < 1 || v.nodes.length > MAX_OUTCOME_NODES) return null;
  const nodes: PlanNode[] = [];
  for (let i = 0; i < v.nodes.length; i += 1) {
    const raw = v.nodes[i];
    const node = readNode(raw);
    if (!node || node.ordinal !== i) return null;
    nodes.push(node);
  }
  if (!isObj(v.budget) || !integer(v.budget.max_budget_credits) || v.budget.max_budget_credits < 0 || !Array.isArray(v.budget.allocations)) return null;
  const allocations: OutcomePlan['budget']['allocations'] = [];
  for (const raw of v.budget.allocations) {
    if (!isObj(raw) || !integer(raw.ordinal) || !integer(raw.budget_credits) || raw.budget_credits < 0) return null;
    allocations.push({ ordinal: raw.ordinal, budget_credits: raw.budget_credits });
  }
  if (!Array.isArray(v.unresolved_missing_assets)) return null;
  const unresolved: OutcomePlan['unresolved_missing_assets'] = [];
  for (const raw of v.unresolved_missing_assets) {
    if (!isObj(raw) || !str(raw.kind) || !str(raw.description)) return null;
    unresolved.push({ kind: raw.kind, description: raw.description });
  }
  const stop = v.stop_conditions;
  if (!isObj(stop) || (stop.max_nodes !== 2 && stop.max_nodes !== MAX_OUTCOME_NODES)
      || nodes.length > stop.max_nodes || stop.sequential_only !== true) return null;
  if (!str(stop.on_child_failure) || !str(stop.on_budget_exhausted) || !str(stop.on_cancel)) return null;
  return {
    digest: rawDigest, contract_version: v.contract_version, scorer_version: v.scorer_version,
    weight_set_digest: v.weight_set_digest, intent_digest: v.intent_digest,
    quality: v.quality, deadline_at: (v.deadline_at as string | null) ?? null,
    nodes, budget: { max_budget_credits: v.budget.max_budget_credits, allocations },
    unresolved_missing_assets: unresolved,
    stop_conditions: {
      max_nodes: stop.max_nodes, sequential_only: stop.sequential_only,
      on_child_failure: stop.on_child_failure, on_budget_exhausted: stop.on_budget_exhausted,
      on_cancel: stop.on_cancel,
    },
  };
}

export function parseNoEligible(v: unknown): NoEligible | null {
  if (!isObj(v) || !str(v.reasonCode) || !str(v.message) || !Array.isArray(v.exclusions)) return null;
  const exclusions: NoEligible['exclusions'] = [];
  for (const raw of v.exclusions) {
    if (!isObj(raw) || !str(raw.agentName) || !str(raw.reasonCode) || !str(raw.detail)) return null;
    exclusions.push({ agentName: raw.agentName, reasonCode: raw.reasonCode, detail: raw.detail });
  }
  return { reasonCode: v.reasonCode, message: v.message, exclusions };
}

// Clarification chooses a task. The selected agent may change as files are
// supplied, but the canonical intent and final agent must agree on delivery.
export function retainsTaskChoice(choice: OutcomeTaskChoice, intent: unknown, plan: OutcomePlan): boolean {
  const final = plan.nodes.at(-1);
  const agent = final?.agent;
  return isObj(intent) && isObj(intent.task_signature) && intent.task_signature.outcome === choice.taskKey
    && isObj(intent.expected_deliverable) && str(intent.expected_deliverable.kind)
    && choice.outputTypes.includes(intent.expected_deliverable.kind)
    && final?.role === 'produce_outcome' && agent?.task_key === choice.taskKey
    && choice.outputTypes.every(type => agent.output_types.includes(type));
}

/**
 * Parse the POST /prepare response envelope. `null` means the answer was
 * unreadable and the surface must fail closed — "no eligible agent" is a
 * successful, explicit answer (`kind: 'no_eligible'`), never a fallback for a
 * body we did not understand.
 */
export function parsePlanResponse(v: unknown, agents: OutcomeHandoffAgent[] = []): PlanOutcome | null {
  if (!isObj(v) || v.ok !== true) return null;
  if (v.kind === 'clarification_required') {
    if (!isObj(v.clarification) || !str(v.clarification.question) || !Array.isArray(v.clarification.choices) || v.clarification.choices.length === 0) return null;
    const choices: OutcomeTaskChoice[] = [];
    for (const raw of v.clarification.choices) {
      if (!isObj(raw) || !str(raw.taskKey) || !str(raw.label) || !Array.isArray(raw.outputTypes)
          || !raw.outputTypes.length || !raw.outputTypes.every(str) || choices.some(choice => choice.taskKey === raw.taskKey)) return null;
      choices.push({ taskKey: raw.taskKey, label: raw.label, outputTypes: raw.outputTypes as string[] });
    }
    return { kind: 'clarification_required', clarification: { question: v.clarification.question, choices } };
  }
  if (v.kind === 'plan') {
    if (!str(v.productionId) || !UUID.test(v.productionId)) return null;
    const intent = parseIntent(v.intent, agents);
    const plan = parsePlan(v.plan);
    if (!intent || !plan) return null;
    const extra = intent.input_references.filter(ref => !isStandardOutcomeInput(ref.input_type));
    if (extra.length) {
      const shared = !!(intent.specialist_handoffs || intent.agent_handoff?.specialist_version_ids);
      if ((shared && intent.input_references.length !== 1) || extra.length > 10
          || new Set(extra.map(ref => ref.input_type)).size !== extra.length) return null;
      const raw = v.plan as {nodes: Array<{inputs?: unknown[]}>};
      const bound = new Set<string>();
      for (const node of plan.nodes) {
        const bindings = raw.nodes[node.ordinal].inputs;
        if (!Array.isArray(bindings)) return null;
        if (shared) {
          const sources = bindings.filter(input => isObj(input) && input.kind === 'artifact');
          if (sources.length !== 1 || !isObj(sources[0]) || sources[0].input_type !== extra[0].input_type) return null;
        }
        const installed = agents.find(agent => agent.versionId === node.workflow_version_id && agent.familyId === node.workflow_id);
        if (!installed) return null;
        for (const input of bindings) {
          if (!isObj(input)) return null;
          if (input.kind !== 'artifact' || typeof input.input_type === 'string' && isStandardOutcomeInput(input.input_type)) continue;
          const ref = extra.find(item => item.input_type === input.input_type);
          if (!ref || !node.agent?.required_input_types.includes(ref.input_type)
              || !installed.inputs.some(item => item.type === ref.input_type)
              || input.id !== ref.id || input.digest !== ref.digest || input.input_session_id !== ref.input_session_id) return null;
          bound.add(ref.input_type);
        }
      }
      if (bound.size !== extra.length) return null;
      if (intent.agent_handoff && !raw.nodes[1]?.inputs?.some(edge => isObj(edge) && edge.kind === 'artifact_of_node'
          && edge.ordinal === 0 && edge.expected_kind === intent.agent_handoff?.input_type)) return null;
    }
    if (intent.agent_handoff && (plan.nodes.length!==2
      || plan.nodes[0].workflow_version_id!==intent.agent_handoff.producer_version_id
      || plan.nodes[1].workflow_version_id!==intent.agent_handoff.consumer_version_id)) return null;
    // A preflight observation is advisory and expires. Never use it as
    // authority to launch, infer local-only execution or render arbitrary text.
    if (v.pairSetup !== undefined) {
      const setup = v.pairSetup;
      if (!intent.agent_handoff || intent.agent_handoff.specialist_version_ids || plan.nodes.length !== 2
          || !isObj(setup) || setup.ok !== true || setup.localProcessingVerified !== false
          || (setup.resources !== 'checked' && setup.resources !== 'unclassified')
          || (setup.destinationReview !== 'external_access_declared' && setup.destinationReview !== 'executor_unverified')
          || typeof setup.commands !== 'boolean' || !Array.isArray(setup.runtimes) || setup.runtimes.length !== 2
          || !setup.runtimes.every(value => value === null || str(value))) return null;
      plan.pairSetup = {
        resources: setup.resources, destinationReview: setup.destinationReview, commands: setup.commands,
        matting: setup.runtimes.includes('github-matting.v1'),
        ...(setup.runtimes.includes('hub-local.v1') && {hub:true}),
      };
    }
    const handoffs = intent.specialist_handoffs;
    if (handoffs) {
      const primary = plan.nodes.at(-1);
      if (plan.nodes.length !== handoffs.length + 1 || primary?.role !== 'produce_outcome'
          || primary.workflow_version_id !== handoffs[0].consumer_version_id
          || handoffs.some((handoff, ordinal) => plan.nodes[ordinal].role !== 'generate_asset'
            || plan.nodes[ordinal].workflow_version_id !== handoff.producer_version_id)) return null;
      const rawPlan = v.plan as { nodes: Array<{inputs?: unknown[]}> };
      const edges = rawPlan.nodes.at(-1)?.inputs?.filter(input => isObj(input) && input.kind === 'artifact_of_node');
      if (!edges || edges.length !== handoffs.length || handoffs.some((handoff, ordinal) =>
        !edges.some(edge => isObj(edge) && edge.ordinal === ordinal && edge.expected_kind === handoff.input_type))) return null;
    } else if (plan.nodes.length > 2) return null;
    if (intent.quality !== plan.quality || intent.max_budget_credits !== plan.budget.max_budget_credits) return null;
    return { kind: 'plan', productionId: v.productionId, intent, plan };
  }
  if (v.kind === 'no_match') {
    if (!str(v.reason) || !str(v.message)) return null;
    return { kind: 'no_match', reason: v.reason, message: v.message };
  }
  if (v.kind === 'needs_input') {
    if (!str(v.taskKey) || !str(v.question) || !Array.isArray(v.missingInputTypes) || v.missingInputTypes.length === 0 || !v.missingInputTypes.every(str)) return null;
    return { kind: 'needs_input', taskKey: v.taskKey, question: v.question, missingInputTypes: v.missingInputTypes as string[] };
  }
  if (v.kind === 'no_eligible') {
    const noEligible = parseNoEligible(v.noEligible ?? v);
    if (!noEligible) return null;
    return { kind: 'no_eligible', noEligible };
  }
  return null;
}

function readChild(v: unknown): ProductionChild | null {
  if (!isObj(v) || !strOrNull(v.runId ?? null) || !strOrNull(v.requestId ?? null) || !num(v.order) || !str(v.agentName) || !str(v.agentVersionId)) return null;
  if (!str(v.state) || !num(v.budgetAllocationCredits) || !num(v.spentCredits)) return null;
  if (!strOrNull(v.startedAt ?? null) || !strOrNull(v.finishedAt ?? null)) return null;
  let blocker: ProductionChild['blocker'] = null;
  if (v.blocker !== null && v.blocker !== undefined) {
    if (!isObj(v.blocker) || !str(v.blocker.reasonCode) || !str(v.blocker.detail)) return null;
    blocker = { reasonCode: v.blocker.reasonCode, detail: v.blocker.detail };
  }
  return {
    runId: (v.runId as string | null) ?? null, requestId: (v.requestId as string | null) ?? null, order: v.order, agentName: v.agentName, agentVersionId: v.agentVersionId,
    state: v.state, startedAt: (v.startedAt as string | null) ?? null, finishedAt: (v.finishedAt as string | null) ?? null,
    budgetAllocationCredits: v.budgetAllocationCredits, spentCredits: v.spentCredits, blocker,
  };
}

export function parseProduction(v: unknown): Production | null {
  if (!isObj(v) || !str(v.id) || !str(v.workItemId) || !str(v.state)) return null;
  if (typeof v.settled !== 'boolean') return null;
  if (!strOrNull(v.planId ?? null) || !strOrNull(v.planDigest ?? null) || !str(v.goal) || !isOutcomeQuality(v.quality)) return null;
  const planId = (v.planId as string | null) ?? null;
  const planDigest = (v.planDigest as string | null) ?? null;
  if ((planId === null) !== (planDigest === null)) return null;
  const b = v.budget;
  if (!isObj(b) || !num(b.reservedCredits) || !num(b.spentCredits) || !num(b.maxBudgetCredits)) return null;
  const p = v.progress;
  if (!isObj(p) || !num(p.completedNodes) || !num(p.totalNodes)) return null;
  if (typeof v.canCancel !== 'boolean') return null;
  if (v.reviewRequired !== undefined && typeof v.reviewRequired !== 'boolean') return null;
  if (!Array.isArray(v.blockers)) return null;
  const blockers: Production['blockers'] = [];
  for (const raw of v.blockers) {
    if (!isObj(raw) || !str(raw.reasonCode) || !str(raw.detail)) return null;
    if (raw.agentSlug !== undefined && (!str(raw.agentSlug) || raw.agentSlug.length > 240)) return null;
    if (raw.runId !== undefined && (!str(raw.runId) || !UUID.test(raw.runId))) return null;
    blockers.push({ reasonCode: raw.reasonCode, detail: raw.detail,
      ...(typeof raw.runId === 'string' && { runId: raw.runId }),
      ...(typeof raw.agentSlug === 'string' && { agentSlug: raw.agentSlug }) });
  }
  if (!Array.isArray(v.children)) return null;
  const children: ProductionChild[] = [];
  for (const raw of v.children) {
    const child = readChild(raw);
    if (!child) return null;
    children.push(child);
  }
  for (const blocker of blockers) {
    if (!blocker.reasonCode.startsWith('work_judge_')) continue;
    if (v.settled || v.reviewRequired === false) return null;
    if (blocker.runId && children.filter(child => child.runId === blocker.runId && child.state === 'settled').length !== 1) return null;
  }
  return {
    id: v.id, workItemId: v.workItemId, state: v.state, settled: v.settled,
    ...(typeof v.reviewRequired === 'boolean' && { reviewRequired: v.reviewRequired }),
    ...(typeof v.activityAt==='string'&&Number.isFinite(Date.parse(v.activityAt))&&{activityAt:v.activityAt}),
    planId, planDigest,
    goal: v.goal, quality: v.quality,
    budget: { reservedCredits: b.reservedCredits, spentCredits: b.spentCredits, maxBudgetCredits: b.maxBudgetCredits },
    progress: { completedNodes: p.completedNodes, totalNodes: p.totalNodes },
    blockers, canCancel: v.canCancel, children,
  };
}

export function parseProductionResponse(v: unknown, expectedId?: string): Production | null {
  if (!isObj(v) || v.ok !== true) return null;
  const production = parseProduction(v.production);
  if (expectedId !== undefined && production?.id !== expectedId) return null;
  return production;
}

/**
 * The owner's productions, newest first. One drifted member makes the WHOLE
 * list unreadable: a partially-parsed list rendered as complete would tell the
 * user "these are your productions" while silently omitting one that may be
 * running and spending ([[parseLiveItems discipline]]).
 */
export function parseProductionListResponse(v: unknown): Production[] | null {
  if (!isObj(v) || v.ok !== true || !Array.isArray(v.productions)) return null;
  const out: Production[] = [];
  for (const raw of v.productions) {
    const production = parseProduction(raw);
    if (!production) return null;
    out.push(production);
  }
  return out;
}

export function parseReceipt(v: unknown): ProductionReceipt | null {
  if (!isObj(v) || !str(v.productionId) || !str(v.workItemId)) return null;
  if (!str(v.receiptDigest) || !str(v.scorerVersion) || !str(v.weightSetDigest) || !str(v.planId) || !str(v.planDigest)) return null;
  if (![v.receiptDigest, v.weightSetDigest, v.planDigest].every(digest => SHA256.test(digest))) return null;
  if (!Array.isArray(v.selectedPath) || v.selectedPath.length < 1) return null;
  const selectedPath: ProductionReceipt['selectedPath'] = [];
  for (const raw of v.selectedPath) {
    if (!isObj(raw) || raw.order !== selectedPath.length || !str(raw.agentName) || !str(raw.agentVersionId) || !str(raw.versionNumber)) return null;
    selectedPath.push({ order: raw.order, agentName: raw.agentName, agentVersionId: raw.agentVersionId, versionNumber: raw.versionNumber });
  }
  const b = v.budget;
  if (!isObj(b) || !num(b.reservedCredits) || !num(b.spentCredits) || !num(b.maxBudgetCredits)) return null;
  if (v.durationSeconds !== null && !num(v.durationSeconds)) return null;
  if (!Array.isArray(v.childReceipts) || v.childReceipts.length !== selectedPath.length) return null;
  const childReceipts: ChildReceipt[] = [];
  const digestsByRun = new Map<string, Set<string>>();
  for (const raw of v.childReceipts) {
    const step = selectedPath[childReceipts.length];
    if (!isObj(raw) || !strOrNull(raw.runId) || !strOrNull(raw.requestId) || raw.order !== step.order
      || raw.agentVersionId !== step.agentVersionId || raw.agentName !== step.agentName || raw.versionNumber !== step.versionNumber
      || !integer(raw.costCredits) || raw.costCredits < 0 || !str(raw.outcome)) return null;
    if (raw.durationSeconds !== null && !num(raw.durationSeconds)) return null;
    if (!str(raw.verification) || !str(raw.judge)) return null;
    if (!Array.isArray(raw.artifactDigests) || !raw.artifactDigests.every(digest => str(digest) && SHA256.test(digest))) return null;
    if (raw.runId !== null) {
      if (digestsByRun.has(raw.runId)) return null;
      digestsByRun.set(raw.runId, new Set(raw.artifactDigests));
    } else if (raw.artifactDigests.length) return null;
    childReceipts.push({
      runId: raw.runId, requestId: raw.requestId, order: raw.order, costCredits: raw.costCredits,
      durationSeconds: (raw.durationSeconds as number | null) ?? null, artifactDigests: raw.artifactDigests as string[],
      verification: raw.verification, judge: raw.judge, outcome: raw.outcome,
    });
  }
  if (!Array.isArray(v.artifacts)) return null;
  const artifacts: ProductionReceipt['artifacts'] = [];
  const artifactIds = new Set<string>();
  for (const raw of v.artifacts) {
    if (!isObj(raw) || !str(raw.id) || artifactIds.has(raw.id) || !str(raw.runId) || !str(raw.name)
      || !str(raw.relativePath) || raw.relativePath.split('/').at(-1) !== raw.name || raw.kind !== 'final_output'
      || !str(raw.digest) || !digestsByRun.get(raw.runId)?.has(raw.digest)) return null;
    artifactIds.add(raw.id);
    artifacts.push({ id: raw.id, runId: raw.runId, name: raw.name, relativePath: raw.relativePath, kind: raw.kind, digest: raw.digest });
  }
  if (!isObj(v.review) || !str(v.review.state)) return null;
  const o = v.outcome;
  if (!isObj(o) || (o.type !== 'success' && o.type !== 'partial' && o.type !== 'failure')) return null;
  if (!str(o.reasonCode) || !strOrNull(o.detail ?? null)) return null;
  return {
    productionId: v.productionId, workItemId: v.workItemId,
    receiptDigest: v.receiptDigest, scorerVersion: v.scorerVersion, weightSetDigest: v.weightSetDigest,
    planId: v.planId, planDigest: v.planDigest,
    selectedPath,
    budget: { reservedCredits: b.reservedCredits, spentCredits: b.spentCredits, maxBudgetCredits: b.maxBudgetCredits },
    durationSeconds: (v.durationSeconds as number | null) ?? null,
    childReceipts, artifacts,
    review: { state: v.review.state },
    outcome: { type: o.type, reasonCode: o.reasonCode, detail: (o.detail as string | null) ?? null },
  };
}

export function parseReceiptResponse(v: unknown): ProductionReceipt | null {
  if (!isObj(v) || v.ok !== true) return null;
  return parseReceipt(v.receipt);
}

// ── display helpers ───────────────────────────────────────────────────
// Formatting only. Nothing is summed, priced, or rounded here — every figure
// is the backend's verbatim, converted from minor units for display exactly
// like _components/marketplace-execution-requirements.tsx.

export function formatMinor(cents: number, currency: string): string {
  return (cents / 100).toLocaleString(undefined, { style: 'currency', currency });
}

export function formatMinorRange(range: [number, number], currency: string): string {
  return `${formatMinor(range[0], currency)}–${formatMinor(range[1], currency)}`;
}

export function formatDurationRange(range: [number, number]): string {
  const minutes = (s: number) => Math.round(s / 60);
  return `${minutes(range[0])}–${minutes(range[1])} min`;
}

/**
 * Start is offered ONLY for a server-prepared plan with nothing left to set
 * up. This is a display gate, not the authority — the backend re-checks the
 * production id + plan digest at start time.
 */
export function canStartPlan(plan: OutcomePlan): boolean {
  return plan.unresolved_missing_assets.length === 0;
}

export const PRODUCTION_REVIEW_NOTICE = 'Tukido Judge checks each step using your connected subscription. Only work that passes goes to the next agent. If you previously turned off review for an agent, enable it in Setup before starting. Local corrections stay inside the approved step. A review cannot authorize another purchase.';

// Work and the open monitor must agree on whether a person is needed. The
// server supplies the detail and is the sole authority for the hold.
export function productionHold(production: Production) {
  if (production.settled) return undefined;
  for (const blocker of production.blockers) {
    switch (blocker.reasonCode) {
      case 'work_judge_pending': return { ...blocker, label: 'Waiting for Judge review', automatic: true };
      case 'work_judge_repair': return { ...blocker, label: 'Repair needed', automatic: false };
      case 'work_judge_review': return { ...blocker, label: 'Held for your review', automatic: false };
      case 'work_judge_unavailable': return { ...blocker, label: 'Judge review unavailable', automatic: false };
      case 'work_reconciliation_retrying': return { ...blocker, label: 'Checking progress', automatic: true };
      case 'work_training_required':
      case 'work_agent_setup_required':
      case 'work_agent_version_changed':
      case 'work_machine_required':
      case 'work_storage_required':
        return { ...blocker, label: 'Needs you', automatic: false };
    }
  }
}

/** Unsettled work keeps polling, including during Judge review and repairs. */
export function shouldPollProduction(production: Production): boolean {
  return !production.settled;
}

export class ProductionReviewRefusal extends Error {
  readonly setupHref: string | null;
  constructor(reason: 'work_judge_opted_out' | 'work_judge_unavailable', agentSlug?: unknown) {
    super(reason === 'work_judge_opted_out'
      ? 'An agent has an earlier review opt-out. Turn on automatic review in Setup before starting this production.'
      : 'Tukido couldn’t check automatic review settings. Check Setup before starting this production.');
    this.setupHref = typeof agentSlug === 'string' && /^[a-z0-9][a-z0-9_-]{0,239}$/i.test(agentSlug)
      ? `/workflows/${encodeURIComponent(agentSlug)}?tab=setup#quality-review` : null;
  }
}

/** Both the new-work composer and a reopened plan use the same start receipt. */
export async function startOutcomePlan(productionId: string, expectedPlanDigest: string) {
  const response = await fetch('/api/outcome-productions', {
    method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({action:'start',productionId,expected_plan_digest:expectedPlanDigest}),
  });
  const body = await response.json().catch(()=>null);
  if (response.status === 422 && body?.ok === false
      && (body.reason === 'work_judge_opted_out' || body.reason === 'work_judge_unavailable')) {
    throw new ProductionReviewRefusal(body.reason, body.agentSlug);
  }
  const returnedId = typeof body?.productionId==='string' ? body.productionId : body?.production?.id;
  const confirmed = response.ok && body?.ok === true && returnedId === productionId;
  // The same start can be replayed for an executing or already settled plan.
  if (confirmed && !body.replayed && body.production?.id === productionId && body.production.status === 'executing') {
    notifyWorkQueued();
  }
  return {
    confirmed,
    stale:response.status===409 || response.status===422 && body?.reason==='plan_digest_mismatch',
    refusal:response.status===422 && typeof body?.error==='string' ? body.error : null,
  };
}
