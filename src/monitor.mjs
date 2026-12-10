import {collectEvidence,EvidenceBudgetExceeded} from './jira.mjs';
import {transition} from './workflow.mjs';

const issueId = value => typeof value === 'string' && /^\d{1,32}$/.test(value);
const irrelevantFields=new Set(['description','summary','assignee','reporter','priority','labels','comment','duedate','environment','attachment']);
export function changedIssue(event){
  if(!['avi:jira:updated:issue','avi:jira:deleted:issue'].includes(event?.eventType))return null;
  const id=event.issue?.id;
  if(!issueId(id))return null;
  if(event.eventType==='avi:jira:deleted:issue')return id;
  const items=event.changelog?.items;
  // Missing or unfamiliar changelog details must never suppress verification.
  if(!Array.isArray(items)||!items.length)return id;
  if(Array.from(items).some(i=>typeof i?.fieldId!=='string' && typeof i?.field!=='string'))return id;
  return items.every(i=>[i.fieldId,i.field].filter(f=>typeof f==='string').every(f=>irrelevantFields.has(f.toLowerCase().replace(/\s/g,''))))?null:id;
}
const active=c=>['APPROVED','PENDING_REVIEW'].includes(c.approvalState);
export function createMonitor({repository,requestIssue,clock=()=>new Date().toISOString()}){
  async function recheck(ref,changed,deadline=Date.now()+15000){
    if(ref.workspaceId?.startsWith('diag-'))return 'skipped';
    for(let attempt=0;attempt<3;attempt++){
      const c=await repository.getClaim(ref.workspaceId,ref.claimId);
      if(!c||!active(c)||changed&&!c.requirements.some(r=>r.issueId===changed))return 'skipped';
      const evidence=await collectEvidence(requestIssue,c.requirements,{deadline});
      const next=transition(c,{action:'RECHECK',expectedVersion:c.version},{actorId:null,system:true,reviewerIds:[],evidence,now:clock()});
      if(next.version===c.version){
        if(ref.needsIndex&&typeof repository.ensureIndexed==='function'&&Date.now()<deadline)await repository.ensureIndexed(c);
        return 'unchanged';
      }
      if(Date.now()>=deadline)throw new EvidenceBudgetExceeded();
      if(await repository.compareAndSet(c.workspaceId,c.id,c.version,next))return next.approvalState==='NEEDS_REVIEW'?'invalidated':'updated';
      // Reload both claim and current Jira evidence before retrying.
    }
    throw new Error('Concurrent monitoring update');
  }
  async function sweep({after,changed,maxClaims=20,deadline=Date.now()+40000}={}){
    const totals={scanned:0,skipped:0,unchanged:0,invalidated:0,updated:0,failed:0,after:after||null,complete:false};
    let useIndex=Boolean(changed&&typeof repository.scanAffected==='function');
    while(totals.scanned<maxClaims&&Date.now()<deadline){
      const limit=Math.min(10,maxClaims-totals.scanned);
      let page;
      if(useIndex){
        try{page=await repository.scanAffected(changed,totals.after,limit);}
        catch{
          // Newly deployed indexes may not yet be available. Restart an initial
          // scan rather than skip older matching keys; scheduled reconciliation
          // remains the fallback for subsequent failures.
          if(totals.scanned||totals.after)throw Error('Dependency index unavailable during scan');
          useIndex=false;
        }
      }
      if(!useIndex)page=await repository.scanClaims(totals.after,limit);
      if(!page.length){totals.complete=true;totals.after=null;break;}
      for(const ref of page){
        if(Date.now()>=deadline)return totals;
        if(typeof ref?.key!=='string'||(totals.after!==null&&ref.key<=totals.after))throw Error('Storage checkpoint did not advance');
        try{if(ref.invalid)throw Error('Invalid stored scan row');totals[await recheck(ref,changed,deadline)]++;}
        catch(e){if(e instanceof EvidenceBudgetExceeded)return totals;totals.failed++;}
        totals.scanned++;totals.after=ref.key;
      }
    }
    return totals;
  }
  return {recheck,sweep};
}
