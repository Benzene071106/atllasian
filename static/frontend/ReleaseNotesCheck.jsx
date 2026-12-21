import React, {useState} from 'react';
import {invoke} from '@forge/bridge';

const pill = {OK:['pass','Can stay'], REMOVE_OR_REPLACE:['fail','Remove or replace']};
const riskName = {HELD:'Held', UNVERIFIED:'Cannot verify', AT_RISK:'Approved, no fallback', NEEDS_APPROVAL:'Needs review', COVERED:'Approved, fallback ready'};

export default function ReleaseNotesCheck() {
  const [result,setResult] = useState(null);
  const [busy,setBusy] = useState(false);
  async function check(workspaceId) {
    setBusy(true);setResult(null);
    try {
      const r = await invoke('releaseNotesCheck', workspaceId ? {workspaceId} : {});
      setResult(r?.ok ? r.data : {status:'HOLD', reason:r?.error || 'The check could not run.'});
    } catch { setResult({status:'HOLD', reason:'The check could not run.'}); }
    finally { setBusy(false); }
  }
  return <main className="copy-action">
    <h1>Check release notes</h1>
    <p>Find Launch Proof claims in this page and check each one against live Jira evidence. Nothing is changed.</p>
    <div className="fields" style={{marginTop:16}}><button onClick={()=>check()} disabled={busy}>{busy?'Checking…':'Check this page'}</button></div>
    <div role="status" aria-live="polite">
      {result?.workspaces && <div className="notice"><p>Pick the workspace for this release:</p><div className="fields">{result.workspaces.map(w=><button key={w.id} className="secondary" onClick={()=>check(w.id)}>{w.name}</button>)}</div></div>}
      {result?.status==='HOLD' && !result.matches && !result.workspaces && <div className="notice bad"><strong>Not checked</strong><p>{result.reason}</p></div>}
      {result?.status==='NO_CLAIMS_FOUND' && <div className="notice"><strong>No Launch Proof claims found in this page</strong><p>{result.note}</p>{result.coverageNote && <p>{result.coverageNote}</p>}</div>}
      {result?.matches?.length > 0 && <>
        <p className={'next-step'+(result.status==='CLEAR'?' good':'')}>{result.status==='CLEAR' ? 'No held claims found (exact wording only).' : 'Fix the claims marked “Remove or replace” before publishing.'}</p>
        <ul className="slip-comparison">{result.matches.map((m,i)=><li key={i}>
          <div className="tile-meta"><span className={'pill '+pill[m.verdict][0]}>{pill[m.verdict][1]}</span><span className="pill neutral">{riskName[m.risk]}</span></div>
          <p className="tile-title">“{m.claimLabel}”</p>
          {m.failures.map((f,j)=><p key={j} className="muted">{f.issueKey}: {f.change}</p>)}
          <p><strong>Next:</strong> {m.nextAction}</p>
        </li>)}</ul>
        {result.coverageNote && <p className="notice bad">{result.coverageNote}</p>}
        <p className="muted">{result.workspaceName} · checked {new Date(result.checkedAt).toLocaleString()} · {result.note}</p>
      </>}
    </div>
  </main>;
}
