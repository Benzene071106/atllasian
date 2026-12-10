let c;
const w={id:'demo-workspace',name:'Analytics v2.0',pageId:'3407874',targetReleaseId:'10100',ownerId:'author',memberIds:['author','reviewer'],authorIds:['author'],reviewerIds:['reviewer']};
const result=data=>({ok:true,data});
const error=message=>({ok:false,error:message});
const state=()=>window.__lpTestState||={actor:new URLSearchParams(location.search).get('actor')||'author',postponed:false,deny:false};
const maliciousText='<img src=x onerror="window.__lpInjected=true"> CSV & PDF';
function seedReviewer(){
 if(c)return;
 c={id:'claim-1',authorId:'author',wording:maliciousText,requirements:[{id:'66400-status',issueId:'66400',field:'status',expected:'3'},{id:'66400-release',issueId:'66400',field:'fixVersion',expected:'10100'},{id:'66401-status',issueId:'66401',field:'status',expected:'3'},{id:'66401-release',issueId:'66401',field:'fixVersion',expected:'10100'}],version:2,revisionNumber:1,storedApprovalState:'PENDING_REVIEW',audit:[{version:1,action:'CREATE',actorId:'author',at:'2026-12-10T00:00:00Z'},{version:2,action:'SUBMIT',actorId:'author',at:'2026-12-10T00:00:01Z',before:'DRAFT',after:'PENDING_REVIEW'}]};
}
const detail=()=>{
 const s=state();
 if(!c)return null;
 const fail=s.postponed&&c.requirements.some(r=>r.issueId==='66401');
 const a=fail&&c.storedApprovalState==='APPROVED'?'NEEDS_REVIEW':c.storedApprovalState;
 if(a!==c.storedApprovalState){c.storedApprovalState=a;c.version++;c.audit.push({version:c.version,action:'RECHECK',actorId:null,at:'2026-12-10T00:00:00Z',before:'APPROVED',after:a});}
 return {...c,approvalState:a,verificationState:fail?'FAIL':'PASS',verification:{results:c.requirements.map(r=>({requirementId:r.id,issueId:r.issueId,expected:r.expected,actual:r.field==='fixVersion'?[fail&&r.issueId==='66401'?'10101':'10100']:r.expected,state:fail&&r.issueId==='66401'&&r.field==='fixVersion'?'FAIL':'PASS'}))}};
};
export const view={theme:{enable:async()=>{}}};
export async function invoke(name,p={}){
 const s=state();
 if(name==='readIssue')return p.reference==='CN-1'?{state:'AVAILABLE',evidence:{id:'66400',key:'CN-1',statusId:'3',statusName:'Done',fixVersions:[{id:'10100',name:'v2.0'}]}}:{state:'UNKNOWN',reason:'Evidence unavailable'};
 if(name==='session'){if(s.actor==='reviewer')seedReviewer();return result({accountId:s.actor});}
 if(name==='createWorkspace'||name==='getWorkspace')return s.deny?error('Workspace not accessible'):result(w);
 if(name==='listClaimIds')return s.deny?error('Workspace not accessible'):result({ids:c?[c.id]:[],nextCursor:null});
 if(name==='createClaim'){
  c={id:'claim-1',authorId:'author',wording:p.wording,requirements:p.requirements,version:1,revisionNumber:1,storedApprovalState:'DRAFT',audit:[{version:1,action:'CREATE',actorId:'author',at:'2026-12-10T00:00:00Z'}]};return result(c);
 }
 if(name==='getClaim')return s.deny?error('Jira evidence unavailable'):result(detail());
 if(name==='claimCommand'){
  if(s.deny)return error('Jira evidence unavailable');
  if(p.expectedVersion!==c.version)return error('Stale claim version');
  const before=c.storedApprovalState;
  if(p.action==='SUBMIT')c.storedApprovalState='PENDING_REVIEW';
  if(p.action==='APPROVE')c.storedApprovalState='APPROVED';
  if(p.action==='REVISE'){c.storedApprovalState='DRAFT';c.wording=p.wording;c.requirements=p.requirements;c.revisionNumber++;}
  c.version++;c.audit.push({version:c.version,action:p.action,actorId:s.actor,before,after:c.storedApprovalState,at:'2026-12-10T00:00:00Z'});return result({id:c.id,version:c.version,approvalState:c.storedApprovalState,verificationState:detail().verificationState});
 }
 return error('Unexpected mock operation');
}
