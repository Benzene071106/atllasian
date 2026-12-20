import React, { useEffect, useState } from 'react';
import { invoke, view } from '@forge/bridge';
import { findSendWorkspaces } from './pick-workspace.mjs';
import LaunchCopy from '../LaunchCopy.jsx';
import { OpenHeldClaimReview } from '../HeldClaimReview.jsx';
import { readCompleteSendCopy } from '../../../src/send-copy-batch.mjs';
import { recordLaunchDraft, checkQueuedDraft } from '../../../src/launch-send-check.mjs';
import { checkApprovedEmail } from '../../../src/check-approved-email.mjs';
import { readTestEmail } from './parse-message.mjs';
import { heldClaimId } from './held-claim.mjs';
import '../send-check.css';
import './inbox.css';

function readLive(workspaceId) {
  return readCompleteSendCopy(async cursor => {
    const result = await invoke('getLaunchReadyCopy', { workspaceId, cursor });
    if (!result?.ok) throw Error(result?.error || 'Jira evidence could not be checked.');
    return result.data;
  });
}

function Findings({ result, workspaceId, record }) {
  const issues = new Set(result.corrections?.flatMap(item => item.failures.map(f => f.issueKey)));
  const heading = result.ready ? (result.rows ? 'Test email checked.' : 'Ready for handoff.') : 'Hold.';
  const claimId = heldClaimId(result, record);
  return <section aria-label="Check results">
    <div className="send-result" role="status" data-state={result.ready ? 'ready' : 'hold'}>
      <strong>{heading}</strong> {result.reason}
      {issues.size > 0 && <p>Changed Jira evidence · {[...issues].join(', ')}</p>}
      {result.checkedAt && <small>Checked {new Date(result.checkedAt).toLocaleTimeString()}</small>}
    </div>
    {result.rows && <ul className="inbox-rows" aria-label="Email checks">{result.rows.map(row =>
      <li key={row.part} data-flagged={!!row.reason}>
        <strong>{row.name}</strong><span>{row.reason || row.detail}</span>
        {row.comparison && <dl className="inbox-comparison">
          <div><dt>Uploaded email</dt><dd>{row.comparison.uploaded ?? '(missing)'}</dd></div>
          <div><dt>Approved email</dt><dd>{row.comparison.approved ?? '(missing)'}</dd></div>
        </dl>}
      </li>)}</ul>}
    {result.expected && <div id="send-correction">
      <label htmlFor="send-expected">Checked wording for this draft</label>
      <textarea id="send-expected" rows="3" readOnly value={result.expected}/>
      <button id="send-select" onClick={() => document.getElementById('send-expected').select()}>Select checked wording</button>
    </div>}
    {claimId && <OpenHeldClaimReview workspaceId={workspaceId} claimId={claimId}/>}
  </section>;
}

