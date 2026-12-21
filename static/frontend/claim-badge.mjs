// One plain badge per claim, plus a "what happens next" line for every held state.
export function claimBadge(approvalState, verificationState) {
  if (approvalState === 'APPROVED' && verificationState === 'PASS') return {tone:'pass', text:'Approved'};
  if (approvalState === 'APPROVED' && verificationState !== 'PASS' && verificationState !== 'FAIL')
    return {tone:'fail', text:'Held', next:'Held because Jira could not be read. Check Jira access and reload. No re-approval is needed if Jira still matches.'};
  if (approvalState === 'NEEDS_REVIEW' || (approvalState === 'APPROVED' && verificationState !== 'PASS'))
    return {tone:'fail', text:'Held', next:'Held until the reviewer re-approves, the author revises it, or an approved fallback is used.'};
  if (approvalState === 'PENDING_REVIEW') return {tone:'warn', text:'Needs review', next:'Waiting for a different reviewer to approve.'};
  if (approvalState === 'REJECTED') return {tone:'fail', text:'Rejected', next:'Held. The author must revise it before review.'};
  if (approvalState === 'DRAFT') return {tone:'neutral', text:'Draft', next:'Not approved yet. Submit it for review.'};
  if (approvalState === 'ARCHIVED') return {tone:'neutral', text:'Archived'};
  return {tone:'neutral', text:'Unknown', next:'Held. Reload to check live Jira evidence.'};
}
export const evidenceBadge = state => state === 'PASS' ? {tone:'pass', text:'Jira matches'}
  : state === 'FAIL' ? {tone:'fail', text:'Jira changed'} : {tone:'neutral', text:'Jira not checked'};
