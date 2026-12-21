import React, { useEffect, useRef, useState } from 'react';
import { guideHidden, setGuideHidden } from './welcome-state.mjs';

const store = () => { try { return localStorage; } catch { return undefined; } };

// First-run guide. Text and buttons only: it never blocks a feature, starts nothing on its own,
// and changes no Jira, Confluence or Forge data. "Skip guide" is remembered in this browser only.
export default function Welcome() {
  const [open, setOpen] = useState(() => !guideHidden(store()));
  const [hasTour, setHasTour] = useState(false);
  const changed = useRef(false);
  const heading = useRef(null);
  const reopen = useRef(null);
  useEffect(() => { setHasTour(Boolean(document.querySelector('.lp-tour .lp-go'))); }, []);
  useEffect(() => {
    if (changed.current) (open ? heading : reopen).current?.focus();
  }, [open]);
  const set = value => { changed.current = true; setOpen(value); setGuideHidden(store(), !value); };
  const startSample = () => {
    set(false);
    // The sample tour is a separate section below; start it for the reader.
    setTimeout(() => document.querySelector('.lp-tour .lp-go')?.click(), 0);
  };
  if (!open) return <button type="button" ref={reopen} className="welcome-reopen" onClick={() => set(true)}>Show guide again</button>;
  return <section className="welcome" aria-labelledby="welcome-title">
    <h2 id="welcome-title" tabIndex={-1} ref={heading}>What Launch Proof is for</h2>
    <ul className="welcome-points">
      <li>A launch claim stays tied to what Jira says is shipping.</li>
      <li>If a linked issue leaves the release, the claim goes on <b>Hold</b>. Otherwise it is <b>Clear</b> to use.</li>
      <li>Only wording a different reviewer approved is used. Launch Proof never writes new copy.</li>
    </ul>
    <div className="welcome-actions">
      {hasTour && <button type="button" onClick={startSample}>Start the sample (2 clicks, no setup)</button>}
      <button type="button" className="secondary" onClick={() => set(false)}>Skip guide</button>
    </div>
    <details className="welcome-more">
      <summary>More ways to try it</summary>
      <ol>
        <li><b>With a workspace:</b> open Rovo, pick <b>Launch Proof Release Check</b> and ask "What can marketing still send if PDF slips?".</li>
        <li><b>With a workspace:</b> on the linked Confluence page, open <b>••• → Launch Send Check</b> and check the exact email before it is sent.</li>
        <li>Team setup further down is optional for judges.</li>
      </ol>
    </details>
  </section>;
}
