import { continuityKey } from './live-lifecycle-continuity.ts';
/**
 * lib/navigation.ts — the ONE canonical description of the dashboard shell.
 *
 * DESIGN.md §4.1 locks primary navigation to three product domains:
 *
 *     Agents · Work · Coach             (Settings is secondary)
 *
 * and locks out two entries that used to exist here:
 *
 *   - **Home** is not a primary destination. It owned no unique object, so it
 *     competed for attention forever. The logo resolves to the state-aware
 *     default landing instead (§4.3, `resolveDefaultLanding` below).
 *   - **Review** is not a primary destination. Ready-for-review work is a
 *     FILTER and a count inside Work; opening an item opens the canonical Work
 *     item in review mode (§9.3).
 *
 * Marketplace discovery lives INSIDE Agents and Review lives INSIDE Work, so
 * `Marketplace`, `Discover`, `Home` and `Review` must never appear as primary
 * entries (IMMEDIATE_MARKETPLACE_EXECUTION_ROADMAP_2026-08-11 §1, Lane D).
 *
 * The responsive top bar, shared chat and legacy redirects use the same
 * route ownership rules. They are kept as pure data and functions here.
 *
 * Nothing in this file reads backend state. `resolveDefaultLanding` takes an
 * already-loaded snapshot precisely so the rule stays testable and so no new
 * "truth" is invented in the shell.
 */

export type NavItemId = 'agents' | 'work' | 'training' | 'settings';

export type NavItem = {
  id:    NavItemId;
  /** Canonical destination for this domain. */
  href:  string;
  label: string;
  /** Filename in /public/icons/ (no extension); painted with currentColor. */
  icon:  string;
  /**
   * Every path prefix this domain owns, INCLUDING legacy routes that still
   * resolve here. Being on `/review/abc123` must light up **Work**, not
   * nothing — otherwise the shell tells the user they are nowhere.
   */
  owns:  readonly string[];
  /** Key into the badge map. Only Work carries one (see sidebar.tsx). */
  badgeKey?: 'work';
};

/**
 * Agents keeps the existing `/workflows` route. The directory rename to
 * `/agents` belongs to the Marketplace lane, which owns the Agents page and
 * resume content; renaming it from the shell would collide with that work. The
 * canonical-sounding `/agents` URL is served as a redirect so links written
 * against the new vocabulary already resolve (see LEGACY_ROUTE_REDIRECTS).
 */
export const PRIMARY_NAV: readonly NavItem[] = [
  {
    id: 'agents', href: '/workflows', label: 'Agents', icon: 'workflows',
    // Marketplace discovery is inside Agents — `/browse` is a legacy alias for
    // it, not a second domain.
    owns: ['/workflows', '/agents', '/browse', '/chains', '/skills', '/create'],
  },
  {
    id: 'work', href: '/work', label: 'Work', icon: 'activity', badgeKey: 'work',
    // Review, Results, the runs log, the old Home and Needs-you all describe
    // one domain: what is being produced, what needs me, what was delivered.
    owns: ['/work', '/review', '/inbox', '/runs', '/overview', '/connections', '/scheduled', '/generations'],
  },
  {
    id: 'training', href: '/training', label: 'Coach', icon: 'trending',
    owns: ['/training'],
  },
];

/** The same product domains in the web app and Desktop. */
export function primaryNavigation(canTrain = true): readonly NavItem[] {
  return canTrain ? PRIMARY_NAV : PRIMARY_NAV.filter((item) => item.id !== 'training');
}

export type WorkAttentionBadge = { count: number; complete: boolean };
/** A partial or failed refresh cannot disprove an already-known lower bound. */
export function mergeWorkCount(previous:WorkAttentionBadge|null|undefined,incoming:WorkAttentionBadge|null|undefined):WorkAttentionBadge|null{
  if(incoming?.complete)return incoming;
  if(!previous)return incoming??null;
  return {count:Math.max(previous.count,incoming?.count??0),complete:false};
}
export type ShellNavigationState = {
  canTrain: boolean | null;
  work?: WorkAttentionBadge | null;
  running?: number | null;
  notifications?: readonly ShellNotification[] | null;
  notificationSource?:'shell'|'work';
};

export type ShellNotification = {
  id: string;
  section: 'needs' | 'activity';
  label: string;
  href: string;
  phase: 'needs' | 'queued' | 'running' | 'delivered';
};

