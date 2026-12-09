import { createClaim, transition } from './workflow.mjs';
import { verify } from './verification.mjs';
import { collectEvidence } from './jira.mjs';
import { randomUUID } from 'node:crypto';

const ensure = (condition, message) => { if (!condition) throw new Error(message); };
const safeId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value);
const unique = values => [...new Set(values)];
const summary = claim => ({ id:claim.id,workspaceId:claim.workspaceId,wording:claim.wording,version:claim.version,revisionNumber:claim.revisionNumber,approvalState:claim.approvalState,verificationState:claim.verification.state,updatedAt:claim.updatedAt });

// The repository must provide atomic insert and compareAndSet operations.
// An in-memory implementation is for tests only; never use it in deployed Forge.
// actorId and requestIssue must be obtained from the authenticated server context.
export function createClaimService({repository,requestIssue,actorId,clock=()=>new Date().toISOString(),newId=randomUUID}) {
  ensure(typeof actorId === 'string' && actorId.trim(), 'Authentication required');
  async function workspace(id) {
    ensure(safeId(id),'Invalid workspace ID');
    const w = await repository.getWorkspace(id);
    ensure(w && w.id === id && Array.isArray(w.memberIds) && w.memberIds.includes(actorId),'Workspace not accessible');
    return w;
  }
  async function accessible(requirements) {
    ensure(Array.isArray(requirements) && requirements.length>0 && requirements.length<=40,'Invalid requirements');
    ensure(requirements.every(r=>r && typeof r.issueId==='string' && /^[0-9]+$/.test(r.issueId) && r.issueId.length<=32),'Use stable Jira issue IDs');
    const evidence=await collectEvidence(requestIssue,requirements);
    ensure(unique(requirements.map(r=>r.issueId)).every(id=>evidence.has(id)),'Jira evidence unavailable or inaccessible');
    return evidence;
  }
  async function load(workspaceId,claimId) {
    const w=await workspace(workspaceId);
    ensure(safeId(claimId),'Invalid claim ID');
    const c=await repository.getClaim(workspaceId,claimId);
    ensure(c && c.workspaceId===workspaceId && c.id===claimId,'Claim not accessible');
    return {w,c};
  }
  return {
    async create({workspaceId,wording,requirements}) {
      const w=await workspace(workspaceId);
      ensure(Array.isArray(w.authorIds) && w.authorIds.includes(actorId),'Author required');
      const c=createClaim({id:newId(),workspaceId,authorId:actorId,wording,requirements},clock());
      await accessible(c.requirements);
      ensure(await repository.insertClaim(c),'Claim ID collision');
      return summary(c);
    },
    async get({workspaceId,claimId}) {
      const {c}=await load(workspaceId,claimId);
      const evidence = await accessible(c.requirements);
      const live = verify(c.requirements,evidence);
      return {...summary(c),storedApprovalState:c.approvalState,approvalState:c.approvalState==='APPROVED' && live.state!=='PASS'?'NEEDS_REVIEW':c.approvalState,verificationState:live.state,requirements:structuredClone(c.requirements),verification:live,authorId:c.authorId};
    },
    async command({workspaceId,claimId,action,expectedVersion,wording,requirements}) {
      const {w,c}=await load(workspaceId,claimId);
      ensure(expectedVersion===c.version,'Stale claim version');
      const author=c.authorId===actorId && w.authorIds?.includes(actorId);
      const reviewer=c.authorId!==actorId && w.reviewerIds?.includes(actorId);
      const allowed=action==='RECHECK' ? author||reviewer : ['REVISE','SUBMIT','ARCHIVE'].includes(action) ? author : ['APPROVE','REJECT'].includes(action) ? reviewer : false;
      ensure(allowed,'Action not authorized');
      ensure(c.approvalState!=='ARCHIVED','Claim archived');
      const now=clock();
      let evidence;
      if(action==='RECHECK') {
        // Unavailable evidence must invalidate rather than leave a stale approval active.
        evidence=await collectEvidence(requestIssue,c.requirements);
      } else {
        evidence=await accessible(c.requirements);
        if(action==='REVISE') {
          // Validate new revision before fetching any new Jira IDs.
          const revised=transition(c,{action,expectedVersion,wording,requirements},{actorId,reviewerIds:w.reviewerIds,evidence,now});
          await accessible(revised.requirements);
        }
      }
      const next=transition(c,{action,expectedVersion,wording,requirements},{actorId,reviewerIds:w.reviewerIds,evidence,now});
      if(next.version!==c.version) ensure(await repository.compareAndSet(workspaceId,claimId,c.version,next),'Concurrent update; reload claim');
      // Do not expose historical or current evidence values when a Jira read fails.
      return {id:next.id,version:next.version,approvalState:next.approvalState,verificationState:next.verification.state};
    }
  };
}
