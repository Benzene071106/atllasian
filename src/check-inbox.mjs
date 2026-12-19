import { checkQueuedDraft } from './launch-send-check.mjs';

const names = {
  subject: 'Subject', preview: 'Hidden preview', plain: 'Plain text',
  html: 'HTML body', labels: 'Alt text and labels'
};
const common = new Set('a an the and or are was were is be for with at from of to in on'.split(' '));
const clean = text => text.normalize('NFKC').replace(/\p{Cf}/gu, '');
const words = text => clean(text).match(/[\p{L}\p{N}]+/gu) || [];
const key = word => word.toLowerCase();
const rendered = text => text.replace(/[\t\r\n \u00a0]+/g, ' ').trim();

// A removed word is a reason to review a field, never a basis for rewriting it.
function removedWords(corrections) {
  const removed = new Set();
  for (const {original, replacement} of corrections) {
    const kept = new Set(words(replacement).map(key));
    for (const word of words(original).map(key)) {
      const plural = word.endsWith('s') && kept.has(word.slice(0, -1));
      if (!common.has(word) && !kept.has(word) && !plural) removed.add(word);
    }
  }
  return removed;
}

function excerpt(value, removed) {
  if (!removed.size) return;
  const text = rendered(clean(value));
  for (const { 0: token, index } of text.matchAll(/[\p{L}\p{N}]+/gu)) {
    const word = key(token);
    if (!removed.has(word) && !(word.endsWith('s') && removed.has(word.slice(0, -1)))) continue;
    const start = Math.max(0, index - 36);
    const end = index + Math.min(80, word.length + 36);
    return 'Review “' + (start ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '') + '”';
  }
}

export function checkInbox(record, fields, live) {
  // Resolve the checked body once against the same fresh evidence for every part.
  const check = checkQueuedDraft(record, record.draft, live);
  if (!check.ready && check.expected === undefined) return check;
  const expected = check.ready ? record.draft : check.expected;
  const removed = removedWords(check.corrections);
  if (!fields.subject?.trim() || (!fields.html?.trim() && !fields.plain?.trim())) {
    throw Error('Choose a test email with a subject and a readable body.');
  }
  const fallbackFirst = record.copy.approved.some(item => item.fallbackFor && record.draft.includes(item.wording));
  const manual = fallbackFirst || (check.corrections.length && !removed.size);
  const rows = [];
  for (const [part, name] of Object.entries(names)) {
    const text = fields[part];
    const body = part === 'plain' || part === 'html';
    if (text == null || (!body && !text.trim())) continue;
    const matches = part === 'html' ? rendered(text) === rendered(expected) : text === expected;
    let reason = excerpt(text, removed);
    if (!reason && body && !matches) reason = 'Body differs from the checked wording';
    if (!body && manual && !reason) reason = 'Review against the original claim';
    const detail = body ? 'Body matches' : removed.size ? 'No removed terms found' : 'No terms changed since recording';
    rows.push({ part, name, reason, detail });
  }
  const flagged = rows.filter(row => row.reason);
  const ready = flagged.length === 0;
  return {
    ready, rows, corrections: check.corrections, checkedAt: live.checkedAt,
    expected: ready ? undefined : expected,
    reason: fallbackFirst ? 'The draft already used a fallback. Check the original promise manually.' :
      ready ? (removed.size ? 'The body matches and the scanned fields contain no removed terms.' :
        'Body matches. No wording changed since recording, so only the body was verified.') :
      'Review ' + flagged.map(row => row.name.toLowerCase()).join(', ') + ' before handoff.'
  };
}
