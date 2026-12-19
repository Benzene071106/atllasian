const nextActions = {
  HOLD: 'Hold the launch email. Prepare a fallback and get reviewer approval.',
  COPY_ONLY: 'Get reviewer approval for the exact fallback email before scheduling.',
  EMAIL_FALLBACK_READY: 'Stage the reviewer-approved fallback. Run Inbox Proof at send time.'
};

export function rehearsalHandoff({rows,combined=[],checkedAt,releaseId},siteUrl) {
  const base = new URL(siteUrl);
  const issueLink = key => new URL('/browse/' + encodeURIComponent(key),base).href;
  const cases = scenarios => Object.keys(nextActions).flatMap(outcome => scenarios
    .filter(row => row.outcome === outcome)
    .map(row => `${(row.issueKeys ?? [row.issueKey]).map(key => `${key} · ${issueLink(key)}`).join(' + ')}\n${nextActions[outcome]}`));
  return [
    'Launch email contingency handoff',
    `Internal rehearsal for Jira release ${releaseId} · Checked ${checkedAt}`,
    'Recheck Jira if release scope changes.',
    'Single-issue scenarios',
    ...cases(rows),
    ...(combined.length ? ['Two-issue scenarios',...cases(combined)] : []),
    'Final step: Run Inbox Proof on the exact queued email at send time.'
  ].join('\n\n');
}
