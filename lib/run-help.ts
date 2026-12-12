export const runHelpReference = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export const MAX_RUN_QUESTION_LENGTH = 800;

const simpleKinds = [
  'decision', 'finished', 'stopped', 'in_progress', 'unavailable',
  'agent_help_available', 'agent_help_unavailable',
] as const;

export type RunHelp = { kind: typeof simpleKinds[number] }
  | { kind: 'product_incident'; reference: string; savedStep: number | null }
  | { kind: 'agent_help_queued'; question?: string }
  | { kind: 'agent_explained'; explanation: string; question?: string };

export function parseRunHelp(value: unknown): RunHelp {
  if (!value || typeof value !== 'object') return { kind: 'unavailable' };
  const { kind, reference, savedStep, explanation, question } = value as Record<string, unknown>;
  if (kind === 'product_incident' && typeof reference === 'string' && runHelpReference.test(reference)) {
    return { kind, reference, savedStep: typeof savedStep === 'number' && Number.isInteger(savedStep)
      && savedStep > 0 && savedStep <= 256 ? savedStep : null };
  }
  const recordedQuestion = typeof question === 'string' && question.trim()
    ? { question: question.trim().slice(0, MAX_RUN_QUESTION_LENGTH) } : {};
  if (kind === 'agent_help_queued') return { kind, ...recordedQuestion };
  if (kind === 'agent_explained' && typeof explanation === 'string' && explanation.trim()) {
    return { kind, explanation: explanation.trim().slice(0, 2000), ...recordedQuestion };
  }
  const simple = simpleKinds.find(entry => entry === kind);
  return { kind: simple ?? 'unavailable' };
}
