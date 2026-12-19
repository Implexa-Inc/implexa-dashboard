'use client';

import Link from 'next/link';
import {usePathname,useRouter} from 'next/navigation';
import {lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {isNavItemActive, PRIMARY_NAV} from '@/lib/navigation';
import {createReviewRecorderClient} from '@/lib/review-recorder';
import BuildingAgents from './building-agents';
import {ChatComposer,ChatAttachmentMenu} from './agent-chat';
import {CHAT_ASSISTANT_LABELS, CHAT_SECTIONS, TukidoChatContext, type ChatSection, type ChatSubject, type ChatRecording} from './tukido-chat-context';

const GuidedAgentCreation = lazy(() => import('./guided-agent-creation'));

const UNREGISTERED_SUBJECTS: Partial<Record<ChatSection, ChatSubject>> = {};
type RecentThread = {href:string; label:string};
const isThreadRoute = (path:string) => path==='/create' ||
  /^\/(?:runs\/(?:productions\/)?[^/?#]+|review\/[^/?#]+|training\/[^/?#]+(?:\/(?:review|recordings?)\/[^/?#]+)?)$/.test(path);
const clampWidth = (width: number) => Math.max(320, Math.min(560, Math.round(width)));

function sectionForPath(path: string): ChatSection | undefined {
  if (path === '/work' || path === '/work/') return undefined;
  const domain = PRIMARY_NAV.find(item => isNavItemActive(item, path))?.id;
  return domain === 'agents' ? 'Build' : domain === 'work' ? 'Work' : domain === 'training' ? 'Coach' : undefined;
}

export default function TukidoChat({ownerId, connected, children}: {
  ownerId: string; connected: boolean; children: ReactNode;
}) {
  const path = usePathname() ?? '';
  const router=useRouter();
  const section = sectionForPath(path);
  const [chatOpen, setOpened] = useState<boolean|null>(null);
  const opened = !!section && (chatOpen ?? isThreadRoute(path));
  const [buildVisited, setBuildVisited] = useState(false);
  const [buildIdea, setBuildIdea] = useState<string | null>(null);
  const [newBuildText,setNewBuildText]=useState<{text:string;submit:boolean}|null>(null);
  const [indexMessage,setIndexMessage]=useState('');
  const [manualWidth,setManualWidth]=useState<number|null>(null);
  const [resizing,setResizing]=useState(false);
  const [attention,setAttention]=useState<'source'|'talking'|'default'>('default');
  const [narrowPage,setNarrowPage]=useState<'source'|'chat'>('source');
  const [restored, setRestored] = useState(false);
  const [registry,setRegistry]=useState<{path:string; subjects:Partial<Record<ChatSection, ChatSubject>>}>({path,subjects:{}});
  const subjects=registry.path===path?registry.subjects:UNREGISTERED_SUBJECTS;
  const [recent,setRecent]=useState<RecentThread[]>([]);
  const [buildTarget, setBuildTarget] = useState<HTMLDivElement | null>(null);
  const [coachTarget, setCoachTarget] = useState<HTMLDivElement | null>(null);
  const [workFeedbackTarget, setWorkFeedbackTarget] = useState<HTMLDivElement | null>(null);
  const [workBlocks,setWorkBlocks]=useState<HTMLDivElement|null>(null);
  const [coachBlocks,setCoachBlocks]=useState<HTMLDivElement|null>(null);
  const [canvas, setCanvas] = useState<HTMLDivElement | null>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  const drafts = useRef(new Map<string, string>());
  const activePath=useRef(path);
  activePath.current=path;
  const capturing=useRef(new Map<string,{scope:string;path:string;recording:ChatRecording}>());
  const [recordingDrafts,setRecordingDrafts]=useState<Record<string,ChatRecording>>({});
  const [recordingNotice,setRecordingNotice]=useState<string|null>(null);
  const recorder=useMemo(()=>createReviewRecorderClient(undefined,ownerId),[ownerId]);
  const chooseRecording=useCallback((scope:string,recording:ChatRecording|null)=>{
    for(const [id,entry] of capturing.current)if(entry.scope===scope)capturing.current.delete(id);
    setRecordingDrafts(previous=>{
      const next={...previous};
      if(recording)next[scope]=recording;else delete next[scope];
      return next;
    });
  },[]);
  const finishRecording=useCallback((id:string)=>{
    const match=capturing.current.get(id);
    if(!match)return;
    capturing.current.delete(id);
    chooseRecording(match.scope,match.recording);
    if(activePath.current!==match.path){
      setRecordingNotice(match.scope.startsWith('build:')?'Recording saved to your original Build draft.':'Recording saved to your original Work revision.');
    }
  },[chooseRecording]);
  const watchRecording=useCallback((scope:string,recording:ChatRecording)=>{
    capturing.current.set(recording.id,{scope,path,recording});
    void recorder.get(recording.id).then(result=>{if(result.state==='ready')finishRecording(recording.id);}).catch(()=>{/* The native status event completes it. */});
  },[path,recorder,finishRecording]);
  useEffect(()=>recorder.subscribe(change=>{
    if(change.state==='ready')finishRecording(change.recordingId);
    else if(['failed','interrupted','deleted','start_failed','cancelled'].includes(change.state))capturing.current.delete(change.recordingId);
  }),[recorder,finishRecording]);
  useEffect(()=>{
    if(!recordingNotice)return;
    const timer=window.setTimeout(()=>setRecordingNotice(null),6500);
    return()=>window.clearTimeout(timer);
  },[recordingNotice]);
  const focusPanel = useRef(false);
  const restoreLauncher = useRef(false);
  const storageKey = `tukido.chat-layout:${ownerId}`;
  const historyKey=`tukido.chat-recent:${ownerId}`;

  useEffect(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
      if (raw?.manual===true&&Number.isFinite(raw.width))setManualWidth(clampWidth(raw.width));
      const threads:unknown=JSON.parse(localStorage.getItem(historyKey) ?? '[]');
      if(Array.isArray(threads))setRecent(threads.filter((entry):entry is RecentThread=>
        typeof entry?.href==='string' && isThreadRoute(entry.href) && typeof entry.label==='string').slice(0,8));
    } catch { /* Layout preferences are optional. */ }
    setRestored(true);
  }, [storageKey,historyKey]);

  useEffect(() => {
    if (!restored) return;
    if(resizing)return;
    try {
      if(manualWidth===null)localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, JSON.stringify({width:manualWidth,manual:true}));
    } catch { /* Layout preferences are optional. */ }
  }, [manualWidth, resizing, restored, storageKey]);

  useEffect(()=>{setAttention('default');setNarrowPage('source');},[path]);

  const open = useCallback((target: ChatSection, focus = true) => {
    if (target !== section) return;
    if (target === 'Build') setBuildVisited(true);
    focusPanel.current = focus;
    setOpened(true);
    if(focus)setNarrowPage('chat');
    if (focus && panel.current && !panel.current.hidden) {
      panel.current.querySelector<HTMLElement>('.tukido-chat-title')?.focus();
      focusPanel.current = false;
    }
  }, [section]);

  useEffect(() => {
    if (path === '/create') setBuildVisited(true);
  }, [path]);

  useEffect(() => {
    if (!opened && restoreLauncher.current) {
      restoreLauncher.current = false;
      launcher.current?.focus();
    }
    if (!opened || !focusPanel.current) return;
    focusPanel.current = false;
    panel.current?.querySelector<HTMLElement>('.tukido-chat-title')?.focus();
  }, [opened, section]);

  const close = () => {
    restoreLauncher.current = true;
    setOpened(false);
  };
  const focusWorkspace = useCallback((element: HTMLElement) => {
    setNarrowPage('source');
    for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
      if (ancestor.tagName === 'DETAILS') (ancestor as HTMLDetailsElement).open = true;
    }
    element.focus();
  }, []);
  const selectSubject = useCallback((area: ChatSection, subject: ChatSubject) => {
    if (activePath.current!==path || area!==section) return;
    setRegistry(previous => ({
      path,subjects:{...(previous.path===path?previous.subjects:{}),[area]:subject},
    }));
  }, [path,section]);
  const announceSubject = useCallback((area: ChatSection, subject: ChatSubject) => {
    if (activePath.current!==path || area!==section) return () => {};
    setRegistry(previous => previous.path===path && previous.subjects[area] ? previous
      : {path,subjects:{...(previous.path===path?previous.subjects:{}),[area]:subject}});
    return () => setRegistry(previous => {
      if (previous.path!==path || previous.subjects[area]!==subject) return previous;
      const next={...previous.subjects};
      delete next[area];
      return {path,subjects:next};
    });
  }, [path,section]);

  const subject=section ? subjects[section] : undefined;
  const reviewing = section === 'Work' && !!subject && path.startsWith('/review/');
  const assistantLabel = reviewing ? 'Review feedback' : section ? CHAT_ASSISTANT_LABELS[section] : 'Chat';
  const threadLabel = section === 'Work' && subject ? `Run ${subject.label}`
    : section === 'Coach' && subject ? `Coaching ${subject.label}`
    : section === 'Build' ? subject?.label ?? (path === '/create' ? 'Building an agent' : null) : null;
  useEffect(()=>{
    if(!restored||!opened||!isThreadRoute(path)||!threadLabel)return;
    setRecent(list=>[{href:path,label:threadLabel},...list.filter(entry=>entry.href!==path)].slice(0,8));
  },[restored,opened,path,threadLabel]);
  useEffect(()=>{
    if(restored)try{localStorage.setItem(historyKey,JSON.stringify(recent));}catch{/* History is optional. */}
  },[recent,restored,historyKey]);

  const offerBuildIdea = useCallback((idea: string) => setBuildIdea(idea), []);
  const context = useMemo(() => ({
    ownerId,open, focusWorkspace, announceSubject, selectSubject, subjects, visibleSection:opened?section??null:null,pageSection:section,
    targets: {Build:buildTarget, Work:workFeedbackTarget, Coach:coachTarget},blocks:{Work:workBlocks,Coach:coachBlocks},coachBlockTarget:setCoachBlocks,
    buildCanvas: setCanvas, offerBuildIdea,
    readDraft: (scope: string) => drafts.current.get(scope),
    writeDraft: (scope: string, text: string) => { drafts.current.set(scope, text); },
    recordingFor:(scope:string)=>recordingDrafts[scope],chooseRecording,watchRecording,
  }), [ownerId,announceSubject, buildTarget, coachTarget, focusWorkspace, offerBuildIdea, open, opened, section, selectSubject, subjects, workFeedbackTarget,workBlocks,coachBlocks,recordingDrafts,chooseRecording,watchRecording]);

  const workPageAction = subjects.Work?.pageAction;
  const width = (size: number) => setManualWidth(clampWidth(size));
  const displayWidth = manualWidth !== null ? `${manualWidth}px` : attention==='source'?'32%':attention==='talking'?'48%':'45%';
  const shellStyle = {'--tukido-chat-width':displayWidth} as CSSProperties;
  const otherThreads=recent.filter(entry=>entry.href!==path);
  const markSource=()=>{
    if(!opened)return;
    setAttention('source');
    setNarrowPage('source');
  };

  return <TukidoChatContext.Provider value={context}>
    <div className="tukido-chat-layout" data-chat-open={opened} data-narrow-page={narrowPage} data-chat-attention={attention} data-chat-resizing={resizing} style={shellStyle}
      onClickCapture={event=>{
        if(!opened || !(event.target instanceof Element))return;
        const target=event.target;
        if(target.closest('.tukido-chat-page')&&target.closest('video,.recording-timeline,[data-chat-source-mark]')){
          window.requestAnimationFrame(markSource);
        }else if(target.closest('.tukido-chat-content')&&!target.closest('.chat-notes-group')
          &&!panel.current?.querySelector('.chat-anchor-chip,[data-chat-note-draft]')){
          window.requestAnimationFrame(()=>setAttention('talking'));
        }
      }}>
      {opened&&<div className="tukido-narrow-switch" role="group" aria-label="Workspace view">
        <button type="button" aria-pressed={narrowPage==='source'} onClick={()=>setNarrowPage('source')}>{section==='Build'?'Plan':'Workspace'}</button>
        <button type="button" aria-label={assistantLabel} aria-pressed={narrowPage==='chat'} onClick={()=>setNarrowPage('chat')}>{reviewing ? 'Feedback' : 'Assistant'}</button>
      </div>}
      <div className="tukido-chat-page" onKeyDownCapture={event=>{
        if((event.key==='m'||event.key==='M')&&!(event.target as Element).closest('input,textarea,select,[contenteditable]'))markSource();
      }}>{children}
        <div hidden={path!=='/create'} className="tukido-build-status-host"><BuildingAgents embedded/></div>
      </div>
      {section&&<button ref={launcher} type="button" className="tukido-chat-launcher" aria-controls="tukido-chat-panel"
        hidden={opened} aria-expanded={opened} onClick={() => open(section)}>
        {assistantLabel}
      </button>}
      <aside id="tukido-chat-panel" ref={panel} className="tukido-chat-panel" aria-labelledby="tukido-chat-title" hidden={!opened}
        onKeyDown={event => {
          if ((event.target as HTMLElement).closest('[aria-modal="true"]')) return;
          if (event.key === 'Escape' && !event.defaultPrevented) {
            if((event.target as HTMLElement).closest('[aria-label="Attachment options"],[aria-label="Add attachments"][aria-expanded="true"]'))return;
            event.preventDefault();
            event.stopPropagation();
            setNarrowPage('source');
            requestAnimationFrame(()=>{
              const workspace=document.querySelector<HTMLElement>('.tukido-chat-page main');
              if(workspace){if(workspace.tabIndex<0&&!workspace.hasAttribute('tabindex'))workspace.tabIndex=-1;workspace.focus();}
              else launcher.current?.focus();
            });
            return;
          }
        }}>
        <div className="tukido-chat-resize" role="separator" tabIndex={0} aria-label="Resize chat"
          aria-orientation="vertical" aria-valuemin={320} aria-valuemax={560} aria-valuenow={manualWidth??384}
          onKeyDown={event => {
            if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
            event.preventDefault();
            width(event.key === 'Home' ? 320 : event.key === 'End' ? 560 : (panel.current?.clientWidth||manualWidth||384) + (event.key === 'ArrowLeft' ? 16 : -16));
          }}
          onPointerDown={event => {
            if (event.button !== 0) return;
            setResizing(true);
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onLostPointerCapture={()=>setResizing(false)}
          onDoubleClick={()=>{setResizing(false);setManualWidth(null);}}
          onPointerMove={event => {
            if (event.currentTarget.hasPointerCapture(event.pointerId)) width(document.documentElement.clientWidth - event.clientX);
          }}/>
        <header className="tukido-chat-heading">
          <div>
            <div className="tukido-chat-heading-copy">
              <h2 id="tukido-chat-title" className="tukido-chat-title" tabIndex={-1}>{assistantLabel}</h2>
              {threadLabel && <p className="tukido-chat-subject" title={threadLabel}>{reviewing ? subject.label : threadLabel}</p>}
            </div>
            {otherThreads.length>0&&<details className="tukido-chat-history" key={path}>
              <summary aria-label="Recent threads" className="chat-header-control"><svg aria-hidden="true" width="20" height="20"><use href="/brand/tukido-icons.svg#chev"/></svg></summary>
              <ul>{otherThreads.map(entry=><li key={entry.href}><Link prefetch={false} href={entry.href}>{entry.label}</Link></li>)}</ul>
            </details>}
          </div>
          <button type="button" aria-label="Close chat" onClick={close} className="chat-header-control"><svg aria-hidden="true" width="20" height="20"><use href="/brand/tukido-icons.svg#x"/></svg></button>
        </header>
        {CHAT_SECTIONS.map(area => <section key={area} id={`tukido-chat-content-${area}`}
          aria-label={area} className="tukido-chat-content"
          data-work-feedback={area==='Work' && !!subjects.Work && !workPageAction} hidden={section !== area}>
          {area === 'Build' && <>
            {section==='Build'&&path!=='/create'&&<div className="tukido-chat-empty">
              <p>Describe an agent to build, or pick one on the left.</p>
              <ChatComposer id="tukido-new-agent-message" value={indexMessage} onChange={setIndexMessage}
                placeholder="What should your agent do?" standalone micIcon inlineAttachments
                attachments={<ChatAttachmentMenu><button type="button" className="block p-2 text-ui"
                  onClick={()=>{if(indexMessage.trim()){setNewBuildText({text:indexMessage,submit:false});setIndexMessage('');}router.push('/create');}}>Open Build to attach files</button>
                </ChatAttachmentMenu>}
                onSend={()=>{if(!indexMessage.trim())return;setNewBuildText({text:indexMessage,submit:true});setIndexMessage('');router.push('/create');}}/>
            </div>}
            {(buildVisited || path === '/create') && <div className="tukido-build-thread" hidden={path!=='/create'||!!subjects.Build}><Suspense fallback={canvas
              ? createPortal(<p role="status">Loading your agent draft…</p>, canvas)
              : <p role="status">Opening the builder…</p>}>
              <GuidedAgentCreation ownerId={ownerId} connected={connected} chatLayout canvasTarget={canvas}
                chatVisible={opened && section === 'Build' && !subjects.Build} onEditPlan={()=>open('Build')}
                newDraftText={path==='/create'?newBuildText:null} onUseNewDraftText={()=>setNewBuildText(null)}
                offeredIdea={buildIdea} dismissIdea={() => setBuildIdea(null)}/>
            </Suspense></div>}
            <div ref={setBuildTarget}/>
          </>}
          {area === 'Work' && <>
            {(!subjects.Work || workPageAction) && <div className="tukido-chat-empty" data-chat-fallback={!workPageAction}>
              {workPageAction ? <a href={`#${workPageAction.anchor}`} className="btn-outline" onClick={event => {
                const target = document.getElementById(workPageAction.anchor);
                if (!target || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                focusWorkspace(target);
              }}>{workPageAction.label}</a> : path === '/work/start'
                ? <p>The planner is on the Start work page.</p> : <p>Open a run to continue it here.</p>}
            </div>}
            <div ref={setWorkBlocks} className="tukido-thread-blocks"/>
            <div ref={setWorkFeedbackTarget} className="tukido-work-feedback-slot"/>
          </>}
          {area === 'Coach' && <>
            {!subjects.Coach && <div className="tukido-chat-empty">
              <p>Pick an agent to coach.</p>
            </div>}
            <div ref={setCoachTarget} className="tukido-coach-slot"/>
          </>}
        </section>)}
      </aside>
    </div>
    {recordingNotice&&<div className="app-notification-toast chat-recording-saved-toast" role="status">{recordingNotice}</div>}
  </TukidoChatContext.Provider>;
}
