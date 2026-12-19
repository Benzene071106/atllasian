import assert from 'node:assert/strict';
import { test } from 'node:test';
import { recordLaunchDraft, checkQueuedDraft } from '../src/launch-send-check.mjs';
import { rehearseRelease } from '../src/release-rehearsal.mjs';

const original = 'Analytics v2.0\r\n  CSV and PDF exports are available at launch.\r\nThanks for trying it!';
const corrected = original.replace('CSV and PDF exports are', 'CSV export is');

test('a late PDF slip holds the queued email until the exact approved wording replaces it', async () => {
  const { baseline, simulated } = await rehearseRelease('pdf-slips');
  const record = recordLaunchDraft(original, baseline);
  const stale = checkQueuedDraft(record, original, simulated);
  assert.equal(stale.ready, false);
  assert.match(stale.reason, /line 2/);
  assert.equal(stale.expected, corrected.replaceAll('\r\n', '\n'));
  assert.equal(checkQueuedDraft(record, corrected, simulated).ready, true);
  const edited = checkQueuedDraft(record, corrected.replace('Thanks for trying it!', 'PDF returns next week.'), simulated);
  assert.equal(edited.ready, false);
  assert.match(edited.reason, /line 3/);
});

test('a second slip or unreadable evidence withdraws the ready verdict', async () => {
  for (const scenario of ['both-slip', 'pdf-unavailable']) {
    const { baseline, simulated } = await rehearseRelease(scenario);
    const result = checkQueuedDraft(recordLaunchDraft(original, baseline), corrected, simulated);
    assert.equal(result.ready, false);
    assert.equal(result.expected, undefined);
  }
});

test('exact matching accepts line-ending changes and refuses unchecked mail additions', async () => {
  const { baseline, simulated } = await rehearseRelease('ready');
  const record = recordLaunchDraft(original, baseline);
  assert.equal(checkQueuedDraft(record, original.replaceAll('\r\n', '\n'), simulated).ready, true);
  const added = checkQueuedDraft(record, original + '\r\nOne more promise.', simulated);
  assert.equal(added.ready, false);
  assert.match(added.reason, /line 4/);
  assert.throws(() => recordLaunchDraft('Nothing registered.', baseline));
  assert.throws(() => recordLaunchDraft(original, { ...baseline, nextCursor: 'more' }));
});

test('an embedded occurrence remains a manual edit even when another line can be replaced', async () => {
  const { baseline, simulated } = await rehearseRelease('pdf-slips');
  const mixed = original + '\nSales note: CSV and PDF exports are available at launch.';
  assert.equal(checkQueuedDraft(recordLaunchDraft(mixed, baseline), corrected, simulated).expected, undefined);
});
