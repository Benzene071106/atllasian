import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLaunchCopyAction } from '../src/rovo-launch-copy.mjs';

const context = { principal: { accountId: 'reviewer' }, accountId: 'legacy' };
const payload = { workspaceId: 'launch', context: { confluence: { contentId: '123' } } };
const page = { releaseId: '20', checkedAt: '2026-12-18T00:00:00.000Z', approved: [], withheld: [] };
const fallback = { claimId: 'csv', wording: 'CSV export is available.', issueKeys: ['QA-1'],
  fallbackEmail: { subject: 'Reporting update', preview: 'Download CSV reports', plain: 'CSV export is available.' },
  fallbackFor: { claimId: 'pdf', failures: [{ issueKey: 'QA-2', field: 'fixVersion', expected: '20', actual: ['21'] }] } };

test('returns only checked wording and evidence from every page', async () => {
  const cursors = [];
  const action = createLaunchCopyAction(ctx => {
    assert.deepEqual(ctx, { accountId: 'reviewer' });
    return {
      workspaces: { get: async id => { assert.equal(id, 'launch'); return { pageId: '123' }; } },
      claims: { launchCopy: async ({ workspaceId, pageId, cursor }) => {
        assert.equal(workspaceId, 'launch');
        assert.equal(pageId, '123');
        cursors.push(cursor);
        return cursor ? { ...page, withheld: [{ claimId: 'other', wording: 'private', reason: 'Evidence unavailable' }] }
          : { ...page, approved: [fallback], nextCursor: 'page2' };
      } }
    };
  });
  const result = await action(payload, context);
  assert.deepEqual(cursors, [undefined, 'page2']);
  assert.equal(result.status, 'PARTIAL');
  assert.equal(result.approved[0].wording, fallback.wording);
  assert.equal(result.approved[0].changedEvidence[0].issueKey, 'QA-2');
  assert.equal(result.approved[0].approvedEmail, undefined);
  assert.equal(JSON.stringify(result).includes('private'), false);
});

test('holds on unavailable, unauthorized, wrong page, and incomplete data', async () => {
  const never = () => assert.fail('Unexpected evidence read');
  const denied = createLaunchCopyAction(() => ({
    workspaces: { get: async () => { throw Error('Private'); } }, claims: { launchCopy: never }
  }));
  assert.equal((await denied(payload, context)).status, 'HOLD');
  const locked = createLaunchCopyAction(() => ({
    workspaces: { get: async () => ({ pageId: '456' }) }, claims: { launchCopy: never }
  }));
  assert.equal((await locked(payload, context)).status, 'HOLD');
  const unauthenticated = createLaunchCopyAction(never);
  assert.equal((await unauthenticated({ ...payload, accountId: 'forged', context: { accountId: 'forged' } }, {})).status, 'HOLD');
  const incomplete = createLaunchCopyAction(() => ({
    workspaces: { get: async () => ({ pageId: '123' }) },
    claims: { launchCopy: async () => ({ ...page, approved: [fallback], nextCursor: 'loop' }) }
  }));
  const result = await incomplete(payload, context);
  assert.equal(result.status, 'HOLD');
  assert.equal(result.approved, undefined);
});

test('scopes a contextual Rovo check to the supplied claim and rejects malformed IDs', async () => {
  let called = 0;
  const action = createLaunchCopyAction(() => ({
    workspaces: { get: async () => ({ pageId: '123' }) },
    claims: { launchCopy: async query => {
      called++;
      assert.equal(query.claimId, 'pdf');
      return { ...page, approved: [fallback] };
    } }
  }));
  const approved = await action({ ...payload, claimId: 'pdf' }, context);
  assert.equal(approved.approved[0].wording, fallback.wording);
  assert.deepEqual(approved.approved[0].approvedEmail, {
    subject: 'Reporting update', preview: 'Download CSV reports'
  });
  assert.equal((await action({ ...payload, claimId: '../pdf' }, context)).status, 'HOLD');
  assert.equal(called, 1);
});

test('returns no email fields when the selected claim is held or lacks an approved fallback email', async () => {
  const action = entry => createLaunchCopyAction(() => ({
    workspaces: { get: async () => ({ pageId: '123' }) },
    claims: { launchCopy: async () => ({ ...page, ...entry }) }
  }));
  const selected = { ...payload, claimId: 'pdf' };
  const hold = await action({ withheld: [{ claimId: 'pdf', reason: 'Reviewer approval required' }] })(selected, context);
  assert.equal(hold.status, 'HOLD');
  assert.deepEqual(hold.approved, []);
  const legacy = await action({ approved: [{ ...fallback, fallbackEmail: undefined }] })(selected, context);
  assert.equal(legacy.approved[0].approvedEmail, undefined);
});
