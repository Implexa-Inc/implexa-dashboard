'use client';

import {createContext, useContext, useEffect, useId, useMemo, useState, type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {takeWebsiteBuildIdea, websiteBuildIdeaText} from '@/lib/website-build-idea';

export const CHAT_SECTIONS = ['Build', 'Work', 'Coach'] as const;
export type ChatSection = typeof CHAT_SECTIONS[number];
export const CHAT_ASSISTANT_LABELS: Record<ChatSection, string> = {
  Build: 'Ask Builder Assistant',
  Work: 'Ask Worker Assistant',
  Coach: 'Ask Coach Assistant',
};
export type ChatSubject = {id: string; label: string; pending?: number; complete?: boolean; pageAction?: {anchor: string; label: string}};
export type ChatRecording = {id:string;version?:string};

export const TukidoChatContext = createContext<{
  ownerId:string;
  open: (section: ChatSection, focus?: boolean) => void;
  focusWorkspace?: (element: HTMLElement) => void;
  visibleSection: ChatSection | null;
  pageSection?: ChatSection;
  targets: Record<ChatSection, HTMLElement | null>;
  blocks: Partial<Record<ChatSection, HTMLElement | null>>;
  coachBlockTarget: (element:HTMLDivElement|null)=>void;
  subjects: Partial<Record<ChatSection, ChatSubject>>;
  announceSubject: (section: ChatSection, subject: ChatSubject) => () => void;
  selectSubject: (section: ChatSection, subject: ChatSubject) => void;
  buildCanvas: (element: HTMLDivElement | null) => void;
  offerBuildIdea: (idea: string) => void;
  readDraft: (scope: string) => string | undefined;
  writeDraft: (scope: string, text: string) => void;
  recordingFor:(scope:string)=>ChatRecording|undefined;
  chooseRecording:(scope:string,recording:ChatRecording|null)=>void;
  watchRecording:(scope:string,recording:ChatRecording)=>void;
} | null>(null);

export function useTukidoChat() {
  return useContext(TukidoChatContext);
}

/** Move the page's existing controls into its conversation without changing ownership. */
export function ChatPageBlock({section,children}:{section?:ChatSection;children:ReactNode}) {
  const chat=useTukidoChat();
  if(!section||!chat||chat.pageSection!==section)return children;
  const target=chat.blocks[section];
  return target ? createPortal(children,target) : null;
}

export function CoachThreadBlocks(){
  const target=useTukidoChat()?.coachBlockTarget;
  return target?<div ref={target} className="tukido-thread-blocks"/>:null;
}

export function ChatBuildCanvas() {
  const chat = useTukidoChat();
  return <div ref={chat?.buildCanvas} tabIndex={-1} aria-label="Agent plan"/>;
}

export function ChatBuildIdea({token, text}: {token?: string; text?: string}) {
  const offer = useTukidoChat()?.offerBuildIdea;
  useEffect(() => {
    if (!offer) return;
    let idea = websiteBuildIdeaText(text);
    try {
      if (token) idea = takeWebsiteBuildIdea(localStorage, token);
      // Previously submitted website requests remain with their existing builds.
      else if (idea && localStorage.getItem('implexa_intent_posted') === idea) return;
    } catch { if (token) return; }
    if (idea) offer(idea);
  }, [offer, text, token]);
  return null;
}

/** The page keeps its authenticated action and supplies its existing controls. */
export function ChatPageAction({section, label, action, pending, complete, children, activate}: {
  section: ChatSection; label: string; action?: string; children: ReactNode; pending?: number; complete?: boolean; activate?: number;
}) {
  const chat = useTukidoChat();
  const id = useId();
  const announce = chat?.announceSubject;
  const open = chat?.open;
  const select = chat?.selectSubject;
  const subject = useMemo(() => ({id, label, pending, complete}), [id, label, pending, complete]);
  useEffect(() => announce?.(section, subject), [announce, section, subject]);
  useEffect(() => {
    if (activate === undefined) return;
    select?.(section, subject);
    open?.(section);
  }, [activate, open, section, select, subject]);
  if (!chat) return children;
  const target = chat.targets[section];
  return <>
    {action && (chat.visibleSection !== section || chat.subjects[section]?.id !== id) && <button type="button" className="btn-outline" onClick={() => {
      chat.selectSubject(section, subject);
      chat.open(section);
    }}>{action}</button>}
    {target && chat.subjects[section]?.id === id && createPortal(children, target)}
  </>;
}

/** Work chat points to the action beside its run, files, and progress. */
export function WorkPageAction({anchor, label, action, pending, children, shortcut = true}: {
  anchor: string; label: string; action: string; pending?: number; children: ReactNode; shortcut?: boolean;
}) {
  const announce = useTukidoChat()?.announceSubject;
  const subject = useMemo(() => ({id: anchor, label, pending, pageAction: shortcut ? {anchor, label: action} : undefined}), [anchor, label, pending, action, shortcut]);
  useEffect(() => announce?.('Work', subject), [announce, subject]);
  return <section id={anchor} tabIndex={-1} className="workspace-focus-target" aria-label={action}>{children}</section>;
}

/** Unsaved private text is held in this signed-in shell, keyed to its exact subject. */
export function useTukidoChatDraft(scope: string, initial = '') {
  const chat = useTukidoChat();
  const [local, setLocal] = useState(initial);
  const [, refresh] = useState(0);
  return [
    chat ? chat.readDraft(scope) ?? initial : local,
    (text: string) => {
      if (!chat) { setLocal(text); return; }
      chat.writeDraft(scope, text);
      refresh(value => value + 1);
    },
    !!chat,
  ] as const;
}
