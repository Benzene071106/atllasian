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
      const {w,c}=await load(workspaceId,claimId);
      let evidence;
      try { evidence=await accessible(c.requirements); }
      catch(e){
        if(e.message==='Jira evidence unavailable or inaccessible'&&c.authorId===actorId&&w.authorIds?.includes(actorId)){
          return {id:c.id,workspaceId:c.workspaceId,version:c.version,authorId:c.authorId,unavailable:true,recoveryAllowed:c.approvalState!=='ARCHIVED'};
        }
        throw e;
      }
      const live = verify(c.requirements,evidence);
      let current=c;
      const canRecheck=(c.authorId===actorId&&w.authorIds?.includes(actorId))||(c.authorId!==actorId&&w.reviewerIds?.includes(actorId));
      if(canRecheck&&['APPROVED','PENDING_REVIEW'].includes(c.approvalState)&&live.state==='FAIL'){
        current=transition(c,{action:'RECHECK',expectedVersion:c.version},{actorId,reviewerIds:w.reviewerIds,evidence,now:clock()});
        ensure(await repository.compareAndSet(workspaceId,claimId,c.version,current),'Concurrent update; reload claim');
      }
      return {...summary(current),storedApprovalState:current.approvalState,approvalState:current.approvalState==='APPROVED' && live.state!=='PASS'?'NEEDS_REVIEW':current.approvalState,verificationState:live.state,requirements:structuredClone(current.requirements),verification:live,authorId:current.authorId,audit:current.audit.map(({version,action,actorId,at,before,after,revisionNumber})=>({version,action,actorId,at,before,after,revisionNumber}))};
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
      // User-specific access loss must not mutate shared approval state. The trusted monitor handles unavailable app evidence.
      let next;
      if(action==='REVISE'){
        // Author can replace deleted or inaccessible links without reading old evidence.
        // Old wording/history is not returned; the replacement is an unapproved revision.
        next=transition(c,{action,expectedVersion,wording,requirements},{actorId,reviewerIds:w.reviewerIds,evidence:new Map(),now});
        await accessible(next.requirements);
      } else {
        const evidence=action==='ARCHIVE'?new Map():await accessible(c.requirements);
        next=transition(c,{action,expectedVersion,wording,requirements},{actorId,reviewerIds:w.reviewerIds,evidence,now});
      }
      if(next.version!==c.version) ensure(await repository.compareAndSet(workspaceId,claimId,c.version,next),'Concurrent update; reload claim');
      // Do not expose historical or current evidence values when a Jira read fails.
      return {id:next.id,version:next.version,approvalState:next.approvalState,verificationState:next.verification.state};
    }
  };
}
