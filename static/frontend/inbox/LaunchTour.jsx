import React, { useEffect, useRef, useState } from 'react';
import { recordLaunchDraft } from '../../../src/launch-send-check.mjs';
import { checkInbox } from '../../../src/check-inbox.mjs';
import samples from 'virtual:launch-samples';
import './tour.css';

const { baseline, slip, both, unknown } = samples;
const original = baseline.approved[0].wording;
const csv = slip.approved[0].wording;
const record = recordLaunchDraft(original, baseline);
const cases = [
  ['Original email', slip, original, 'Your PDF is ready'],
  ['Body fixed', slip, csv, 'Your PDF is ready'],
  ['Preview fixed', slip, csv, 'Your CSV is ready'],
  ['Both exports delayed', both, csv, 'Your CSV is ready'],
  ['PDF evidence unavailable', unknown, csv, 'Your CSV is ready']
];

// Read the sample through the same MIME decoder and release comparison as a user file.
async function inspect([, release, body, preview]) {
  const mime = ['Subject: Your report is ready', 'MIME-Version: 1.0',
    'Content-Type: multipart/alternative; boundary="report"', '',
    '--report', 'Content-Type: text/plain; charset=utf-8', '', body,
    '--report', 'Content-Type: text/html; charset=utf-8', '',
    '<div style="display:none">' + preview + '</div><p>' + body + '</p><img alt="Report icon">',
    '--report--', ''].join('\r\n');
  const { readTestEmail } = await import('./parse-message.mjs');
  const fields = await readTestEmail(new File([mime], 'launch.eml'));
  return { fields, check: checkInbox(record, fields, release) };
}

function Example({ close }) {
  const [stage, setStage] = useState(1);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(false);
  const change = next => { setResult(null); setError(false); setStage(next); };
  useEffect(() => {
    let active = true;
    inspect(cases[stage]).then(value => { if (active) setResult(value); }, () => { if (active) setError(true); });
    return () => { active = false; };
  }, [stage]);
  const check = result?.check;
  const steps = ['Use approved CSV body', 'Fix preview and recheck', 'Replay from original'];
  const title = ['The draft still promises PDF.', 'The body is right. The preview still promises PDF.',
    'The email now promises only CSV.', 'Even the CSV fallback is out of scope.', 'The PDF issue cannot be verified.'];
  const flagged = part => check?.rows?.some(r => r.part === part && r.reason);
  return <section className="lp-tour" aria-label="Launch Proof interactive example">
    <div className="lp-line"><b className="lp-tag">Launch Proof · Sample data</b>
      {close && <button className="lp-link" onClick={close}>Close example</button>}
    </div>
    <h2>What will customers see?</h2>
    <p>A reviewer approved the launch email and a CSV-only backup. Then PDF export moved out of v2.0.</p>
    <div className="lp-steps" role="group" aria-label="Email version">{cases.slice(0,3).map(([label],i) =>
      <button key={label} aria-pressed={stage===i} onClick={() => stage!==i && change(i)}>{i+1}. {label}</button>)}</div>
    <div className="lp-line lp-evidence"><b>Jira · Target v2.0</b><span>SAMPLE-1 · CSV {stage===3?'v2.0 → v2.1':'v2.0'}</span>
      <span>SAMPLE-2 · PDF {stage===4?'unavailable':'v2.0 → v2.1'}</span></div>
    <div role="status" aria-live="polite" aria-atomic="true" className="lp-state" data-pass={!!check?.ready}>
      {error ? 'Hold. The example could not be checked.' : !check ? 'Checking sample email…' :
        <><strong>{check.ready ? 'Clear' : 'Hold'}</strong> {check.ready === (stage === 2) ? title[stage] : check.reason}</>}
    </div>
    {result && <div className="lp-columns">
      <article><b className="lp-tag">Customer inbox</b>
        <div className="lp-mail"><div className="lp-envelope" aria-hidden="true">✉</div><div><strong>{result.fields.subject}</strong>
          <div data-risk={flagged('preview')}>{result.fields.preview}</div></div></div>
        <b className="lp-tag">Opened email</b><p data-risk={flagged('plain')}>{result.fields.plain}</p>
      </article>
      <article><b className="lp-tag">Inbox Proof · Test email</b>
        {check.rows ? <ul>{check.rows.map(row => <li key={row.part} data-risk={!!row.reason}><span>{row.name}</span><b>{row.reason ? 'Review' : 'Pass'}</b></li>)}</ul> :
          <p>{check.reason} No replacement can be cleared.</p>}
      </article></div>}
    <div className="lp-line lp-footer">
      <button className="lp-go" disabled={!result} onClick={() => change(stage<3?(stage+1)%3:2)}>{steps[stage] || 'Return to PDF delay'}</button>
      <label>Try another outcome<select value={stage<3?'normal':String(stage)} onChange={e=>change(e.target.value==='normal'?1:Number(e.target.value))}>
        <option value="normal">PDF delayed</option><option value="3">Both exports delayed</option><option value="4">PDF evidence unavailable</option>
      </select></label>
    </div>
    <div className="lp-columns" aria-label="What Rovo returns for this sample">
      <article><b className="lp-tag">Rovo contingency plan · Sample</b>
        <ul><li><span>SAMPLE-1 slips</span><b>Hold</b></li><li><span>SAMPLE-1 and SAMPLE-2 slip</span><b>Hold</b></li>
          <li><span>SAMPLE-2 slips</span><b>Approved CSV fallback · evidence SAMPLE-1</b></li></ul>
      </article>
      <article><b className="lp-tag">"Can I send the email now?"</b>
        <p>No. Run Inbox Proof on the exact queued email. A rehearsal, an approved claim and an approved fallback never clear an email to send.</p>
        <p>A different reviewer approves the claim and the fallback. A person sends.</p>
      </article></div>
    <small>Simulated Jira evidence. No customer data is read or changed. The check advises the sender and never sends email.</small>
  </section>;
}

export default function LaunchTour({ standalone=false }) {
  const [open,setOpen] = useState(standalone);
  const panel = useRef(null);
  const trigger = useRef(null);
  const changed = useRef(false);
  useEffect(() => {
    if (changed.current) (open ? panel : trigger).current?.focus();
  },[open]);
  if (open) return <div ref={panel} tabIndex={-1}><Example close={standalone?null:()=>setOpen(false)}/></div>;
  return <section className="lp-tour lp-line lp-prompt"><div><b>Could a corrected email still promise a delayed feature?</b>
    <p>Try a sample release without a workspace or reviewer.</p></div>
    <button className="lp-go" ref={trigger} onClick={()=>{changed.current=true;setOpen(true);}}>Try the PDF slip</button></section>;
}
