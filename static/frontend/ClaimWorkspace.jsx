import React,{useEffect,useState} from 'react';
import {invoke} from '@forge/bridge';
import ClaimRovoCheck from './ClaimRovoCheck.jsx';
import ShareClaimLink from './ShareClaimLink.jsx';
import LiveDemo from './LiveDemo.jsx';
import { FallbackEmailSummary, FallbackEmailInput, validFallbackEmail } from './inbox/FallbackEmail.jsx';
const api=async(name,payload={})=>{const r=await invoke(name,payload);if(!r?.ok)throw Error(r?.error||'Request failed');return r.data};
const reqs=(ids,status,release)=>[...new Set(ids.split(',').map(s=>s.trim()).filter(Boolean))].flatMap(id=>[{id:id+'-status',issueId:id,field:'status',expected:status.trim()},{id:id+'-release',issueId:id,field:'fixVersion',expected:release}]);
function readPageId(value,siteUrl){
  const input=value.trim();
  if(/^\d+$/.test(input))return input;
  try{
    const url=new URL(input);
    if(url.protocol==='https:'&&url.origin===new URL(siteUrl).origin){
      return url.pathname.match(/^\/wiki\/(?:spaces\/[^/]+\/)?pages\/(\d+)(?:\/|$)/)?.[1]||'';
    }
  }catch{return '';}
  return '';
}
export default function ClaimWorkspace({evidence,siteUrl,initialClaim}){
  const [session,setSession]=useState(null),[w,setW]=useState(null),[workspaceId,setWorkspaceId]=useState('');
  const [name,setName]=useState(''),[pageId,setPageId]=useState(''),[release,setRelease]=useState(''),[reviewer,setReviewer]=useState('');
  const [ids,setIds]=useState([]),[cards,setCards]=useState([]),[cursor,setCursor]=useState(null),[claimId,setClaimId]=useState(''),[claim,setClaim]=useState(null);
  const [wording,setWording]=useState(''),[issues,setIssues]=useState(''),[status,setStatus]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
  const [mine,setMine]=useState([]),[demo,setDemo]=useState(false);
  useEffect(()=>{api('session').then(setSession).catch(()=>setError('Unable to load authenticated session.'));},[]);
  useEffect(()=>{if(!initialClaim)api('myWorkspaces').then(list=>setMine(Array.isArray(list)?list:[])).catch(()=>setMine([]));},[initialClaim]);
  useEffect(()=>{
    if (!initialClaim) return;
    run(async()=>{
      const {workspaceId,claimId}=initialClaim;
      const data=await api('getWorkspace',{workspaceId});
      const selected=await api('getClaim',{workspaceId,claimId});
      setW(data);setWorkspaceId(data.id);setClaimId(claimId);setClaim(selected);
      setIds([claimId]);setCards([selected]);
    });
  },[initialClaim]);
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
    return loaded;
  }
  async function openWorkspace(id){setDemo(false);clearDraft();setW(null);setClaim(null);setClaimId('');setIds([]);setCards([]);setCursor(null);const data=await api('getWorkspace',{workspaceId:id});setW(data);setWorkspaceId(data.id);return list(data.id);}
  // Open the most recent workspace at its primary claim (the one with a fallback), else the first approved one.
  function openDemo(id){run(async()=>{const loaded=await openWorkspace(id);setDemo(true);const pick=loaded.find(c=>c.fallbackClaimId)||loaded.find(c=>c.approvalState==='APPROVED')||loaded[0];if(pick&&!pick.unavailable)await loadClaim(pick.id,id);});}
  async function loadClaim(id,wid=w.id){setClaim(null);setClaimId(id);const data=await api('getClaim',{workspaceId:wid,claimId:id});setClaim(data);setCards(old=>[...old.filter(c=>c.id!==data.id),data]);return data;}
  function createWorkspace(e){e.preventDefault();run(async()=>{const linkedPageId=readPageId(pageId,siteUrl);if(!linkedPageId)throw Error('Enter a numeric page ID or a published Confluence page URL from this site.');const data=await api('createWorkspace',{name,pageId:linkedPageId,targetReleaseId:release.trim(),reviewerId:reviewer.trim()});setW(data);setWorkspaceId(data.id);setClaim(null);setClaimId('');setIds([]);setCards([]);setCursor(null);setMessage('Workspace saved. Share its ID with your assigned reviewer.');});}
  function addEvidence(){
    setIssues(value=>[...new Set([...value.split(',').map(id=>id.trim()).filter(Boolean),evidence.id])].join(', '));
    setStatus(value=>value.trim()?value:evidence.statusId);
  }
  function save(e){e.preventDefault();run(async()=>{const requirements=reqs(issues,status,w.targetReleaseId);const c=await api('createClaim',{workspaceId:w.id,wording,requirements});setClaimId(c.id);setIds(old=>[...new Set([c.id,...old])]);setWording('');setIssues('');setStatus('');await loadClaim(c.id);setMessage('Claim saved.');});}
  function saveFallback({wording,requirements,fallbackEmail}){
    run(async()=>{
      const fallback=await api('createClaim',{workspaceId:w.id,wording,requirements,fallbackEmail,
        fallbackFor:{claimId:claim.id,revision:claim.revisionNumber}});
      setIds(old=>[...new Set([...old,fallback.id])]);
      await loadClaim(fallback.id);
      setMessage('Fallback draft saved. Submit it for independent approval.');
    });
  }
  function action(action,extra={}){run(async()=>{const r=await api('claimCommand',{workspaceId:w.id,claimId:claim.id,expectedVersion:claim.version,action,...extra});setClaim(null);setMessage('Saved: '+r.approvalState+' / '+r.verificationState);try{await loadClaim(r.id)}catch(e){clearProtected();setError('Saved, but current evidence cannot be displayed: '+e.message)};});}
  const isAuthor=claim&&claim.authorId===session?.accountId;
  const isReviewer=claim&&w?.reviewerIds.includes(session?.accountId)&&!isAuthor;
  return <section className="card workspace" aria-busy={busy}>
    <span className="eyebrow">TEAM SETUP · OPTIONAL FOR JUDGES</span><h2>Launch workspace</h2>
    <p>Associate claims with a Confluence page and a Jira release. Only explicitly authorized members can open the workspace.</p>
    {!initialClaim&&!w&&<p className="next-step">Judging? The sample above needs no setup. Your own workspace needs a Confluence page, a Jira release and a second Atlassian account to approve.</p>}
    {!initialClaim&&!w&&mine.length>0&&<div className="live-demo-entry"><div><b>Live demo</b><p className="small">Opens {mine[0].name} at its main claim, with the Rovo check and email checks in one place.</p></div><button type="button" disabled={busy} onClick={()=>openDemo(mine[0].id)}>Open live demo</button></div>}
    {!initialClaim&&!w&&mine.length>0&&<div className="my-workspaces"><h3>Your workspaces</h3><div className="claim-list">{mine.map(m=><button className="claim-tile" key={m.id} type="button" disabled={busy} onClick={()=>run(()=>openWorkspace(m.id))}><span className="tile-title">{m.name}</span><span className="small">{m.role==='reviewer'?'You review':'You author'}</span></button>)}</div></div>}
    {!initialClaim&&(!mine.length||w)&&<form onSubmit={e=>{e.preventDefault();run(()=>openWorkspace(workspaceId.trim()))}}><label htmlFor="workspace-id">Open existing workspace ID</label><div className="fields"><input id="workspace-id" value={workspaceId} onChange={e=>setWorkspaceId(e.target.value)} required/><button disabled={busy}>Open</button></div></form>}
    {!initialClaim&&!w&&mine.length>0&&<details><summary>Open another workspace by ID</summary><form onSubmit={e=>{e.preventDefault();run(()=>openWorkspace(workspaceId.trim()))}}><label htmlFor="workspace-id-other">Workspace ID</label><div className="fields"><input id="workspace-id-other" value={workspaceId} onChange={e=>setWorkspaceId(e.target.value)} required/><button disabled={busy}>Open</button></div></form></details>}
    {!initialClaim&&!w&&<form onSubmit={createWorkspace}>
      <h3>Create workspace</h3>
      <label htmlFor="w-name">Launch name</label><input id="w-name" value={name} onChange={e=>setName(e.target.value)} required maxLength={120}/>
      <label htmlFor="w-page">Confluence page ID or URL</label><input id="w-page" value={pageId} onChange={e=>setPageId(e.target.value)} required placeholder="Published page URL or numeric ID"/><p className="small help">Paste the page URL from your browser address bar.</p>
      <label htmlFor="w-release">Target Jira release ID</label><input id="w-release" value={release} onChange={e=>setRelease(e.target.value)} required placeholder="Numeric version ID"/><p className="small help">Easiest: read a Jira issue above, then click Use release. Or copy the number at the end of the release page URL (…/versions/10100).</p>
      {evidence?.fixVersions.length>0&&<div className="fields">{evidence.fixVersions.map(version=><button key={version.id} type="button" disabled={busy} onClick={()=>setRelease(version.id)}>Use release {version.name}</button>)}</div>}
      <label htmlFor="w-reviewer">Reviewer account ID (optional)</label><input id="w-reviewer" value={reviewer} onChange={e=>setReviewer(e.target.value)} placeholder="Different Atlassian account"/><p className="small help">The person who will approve claims. Copy the ID at the end of their Atlassian profile URL (…/people/ID). Without one, no claim can be approved.</p>
      <p className="small">Reviewer membership is fixed for this build. A separate reviewer is required for approval.</p><button disabled={busy}>Create workspace</button>
    </form>}
    {w&&<>
      <div className="workspace-head"><span className="eyebrow">RELEASE WORKSPACE</span><h3>{w.name}</h3><p className="small">Page {w.pageId} · Release {w.targetReleaseId}</p></div>
      <NextStep claim={claim} isAuthor={isAuthor} isReviewer={isReviewer}/>
      {demo&&claim&&!claim.unavailable&&<LiveDemo workspace={w} claimId={claim.fallbackFor?.claimId ?? claim.id}/>}
      <div className="metrics">{[['Loaded claims',cards.length],['Verified & approved',cards.filter(c=>c.approvalState==='APPROVED'&&c.verificationState==='PASS').length],['Needs review',cards.filter(c=>c.approvalState==='NEEDS_REVIEW').length],['Unavailable',cards.filter(c=>c.unavailable).length]].map(([label,n])=><div className="metric" key={label}><span>{label}</span><strong>{n}</strong></div>)}</div>
      <p className="small">Counts cover loaded claims only. Refresh for the latest evidence; automation can update stored approvals between visits.</p>
      <div className="fields"><button type="button" disabled={busy} onClick={()=>run(()=>list(w.id,undefined,claim?.id))}>Refresh claim list</button><button type="button" disabled={busy} onClick={()=>{clearDraft();setW(null);setClaim(null);setIds([]);setCards([]);setClaimId('');setCursor(null);setDemo(false)}}>Close workspace</button></div>
      {w.authorIds.includes(session?.accountId)&&<form onSubmit={save}>
        <h3>Register a claim</h3><label htmlFor="wording">Exact marketing wording</label><textarea id="wording" maxLength={2000} required value={wording} onChange={e=>setWording(e.target.value)}/>
        <label htmlFor="evidence-ids">Jira issue IDs (comma separated, up to five)</label><input id="evidence-ids" required value={issues} onChange={e=>setIssues(e.target.value)} placeholder="Use the evidence reader above"/><p className="small help">Numeric IDs, not keys like KAN-1. Read the issue above, then click Use KAN-1 as evidence to fill this.</p>
        <label htmlFor="expected-status">Required Jira status ID</label><input id="expected-status" required value={status} onChange={e=>setStatus(e.target.value)}/><p className="small help">Filled by Use … as evidence: the Jira status the issue must stay in, such as Done.</p>
        {evidence&&<button type="button" disabled={busy} onClick={addEvidence}>Use {evidence.key} as evidence</button>}
        <p className="small">Every issue must satisfy the chosen status and the workspace release ID. This form uses one common status ID for all linked issues.</p><button disabled={busy}>Save claim</button>
      </form>}
      <h3>Saved claims</h3>{ids.length===0&&<p>No claims returned. Newly saved claims may need a moment to appear in the list.</p>}
      <div className="claim-list">{ids.map(id=>{const c=cards.find(x=>x.id===id);return <button className="claim-tile" key={id} type="button" disabled={busy} onClick={()=>run(()=>loadClaim(id))}><span className="tile-title">{c?.wording||'Claim details unavailable'}</span><span className="tile-meta"><span className={'pill '+(c?.approvalState==='APPROVED'?'pass':c?.approvalState==='NEEDS_REVIEW'?'fail':'neutral')}>{c?.approvalState?.replaceAll('_',' ')||'UNKNOWN'}</span><span>{c?.verificationState||'Evidence unavailable'}</span></span></button>})}</div>
      {cursor&&<button disabled={busy} onClick={()=>run(()=>list(w.id,cursor))}>More claims</button>}
      {!initialClaim&&<details><summary>Open claim by ID</summary><form onSubmit={e=>{e.preventDefault();run(()=>loadClaim(claimId.trim()))}}><label htmlFor="claim-id">Open claim by ID</label><div className="fields"><input id="claim-id" value={claimId} onChange={e=>setClaimId(e.target.value)} required/><button disabled={busy}>Open claim</button></div></form></details>}
      {claim?.unavailable&&<article className="notice bad"><h3>Evidence unavailable</h3><p>Previous claim wording and evidence are hidden because access is unavailable.</p>{claim.recoveryAllowed&&<Revision key={claim.id+':'+claim.version} claim={{...claim,wording:'',requirements:[]}} release={w.targetReleaseId} busy={busy} onSave={extra=>action('REVISE',extra)}/>}</article>}
      {claim&&!claim.unavailable&&<article className="notice"><h3>{claim.wording}</h3><div className="tile-meta"><span className={'pill '+(claim.approvalState==='APPROVED'?'pass':claim.approvalState==='NEEDS_REVIEW'?'fail':'neutral')}>{claim.approvalState.replaceAll('_',' ')}</span><span className={'pill '+(claim.verificationState==='PASS'?'pass':claim.verificationState==='FAIL'?'fail':'neutral')}>Evidence {claim.verificationState}</span></div><p className="small">Revision {claim.revisionNumber} · stored state {claim.storedApprovalState}</p>
        {claim.verification?.results.map(r=><div key={r.requirementId} className="evidence-row"><strong>{claim.issueKeys?.[r.issueId] ?? 'Jira issue'}</strong> {r.requirementId.endsWith('-status')?'Status':'Release'}: expected {r.expected}; current {Array.isArray(r.actual)?r.actual.join(', '):String(r.actual??'Unavailable')} — {r.state}</div>)}
        {claim.fallbackFor&&<p className="small">Fallback for primary revision {claim.fallbackFor.revision}. Eligible after a confirmed Jira release change.</p>}
        <FallbackEmailSummary value={claim.fallbackEmail}/>
        {claim.fallbackContext?.unavailable&&<p className="notice bad">The primary revision is unavailable for review.</p>}
        {claim.fallbackContext&&!claim.fallbackContext.unavailable&&
          <RevisionComparison before={claim.fallbackContext} after={claim} beforeLabel="Primary" afterLabel="Fallback"/>}
        <div className="fields actions">
          {claim.storedApprovalState==='PENDING_REVIEW'&&<ShareClaimLink key={claim.id} workspaceId={w.id} claimId={claim.id}/>}
          {(isAuthor||isReviewer)&&claim.storedApprovalState!=='ARCHIVED'&&<button disabled={busy} className="secondary" onClick={()=>action('RECHECK')}>Recheck</button>}
          {isAuthor&&['DRAFT','NEEDS_REVIEW','REJECTED'].includes(claim.storedApprovalState)&&<button disabled={busy||claim.verificationState!=='PASS'||claim.fallbackContext?.unavailable} onClick={()=>action('SUBMIT')}>Submit for review</button>}
          {isReviewer&&claim.storedApprovalState==='PENDING_REVIEW'&&<><button disabled={busy||claim.verificationState!=='PASS'||claim.fallbackContext?.unavailable} onClick={()=>action('APPROVE', {reviewedFallbackEmail: Boolean(claim.fallbackEmail)})}>{claim.fallbackEmail?'Approve claim and email':'Approve'}</button><button disabled={busy} onClick={()=>action('REJECT')}>Reject</button></>}
          {claim.fallbackClaimId&&<button type="button" className="secondary" disabled={busy} onClick={()=>run(()=>loadClaim(claim.fallbackClaimId))}>Open fallback copy</button>}
        </div>
        {isAuthor&&claim.canCreateFallback&&<FallbackDraft key={'fallback:'+claim.id+':'+claim.revisionNumber}
          claim={claim} busy={busy} onSave={saveFallback}/>}
        {claim.previousApproval?.unavailable&&<p className="small">The previous approved revision is unavailable with your current Jira access.</p>}
        {claim.previousApproval&&!claim.previousApproval.unavailable&&<RevisionComparison before={claim.previousApproval} after={claim} afterLabel={`Revision ${claim.revisionNumber}`}/>}
        {isAuthor&&claim.storedApprovalState!=='ARCHIVED'&&<Revision key={claim.id+':'+claim.version} claim={claim} release={w.targetReleaseId} busy={busy} onSave={extra=>action('REVISE',extra)}/>}
        <div className="more-row"><details className="rovo-menu"><summary>Ask Rovo and rehearse slips</summary><div className="fields"><ClaimRovoCheck key={claim.id} workspaceId={w.id} claimId={claim.fallbackFor?.claimId ?? claim.id} siteUrl={siteUrl} disabled={busy}/></div></details>{claim.storedApprovalState!=='PENDING_REVIEW'&&<details><summary>Share with reviewer</summary><ShareClaimLink key={claim.id} workspaceId={w.id} claimId={claim.id}/></details>}</div>
        <details><summary>Approval history</summary><ol className="timeline">{claim.audit?.map(a=><li key={a.version}><strong>{a.action.replaceAll('_',' ')}</strong><span>{a.before&&a.after?a.before+' → '+a.after:'Created'} · {a.actorId===null?'Automatic monitor':a.actorId===session?.accountId?'You':'Authorized member'}</span><time dateTime={a.at}>{new Date(a.at).toLocaleString()}</time></li>)}</ol></details>
      </article>}
    </>}
    <details className="small muted details-line"><summary>Details</summary>Signed in account: {session?.accountId||'Loading…'}{w&&<> · Workspace ID: {w.id}</>}</details>
    <div role="status" aria-live="polite">{busy&&<p>Working…</p>}{message&&<p className="notice good">{message}</p>}{error&&<p className="notice bad">{error}</p>}</div>
  </section>;
}

