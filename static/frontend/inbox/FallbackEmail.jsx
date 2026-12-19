import React, { useRef, useState } from 'react';
import { emailFields, validateFallbackEmail } from '../../../src/fallback-email.mjs';

export function FallbackEmailSummary({ value }) {
  return value && <details open><summary>Email fields included in this revision</summary><dl>
    {Object.entries(emailFields).filter(([key]) => value[key] !== undefined).map(([key, name]) =>
      <React.Fragment key={key}><dt>{name}</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{value[key] || '(empty)'}</dd></React.Fragment>)}
  </dl></details>;
}

export function FallbackEmailInput({ value, onChange, wording, busy }) {
  const generation = useRef(0);
  const [error, setError] = useState('');
  let mismatch = '';
  if (value) {
    try { validateFallbackEmail(value, wording); }
    catch (e) { mismatch = e.message; }
  }
  return <fieldset>
    <legend>Exact fallback email (optional)</legend>
    <label>Fallback test email (.eml)
      <input type="file" accept=".eml,message/rfc822" disabled={busy} onChange={async e => {
        const id = ++generation.current;
        const [file] = e.target.files;
        setError('');
        onChange(null);
        if (!file) { onChange(undefined); return; }
        try {
          const { readTestEmail } = await import('./parse-message.mjs');
          const fields = await readTestEmail(file);
          if (id === generation.current) onChange(fields);
        } catch (err) {
          if (id === generation.current) setError(err.message);
        }
      }}/>
    </label>
    <p>Use a test email without personal data. Its extracted text is saved with this claim for independent review. The original file stays in your browser.</p>
    {(error || mismatch) && <p role="alert">{error || mismatch}</p>}
    <FallbackEmailSummary value={value}/>
  </fieldset>;
}

export function validFallbackEmail(value, wording) {
  if (value === undefined) return true;
  try { return Boolean(validateFallbackEmail(value, wording)); }
  catch { return false; }
}
