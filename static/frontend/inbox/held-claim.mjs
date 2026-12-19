export function heldClaimId(result, record) {
  if (result.ready || result.corrections?.length !== 1) return undefined;
  const [correction] = result.corrections;
  if (!correction.failures.some(failure => failure.issueKey)) return undefined;
  const matches = record.copy.approved.filter(claim =>
    !claim.fallbackFor && claim.wording === correction.original.trim()
  );
  if (matches.length === 1) return matches[0].claimId;
}
