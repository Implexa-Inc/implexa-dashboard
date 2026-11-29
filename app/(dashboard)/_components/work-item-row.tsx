'use client';
import {createContext,useContext,type ReactNode} from 'react';

const WorkNames=createContext<Record<string,string>>({});
export function WorkDisplayNames({names,children}:{names:Record<string,string>;children:ReactNode}){return <WorkNames.Provider value={names}>{children}</WorkNames.Provider>;}

/** Shared Work presentation. Callers retain their existing identities and actions. */
export default function WorkItemRow({title, detail, state, stateLabel, when, primary, secondary, progress, agentSlug}: {
  agentSlug?:string;
  title: string; detail?: ReactNode;
  state: 'Needs input' | 'Needs approval' | 'Needs attention' | 'Ready for review' | 'Running' | 'Revising' | 'Accepted' | 'Delivered' | 'Failed' | 'Stalled' | 'Partly delivered';
  stateLabel?: string;
  when?: ReactNode; primary?: ReactNode; secondary?: ReactNode; progress?: {value:number;total:number};
}) {
  const names=useContext(WorkNames);
  const displayTitle=(agentSlug&&names[agentSlug])||title;
  const tone = state === 'Failed' ? 'fail' : (state.startsWith('Needs')||state==='Stalled'||state==='Partly delivered') ? 'needs'
    : state === 'Ready for review' ? 'review' : state === 'Running' || state === 'Revising' ? 'running' : 'ok';
  return <div className="work-item-row group">
    {/* No thumbnail metadata is supplied by these readers yet. Never substitute a fake output. */}
    <span className="work-row-thumb" aria-hidden="true"><svg><use href="/brand/tukido-icons.svg#work"/></svg></span>
    <div className="work-row-main">
      <span className="work-row-title">{displayTitle}</span>
      {detail && <div className="work-row-sub">{detail}</div>}
      {progress && progress.total > 0 && <div className="work-row-progress" role="progressbar" aria-label="Steps completed" aria-valuenow={Math.min(progress.total, Math.max(0,progress.value))} aria-valuemin={0} aria-valuemax={progress.total}><i style={{width:`${Math.min(100, Math.max(0,progress.value / progress.total * 100))}%`}}/></div>}
    </div>
    <span className={`work-row-state ${tone}`}>{stateLabel ?? state}</span>
    <span className="work-row-when">{when}</span>
    <div className="work-row-actions">
      {primary}
      {secondary && <details className="work-row-more" onKeyDown={event=>{
        if(event.key==='Escape' && event.currentTarget.open){
          event.preventDefault();
          event.stopPropagation();
          event.currentTarget.open=false;
          event.currentTarget.querySelector('summary')?.focus();
        }
      }}>
        <summary aria-label={`More actions for ${displayTitle}`}>More</summary>
        <div>{secondary}</div>
      </details>}
    </div>
  </div>;
}
