'use client';

import ChatDictation from './chat-dictation';
import {useEffect,useRef,useState,type ReactNode,type RefObject} from 'react';

/** Shared conversation presentation; each caller retains its own saved context and actions. */
export function ChatFrame({children,composer,title='Chat with AI',subtitle,onClose,details,embedded=false,contentSized=false,fillDock=false,scrollKey,hideHeader=false}:{hideHeader?:boolean;contentSized?:boolean;fillDock?:boolean;scrollKey?:string|number;children:ReactNode;composer:ReactNode;title?:string;subtitle?:string;onClose?:()=>void;details?:ReactNode;embedded?:boolean}){
 const messages=useRef<HTMLDivElement>(null);
 useEffect(()=>{const box=messages.current;if(box)box.scrollTop=box.scrollHeight;},[scrollKey]);
 const frameSize=contentSized?'max-h-[max(420px,min(760px,calc(100dvh-6rem)))]':`min-h-[420px] ${embedded?'h-[min(720px,calc(100dvh-7rem))]':'h-[min(760px,calc(100dvh-10rem))]'}`;
 return <section aria-label={title} className={`flex flex-col overflow-hidden ${fillDock?'chat-frame-fill min-h-0 flex-1':`rounded-2xl border border-ink-700 bg-ink-900 ${frameSize}`}`}>
  {!hideHeader&&<header className="flex shrink-0 items-start justify-between gap-3 border-b border-ink-800 px-5 py-4"><div><h2 className="text-base font-medium">{title}</h2>{subtitle&&<p className="mt-1 text-secondary text-ink-400">{subtitle}</p>}</div><div className="flex items-center gap-2">{details&&<details className="relative text-secondary text-ink-400"><summary aria-label="Chat details" className="cursor-pointer list-none rounded-full px-2 py-1">ⓘ</summary><div className="absolute right-0 top-8 z-10 max-h-80 w-72 overflow-y-auto rounded-xl border border-ink-700 bg-ink-900 p-4 leading-5 shadow-xl">{details}</div></details>}{onClose&&<button type="button" aria-label="Close chat" onClick={onClose} className="chat-header-control"><svg aria-hidden="true" width="20" height="20"><use href="/brand/tukido-icons.svg#x"/></svg></button>}</div></header>}
  <div ref={messages} className={`chat-frame-messages ${fillDock?'min-h-0':'min-h-20'} flex-1 space-y-5 overflow-y-auto overscroll-contain px-5 py-5 text-reading`}>{children}</div>
  <div className="chat-frame-composer shrink-0 border-t border-ink-800 p-3">{composer}{hideHeader&&details&&<details className="mt-3 px-2 text-secondary text-ink-400"><summary>Conversation details</summary><div className="mt-3 space-y-3">{details}</div></details>}</div>
 </section>;
}

export function ChatMessage({role,children}:{role:'user'|'assistant';children:ReactNode}){
 return <div className={role==='user'?'chat-message chat-message-user ml-auto rounded-xl bg-ink-800/60 px-4 py-3':'chat-message space-y-3'}><span className="sr-only">{role==='user'?'You':'AI'}: </span>{children}</div>;
}

export type ChatNoteLocation={id:string;at:number;caption:string;body:string;onOpen:()=>void};

export function ChatNotesBlock({label,count,editing=false,emptyLabel='Notes',playhead,locations=[],children}:{
 label:string;count:number;editing?:boolean;emptyLabel?:string;playhead?:number|null;locations?:readonly ChatNoteLocation[];children:ReactNode;
}){
 const [open,setOpen]=useState<boolean|null>(null);
 const compact=useRef<HTMLUListElement>(null);
 const expanded=editing||(open??count<4);
 const nearby=playhead==null?[]:[...locations].sort((a,b)=>Math.abs(a.at-playhead)-Math.abs(b.at-playhead)).slice(0,3).sort((a,b)=>a.at-b.at);
 return <div className="chat-notes-group" data-nearby={nearby.length>0} data-full-notes={editing||open===true}>
  <details className="chat-notes-disclosure" open={expanded}>
   <summary onClick={event=>{
     event.preventDefault();
     if(!editing)setOpen(compact.current?.getClientRects().length?true:!expanded);
   }}>
    {count ? `${count} ${count===1?'note':'notes'} · ${label}` : emptyLabel}
   </summary>
   <div className="chat-notes-full">{children}</div>
  </details>
  {nearby.length>0&&<ul ref={compact} className="chat-notes-nearby" aria-label="Notes near the playhead">
   {nearby.map(note=><li key={note.id}><button type="button" onClick={note.onOpen} title={note.body}>
    <span>{note.caption}</span><span>{note.body}</span>
   </button></li>)}
   {count>nearby.length&&<li><button type="button" onClick={()=>setOpen(true)}>{count-nearby.length} more</button></li>}
  </ul>}
 </div>;
}
export type ChatChoice={label:string;value:string};
export function ChatChoices({question,choices,onChoose,disabled=false}:{question:string;choices:ChatChoice[];onChoose:(value:string)=>void;disabled?:boolean}){
 return <fieldset disabled={disabled} className="space-y-3 rounded-xl border border-ink-700 p-4"><legend className="px-1 text-reading font-medium">{question}</legend><div className="flex flex-wrap gap-2">{choices.map(choice=><button key={choice.label} type="button" onClick={()=>onChoose(choice.value)} className="rounded-lg border border-ink-700 px-3 py-2 text-left text-ui text-ink-200 hover:border-brand-500 hover:bg-brand-500/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500 disabled:opacity-40">{choice.label}</button>)}</div></fieldset>;
}
/** The composer can sit inside a clipped conversation. Position the disclosure
 * in the viewport and close it when its anchor moves. */
