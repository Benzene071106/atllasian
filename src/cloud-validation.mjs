import {randomUUID} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {createClaim,transition} from './workflow.mjs';

export function validationAllowed({environmentType,accountId,allowedAccount}){
  return environmentType==='DEVELOPMENT'&&typeof accountId==='string'&&accountId.length>0&&accountId===allowedAccount;
}
const insist=(ok,message)=>{if(!ok)throw Error(message)};
const pause=ms=>new Promise(r=>setTimeout(r,ms));

// Fixed workload, no client-provided keys, issue IDs, counts or user data.
// The injected dependencies are the deployed Forge storage SDK and repository.
export async function runCloudValidation({repository,kvs,deadline=Date.now()+18000,id=randomUUID,wait=pause}){
  const workspaceId='diag-'+id(),claimId='probe',key='claim:'+workspaceId+':'+claimId;
  const lock='lp:live-validation-lock';
  const report={runId:workspaceId,checks:[],cleanup:false};
  const started=performance.now();
  let acquired=false,attempted=false;
  const step=async(name,fn)=>{
    if(Date.now()>=deadline)throw Error('Validation time budget exceeded');
    const t=performance.now();
    try{const details=await fn();report.checks.push({name,ok:true,ms:Math.round(performance.now()-t),details});}
    catch(e){report.checks.push({name,ok:false,ms:Math.round(performance.now()-t)});throw e;}
  };
  try{
    await kvs.set(lock,{runId:workspaceId},{keyPolicy:'FAIL_IF_EXISTS'});acquired=true;
    const numeric='9'+BigInt('0x'+id().replaceAll('-','').slice(0,20)).toString().padStart(25,'0');
    const issueIds=Array.from({length:5},(_,slot)=>numeric+(slot+1));
    const requirements=issueIds.flatMap((issueId,slot)=>[
      {id:`status-${slot+1}`,issueId,field:'status',expected:'3'},
      {id:`version-${slot+1}`,issueId,field:'fixVersion',expected:'20'}
    ]);
    const now=new Date().toISOString();
    const evidence=new Map(issueIds.map(issueId=>[issueId,{statusId:'3',fixVersionIds:['20']}]));
    let c=createClaim({id:claimId,workspaceId,authorId:'diagnostic-author',wording:'Synthetic storage probe',requirements},now);
    await step('Insert and strongly consistent read',async()=>{
      attempted=true;insist(await repository.insertClaim(c),'Insert rejected');
      const read=await repository.getClaim(workspaceId,claimId);
      insist(JSON.stringify(read)===JSON.stringify(c),'Round trip mismatch');
      insist(!(await repository.insertClaim(c)),'Duplicate insert unexpectedly accepted');
    });
    await step('Four competing conditional writes',async()=>{
      const next=transition(c,{action:'SUBMIT',expectedVersion:c.version},{actorId:c.authorId,reviewerIds:[],evidence,now});
      const results=await Promise.allSettled(Array.from({length:4},()=>repository.compareAndSet(workspaceId,claimId,c.version,next)));
      insist(results.every(r=>r.status==='fulfilled'),'Unexpected storage error during conflict');
      insist(results.filter(r=>r.value===true).length===1,'Expected exactly one successful conditional write');
      c=await repository.getClaim(workspaceId,claimId);
      insist(c.version===2&&c.approvalState==='PENDING_REVIEW'&&c.audit.length===2,'Stored winning revision mismatch');
      return {attempted:4,committed:1,rejected:3};
    });
    await step('Four concurrent persisted reads',async()=>{
      const times=await Promise.all(Array.from({length:4},async()=>{const t=performance.now();const r=await repository.getClaim(workspaceId,claimId);insist(r?.version===2,'Inconsistent read');return Math.round(performance.now()-t)}));
      return {reads:times.length,minMs:Math.min(...times),maxMs:Math.max(...times)};
    });
    await step('Workspace and issue indexes',async()=>{
      for(let attempt=0;attempt<3;attempt++){
        if(Date.now()+2000>=deadline)throw Error('Index visibility budget exceeded');
        const [byWorkspace,byIssue]=await Promise.all([
          repository.listClaimIds(workspaceId),
          Promise.all(issueIds.map(issueId=>repository.scanAffected(issueId,null,10)))
        ]);
        if(byWorkspace.ids.includes(claimId)&&byIssue.every(results=>results.some(r=>r.key===key&&!r.invalid))){
          return {attempts:attempt+1,issueSlotsVerified:issueIds.length};
        }
        await wait(300);
      }
      throw Error('Index result not visible');
    });
  }catch(e){report.error=acquired?'Validation failed; inspect individual checks and Forge logs.':'Diagnostic lock not acquired; another run may be active or storage unavailable.';}
  finally{
    if(acquired){
      try{if(attempted)await kvs.entity('lp-claim').delete(key);await kvs.delete(lock);report.cleanup=true;}
      catch{report.error='Cleanup failed; inspect diagnostic run ID in development storage.';}
    }
  }
  report.ok=report.checks.length===4&&report.checks.every(c=>c.ok)&&report.cleanup;
  report.durationMs=Math.round(performance.now()-started);
  return report;
}
