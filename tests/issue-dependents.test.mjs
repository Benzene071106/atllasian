import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countApprovedDependents } from '../src/issue-dependents.mjs';

const claim = (state, issueId = '100') => ({ approvalState: state, requirements: [
  { issueId, field: 'status', expected: 'done' }, { issueId, field: 'fixVersion', expected: '20' }] });
function repo(rows) {
  const asked = [];
  return { asked,
    async scanAffected(issueId, after, limit) {
      asked.push([issueId, after ?? null, limit]);
      const start = after ? rows.findIndex(r => r.ref.key === after) + 1 : 0;
      return rows.slice(start, start + limit).map(r => r.ref);
    },
    async getClaim(w, c) { const r = rows.find(x => x.ref.workspaceId === w && x.ref.claimId === c); if (r?.throws) throw Error('x'); return r?.claim; }
  };
}
const row = (i, c, extra = {}) => ({ ref: { key: 'claim:w:' + String(i).padStart(3, '0'), workspaceId: 'w', claimId: 'c' + i, ...extra }, claim: c });

test('counts only approved claims with release evidence on this issue', async () => {
  const r = repo([row(1, claim('APPROVED')), row(2, claim('PENDING_REVIEW')), row(3, claim('APPROVED', '200')),
    row(4, claim('APPROVED'), { invalid: true }), { ...row(5, null), throws: true }, row(6, claim('APPROVED'))]);
  assert.deepEqual(await countApprovedDependents(r, '100'), { approved: 2, complete: true });
  assert.equal(r.asked[0][0], '100');
});

test('pages through results and reports an incomplete count past the cap', async () => {
  const rows = Array.from({ length: 25 }, (_, i) => row(i, claim('APPROVED')));
  assert.deepEqual(await countApprovedDependents(repo(rows), '100'), { approved: 25, complete: true });
  const r = repo(rows);
  assert.deepEqual(await countApprovedDependents(r, '100', { maxPages: 2 }), { approved: 20, complete: false });
  assert.deepEqual(r.asked.map(a => a[1]), [null, 'claim:w:009']);
});

test('rejects a non-numeric issue ID before any storage read', async () => {
  const r = repo([]);
  await assert.rejects(countApprovedDependents(r, 'CN-1'), /Invalid Jira issue ID/);
  assert.equal(r.asked.length, 0);
});
