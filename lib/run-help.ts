export const runHelpReference = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

const simpleKinds = [
  'decision', 'finished', 'stopped', 'in_progress', 'unavailable',
  'agent_help_available', 'agent_help_queued', 'agent_help_unavailable',
] as const;

export type RunHelp = { kind: typeof simpleKinds[number] }
  | { kind: 'product_incident'; reference: string; savedStep: number | null }
  | { kind: 'agent_explained'; explanation: string };

export function parseRunHelp(value: unknown): RunHelp {
  if (!value || typeof value !== 'object') return { kind: 'unavailable' };
  const { kind, reference, savedStep, explanation } = value as Record<string, unknown>;
  if (kind === 'product_incident' && typeof reference === 'string' && runHelpReference.test(reference)) {
    return { kind, reference, savedStep: typeof savedStep === 'number' && Number.isInteger(savedStep)
      && savedStep > 0 && savedStep <= 256 ? savedStep : null };
  }
  if (kind === 'agent_explained' && typeof explanation === 'string' && explanation.trim()) {
    return { kind, explanation: explanation.trim().slice(0, 2000) };
  }
  const simple = simpleKinds.find(entry => entry === kind);
  return { kind: simple ?? 'unavailable' };
}