function FallbackDraft({claim,busy,onSave}){
  const [wording,setWording]=useState('');
  const [retained,setRetained]=useState([]);
  const [fallbackEmail,setFallbackEmail]=useState(undefined);
  const issues=[...new Set(claim.requirements.map(item=>item.issueId))];
  const requirements=claim.requirements.filter(item=>retained.includes(item.issueId));
  const canSave=wording.trim() && retained.length>0 && retained.length<issues.length && validFallbackEmail(fallbackEmail, wording);
  return <details>
    <summary>Prepare fallback copy</summary>
    <form onSubmit={event=>{event.preventDefault();if(canSave&&!busy)onSave({wording,requirements,fallbackEmail});}}>
      <p>Write a narrower claim and keep the Jira issues that support it. A reviewer approves the fallback separately.</p>
      <label htmlFor="fallback-wording">Exact fallback wording</label>
      <textarea id="fallback-wording" value={wording} maxLength={2000} required onChange={event=>setWording(event.target.value)}/>
      <fieldset>
        <legend>Jira evidence to keep</legend>
        {issues.map(id=><label className="fallback-option" key={id}>
          <input type="checkbox" checked={retained.includes(id)} onChange={event=>{
            setRetained(event.target.checked?[...retained,id]:retained.filter(item=>item!==id));
          }}/>
          {claim.issueKeys?.[id] || `Jira issue ${id}`}
        </label>)}
      </fieldset>
      <FallbackEmailInput value={fallbackEmail} onChange={setFallbackEmail} wording={wording} busy={busy}/>
      <button disabled={busy||!canSave}>Save fallback draft</button>
    </form>
  </details>;
}

