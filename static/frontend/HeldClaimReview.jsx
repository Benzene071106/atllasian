import React, { useState } from 'react';
import { router } from '@forge/bridge';
import ClaimRovoCheck from './ClaimRovoCheck.jsx';

export function OpenHeldClaimReview({ workspaceId, claimId }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function open() {
    setBusy(true);
    setError(false);
    try {
      await router.open({
        target: 'module',
        moduleKey: 'launch-proof-home',
        path: `/review/${encodeURIComponent(workspaceId)}/${encodeURIComponent(claimId)}`
      });
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return <div className="inbox-review">
    <button type="button" disabled={busy} onClick={open}>Open Rovo review in a new tab</button>
    <p className="inbox-note">Return to this tab to check the corrected email.</p>
    {error && <p role="status">Could not open the review. Try again.</p>}
  </div>;
}

export function HeldClaimReview({ pathname, siteUrl }) {
  const match = /^\/review\/([\w-]{1,100})\/([\w-]{1,100})\/?$/.exec(pathname);
  if (!match) return <main><p role="status">This claim review link is incomplete.</p></main>;
  const [, workspaceId, claimId] = match;
  return <main><section className="card">
    <h1>Review a held launch claim</h1>
    <p>Ask Rovo to recheck Jira and retrieve any current reviewer-approved wording. Return to Inbox Proof for the email verdict.</p>
    <ClaimRovoCheck workspaceId={workspaceId} claimId={claimId} siteUrl={siteUrl}/>
  </section></main>;
}
