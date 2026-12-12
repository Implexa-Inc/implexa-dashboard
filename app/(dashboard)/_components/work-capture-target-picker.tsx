'use client';

import {useEffect, useState} from 'react';

type Target = {runId:string; label:string; deliveredAt:string};

export default function WorkCaptureTargetPicker({value,onChange}: {value:string; onChange:(value:string)=>void}) {
  const [targets,setTargets] = useState<Target[] | null>(null);
  const [failed,setFailed] = useState(false);
  const [revision,setRevision] = useState(0);
  useEffect(()=>{
    const request = new AbortController();
    setTargets(null); setFailed(false);
    fetch('/api/runs/capture-targets',{cache:'no-store',signal:AbortSignal.any([request.signal,AbortSignal.timeout(10000)])})
      .then(async response=>response.ok ? response.json() : null)
      .then(result=>{
        if (request.signal.aborted) return;
        if (result?.ok !== true || !Array.isArray(result.targets)) {setFailed(true); return;}
        setTargets(result.targets);
      }).catch(()=>{if(!request.signal.aborted)setFailed(true);});
    return ()=>request.abort();
  },[revision]);
  return <div className="mt-2 space-y-2">
    {targets?.length ? <select aria-label="Choose what to capture" value={targets.some(target=>target.runId===value)?value:''}
      onChange={event=>onChange(event.target.value)} className="w-full rounded-md border border-ink-700 bg-ink-900 px-3 py-2 text-ui text-ink-100">
      <option value="">Choose what to capture</option>
      {targets.map(target=><option key={target.runId} value={target.runId}>
        {target.label} · {new Date(target.deliveredAt).toLocaleString()}
      </option>)}
    </select> : <p role={failed?'alert':'status'} className="text-secondary text-ink-400">
      {failed ? 'Work deliveries couldn’t be checked.' : targets
        ? 'There are no verified deliveries to choose yet. Deliver a result in Work, then check again.' : 'Checking Work deliveries…'}
    </p>}
    {failed || targets?.length===0 ? <button type="button" className="btn-outline" onClick={()=>setRevision(previous=>previous+1)}>Check again</button> : null}
  </div>;
}