function Revision({claim,release,busy,onSave}){
 const [wording,setWording]=useState(claim.wording),[ids,setIds]=useState([...new Set(claim.requirements.map(r=>r.issueId))].join(', ')),[status,setStatus]=useState(claim.requirements.find(r=>r.field==='status')?.expected||'');
 const requirements=reqs(ids,status,release);
 const [fallbackEmail,setFallbackEmail]=useState(claim.fallbackEmail);
 return <details><summary>Revise claim</summary><form onSubmit={e=>{e.preventDefault();if(validFallbackEmail(fallbackEmail, wording))onSave({wording,requirements,fallbackEmail})}}><label>Revised wording<textarea value={wording} onChange={e=>setWording(e.target.value)} required maxLength={2000}/></label><label>Supporting issue IDs<input value={ids} onChange={e=>setIds(e.target.value)} required/></label><label>Required status ID<input value={status} onChange={e=>setStatus(e.target.value)} required/></label>
   {!claim.unavailable&&<RevisionComparison before={{...claim,number:claim.revisionNumber}} after={{wording,requirements}} afterLabel="Proposed revision"/>}
   {claim.fallbackFor && <FallbackEmailInput value={fallbackEmail} onChange={setFallbackEmail} wording={wording} busy={busy}/>}
   <button disabled={busy||!validFallbackEmail(fallbackEmail, wording)}>Save new revision</button>
 </form></details>;
}

