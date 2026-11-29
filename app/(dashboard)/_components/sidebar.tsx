'use client';

/** Shared top navigation at every viewport size. */

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Logo } from '@/components/logo';
import { STATUS_PRESENTATION, relativeFromNow, type SetupStatus } from '@/lib/setup-status';
import {
  primaryNavigation, SECONDARY_NAV, isNavItemActive, mergeWorkCount, workViewHref,
  type NavItem, type ShellNavigationState, type WorkAttentionBadge,
} from '@/lib/navigation';

import ThemeControl from '@/components/theme-control';

type UserCtx = {
  themeClock?: boolean;
  /** Account id scopes background navigation state. */
  id?:         string | null;
  canTrain?: boolean;
  displayName: string | null;
  email:       string;
  plan:        'free' | 'pro' | 'enterprise' | string;
  isFoundingCreator: boolean;
  /** Derived setup status — drives the chip below the user block. */
  setupStatus?: SetupStatus;
  appConnected?: boolean;
  /** ISO timestamp of last MCP/hook activity (for "last seen 3 min ago" tooltip). */
  lastSeenAt?:  string | null;
  /** True when caller email is in NEXT_PUBLIC_ADMIN_EMAILS — shows the /admin nav link. */
  isAdmin?:     boolean;
};

/**
 * Focus ring shared by every interactive element in the shell. Keyboard-only
 * (`focus-visible`) so a mouse click does not leave a ring behind, and offset
 * against the sidebar's own background so it is visible on the active row too.
 */
const FOCUS_RING =
  'focus:outline-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ' +
  'focus-visible:ring-offset-2 focus-visible:ring-offset-ink-900';

const WorkAttentionUpdates = createContext<((value: WorkAttentionBadge | undefined, running?: number | null) => void) | null>(null);
const CoachOwnershipUpdates = createContext<((canTrain: boolean) => void) | null>(null);
const ShellState = createContext<ShellNavigationState | undefined>(undefined);

export function useShellWorkAttention() {
  return useContext(ShellState)?.work;
}

/** Work owns the current badge; both navigation surfaces use it. */
export function WorkAttentionSync({ badge, running }: { badge: WorkAttentionBadge | undefined; running?: number | null }) {
  const publish = useContext(WorkAttentionUpdates);
  useEffect(() => { publish?.(badge); return () => publish?.(undefined); }, [publish, badge?.count, badge?.complete]);
  useEffect(() => { if (running !== undefined) publish?.(undefined, running); }, [publish, running]);
  return null;
}

export function CoachOwnershipSync({ canTrain }: { canTrain: boolean | null }) {
  const publish = useContext(CoachOwnershipUpdates);
  useEffect(() => { if (typeof canTrain === 'boolean') publish?.(canTrain); }, [canTrain, publish]);
  return null;
}

