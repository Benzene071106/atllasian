const idPattern = /^[\w-]{1,100}$/;

export function claimReviewPath(workspaceId, claimId) {
  if (typeof workspaceId !== 'string' || typeof claimId !== 'string' ||
      !idPattern.test(workspaceId) || !idPattern.test(claimId)) throw Error('Invalid claim link');
  return `/claim/${workspaceId}/${claimId}`;
}

export function parseClaimReviewPath(path) {
  const match = /^\/claim\/([\w-]{1,100})\/([\w-]{1,100})\/?$/.exec(path);
  return match ? { workspaceId: match[1], claimId: match[2] } : null;
}
