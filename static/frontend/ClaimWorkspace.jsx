import React,{useEffect,useState} from 'react';
import {invoke} from '@forge/bridge';
const api=async(name,payload={})=>{const r=await invoke(name,payload);if(!r?.ok)throw Error(r?.error||'Request failed');return r.data};
const reqs=(ids,status,release)=>[...new Set(ids.split(',').map(s=>s.trim()).filter(Boolean))].flatMap(id=>[{id:id+'-status',issueId:id,field:'status',expected:status.trim()},{id:id+'-release',issueId:id,field:'fixVersion',expected:release}]);
export default function ClaimWorkspace(){
  const [session,setSession]=useState(null),[w,setW]=useState(null),[workspaceId,setWorkspaceId]=useState('');
  const [name,setName]=useState(''),[pageId,setPageId]=useState(''),[release,setRelease]=useState(''),[reviewer,setReviewer]=useState('');
  const [ids,setIds]=useState([]),[cards,setCards]=useState([]),[cursor,setCursor]=useState(null),[claimId,setClaimId]=useState(''),[claim,setClaim]=useState(null);
  const [wording,setWording]=useState(''),[issues,setIssues]=useState(''),[status,setStatus]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
  useEffect(()=>{api('session').then(setSession).catch(()=>setError('Unable to load authenticated session.'));},[]);
  function clearDraft(){setWording('');setIssues('');setStatus('');}
  function clearProtected(){setClaim(null);setCards([]);setIds([]);setCursor(null);}
  async function run(fn){if(busy)return;setBusy(true);setError('');setMessage('');try{await fn()}catch(e){
    const msg=e.message||'Request failed';
    if(/not accessible|page unavailable|authentication required|evidence unavailable|stale claim version|concurrent update/i.test(msg))clearProtected();
    if(/workspace not accessible|page unavailable|authentication required/i.test(msg)){clearDraft();setClaimId('');setW(null);}
    setError(msg);
  }finally{setBusy(false)}}
  async function list(id,next,selected){
    if(!next)clearProtected();
    const p=await api('listClaimIds',{workspaceId:id,cursor:next});
    const loaded=[];
    for(let i=0;i<p.ids.length;i+=3){
      const batch=await Promise.all(p.ids.slice(i,i+3).map(async claimId=>{try{return await api('getClaim',{workspaceId:id,claimId})}catch{return {id:claimId,unavailable:true}}}));
      loaded.push(...batch);
    }
    setIds(old=>next?[...new Set([...old,...p.ids])]:p.ids);
    setCards(old=>next?[...new Map([...old,...loaded].map(c=>[c.id,c])).values()]:loaded);
    setCursor(p.nextCursor);
    if(selected){const current=loaded.find(c=>c.id===selected);if(current&&!current.unavailable||current?.recoveryAllowed)setClaim(current);else if(!current){try{setClaim(await api('getClaim',{workspaceId:id,claimId:selected}))}catch{setClaim(null)}}}
  }
  async function openWorkspace(id){clearDraft();setW(null);setClaim(null);setClaimId('');setIds([]);setCards([]);setCursor(null);const data=await api('getWorkspace',{workspaceId:id});setW(data);setWorkspaceId(data.id);await list(data.id);}
  async function loadClaim(id,wid=w.id){setClaim(null);setClaimId(id);const data=await api('getClaim',{workspaceId:wid,claimId:id});setClaim(data);setCards(old=>[...old.filter(c=>c.id!==data.id),data]);return data;}
  function createWorkspace(e){e.preventDefault();run(async()=>{const data=await api('createWorkspace',{name,pageId:pageId.trim(),targetReleaseId:release.trim(),reviewerId:reviewer.trim()});setW(data);setWorkspaceId(data.id);setClaim(null);setClaimId('');setIds([]);setCards([]);setCursor(null);setMessage('Workspace saved. Share its ID with your assigned reviewer.');});}
  function save(e){e.preventDefault();run(async()=>{const requirements=reqs(issues,status,w.targetReleaseId);const c=await api('createClaim',{workspaceId:w.id,wording,requirements});setClaimId(c.id);setIds(old=>[...new Set([c.id,...old])]);setWording('');setIssues('');setStatus('');await loadClaim(c.id);setMessage('Claim saved.');});}
  function action(action,extra={}){run(async()=>{const r=await api('claimCommand',{workspaceId:w.id,claimId:claim.id,expectedVersion:claim.version,action,...extra});setClaim(null);setMessage('Saved: '+r.approvalState+' / '+r.verificationState);try{await loadClaim(r.id)}catch(e){clearProtected();setError('Saved, but current evidence cannot be displayed: '+e.message)};});}
  const isAuthor=claim&&claim.authorId===session?.accountId;
  const isReviewer=claim&&w?.reviewerIds.includes(session?.accountId)&&!isAuthor;
  return <section className="card workspace">
    <span className="eyebrow">PERSISTENT CLAIMS • DEVELOPMENT</span><h2>Launch workspace</h2>
    <p>Associate claims with a Confluence page and a Jira release. Only explicitly authorized members can open the workspace.</p>
    <div className="small">Signed in account: {session?.accountId||'Loading…'}</div>
    <form onSubmit={e=>{e.preventDefault();run(()=>openWorkspace(workspaceId.trim()))}}><label htmlFor="workspace-id">Open existing workspace ID</label><div className="fields"><input id="workspace-id" value={workspaceId} onChange={e=>setWorkspaceId(e.target.value)} required/><button disabled={busy}>Open</button></div></form>
    {!w&&<form onSubmit={createWorkspace}>
      <h3>Create workspace</h3>
      <label htmlFor="w-name">Launch name</label><input id="w-name" value={name} onChange={e=>setName(e.target.value)} required maxLength={120}/>
      <label htmlFor="w-page">Confluence page ID</label><input id="w-page" value={pageId} onChange={e=>setPageId(e.target.value)} required placeholder="Numeric page ID"/>
      <label htmlFor="w-release">Target Jira release ID</label><input id="w-release" value={release} onChange={e=>setRelease(e.target.value)} required placeholder="Numeric version ID"/>
      <label htmlFor="w-reviewer">Reviewer account ID (optional)</label><input id="w-reviewer" value={reviewer} onChange={e=>setReviewer(e.target.value)} placeholder="Different Atlassian account"/>
      <p className="small">Reviewer membership is fixed for this build. A separate reviewer is required for approval.</p><button disabled={busy}>Create workspace</button>
    </form>}
    {w&&<>
      <div className="workspace-head"><div><span className="eyebrow">RELEASE WORKSPACE</span><h3>{w.name}</h3><p className="small">Page {w.pageId} · Release {w.targetReleaseId}</p></div><span className="pill neutral">Development</span></div>
      <p className="small">Workspace ID: {w.id}</p>
      <div className="metrics">{[['Loaded claims',cards.length],['Verified & approved',cards.filter(c=>c.approvalState==='APPROVED'&&c.verificationState==='PASS').length],['Needs review',cards.filter(c=>c.approvalState==='NEEDS_REVIEW').length],['Unavailable',cards.filter(c=>c.unavailable).length]].map(([label,n])=><div className="metric" key={label}><span>{label}</span><strong>{n}</strong></div>)}</div>
      <p className="small">Counts cover loaded claims only. Refresh for the latest evidence; automation can update stored approvals between visits.</p>
      <div className="fields"><button type="button" disabled={busy} onClick={()=>run(()=>list(w.id,undefined,claim?.id))}>Refresh claim list</button><button type="button" disabled={busy} onClick={()=>{clearDraft();setW(null);setClaim(null);setIds([]);setCards([]);setClaimId('');setCursor(null)}}>Close workspace</button></div>
      {w.authorIds.includes(session?.accountId)&&<form onSubmit={save}>
        <h3>Register a claim</h3><label htmlFor="wording">Exact marketing wording</label><textarea id="wording" maxLength={2000} required value={wording} onChange={e=>setWording(e.target.value)}/>
        <label htmlFor="evidence-ids">Jira issue IDs (comma separated, up to five)</label><input id="evidence-ids" required value={issues} onChange={e=>setIssues(e.target.value)} placeholder="Use the evidence reader above"/>
        <label htmlFor="expected-status">Required Jira status ID</label><input id="expected-status" required value={status} onChange={e=>setStatus(e.target.value)}/>
        <p className="small">Every issue must satisfy the chosen status and the workspace release ID. This form uses one common status ID for all linked issues.</p><button disabled={busy}>Save claim</button>
      </form>}
      <h3>Saved claims</h3>{ids.length===0&&<p>No claims returned. Newly saved claims may need a moment to appear in the list.</p>}
      <div className="claim-list">{ids.map(id=>{const c=cards.find(x=>x.id===id);return <button className="claim-tile" key={id} type="button" disabled={busy} onClick={()=>run(()=>loadClaim(id))}><span className="tile-title">{c?.wording||'Claim details unavailable'}</span><span className="tile-meta"><span className={'pill '+(c?.approvalState==='APPROVED'?'pass':c?.approvalState==='NEEDS_REVIEW'?'fail':'neutral')}>{c?.approvalState?.replaceAll('_',' ')||'UNKNOWN'}</span><span>{c?.verificationState||'Evidence unavailable'}</span></span></button>})}</div>
      {cursor&&<button disabled={busy} onClick={()=>run(()=>list(w.id,cursor))}>More claims</button>}
      <form onSubmit={e=>{e.preventDefault();run(()=>loadClaim(claimId.trim()))}}><label htmlFor="claim-id">Open claim by ID</label><div className="fields"><input id="claim-id" value={claimId} onChange={e=>setClaimId(e.target.value)} required/><button disabled={busy}>Open claim</button></div></form>
      {claim?.unavailable&&<article className="notice bad"><h3>Evidence unavailable</h3><p>Previous claim wording and evidence are hidden because access is unavailable.</p>{claim.recoveryAllowed&&<Revision key={claim.id+':'+claim.version} claim={{...claim,wording:'',requirements:[]}} release={w.targetReleaseId} busy={busy} onSave={extra=>action('REVISE',extra)}/>}</article>}
      {claim&&!claim.unavailable&&<article className="notice"><h3>{claim.wording}</h3><div className="tile-meta"><span className={'pill '+(claim.approvalState==='APPROVED'?'pass':claim.approvalState==='NEEDS_REVIEW'?'fail':'neutral')}>{claim.approvalState.replaceAll('_',' ')}</span><span className={'pill '+(claim.verificationState==='PASS'?'pass':claim.verificationState==='FAIL'?'fail':'neutral')}>Evidence {claim.verificationState}</span></div><p className="small">Revision {claim.revisionNumber} · stored state {claim.storedApprovalState}</p>
        {claim.verification?.results.map(r=><div key={r.requirementId} className="evidence-row"><strong>{r.issueId}</strong> {r.requirementId.endsWith('-status')?'Status':'Release'}: expected {r.expected}; current {Array.isArray(r.actual)?r.actual.join(', '):String(r.actual??'Unavailable')} — {r.state}</div>)}
        <div className="fields">
          {(isAuthor||isReviewer)&&claim.storedApprovalState!=='ARCHIVED'&&<button disabled={busy} onClick={()=>action('RECHECK')}>Recheck</button>}
          {isAuthor&&['DRAFT','NEEDS_REVIEW','REJECTED'].includes(claim.storedApprovalState)&&<button disabled={busy||claim.verificationState!=='PASS'} onClick={()=>action('SUBMIT')}>Submit for review</button>}
          {isReviewer&&claim.storedApprovalState==='PENDING_REVIEW'&&<><button disabled={busy||claim.verificationState!=='PASS'} onClick={()=>action('APPROVE')}>Approve</button><button disabled={busy} onClick={()=>action('REJECT')}>Reject</button></>}
        </div>
        {isAuthor&&claim.storedApprovalState!=='ARCHIVED'&&<Revision key={claim.id+':'+claim.version} claim={claim} release={w.targetReleaseId} busy={busy} onSave={extra=>action('REVISE',extra)}/>}
        <details><summary>Approval history</summary><ol className="timeline">{claim.audit?.map(a=><li key={a.version}><strong>{a.action.replaceAll('_',' ')}</strong><span>{a.before&&a.after?a.before+' → '+a.after:'Created'} · {a.actorId===null?'Automatic monitor':a.actorId===session?.accountId?'You':'Authorized member'}</span><time dateTime={a.at}>{new Date(a.at).toLocaleString()}</time></li>)}</ol></details>
      </article>}
    </>}
    <div role="status" aria-live="polite">{busy&&<p>Working…</p>}{message&&<p className="notice good">{message}</p>}{error&&<p className="notice bad">{error}</p>}</div>
  </section>;
}
function Revision({claim,release,busy,onSave}){
 const [wording,setWording]=useState(claim.wording),[ids,setIds]=useState([...new Set(claim.requirements.map(r=>r.issueId))].join(', ')),[status,setStatus]=useState(claim.requirements.find(r=>r.field==='status')?.expected||'');
 return <details><summary>Revise claim</summary><form onSubmit={e=>{e.preventDefault();onSave({wording,requirements:reqs(ids,status,release)})}}><label>Revised wording<textarea value={wording} onChange={e=>setWording(e.target.value)} required maxLength={2000}/></label><label>Supporting issue IDs<input value={ids} onChange={e=>setIds(e.target.value)} required/></label><label>Required status ID<input value={status} onChange={e=>setStatus(e.target.value)} required/></label><button disabled={busy}>Save new revision</button></form></details>;
}
