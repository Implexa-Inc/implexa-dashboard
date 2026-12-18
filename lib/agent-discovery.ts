import { BackendError, callBackend } from '@/lib/api';

export type MarketplaceAgentKind = 'harness' | 'specialist';

export type DiscoveredAgent = {
  id: string;
  slug: string;
  name: string;
  creatorHandle?:string; agentKind?: MarketplaceAgentKind;
  rentalCents?: number;
  job: string;
  builder: { id: string; name: string };
  ownership: 'Available' | 'Hired' | 'Owned';
  limitations: string;
  examples?: Array<{ title?: string | null; body?: string; format?: string }>;
  audience?: string | null;
  prerequisites?: string | null;
  trust?: Record<string, { status: string; count?: number }>;
  /**
   * The `marketplace-evidence-channels.v1` projection. Deliberately UNTYPED
   * here: it arrives from the network and only `parseEvidenceChannels` may
   * decide it is readable. Typing it as trusted would let a malformed payload
   * be rendered as if it had been validated.
   */
  evidenceChannels?: unknown;
  capabilities?: string[];
  permissions?: string[];
  requiredInputs?: { version: 1; fields: Array<{ key: string; label: string; description: string; kind: 'text' | 'choice' | 'file'; required: boolean; options?: string[] }> } | null;
  requirements?: { requirements: Array<{ id: string; requirement_type: string; required: boolean; permission_category: string; setup: { title: string; instructions: string[] } }> };
  version: { id: string; number: string; updatedAt: string; inputContractDigest?: string };
  readiness: { state: 'Available' | 'Installed' | 'Needs setup' | 'Ready' | 'Update available' | 'Disabled' | 'Incompatible' | 'Blocked'; reason: string | null };
  primaryAction: 'View agent' | 'Use agent' | 'Finish setup';
  nativeFirstRun?: true;
  marketplaceSource?: string;
  listing?: { category: string; input: string; sampleCount: number };
  discovery?: { state: 'link_only' | 'discoverable'; featuredPosition: number | null; verifiedBuyers?: number };
  blockedByBuyer?: true;
  ownerMarketplacePreview?: true;
  specialistMatches?: Array<{ name: string; versionId: string; slot: string; connected?: boolean }>;
  testedCompatibility: { executionEngines: string[] };
  update?: null | { fromVersion: string | null; toVersion: string; authorityDiff: { addedCapabilities: string[]; removedCapabilities: string[]; addedPermissions: string[]; removedPermissions: string[]; changesAuthority: boolean; broadensAuthority: boolean } };
  acquisition?: null | { id: string; pinnedVersionId: string; activeVersionId: string; lifecycle: 'installed' | 'disabled' | 'uninstalled' };
  audition?: null | { allowance: number; remaining: number; providerCostMode: 'buyer_owned'; disclosure: string; eligible: boolean };
  auditionConfiguration?: null | { allowance: number; enabled: boolean; maxAllowance: number; providerCostMode: 'buyer_owned'; disclosure: string };
};

export function trainerDiscoveryStatus(agent: DiscoveredAgent | null) {
  if (agent?.ownership !== 'Owned' || !agent.discovery) return null;
  if (agent.discovery.state === 'discoverable') return 'Discoverable in Marketplace';
  const verified = agent.discovery.verifiedBuyers;
  return typeof verified === 'number' && Number.isInteger(verified) && verified >= 0 && verified < 3
    ? `Shared by link · ${verified} of 3 verified users` : 'Shared by link';
}

export type OwnerSharedAgent = { id: string; slug: string; name: string };

type HiringBrief = { id: string; title: string; category: string; description: string };
type HiringRead = { status: 'ready'; briefs: HiringBrief[] } | { status: 'unavailable'; briefs: [] };

export type AgentDiscoveryResult =
  | { status: 'ready'; agents: DiscoveredAgent[]; hiring?: HiringRead; ownShared?: OwnerSharedAgent[] }
  | { status: 'unavailable'; agents: []; reason: string };

export async function listAgentDiscovery(jwt: string): Promise<AgentDiscoveryResult> {
  try {
    const response = await callBackend('/api/v2/agents/discovery?specialists=1&ownLinks=1', { jwt });
    if (!Array.isArray(response?.agents)) throw new Error('Agent discovery response was incomplete.');
    const briefs = response.hiring?.briefs;
    const hiring: HiringRead = response.hiring?.status === 'ready' && Array.isArray(briefs) && briefs.every(item =>
      item && [item.id, item.title, item.category, item.description].every(value => typeof value === 'string' && value.trim()))
      ? { status: 'ready', briefs }
      : { status: 'unavailable', briefs: [] };
    const ownShared: OwnerSharedAgent[] = Array.isArray(response.ownShared)
      ? (response.ownShared as unknown[]).filter((item): item is OwnerSharedAgent => {
        if (!item || typeof item !== 'object') return false;
        const record = item as Record<string, unknown>;
        return [record.id, record.slug, record.name].every(value => typeof value === 'string' && value.trim());
      }) : [];
    return { status: 'ready', agents: response.agents, hiring, ownShared };
  } catch (error) {
    return { status: 'unavailable', agents: [], reason: error instanceof Error ? error.message : 'Agent discovery is unavailable.' };
  }
}

export type AgentResumeResult =
  | { status: 'found'; agent: DiscoveredAgent }
  | { status: 'not_marketplace' }
  | { status: 'unavailable'; reason: string };

export async function getAgentResume(slug: string, jwt: string): Promise<AgentResumeResult> {
  try {
    const response = await callBackend(`/api/v2/agents/discovery/${encodeURIComponent(slug)}?specialists=1`, { jwt });
    return response?.agent ? { status: 'found', agent: response.agent } : { status: 'unavailable', reason: 'Agent resume response was incomplete.' };
  } catch (error) {
    if (error instanceof BackendError && error.status === 404) return { status: 'not_marketplace' };
    return { status: 'unavailable', reason: error instanceof Error ? error.message : 'Agent resume is unavailable.' };
  }
}


export async function getMarketplaceReportTarget(runId: string, jwt: string) {
  try {
    const response = await callBackend(`/api/v2/agents/discovery/reportable-run/${encodeURIComponent(runId)}`, { jwt });
    const target = response?.target;
    return typeof target?.familyId === 'string' && typeof target.versionId === 'string'
      ? { familyId: target.familyId, versionId: target.versionId, active: target.active === true }
      : null;
  } catch {
    return null;
  }
}
