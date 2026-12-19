let c;
const w={id:'demo-workspace',name:'W'.repeat(120),pageId:'3407874',targetReleaseId:'10100',ownerId:'author',memberIds:['author','reviewer'],authorIds:['author'],reviewerIds:['reviewer']};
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
 return {...c,canCreateFallback:new Set(c.requirements.map(r=>r.issueId)).size>1,issueKeys:{66400:'CN-1',66401:'CN-2'},approvalState:a,verificationState:fail?'FAIL':'PASS',verification:{results:c.requirements.map(r=>({requirementId:r.id,issueId:r.issueId,expected:r.expected,actual:r.field==='fixVersion'?[fail&&r.issueId==='66401'?'10101':'10100']:r.expected,state:fail&&r.issueId==='66401'&&r.field==='fixVersion'?'FAIL':'PASS'}))}};
};
export const view={theme:{enable:async()=>{}},getContext:async()=>({moduleKey:new URLSearchParams(location.search).get('surface')==='copy'?'launch-proof-copy':'launch-proof-home',siteUrl:'https://demo.atlassian.net'})};
export const router={open:async()=>{}};
export const rovo={
 isEnabled:async()=>!state().rovoDisabled,
 open:async payload=>{state().rovoRequest=payload;}
};
export async function invoke(name,p={}){
 const s=state();
 if(name==='readIssue')return p.reference==='CN-1'?{state:'AVAILABLE',evidence:{id:'66400',key:'CN-1',statusId:'3',statusName:'Done',fixVersions:[{id:'10100',name:'v2.0'}]}}:{state:'UNKNOWN',reason:'Evidence unavailable'};
 if(name==='session'){if(s.actor==='reviewer')seedReviewer();return result({accountId:s.actor});}
 if(name==='getLaunchReadyCopy'){
  const csv={claimId:'csv',revision:1,approvalId:'csv-approved',wording:'Download reports as CSV.',approvedAt:'2026-12-14T00:00:00Z',issueKeys:['CN-1']};
  const pdf={claimId:'pdf',revision:1,approvalId:'pdf-approved',wording:'CSV and PDF exports are available at launch.',approvedAt:'2026-12-14T00:00:00Z',issueKeys:['CN-1','CN-2']};
  if(s.deny)return error('Workspace not accessible');
  if(s.postponed&&s.fallbackApproved){
    const fallback={...csv,claimId:'fallback',approvalId:'fallback-approved',wording:'CSV export is available at launch.',
      fallbackFor:{claimId:'pdf',revision:1,failures:[{issueKey:'CN-2',field:'fixVersion',expected:'10100',actual:['10101']}]}};
    return result({releaseId:'10100',checkedAt:'2026-12-14T00:10:00Z',nextCursor:null,approved:[fallback,csv],withheld:[]});
  }
  return result({releaseId:'10100',checkedAt:'2026-12-14T00:10:00Z',nextCursor:null,approved:s.postponed?[csv]:[pdf,csv],withheld:s.postponed?[{
    claimId:'pdf',reason:'Jira evidence no longer matches',failures:[{issueKey:'CN-2',field:'fixVersion',expected:'10100',actual:['10101']}]
  }]:[]});
 }
 if(name==='createWorkspace'&&(p.pageId!==w.pageId||p.targetReleaseId!==w.targetReleaseId))return error('Expected the selected page and release IDs');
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
