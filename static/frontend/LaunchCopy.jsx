import React,{useRef,useState} from 'react';
import {invoke,router} from '@forge/bridge';

const originalApprovals = result => result.approved.map(({claimId,revision,approvalId,wording,fallbackFor}) =>
  [claimId,revision,approvalId,wording,fallbackFor]);
const copyText = result => result.approved.map(item => item.wording).join('\n\n');

export default function LaunchCopy(){
  const [workspaceId,setWorkspaceId]=useState('');
  const [result,setResult]=useState(null);
  const [cursor,setCursor]=useState(undefined);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState('');
  const output=useRef(null);

  async function check(page,{copy=false}={}){
    if(busy)return;
    setBusy(true);
    setResult(null);
    setMessage('Checking live Jira evidence…');
    try{
      const response=await invoke('getLaunchReadyCopy',{workspaceId:workspaceId.trim(),cursor:page});
      if(!response?.ok)throw Error(response?.error||'Live evidence could not be checked');
      const fresh=response.data;
      setCursor(page);
      setResult(fresh);
      setMessage('');
      if(copy){
        const same=JSON.stringify(originalApprovals(fresh))===JSON.stringify(originalApprovals(result));
        if(!same){setMessage('The approved copy changed. Review the updated batch before copying.');return;}
        try{await navigator.clipboard.writeText(copyText(fresh));setMessage('Copied the freshly verified wording.');}
        catch{setMessage('Clipboard access is unavailable. Select the verified text and copy it manually.');}
      }
    }catch(error){setMessage(error.message||'Live evidence could not be checked');}
    finally{setBusy(false);}
  }

  return <main className="copy-action">
    <h1>Get launch-ready copy</h1>
    <p>Get exact reviewer-approved wording after a fresh Jira check. Enter the Launch Proof workspace ID linked to this Confluence page.</p>
    <form onSubmit={event=>{event.preventDefault();void check(undefined)}}>
      <label htmlFor="copy-workspace">Launch Proof workspace ID</label>
      <div className="fields"><input id="copy-workspace" value={workspaceId} disabled={busy} maxLength={100} required onChange={event=>{
        setWorkspaceId(event.target.value);setResult(null);setMessage('');
      }}/><button disabled={busy||!workspaceId.trim()}>Check launch copy</button></div>
    </form>
    {result&&<section className="copy-results" aria-label="Launch copy results">
      <p>Release {result.releaseId} · {result.approved.length} ready · {result.withheld.length} withheld in this batch</p>
      <p className="small">Checked {new Date(result.checkedAt).toLocaleString()}. Check again before reuse.</p>
      {result.approved.length>0&&<>
        <label htmlFor="verified-copy">Verified launch copy</label>
        <textarea id="verified-copy" ref={output} rows={5} readOnly value={copyText(result)}/>
        <div className="fields"><button type="button" onClick={()=>void check(cursor,{copy:true})}>Recheck and copy</button><button type="button" onClick={()=>{output.current?.focus();output.current?.select()}}>Select wording</button></div>
        <ul aria-label="Evidence for verified copy">{result.approved.map(item=><li key={item.claimId}>
          <p>{item.wording}</p><p className="small">Revision {item.revision} · Approved {new Date(item.approvedAt).toLocaleString()}</p>
          {item.fallbackFor&&<p><strong>Pre-approved fallback</strong> · Jira moved the evidence for primary revision {item.fallbackFor.revision} out of this release.</p>}
          {item.fallbackFor&&<EvidenceFailures failures={item.fallbackFor.failures}/>}
          {item.issueKeys.map(key=><React.Fragment key={key}><IssueLink issue={key}/> </React.Fragment>)}
        </li>)}</ul>
      </>}
      {!result.approved.length&&<p>No launch-ready copy in this batch.</p>}
      {result.withheld.length>0&&<><h2>Withheld claims</h2><ul>{result.withheld.map(item=><li key={item.claimId}>
        <strong>{item.reason}</strong><p className="small">Claim {item.claimId}</p>
        <EvidenceFailures failures={item.failures}/>
      </li>)}</ul></>}
      <div className="fields">
        {cursor&&<button type="button" onClick={()=>void check(undefined)}>First batch</button>}
        {result.nextCursor&&<button type="button" onClick={()=>void check(result.nextCursor)}>Next batch</button>}
      </div>
    </section>}
    <p role="status">{message}</p>
  </main>;
}

function EvidenceFailures({failures}){
  return failures?.map(failure=><p key={`${failure.issueKey}:${failure.field}`}>
    <IssueLink issue={failure.issueKey}/> · {failure.field==='fixVersion'?'Release':'Status'} expected {failure.expected}, current {Array.isArray(failure.actual)?failure.actual.join(', ')||'None':failure.actual}
  </p>);
}

function IssueLink({issue}){
  if(!/^[A-Z][A-Z0-9_]*-\d+$/i.test(issue))return issue;
  return <button className="copy-evidence-link" type="button" onClick={()=>void router.open(`/browse/${issue}`).catch(()=>{})}>{issue}</button>;
}
