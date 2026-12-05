import { callBackend } from '@/lib/api';

const APPROVAL_PATH = '/api/v2/me/agent-command-approval';
const CONFIRMATION_MODE = 'verified_session';

export type CommandApproval = {
  granted: boolean;
  available: boolean;
  needsConfirmation: boolean;
  needsVerifiedSignIn?: boolean;
};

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
  const supportsConfirmation = result.confirmationMode === CONFIRMATION_MODE;
  return {
    // Keep revocation available during a mixed-version rollout.
    granted: typeof result.available === 'boolean' && result.granted,
    available: supportsConfirmation && result.available === true,
    needsConfirmation: result.needsConfirmation === true,
    needsVerifiedSignIn: supportsConfirmation && result.available === false,
  };
}

export async function confirmAgentCommandApproval(accountId: string, token: string, signal?: AbortSignal) {
  const result = await callBackend(APPROVAL_PATH, {
    jwt: token, method: 'POST', body: { accountId, granted: true, confirmationMode: CONFIRMATION_MODE }, signal,
  });
  if (result?.ok !== true || result.granted !== true) throw Error('Could not confirm command access. Try again.');
}

export async function revokeAgentCommandApproval(accountId: string, token: string) {
  const result = await callBackend(APPROVAL_PATH, { jwt: token, method: 'POST', body: { accountId, granted: false } });
  if (result?.ok !== true || result.granted !== false) throw Error('Could not turn off command access. Try again.');
}

export const verifiedCommandSignInMessage = 'Sign in with your password or a connected sign-in provider to allow commands for all agents.';

export function commandApprovalError(error: unknown, fallback: string) {
  switch ((error as { body?: { code?: unknown } } | null)?.body?.code) {
    case 'unauthorized': return 'Your sign-in has ended. Sign in again to manage command access.';
    case 'owner_command_sign_in_required': return 'Sign in to Tukido to allow commands for this agent.';
    case 'command_approval_account_changed': return 'The account changed. Open this again from the right Tukido account.';
    case 'command_approval_verified_sign_in_required': return verifiedCommandSignInMessage;
    case 'command_approval_reload_required': return 'Reload Tukido to confirm command access.';
    case 'command_approval_unavailable': return 'Account-wide command access is temporarily unavailable.';
    default: return fallback;
  }
}
