const normalize = text => text.replace(/\r\n?/g, '\n');
const failedChecks = ({ fallback, withheld }) => fallback?.fallbackFor.failures ?? withheld?.failures ?? [];

// Both batches come from Launch Proof's page-bound copy service.
export function locateCopyCorrections(drafts, previous, current) {
  if (previous.releaseId !== current.releaseId || previous.nextCursor || current.nextCursor) {
    throw Error('Use complete copy results for the same release.');
  }
  const candidates = previous.approved.map(old => {
    const stillApproved = current.approved.some(item =>
      item.claimId === old.claimId && item.wording === old.wording);
    const fallback = current.approved.find(item =>
      item.fallbackFor?.claimId === old.claimId && item.fallbackFor.revision === old.revision);
    const withheld = current.withheld.find(item => item.claimId === old.claimId);
    return { wording: normalize(old.wording), stillApproved, fallback, withheld };
  });
  const singleLine = candidates.filter(item => !item.wording.includes('\n'));
  const multiLine = candidates.filter(item => item.wording.includes('\n'));

  return drafts.map(({ channel, text }) => {
    let matched = 0;
    const corrections = [];
    const draft = normalize(text);
    for (const [index, original] of draft.split('\n').entries()) {
      const matches = singleLine.filter(({ wording }) => original.includes(wording));
      if (matches.length === 0) continue;
      matched++;
      const affected = matches.filter(match => !match.stillApproved);
      if (affected.length === 0) continue;
      const match = affected[0];
      const { wording, fallback, withheld } = match;
      const isolated = matches.length === 1 && original.trim() === wording;
      const replacement = isolated ? fallback?.wording : undefined;
      const reason = isolated
        ? (replacement ? 'Pre-approved fallback available' : withheld?.reason ?? 'Current approval needs review')
        : 'Review wording in context';
      corrections.push({
        line: index + 1, original, replacement, reason,
        failures: failedChecks(match), supportingIssues: replacement ? fallback.issueKeys : []
      });
    }

    // Preserve the draft's surrounding structure and send multi-line edits to review.
    for (const match of multiLine) {
      const { wording, stillApproved } = match;
      let start = draft.indexOf(wording);
      let previousStart = 0;
      let line = 1;
      while (start !== -1) {
        matched++;
        if (!stillApproved) {
          line += draft.slice(previousStart, start).split('\n').length - 1;
          previousStart = start;
          corrections.push({
            line, original: wording, reason: 'Review multi-line wording in context',
            failures: failedChecks(match), supportingIssues: []
          });
        }
        start = draft.indexOf(wording, start + wording.length);
      }
    }
    corrections.sort((a,b) => a.line - b.line);
    return { channel, matched, corrections };
  });
}
