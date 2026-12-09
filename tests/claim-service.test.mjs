import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClaimService } from '../src/claim-service.mjs';
function fixture(){
  const claims=new Map();
  const w={id:'w',memberIds:['a','r','viewer'],authorIds:['a'],reviewerIds:['r','a']};
  let denied=false,release='20',reads=0;
  const repository={
    async getWorkspace(id){return id==='w'?structuredClone(w):null},
    async getClaim(id,key){return structuredClone(claims.get(id+':'+key))},
    async insertClaim(c){const k=c.workspaceId+':'+c.id;if(claims.has(k))return false;claims.set(k,structuredClone(c));return true},
    async compareAndSet(id,key,version,c){const k=id+':'+key;if(claims.get(k)?.version!==version)return false;claims.set(k,structuredClone(c));return true}
  };
  const requestIssue=async id=>{reads++;return denied?{ok:false,status:403}:{ok:true,json:async()=>({id,key:'CN-1',fields:{status:{id:'done'},fixVersions:[{id:release}]}})}};
  const service=actorId=>createClaimService({repository,requestIssue,actorId,newId:()=> 'c',clock:()=> '2026-12-09T00:00:00Z'});
  const input={workspaceId:'w',wording:'CSV export',requirements:[{id:'s',issueId:'100',field:'status',expected:'done'},{id:'v',issueId:'100',field:'fixVersion',expected:'20'}]};
  const cmd=(actor,action,version,extra={})=>service(actor).command({workspaceId:'w',claimId:'c',action,expectedVersion:version,...extra});
  return {service,input,cmd,claims,repository,deny:()=>denied=true,postpone:()=>release='21',reads:()=>reads};
}
test('claim service persists and returns summary only',async()=>{const f=fixture();const c=await f.service('a').create(f.input);assert.equal(c.approvalState,'DRAFT');assert.equal(c.requirements,undefined);assert.equal(f.claims.size,1);assert.equal((await f.service('viewer').get({workspaceId:'w',claimId:'c'})).wording,'CSV export')});
test('untrusted client actor is ignored',async()=>{const f=fixture();await assert.rejects(f.service('viewer').create({...f.input,authorId:'a'}),/Author required/);assert.equal(f.reads(),0)});
test('workspace membership checked before Jira reads',async()=>{const f=fixture();await assert.rejects(f.service('outsider').create(f.input),/Workspace not accessible/);assert.equal(f.reads(),0)});
test('issue key cannot replace stable ID',async()=>{const f=fixture();await assert.rejects(f.service('a').create({...f.input,requirements:[{...f.input.requirements[0],issueId:'CN-1'}]}),/stable Jira issue IDs/);assert.equal(f.claims.size,0)});
test('unavailable evidence blocks creation',async()=>{const f=fixture();f.deny();await assert.rejects(f.service('a').create(f.input),/unavailable/);assert.equal(f.claims.size,0)});
test('service rejects self approval before Jira reads',async()=>{const f=fixture();await f.service('a').create(f.input);await f.cmd('a','SUBMIT',1);const n=f.reads();await assert.rejects(f.cmd('a','APPROVE',2),/not authorized/);assert.equal(f.reads(),n)});
test('approved workflow and invalidation persist',async()=>{const f=fixture();await f.service('a').create(f.input);await f.cmd('a','SUBMIT',1);await f.cmd('r','APPROVE',2);f.postpone();const c=await f.cmd('r','RECHECK',3);assert.equal(c.approvalState,'NEEDS_REVIEW');assert.equal(f.claims.get('w:c').approvals.length,1)});
test('failed evidence read invalidates and hides details',async()=>{const f=fixture();await f.service('a').create(f.input);await f.cmd('a','SUBMIT',1);await f.cmd('r','APPROVE',2);f.deny();const c=await f.cmd('r','RECHECK',3);assert.equal(c.approvalState,'NEEDS_REVIEW');assert.equal(c.verificationState,'UNKNOWN');assert.equal(c.wording,undefined);await assert.rejects(f.service('viewer').get({workspaceId:'w',claimId:'c'}),/unavailable/)});
test('compare-and-set conflict does not overwrite claim',async()=>{const f=fixture();await f.service('a').create(f.input);f.repository.compareAndSet=async()=>false;await assert.rejects(f.cmd('a','SUBMIT',1),/Concurrent update/);assert.equal(f.claims.get('w:c').approvalState,'DRAFT')});
test('stale version rejected before evidence reads',async()=>{const f=fixture();await f.service('a').create(f.input);const n=f.reads();await assert.rejects(f.cmd('a','SUBMIT',0),/Stale/);assert.equal(f.reads(),n)});

test('authorized read of failed evidence persists invalidation',async()=>{const f=fixture();await f.service('a').create(f.input);await f.cmd('a','SUBMIT',1);await f.cmd('r','APPROVE',2);f.postpone();const c=await f.service('r').get({workspaceId:'w',claimId:'c'});assert.equal(c.approvalState,'NEEDS_REVIEW');assert.equal(f.claims.get('w:c').approvalState,'NEEDS_REVIEW');assert.equal(c.version,4);});
