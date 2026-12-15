'use client';
import {useState} from 'react';
import Link from 'next/link';
import type {MarketplaceSample} from '@/lib/agent-marketplace-samples';
import {sampleUrl} from '../training/[slug]/marketplace-samples';
import type {ApprovedRead,ListingSample} from '@/lib/approved-marketplace-listings';
import type {AgentDiscoveryResult} from '@/lib/agent-discovery';
import {categorizeAgent} from '@/lib/agent-category';
import Modal from './modal';
import {CollectionEmpty} from './collection-state';
import RetryButton from './retry-button';
import AgentListingCover,{MarketplaceAgentLabel} from './marketplace-cover';

/** One searchable catalog, retaining the existing admitted and listing contracts. */
export default function MarketplaceSampleGallery({listings,approved={status:'ready',listings:[]},discovery={status:'ready',agents:[]},forAgent}:{listings:MarketplaceSample[];approved?:ApprovedRead;discovery?:AgentDiscoveryResult;forAgent?:string}){
 const [query,setQuery]=useState(''),[category,setCategory]=useState('all'),[view,setView]=useState<'gallery'|'list'>('gallery');
 const [tab,setTab]=useState<'featured'|'all'>('all');
 const [sample,setSample]=useState<MarketplaceSample|null>(null);
 const [preview,setPreview]=useState<ListingSample|null>(null);
 const ownLink = (agent: (typeof discovery.agents)[number]) =>
   agent.discovery?.state === 'link_only' && agent.ownerMarketplacePreview === true && agent.ownership === 'Owned';
 const runnable=discovery.status==='ready'?discovery.agents.filter(agent=>agent.discovery?.state!=='link_only'||ownLink(agent)):[];
 const hiring=discovery.status==='ready'?discovery.hiring:undefined;
 const nativeSlugs=new Set(runnable.filter(a=>a.nativeFirstRun).map(a=>a.slug));
 const coversByVersion = new Map((approved.status === 'ready' ? approved.listings : [])
   .filter(listing => listing.cover)
   .map(listing => [listing.versionId, listing.cover!]));
 const actual=approved.status==='ready'?approved.listings.filter(a=>!nativeSlugs.has(a.slug)):[];
 const realSlugs=new Set(actual.map(a=>a.slug));
 const admitted=runnable.filter(a=>!realSlugs.has(a.slug));
 const shared = discovery.status==='ready' ? (discovery.ownShared || []).filter(agent =>
   !realSlugs.has(agent.slug) && !runnable.some(listed => listed.slug === agent.slug)) : [];
 const specialistBySlug = new Map(runnable.filter(agent => agent.specialistMatches?.length)
   .map(agent => [agent.slug, agent.specialistMatches!]));
 const consumer = forAgent && [...specialistBySlug.values()].flat().find(match => match.versionId === forAgent);
 const supportsTarget = (slug: string) => !forAgent || specialistBySlug.get(slug)?.some(match => match.versionId === forAgent);
 const specialistBadge = (slug: string) => {
   const matches = specialistBySlug.get(slug);
   const match = forAgent ? matches?.find(item => item.versionId === forAgent)
     : matches?.find(item => needle && `${item.name} ${item.slot}`.toLowerCase().includes(needle)) || matches?.[0];
   return match ? <p className="marketplace-meta">Works with your {match.name} · {match.slot}</p> : null;
 };
 const compatibilityWords = (slug: string) =>
   (specialistBySlug.get(slug) || []).flatMap(match => [match.name, match.slot]);
 const samples=listings.filter(a=>a.artwork!=='video'||approved.status==='ready'&&!actual.length&&!admitted.length);
 const categoryFor=(name:string,category:string)=>{const known=categorizeAgent([name,category]);return known.key==='assistant'&&category.trim()?{key:category.trim().toLowerCase(),label:category.trim()}:known;};
 const categories=new Map<string,string>();
 for(const a of [...actual,...samples]){const c=categoryFor(a.name,a.category);categories.set(c.key,c.label);}
 for(const a of admitted){const c=categoryFor(a.name,a.listing?.category||a.job);categories.set(c.key,c.label);}
 for(const a of shared){const c=categoryFor(a.name,'');categories.set(c.key,c.label);}
 const needle=query.trim().toLowerCase();
 const matches=(name:string,cat:string,words:string[])=> (category==='all'||categoryFor(name,cat).key===category)&&(!needle||[name,cat,...words].join(' ').toLowerCase().includes(needle));
 const featured=tab==='featured';
 const isFeatured=(agent:typeof admitted[number])=>agent.discovery?.state==='discoverable'&&Number.isInteger(agent.discovery.featuredPosition);
 const hasFeatured=admitted.some(isFeatured);
 const showAvailable=featured&&discovery.status==='ready'&&!hasFeatured;
 const shownActual=featured&&!showAvailable?[]:actual.filter(a=>supportsTarget(a.slug)&&matches(a.name,a.category,[a.output,a.input,a.studioName,a.creatorHandle||'',...compatibilityWords(a.slug)]));
 const shownAdmitted=admitted.filter(a=>supportsTarget(a.slug)&&matches(a.name,a.listing?.category||a.job,[a.job,a.listing?.input||'',a.builder.name,a.creatorHandle||'',...a.capabilities||[],...compatibilityWords(a.slug)])
  &&(!featured||!ownLink(a)&&(showAvailable||isFeatured(a))));
 if(featured&&!showAvailable)shownAdmitted.sort((a,b)=>a.discovery!.featuredPosition!-b.discovery!.featuredPosition!);
 const shownSamples=featured||forAgent?[]:samples.filter(a=>matches(a.name,a.category,[a.outcome,a.input,a.owner.handle]));
 const shownShared=featured||forAgent?[]:shared.filter(a=>matches(a.name,'',[]));
 const count=shownActual.length+shownAdmitted.length+shownSamples.length+shownShared.length;
 const showView=count>0;
 return <section className="marketplace-collection" aria-label="Expert Agents Marketplace">
  {forAgent && <div className="flex flex-wrap items-center gap-3 text-secondary">
    <span>{consumer ? `Works with your ${consumer.name}` : 'Compatible specialists'}</span>
    <Link className="text-action-accent underline" href="/workflows?tab=rent">Show all agents</Link>
  </div>}
  <div className="agent-search">
    <svg aria-hidden="true" width="18" height="18"><use href="/brand/tukido-icons.svg#search"/></svg>
    <input type="search" value={query} onChange={e=>{setQuery(e.target.value);setTab('all');}} placeholder="What do you need done?" aria-label="Search trained agents" className="input"/>
  </div>
  <nav className="agent-filter-chips" aria-label="Agent categories"><button type="button" aria-pressed={category==='all'} onClick={()=>setCategory('all')}>All</button>{Array.from(categories,([key,label])=><button key={key} type="button" aria-pressed={category===key} onClick={()=>setCategory(key)}>{label}</button>)}</nav>
  <nav className="marketplace-segments marketplace-sections" aria-label="Marketplace sections">
   <button type="button" aria-pressed={featured} onClick={()=>{setQuery('');setTab('featured');}}>Featured &amp; Hiring For</button>
   <button type="button" aria-pressed={!featured} onClick={()=>setTab('all')}>All agents</button>
  </nav>
  {featured&&<section className="my-6 space-y-3" aria-labelledby="marketplace-hiring-heading">
   <h2 id="marketplace-hiring-heading" className="text-xl font-medium">Hiring For</h2>
   {hiring?.status==='ready'&&hiring.briefs.length>0?<div className="marketplace-grid">
    {hiring.briefs.map(brief=><article className="marketplace-card p-5" key={brief.id}>
      <p className="marketplace-meta">{brief.category}</p><h3>{brief.title}</h3>
      <p className="mt-2 text-reading">{brief.description}</p>
    </article>)}
   </div>:<p role="status" className="text-reading text-ink-400">{hiring?.status==='ready'?'No open briefs right now.':'Hiring briefs are unavailable.'}</p>}
  </section>}
  <div className="agent-section-head"><h2>{showAvailable?'Available agents':featured?'Featured agents':'All agents'}</h2>{showView&&<div className="marketplace-segments marketplace-view" role="group" aria-label="Listing view">{(['gallery','list'] as const).map(v=><button key={v} type="button" aria-pressed={view===v} onClick={()=>setView(v)}>{v==='gallery'?'Gallery':'List'}</button>)}</div>}</div>
  {showAvailable&&count>0&&<p className="work-section-note">Tukido hasn’t featured any agents yet.</p>}
  {(approved.status==='unavailable'||discovery.status==='unavailable')&&<p role="status" className="mb-5 text-reading text-state-needs">Some trained agents couldn’t be loaded. Known listings are shown below. <RetryButton appearance="button"/></p>}
  {count>0&&<div className="marketplace-grid" data-view={view}>
   {shownActual.map(a=><article className="marketplace-card" key={a.id} data-agent-kind={a.agentKind}>
    <AgentListingCover name={a.name} category={a.category} src={a.cover?sampleUrl(a.cover.id):undefined} onPreview={a.cover?()=>setPreview(a.cover!):undefined}/>
    <div className="marketplace-card-body">
     <MarketplaceAgentLabel kind={a.agentKind}/>
     <h3><Link href={`/workflows/${encodeURIComponent(a.slug)}?source=generated`}>{a.name}</Link></h3>
     <p>{a.output}</p>
     {specialistBadge(a.slug)}
     <p className="marketplace-meta">You provide: {a.input}</p>
     <p className="marketplace-meta">{a.creatorHandle ? 'Creator @'+a.creatorHandle : 'Trained by '+a.studioName}{a.sampleCount>0&&<> · {a.sampleCount} {a.sampleCount===1?'sample':'samples'}</>}</p>
     <p className="marketplace-card-price">${(a.servicePriceCents/100).toFixed(2)}/{a.pricePeriod==='per_run'?'run':'month'} <small>Planned price</small></p>
    </div>
   </article>)}
   {shownAdmitted.map(a=>{
    const cover = a.discovery?.state === 'discoverable' ? coversByVersion.get(a.version.id) : undefined;
    return <article className="marketplace-card" key={a.id} data-agent-kind={a.agentKind}>
    <AgentListingCover name={a.name} category={a.listing?.category||a.job}
      src={cover ? sampleUrl(cover.id) : undefined} onPreview={cover ? () => setPreview(cover) : undefined}/>
    <div className="marketplace-card-body">
     <MarketplaceAgentLabel kind={a.agentKind}/>
     <h3><Link href={`/workflows/${encodeURIComponent(a.slug)}`}>{a.name}</Link></h3>
     <p>{a.job}</p>
     {specialistBadge(a.slug)}
     {ownLink(a)&&<p className="marketplace-meta">Your listing · Shared by link</p>}
     {a.listing&&<p className="marketplace-meta">You provide: {a.listing.input}</p>}
     <p className="marketplace-meta">{a.creatorHandle ? 'Creator @'+a.creatorHandle : 'Trained by '+a.builder.name}{!!a.listing?.sampleCount&&<> · {a.listing.sampleCount} {a.listing.sampleCount===1?'sample':'samples'}</>}</p>
     {a.rentalCents ? <p className="marketplace-card-price">${(a.rentalCents/100).toFixed(2)} per verified delivery</p> : null}
     {a.audition&&a.audition.allowance>0&&<p className="marketplace-meta">Free first run. You still pay for any tools it uses on your own accounts.</p>}
    </div>
   </article>; })}
   {shownShared.map(agent=><article className="marketplace-card" key={agent.id}>
    <AgentListingCover name={agent.name} category=""/>
    <div className="marketplace-card-body">
      <h3><Link href={`/workflows/${encodeURIComponent(agent.slug)}`}>{agent.name}</Link></h3>
      <p className="marketplace-meta">Your agent · Shared by link</p>
      <Link href={`/training/${encodeURIComponent(agent.slug)}/listing`} className="btn-outline">Prepare listing</Link>
    </div>
   </article>)}
   {shownSamples.map(a=><article className="marketplace-card" key={a.slug}><AgentListingCover name={a.name} category={a.outcome}/><div className="marketplace-card-body"><span className="marketplace-meta">Sample listing</span><h3>{a.name}</h3><p>{a.outcome}</p><p className="marketplace-meta">You provide: {a.input}</p><p className="marketplace-meta">Sample trainer · {a.owner.handle}</p><button type="button" onClick={()=>setSample(a)} className="btn-outline">Preview sample</button></div></article>)}
  </div>}
  {featured&&!count&&discovery.status==='ready'&&<div className="work-section-note">
    <p>{category==='all'?'Tukido hasn’t featured any agents yet.':`No featured agents in ${categories.get(category)||category}.`}</p>
    <button type="button" className="btn-outline mt-3" onClick={()=>{setCategory('all');setTab('all');}}>Browse all agents</button>
  </div>}
  {!featured&&!count&&approved.status==='ready'&&discovery.status==='ready'&&<CollectionEmpty title="No results" description={needle||category!=='all'?`No trained agents match${needle?` “${query.trim()}”`:''}${category!=='all'?` in ${categories.get(category)||category}`:''}.`:forAgent?'No listed specialists support this version yet.':'No trained agents are listed yet. When trainers publish agents they appear here.'}>{(needle||category!=='all')&&<button type="button" className="btn-outline" onClick={()=>{setQuery('');setCategory('all');}}>Clear search and filters</button>}</CollectionEmpty>}

  <Modal open={!!preview} onClose={()=>setPreview(null)} title={preview?.name||'Example'}>{preview&&<div className="space-y-4"><p className="text-reading text-ink-400">Trainer-provided example. This is not a verified result from an agent run.</p>{preview.mediaType==='video/mp4'?<video controls playsInline preload="metadata" src={sampleUrl(preview.id,'preview')} poster={sampleUrl(preview.id)} className="max-h-[60vh] w-full rounded-lg"/>:<img src={sampleUrl(preview.id,'preview')} alt={preview.name} className="max-h-[60vh] w-full rounded-lg object-contain"/>}</div>}</Modal>
  <Modal open={!!sample} onClose={()=>setSample(null)} title={sample?.name||'Sample listing'}>{sample&&<div className="space-y-4 text-secondary"><p>Sample listing · illustrative, not available to run.</p><p>{sample.outcome}</p><p>You provide: {sample.input}</p><button type="button" onClick={()=>setSample(null)} className="btn-outline">Done</button></div>}</Modal>
 </section>;
}