export function ChatAttachmentMenu({children,disabled}:{children:React.ReactNode;disabled?:boolean}){
 const trigger=useRef<HTMLButtonElement>(null), container=useRef<HTMLDivElement>(null);
 const [position,setPosition]=useState<React.CSSProperties|null>(null);
 const close=()=>setPosition(null);
 useEffect(()=>{
  if(!position)return;
  const outside=(event:Event)=>{if(!container.current?.contains(event.target as Node))close();};
  const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!event.defaultPrevented){close();trigger.current?.focus();}};
  const scroll=(event:Event)=>{if(!container.current?.contains(event.target as Node))close();};
  document.addEventListener('pointerdown',outside);
  document.addEventListener('focusin',outside);
  document.addEventListener('keydown',escape);
  window.addEventListener('resize',close);
  window.addEventListener('scroll',scroll,true);
  return ()=>{
   document.removeEventListener('pointerdown',outside);
   document.removeEventListener('focusin',outside);
   document.removeEventListener('keydown',escape);
   window.removeEventListener('resize',close);
   window.removeEventListener('scroll',scroll,true);
  };
 },[position]);
 return <div ref={container}>
  <button ref={trigger} type="button" aria-label="Add attachments" title="Add attachments" aria-expanded={!!position} disabled={disabled}
   className="chat-icon-button"
   onClick={event=>{
    if(position){close();return;}
    const rect=event.currentTarget.getBoundingClientRect();
    const above=rect.top>=210||rect.top>window.innerHeight-rect.bottom;
    const space=above?rect.top:window.innerHeight-rect.bottom;
    setPosition({left:Math.max(8,Math.min(rect.left,window.innerWidth-264)),maxHeight:space-16,
     ...(above?{bottom:window.innerHeight-rect.top+6}:{top:rect.bottom+6})});
   }}>
   <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
  </button>
  <div hidden={!position} role="group" aria-label="Attachment options" style={position??undefined}
   className="fixed z-50 w-64 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-2xl border border-ink-700 bg-ink-900 p-1.5 shadow-xl"
   onClick={event=>{if((event.target as Element).closest('button')){close();trigger.current?.focus();}}}>
   {children}
  </div>
 </div>;
}

