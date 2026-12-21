import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claimBadge, evidenceBadge } from '../static/frontend/claim-badge.mjs';

test('badges say Approved, Held or Needs review, and every held state says what happens next', () => {
  assert.deepEqual(claimBadge('APPROVED', 'PASS'), { tone: 'pass', text: 'Approved' });
  assert.match(claimBadge('APPROVED', 'UNKNOWN').next, /could not be read/);
  for (const [a, v] of [['APPROVED', 'FAIL'], ['NEEDS_REVIEW', 'PASS']]) {
    const b = claimBadge(a, v);
    assert.equal(b.text, 'Held'); assert.equal(b.tone, 'fail'); assert.match(b.next, /re-approves/);
  }
  assert.equal(claimBadge('PENDING_REVIEW', 'PASS').text, 'Needs review');
  for (const a of ['PENDING_REVIEW', 'REJECTED', 'DRAFT', undefined]) assert.ok(claimBadge(a, 'PASS').next);
  assert.equal(evidenceBadge('FAIL').text, 'Jira changed');
  assert.equal(evidenceBadge(undefined).text, 'Jira not checked');
});
