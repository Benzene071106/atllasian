import { verify, recheck } from './verification.mjs';
import { validateFallbackEmail } from './fallback-email.mjs';

const nonempty = value => typeof value === 'string' && value.trim().length > 0;
const ensure = (condition, message) => { if (!condition) throw new Error(message); };

function validateRevision(wording, requirements, fallbackEmail) {
  ensure(nonempty(wording) && wording.length <= 2000, 'Invalid wording');
  ensure(Array.isArray(requirements) && requirements.length > 0 && requirements.length <= 40, 'Invalid requirements');
  const ids = new Set();
  for (const r of requirements) {
    ensure(r && nonempty(r.id) && r.id.length <= 100 && nonempty(r.issueId) && r.issueId.length <= 80 && nonempty(r.expected) && r.expected.length <= 80 && ['status', 'fixVersion'].includes(r.field), 'Invalid requirement');
    ensure(!ids.has(r.id), 'Duplicate requirement ID');
    ids.add(r.id);
  }
  return { wording: wording.trim(), ...(fallbackEmail === undefined ? {} : {fallbackEmail: validateFallbackEmail(fallbackEmail, wording)}), requirements: requirements.map(({id, issueId, expected, field}) => ({id, issueId, expected, field})) };
}

// Actor and workspace membership must come from a trusted backend, never the client payload.
export function createClaim({id, workspaceId, authorId, wording, requirements, fallbackEmail}, now) {
  ensure([id, workspaceId, authorId, now].every(nonempty), 'Invalid claim metadata');
  const revision = validateRevision(wording, requirements, fallbackEmail);
  return { id, workspaceId, authorId, ...structuredClone(revision), version: 1, revisionNumber: 1,
    approvalState: 'DRAFT', activeApprovalId: null, verification: {state:'NOT_CHECKED', results:[]},
    revisions: [{number:1, ...structuredClone(revision), actorId:authorId, at:now}], approvals: [],
    audit: [{version:1, action:'CREATE', actorId:authorId, at:now}], updatedAt:now };
}

export function transition(claim, command, context) {
  const {actorId, reviewerIds, evidence, now} = context;
  const action = command.action;
  ensure(nonempty(now), 'Missing timestamp');
  ensure(command.expectedVersion === claim.version, 'Stale claim version');
  ensure(claim.approvalState !== 'ARCHIVED', 'Claim archived');
  const author = actorId === claim.authorId;
  const reviewer = !author && nonempty(actorId) && Array.isArray(reviewerIds) && reviewerIds.includes(actorId);
  const system = context.system === true && actorId === null;
  const c = structuredClone(claim);
  const before = c.approvalState;
  switch (action) {
    case 'REVISE': {
      ensure(author, 'Author required');
      const revision = validateRevision(command.wording, command.requirements, command.fallbackEmail);
      c.revisionNumber += 1;
      delete c.fallbackEmail;
      Object.assign(c, structuredClone(revision), {approvalState:'DRAFT', activeApprovalId:null, verification:{state:'NOT_CHECKED',results:[]}});
      c.revisions.push({number:c.revisionNumber,...structuredClone(revision),actorId,at:now});
      break;
    }
    case 'SUBMIT':
      ensure(author && ['DRAFT','NEEDS_REVIEW','REJECTED'].includes(before), 'Cannot submit');
      c.verification = verify(c.requirements, evidence);
      ensure(c.verification.state === 'PASS', 'Evidence must pass');
      c.approvalState = 'PENDING_REVIEW';
      break;
    case 'APPROVE':
    case 'REJECT': {
      ensure(reviewer && before === 'PENDING_REVIEW', 'Authorized reviewer and pending claim required');
      c.verification = verify(c.requirements, evidence);
      ensure(action === 'REJECT' || c.verification.state === 'PASS', 'Evidence must pass');
      ensure(action !== 'APPROVE' || !c.fallbackEmail || command.reviewedFallbackEmail === true, 'Fallback email must be reviewed in the current app');
      const decision = {id: c.id + ':decision:' + (c.version+1), revisionNumber:c.revisionNumber, reviewerId:actorId, decision:action, wording:c.wording, ...(c.fallbackEmail ? {fallbackEmail:structuredClone(c.fallbackEmail)} : {}), evidence:structuredClone(c.verification), at:now};
      c.approvals.push(decision);
      c.approvalState = action === 'APPROVE' ? 'APPROVED' : 'REJECTED';
      c.activeApprovalId = action === 'APPROVE' ? decision.id : null;
      break;
    }
    case 'RECHECK': {
      ensure(author || reviewer || system, 'Not authorized');
      const checked = recheck(c, evidence);
      Object.assign(c, checked);
      if (before === 'PENDING_REVIEW' && c.verification.state !== 'PASS') c.approvalState = 'NEEDS_REVIEW';
      if (before === c.approvalState && JSON.stringify(claim.verification) === JSON.stringify(c.verification)) return structuredClone(claim);
      break;
    }
    case 'ARCHIVE':
      ensure(author, 'Author required');
      c.approvalState = 'ARCHIVED'; c.activeApprovalId = null;
      break;
    default: throw new Error('Unknown action');
  }
  c.version += 1;
  c.updatedAt = now;
  c.audit.push({version:c.version,action,actorId,at:now,before,after:c.approvalState,revisionNumber:c.revisionNumber,verification:structuredClone(c.verification)});
  return c;
}
