export function releaseSlipPairs(issueKeys) {
  return issueKeys.flatMap((key, index) =>
    issueKeys.slice(index + 1).map(other => [key, other])
  );
}
