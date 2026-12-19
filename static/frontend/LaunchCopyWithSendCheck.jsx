import React, { useEffect, useRef, useState } from 'react';
import { invoke } from '@forge/bridge';
import LaunchCopy from './LaunchCopy.jsx';
import { readCompleteSendCopy } from '../../src/send-copy-batch.mjs';
import './send-check.css';
import { mountSendCheck } from './send-check-view.mjs';

function QueuedCopyCheck({ workspaceId }) {
  const root = useRef(null);
  useEffect(() => {
    const node = root.current;
    mountSendCheck(node, () => readCompleteSendCopy(async cursor => {
      const response = await invoke('getLaunchReadyCopy', { workspaceId, cursor });
      if (!response?.ok) throw Error(response?.error || 'Current Jira evidence could not be checked.');
      return response.data;
    }));
    return () => node.replaceChildren();
  }, [workspaceId]);
  return <div ref={root}/>;
}

export default function LaunchCopyWithSendCheck() {
  const [show, setShow] = useState(false);
  const [workspace, setWorkspace] = useState('');
  const workspaceId = workspace.trim();
  return <>
    <div className="copy-action">
      <button type="button" aria-expanded={show} onClick={() => setShow(value => !value)}>
        {show ? 'Back to launch-ready copy' : 'Check a queued launch email'}
      </button>
    </div>
    <div hidden={show}><LaunchCopy/></div>
    {show && <main className="copy-action">
      <h1>Launch Send Check</h1>
      <p>Record an approved draft, then compare the exact queued email with a fresh Jira check. This check covers the recorded claims and email body.</p>
      <label htmlFor="send-workspace">Launch Proof workspace ID</label>
      <input id="send-workspace" value={workspace} maxLength={100} onChange={event => setWorkspace(event.target.value)}/>
      {workspaceId && <QueuedCopyCheck key={workspaceId} workspaceId={workspaceId}/>}
    </main>}
  </>;
}
