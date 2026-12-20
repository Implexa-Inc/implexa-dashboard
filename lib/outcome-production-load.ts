/**
 * lib/outcome-production-load.ts — server-side reads of outcome productions.
 *
 * Three-valued like lib/agent-discovery.ts: `ok` | `not_found` | `unavailable`.
 * A 200 whose body drifts off the contract is UNAVAILABLE, not empty — the
 * monitor must say "we can't show this production", never render a confident
 * blank ([[parseLiveItems discipline]]).
 *
 * The production and its receipt are read INDEPENDENTLY. They are two facts
 * with two failure modes, and collapsing them means a receipt that is merely
 * late hides a production that read perfectly.
 */

import { BackendError, callBackend } from './api.ts';
import type { ReviewPacket } from './review.ts';
import {
  parseProductionListResponse, parseProductionResponse, parseReceiptResponse,
  type Production, type ProductionReceipt,
} from './outcome-production.ts';
import {
  parseProductionDetail, parseLineageResponse,
  type ProductionDetail, type ProductionLineage,
} from './outcome-production-detail.ts';

/**
 * - `ready`       the receipt is here.
 * - `none`        the production has not settled, so no receipt exists yet.
 * - `unavailable` settled, but we could not read or could not understand it.
 *
 * There is deliberately no "written soon" state. A 404 from the receipt route
 * means both "not yet" and "this backend has no such route", and the two are
 * indistinguishable from here — so promising the user a receipt is on its way
 * would be a claim about the future with no evidence behind it.
 */
export type ReceiptStatus = 'ready' | 'none' | 'unavailable';

const UUID_RE = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export function isSettledTeamRecipient(runId: string, lineage: ProductionLineage | null | undefined): boolean {
  return !!lineage?.isAuthoritative && !lineage.superseded && lineage.viewedRunId === runId
    && lineage.authoritativeRunId === runId && lineage.settled && lineage.productionState === 'succeeded'
    && lineage.ordinal === 1 && lineage.role === 'produce_outcome' && lineage.nodeState === 'settled'
    && lineage.nodeOutcomeLabel === 'succeeded' && lineage.authoritativeRunState === 'completed'
    && lineage.authoritativeRunStatus === 'completed';
}

/**
 * 0762 proves a single typed file from the successful predecessor when the
 * recipient settles. Match the original owner request and both lineages.
 * Only this display decision leaves the server. Continue rechecks authority.
 */
export function teamFileContinuation(
  runId: string, lineage: ProductionLineage | null | undefined, packet: ReviewPacket,
  bindings: unknown,
): boolean {
  if (!isSettledTeamRecipient(runId, lineage)) return false;
  const run = packet.run;
  if (!packet.live || run?.id !== runId || run.runState !== 'completed' || run.status !== 'completed'
    || run.reviewStatus !== 'none' || run.holdKind !== null || run.closeReason !== 'brokered_input_settlement_verified'
    || !packet.submissionAbsent || packet.sources.run !== 'ready' || packet.sources.lineage !== 'ready'
    || packet.lineage.rootRunId !== runId) return false;
  // Only the original's Review packet can attest to a direct child's Stop
  // receipt and refused settlement. Keep every other failed or active version blocking.
  if (!packet.lineage.versions.every(v => v.ownerCancelled === undefined
    ? v.runState === 'completed'
    : v.ownerCancelled === true && v.runState === 'failed' && v.status === 'failed'
      && UUID_RE.test(v.runId) && v.runId.toLowerCase() !== runId.toLowerCase())) return false;
  if (!bindings || typeof bindings !== 'object' || Array.isArray(bindings)) return false;
  const entries = Object.entries(bindings);
  if (entries.length !== 1) return false;
  const [[slot, file]] = entries;
  return !!slot && !['document', 'project_bundle', 'map_clip', 'video', 'video_master'].includes(slot)
    && !slot.startsWith('specialist_') && !!file && typeof file === 'object' && Object.keys(file).length === 2
    && typeof file.artifactId === 'string' && UUID_RE.test(file.artifactId)
    && typeof file.sha256 === 'string' && /^[a-f0-9]{64}$/.test(file.sha256);
}

export type OutcomeProductionLoad =
  | { status: 'ok'; production: Production; receipt: ProductionReceipt | null; receiptStatus: ReceiptStatus }
  | { status: 'not_found' }
  | { status: 'unavailable'; reason: string };

