const IDEA_LIFETIME_MS = 24 * 60 * 60 * 1000;
const IDEA_TOKEN = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const key = (token: string) => `tukido.website-idea:${token}`;

type IdeaStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function websiteBuildIdeaText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const idea = value.trim();
  return idea.length ? idea.slice(0, 500) : null;
}

// The OAuth/email next URL carries a random ticket. The prompt remains in
// the browser that initiated signup and is read only on that ticket's return.
export function stageWebsiteBuildIdea(storage: IdeaStorage, token: string, idea: string, now = Date.now()): string {
  const text = websiteBuildIdeaText(idea);
  if (!IDEA_TOKEN.test(token) || !text) return '/create?from=website';
  try { storage.setItem(key(token), JSON.stringify({text, expiresAt:now + IDEA_LIFETIME_MS})); }
  catch { return '/create?from=website'; }
  return `/create?from=website&idea=${token}`;
}

export function takeWebsiteBuildIdea(storage: IdeaStorage, token: string, now = Date.now()): string | null {
  if (!IDEA_TOKEN.test(token)) return null;
  try {
    const raw = storage.getItem(key(token));
    if (!raw) return null;
    storage.removeItem(key(token));
    const value = JSON.parse(raw);
    if (!Number.isSafeInteger(value?.expiresAt) || value.expiresAt <= now) return null;
    return websiteBuildIdeaText(value.text);
  } catch { return null; }
}
