import React,{useState,useEffect,useRef} from 'react';
import {invoke} from '@forge/bridge';
export default function CloudValidation(){
 const [enabled,setEnabled]=useState(false),[busy,setBusy]=useState(false),[report,setReport]=useState(null);
 const running=useRef(false);
 useEffect(()=>{let active=true;invoke('validationStatus').then(r=>{if(active)setEnabled(r?.enabled===true)}).catch(()=>{});return()=>{active=false};},[]);
 if(!enabled)return null;
 async function run(){
   if(running.current)return;running.current=true;setBusy(true);setReport(null);
   try{setReport(await invoke('runCloudValidation'));}catch{setReport({ok:false,error:'Invocation failed. Inspect development Forge logs.'});}
   finally{running.current=false;setBusy(false)}
 }
 return <section className="card workspace"><span className="eyebrow">DEVELOPMENT ONLY</span><h2>Live cloud validation</h2><p>Runs one fixed, small storage and concurrency probe using synthetic data. Does not edit Jira or Confluence. Checks cleanup before reporting success.</p><button type="button" disabled={busy} onClick={run}>{busy?'Running cloud checks…':'Run cloud checks'}</button><div role="status" aria-live="polite">{report&&<><h3>{report.ok?'PASS':'FAIL or incomplete'}</h3><pre style={{whiteSpace:'pre-wrap',overflowWrap:'anywhere'}}>{JSON.stringify(report,null,2)}</pre></>}</div></section>;
}
