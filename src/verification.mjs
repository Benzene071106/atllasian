/** Evidence is a Map keyed by stable Jira issue ID. Missing evidence is unknown. */
export function verify(requirements, evidence) {
  if (!Array.isArray(requirements)) return {state:'UNKNOWN',results:[]};
  if (!(evidence instanceof Map)) evidence = new Map();
  const results = Array.from(requirements, r => {
    if (!r || typeof r !== 'object') return {requirementId:null,issueId:null,expected:null,actual:null,state:'UNKNOWN'};
    const issue = evidence.get(r.issueId);
    const actual = r.field === 'status' ? issue?.statusId : r.field === 'fixVersion' ? issue?.fixVersionIds : undefined;
    const valid = typeof r.expected === 'string' && r.expected.trim().length > 0 && ((r.field === 'status' && typeof actual === 'string' && actual.trim().length > 0) || (r.field === 'fixVersion' && Array.isArray(actual) && Array.from(actual).every(x => typeof x === 'string' && x.trim().length > 0)));
    const state = !valid ? 'UNKNOWN' : (Array.isArray(actual) ? actual.includes(r.expected) : actual === r.expected) ? 'PASS' : 'FAIL';
    return { requirementId: r.id, issueId: r.issueId, expected: r.expected, actual: actual ?? null, state };
  });
  return { state: results.some(r => r.state === 'FAIL') ? 'FAIL' : !results.length || results.some(r => r.state === 'UNKNOWN') ? 'UNKNOWN' : 'PASS', results };
}
export function recheck(claim, evidence) {
  if (claim.approvalState === 'ARCHIVED') return claim;
  const verification = verify(claim.requirements, evidence);
  const invalidated = claim.approvalState === 'APPROVED' && verification.state !== 'PASS';
  return { ...claim, verification, approvalState: invalidated ? 'NEEDS_REVIEW' : claim.approvalState, activeApprovalId: invalidated ? null : claim.activeApprovalId };
}
export function affectedClaims(claims, issueId) {
  return claims.filter(c => c.approvalState !== 'ARCHIVED' && c.requirements.some(r => r.issueId === issueId));
}