// The receipt and the current production are independent reads. Only compare
// immutable identities and settled amounts. Later files and Judge results can
// appear on a run without changing the record at settlement.
function receiptFor(body: unknown, production: Production | ProductionDetail): ProductionReceipt | null {
  const receipt = parseReceiptResponse(body);
  if (!receipt || receipt.productionId !== production.id || receipt.workItemId !== production.workItemId
    || receipt.planId !== production.planId || receipt.planDigest !== production.planDigest
    || receipt.budget.spentCredits !== production.budget.spentCredits
    || receipt.budget.reservedCredits !== production.budget.reservedCredits
    || receipt.budget.maxBudgetCredits !== production.budget.maxBudgetCredits
    || receipt.childReceipts.length !== production.children.length) return null;
  const { state } = production;
  if ((state === 'succeeded' && receipt.outcome.type !== 'success')
    || (state === 'partial' && receipt.outcome.type !== 'partial')
    || ((state === 'cancelled' || state === 'failed') && receipt.outcome.type !== 'failure')) return null;

  const detail = 'nodes' in production ? production : null;
  if (detail && (detail.nodes.length !== production.children.length || detail.trace.some(event =>
    event.type === 'receipt_recorded' && event.detail.receiptDigest != null
      && event.detail.receiptDigest !== receipt.receiptDigest))) return null;
  for (const [index, child] of production.children.entries()) {
    const step = receipt.selectedPath[index];
    const record = receipt.childReceipts[index];
    if (child.order !== index || child.agentVersionId !== step.agentVersionId
      || child.runId !== record.runId || child.requestId !== record.requestId
      || child.spentCredits !== record.costCredits) return null;
    if (!detail) continue;
    const node = detail.nodes[index];
    const execution = node.execution;
    if (node.agentVersionId !== step.agentVersionId || node.versionNumber !== step.versionNumber
      || execution.requestId !== record.requestId || (record.runId !== null && execution.runId !== record.runId)
      || (execution.outcomeLabel !== null && execution.outcomeLabel !== record.outcome)
      || (execution.creditsSpent !== null && execution.creditsSpent !== record.costCredits)) return null;
    for (const file of receipt.artifacts) {
      if (file.runId !== record.runId) continue;
      const match = execution.artifacts.find(artifact => artifact.id === file.id);
      if (!match && execution.truncated.includes('artifacts')) continue;
      if (!match || match.runId !== file.runId || match.digest !== file.digest
        || match.role !== file.kind || match.relativePath !== file.relativePath) return null;
    }
  }
  return receipt;
}

export async function loadOutcomeProduction(productionId: string, jwt: string): Promise<OutcomeProductionLoad> {
  let production: Production | null;
  try {
    const response = await callBackend(`/api/v2/outcome-productions/${encodeURIComponent(productionId)}`, { jwt });
    production = parseProductionResponse(response, productionId);
  } catch (error) {
    if (error instanceof BackendError && error.status === 404) return { status: 'not_found' };
    return { status: 'unavailable', reason: error instanceof Error ? error.message : 'The production is unavailable.' };
  }
  if (!production) return { status: 'unavailable', reason: 'The production response did not match the contract.' };

  // Settlement is the backend's own flag, never inferred from the state string:
  // a stopped or failed production settles too, and its receipt is the only
  // account of what was spent and what came back.
  if (!production.settled) return { status: 'ok', production, receipt: null, receiptStatus: 'none' };

  try {
    const response = await callBackend(`/api/v2/outcome-productions/${encodeURIComponent(productionId)}/receipt`, { jwt });
    const receipt = receiptFor(response, production);
    // The production itself read cleanly, so it RENDERS either way. A missing
    // or drifted receipt is reported as its own gap rather than blanking a page
    // that can already answer "what happened".
    if (!receipt) return { status: 'ok', production, receipt: null, receiptStatus: 'unavailable' };
    return { status: 'ok', production, receipt, receiptStatus: 'ready' };
  } catch {
    return { status: 'ok', production, receipt: null, receiptStatus: 'unavailable' };
  }
}

export type OutcomeProductionListLoad =
  | { status: 'ready'; productions: Production[]; truncated?: boolean }
  /**
   * This deployment has no outcome-production list route at all. Distinct from
   * `unavailable` because it is not a fault the user can act on or should be
   * warned about: /work is a shared surface, and an alarming banner about a
   * capability the backend has never offered is noise for every user of it.
   */
  | { status: 'absent' }
  | { status: 'unavailable'; reason: string };

/**
 * Every outcome production the owner has, newest first.
 *
 * Without this, a started production is reachable only from the redirect that
 * created it — navigate away and the running work, its budget, and its one
 * stop control are gone.
 */
