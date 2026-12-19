import assert from 'node:assert/strict';
import { test } from 'node:test';
import { locateCopyCorrections } from '../src/launch-copy-recall.mjs';
import { recordLaunchDraft, checkQueuedDraft } from '../src/launch-send-check.mjs';
import { readCompleteSendCopy } from '../src/send-copy-batch.mjs';
import { rehearseRelease } from '../src/release-rehearsal.mjs';

const csv = { claimId: 'csv', revision: 1, wording: 'CSV is ready.' };
const pdf = { claimId: 'pdf', revision: 1, wording: 'PDF is included.\r\nExports are available.' };
const page = (approved = [], extra = {}) => ({
  releaseId: '20', checkedAt: '2026-12-17T08:00:00Z', approved, withheld: [], ...extra
});

test('a stale multi-line claim can never clear beside a valid CSV claim', () => {
  const body = csv.wording + '\n' + pdf.wording.replaceAll('\r\n', '\n');
  const before = page([csv, pdf]);
  const after = page([csv], { withheld: [{ claimId: 'pdf', reason: 'Jira evidence no longer matches' }] });
  const record = recordLaunchDraft(body, before);
  assert.equal(checkQueuedDraft(record, body, before).ready, true);
  const [draft] = locateCopyCorrections([{ channel: 'Launch email', text: body }], before, after);
  assert.equal(draft.matched, 2);
  assert.equal(draft.corrections[0].line, 2);
  assert.equal(draft.corrections[0].reason, 'Review multi-line wording in context');
  assert.equal(checkQueuedDraft(record, body, after).ready, false);
});

test('a complete send check includes every page and the oldest evidence timestamp', async () => {
  const seen = [];
  const combined = await readCompleteSendCopy(async cursor => {
    seen.push(cursor);
    return cursor ? page([pdf], { checkedAt:'2026-12-17T08:00:01Z' }) : page([csv], {nextCursor:'next'});
  });
  assert.deepEqual(seen, [undefined, 'next']);
  assert.deepEqual(combined.approved, [csv, pdf]);
  assert.equal(combined.checkedAt, '2026-12-17T08:00:00Z');
  assert.equal(combined.nextCursor, null);
  assert.equal(checkQueuedDraft(recordLaunchDraft(csv.wording, combined), csv.wording, combined).ready, true);
});

test('stale, mixed, duplicate and malformed pages fail closed', async () => {
  const first = page([csv], {nextCursor:'next'});
  for (const [second, message] of [
    [page([], {nextCursor:'next'}), /did not advance/],
    [page([pdf], {releaseId:'other'}), /release changed/],
    [page([csv]), /claim list changed/],
    [page([], {checkedAt:'invalid'}), /could not be checked completely/],
    [page([], {withheld:[{claimId:'csv'}]}), /claim list changed/]
  ]) {
    await assert.rejects(readCompleteSendCopy(async cursor => cursor ? second : first), message);
  }
  await assert.rejects(readCompleteSendCopy(async () => first, {maxPages:1}), /too many claims/);
  await assert.rejects(readCompleteSendCopy(async cursor => {
    if (cursor) throw Error('Workspace not accessible');
    return first;
  }), /Workspace not accessible/);
});

test('a hung request times out without reusing its partial result', async () => {
  const call = readCompleteSendCopy(() => new Promise(() => {}), {timeoutMs:25});
  await assert.rejects(call, /timed out/);
});

test('25,000 seeded queued-email combinations match the release-state oracle', async () => {
  const scenarios = await Promise.all(['ready','pdf-slips','both-slip','pdf-unavailable'].map(rehearseRelease));
  let seed = 251217;
  const pick = size => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 16) % size;
  for (let n = 0; n < 25000; n++) {
    const scenario = pick(4);
    const variant = pick(3);
    const { baseline, simulated } = scenarios[scenario];
    const original = baseline.approved[0].wording;
    const corrected = 'CSV export is available at launch.';
    const lineEnding = pick(2) ? '\n' : '\r\n';
    const prefix = 'Analytics update ' + n + lineEnding + '  ';
    const suffix = lineEnding + 'See the launch brief.';
    const record = recordLaunchDraft(prefix + original + suffix, baseline);
    const queued = prefix + [original, corrected, corrected + ' Extra claim.'][variant] + suffix;
    const expected = (scenario === 0 && variant === 0) || (scenario === 1 && variant === 1);
    assert.equal(checkQueuedDraft(record, queued, simulated).ready, expected, 'scenario ' + scenario + ', draft ' + n);
  }
});
