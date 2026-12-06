import Link from 'next/link';
import type {ReactNode} from 'react';

/** A Work row only takes the user to the existing run or setup surface. */
export default function WorkItemRow({title, detail, when, href, action, urgent, toReview, progress, status}: {
  title: string; detail?: string; when?: ReactNode; href?: string|null; action: string;
  status?: string; urgent?: boolean; toReview?: boolean; progress?: {value:number; total:number};
}) {
  const completed = progress ? Math.min(progress.total, Math.max(0, progress.value)) : 0;
  return <div className="work-item-row">
    <div className="work-row-main">
      <div className="work-row-heading"><span className="work-row-title">{title}</span>{status&&<span className="work-status-label" data-state={urgent?'needs':undefined}>{status}</span>}{toReview&&<span className="work-status-label">To review</span>}</div>
      {detail&&<p className="work-row-sub">{detail}</p>}
      {progress&&progress.total>0&&<div className="work-row-progress" role="progressbar" aria-label="Steps completed" aria-valuenow={completed} aria-valuemin={0} aria-valuemax={progress.total}>
        <i style={{width:`${completed/progress.total*100}%`}}/>
      </div>}
    </div>
    {when&&<div className="work-row-when">{when}</div>}
    {href&&<Link href={href} prefetch={false} aria-label={`${action}: ${title}`} className={`work-row-action ${urgent?'work-action-primary':'btn-outline'}`}>{action}</Link>}
  </div>;
}