export function ChatComposer({maxLength=2000,id='agent-chat-message',value,onChange,onSend,disabled=false,sending=false,sendDisabled=false,placeholder='What would you like to change?',attachments,textareaRef,standalone=false,details,voiceScope,micIcon=false,attachedMessage=false,inlineAttachments=false,attachmentPreview,onVoiceBusy,recordScreen,toolNotice,anchorChip}:{recordScreen?:ReactNode;toolNotice?:ReactNode;anchorChip?:ReactNode;onVoiceBusy?:(busy:boolean)=>void;attachmentPreview?:ReactNode;attachedMessage?:boolean;inlineAttachments?:boolean;micIcon?:boolean;maxLength?:number;voiceScope?:string;standalone?:boolean;details?:ReactNode;id?:string;value:string;onChange:(value:string)=>void;onSend:()=>void;disabled?:boolean;sending?:boolean;sendDisabled?:boolean;placeholder?:string;attachments?:ReactNode;textareaRef?:RefObject<HTMLTextAreaElement>}){
 const [dictationFeedback,setDictationFeedback]=useState<{message:string;error:boolean}|null>(null);
 const [dictating,setDictating]=useState(false),[voiceOverflow,setVoiceOverflow]=useState('');
 useEffect(()=>setVoiceOverflow(''),[voiceScope||id]);
 const latestValue=useRef(value);latestValue.current=value;
 const voice=<ChatDictation micIcon={micIcon} onFeedback={inlineAttachments?setDictationFeedback:undefined} scope={voiceScope||id} disabled={disabled||sending} onBusy={value=>{setDictating(value);onVoiceBusy?.(value);}} onInsert={text=>{const next=[latestValue.current.trim(),text].filter(Boolean).join(' ');if(next.length<=maxLength)onChange(next);else setVoiceOverflow(text);}}/>;
 const input=<label className="block" htmlFor={id}><span className="sr-only">Message AI</span><textarea ref={textareaRef} id={id} rows={inlineAttachments?2:3} maxLength={Number.isFinite(maxLength)?maxLength:undefined} value={value} disabled={disabled||sending} onChange={event=>onChange(event.target.value)} onKeyDown={event=>{if(event.key==='Enter'&&!event.shiftKey&&!event.nativeEvent.isComposing){event.preventDefault();if(!disabled&&!sending&&!dictating&&!sendDisabled&&(value.trim()||attachedMessage))onSend();}}} placeholder={placeholder} className={`chat-composer-input block max-h-48 w-full resize-y border-0 bg-transparent px-2 py-2 text-ui text-ink-100 outline-none placeholder:text-ink-400 disabled:opacity-50 ${inlineAttachments?'min-h-14':'min-h-20'}`}/></label>;
 const submitButton=<button type="button" aria-label="Send message" title="Send message" disabled={disabled||sending||dictating||sendDisabled||(!value.trim()&&!attachedMessage)} onClick={onSend}
  className={inlineAttachments?'chat-icon-button chat-icon-send':'btn-primary ml-auto px-4 py-2 text-ui disabled:opacity-40'}>
  {inlineAttachments?<><span className="sr-only">{sending?'Thinking…':'Send'}</span><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5m-6 6 6-6 6 6"/></svg></>:sending?'Thinking…':standalone?'↑':'Send'}
 </button>;
 const submit=inlineAttachments?<div className="flex flex-wrap items-end justify-between gap-2">
  {(attachments||recordScreen)&&<div className="flex min-w-0 flex-wrap items-center gap-1">{attachments}{recordScreen}</div>}
  <div className="ml-auto flex items-center gap-2">{voice}{submitButton}</div>
 </div>:<div className="flex flex-wrap items-end gap-2">{!standalone&&attachments}{voice}{recordScreen}{submitButton}</div>;
 return <div className="space-y-2">
  {voiceOverflow&&<div className="space-y-2 rounded-lg border border-ink-700 p-3"><p className="text-secondary text-state-needs">This voice note is too long to add. Shorten it below; your message is unchanged.</p><textarea aria-label="Shorten voice transcript" value={voiceOverflow} onChange={e=>setVoiceOverflow(e.target.value)} className="w-full bg-transparent text-ui"/><button type="button" disabled={disabled||sending||([value.trim(),voiceOverflow.trim()].filter(Boolean).join(' ').length>maxLength)} onClick={()=>{onChange([value.trim(),voiceOverflow.trim()].filter(Boolean).join(' '));setVoiceOverflow('');}} className="text-ui text-action-accent">Add to message</button><button type="button" onClick={()=>setVoiceOverflow('')} className="ml-3 text-ui text-ink-500">Discard transcript</button></div>}
  <div className="chat-composer-surface space-y-2 rounded-2xl border border-ink-700 bg-ink-950 p-3">{anchorChip}{input}{attachmentPreview}{submit}{toolNotice}
   {inlineAttachments&&dictationFeedback&&<p role={dictationFeedback.error?'alert':'status'} className={dictationFeedback.error?'px-2 text-secondary text-state-needs':'px-2 text-secondary text-ink-400'}>{dictationFeedback.message}</p>}
  </div>
  {standalone&&<div className="flex items-start justify-between gap-3"><div className="min-w-0">{!inlineAttachments&&attachments}</div>{details&&<details className="relative mt-2 text-secondary text-ink-400"><summary aria-label="Chat details" className="cursor-pointer list-none rounded-full px-2 py-1">ⓘ</summary><div className="absolute right-0 top-8 z-10 max-h-80 w-72 overflow-y-auto rounded-xl border border-ink-700 bg-ink-900 p-4 leading-5 shadow-xl">{details}</div></details>}</div>}
 </div>;
}