export function isRecentWorkDelivery(finishedAt: string | null | undefined, now: number): boolean {
  const age = typeof finishedAt === 'string' ? now - Date.parse(finishedAt) : NaN;
  return age >= 0 && age < 30 * 60_000;
}

export function liveWorkNotifications(items: ReadonlyArray<{
  status?: string | null; runId?: string | null; requestId?: string | null;
  headline?: string | null; finishedAt?: string | null; continuityId?:string;
}>, needsStatuses: ReadonlySet<string>, runningStatuses: ReadonlySet<string>, now: number): ShellNotification[] {
  const result = new Map<string, ShellNotification>();
  for (const item of items) {
    const status = item.status ?? '';
    const finished = status === 'finished' || status === 'built';
    const phase = needsStatuses.has(status) ? 'needs'
      : runningStatuses.has(status) ? status === 'queued' ? 'queued' : 'running'
      : finished && item.runId && isRecentWorkDelivery(item.finishedAt, now) ? 'delivered' : null;
    const runId=typeof item.runId==='string' ? item.runId : null;
    const key = item.continuityId || continuityKey({runId,requestId:typeof item.requestId==='string'?item.requestId:null});
    if (!phase || !key) continue;
    const headline=typeof item.headline==='string' ? item.headline.slice(0,110).trim() : '';
    const label = headline || (phase === 'delivered' ? 'Result' : 'Agent run');
    const href = runId ? `/runs/${encodeURIComponent(runId)}` : workViewHref(phase === 'needs' ? 'needs' : 'running');
    result.set(`work:${key}`, {id:`work:${key}`,section:phase==='needs'?'needs':'activity',label:`${label} · ${phase==='needs'?'Needs you':phase==='queued'?'Queued':phase==='running'?'In progress':'Delivered'}${runId?'':' · Open Work'}`,href,phase});
  }
  return Array.from(result.values());
}

/**
 * Work's actionable sources: setup rows and Judge cards from TodayFeed, plus
 * the same human-needed live statuses and bounded recent stalls Work renders.
 * The broader attention endpoint also contains historical holds outside this
 * view; those are not counted as extra rows.
 * Partial reads are lower bounds, never an all-clear.
 */
export function workAttentionBadge(
  needs: {
    needGrant: ReadonlyArray<{ slug: string }>;
    stalled?: ReadonlyArray<{id:string}>;
    missed: ReadonlyArray<{ id: string }>;
    signIns: ReadonlyArray<{ domain: string }>;
    homeAttention: ReadonlyArray<{ runId: string | null; attentionId: string }>;
  },
  live: ReadonlyArray<{ runId?: string | null; requestId?: string | null; status?: string | null }>,
  complete: boolean,
): WorkAttentionBadge {
  // Caller supplies only human-needed live rows, classified by the existing
  // LIVE_NEEDS_YOU_STATUSES model; this function only deduplicates identities.
  const actionable = live;
  const runAliases = new Map(actionable.filter((item) => item.runId).map((item) => [item.runId!, continuityKey({ runId: item.runId, requestId: item.requestId })!]));
  const keys = new Set([
    ...needs.needGrant.map((item) => `grant:${item.slug}`),
    ...needs.missed.map((item) => `schedule:${item.id}`),
    ...needs.signIns.map((item) => `signin:${item.domain}`),
    ...(needs.stalled??[]).map(item=>`run:${runAliases.get(item.id)??item.id}`),
    ...needs.homeAttention.map((item) => item.runId ? `run:${runAliases.get(item.runId) ?? item.runId}` : `attention:${item.attentionId}`),
    ...actionable.map((item, index) => `run:${continuityKey({ runId: item.runId, requestId: item.requestId }) ?? `untracked:${index}`}`),
  ]);
  return { count: keys.size, complete };
}

export const SECONDARY_NAV: readonly NavItem[] = [
  {
    id: 'settings', href: '/settings', label: 'Settings', icon: 'settings',
    owns: ['/settings', '/install', '/integrations', '/pricing', '/get-app', '/roi'],
  },
];

export const ALL_NAV: readonly NavItem[] = [...PRIMARY_NAV, ...SECONDARY_NAV];

/**
 * Labels that must never appear as a primary navigation entry. Kept as data so
 * the guard is a test over the real model rather than a comment someone deletes.
 */
