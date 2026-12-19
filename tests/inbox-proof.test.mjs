import assert from 'node:assert/strict';
import { test } from 'node:test';
import { recordLaunchDraft } from '../src/launch-send-check.mjs';
import { checkInbox } from '../src/check-inbox.mjs';
import { rehearseRelease } from '../src/release-rehearsal.mjs';

const { baseline, simulated } = await rehearseRelease('pdf-slips');
const original = baseline.approved[0].wording;
const corrected = simulated.approved[0].wording;
const record = recordLaunchDraft(original, baseline);
const email = { subject: 'CSV exports are here', preview: 'Get your reports', labels: 'Download CSV', plain: corrected, html: corrected };

test('the same body passes before the slip, fails after the slip and clears with approved copy', () => {
  const old = { ...email, html: original, plain: original, subject: 'CSV and PDF' };
  assert.equal(checkInbox(record, old, baseline).ready, true);
  const hold = checkInbox(record, old, simulated);
  assert.equal(hold.ready, false);
  assert.equal(hold.expected, corrected);
  assert.equal(hold.corrections[0].failures[0].issueKey, 'SAMPLE-2');
  assert.equal(checkInbox(record, email, simulated).ready, true);
});

test('each hidden or alternate surface independently blocks a clean-looking email', () => {
  for (const part of Object.keys(email)) {
    const hold = checkInbox(record, { ...email, [part]: 'Try P\u200bＤf today' }, simulated);
    assert.equal(hold.ready, false);
    assert.deepEqual(hold.rows.filter(row => row.reason).map(row => row.part), [part]);
    assert.match(hold.rows.find(row => row.part === part).reason, /pdf/i);
  }
  assert.equal(checkInbox(record, { ...email, subject: 'New PDFium update' }, simulated).ready, true);
});

test('checks every body, retaining punctuation and allowing HTML layout whitespace', () => {
  assert.equal(checkInbox(record, { ...email, html: '  ' + corrected.replace(' ', '\n') }, simulated).ready, true);
  for (const bad of [corrected + ' Extra promise.', '', corrected.slice(0, -1)]) {
    assert.equal(checkInbox(record, { ...email, plain: bad }, simulated).ready, false);
    assert.equal(checkInbox(record, { ...email, html: bad }, simulated).ready, false);
  }
  assert.throws(() => checkInbox(record, {subject: 'Update'}, simulated), /readable body/);
});

test('incomplete evidence, missing approvals, and a second slip cannot clear the file', async () => {
  for (const scenario of ['both-slip', 'pdf-unavailable']) {
    const result = checkInbox(record, email, (await rehearseRelease(scenario)).simulated);
    assert.equal(result.ready, false);
    assert.equal(result.expected, undefined);
  }
  assert.throws(() => checkInbox(record, email, { ...simulated, nextCursor: 'more' }), /complete/);
  assert.equal(checkInbox(record, email, { ...simulated, approved: [] }).ready, false);
});

test('quotes the stale preview and distinguishes unchanged copy from a checked fallback', () => {
  const result = checkInbox(record, { ...email, preview: 'Your PDFs are ready' }, simulated);
  assert.equal(result.rows.find(row => row.part === 'preview').reason, 'Review “Your PDFs are ready”');
  const first = checkInbox(record, {subject:'Welcome', plain:original}, baseline);
  assert.match(first.reason, /only the body/);
  const late = checkInbox(recordLaunchDraft(corrected, simulated), { ...email, preview:'Get PDF' }, simulated);
  assert.equal(late.ready, false);
  assert.match(late.reason, /already used a fallback/);
});
