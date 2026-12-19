import { readCompleteSendCopy } from './send-copy-batch.mjs';
import { validSlipIssueKey } from './release-slip-rehearsal.mjs';
import { contingencyPlan } from './rovo-contingency-plan.mjs';

export function createLaunchCopyAction(services) {
  return async (payload, context) => {
    const workspaceId = payload?.workspaceId;
    const claimId = payload?.claimId;
    const slipIssueKey = payload?.slipIssueKey;
    const comparisonMode = payload?.comparisonMode;
    const accountId = context?.principal?.accountId ?? context?.accountId;
    if (typeof accountId !== 'string' || !accountId) {
      return { status: 'HOLD', reason: 'Rovo did not provide a signed-in user.' };
    }
    if (typeof workspaceId !== 'string' || !/^[\w-]{1,100}$/.test(workspaceId)) {
      return { status: 'HOLD', reason: 'Use the exact Launch Proof workspace ID.' };
    }
    if (claimId !== undefined && (typeof claimId !== 'string' || !/^[\w-]{1,100}$/.test(claimId))) {
      return { status: 'HOLD', reason: 'Use the exact Launch Proof claim ID.' };
    }
    if (slipIssueKey !== undefined && (!claimId || !validSlipIssueKey(slipIssueKey))) {
      return { status: 'HOLD', reason: 'A rehearsal requires the exact primary claim ID and one Jira issue key.' };
    }
    if (comparisonMode !== undefined && (comparisonMode !== 'all' || !claimId || slipIssueKey !== undefined)) {
      return {status:'HOLD',reason:'A contingency review needs the exact primary claim ID and comparisonMode all.'};
    }

    try {
      const { workspaces, claims } = services({ accountId });
      const { pageId } = await workspaces.get(workspaceId);
      const activePage = payload.context?.confluence?.contentId;
      if (activePage != null && activePage !== pageId) {
        return { status: 'HOLD', reason: 'Open the Confluence page linked to this workspace.' };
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
