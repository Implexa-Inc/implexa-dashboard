'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import type {RunSummary,RunSummaryCursor,RunSummaryPage} from '@/lib/run-state';

const OLDER_PAGE_LIMIT = 8;
type HistoryCoverage = (id: string) => boolean;

function cursorKey(cursor: RunSummaryCursor) {
  if (typeof cursor.ranAt !== 'string' || typeof cursor.id !== 'string') throw new Error('malformed cursor');
  return `${cursor.ranAt}:${cursor.id}`;
}

/** The same lightweight, owner-scoped history read powers the preview and full list. */
export function useDeliveredRuns(enabled:boolean, revision:number) {
  const [rows,setRows]=useState<RunSummary[]>([]);
  const [cursor,setCursor]=useState<RunSummaryCursor|null>(null);
  const [loading,setLoading]=useState(enabled),[failed,setFailed]=useState(false);
  const [olderStatus,setOlderStatus]=useState<'loading'|'covered_batch'|'end'|null>(null);
  const sequence=useRef(0);
  const inFlight=useRef(false);
  const loadedOlder=useRef(false);
  const failedRequest=useRef<{before:RunSummaryCursor|null;refresh:boolean}>({before:null,refresh:false});
  const load=useCallback(async (before:RunSummaryCursor|null=null,refresh=false,covered?:HistoryCoverage)=>{
    if(before&&inFlight.current)return;
    const request=++sequence.current;
    inFlight.current=true;setLoading(true);setFailed(false);
    setOlderStatus(previous=>before?'loading':!refresh||previous==='loading'?null:previous);
    try {
      const fetched:RunSummary[]=[];
      const seen=new Set(before?[cursorKey(before)]:[]);
      let next=before;
      let found=false;
      // History overlaps review and attention rows. Keep those results in the
      // cache, but keep looking until the click can actually add to the list.
      for(let i=0;i<(covered?OLDER_PAGE_LIMIT:1);i++){
        const query=next?'?'+new URLSearchParams({before:next.ranAt,id:next.id}).toString():'';
        const response=await fetch('/api/runs/summary'+query,{cache:'no-store'});
        if(!response.ok)throw new Error('unavailable');
        const page:RunSummaryPage=await response.json();
        if(!Array.isArray(page.rows))throw new Error('malformed');
        if(request!==sequence.current)return;
        fetched.push(...page.rows);
        next=page.nextCursor??null;
        if(next){
          const key=cursorKey(next);
          if(seen.has(key))throw new Error('repeated history cursor');
          seen.add(key);
        }
        found=!!covered&&page.rows.some(row=>!covered(row.id));
        if(!next||found)break;
      }
      const keepTail=refresh&&loadedOlder.current;
      setRows(previous=>{
        if(!before&&!keepTail)return fetched;
        const refreshedIds=new Set(fetched.map(row=>row.id));
        const merged=before?[...previous,...fetched]:[...fetched,...previous.filter(row=>!refreshedIds.has(row.id))];
        return [...new Map(merged.map(row=>[row.id,row])).values()];
      });
      if(!keepTail)setCursor(next);
      if(!refresh)loadedOlder.current=!!before;
      if(before)setOlderStatus(next?(found?null:'covered_batch'):'end');
    }catch{
      if(request===sequence.current){setOlderStatus(null);setFailed(true);failedRequest.current={before,refresh};}
    }
    finally{if(request===sequence.current){setLoading(false);inFlight.current=false;}}
  },[]);
  useEffect(()=>{
    if(!enabled){setLoading(false);setFailed(false);setOlderStatus(null);return;}
    void load();
    return()=>{sequence.current++;inFlight.current=false;};
  },[enabled,load]);
  const refreshed=useRef(revision);
  useEffect(()=>{
    if(refreshed.current===revision)return;
    refreshed.current=revision;
    if(enabled)void load(null,true);
  },[enabled,load,revision]);
  function readOlder(before:RunSummaryCursor,covered:HistoryCoverage){
    const loaded=new Set(rows.map(row=>row.id));
    return load(before,false,id=>loaded.has(id)||covered(id));
  }
  return {rows,loading,failed,olderStatus,loadMore:cursor?(covered:HistoryCoverage)=>readOlder(cursor,covered):null,
    retry:(covered:HistoryCoverage)=>{
      const {before,refresh}=failedRequest.current;
      return before?readOlder(before,covered):load(null,refresh);
    }};
}
