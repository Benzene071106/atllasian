import React, { useState } from 'react';
import { router } from '@forge/bridge';
import { claimReviewPath } from './claim-review-link.mjs';

export default function ShareClaimLink({workspaceId,claimId}) {
  const [url,setUrl]=useState('');
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);

  async function generate() {
    setBusy(true);
    setMessage('');
    try {
      const link=await router.getUrl({
        target:'module',moduleKey:'launch-proof-home',path:claimReviewPath(workspaceId,claimId)
      });
      setUrl(link.href);
    } catch {
      setMessage('Could not generate the review link. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return <div>
    <button type="button" disabled={busy} onClick={generate}>Get reviewer link</button>
    {url && <label>Reviewer link
      <input readOnly value={url} onFocus={event=>event.target.select()}/>
    </label>}
    {message && <p role="status">{message}</p>}
  </div>;
}