function SendForm({ load, workspaceId }) {
  const [original, setOriginal] = useState('');
  const [queued, setQueued] = useState('');
  const [fileMode, setFileMode] = useState(false);
  const [file, setFile] = useState(null);
  const [record, setRecord] = useState(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);

  async function run(recording) {
    if (busy) return;
    setBusy(true);
    setResult(null);
    if (recording) setRecord(null);
    try {
      const fields = !recording && fileMode ? await readTestEmail(file) : null;
      const live = await load();
      if (recording) setRecord(recordLaunchDraft(original, live));
      else setResult(fields ? checkApprovedEmail(record, fields, live) : checkQueuedDraft(record, queued, live));
    } catch (error) {
      setResult({ ready: false, reason: error.message || 'Unable to finish this check.' });
    } finally {
      setBusy(false);
    }
  }

  return <>
    <div className="send-grid">
      <section>
        <label htmlFor="send-original">Original launch email</label>
        <textarea id="send-original" rows="5" maxLength={16000} disabled={busy} value={original}
          placeholder="Paste the original body with each approved claim on its own line."
          onChange={event => { setOriginal(event.target.value); setRecord(null); setResult(null); }}/>
        <button id="send-record" disabled={busy || !original.trim()} onClick={() => run(true)}>Record approved draft</button>
      </section>
      <section>
        <div className="inbox-switch" role="group" aria-label="Check source">
          <button aria-pressed={!fileMode} disabled={busy} onClick={() => { setFileMode(false); setFile(null); setResult(null); }}>Pasted text</button>
          <button aria-pressed={fileMode} disabled={busy} onClick={() => { setFileMode(true); setResult(null); }}>Test email (.eml)</button>
        </div>
        {fileMode ? <div className="inbox-file">
          <label htmlFor="send-email">Inbox Proof</label>
          <input type="file" id="send-email" accept=".eml,message/rfc822" disabled={busy}
            onChange={event => { setFile(event.target.files[0]); setResult(null); }}/>
          <small>Up to 1 MB. The file stays in this browser.</small>
        </div> : <>
          <label htmlFor="send-queued">Text currently queued to send</label>
          <textarea id="send-queued" rows="4" maxLength={16000} disabled={busy} value={queued}
            onChange={event => { setQueued(event.target.value); setResult(null); }}/>
        </>}
        <button id="send-check" disabled={busy || !record || !(fileMode ? file : queued.trim())}
          onClick={() => run(false)}>{fileMode ? 'Check test email' : 'Check queued copy'}</button>
      </section>
    </div>
    {result ? <Findings result={result} workspaceId={workspaceId} record={record}/> : <p className="send-result" role="status">
      {busy ? 'Checking release evidence…' : record ? 'Draft recorded. Check again at handoff.' : 'Record the approved draft to start.'}
    </p>}
    {fileMode && <p className="inbox-note">Checks each body against the recorded copy with approved replacements. Scans the subject, detected hidden text and image labels for removed words. Review paraphrases and images manually.</p>}
  </>;
}

export default function InboxAction() {
  const [workspace, setWorkspace] = useState('');
  const [showCopy, setShowCopy] = useState(false);
  const [found, setFound] = useState([]);
  useEffect(() => {
    let live = true;
    const read = async query => { const r = await invoke('myWorkspaces', query); return r?.ok && Array.isArray(r.data) ? r.data : []; };
    view.getContext().then(context => findSendWorkspaces(read, context?.extension?.content?.id)).then(({ list, auto }) => {
      if (!live) return;
      setFound(list);
      if (auto) setWorkspace(current => current || auto);
    }).catch(() => {});
    return () => { live = false; };
  }, []);
  const id = workspace.trim();
  const picked = found.find(item => item.id === id);
  return <div className="copy-action inbox-action">
    <button className="copy-evidence-link" onClick={() => setShowCopy(!showCopy)}>
      {showCopy ? 'Back to Launch Send Check' : 'Get launch-ready copy'}
    </button>
    <div hidden={!showCopy}>{showCopy && <LaunchCopy/>}</div>
    <section hidden={showCopy}>
      <h1>Launch Send Check</h1>
      <p>Record approved wording before scheduling. Check the queued text or a test email against Jira at handoff.</p>
      {picked ? <p className="next-step">Workspace: {picked.name}</p>
        : found.length > 0 && <div className="fields">{found.map(item =>
          <button key={item.id} type="button" onClick={() => setWorkspace(item.id)}>{item.name}</button>)}</div>}
      <details open={!found.length}>
        <summary>{found.length ? 'Use another workspace ID' : 'Workspace'}</summary>
        <label htmlFor="send-workspace">Launch Proof workspace ID</label>
        <input id="send-workspace" value={workspace} maxLength={100} onChange={event => setWorkspace(event.target.value)}/>
      </details>
      {id && <SendForm key={id} workspaceId={id} load={() => readLive(id)}/>}
    </section>
  </div>;
}
