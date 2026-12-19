import React, { useState } from 'react';
import { invoke } from '@forge/bridge';

export default function RehearsalIssuePicker({ workspaceId, claimId, disabled, onRehearse }) {
  const [issues, setIssues] = useState(null);
  const [issue, setIssue] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');

  async function load() {
    setLoading(true);
    setMessage('');
    try {
      const result = await invoke('listRehearsalIssues', { workspaceId, claimId });
      if (!result?.ok || !Array.isArray(result.data) || !result.data.length) {
        throw Error('Jira evidence unavailable');
      }
      setIssues(result.data);
    } catch {
      setMessage('Could not load this claim’s Jira issues. Check issue access and try again.');
    } finally {
      setLoading(false);
    }
  }

  if (!issues) return <>
    <button type="button" disabled={disabled || loading} onClick={load}>
      {loading ? 'Loading Jira issues…' : 'Rehearse a release slip'}
    </button>
    {message && <span role="status">{message}</span>}
  </>;

  return <div className="rehearsal-picker">
    <label>Jira issue to rehearse
      <select value={issue} disabled={disabled} onChange={event => setIssue(event.target.value)}>
        <option value="">Choose an issue</option>
        {issues.map(key => <option key={key} value={key}>{key}</option>)}
      </select>
    </label>
    <button type="button" disabled={disabled || !issue} onClick={() => onRehearse(issue)}>Rehearse in Rovo</button>
    <button type="button" disabled={disabled} onClick={() => { setIssues(null); setIssue(''); }}>Cancel rehearsal</button>
  </div>;
}
