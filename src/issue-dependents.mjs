// Counts approved claims that depend on one Jira issue. Returns a count only:
// no wording, workspace names or IDs, because any issue viewer can see the panel.
export async function countApprovedDependents(repository, issueId, {maxPages = 5} = {}) {
  if (typeof issueId !== 'string' || !/^\d{1,32}$/.test(issueId)) throw Error('Invalid Jira issue ID');
  let approved = 0, after, complete = false;
  for (let page = 0; page < maxPages; page++) {
    const refs = await repository.scanAffected(issueId, after, 10);
    if (!refs.length) { complete = true; break; }
    for (const ref of refs) {
      after = ref.key;
      if (ref.invalid) continue;
      const c = await repository.getClaim(ref.workspaceId, ref.claimId).catch(() => null);
      if (c?.approvalState === 'APPROVED' && c.requirements?.some(r => r.issueId === issueId && r.field === 'fixVersion')) approved++;
    }
    if (refs.length < 10) { complete = true; break; }
  }
  return {approved, complete};
}
