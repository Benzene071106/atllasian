import { createClaim, transition } from './workflow.mjs';
import { verify } from './verification.mjs';
import { collectEvidence } from './jira.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { rehearseClaimSlip, validSlipIssueKey } from './release-slip-rehearsal.mjs';
import { releaseSlipPairs } from './release-slip-pairs.mjs';

const ensure = (condition, message) => { if (!condition) throw new Error(message); };
const safeId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value);
const unique = values => [...new Set(values)];
const summary = claim => ({ id:claim.id,workspaceId:claim.workspaceId,wording:claim.wording,version:claim.version,revisionNumber:claim.revisionNumber,approvalState:claim.approvalState,verificationState:claim.verification.state,updatedAt:claim.updatedAt,...(claim.fallbackFor?{fallbackFor:claim.fallbackFor,...(claim.fallbackEmail?{fallbackEmail:claim.fallbackEmail}:{})}:{}) });
export const fallbackId = (id, revision) => 'fallback-' + createHash('sha256').update(id + ':' + revision).digest('hex');
const evidenceKey = ({issueId,field,expected}) => JSON.stringify([issueId,field,expected]);
function retainsFewerIssues(primary, requirements) {
  const retained = new Set(requirements.map(item => item.issueId));
  const original = new Set(primary.requirements.map(item => item.issueId));
  if (!retained.size || retained.size >= original.size) return false;
  const expected = primary.requirements.filter(item => retained.has(item.issueId)).map(evidenceKey).sort();
  return JSON.stringify(expected) === JSON.stringify(requirements.map(evidenceKey).sort());
}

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

  async function fallbackPrimary(w, link) {
    ensure(link && safeId(link.claimId) && Number.isSafeInteger(link.revision) &&
      link.revision > 0,'Invalid fallback reference');
    const {c} = await load(w.id,link.claimId);
    ensure(!c.fallbackFor && c.revisionNumber === link.revision &&
      c.approvalState !== 'ARCHIVED','Fallback primary revision is no longer available');
    await accessible(c.requirements);
    return c;
  }

  async function fallbackDetails(w, claim) {
    if (claim.fallbackFor) {
      try {
        const primary = await fallbackPrimary(w,claim.fallbackFor);
        return {fallbackContext:{number:primary.revisionNumber,wording:primary.wording,requirements:primary.requirements}};
      } catch {
        return {fallbackContext:{unavailable:true}};
      }
    }
    if (claim.approvalState === 'ARCHIVED' || unique(claim.requirements.map(item => item.issueId)).length < 2) return {};
    const id = fallbackId(claim.id,claim.revisionNumber);
    const existing = await repository.getClaim(w.id,id);
    const linked = existing?.id === id && existing.fallbackFor?.claimId === claim.id &&
      existing.fallbackFor.revision === claim.revisionNumber;
    return {canCreateFallback:!linked,...(linked?{fallbackClaimId:id}:{})};
  }

  async function previousApproval(c, evidence) {
    const prior = c.approvals.findLast(decision => decision.decision === 'APPROVE' && decision.revisionNumber < c.revisionNumber);
    const revision = prior && c.revisions.find(item => item.number === prior.revisionNumber);
    if (!revision) return null;
    const additional = revision.requirements.filter(requirement => !evidence.has(requirement.issueId));
    if (additional.length) {
      try { await accessible(additional); }
      catch { return {unavailable:true}; }
    }
    return {number:revision.number, wording:revision.wording, ...(revision.fallbackEmail?{fallbackEmail:revision.fallbackEmail}:{}), requirements:structuredClone(revision.requirements), approvedAt:prior.at};
  }

  async function checkCopy(w, claimId, readEvidence, deadline, fallbackFor) {
    const withheld = reason => ({claimId, reason});
    const claim = await repository.getClaim(w.id,claimId);
    if (!claim || claim.id !== claimId || claim.workspaceId !== w.id) return withheld('Claim unavailable');
    if (fallbackFor) {
      if (claim.fallbackFor?.claimId !== fallbackFor.id || claim.fallbackFor.revision !== fallbackFor.revisionNumber ||
          !retainsFewerIssues(fallbackFor, claim.requirements)) return withheld('Fallback unavailable');
    } else if (claim.fallbackFor) {
      return null;
    }
    const prior = claim.approvals.findLast(decision => decision.decision === 'APPROVE' && decision.revisionNumber === claim.revisionNumber);
    if (!prior || !['APPROVED','NEEDS_REVIEW'].includes(claim.approvalState)) return withheld('Reviewer approval required');
    if (!claim.requirements.some(item => item.field === 'fixVersion') || claim.requirements.some(item => item.field === 'fixVersion' && item.expected !== w.targetReleaseId)) return withheld('Evidence does not match the workspace release');
    let evidence;
    try { evidence = await collectEvidence(readEvidence,claim.requirements,{deadline}); }
    catch { return withheld('Live Jira evidence is unavailable'); }
    const live = verify(claim.requirements,evidence);
    if (live.results.some(item => !evidence.has(item.issueId)) || live.state === 'UNKNOWN') return withheld('Live Jira evidence is unavailable');
    if (live.state === 'FAIL') {
      const failures = live.results.filter(item => item.state === 'FAIL').map(item => ({
        issueKey:evidence.get(item.issueId).key,
        field:claim.requirements.find(requirement => requirement.id === item.requirementId).field,
        expected:item.expected, actual:item.actual
      }));
      const blocked = {...withheld('Jira evidence no longer matches'),failures};
      if (fallbackFor || !failures.some(item => item.field === 'fixVersion')) return blocked;
      const replacement = await checkCopy(w, fallbackId(claim.id, claim.revisionNumber), readEvidence, deadline, claim);
      if (!replacement.wording) return blocked;
      return { ...replacement, fallbackFor:{claimId,revision:claim.revisionNumber,failures}, primaryVersion:claim.version };
    }
    if (claim.approvalState !== 'APPROVED' || claim.activeApprovalId !== prior.id || claim.wording !== prior.wording || JSON.stringify(claim.fallbackEmail) !== JSON.stringify(prior.fallbackEmail) || prior.evidence?.state !== 'PASS') return withheld('Reviewer approval required');
    return {claimId, version:claim.version, revision:claim.revisionNumber, approvalId:prior.id, wording:prior.wording, ...(fallbackFor && prior.fallbackEmail ? {fallbackEmail:prior.fallbackEmail} : {}), approvedAt:prior.at, issueKeys:[...evidence.values()].map(issue => issue.key)};
  }

  return {
    async listRehearsalIssues({workspaceId,claimId}) {
      const {c} = await load(workspaceId,claimId);
      ensure(!c.fallbackFor && c.approvalState !== 'ARCHIVED','Claim not accessible');
      const evidence = await accessible(c.requirements);
      return [...new Set([...evidence.values()].map(issue => issue.key))]
        .filter(validSlipIssueKey).sort();
    },
    async launchCopy({workspaceId,pageId,cursor,claimId,slipIssueKey,rehearseAll=false}) {
      const w = await workspace(workspaceId);
      ensure(w.pageId === pageId,'Workspace is not linked to this Confluence page');
      ensure(cursor === undefined || typeof cursor === 'string' && cursor.length < 2048,'Invalid copy cursor');
      ensure(claimId === undefined || safeId(claimId) && cursor === undefined,'Invalid scoped copy check');
      ensure(slipIssueKey === undefined || claimId && validSlipIssueKey(slipIssueKey),'Invalid release slip rehearsal');
      ensure(!rehearseAll || claimId && slipIssueKey === undefined,'Invalid release slip rehearsal');
      const page = claimId === undefined ? await repository.listClaimIds(w.id,cursor) : {ids:[claimId],nextCursor:null};
      const deadline = Date.now() + 12000;
      const requests = new Map();
      const readEvidence = id => {
        if (!requests.has(id)) requests.set(id, Promise.resolve().then(() => requestIssue(id)).then(async response => {
          const body = response.ok ? await response.json() : null;
          return {ok:response.ok,status:response.status,json:async () => body};
        }));
        return requests.get(id);
      };
      if (slipIssueKey !== undefined || rehearseAll) {
        const baseline = await checkCopy(w,claimId,readEvidence,deadline);
        const fallbackSnapshots = [];
        const rehearse = (issueKey, issueKeys) => rehearseClaimSlip({
          baseline, issueKey, issueKeys, readEvidence, releaseId:w.targetReleaseId,
          recheck:async projectedEvidence => {
            const projected = await checkCopy(w,claimId,projectedEvidence,deadline);
            if (!projected?.fallbackFor || projected.primaryVersion !== baseline.version) return null;
            const [primary, fallback] = await Promise.all([
              repository.getClaim(w.id,claimId), repository.getClaim(w.id,projected.claimId)
            ]);
            if (primary?.version !== baseline.version || primary.activeApprovalId !== baseline.approvalId ||
                fallback?.version !== projected.version || fallback.activeApprovalId !== projected.approvalId) return null;
            if (rehearseAll) fallbackSnapshots.push(projected);
            return projected;
          }
        });
        if (rehearseAll) {
          const issueKeys = baseline?.fallbackFor ? [] : [...new Set(baseline?.issueKeys ?? [])];
          if (!issueKeys.length || issueKeys.length > 5 || !issueKeys.every(validSlipIssueKey)) {
            return {rows:[], reason:'The primary claim must have current approval and verifiable Jira evidence.'};
          }
          const rows = await Promise.all(issueKeys.sort().map(key => rehearse(key)));
          const pairs = releaseSlipPairs(issueKeys);
          const combined = [];
          for (let index = 0; index < pairs.length; index += 3) {
            combined.push(...await Promise.all(pairs.slice(index,index+3).map(keys => rehearse(undefined,keys))));
          }
          const unchanged = await Promise.all([baseline,...fallbackSnapshots].map(async snapshot => {
            const current = await repository.getClaim(w.id,snapshot.claimId);
            return current?.version === snapshot.version && current.activeApprovalId === snapshot.approvalId;
          }));
          if (!unchanged.every(Boolean)) {
            return {rows:[], reason:'The claim changed during the comparison. Run it again.'};
          }
          return {rows, combined, checkedAt:clock(), releaseId:w.targetReleaseId};
        }
        const rehearsal = await rehearse(slipIssueKey.toUpperCase());
        return { releaseId:w.targetReleaseId, checkedAt:clock(), rehearsal };
      }
      const results = [];
      for (let i = 0; i < page.ids.length; i += 3) {
        results.push(...await Promise.all(page.ids.slice(i,i+3).map(id => checkCopy(w,id,readEvidence,deadline))));
      }
      const approved = [];
      const withheld = results.filter(item => item?.reason);
      for (const {version,primaryVersion,...item} of results.filter(result => result?.wording)) {
        const [current, primary] = await Promise.all([
          repository.getClaim(w.id,item.claimId),
          item.fallbackFor && repository.getClaim(w.id,item.fallbackFor.claimId)
        ]);
        if (current?.version === version && current.activeApprovalId === item.approvalId &&
            (!item.fallbackFor || primary?.version === primaryVersion)) approved.push(item);
        else withheld.push({claimId:item.fallbackFor?.claimId ?? item.claimId,reason:'Claim changed during the check. Try again.'});
      }
      return {releaseId:w.targetReleaseId,checkedAt:clock(),nextCursor:page.nextCursor,approved,withheld};
    },
    async create({workspaceId,wording,requirements,fallbackFor,fallbackEmail}) {
      const w=await workspace(workspaceId);
      ensure(Array.isArray(w.authorIds) && w.authorIds.includes(actorId),'Author required');
      ensure(fallbackEmail === undefined || fallbackFor !== undefined, 'Invalid fallback email for a primary claim');
      let id;
      let primary;
      if (fallbackFor !== undefined) {
        primary = await fallbackPrimary(w, fallbackFor);
        ensure(primary.authorId === actorId,'Author required');
        id = fallbackId(primary.id,primary.revisionNumber);
      }
      const c=createClaim({id:id ?? newId(),workspaceId,authorId:actorId,wording,requirements,fallbackEmail},clock());
      if (primary) {
        ensure(retainsFewerIssues(primary,c.requirements),'Fallback must keep an exact subset of the primary Jira issues');
        c.fallbackFor = {claimId:primary.id,revision:primary.revisionNumber};
      }
      await accessible(c.requirements);
      ensure(await repository.insertClaim(c),primary?'Fallback already exists for this revision':'Claim ID collision');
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
      const fallback = await fallbackDetails(w,current);
      const issueKeys = Object.fromEntries([...evidence].map(([id,issue]) => [id,issue.key]));
      return {...summary(current),...fallback,issueKeys,storedApprovalState:current.approvalState,approvalState:current.approvalState==='APPROVED' && live.state!=='PASS'?'NEEDS_REVIEW':current.approvalState,verificationState:live.state,requirements:structuredClone(current.requirements),verification:live,authorId:current.authorId,previousApproval:await previousApproval(current,evidence),audit:current.audit.map(({version,action,actorId,at,before,after,revisionNumber})=>({version,action,actorId,at,before,after,revisionNumber}))};
    },
    async command({workspaceId,claimId,action,expectedVersion,wording,requirements,fallbackEmail,reviewedFallbackEmail}) {
      const {w,c}=await load(workspaceId,claimId);
      ensure(expectedVersion===c.version,'Stale claim version');
      const author=c.authorId===actorId && w.authorIds?.includes(actorId);
      const reviewer=c.authorId!==actorId && w.reviewerIds?.includes(actorId);
      const allowed=action==='RECHECK' ? author||reviewer : ['REVISE','SUBMIT','ARCHIVE'].includes(action) ? author : ['APPROVE','REJECT'].includes(action) ? reviewer : false;
      ensure(allowed,'Action not authorized');
      ensure(c.approvalState!=='ARCHIVED','Claim archived');
      if(c.fallbackFor && ['REVISE','SUBMIT','APPROVE'].includes(action)){
        const primary = await fallbackPrimary(w,c.fallbackFor);
        const retained = action==='REVISE'?requirements:c.requirements;
        ensure(Array.isArray(retained) && retained.every(item=>item && typeof item==='object') &&
          retainsFewerIssues(primary,retained),'Fallback must keep an exact subset of the primary Jira issues');
      }
      const now=clock();
      // User-specific access loss must not mutate shared approval state. The trusted monitor handles unavailable app evidence.
      let next;
      if(action==='REVISE'){
        ensure(fallbackEmail === undefined || c.fallbackFor, 'Invalid fallback email for a primary claim');
        // Author can replace deleted or inaccessible links without reading old evidence.
        // Old wording/history is not returned; the replacement is an unapproved revision.
        next=transition(c,{action,expectedVersion,wording,requirements,fallbackEmail,reviewedFallbackEmail},{actorId,reviewerIds:w.reviewerIds,evidence:new Map(),now});
        await accessible(next.requirements);
      } else {
        const evidence=action==='ARCHIVE'?new Map():await accessible(c.requirements);
        next=transition(c,{action,expectedVersion,wording,requirements,fallbackEmail,reviewedFallbackEmail},{actorId,reviewerIds:w.reviewerIds,evidence,now});
      }
      if(next.version!==c.version) ensure(await repository.compareAndSet(workspaceId,claimId,c.version,next),'Concurrent update; reload claim');
      // Do not expose historical or current evidence values when a Jira read fails.
      return {id:next.id,version:next.version,approvalState:next.approvalState,verificationState:next.verification.state};
    }
  };
}
