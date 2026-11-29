'use client';

import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {isNavItemActive, PRIMARY_NAV, workViewHref} from '@/lib/navigation';
import BuildingAgents from './building-agents';
import {useShellWorkAttention} from './sidebar';
import {CHAT_SECTIONS, TukidoChatContext, type ChatSection, type ChatSubject} from './tukido-chat-context';

const GuidedAgentCreation = lazy(() => import('./guided-agent-creation'));

type Mode = 'dock' | 'popover';
type Preferences = {mode: Mode; width: number};
const initialPreferences: Preferences = {mode: 'dock', width: 384};
const clampWidth = (width: number) => Math.max(320, Math.min(560, Math.round(width)));

function sectionForPath(path: string): ChatSection | undefined {
  const domain = PRIMARY_NAV.find(item => isNavItemActive(item, path))?.id;
  return domain === 'agents' ? 'Build' : domain === 'work' ? 'Work' : domain === 'training' ? 'Coach' : undefined;
}

export default function TukidoChat({ownerId, connected, children}: {
  ownerId: string; connected: boolean; children: ReactNode;
}) {
  const path = usePathname() ?? '';
  const work = useShellWorkAttention();
  const [section, setSection] = useState<ChatSection>('Build');
  const [opened, setOpened] = useState(false);
  const [buildVisited, setBuildVisited] = useState(false);
  const [buildUpdate, setBuildUpdate] = useState(false);
  const [buildIdea, setBuildIdea] = useState<string | null>(null);
  const [preferences, setPreferences] = useState(initialPreferences);
  const [restored, setRestored] = useState(false);
  const [subjects, setSubjects] = useState<Partial<Record<ChatSection, ChatSubject>>>({});
  const [buildTarget, setBuildTarget] = useState<HTMLDivElement | null>(null);
  const [coachTarget, setCoachTarget] = useState<HTMLDivElement | null>(null);
  const [workFeedbackTarget, setWorkFeedbackTarget] = useState<HTMLDivElement | null>(null);
  const [canvas, setCanvas] = useState<HTMLDivElement | null>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const drafts = useRef(new Map<string, string>());
  const focusPanel = useRef(false);
  const restoreLauncher = useRef(false);
  const lastPage = useRef(path);
  const storageKey = `tukido.chat-layout:${ownerId}`;
  const currentView = useRef({path, opened, section, otherBuild: !!subjects.Build});
  currentView.current = {path, opened, section, otherBuild: !!subjects.Build};

  useEffect(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
      if (raw && (raw.mode === 'dock' || raw.mode === 'popover') && Number.isFinite(raw.width)) {
        setPreferences({mode: raw.mode, width: clampWidth(raw.width)});
      }
    } catch { /* Layout preferences are optional. */ }
    setRestored(true);
  }, [storageKey]);

  useEffect(() => {
    if (restored) {
      try { localStorage.setItem(storageKey, JSON.stringify(preferences)); } catch { /* Layout preferences are optional. */ }
    }
  }, [preferences, restored, storageKey]);

  const open = useCallback((next: ChatSection, focus = true) => {
    focusPanel.current = focus;
    setSection(next);
    if (next === 'Build') { setBuildVisited(true); setBuildUpdate(false); }
    setOpened(true);
    if (focus && panel.current && !panel.current.hidden) {
      panel.current.querySelector<HTMLElement>(`[data-chat-tab="${next}"]`)?.focus();
      focusPanel.current = false;
    }
  }, []);

  useEffect(() => {
    if (path === '/create') setBuildVisited(true);
  }, [path]);

  useEffect(() => {
    const previous = lastPage.current;
    if (path === previous) return;
    lastPage.current = path;
    const next = sectionForPath(path);
    if (next && next !== sectionForPath(previous)) {
      setSection(next);
      if (next === 'Build' && currentView.current.opened) { setBuildVisited(true); setBuildUpdate(false); }
    }
    if (window.matchMedia?.('(max-width: 720px)').matches) setOpened(false);
  }, [path]);

  const openBuildDraft = () => {
    setSubjects(previous => {
      if (!previous.Build) return previous;
      const next = {...previous};
      delete next.Build;
      return next;
    });
    open('Build');
  };
  const revealBuildReply = () => {
    const view = currentView.current;
    if (view.opened && view.section === 'Build' && !view.otherBuild) return;
    if (view.path === '/create' && !view.opened && !view.otherBuild) open('Build');
    else setBuildUpdate(true);
  };

  useEffect(() => {
    if (!opened && restoreLauncher.current) {
      restoreLauncher.current = false;
      launcher.current?.focus();
    }
    if (!opened || !focusPanel.current) return;
    focusPanel.current = false;
    panel.current?.querySelector<HTMLElement>(`[data-chat-tab="${section}"]`)?.focus();
  }, [opened, section]);

  const close = () => {
    restoreLauncher.current = true;
    setOpened(false);
  };
  const focusWorkspace = (element: HTMLElement) => {
    if (preferences.mode === 'popover' || window.matchMedia('(max-width: 1119px)').matches) setOpened(false);
    for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
      if (ancestor.tagName === 'DETAILS') (ancestor as HTMLDetailsElement).open = true;
    }
    element.focus();
  };
  const viewBuildPlan = canvas ? () => focusWorkspace(canvas) : undefined;
  const selectSubject = useCallback((tab: ChatSection, subject: ChatSubject) => {
    setSubjects(previous => previous[tab] === subject ? previous : {...previous, [tab]: subject});
  }, []);
  const announceSubject = useCallback((tab: ChatSection, subject: ChatSubject) => {
    setSubjects(previous => previous[tab] ? previous : {...previous, [tab]: subject});
    return () => setSubjects(previous => {
      if (previous[tab] !== subject) return previous;
      const next = {...previous};
      delete next[tab];
      return next;
    });
  }, []);

  const offerBuildIdea = useCallback((idea: string) => setBuildIdea(idea), []);
  const context = useMemo(() => ({
    open, announceSubject, selectSubject, subjects, visibleSection:opened?section:null, targets: {Build:buildTarget, Work:workFeedbackTarget, Coach:coachTarget},
    buildCanvas: setCanvas, offerBuildIdea,
    readDraft: (scope: string) => drafts.current.get(scope),
    writeDraft: (scope: string, text: string) => { drafts.current.set(scope, text); },
  }), [announceSubject, buildTarget, coachTarget, offerBuildIdea, open, opened, section, selectSubject, subjects, workFeedbackTarget]);

  // The parent production's file decision is outside the ordinary run feed.
  const pendingCount = (work?.count ?? 0) + (subjects.Work?.pending ?? 0);
  const workComplete = work?.complete === true;
  const workLabel = `${workComplete ? '' : 'At least '}${pendingCount} ${pendingCount === 1 ? 'item needs' : 'items need'} attention`;
  const workPageAction = subjects.Work?.pageAction;
  const coachCount = subjects.Coach?.pending ?? 0;
  const coachLabel = `${subjects.Coach?.complete ? '' : 'At least '}${coachCount} coaching ${coachCount === 1 ? 'decision' : 'decisions'}`;
  const width = (size: number) => setPreferences(previous => ({...previous, width:clampWidth(size)}));
  const shellStyle = {'--tukido-chat-width': `${preferences.width}px`} as CSSProperties;

  return <TukidoChatContext.Provider value={context}>
    <div className="tukido-chat-layout" data-chat-mode={preferences.mode} data-chat-open={opened} style={shellStyle}>
      <div className="tukido-chat-page">{children}</div>
      <button ref={launcher} type="button" className="tukido-chat-launcher" aria-controls="tukido-chat-panel"
        hidden={opened} aria-expanded={opened} onClick={() => open(sectionForPath(path) ?? section)}>
        Chat {pendingCount > 0 && <span className="tukido-chat-count" aria-label={workLabel}>{pendingCount}{workComplete ? '' : '+'}</span>}
        {buildUpdate && <span className="tukido-chat-dot" role="img" aria-label="Build update"/>}
        {coachCount > 0 && <span className="tukido-chat-dot" role="img" aria-label={coachLabel}/>}
      </button>
      <aside id="tukido-chat-panel" ref={panel} className="tukido-chat-panel" aria-label="Tukido chat" hidden={!opened}
        onKeyDown={event => {
          if ((event.target as HTMLElement).closest('[aria-modal="true"]')) return;
          if (event.key === 'Escape' && !event.defaultPrevented) {
            event.stopPropagation();
            close();
            return;
          }
          if (event.key !== 'Tab' || !window.matchMedia('(max-width: 720px)').matches) return;
          const controls = [...event.currentTarget.querySelectorAll<HTMLElement>('a[href],button,input,textarea,select,[tabindex="0"]')]
            .filter(control => control.tabIndex >= 0 && !control.matches(':disabled') && control.getClientRects().length > 0);
          const edge = event.shiftKey ? controls[0] : controls.at(-1);
          if (event.target === edge) {
            event.preventDefault();
            (event.shiftKey ? controls.at(-1) : controls[0])?.focus();
          }
        }}>
        {preferences.mode === 'dock' && <div className="tukido-chat-resize" role="separator" tabIndex={0} aria-label="Resize chat"
          aria-orientation="vertical" aria-valuemin={320} aria-valuemax={560} aria-valuenow={preferences.width}
          onKeyDown={event => {
            if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
            event.preventDefault();
            width(event.key === 'Home' ? 320 : event.key === 'End' ? 560 : preferences.width + (event.key === 'ArrowLeft' ? 16 : -16));
          }}
          onPointerDown={event => {
            if (event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={event => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) width(document.documentElement.clientWidth - event.clientX);
          }}/>}
        <header className="tukido-chat-heading">
          <strong>Tukido</strong>
          <div>
            <button type="button" className="tukido-chat-placement" onClick={() => setPreferences(previous => ({
              ...previous, mode:previous.mode === 'dock' ? 'popover' : 'dock',
            }))}>{preferences.mode === 'dock' ? 'Float' : 'Dock'}</button>
            <button type="button" aria-label="Close chat" onClick={close}>×</button>
          </div>
        </header>
        <div role="tablist" aria-label="Chat sections" className="tukido-chat-tabs" onKeyDown={event => {
          const index = CHAT_SECTIONS.indexOf(section);
          const next = event.key === 'ArrowRight' ? (index+1)%3 : event.key === 'ArrowLeft' ? (index+2)%3 :
            event.key === 'Home' ? 0 : event.key === 'End' ? 2 : null;
          if (next !== null) { event.preventDefault(); open(CHAT_SECTIONS[next]); }
        }}>
          {CHAT_SECTIONS.map(tab => <button key={tab} id={`tukido-chat-tab-${tab}`} type="button" role="tab"
            data-chat-tab={tab} aria-selected={section === tab} tabIndex={section === tab ? 0 : -1}
            aria-controls={`tukido-chat-content-${tab}`} onClick={() => open(tab)}>
            {tab}
            {tab === 'Build' && buildUpdate && <span className="tukido-chat-dot" role="img" aria-label="New build update"/>}
            {tab === 'Work' && pendingCount > 0 && <span className="tukido-chat-count" aria-label={workLabel}>{pendingCount}{workComplete ? '' : '+'}</span>}
            {tab === 'Coach' && coachCount > 0 && <span className="tukido-chat-count" aria-label={coachLabel}>{coachCount}{subjects.Coach?.complete ? '' : '+'}</span>}
          </button>)}
        </div>
        {CHAT_SECTIONS.map(tab => <section key={tab} id={`tukido-chat-content-${tab}`} role="tabpanel"
          aria-labelledby={`tukido-chat-tab-${tab}`} className="tukido-chat-content"
          data-work-feedback={tab==='Work' && !!subjects.Work && !workPageAction} hidden={section !== tab}>
          {subjects[tab] && <p className="tukido-chat-subject">{subjects[tab]?.label}</p>}
          {tab === 'Build' && <>
            <BuildingAgents embedded onUpdate={() => { if (!opened || section !== 'Build') setBuildUpdate(true); }}/>
            <div ref={setBuildTarget}/>
            {(buildVisited || path === '/create') && <div hidden={!!subjects.Build}><Suspense fallback={canvas
              ? createPortal(<p role="status">Loading your agent draft…</p>, canvas)
              : <p role="status">Opening the builder…</p>}>
              <GuidedAgentCreation ownerId={ownerId} connected={connected} chatLayout canvasTarget={canvas}
                chatVisible={opened && section === 'Build' && !subjects.Build} onEditPlan={openBuildDraft} onViewPlan={viewBuildPlan}
                onDraftReply={revealBuildReply}
                offeredIdea={buildIdea} dismissIdea={() => setBuildIdea(null)}/>
            </Suspense></div>}
          </>}
          {tab === 'Work' && <>
            {(!subjects.Work || workPageAction) && <div className="tukido-chat-empty">
              {workPageAction ? <a href={`#${workPageAction.anchor}`} className="btn-outline" onClick={event => {
                const target = document.getElementById(workPageAction.anchor);
                if (!target || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                focusWorkspace(target);
              }}>{workPageAction.label}</a> : pendingCount > 0 ? <>
                <p>Open the work that needs you to see its next decision.</p>
                <Link href={workViewHref('needs')} className="btn-primary">View work that needs you</Link>
              </> : path === '/work/start' ? <p>The planner is on the Start work page.</p> : <>
                <p>Plan a job with your agents, or open an existing run to review it here.</p>
                <Link href="/work/start" prefetch={false} className="btn-primary">Start work</Link>
              </>}
            </div>}
            <div ref={setWorkFeedbackTarget} className="tukido-work-feedback-slot"/>
          </>}
          {tab === 'Coach' && <>
            {!subjects.Coach && <div className="tukido-chat-empty">
              <p>Choose an agent to open its private coaching conversation.</p>
              <Link href="/training" className="btn-outline">Choose an agent</Link>
            </div>}
            <div ref={setCoachTarget} className="tukido-coach-slot"/>
          </>}
        </section>)}
      </aside>
    </div>
  </TukidoChatContext.Provider>;
}
