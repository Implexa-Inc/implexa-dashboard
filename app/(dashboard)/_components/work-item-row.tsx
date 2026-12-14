import Link from 'next/link';
import type {ReactNode} from 'react';

/** A Work row only takes the user to the existing run or setup surface. */
const WORK_ROW_STATUS = {
  needs: 'Needs you', failed: 'Failed', stopped: 'Stopped', interrupted: 'Interrupted', queued: 'Queued',
  running: 'Running', quiet: 'Checking progress', lastSeenRunning: 'Last seen running', lastSeenQueued: 'Last seen queued',
  review: 'Ready to review', delivered: 'Delivered', partial: 'Partly delivered',
} as const;
export type WorkRowStatus = keyof typeof WORK_ROW_STATUS;

export default function WorkItemRow({title, detail, when, href, action, progress, status}: {
  title: string; detail?: string; when?: ReactNode; href?: string|null; action: string;
  status: WorkRowStatus; progress?: {value:number; total:number};
}) {
  const completed = progress ? Math.min(progress.total, Math.max(0, progress.value)) : 0;
  return <div className="work-item-row">
    <div className="work-row-main">
      <div className="work-row-heading"><span className="work-row-title">{title}</span><span className="work-status-label" data-state={status}>{WORK_ROW_STATUS[status]}</span></div>
      {(detail||when)&&<div className="work-row-sub">{detail&&<span>{detail}</span>}{when&&<span className="work-row-when">{when}</span>}</div>}
      {progress&&progress.total>0&&<div className="work-row-progress" role="progressbar" aria-label="Steps completed" aria-valuenow={completed} aria-valuemin={0} aria-valuemax={progress.total}>
        <i style={{width:`${completed/progress.total*100}%`}}/>
      </div>}
    </div>
    {href&&<Link href={href} prefetch={false} aria-label={`${action}: ${title}`} className={`work-row-action ${status==='needs'?'btn-success':'btn-ghost'}`}>{action}</Link>}
  </div>;
}