/** A shared persistent read for both menus. Pages can supply the data they already own. */
export function ShellNavigationProvider({ userId, children }: { userId: string; children: ReactNode }) {
  const [state, setState] = useState<ShellNavigationState>();
  const path = usePathname() || '';
  const currentPath = useRef(path);
  currentPath.current = path;
  const pageWork = useRef<WorkAttentionBadge>();
  const workRunningRevision = useRef(0);
  const publishWork = useCallback((badge: WorkAttentionBadge | undefined, running?: number | null) => {
    if (running !== undefined) {
      workRunningRevision.current++;
      setState(previous => previous?.running === running ? previous : { ...previous, canTrain: previous?.canTrain ?? null, running });
      return;
    }
    pageWork.current = badge;
    if (badge) setState(previous => previous?.work?.count === badge.count && previous?.work?.complete === badge.complete
      ? previous : { ...previous, canTrain: previous?.canTrain ?? null, work: badge });
  }, []);
  const publishCoach = useCallback((canTrain: boolean) => {
    setState(previous => previous?.canTrain === canTrain ? previous : { ...previous, canTrain });
    try {
      const key = `tukido.coach-navigation:${userId}`;
      window.localStorage.setItem(key, String(canTrain));
      window.localStorage.setItem(`${key}:checked-at`, String(Date.now()));
    } catch { /* UI hint only. */ }
  }, [userId]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    let inFlight = false;
    let lastRead = 0;
    try {
      const cached = JSON.parse(window.sessionStorage.getItem(`tukido.work-attention:${userId}`) || 'null');
      if (Number.isSafeInteger(cached) && cached > 0) setState(previous => pageWork.current ? previous : {
        ...previous, canTrain: previous?.canTrain ?? null, work: mergeWorkCount(previous?.work, { count: cached, complete: false }),
      });
    } catch { /* Storage is optional. */ }
    try {
      const key = `tukido.coach-navigation:${userId}`;
      const known = window.localStorage.getItem(key);
      const checkedAt = Number(window.localStorage.getItem(`${key}:checked-at`));
      if (known === 'true' || (known === 'false' && Date.now() - checkedAt < 30_000)) {
        setState(previous => typeof previous?.canTrain === 'boolean' ? previous : { ...previous, canTrain: known === 'true' });
      }
    } catch { /* Storage is optional. */ }
    function publishBackgroundBadge(work: WorkAttentionBadge | null, running: number | null, revision: number) {
      if (active && currentPath.current !== '/work') {
        setState(previous => ({ canTrain: previous?.canTrain ?? null,
          running: revision === workRunningRevision.current ? running : previous?.running,
          work: pageWork.current ?? mergeWorkCount(previous?.work, work) }));
      }
    }
    async function refresh() {
      const startedOn = currentPath.current;
      if (startedOn === '/work' || inFlight || document.visibilityState === 'hidden' || Date.now() - lastRead < 15_000) return;
      lastRead = Date.now();
      inFlight = true;
      const revision = workRunningRevision.current;
      try {
        const scope = startedOn === '/workflows' ? '?scope=activity' : '';
        const res = await fetch(`/api/shell-navigation${scope}`, {
          cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
        });
        const body = res.ok ? await res.json() : null;
        const work = body?.work;
        const valid = body?.ok === true && [true, false, null].includes(body.canTrain)
          && (work === null || (Number.isSafeInteger(work?.count) && work.count >= 0 && typeof work.complete === 'boolean'));
        if (active && valid && typeof body.canTrain === 'boolean'
          && currentPath.current !== '/work' && currentPath.current !== '/workflows') publishCoach(body.canTrain);
        const running = valid && Number.isSafeInteger(body.running) && body.running>=0 ? body.running : null;
        publishBackgroundBadge(valid ? work : null, running, revision);
      } catch { publishBackgroundBadge(null, null, revision); }
      finally { inFlight = false; }
    }
    void refresh();
    const onFocus = () => { void refresh(); };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    const timer = window.setInterval(onFocus, 60_000);
    return () => {
      active = false;
      controller.abort();
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [userId, publishCoach]);
  useEffect(() => {
    const value = state?.work;
    if (!value) return;
    try {
      const key = `tukido.work-attention:${userId}`;
      if (value.count > 0) window.sessionStorage.setItem(key, JSON.stringify(value.count));
      else window.sessionStorage.removeItem(key);
    } catch { /* UI continuity only. */ }
  }, [userId, state?.work?.count, state?.work?.complete]);
  return <WorkAttentionUpdates.Provider value={publishWork}><CoachOwnershipUpdates.Provider value={publishCoach}>
    <ShellState.Provider value={state}>{children}</ShellState.Provider>
  </CoachOwnershipUpdates.Provider></WorkAttentionUpdates.Provider>;
}

function useShellNav(user: UserCtx) {
  const pathname = usePathname() || '';
  const state = useContext(ShellState);
  const onCoach = pathname === '/training' || pathname.startsWith('/training/');
  // A failed first read is unknown, not proof this person cannot train.
  const canTrain = onCoach || (user.canTrain ?? (state ? state.canTrain !== false : false));
  const items = primaryNavigation(canTrain);
  return { pathname, items };
}

export default function DashboardTopBar({ user }: { user: UserCtx }) {
  const { pathname, items } = useShellNav(user);
  const running = useContext(ShellState)?.running;

  return <header className="app-topbar">
    <Link href="/start" aria-label="Tukido" className={`app-topbar-brand rounded-md ${FOCUS_RING}`}>
      <Logo height={24} />
    </Link>
    <nav className="app-topbar-nav" aria-label="Primary">
      <ul>
        {items.map(item => <li key={item.id}>
          <NavLink item={item} active={isNavItemActive(item, pathname)} />
        </li>)}
      </ul>
    </nav>
    <div className="app-topbar-account">
      {!!running && <Link href={workViewHref('running')} prefetch={false} className={`app-topbar-running ${FOCUS_RING}`}>
        <span aria-hidden="true" />
        <span>{running === 1 ? '1 run in progress' : `${running} runs in progress`}</span>
      </Link>}
      <nav aria-label="Settings">
        {SECONDARY_NAV.map(item => <NavLink key={item.id} item={item} active={isNavItemActive(item, pathname)} />)}
      </nav>
      <AccountMenu user={user} />
    </div>
  </header>;
}

function AccountMenu({user}: {user:UserCtx}) {
  const name = user.displayName || user.email.split('@')[0];
  const plan = user.isFoundingCreator ? 'Founding creator' : user.plan==='pro' ? 'Pro' : user.plan==='enterprise' ? 'Enterprise' : 'Free plan';
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    function closeOutside(event: PointerEvent) {
      if (menu.current?.open && event.target instanceof Node && !menu.current.contains(event.target)) menu.current.open = false;
    }
    document.addEventListener('pointerdown', closeOutside);
    return () => document.removeEventListener('pointerdown', closeOutside);
  }, []);
  return <details ref={menu} className="app-account-menu" onBlur={event=>{
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
  }} onKeyDown={event=>{
    if(event.key==='Escape' && event.currentTarget.open){
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.open=false;
      event.currentTarget.querySelector('summary')?.focus();
    }
  }}>
    <summary className={FOCUS_RING} aria-label={`Account menu for ${name}`}>
      <span className="app-account-avatar" aria-hidden="true">{name.slice(0,1).toUpperCase()}</span>
      <span className="app-account-name truncate">{name}</span>
    </summary>
    <div className="app-account-options">
      <p className="truncate text-secondary" title={user.email}>{user.email}</p>
      <p className="text-secondary text-ink-400">{plan}</p>
      <SetupChip status={user.setupStatus} appConnected={user.appConnected} lastSeenAt={user.lastSeenAt}/>
      <Link href="/settings/account" className={`text-ui hover:underline ${FOCUS_RING}`}>Profile</Link>
      {user.isAdmin && <Link href="/admin" className={`text-ui hover:underline ${FOCUS_RING}`}>Admin</Link>}
      <ThemeControl enabled={user.themeClock} />
      <form action="/auth/signout" method="POST">
        <button type="submit" className={`text-ui hover:underline ${FOCUS_RING}`}>Sign out</button>
      </form>
    </div>
  </details>;
}

