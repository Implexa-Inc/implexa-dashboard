import Link from 'next/link';
import {AGENTS_MANAGE_HREF} from '@/lib/navigation';

export type WorkStartAgent={slug:string;name:string;source?:string;ready:boolean;lastUsed?:string|null};

export default function WorkStartAgents({agents,loading=false,unavailable=false}:{
  agents:WorkStartAgent[];loading?:boolean;unavailable?:boolean;
}) {
  const recent=[...agents].sort((a,b)=>(Date.parse(b.lastUsed||'')||0)-(Date.parse(a.lastUsed||'')||0)
    || Number(b.ready)-Number(a.ready)||a.name.localeCompare(b.name)).slice(0,6);
  return <section aria-labelledby="work-start-heading" className="work-start">
    <h2 id="work-start-heading">Start work with an agent</h2>
    {(recent.length>0||unavailable)&&<div className="work-start-agents">
      {recent.map(agent=>{
        const path=`/workflows/${encodeURIComponent(agent.slug)}`;
        const params=new URLSearchParams();
        if(agent.source)params.set('source',agent.source);
        if(agent.ready)params.set('run','1');
        return <Link key={agent.slug} href={`${path}${agent.ready?'':'/activate'}${params.size?`?${params}`:''}`} prefetch={false} className="btn-ghost">{agent.name}</Link>;
      })}
      <Link href={AGENTS_MANAGE_HREF} prefetch={false} className="btn-ghost work-start-all">All agents <svg aria-hidden="true" width="16" height="16"><use href="/brand/tukido-icons.svg#arrow"/></svg></Link>
    </div>}
    {loading&&<p className="work-start-status" role="status">Loading your agents…</p>}
    {unavailable&&<p className="work-start-status" role="status">Couldn’t load your agents here.</p>}
    <p className="work-start-links">Don’t have the right agent? <Link href="/create">Build one</Link> or <Link href="/workflows?tab=rent">browse Expert Agents Marketplace</Link></p>
  </section>;
}
