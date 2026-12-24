import { callBackend } from '@/lib/api';

const path = '/api/v2/data-rights/me/marketplace-research';
const initialRevision = '00000000-0000-0000-0000-000000000000';
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export type ResearchChoice = {
  enabled: boolean;
  revision: string;
  accountId: string;
  organizationId: string;
};

function readChoice(value: unknown, expectedAccount: string): ResearchChoice | null {
  if (!value || typeof value !== 'object') return null;
  const { ok, enabled, revision, accountId, organizationId } = value as Record<string, unknown>;
  if (ok !== true || typeof enabled !== 'boolean'
    || typeof accountId !== 'string' || !uuid.test(accountId) || accountId === initialRevision || accountId !== expectedAccount
    || typeof organizationId !== 'string' || !uuid.test(organizationId) || organizationId === initialRevision
    || typeof revision !== 'string' || !uuid.test(revision) || (enabled && revision === initialRevision)) return null;
  return { enabled, revision, accountId, organizationId };
}

export async function readResearchChoice(jwt: string, accountId: string) {
  return readChoice(await callBackend(path, { jwt, method: 'GET' }), accountId);
}

export async function changeResearchChoice(jwt: string, current: ResearchChoice) {
  const { accountId, organizationId, revision } = current;
  const enabled = !current.enabled;
  const result = readChoice(await callBackend(path, {
    jwt, method: 'POST', body: { enabled, revision, accountId, organizationId },
  }), accountId);
  if (!result || result.organizationId !== organizationId || result.enabled !== enabled
    || result.revision === initialRevision || result.revision.toLowerCase() === revision.toLowerCase()) return null;
  return result;
}
