import React, { useState } from 'react';

const KEY = 'lp-welcome-hidden';
const hidden = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };

// First-visit guide. Text only: it starts nothing and changes no data.
export default function Welcome() {
  const [open, setOpen] = useState(!hidden());
  const set = value => { setOpen(value); try { value ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, '1'); } catch {} };
  if (!open) return <button type="button" className="welcome-reopen" onClick={() => set(true)}>How Launch Proof works</button>;
  return <section className="welcome" aria-label="How Launch Proof works">
    <h2>Stop emails that promise what Jira no longer backs</h2>
    <p>Launch Proof links approved launch wording to Jira evidence. When a release slips, the wording is held and only an approved fallback can be sent.</p>
    <ol>
      <li><b>No setup:</b> click <b>Try the PDF slip</b> below. The PDF promise is held and the approved CSV fallback clears.</li>
      <li><b>No setup:</b> in the sample, read the <b>Rovo contingency plan</b> card to see which slips are covered.</li>
      <li><b>With a workspace:</b> open Rovo, pick <b>Launch Proof Release Check</b> and ask "What can marketing still send if PDF slips?".</li>
      <li><b>With a workspace:</b> on the linked Confluence page, open <b>••• → Launch Send Check</b> and check the exact email before it is sent.</li>
    </ol>
    <p className="small">A different reviewer must approve every claim. Team setup below is optional for judges.</p>
    <button type="button" onClick={() => set(false)}>Got it</button>
  </section>;
}
