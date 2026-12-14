'use client';

import {useState} from 'react';
import type {MarketplaceAgentKind} from '@/lib/agent-discovery';

export function MarketplaceAgentLabel({kind}:{kind?:MarketplaceAgentKind}) {
 if(kind!=='harness'&&kind!=='specialist')return null;
 return <p className="marketplace-agent-kind">
  <svg aria-hidden="true" width="15" height="15"><use href={`/brand/tukido-icons.svg#${kind}`}/></svg>
  {kind==='harness'?'Agent Harness':'Specialist Agent'}
 </p>;
}

export function listingCoverTheme(category:string,name:string) {
 const subject=`${category} ${name}`.toLowerCase();
 if (/\b(map|maps|location|geograph\w*)\b/.test(subject)) return 'map';
 if (/\b(blender|3d|modeling|modelling)\b/.test(subject)) return 'objects';
 if (/\b(paper|cutout|collage|illustration|design)\b/.test(subject)) return 'paper';
 if (/\b(video|motion|animation|film)\b/.test(subject)) return 'motion';
 if (/\b(research|data|analytics)\b/.test(subject)) return 'research';
 return 'studio';
}

export default function AgentListingCover({category,name,src,onPreview}:{
 category:string;name:string;src?:string;onPreview?:()=>void;
}) {
 const [failed,setFailed]=useState<string|null>(null);
 const showPreview=onPreview&&!!src&&failed!==src;
 const content=<span className="marketplace-card-art-media">
  <span className="agent-listing-illustration" data-cover-theme={listingCoverTheme(category,name)} aria-hidden="true"><i/><i/><i/></span>
  {src&&failed!==src&&<img key={src} src={src} alt="" loading="lazy" decoding="async" onError={()=>setFailed(src)}/>}
  {showPreview&&<span className="agent-listing-cover-preview" aria-hidden="true"><svg width="14" height="14"><use href="/brand/tukido-icons.svg#play"/></svg> Preview</span>}
 </span>;
 return showPreview?<button type="button" className="marketplace-card-art" aria-label={`Preview ${name} example`} onClick={onPreview}>{content}</button>
  : <div className="marketplace-card-art">{content}</div>;
}
