/**
 * lib/outcome-production-actions.ts — the outcome-production write-path
 * allowlist.
 *
 * PURE, mirroring lib/generation-proposal-actions.ts: every client action maps
 * to exactly one upstream call with exactly the fields it needs. No
 * passthrough. This is the security boundary of a path that reserves BUDGET
 * under the user's JWT, so the browser's payload is validated here — on the
 * server side of the JWT boundary — before anything reaches the backend.
 */

export type OutcomeProductionUpstream = {
  path: string;
  method: 'GET' | 'POST';
  body: Record<string, unknown> | null;
  idempotencyKey?: string;
};

import { declaredOutcomeInputs, declaredSpecialistInputs, isOutcomeInputKey, isOutcomeQuality, isStandardOutcomeInput, type OutcomeHandoffAgent } from './outcome-production.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA256 = /^[a-f0-9]{64}$/i;
const id = (v: unknown): string | null => (typeof v === 'string' && UUID.test(v.trim()) ? v.trim() : null);

export const HANDOFF_AGENTS_PATH = '/api/v2/outcome-productions/agent-handoffs';
export const CHECK_AGENT_INPUTS = 'Check the installed agents’ required file inputs.';

function inputReferences(v: unknown): Array<{ kind: 'artifact'; id: string; digest: string; description: string; input_type: string; input_session_id: string }> | string {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > 10) return 'At most 10 verified artifacts are supported.';
  const out: Array<{ kind: 'artifact'; id: string; digest: string; description: string; input_type: string; input_session_id: string }> = [];
  for (const raw of v) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 'A valid artifact reference is required.';
    const a = raw as Record<string, unknown>;
    const artifactId = id(a.id);
    const description = typeof a.description === 'string' ? a.description.trim() : '';
    if (a.kind !== 'artifact' || !artifactId) return 'Each input must be a verified Desktop artifact.';
    if (typeof a.digest !== 'string' || !SHA256.test(a.digest)) return 'Each input needs a valid SHA-256 digest.';
    if (description.length < 1 || description.length > 300) return 'Each input needs a description of 1–300 characters.';
    if (!isOutcomeInputKey(a.input_type)) return 'Each input needs a valid input type.';
    const inputSessionId = id(a.input_session_id);
    if (!inputSessionId) return 'Each input must retain its verified Desktop input session.';
    out.push({ kind: 'artifact', id: artifactId, digest: a.digest, description, input_type: a.input_type, input_session_id: inputSessionId });
  }
  return out;
}

function exactHandoff(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)
      || Object.keys(raw).sort().join(',') !== 'consumer_version_id,input_type,producer_version_id') return null;
  const selection = raw as Record<string, unknown>;
  const producer = id(selection.producer_version_id)?.toLowerCase();
  const consumer = id(selection.consumer_version_id)?.toLowerCase();
  if (!producer || !consumer || producer === consumer || !isOutcomeInputKey(selection.input_type)) return null;
  return { producer_version_id: producer, consumer_version_id: consumer, input_type: selection.input_type };
}