export const FORBIDDEN_PRIMARY_LABELS: readonly string[] = [
  'Home', 'Review', 'Marketplace', 'Discover', 'Results', 'Runs', 'Needs you',
];

/**
 * Path-prefix ownership with a SEGMENT BOUNDARY.
 *
 * The naive `pathname.startsWith(prefix)` is wrong here and wrong in a way that
 * looks fine in review: `/workflows`.startsWith(`/work`) is true, so Agents and
 * Work would both light up on the Agents page. A prefix only matches on an
 * exact path or a full segment boundary.
 */
export function ownsPath(prefix: string, pathname: string): boolean {
  if (!prefix || !pathname) return false;
  const path = stripTrailingSlash(pathname);
  const base = stripTrailingSlash(prefix);
  return path === base || path.startsWith(`${base}/`);
}

function stripTrailingSlash(p: string): string {
  return p.length > 1 && p.endsWith('/') ? p.replace(/\/+$/, '') : p;
}

/** True when `pathname` (a deep link included) belongs to this domain. */
export function isNavItemActive(item: NavItem, pathname: string): boolean {
  return item.owns.some((p) => ownsPath(p, pathname));
}

/**
 * The single domain that owns a URL, or null. Longest matching prefix wins so a
 * more specific claim beats a broader one.
 */
export function activeNavItem(pathname: string): NavItem | null {
  let best: NavItem | null = null;
  let bestLen = -1;
  for (const item of ALL_NAV) {
    for (const p of item.owns) {
      if (ownsPath(p, pathname) && p.length > bestLen) { best = item; bestLen = p.length; }
    }
  }
  return best;
}

// ── Work views ───────────────────────────────────────────────────────────────
//
// Work overview and its full-list addresses. The older review address opens
// Delivered limited to runs that are still waiting for review.

export const WORK_VIEWS = ['activity', 'needs', 'review', 'running', 'delivered'] as const;
export type WorkView = typeof WORK_VIEWS[number] | 'agents';

export const DEFAULT_WORK_VIEW: WorkView = 'activity';

/** Tolerant parse — an unknown or absent `?view=` falls back to the default. */
export function parseWorkView(raw: string | string[] | undefined | null): WorkView {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return (WORK_VIEWS as readonly string[]).includes(v ?? '') ? (v as WorkView) : DEFAULT_WORK_VIEW;
}

/** The overview is the shared default; legacy explicit views keep their destination. */
export function resolveWorkView(raw: string | string[] | undefined | null, marketplacePilot = false): WorkView {
  const value=Array.isArray(raw)?raw[0]:raw;
  if (value === 'agents') return 'agents';
  return parseWorkView(value);
}

export function workViewHref(view: WorkView): string {
  return view === DEFAULT_WORK_VIEW ? '/work' : `/work?view=${view}`;
}

// ── Legacy routes ────────────────────────────────────────────────────────────

export type LegacyRedirect = {
  from: string;
  to:   string;
  /** Why the old URL still exists, for the redirect page's docblock. */
  why:  string;
};

/**
 * Routes that used to be their own destination and now resolve into a canonical
 * domain. Every one of these still WORKS — none of the pages was deleted
 * without a compatibility path — because notification emails, desktop
 * notifications and older Run Cards link straight at them.
 */
export const LEGACY_ROUTE_REDIRECTS: readonly LegacyRedirect[] = [
  { from: '/review', to: '/work?view=review',    why: 'Review is a filter inside Work, not a destination (DESIGN.md §9.3).' },
  { from: '/inbox',  to: '/work?view=delivered', why: 'Results is the Delivered view of Work (DESIGN.md §8.2).' },
  { from: '/agents', to: '/workflows',           why: 'Forward alias for the canonical Agents vocabulary.' },
];

/**
 * Build the destination for a legacy hit, CARRYING THE ORIGINAL QUERY STRING.
 *
 * This is the whole reason the helper exists: `/inbox?run=<id>` is what a
 * result notification links to, and dropping `run` on the redirect would land
 * the user on a list instead of the result they clicked. Redirect targets win
 * on key collision (the target's `view` is the destination's own claim).
 */
