import React, { useState } from 'react';
import { rovo } from '@forge/bridge';
import RehearsalIssuePicker from './RehearsalIssuePicker.jsx';
import ReleaseSlipComparison from './ReleaseSlipComparison.jsx';

export default function ClaimRovoCheck({ workspaceId, claimId, siteUrl, disabled }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function open(slipIssueKey) {
    setBusy(true);
    setMessage('');
    try {
      if (!await rovo.isEnabled()) {
        setMessage('Rovo is unavailable on this site.');
        return;
      }
      await rovo.open({
        type: 'forge',
        agentKey: 'launch-proof-release-agent',
        agentName: 'Launch Proof Release Check',
        prompt: slipIssueKey
          ? `Use check-launch-copy with workspaceId ${workspaceId}, claimId ${claimId}, and slipIssueKey ${slipIssueKey}. Rehearse this hypothetical release slip and report fallback readiness without changing Jira or providing copy.`
          : `Use check-launch-copy with workspaceId ${workspaceId} and claimId ${claimId}. Check this claim against live Jira evidence. Give the exact approved wording or fallback, include the approved email subject and preview if available, and explain any hold.`
      });
    } catch {
      setMessage('Could not open Rovo. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return <>
    <button type="button" onClick={() => open()} disabled={disabled || busy}>Check this claim in Rovo</button>
    <RehearsalIssuePicker key={`${workspaceId}/${claimId}`} workspaceId={workspaceId} claimId={claimId}
      disabled={disabled || busy} onRehearse={open}/>
    <ReleaseSlipComparison key={`compare/${workspaceId}/${claimId}`} workspaceId={workspaceId}
      claimId={claimId} siteUrl={siteUrl} disabled={disabled || busy} onRehearse={open}/>
    {message && <span role="status">{message}</span>}
  </>;
}
