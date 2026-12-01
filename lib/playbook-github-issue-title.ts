export type PlaybookGithubIssueTitle = {
  repository: string;
  issueNumber: number;
  beforeTitle: string;
  afterTitle: string;
  approvalDigest: string;
  state: 'pending' | 'pending_verification' | 'verified';
  receipt: { eventId: number; eventAt: string } | null;
};

function positiveId(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

export function parsePlaybookGithubIssueTitle(value: unknown): PlaybookGithubIssueTitle | null {
  if (typeof value !== 'object' || value === null) return null;
  const action = value as Record<string, unknown>;
  const { repository, issueNumber, beforeTitle, afterTitle, approvalDigest, state, receipt } = action;
  if (typeof repository !== 'string' || !/^[a-z0-9-]+\/[a-z0-9_.-]+$/i.test(repository)
      || ['.', '..'].includes(repository.split('/')[1]) || !positiveId(issueNumber)
      || typeof beforeTitle !== 'string' || !beforeTitle || typeof afterTitle !== 'string' || !afterTitle
      || typeof approvalDigest !== 'string' || !/^[0-9a-f]{64}$/.test(approvalDigest)
      || (state !== 'pending' && state !== 'pending_verification' && state !== 'verified')) return null;
  if (state !== 'verified') return { repository, issueNumber, beforeTitle, afterTitle, approvalDigest, state, receipt: null };
  if (typeof receipt !== 'object' || receipt === null) return null;
  const { eventId, eventAt, title } = receipt as Record<string, unknown>;
  if (!positiveId(eventId) || typeof eventAt !== 'string' || !Number.isFinite(Date.parse(eventAt))
      || title !== afterTitle) return null;
  return { repository, issueNumber, beforeTitle, afterTitle, approvalDigest, state, receipt: { eventId, eventAt } };
}
