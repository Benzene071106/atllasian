// SAMPLE scenario for sites with no Launch Proof workspace, so Rovo can show what it does.
// Request-local and in memory: it never reads or writes tenant storage or calls Jira.
import { createClaimService } from './claim-service.mjs';

const workspace = {
  id: 'sample', name: 'SAMPLE: Reporting launch (not your data)', pageId: '1', targetReleaseId: '20',
  memberIds: ['sample-author', 'sample-reviewer'], authorIds: ['sample-author'], reviewerIds: ['sample-reviewer']
};
const requirements = (...ids) => ids.flatMap(issueId => [
  { id: issueId + '-status', issueId, field: 'status', expected: '3' },
  { id: issueId + '-release', issueId, field: 'fixVersion', expected: '20' }]);
const slipped = new Set(['2']);

export async function sampleServices() {
  const claims = new Map();
  let n = 0;
  const repository = {
    getWorkspace: async id => id === workspace.id ? structuredClone(workspace) : null,
    listClaimIds: async () => ({ ids: [...claims.keys()], nextCursor: null }),
    getClaim: async (_, id) => structuredClone(claims.get(id)),
    insertClaim: async c => { claims.set(c.id, structuredClone(c)); return true; },
    compareAndSet: async (_, id, v, c) => { claims.set(id, structuredClone(c)); return true; }
  };
  let ready = true;
  const requestIssue = async id => {
    const moved = !ready && slipped.has(id);
    return { ok: true, status: 200, json: async () => ({ id, key: 'SAMPLE-' + id, fields: {
      status: { id: '3', name: 'Done' }, fixVersions: [{ id: moved ? '21' : '20', name: moved ? '2.1' : '2.0' }] } }) };
  };
  const requestChangelog = async id => ({ ok: true, json: async () => ({ total: 1, values: slipped.has(id)
    ? [{ created: '2026-12-18T09:30:00.000Z', items: [{ fieldId: 'fixVersions', fromString: '2.0', toString: '2.1' }] }] : [] }) });
  const svc = actor => createClaimService({ repository, requestIssue, actorId: actor, newId: () => 'sample-' + ++n, clock: () => '2026-12-17T00:00:00.000Z' });
  const approve = async c => {
    const ref = { workspaceId: workspace.id, claimId: c.id };
    await svc('sample-author').command({ ...ref, action: 'SUBMIT', expectedVersion: c.version });
    await svc('sample-reviewer').command({ ...ref, action: 'APPROVE', expectedVersion: c.version + 1 });
  };
  const create = input => svc('sample-author').create({ workspaceId: workspace.id, ...input });
  const pdf = await create({ wording: 'CSV and PDF exports are available at launch.', requirements: requirements('1', '2') });
  await approve(pdf);
  await approve(await create({ wording: 'CSV export is available at launch.', requirements: requirements('1'), fallbackFor: { claimId: pdf.id, revision: 1 } }));
  await approve(await create({ wording: 'Scheduled reports are available at launch.', requirements: requirements('3', '4') }));
  ready = false; // SAMPLE-2 (PDF export) moved from release 2.0 to 2.1.
  const read = { getWorkspace: repository.getWorkspace, listClaimIds: repository.listClaimIds, getClaim: repository.getClaim };
  return {
    workspaces: { mine: async () => [{ id: workspace.id, name: workspace.name }], get: read.getWorkspace },
    repository: read, requestIssue, requestChangelog
  };
}
