import assert from 'node:assert/strict';
import { test } from 'node:test';
import { claimReviewPath, parseClaimReviewPath } from '../static/frontend/claim-review-link.mjs';

test('reviewer links round-trip the workspace and exact claim',()=>{
  assert.deepEqual(parseClaimReviewPath(claimReviewPath('workspace-1','fallback_2')),{
    workspaceId:'workspace-1',claimId:'fallback_2'
  });
  assert.equal(parseClaimReviewPath('/claim/workspace-1/a%2Fb'),null);
  assert.equal(parseClaimReviewPath('/claim/workspace-1/'),null);
  assert.throws(()=>claimReviewPath('workspace-1','../fallback'),/Invalid claim link/);
});
