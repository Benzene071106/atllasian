import React, { useState } from 'react';
import { rovo, router } from '@forge/bridge';

// Judge walkthrough for an opened workspace. Navigation and Rovo only: it changes no data.
// Inbox Proof stays on the linked page because the server only checks email from that page.
export default function LiveDemo({ workspace, claimId }) {
  const [message, setMessage] = useState('');
  async function askRovo() {
    setMessage('');
    try {
      if (!await rovo.isEnabled()) return setMessage('Rovo is unavailable on this site.');
      await rovo.open({ type: 'forge', agentKey: 'launch-proof-release-agent', agentName: 'Launch Proof Release Check',
        prompt: `Use check-launch-copy with workspaceId ${workspace.id}, claimId ${claimId}, and comparisonMode all. List the launch email contingencies in priority order without changing Jira or providing launch copy.` });
    } catch { setMessage('Could not open Rovo. Try again.'); }
  }
  async function openPage() {
    setMessage('');
    try { await router.navigate({ target: 'contentView', contentId: workspace.pageId }); }
    catch { setMessage('Could not open the launch page. Open it from Confluence.'); }
  }
  return <section className="live-demo" aria-label="Live demo steps">
    <h4>Live demo</h4>
    <ol>
      <li>Read the claim and its Jira evidence below.</li>
      <li><button type="button" className="secondary" onClick={askRovo}>Ask Rovo what marketing can still send</button></li>
      <li><button type="button" className="secondary" onClick={openPage}>Open the launch page</button> then choose <b>••• → Apps → Launch Send Check</b>.
        <ul><li>Upload the stale PDF email first. Expect <b>Hold</b>.</li><li>Then upload the approved CSV email. Expect <b>Clear</b>.</li></ul></li>
    </ol>
    {message && <p role="status">{message}</p>}
  </section>;
}