export function resolveOutcomeProductionAction(action: string, b: Record<string, unknown>, agents?: OutcomeHandoffAgent[]): OutcomeProductionUpstream | string {
  switch (action) {
    case 'agent_handoffs': {
      if (b.agent_handoff === undefined) return { path: HANDOFF_AGENTS_PATH, method: 'GET', body: null };
      const pair = exactHandoff(b.agent_handoff);
      if (!pair) return 'Choose two exact agent versions and one file to hand off.';
      return { path: HANDOFF_AGENTS_PATH + '?' + new URLSearchParams(pair).toString(), method: 'GET', body: null };
    }
    case 'specialists':
    case 'connect_specialist': {
      const versionId = id(b.primaryVersionId);
      if (!versionId) return 'Choose an installed agent.';
      const path = `/api/v2/outcome-productions/specialists/${versionId}`;
      if (action === 'specialists') return { path, method: 'GET', body: null };
      const specialistId = id(b.specialistId);
      if (!specialistId || typeof b.connected !== 'boolean') return 'Choose a specialist to connect.';
      return { path, method: 'POST', body: { specialistId, connected: b.connected } };
    }
    case 'prepare': {
      const idempotencyKey = id(b.idempotency_key);
      if (!idempotencyKey) return 'A valid idempotency key is required.';
      const goal = typeof b.goal === 'string' ? b.goal.trim() : '';
      if (goal.length < 8 || goal.length > 2000) return 'Describe the outcome in a sentence or two.';
      const hasRunInstructions = b.run_instructions !== undefined;
      const runInstructions = !hasRunInstructions
        ? ''
        : typeof b.run_instructions === 'string' ? b.run_instructions.trim() : null;
      if (hasRunInstructions && (runInstructions === null || runInstructions.length < 1 || runInstructions.length > 2000)) {
        return 'Run instructions must be 1–2,000 characters when provided.';
      }
      if (!isOutcomeQuality(b.quality)) return 'A valid quality is required.';
      if (!Number.isInteger(b.max_budget_credits) || (b.max_budget_credits as number) < 1 || (b.max_budget_credits as number) > 100000) {
        return 'The credit limit must be a whole number from 1 to 100,000.';
      }
      let deadlineAt: string | null = null;
      if (b.deadline_at !== undefined && b.deadline_at !== null && b.deadline_at !== '') {
        if (typeof b.deadline_at !== 'string' || Number.isNaN(Date.parse(b.deadline_at))) return 'A valid deadline is required.';
        deadlineAt = new Date(b.deadline_at).toISOString();
      }
      const ceiling = b.consequential_action_ceiling;
      if (!ceiling || typeof ceiling !== 'object' || Array.isArray(ceiling)) return 'A consequential action ceiling is required.';
      const c = ceiling as Record<string, unknown>;
      if (!Number.isInteger(c.max_provider_calls) || (c.max_provider_calls as number) < 0) return 'A valid provider-call ceiling is required.';
      if (!Number.isInteger(c.max_spend_minor) || (c.max_spend_minor as number) < 0) return 'A valid spend ceiling is required.';
      if (c.currency !== 'USD') return 'The spend ceiling currency must be USD.';
      const refs = inputReferences(b.input_references);
      if (typeof refs === 'string') return refs;
      let clarificationTaskKey: string | undefined;
      if (b.clarification_task_key !== undefined) {
        clarificationTaskKey = typeof b.clarification_task_key === 'string' ? b.clarification_task_key.trim() : '';
        if (!clarificationTaskKey || clarificationTaskKey.length > 200) return 'A valid clarification choice is required.';
      }
      let agentHandoff: {producer_version_id:string;consumer_version_id:string;input_type:string}|undefined;
      if (b.agent_handoff !== undefined) {
        const pair = exactHandoff(b.agent_handoff);
        if (!pair || clarificationTaskKey) return 'Choose two exact agent versions and one file to hand off.';
        agentHandoff = pair;
      }
      let specialists: {primary_version_id: string; version_ids: string[]} | undefined;
      if (b.specialists !== undefined) {
        const raw = b.specialists;
        if (!raw || typeof raw !== 'object' || Array.isArray(raw) || agentHandoff || clarificationTaskKey) {
          return 'Choose connected specialists for this run.';
        }
        const selection = raw as Record<string, unknown>;
        const primary = id(selection.primary_version_id)?.toLowerCase();
        const choices = Array.isArray(selection.version_ids) && selection.version_ids.length <= 10
          ? selection.version_ids.map(value => id(value)?.toLowerCase()) : [];
        if (!primary || !choices.length || choices.some(choice => !choice || choice === primary)
            || new Set(choices).size !== choices.length) return 'Choose up to ten connected specialists for this run.';
        specialists = { primary_version_id: primary, version_ids: choices as string[] };
      }
      const extra = refs.filter(ref => !isStandardOutcomeInput(ref.input_type));
      if (extra.length) {
        if ((specialists && refs.length !== 1) || new Set(extra.map(ref => ref.input_type)).size !== extra.length) return 'Choose one file per required agent input.';
        if (!agents) return CHECK_AGENT_INPUTS;
        const allowed = specialists
          ? declaredSpecialistInputs(agents, specialists.primary_version_id, specialists.version_ids)
          : declaredOutcomeInputs(agents, agentHandoff);
        if (extra.some(ref => !allowed.has(ref.input_type))) return 'Check the selected agents and choose their required files again.';
      }
      return {
        path: '/api/v2/outcome-productions/prepare', method: 'POST',
        idempotencyKey,
        body: {
          goal,
          ...(runInstructions ? { run_instructions: runInstructions } : {}),
          quality: b.quality, deadline_at: deadlineAt,
          max_budget_credits: b.max_budget_credits,
          consequential_action_ceiling: {
            max_provider_calls: c.max_provider_calls,
            max_spend_minor: c.max_spend_minor,
            currency: 'USD',
          },
          input_references: refs,
          ...(clarificationTaskKey ? { clarification_task_key: clarificationTaskKey } : {}),
          ...(agentHandoff ? { agent_handoff: agentHandoff } : {}),
          ...(specialists ? { specialists } : {}),
        },
      };
    }
    case 'start': {
      const productionId = id(b.productionId);
      if (!productionId) return 'A valid productionId is required.';
      if (typeof b.expected_plan_digest !== 'string' || !SHA256.test(b.expected_plan_digest)) return 'A valid expected_plan_digest is required.';
      return {
        path: `/api/v2/outcome-productions/${productionId}/start`, method: 'POST',
        body: { expected_plan_digest: b.expected_plan_digest },
      };
    }
    case 'cancel': {
      const productionId = id(b.productionId);
      if (!productionId) return 'A valid productionId is required.';
      return { path: `/api/v2/outcome-productions/${productionId}/cancel`, method: 'POST', body: {} };
    }
    case 'choose_document': {
      const productionId = id(b.productionId);
      const runId = id(b.runId);
      const artifactId = id(b.artifactId);
      if (!productionId || !runId || !artifactId || typeof b.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(b.sha256)) {
        return 'A valid document choice is required.';
      }
      return {
        path: `/api/v2/outcome-productions/${productionId}/reconcile`, method: 'POST',
        body: { document_choice: { run_id: runId, artifact_id: artifactId, sha256: b.sha256 } },
      };
    }
    case 'reconcile': {
      const productionId = id(b.productionId);
      if (!productionId) return 'A valid productionId is required.';
      return { path: `/api/v2/outcome-productions/${productionId}/reconcile`, method: 'POST', body: {} };
    }
    default:
      return 'Unknown action.';
  }
}
