import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {invoke, view} from '@forge/bridge';
import './style.css';
import ClaimWorkspace from './ClaimWorkspace.jsx';
import Welcome from './Welcome.jsx';
import CloudValidation from './CloudValidation.jsx';
import LaunchCopy from './LaunchCopy.jsx';
import { HeldClaimReview } from './HeldClaimReview.jsx';
import { parseClaimReviewPath } from './claim-review-link.mjs';
import IssueDependents from './IssueDependents.jsx';
import ReleaseNotesCheck from './ReleaseNotesCheck.jsx';

function App({siteUrl}) {
  const [reference,setReference] = useState('');
  const [result,setResult] = useState(null);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  async function check(event) {
    event.preventDefault();
    if (busy || !reference.trim()) return;
    setBusy(true);setError('');setResult(null);
    try {
      const data = await invoke('readIssue',{reference:reference.trim()});
      if (!data || !['AVAILABLE','UNKNOWN'].includes(data.state)) throw new Error('Unexpected response');
      setResult(data);
    } catch {
      setError('Unable to read the issue. Confirm the issue key, Jira access and app permissions.');
    } finally {setBusy(false);}
  }
  return <main>
    <header><span className="mark" aria-hidden="true">LP</span><div><h1>Launch Proof</h1><p>Verify before you promise.</p></div><Welcome/></header>
    <section className="card"><span className="eyebrow">TEAM SETUP · JIRA EVIDENCE</span><h2>Connect engineering evidence</h2>
      <p>Read the current status and release assignments of a Jira issue. No Jira data is changed.</p>
      <form onSubmit={check}><label htmlFor="reference">Jira issue key or ID</label><div className="fields"><input id="reference" value={reference} onChange={e=>setReference(e.target.value)} placeholder="e.g. LP-1" maxLength={80} disabled={busy} required/><button disabled={busy || !reference.trim()}>{busy?'Checking…':'Read Jira evidence'}</button></div></form>
      <div role="status" aria-live="polite">
        {error && <div className="notice bad"><strong>Connection check failed</strong><p>{error}</p></div>}
        {result?.state==='UNKNOWN' && <div className="notice bad"><strong>Unverified</strong><p>{result.reason}</p></div>}
        {result?.state==='AVAILABLE' && <div className="notice good"><strong>Jira evidence received</strong><dl><dt>Issue</dt><dd>{result.evidence.key} ({result.evidence.id})</dd><dt>Status</dt><dd>{result.evidence.statusName} ({result.evidence.statusId})</dd><dt>Fix versions</dt><dd>{result.evidence.fixVersions.map(v=>v.name+' ('+v.id+')').join(', ') || 'None'}</dd></dl></div>}
      </div>
    </section>
    <ClaimWorkspace siteUrl={siteUrl} evidence={result?.state==='AVAILABLE' ? result.evidence : null}/>
    <CloudValidation/>
    <footer>Launch Proof rechecks pending and approved claims when their Jira evidence changes.</footer>
  </main>;
}
view.theme.enable().catch(()=>{});
const root=createRoot(document.getElementById('root'));
view.getContext().then(async context=>{
  if (context.moduleKey === 'launch-proof-home' && view.createHistory) {
    const history = await view.createHistory().catch(() => null);
    const pathname = history?.location.pathname;
    if (pathname?.startsWith('/claim/')) {
      const initialClaim = parseClaimReviewPath(pathname);
      root.render(<main><h1>Launch Proof claim review</h1>{initialClaim
        ? <ClaimWorkspace initialClaim={initialClaim} siteUrl={context.siteUrl}/>
        : <p role="status">This reviewer link is incomplete.</p>}</main>);
      return;
    }
    if (history?.location.pathname.startsWith('/review/')) {
      root.render(<HeldClaimReview pathname={history.location.pathname} siteUrl={context.siteUrl}/>);
      return;
    }
  }
  root.render(context.moduleKey==='launch-proof-copy'?<LaunchCopy/>:context.moduleKey==='launch-proof-release-notes'?<ReleaseNotesCheck/>:<>{context.moduleKey==='launch-proof-jira-panel'&&<IssueDependents/>}<App siteUrl={context.siteUrl}/></>);
}).catch(()=>root.render(<App/>));
