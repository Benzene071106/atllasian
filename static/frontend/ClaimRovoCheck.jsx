import React, { useState } from 'react';
import { rovo } from '@forge/bridge';
import RehearsalIssuePicker from './RehearsalIssuePicker.jsx';
import ReleaseSlipComparison from './ReleaseSlipComparison.jsx';

export default function ClaimRovoCheck({ workspaceId, claimId, siteUrl, disabled }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function open(slipIssueKey,compare = false) {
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
        prompt: compare
          ? `Use check-launch-copy with workspaceId ${workspaceId}, claimId ${claimId}, and comparisonMode all. List the launch email contingencies in priority order without changing Jira or providing launch copy. Never show the workspace or claim IDs. End with the result's final step to run Inbox Proof on the exact queued email.`
          : slipIssueKey
          ? `Use check-launch-copy with workspaceId ${workspaceId}, claimId ${claimId}, and slipIssueKey ${slipIssueKey}. Rehearse this hypothetical release slip and report fallback readiness without changing Jira or providing copy. Never show the workspace or claim IDs. End with the result's final step to run Inbox Proof on the exact queued email.`
          : `Use check-launch-copy with workspaceId ${workspaceId} and claimId ${claimId}. Check this claim against live Jira evidence. Give the exact approved wording or fallback, include the approved email subject and preview if available, and explain any hold. Never show the workspace or claim IDs. If wording is approved, remind the sender to run Inbox Proof on the exact queued email.`
      });
    } catch {
      setMessage('Could not open Rovo. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return <>
    <button type="button" onClick={() => open()} disabled={disabled || busy}>Check this claim in Rovo</button>
    <button type="button" onClick={() => open(undefined,true)} disabled={disabled || busy}>Ask Rovo for a contingency plan</button>
    <RehearsalIssuePicker key={`${workspaceId}/${claimId}`} workspaceId={workspaceId} claimId={claimId}
      disabled={disabled || busy} onRehearse={open}/>
    <ReleaseSlipComparison key={`compare/${workspaceId}/${claimId}`} workspaceId={workspaceId}
      claimId={claimId} siteUrl={siteUrl} disabled={disabled || busy} onRehearse={open}/>
    {message && <span role="status">{message}</span>}
  </>;
}
