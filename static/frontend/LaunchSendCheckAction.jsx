import React, { useEffect, useRef, useState } from 'react';
import { invoke, view } from '@forge/bridge';
import LaunchCopy from './LaunchCopy.jsx';
import { readCompleteSendCopy } from '../../src/send-copy-batch.mjs';
import './send-check.css';
import { mountSendCheck } from './send-check-view.mjs';

function SendCheck({ workspaceId }) {
  const host = useRef(null);
  useEffect(() => {
    const node = host.current;
    mountSendCheck(node, () => readCompleteSendCopy(async cursor => {
      const result = await invoke('getLaunchReadyCopy', { workspaceId, cursor });
      if (!result?.ok) throw Error(result?.error || 'Jira evidence could not be checked.');
      return result.data;
    }));
    return () => node.replaceChildren();
  }, [workspaceId]);
  return <div ref={host}/>;
}

export default function LaunchSendCheckAction() {
  const [workspace, setWorkspace] = useState('');
  const [mode, setMode] = useState('send');
  const [found, setFound] = useState([]);
  // Find the workspaces linked to this page so the sender types no ID.
  useEffect(() => {
    let live = true;
    (async () => {
      const context = await view.getContext();
      const pageId = context?.extension?.content?.id;
      const result = await invoke('myWorkspaces', pageId != null ? { pageId: String(pageId) } : {});
      const list = result?.ok && Array.isArray(result.data) ? result.data : [];
      if (!live) return;
      setFound(list);
      if (list.length === 1) setWorkspace(current => current || list[0].id);
    })().catch(() => {});
    return () => { live = false; };
  }, []);
  const picked = found.find(item => item.id === workspace.trim());
  const workspaceId = workspace.trim();
  return <>
    <div className="copy-action">
      <button type="button" onClick={() => setMode(mode === 'send' ? 'copy' : 'send')}>
        {mode === 'send' ? 'Get launch-ready copy' : 'Back to Launch Send Check'}
      </button>
    </div>
    <div hidden={mode !== 'copy'}><LaunchCopy/></div>
    <main className="copy-action" hidden={mode !== 'send'}>
      <h1>Launch Send Check</h1>
      <p>Record the approved email before it is queued. At handoff, paste the exact queued email to see if a Jira release change makes it necessary to hold.</p>
      {found.length > 1 && <div className="fields">{found.map(item =>
        <button key={item.id} type="button" onClick={() => setWorkspace(item.id)}>{item.name}</button>)}</div>}
      {picked && <p className="next-step">Workspace: {picked.name}</p>}
      <details open={!found.length}>
        <summary>{found.length ? 'Use another workspace ID' : 'Workspace'}</summary>
        <label htmlFor="send-workspace">Launch Proof workspace ID</label>
        <input id="send-workspace" value={workspace} maxLength={100} onChange={event => setWorkspace(event.target.value)}/>
      </details>
      {workspaceId && <SendCheck key={workspaceId} workspaceId={workspaceId}/>}
    </main>
  </>;
}
