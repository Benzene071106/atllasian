import React, { useState } from 'react';
import { invoke } from '@forge/bridge';
import RehearsalHandoff from './RehearsalHandoff.jsx';
import CombinedSlipResults from './CombinedSlipResults.jsx';
import ScenarioMap from './ScenarioMap.jsx';

const labels = {
  EMAIL_FALLBACK_READY:'Approved email survives',
  COPY_ONLY:'Approved wording only',
  HOLD:'Hold'
};

export default function ReleaseSlipComparison({workspaceId,claimId,siteUrl,disabled,onRehearse}) {
  const [result,setResult]=useState(null);
  const [loading,setLoading]=useState(false);

  async function compare() {
    setLoading(true);
    setResult(null);
    try {
      const response=await invoke('compareReleaseSlips',{workspaceId,claimId});
      if (!response?.ok) throw Error('Comparison unavailable');
      setResult(response.data);
    } catch {
      setResult({reason:'Could not compare slips. Check claim and Jira access, then try again.'});
    } finally {
      setLoading(false);
    }
  }

  return <section className="slip-comparison" aria-label="Release slip comparison">
    <button type="button" onClick={compare} disabled={disabled || loading}>
      {loading?'Checking Jira…':'Compare all release slips'}
    </button>
    {result?.reason && <p role="status">{result.reason}</p>}
    {result?.rows?.length > 0 && <>
      <p role="status">Single-issue rehearsal. Run Inbox Proof before sending.</p>
      <ScenarioMap rows={result.rows} combined={result.combined}/>
      <ul>{result.rows.map(row => <li key={row.issueKey}>
        <h3>{row.issueKey}</h3>
        <strong>{labels[row.outcome] ?? 'Hold'}</strong>
        <p>{row.reason}</p>
        <button type="button" disabled={disabled} onClick={() => onRehearse(row.issueKey)}>
          Explain {row.issueKey} in Rovo
        </button>
      </li>)}</ul>
      <CombinedSlipResults rows={result.combined} labels={labels}/>
      {siteUrl && <RehearsalHandoff result={result} siteUrl={siteUrl}/>}
    </>}
  </section>;
}
