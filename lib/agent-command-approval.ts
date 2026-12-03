import { callBackend } from '@/lib/api';

const APPROVAL_PATH = '/api/v2/me/agent-command-approval';

export type CommandApproval = {
  granted: boolean;
  available: boolean;
  needsConfirmation: boolean;
};

type Challenge = { challengeId: string; expiresAt: string };

function commandApprovalBridge() {
  return (window as Window & {
    implexaDesktop?: {
      commandApproval?: (decision: { operation: 'check'; accountId: string }) => Promise<{ ok?: boolean }>;
    };
  }).implexaDesktop;
}

export async function commandApprovalAccountMatches(accountId: string) {
  const bridge = commandApprovalBridge();
  if (!bridge) return true;
  return (await bridge.commandApproval?.({ operation: 'check', accountId }))?.ok === true;
}

export async function readAgentCommandApproval(token: string, signal?: AbortSignal): Promise<CommandApproval | null> {
  const result = await callBackend(APPROVAL_PATH, { jwt: token, signal });
  if (result?.ok !== true || typeof result.granted !== 'boolean') return null;
  return {
    // Legacy responses had no availability marker and no independent proof.
    granted: typeof result.available === 'boolean' && result.granted,
    available: result.available === true,
    needsConfirmation: result.needsConfirmation === true,
  };
}

export async function startAgentCommandConfirmation(accountId: string, token: string, signal?: AbortSignal): Promise<Challenge> {
  const result = await callBackend(`${APPROVAL_PATH}/challenge`, {
    jwt: token, method: 'POST', body: { accountId }, signal,
  });
  if (result?.ok !== true || typeof result.challengeId !== 'string' || !result.challengeId
      || typeof result.expiresAt !== 'string' || !Number.isFinite(Date.parse(result.expiresAt))) {
    throw Error('Could not send a confirmation code. Try again.');
  }
  return { challengeId: result.challengeId, expiresAt: result.expiresAt };
}

export async function confirmAgentCommandApproval(accountId: string, challengeId: string, code: string, token: string, signal?: AbortSignal) {
  const result = await callBackend(APPROVAL_PATH, {
    jwt: token, method: 'POST', body: { accountId, granted: true, challengeId, code }, signal,
  });
  if (result?.ok !== true || result.granted !== true) throw Error('Could not confirm command access. Try again.');
}

export async function revokeAgentCommandApproval(accountId: string, token: string) {
  const result = await callBackend(APPROVAL_PATH, { jwt: token, method: 'POST', body: { accountId, granted: false } });
  if (result?.ok !== true || result.granted !== false) throw Error('Could not turn off command access. Try again.');
}

export function commandApprovalErrorCode(error: unknown) {
  const code = (error as { body?: { code?: unknown } } | null)?.body?.code;
  return typeof code === 'string' ? code : null;
}

export function commandApprovalError(error: unknown, fallback: string) {
  switch (commandApprovalErrorCode(error)) {
    case 'unauthorized': return 'Your sign-in has ended. Sign in again to manage command access.';
    case 'owner_command_sign_in_required': return 'Sign in to Tukido to allow commands for this agent.';
    case 'command_approval_account_changed': return 'The account changed. Open this again from the right Tukido account.';
    case 'command_confirmation_invalid': return 'That code didn’t match. Check the code and try again.';
    case 'command_confirmation_expired':
    case 'command_confirmation_required': return 'This code has expired. Send a new code to continue.';
    case 'command_confirmation_rate_limited': return 'Too many attempts. Wait a moment before trying again.';
    case 'command_confirmation_unavailable':
    case 'command_approval_unavailable': return 'Account-wide command access is temporarily unavailable.';
    default: return fallback;
  }
}
