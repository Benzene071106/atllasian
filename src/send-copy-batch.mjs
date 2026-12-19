import { withDeadline } from './jira.mjs';

export async function readCompleteSendCopy(readPage, { timeoutMs = 20000, maxPages = 20 } = {}) {
  const deadline = Date.now() + timeoutMs;
  const cursors = new Set();
  const claims = new Set();
  const approved = [];
  const withheld = [];
  let releaseId;
  let checkedAt;
  let cursor;

  for (let pageNumber = 0; pageNumber < maxPages; pageNumber++) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw Error('The release check timed out. Try again.');
    const page = await withDeadline(() => readPage(cursor), remaining);
    if (typeof page?.releaseId !== 'string' || !page.releaseId ||
        !Array.isArray(page.approved) || !Array.isArray(page.withheld) ||
        !Number.isFinite(Date.parse(page.checkedAt))) {
      throw Error('Jira evidence could not be checked completely.');
    }
    if (releaseId !== undefined && releaseId !== page.releaseId) {
      throw Error('The release changed during the check. Try again.');
    }
    for (const item of [...page.approved, ...page.withheld]) {
      const id = item?.fallbackFor?.claimId ?? item?.claimId;
      if (!id || claims.has(id)) throw Error('The claim list changed during the check. Try again.');
      claims.add(id);
    }
    releaseId = page.releaseId;
    if (!checkedAt || Date.parse(page.checkedAt) < Date.parse(checkedAt)) checkedAt = page.checkedAt;
    approved.push(...page.approved);
    withheld.push(...page.withheld);

    if (page.nextCursor == null) return { releaseId, checkedAt, approved, withheld, nextCursor: null };
    if (typeof page.nextCursor !== 'string' || !page.nextCursor || cursors.has(page.nextCursor)) {
      throw Error('The claim list did not advance. Try again.');
    }
    cursors.add(page.nextCursor);
    cursor = page.nextCursor;
  }
  throw Error('This workspace has too many claims to verify in one send check.');
}
