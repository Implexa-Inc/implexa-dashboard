import type { WorkflowInputContract } from './workflow-input-contract';
import type { DiscoveredAgent } from './agent-discovery';

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const id = (value: unknown): value is string => typeof value === 'string' && uuid.test(value);
export const validProposalHandle = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{120,800}$/.test(value);

export type ProposalPin = {
  handle: string; accountId: string; workflowId: string; workflowVersionId: string;
  workflowSlug: string; inputContractDigest: string; expiresAt: string;
  inputFormats?: Array<[string, string]>;
};

const outputLabels = new Map([
  ['csv', 'CSV file'], ['pdf', 'PDF document'], ['xlsx', 'Excel workbook'], ['pptx', 'PowerPoint deck'],
  ['spreadsheet', 'Spreadsheet'], ['presentation', 'Presentation'],
  ['editable_project', 'Editable project'], ['mp4', 'MP4 video'],
  ['preserve_audio', 'Keep original audio'], ['verification_report', 'Verification report'],
]);

export type ProposalState = { state: 'review'; pin: ProposalPin; name: string; outputs: string[] }
  | { state: 'expired' | 'unavailable' | 'submitted' | 'failed' | 'cancelled'; runId?: string };

// Never forward a server-provided URL or proposal document to the renderer.
export function readProposal(data: unknown, handle: string, accountId: string, now = Date.now()): ProposalState {
  const unavailable = { state: 'unavailable' } as const;
  if (!validProposalHandle(handle) || !id(accountId) || !data || typeof data !== 'object') return unavailable;
  const r = data as Record<string, unknown>;
  if (r.ok !== true || typeof r.status !== 'string') return unavailable;
  if (r.status === 'expired') return { state: 'expired' };
  if (r.status !== 'awaiting_review') {
    if (id(r.runId)) return { state: 'submitted', runId: r.runId };
    if (r.status === 'failed' || r.status === 'preparation_failed') return { state: 'failed' };
    if (r.status === 'cancelled' || r.status === 'preparation_cancelled') return { state: 'cancelled' };
    if (id(r.requestId) || id(r.preparationId)) return { state: 'submitted' };
    return unavailable;
  }
  if (r.runId || r.requestId || r.preparationId || !r.proposal || typeof r.proposal !== 'object') return unavailable;
  const p = r.proposal as Record<string, unknown>;
  if (!id(p.workflowId) || !id(p.workflowVersionId)
    || typeof p.workflowSlug !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,159}$/.test(p.workflowSlug)
    || typeof p.name !== 'string' || !p.name.trim()
    || typeof p.inputContractDigest !== 'string' || !/^[a-f0-9]{64}$/.test(p.inputContractDigest)
    || p.rentalCents !== 0 || p.maxBudgetCredits !== 0
    || !Array.isArray(p.executionEngines) || p.executionEngines.length !== 1 || p.executionEngines[0] !== 'codex'
    || typeof p.expiresAt !== 'string' || !Number.isFinite(Date.parse(p.expiresAt))) return unavailable;
  if (Date.parse(p.expiresAt) <= now) return { state: 'expired' };
  const outputs: string[] = [];
  if (p.reviewOutputs !== undefined) {
    if (!Array.isArray(p.reviewOutputs)) return unavailable;
    for (const key of p.reviewOutputs) {
      const label = typeof key === 'string' && outputLabels.get(key);
      if (!label || outputs.includes(label)) return unavailable;
      outputs.push(label);
    }
  }
  // Formats are paired by the server against the pinned input contract.
  // Older review responses can authorize only the original MP4 picker.
  const formats: Array<[string, string]> = [];
  if (p.inputFormats !== undefined) {
    if (!Array.isArray(p.inputFormats) || !p.inputFormats.length || p.inputFormats.length > 32) return unavailable;
    for (const pair of p.inputFormats) {
      if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string' || typeof pair[1] !== 'string'
          || !/^(?:video|image|audio|text|application)\/[a-z0-9.+-]{1,100}$/.test(pair[0])
          || !/^\.[a-z0-9]{1,10}$/.test(pair[1]) || pair[1] === '.zip') return unavailable;
      formats.push([pair[0], pair[1]]);
    }
  }
  return { state: 'review', name: p.name, outputs, pin: {
    handle, accountId, ...(formats.length ? { inputFormats: formats } : {}), workflowId: p.workflowId, workflowVersionId: p.workflowVersionId,
    workflowSlug: p.workflowSlug, inputContractDigest: p.inputContractDigest, expiresAt: p.expiresAt,
  } };
}

export function proposalInstallation(pin: ProposalPin, agent: DiscoveredAgent) {
  if (agent.id !== pin.workflowId || agent.slug !== pin.workflowSlug || agent.version?.id !== pin.workflowVersionId
    || agent.version.inputContractDigest !== pin.inputContractDigest
    || agent.ownership === 'Owned' || agent.blockedByBuyer || agent.update || agent.nativeFirstRun !== true
    || (agent.rentalCents ?? 0) !== 0 || !agent.marketplaceSource
    || !agent.testedCompatibility?.executionEngines?.includes('codex')) return 'blocked';
  const a = agent.acquisition;
  if (agent.readiness?.state === 'Available' && (!a || a.lifecycle === 'uninstalled')) return 'acquire';
  if (a?.lifecycle !== 'installed' || a.pinnedVersionId !== pin.workflowVersionId || a.activeVersionId !== pin.workflowVersionId) return 'blocked';
  return agent.readiness?.state === 'Ready' || agent.readiness?.state === 'Needs setup'
    || (agent.readiness?.state === 'Blocked' && agent.readiness.reason === 'desktop_readiness_not_proven')
    ? 'installed' : 'blocked';
}

