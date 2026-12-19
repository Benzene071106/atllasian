import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createClaim,transition} from '../src/workflow.mjs';
import {createMonitor,changedIssue} from '../src/monitor.mjs';
const req=id=>[{id:id+'s',issueId:id,field:'status',expected:'3'},{id:id+'v',issueId:id,field:'fixVersion',expected:'20'}];
const now='2026-12-10T00:00:00Z';
function fixture(){
 const jira=new Map(['1','2','3'].map(id=>[id,{id,key:'CN-'+id,statusId:'3',fixVersionIds:['20']}]));
 const claims=new Map(),reads=[];
 function add(id,requirements){
  let c=createClaim({id,workspaceId:'w',authorId:'a',wording:id,requirements},now);
  for(const [action,actorId] of [['SUBMIT','a'],['APPROVE','r']])c=transition(c,{action,expectedVersion:c.version},{actorId,reviewerIds:['r'],evidence:jira,now});
  claims.set(id,c);
 }
 add('combined',[...req('1'),...req('2')]);add('csv',req('1'));add('other',req('3'));
 const repository={getClaim:async(w,c)=>structuredClone(claims.get(c)),compareAndSet:async(w,id,version,next)=>{if(claims.get(id).version!==version)return false;claims.set(id,structuredClone(next));return true;},scanClaims:async(after,limit)=>[...claims.keys()].sort().filter(k=>!after||k>after).slice(0,limit).map(k=>({key:k,workspaceId:'w',claimId:k}))};
 const requestIssue=async id=>{reads.push(id);const i=jira.get(id);return i?{ok:true,json:async()=>({id,key:i.key,fields:{status:{id:i.statusId},fixVersions:i.fixVersionIds.map(id=>({id}))}})}:{ok:false,status:404}};
 const monitor=createMonitor({repository,requestIssue,clock:()=>now});
 return {monitor,claims,jira,reads,repository};
}
test('event accepts relevant change and deleted issue; ignores known unrelated fields',()=>{const e={eventType:'avi:jira:updated:issue',issue:{id:'2'}};assert.equal(changedIssue({...e,changelog:{items:[{field:'Fix Version',fieldId:'fixVersions'}]}}),'2');assert.equal(changedIssue({...e,changelog:{items:[{field:'description'}]}}),null);assert.equal(changedIssue(e),'2');assert.equal(changedIssue({...e,eventType:'avi:jira:deleted:issue'}),'2');assert.equal(changedIssue({...e,issue:{id:'bad'}}),null)});
test('PDF postponement invalidates only combined claim',async()=>{const f=fixture();f.jira.get('2').fixVersionIds=['21'];const result=await f.monitor.sweep({changed:'2'});assert.equal(result.invalidated,1);assert.equal(f.claims.get('combined').approvalState,'NEEDS_REVIEW');assert.equal(f.claims.get('csv').approvalState,'APPROVED');assert.equal(f.claims.get('other').approvalState,'APPROVED');assert.deepEqual(f.reads,['1','2']);assert.equal(f.claims.get('combined').audit.at(-1).actorId,null)});
test('duplicate event and recovery never silently reapprove',async()=>{const f=fixture();f.jira.get('2').fixVersionIds=['21'];await f.monitor.sweep({changed:'2'});const v=f.claims.get('combined').version;f.jira.get('2').fixVersionIds=['20'];await f.monitor.sweep();assert.equal(f.claims.get('combined').version,v);assert.equal(f.claims.get('combined').approvalState,'NEEDS_REVIEW');assert.equal(f.claims.get('combined').approvals.length,1)});
test('deleted evidence fails closed',async()=>{const f=fixture();f.jira.delete('2');await f.monitor.sweep({changed:'2'});assert.equal(f.claims.get('combined').verification.state,'UNKNOWN');assert.equal(f.claims.get('combined').approvalState,'NEEDS_REVIEW')});
test('scheduled scan catches missed events and paginates',async()=>{const f=fixture();f.jira.get('3').statusId='1';let a=await f.monitor.sweep({maxClaims:1});assert.equal(a.scanned,1);assert.equal(a.complete,false);a=await f.monitor.sweep({after:a.after});assert.equal(a.complete,true);assert.equal(a.invalidated,1);assert.equal(f.claims.get('other').approvalState,'NEEDS_REVIEW')});
test('monitor retries CAS conflict using fresh evidence',async()=>{const f=fixture();f.jira.get('2').fixVersionIds=['21'];const real=f.repository.compareAndSet;let count=0;f.repository.compareAndSet=async(...args)=>++count===1?false:real(...args);await f.monitor.sweep({changed:'2'});assert.equal(count,2);assert.deepEqual(f.reads,['1','2','1','2']);assert.equal(f.claims.get('combined').approvalState,'NEEDS_REVIEW')});
test('failed write is counted rather than reported as success',async()=>{const f=fixture();f.jira.get('2').fixVersionIds=['21'];f.repository.compareAndSet=async()=>{throw Error('offline')};const r=await f.monitor.sweep({changed:'2'});assert.equal(r.failed,1);assert.equal(r.invalidated,0);assert.equal(f.claims.get('combined').approvalState,'APPROVED')});
