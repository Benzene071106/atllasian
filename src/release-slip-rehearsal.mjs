export const validSlipIssueKey = value =>
  typeof value === 'string' && value.length <= 80 && /^[A-Z][A-Z0-9_]*-[0-9]+$/i.test(value);

export async function rehearseClaimSlip({ baseline, issueKey, issueKeys = [issueKey], readEvidence, recheck, releaseId }) {
  const result = (outcome, reason) => ({
    ...(issueKey === undefined ? {issueKeys} : {issueKey}), outcome, reason
  });
  if (!baseline?.wording || baseline.fallbackFor) {
    return result('BASELINE_HOLD', 'The primary claim must have current approval and passing Jira evidence.');
  }
  if (!issueKeys.every(key => baseline.issueKeys.includes(key))) {
    return result('ISSUE_OUTSIDE_CLAIM', 'Choose a Jira issue used by this claim.');
  }
  const projected = await recheck(async id => {
    const response = await readEvidence(id);
    if (!response.ok) return response;
    const issue = await response.json();
    if (!issueKeys.includes(issue.key)) return response;
    const fixVersions = issue.fields.fixVersions.filter(version => version.id !== releaseId);
    return { ...response, json: async () => ({ ...issue, fields: { ...issue.fields, fixVersions } }) };
  });
  if (!projected?.fallbackFor) {
    return result('HOLD', 'No fallback could be verified as usable for this slip. A fallback is usable only when it is approved and its own retained Jira evidence passes after the slip.');
  }
  return {
    ...(projected.fallbackEmail
      ? result('EMAIL_FALLBACK_READY', 'The exact fallback email has reviewer approval and its retained Jira evidence passes.')
      : result('COPY_ONLY', 'Fallback wording has approval. The exact email still needs reviewer approval.')),
    retainedIssueKeys: [...new Set(projected.issueKeys)].sort()
  };
}