function SetupChip({ status, appConnected, lastSeenAt }: { status?: SetupStatus; appConnected?: boolean; lastSeenAt?: string | null }) {
  const effective = status || 'never';
  const spec = STATUS_PRESENTATION[effective];
  const seen = lastSeenAt ? `Last seen ${relativeFromNow(lastSeenAt)}` : null;
  const connectedByKey = effective === 'never' && appConnected === true;
  const tooltip = connectedByKey ? 'Tukido has connected to this account.' : seen ? `${spec.tooltip} (${seen})` : spec.tooltip;

  // Only the "not connected" state is a CTA — others are passive indicators.
  const isCta = effective === 'never' && !connectedByKey;
  const labels: Record<SetupStatus, string> = {
    active: 'Connected recently', idle: 'No recent activity', stale: 'Check your connection', never: 'Connect your app',
  };
  const inner = <>
    <NavIcon icon="desktop" />
    <span>{connectedByKey?'Connected to Tukido':labels[effective]}</span>
    <span className={`app-connection-dot ${connectedByKey?STATUS_PRESENTATION.active.dot:spec.dot}`} aria-hidden="true" />
  </>;
  return isCta
    ? <Link href="/install" title={tooltip} className={`app-connection ${FOCUS_RING}`}>{inner}</Link>
    : <div title={tooltip} className="app-connection">{inner}</div>;
}

function NavIcon({ icon }: { icon: string }) {
  const mockIcon: Record<string, string> = { workflows: 'agents', activity: 'work', trending: 'coach', settings: 'settings', desktop: 'desktop' };
  if (mockIcon[icon]) return <svg className="app-nav-icon" aria-hidden="true"><use href={`/brand/tukido-icons.svg#${mockIcon[icon]}`} /></svg>;
  return <span aria-hidden="true" className="app-nav-icon bg-current" style={{ maskImage: `url(/icons/${icon}.svg)`, WebkitMaskImage: `url(/icons/${icon}.svg)`, maskSize: 'contain', maskRepeat: 'no-repeat' }} />;
}

function NavLink({ item, active }: { item: NavItem; active: boolean }) {
  return <Link href={item.href} aria-current={active ? 'page' : undefined} className={`app-nav-link ${FOCUS_RING}`}>
    <NavIcon icon={item.icon} /><span>{item.label}</span>
  </Link>;
}
