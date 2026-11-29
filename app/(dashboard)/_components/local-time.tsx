'use client';
import {useEffect,useState} from 'react';

/** Compact relative time; a short date for older work. Stable UTC first paint avoids hydration drift. */
export default function LocalTime({iso,mode}:{iso:string;mode?:'waiting'|'started'|'delivered'}) {
 const [local,setLocal]=useState<string|null>(null);
 const valid=Number.isFinite(Date.parse(iso));
 useEffect(()=>{
  if(!valid)return;
  const update=()=>{
   const minutes=Math.max(0,Math.floor((Date.now()-Date.parse(iso))/60_000));
   const date=new Date(iso),now=new Date();
   if(mode==='delivered'){
    const yesterday=new Date(now);yesterday.setDate(now.getDate()-1);
    setLocal(date.toDateString()===now.toDateString()?`Today ${date.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'})}`
      :date.toDateString()===yesterday.toDateString()?'Yesterday':date.toLocaleDateString(undefined,{month:'short',day:'numeric'}));
    return;
   }
   const relative=minutes<1?'just now':minutes<60?`${minutes} min ago`:minutes<1440?`${Math.floor(minutes/60)} h ago`:minutes<4320?`${Math.floor(minutes/1440)} d ago`:date.toLocaleDateString('en-US',{month:'short',day:'numeric'});
   setLocal(mode==='started'?`Started ${relative}`:mode==='waiting'?(minutes<1?'Waiting now':minutes<60?`Waiting ${minutes} min`:minutes<1440?`Waiting ${Math.floor(minutes/60)} hr`:`Waiting ${Math.floor(minutes/1440)} d`):relative);
  };
  update();const timer=window.setInterval(update,60_000);return()=>clearInterval(timer);
 },[iso,valid,mode]);
 if(!valid)return <span>Time unavailable</span>;
 const initial=new Date(iso).toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
 return <time dateTime={iso} title={new Date(iso).toISOString()}>{local??initial}</time>;
}