export function proposalFields(contract: WorkflowInputContract | null, pin: ProposalPin) {
  const fields = contract?.fields;
  if (!Array.isArray(fields) || contract?.version !== 1 || contract.followUp?.length
    || fields.some(f => !f || f.cardinality !== 'one' || f.freshEachRun !== true || !['file','choice'].includes(f.kind)
      || typeof f.key !== 'string' || !/^[a-z][a-z0-9_]*$/.test(f.key)
      || (f.kind === 'choice' && (!Array.isArray(f.options) || !f.options.length)))
    || new Set(fields.map(f => f.key)).size !== fields.length) return null;
  const files = fields.filter(f => f.kind === 'file');
  const [file] = files;
  const accept = file?.accept;
  if (files.length !== 1 || !file.required || file.key === 'project_bundle' || file.accessKey
    || accept?.directorySnapshot || accept?.mutable || !Array.isArray(accept?.mediaTypes)
    || !Array.isArray(accept.extensions) || !(accept.mediaTypes.length || accept.extensions.length)) return null;
  const formats = (pin.inputFormats ?? [['video/mp4', '.mp4']]).filter(([mime, ext]) =>
    (!accept.extensions.length || accept.extensions.includes(ext))
      && (!accept.mediaTypes.length || accept.mediaTypes.some(rule => typeof rule === 'string'
        && (rule.endsWith('/*') ? mime.startsWith(rule.slice(0, -1)) : rule === mime))));
  return formats.length ? { file, formats, choices: fields.filter(f => f.kind === 'choice') } : null;
}

type Selection = {inputSessionId: string; inputKey: string; selectionId: string; requiredMachineId: string;
  sizeBytes: number; mediaType: string; fileExtension: string | null};

export function proposalPost(pin: ProposalPin, data: {
  accountId?: string; slug: string; versionId: string | null; digest: string | null;
  contract: WorkflowInputContract | null; machineId: string | null; sessionId: string | null;
  bindings: Record<string, unknown>; selections: Record<string, Selection>;
}) {
  const fields = proposalFields(data.contract, pin);
  const machineId = data.machineId;
  if (!fields || !validProposalHandle(pin.handle) || !machineId || !id(data.sessionId)
    || data.accountId !== pin.accountId || data.slug !== pin.workflowSlug || data.versionId !== pin.workflowVersionId
    || data.digest !== pin.inputContractDigest || !(Date.parse(pin.expiresAt) > Date.now()))
    throw Error('This proposal changed or expired. Check the proposal again before running.');
  const key = fields.file.key;
  const file = data.selections[key];
  if (!file || Object.keys(data.selections).length !== 1 || file.inputKey !== key || !id(file.selectionId)
    || file.requiredMachineId !== machineId || file.inputSessionId !== data.sessionId
    || !Number.isSafeInteger(file.sizeBytes) || file.sizeBytes <= 0
    || !fields.formats.some(([mime, ext]) => file.mediaType === mime && file.fileExtension === ext))
    throw Error('Choose a matching file on this Mac to continue.');
  const inputBindings: Record<string, string> = {};
  for (const field of fields.choices) {
    const value = data.bindings[field.key];
    if (!field.required && (value == null || value === '')) continue;
    if (typeof value !== 'string' || !field.options?.includes(value)) throw Error('Review the selected option.');
    inputBindings[field.key] = value;
  }
  if (Object.keys(data.bindings).some(k => !(k === key && data.bindings[k] === '') && !fields.choices.some(f => f.key === k)))
    throw Error('Review the inputs for this proposal.');
  const { selectionId, sizeBytes, mediaType, fileExtension } = file;
  return {
    agentProposalHandle: pin.handle, workflowSlug: pin.workflowSlug, workflowVersionId: pin.workflowVersionId,
    inputContractDigest: pin.inputContractDigest, source: 'dashboard', kind: 'run', inputBindings,
    inputSessionId: data.sessionId, executionMachineId: machineId, requiredMachineId: machineId,
    deferredInputManifest: { [key]: { selectionId, sizeBytes, mediaType, fileExtension } },
  };
}

// A proposal has exactly one deferred preparation. A generic queue receipt is insufficient.
export function isProposalPreparation(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const receipt = value as { ok?: boolean; preparing?: boolean; preparation?: {id?: string}; request?: unknown };
  return receipt.ok === true && receipt.preparing === true && id(receipt.preparation?.id) && !receipt.request;
}

// Only explicit no-creation responses can return the user to review. Never
// reflect backend text, accept a redirect or infer safety from a 409 alone.
export function proposalRefusal(error: unknown, setupRequired: boolean) {
  if (!error || typeof error !== 'object') return null;
  const { status, body } = error as {status?: number; body?: Record<string,unknown>};
  if (!body || body.ok === true || body.preparation || body.request || body.preparationId || body.requestId || body.runId) return null;
  if (status === 410 && body.reason === 'agent_review_expired')
    return { action: 'new', message: 'This proposal expired. Ask your assistant for a new proposal.' } as const;
  if (status !== 409) return null;
  if (body.reason === 'agent_review_changed')
    return { action: 'new', message: 'The agent or its requirements changed. Ask your assistant for a new proposal to review.' } as const;
  if (body.reason === 'agent_review_engine_conflict')
    return { action: 'preference', message: 'Your saved choice is Claude. This proposal uses Codex. Review the engine in Setup before confirming again.' } as const;
  if (body.reason === 'agent_review_codex_required')
    return { action: 'engines', message: 'Finish setting up Codex on this Mac, then return to confirm this run.' } as const;
  if (setupRequired)
    return { action: 'setup', message: 'Finish this agent’s setup on this Mac, then return to confirm the run.' } as const;
  return null;
}