function RevisionComparison({before,after,beforeLabel,afterLabel}){
 const requirementKey = item => `${item.issueId}:${item.field}`;
 const oldRequirements = new Map(before.requirements.map(item=>[requirementKey(item),item]));
 const newRequirements = new Map(after.requirements.map(item=>[requirementKey(item),item]));
 const requirementList=(items,other,missing)=>items.length?<ul>{items.map(item=>{
   const key=requirementKey(item), match=other.get(key);
   const change=!match?missing:match.expected!==item.expected?'Changed':null;
   return <li key={key}>{item.issueId} · {item.field==='fixVersion'?'Release':'Status'} {item.expected||'—'} {change&&<strong>({change})</strong>}</li>;
 })}</ul>:<p>No supporting requirements</p>;
 return <section className="revision-compare" aria-label="Revision comparison">
   <h4>Revision comparison</h4>
   <div className="revision-columns">
     <div><h5>{beforeLabel||(before.approvedAt?'Previously approved':'Current')} · Revision {before.number}</h5><p>{before.wording||'No wording'}</p>{requirementList(before.requirements,newRequirements,'Removed')}</div>
     <div><h5>{afterLabel}</h5><p>{after.wording||'No wording'}</p>{requirementList(after.requirements,oldRequirements,'Added')}</div>
   </div>
 </section>;
}

// One plain sentence telling this person what to do next. Display only; buttons keep their own rules.
function NextStep({claim,isAuthor,isReviewer}){
  if(!claim||claim.unavailable)return <p className="next-step">Next: open a saved claim below, or register a new one.</p>;
  const st=claim.storedApprovalState??claim.approvalState,pass=claim.verificationState==='PASS';
  const text=st==='APPROVED'&&pass?'Approved and Jira still matches. Run Launch Send Check on the exact email before it is sent.'
    :isReviewer&&st==='PENDING_REVIEW'?(pass?'Review the wording and evidence, then approve or reject.':'Jira evidence does not match yet. Recheck before approving.')
    :isAuthor&&['DRAFT','NEEDS_REVIEW','REJECTED'].includes(st)?(pass?'Submit for review so a different reviewer can approve it.':'Jira evidence does not match. Revise the claim or prepare fallback copy.')
    :st==='PENDING_REVIEW'?'Waiting for the reviewer. Share the reviewer link below.'
    :'Hold this wording. Recheck after Jira changes.';
  return <p className={'next-step'+(st==='APPROVED'&&pass?' good':'')}>Next: {text}</p>;
}
