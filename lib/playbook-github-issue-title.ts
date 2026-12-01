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

function validTitle(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && [...value].length <= 256 && !/[\p{Cc}\p{Cf}]/u.test(value);
}

export function parsePlaybookGithubIssueTitle(value: unknown): PlaybookGithubIssueTitle | null {
  if (typeof value !== 'object' || value === null) return null;
  const action = value as Record<string, unknown>;
  const { repository, issueNumber, beforeTitle, afterTitle, approvalDigest, state, receipt } = action;
  if (typeof repository !== 'string' || !/^[a-z0-9-]+\/[a-z0-9_.-]+$/i.test(repository)
      || ['.', '..'].includes(repository.split('/')[1]) || !positiveId(issueNumber)
      || !validTitle(beforeTitle) || !validTitle(afterTitle)
      || typeof approvalDigest !== 'string' || !/^[0-9a-f]{64}$/.test(approvalDigest)
      || (state !== 'pending' && state !== 'pending_verification' && state !== 'verified')) return null;
  if (state !== 'verified') return { repository, issueNumber, beforeTitle, afterTitle, approvalDigest, state, receipt: null };
  if (typeof receipt !== 'object' || receipt === null) return null;
  const { eventId, eventAt, title } = receipt as Record<string, unknown>;
  if (!positiveId(eventId) || typeof eventAt !== 'string' || !Number.isFinite(Date.parse(eventAt))
      || title !== afterTitle) return null;
  return { repository, issueNumber, beforeTitle, afterTitle, approvalDigest, state, receipt: { eventId, eventAt } };
}

function markdownLiteral(value: string) {
  const text = value.replace(/[\r\n\u2028\u2029]+/g, ' ');
  const longestFence = Math.max(0, ...(text.match(/`+/g) ?? []).map(ticks => ticks.length));
  const fence = '`'.repeat(longestFence + 1);
  return `${fence} ${text} ${fence}`;
}

export function recoverGithubIssueTitleSummary(runState: unknown, action: PlaybookGithubIssueTitle | null): string | null {
  if (runState !== 'failed' || action?.state !== 'verified' || !action.receipt) return null;
  const { eventId, eventAt } = action.receipt;
  return [
    '# GitHub issue title change',
    '',
    `- **Issue** ${markdownLiteral(action.repository)} #${action.issueNumber}`,
    `- **Previous title** ${markdownLiteral(action.beforeTitle)}`,
    `- **Confirmed title** ${markdownLiteral(action.afterTitle)}`,
    `- **GitHub timeline event** ${eventId}`,
    `- **Confirmed at** ${new Date(eventAt).toISOString()}`,
    '',
    'Tukido recovered this summary from the verified GitHub receipt after the worker’s delivery step failed.',
    '',
  ].join('\n');
}