export async function listOutcomeProductions(jwt: string, options: {activeOnly?: boolean} = {}): Promise<OutcomeProductionListLoad> {
  try {
    const response = await callBackend(`/api/v2/outcome-productions${options.activeOnly ? '?activeOnly=1' : ''}`, { jwt });
    const productions = parseProductionListResponse(response);
    if (!productions) return { status: 'unavailable', reason: 'The productions response did not match the contract.' };
    return { status: 'ready', productions, ...(options.activeOnly ? {truncated: response.truncated === true || (response.truncated === undefined && productions.length >= 20)} : {}) };
  } catch (error) {
    // A 404 here is the deployment saying "I have no such route", not "your
    // productions failed to load" — so it renders nothing rather than putting
    // a permanent warning on /work for every user of a feature that does not
    // exist yet.
    if (error instanceof BackendError && (error.status === 404
      || error.status === 503 && error.body?.reason === 'orchestration_unavailable')) return { status: 'absent' };
    return { status: 'unavailable', reason: error instanceof Error ? error.message : 'Your productions are unavailable.' };
  }
}

export type OutcomeProductionDetailLoad =
  | { status: 'ok'; detail: ProductionDetail; receipt: ProductionReceipt | null; receiptStatus: ReceiptStatus }
  | { status: 'not_found' }
  /**
   * This deployment has the monitor route but not the detail one — an older
   * backend. The production still renders from the monitor projection; only
   * the per-agent breakdown is missing, and the page says which.
   */
  | { status: 'absent'; production: Production; receipt: ProductionReceipt | null; receiptStatus: ReceiptStatus }
  | { status: 'unavailable'; reason: string };

/**
 * The Production page's read: ONE bounded server request for the canonical
 * multi-agent view, plus the receipt once the production has settled.
 *
 * Deliberately NOT two reads of the same production. The detail route already
 * returns the whole monitor contract, so asking for /:id as well would double
 * the parent read on every poll to save nothing.
 */
export async function loadOutcomeProductionDetail(
  productionId: string, jwt: string,
): Promise<OutcomeProductionDetailLoad> {
  let body: unknown;
  try {
    body = await callBackend(`/api/v2/outcome-productions/${encodeURIComponent(productionId)}/detail`, { jwt });
  } catch (error) {
    // A 404 is ambiguous between "no such production" and "no such route", and
    // the two must not be conflated: falling back to the monitor read settles
    // it — if THAT answers, the deployment simply predates this page.
    if (error instanceof BackendError && error.status === 404) {
      const fallback = await loadOutcomeProduction(productionId, jwt);
      if (fallback.status === 'ok') {
        return {
          status: 'absent',
          production: fallback.production,
          receipt: fallback.receipt,
          receiptStatus: fallback.receiptStatus,
        };
      }
      return fallback.status === 'not_found'
        ? { status: 'not_found' }
        : { status: 'unavailable', reason: fallback.reason };
    }
    return { status: 'unavailable', reason: error instanceof Error ? error.message : 'The production is unavailable.' };
  }

  const production = parseProductionResponse(body, productionId);
  // Distinct wording from loadOutcomeProduction's: the two reads have two
  // failure modes and a reader who sees this needs to know WHICH route drifted.
  if (!production) return { status: 'unavailable', reason: 'The production detail response did not match the contract.' };
  const detail = parseProductionDetail((body as { production?: unknown })?.production, production);
  if (!detail) return { status: 'unavailable', reason: 'The production detail did not match the contract.' };

  if (!detail.settled) return { status: 'ok', detail, receipt: null, receiptStatus: 'none' };
  try {
    const response = await callBackend(`/api/v2/outcome-productions/${encodeURIComponent(productionId)}/receipt`, { jwt });
    const receipt = receiptFor(response, detail);
    if (!receipt) return { status: 'ok', detail, receipt: null, receiptStatus: 'unavailable' };
    return { status: 'ok', detail, receipt, receiptStatus: 'ready' };
  } catch {
    return { status: 'ok', detail, receipt: null, receiptStatus: 'unavailable' };
  }
}

/**
 * Is this run part of an outcome production, and is it the run the parent
 * considers authoritative?
 *
 * Only explicit null confirms independent work. Preserve the parser's
 * undefined for unavailable reads. A disabled deployment can still contain
 * historical productions, so that response needs separate evidence.
 */
export async function loadProductionLineage(runId: string, jwt: string): Promise<ProductionLineage | null | undefined | 'disabled'> {
  try {
    const response = await callBackend(
      `/api/v2/outcome-productions/runs/${encodeURIComponent(runId)}/lineage`, { jwt });
    const lineage = parseLineageResponse(response);
    return lineage && lineage.viewedRunId !== runId ? undefined : lineage;
  } catch (error) {
    if (error instanceof BackendError && error.status === 503 && error.body?.reason === 'orchestration_unavailable') return 'disabled';
    return undefined;
  }
}
