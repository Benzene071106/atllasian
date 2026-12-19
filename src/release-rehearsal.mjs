import { createClaimService } from './claim-service.mjs';

const workspace = {
  id: 'rehearsal', pageId: '1', targetReleaseId: '20',
  memberIds: ['sample-author', 'sample-reviewer'],
  authorIds: ['sample-author'], reviewerIds: ['sample-reviewer']
};
const requirements = (...issues) => issues.flatMap(issueId => [
  { id: issueId + '-status', issueId, field: 'status', expected: '3' },
  { id: issueId + '-release', issueId, field: 'fixVersion', expected: '20' }
]);

export async function rehearseRelease(scenario) {
  if (!['ready', 'pdf-slips', 'both-slip', 'pdf-unavailable'].includes(scenario)) {
    throw Error('Invalid rehearsal scenario');
  }
  // Request-local fixture. Neither adapter can read or write tenant data.
  const claims = new Map();
  let sequence = 0;
  const repository = {
    getWorkspace: async () => workspace,
    listClaimIds: async () => ({ ids: [...claims.keys()] }),
    getClaim: async (_, claimId) => structuredClone(claims.get(claimId)),
    insertClaim: async claim => {
      if (claims.has(claim.id)) return false;
      claims.set(claim.id, structuredClone(claim));
      return true;
    },
    compareAndSet: async (_, claimId, version, claim) => {
      if (claims.get(claimId)?.version !== version) return false;
      claims.set(claimId, structuredClone(claim));
      return true;
    }
  };
  let condition = 'ready';
  const requestIssue = async id => {
    if (id === '2' && condition === 'pdf-unavailable') return { ok: false, status: 404 };
    const slipped = condition === 'both-slip' || (id === '2' && condition === 'pdf-slips');
    const issue = { id, key: 'SAMPLE-' + id, fields: {
      status: { id: '3', name: 'Done' },
      fixVersions: [{ id: slipped ? '21' : '20', name: slipped ? '2.1' : '2.0' }]
    }};
    return { ok: true, json: async () => issue };
  };
  const service = actorId => createClaimService({
    actorId, repository, requestIssue, newId: () => 'sample-' + ++sequence,
    clock: () => '2026-12-18T00:00:00.000Z'
  });
  const author = service('sample-author');
  const reviewer = service('sample-reviewer');
  const workspaceId = workspace.id;
  async function approve(claim) {
    const ref = { workspaceId, claimId: claim.id };
    await author.command({ ...ref, action: 'SUBMIT', expectedVersion: claim.version });
    await reviewer.command({ ...ref, action: 'APPROVE', expectedVersion: claim.version + 1 });
  }
  const primary = await author.create({
    workspaceId, wording: 'CSV and PDF exports are available at launch.',
    requirements: requirements('1', '2')
  });
  await approve(primary);
  await approve(await author.create({
    workspaceId, wording: 'CSV export is available at launch.', requirements: requirements('1'),
    fallbackFor: { claimId: primary.id, revision: primary.revisionNumber }
  }));
  const check = () => author.launchCopy({ workspaceId, pageId: workspace.pageId });
  const baseline = await check();
  condition = scenario;
  return { baseline, simulated: await check() };
}
