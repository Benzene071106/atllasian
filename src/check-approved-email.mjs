import { checkInbox } from './check-inbox.mjs';
import { emailFields } from './fallback-email.mjs';

export function checkApprovedEmail(record, fields, live) {
  const verdict = checkInbox(record, fields, live);
  if (!verdict.corrections?.length || !verdict.ready && !verdict.rows) return verdict;

  const [correction] = verdict.corrections;
  const originals = record.copy.approved.filter(item => item.wording === correction.original.trim());
  const [primary] = originals;
  const approved = verdict.corrections.length === 1 && originals.length === 1 &&
    live.approved.find(item => item.fallbackFor?.claimId === primary.claimId &&
      item.fallbackFor.revision === primary.revision && item.wording === correction.replacement);
  const reviewed = approved?.fallbackEmail;
  const expected = verdict.expected ?? correction.replacement;
  if (!reviewed) {
    return { ...verdict, ready: false, expected, reason: 'This fallback email needs independent approval before handoff.' };
  }

  const rows = Object.entries(emailFields).flatMap(([part, name]) => {
    if (fields[part] === undefined && reviewed[part] === undefined) return [];
    const existing = verdict.rows.find(row => row.part === part);
    const reason = fields[part] !== reviewed[part] ? 'Differs from the reviewer-approved email' : existing?.reason;
    const comparison = fields[part] !== reviewed[part] && (part === 'subject' || part === 'preview')
      ? { uploaded: fields[part], approved: reviewed[part] } : undefined;
    return [{ part, name, reason, comparison, detail: 'Matches the reviewer-approved email' }];
  });
  const ready = rows.every(row => !row.reason);
  return { ...verdict, rows, ready, expected: ready ? undefined : expected,
    reason: ready ? 'All checked fields match the reviewer-approved fallback email.' :
      'Review the fields that differ from the approved fallback or contain removed wording.' };
}