export function legacyDestination(
  to: string,
  incoming?: URLSearchParams | Record<string, string | string[] | undefined> | null,
): string {
  const [path, targetQuery = ''] = to.split('?');
  const params = new URLSearchParams();

  if (incoming) {
    const entries = incoming instanceof URLSearchParams
      ? Array.from(incoming.entries())
      : Object.entries(incoming).flatMap(([k, v]) =>
          v == null ? [] : (Array.isArray(v) ? v.map((x) => [k, x] as const) : [[k, v] as const]));
    for (const [k, v] of entries) params.append(k, String(v));
  }

  for (const [k, v] of new URLSearchParams(targetQuery)) params.set(k, v);

  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

// ── State-aware default landing ──────────────────────────────────────────────

/**
 * A three-valued answer. `unknown` is a REAL answer and must survive: a source
 * we could not read is not a source that said "no". Collapsing it to `no` is
 * how a silent stop becomes an all-clear.
 */
export type Signal = 'yes' | 'no' | 'unknown';

/** `yes` beats `unknown` beats `no` — knowing something is there is decisive. */
export function anySignal(...signals: readonly Signal[]): Signal {
  if (signals.includes('yes')) return 'yes';
  if (signals.includes('unknown')) return 'unknown';
  return 'no';
}

/**
 * DESIGN.md §4.3, in priority order:
 *
 *   1. something needs input or a review decision  → Work
 *   2. something is actively running               → Work
 *   3. otherwise                                   → Agents
 *
 * Takes an already-composed snapshot rather than querying, so the rule is a
 * pure function and the shell invents no state of its own. `lib/landing.ts`
 * builds the snapshot by consuming the authoritative Needs-you, Review-queue
 * and live-feed read models — this file must never grow a query of its own.
 *
 * Agents is reachable ONLY when both signals are a definite `no`. Rule 3 is a
 * claim that nothing needs the user, and an unread source cannot support it.
 */
export type LandingSnapshot = {
  needsDecision: Signal;
  inProgress:    Signal;
};

export function resolveDefaultLanding(s: LandingSnapshot): string {
  const work = PRIMARY_NAV.find((i) => i.id === 'work')!.href;
  const agents = PRIMARY_NAV.find((i) => i.id === 'agents')!.href;
  return s.needsDecision === 'no' && s.inProgress === 'no' ? agents : work;
}

/**
 * Where an ordinary authenticated entry lands: the root redirect, the
 * already-signed-in short circuits on /login and /signup, the auth callback,
 * and the post-connect hand-off from /get-app. All of them route here so the
 * state-aware rule is the product's actual default, not just what the logo does.
 */
export const DEFAULT_LANDING_ROUTE = '/start';

// Validate a relative path both before and after browser URL normalization.
// Return the original query unchanged so device codes and review returns survive.
export function safeReturnPath(value: unknown): string | null {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//')
    || /[\\\u0000-\u001f\u007f]/.test(value)) return null;
  const origin = 'https://app.implexa.ai';
  try {
    const target = new URL(value, origin);
    if (target.origin !== origin || target.pathname.startsWith('//')) return null;
    const path = decodeURIComponent(target.pathname);
    if (path.startsWith('//') || /[\\\u0000-\u001f\u007f]/.test(path)
      || new URL(path, origin).pathname.startsWith('//')) return null;
    return value;
  } catch { return null; }
}

/**
 * The one description of where an authenticated user goes, in precedence order.
 *
 *   1. `adoptSlug` — adopt-and-run from a shared Run Card goes straight to that
 *      agent, where the proven Activate → Run flow owns the rest.
 *   2. `intent` — a website idea to review in the private Build chat.
 *   3. `next` — an explicit deep link (cli-auth, install, invite chains).
 *   4. the state-aware default landing.
 */
export function postAuthDestination(o: {
  next?:      string | null;
  intent?:    string | null;
  adoptSlug?: string | null;
} = {}): string {
  if (o.adoptSlug) return `/workflows/${o.adoptSlug}`;
  if (o.intent) return `/create?intent=${encodeURIComponent(o.intent)}`;
  return safeReturnPath(o.next) || DEFAULT_LANDING_ROUTE;
}

// ── Shell chrome ─────────────────────────────────────────────────────────────

/** Target of the skip link; the layout's <main> carries this id. */
export const MAIN_CONTENT_ID = 'main-content';

/** Stable return after starting or resuming work. */
export const WORK_RUNNING_HREF=workViewHref('running');
export const AGENTS_MANAGE_HREF='/workflows?tab=manage';
