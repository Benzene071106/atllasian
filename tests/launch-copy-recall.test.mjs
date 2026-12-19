import assert from 'node:assert/strict';
import { test } from 'node:test';
import { locateCopyCorrections } from '../src/launch-copy-recall.mjs';
import { rehearseRelease } from '../src/release-rehearsal.mjs';

const phrase = 'CSV and PDF exports are available at launch.';
const drafts = [
  { channel: 'Release notes', text: 'Analytics v2.0\r\n  ' + phrase + '\r\n' + phrase },
  { channel: 'Sales email', text: 'Looking ahead: ' + phrase },
  { channel: 'Help center', text: 'Export options are documented here.' }
];

test('recall finds every occurrence and drafts only exact standalone corrections', async () => {
  const { baseline, simulated } = await rehearseRelease('pdf-slips');
  const [notes, email, help] = locateCopyCorrections(drafts, baseline, simulated);
  assert.deepEqual(notes.corrections.map(item => item.line), [2, 3]);
  assert.deepEqual(notes.corrections.map(item => item.replacement), [
    'CSV export is available at launch.', 'CSV export is available at launch.'
  ]);
  assert.deepEqual(notes.corrections[0].supportingIssues, ['SAMPLE-1']);
  assert.equal(notes.corrections[0].failures[0].issueKey, 'SAMPLE-2');
  assert.equal(email.corrections[0].reason, 'Review wording in context');
  assert.equal(email.corrections[0].replacement, undefined);
  assert.deepEqual(help, { channel: 'Help center', matched: 0, corrections: [] });
});

test('unchanged wording remains valid, and unknown or failing evidence never produces a replacement', async () => {
  for (const scenario of ['ready', 'both-slip', 'pdf-unavailable']) {
    const { baseline, simulated } = await rehearseRelease(scenario);
    const [notes] = locateCopyCorrections(drafts, baseline, simulated);
    assert.equal(notes.matched, 2);
    assert.equal(notes.corrections.length, scenario === 'ready' ? 0 : 2);
    assert.ok(notes.corrections.every(item => !item.replacement));
  }
});

test('wrong releases, partial batches, and fallback revisions are rejected or held for review', async () => {
  const { baseline, simulated } = await rehearseRelease('pdf-slips');
  assert.throws(() => locateCopyCorrections(drafts, baseline, { ...simulated, releaseId: 'other' }));
  assert.throws(() => locateCopyCorrections(drafts, baseline, { ...simulated, nextCursor: 'more' }));
  const item = simulated.approved[0];
  const oldRevision = { ...simulated, approved: [{ ...item, fallbackFor: { ...item.fallbackFor, revision: 99 } }] };
  assert.equal(locateCopyCorrections(drafts, baseline, oldRevision)[0].corrections[0].replacement, undefined);
});
