'use client';
import {useCallback,useEffect,useRef,useState} from 'react';
import type {RunSummary,RunSummaryCursor,RunSummaryPage} from '@/lib/run-state';

/** The same lightweight, owner-scoped history read powers the preview and full list. */
export function useDeliveredRuns(enabled:boolean, revision:number) {
  const [rows,setRows]=useState<RunSummary[]>([]);
  const [cursor,setCursor]=useState<RunSummaryCursor|null>(null);
  const [loading,setLoading]=useState(enabled),[failed,setFailed]=useState(false);
  const sequence=useRef(0);
  const inFlight=useRef(false);
  const loadedOlder=useRef(false);
  const failedRequest=useRef<{before:RunSummaryCursor|null;refresh:boolean}>({before:null,refresh:false});
  const load=useCallback(async (before:RunSummaryCursor|null=null,refresh=false)=>{
    if(before&&inFlight.current)return;
    const request=++sequence.current;
    inFlight.current=true;setLoading(true);setFailed(false);
    try {
      const query=before?'?'+new URLSearchParams({before:before.ranAt,id:before.id}).toString():'';
      const response=await fetch('/api/runs/summary'+query,{cache:'no-store'});
      if(!response.ok)throw new Error('unavailable');
      const page:RunSummaryPage=await response.json();
      if(!Array.isArray(page.rows))throw new Error('malformed');
      if(request!==sequence.current)return;
      const keepTail=refresh&&loadedOlder.current;
      setRows(previous=>{
        if(!before&&!keepTail)return page.rows;
        const refreshedIds=new Set(page.rows.map(row=>row.id));
        const merged=before?[...previous,...page.rows]:[...page.rows,...previous.filter(row=>!refreshedIds.has(row.id))];
        return [...new Map(merged.map(row=>[row.id,row])).values()];
      });
      if(!keepTail)setCursor(page.nextCursor??null);
      if(!refresh)loadedOlder.current=!!before;
    }catch{
      if(request===sequence.current){setFailed(true);failedRequest.current={before,refresh};}
    }
    finally{if(request===sequence.current){setLoading(false);inFlight.current=false;}}
  },[]);
  useEffect(()=>{
    if(!enabled){setLoading(false);setFailed(false);return;}
    void load();
    return()=>{sequence.current++;inFlight.current=false;};
  },[enabled,load]);
  const refreshed=useRef(revision);
  useEffect(()=>{
    if(refreshed.current===revision)return;
    refreshed.current=revision;
    if(enabled)void load(null,true);
  },[enabled,load,revision]);
  return {rows,loading,failed,loadMore:cursor?()=>load(cursor):null,
    retry:()=>load(failedRequest.current.before,failedRequest.current.refresh)};
}
