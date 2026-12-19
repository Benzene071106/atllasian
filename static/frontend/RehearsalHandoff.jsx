import React, { useRef, useState } from 'react';
import { rehearsalHandoff } from './rehearsal-handoff.mjs';

export default function RehearsalHandoff({result,siteUrl}) {
  const field = useRef(null);
  const [status,setStatus] = useState('');
  const text = rehearsalHandoff(result,siteUrl);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus('Handoff copied.');
    } catch {
      field.current?.focus();
      field.current?.select();
      setStatus('Handoff selected. Use your copy shortcut.');
    }
  }

  return <details className="rehearsal-handoff">
    <summary>Share rehearsal handoff</summary>
    <label>Internal handoff
      <textarea ref={field} readOnly rows={9} value={text}/>
    </label>
    <button type="button" onClick={copy}>Copy handoff</button>
    <span role="status">{status}</span>
  </details>;
}
