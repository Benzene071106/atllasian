import { readCompleteSendCopy } from './send-copy-batch.mjs';
import { validSlipIssueKey } from './release-slip-rehearsal.mjs';
import { contingencyPlan } from './rovo-contingency-plan.mjs';

export function createLaunchCopyAction(services) {
  return async (payload, context) => {
    let workspaceId = payload?.workspaceId;
    let claimId = payload?.claimId;
    const slipIssueKey = payload?.slipIssueKey;
    const comparisonMode = payload?.comparisonMode;
    const accountId = context?.principal?.accountId ?? context?.accountId;
    if (typeof accountId !== 'string' || !accountId) {
      return { status: 'HOLD', reason: 'Rovo did not provide a signed-in user.' };
    }
    if (workspaceId !== undefined && (typeof workspaceId !== 'string' || !/^[\w-]{1,100}$/.test(workspaceId))) {
      return { status: 'HOLD', reason: 'Use the exact Launch Proof workspace ID.' };
    }
    if (claimId !== undefined && (typeof claimId !== 'string' || !/^[\w-]{1,100}$/.test(claimId))) {
      return { status: 'HOLD', reason: 'Use the exact Launch Proof claim ID.' };
    }
    if (slipIssueKey !== undefined && !validSlipIssueKey(slipIssueKey)) {
      return { status: 'HOLD', reason: 'A rehearsal requires the exact primary claim ID and one Jira issue key.' };
    }
    if (comparisonMode !== undefined && (comparisonMode !== 'all' || slipIssueKey !== undefined)) {
      return {status:'HOLD',reason:'A contingency review needs the exact primary claim ID and comparisonMode all.'};
    }

    try {
      const { workspaces, claims, primaryClaimId } = services({ accountId });
      const activePage = payload.context?.confluence?.contentId;
      if (workspaceId === undefined) {
        // Only workspaces this account can already open; never a guess across accounts.
        let mine = workspaces.mine ? await workspaces.mine(activePage != null ? { pageId: String(activePage) } : {}) : [];
        // Several workspaces: pick the single one that has approved wording right now. Reads only.
        if (mine.length > 1 && mine.length <= 5) {
          const live = [];
          await Promise.all(mine.map(async w => {
            try {
              const page = await claims.launchCopy({ workspaceId: w.id, pageId: w.pageId });
              if (page?.approved?.length) live.push(w);
            } catch { /* an unreadable workspace is never chosen */ }
          }));
          if (live.length === 1) mine = live;
        }
        if (mine.length !== 1) {
          return mine.length
            ? { status: 'HOLD', reason: 'More than one Launch Proof workspace matches. Ask the user to pick one by name, then call again with its id as workspaceId.',
                workspaces: mine.slice(0, 10).map(({ id, name }) => ({ id, name })) }
            : { status: 'HOLD', reason: 'Use the exact Launch Proof workspace ID.' };
        }
        workspaceId = mine[0].id;
      }
      const { pageId } = await workspaces.get(workspaceId);
      if (activePage != null && activePage !== pageId) {
        return { status: 'HOLD', reason: 'Open the Confluence page linked to this workspace.' };
      }
      if (claimId === undefined && (slipIssueKey !== undefined || comparisonMode !== undefined)) {
        claimId = primaryClaimId ? await primaryClaimId(workspaceId) : undefined;
        if (!claimId) {
          return { status: 'HOLD', reason: slipIssueKey !== undefined
            ? 'A rehearsal requires the exact primary claim ID and one Jira issue key.'
            : 'A contingency review needs the exact primary claim ID and comparisonMode all.' };
        }
      }
      if (comparisonMode === 'all') {
        return contingencyPlan(await claims.launchCopy({workspaceId,pageId,claimId,rehearseAll:true}));
      }
      if (slipIssueKey !== undefined) {
        const { rehearsal, checkedAt, releaseId } = await claims.launchCopy({ workspaceId, pageId, claimId, slipIssueKey });
        return { status: 'REHEARSAL_ONLY', checkedAt, releaseId, ...rehearsal };
      }
      const { approved, withheld, checkedAt, releaseId } = await readCompleteSendCopy(
        cursor => claims.launchCopy({ workspaceId, pageId, cursor, claimId })
      );

      return {
        status: approved.length ? (withheld.length ? 'PARTIAL' : 'APPROVED_COPY_AVAILABLE') : 'HOLD',
        checkedAt,
        releaseId,
        approved: approved.map(({ wording, issueKeys, fallbackFor, fallbackEmail }) => ({
          wording, issueKeys, replacesWithheldClaim: Boolean(fallbackFor),
          changedEvidence: fallbackFor?.failures,
          ...(claimId && fallbackFor?.claimId === claimId && fallbackEmail
            ? { approvedEmail: { subject: fallbackEmail.subject, preview: fallbackEmail.preview } }
            : {})
        })),
        withheld: withheld.map(({ reason, failures }) => ({ reason, failures }))
      };
    } catch {
      return { status: 'HOLD', reason: 'The workspace or its live evidence could not be verified.' };
    }
  };
}
