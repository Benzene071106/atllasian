import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createClaim,transition} from '../src/workflow.mjs';
import {readIssue} from '../src/jira.mjs';
const now='2026-12-10T00:00:00Z';
const requirements=[{id:'s',issueId:'1',field:'status',expected:'3'},{id:'v',issueId:'1',field:'fixVersion',expected:'20'}];
const good=new Map([['1',{statusId:'3',fixVersionIds:['20']}]]),bad=new Map([['1',{statusId:'3',fixVersionIds:['21']}]]);
function exercise(i){
 let c=createClaim({id:'c'+i,workspaceId:'w',authorId:'a',wording:'CSV '+i,requirements},now);
 const act=(action,actorId,evidence,extra={})=>{c=transition(c,{action,expectedVersion:c.version,...extra},{actorId,reviewerIds:['r'],system:actorId===null,evidence,now})};
 act('SUBMIT','a',good);act('APPROVE','r',good);act('RECHECK',null,bad);act('RECHECK',null,good);
 assert.equal(c.approvalState,'NEEDS_REVIEW');
 act('REVISE','a',good,{wording:'Corrected '+i,requirements});act('SUBMIT','a',good);act('APPROVE','r',good);act('ARCHIVE','a',good);
 assert.equal(c.approvalState,'ARCHIVED');assert.equal(c.approvals.length,2);assert.equal(c.version,9);assert.equal(c.audit.length,9);
}
test('20,000 complete independent claim lifecycles in one process',()=>{for(let i=0;i<20000;i++)exercise(i);});
test('late upstream completion cannot overwrite already timed-out evidence',async()=>{
 let resolve;const pending=new Promise(r=>{resolve=r;});
 const result=await readIssue(()=>pending,'1',{timeoutMs:5});
 assert.equal(result.state,'UNKNOWN');
 resolve({ok:true,json:async()=>({id:'1',key:'CN-1',fields:{status:{id:'3'},fixVersions:[{id:'20'}]}})});
 await new Promise(r=>setImmediate(r));assert.equal(result.state,'UNKNOWN');
});
test('invalid upstream body rejection after deadline does not become an unhandled rejection',async()=>{
 let reject;const pending=new Promise((_,r)=>{reject=r;});
 const result=await readIssue(()=>pending,'1',{timeoutMs:5});assert.equal(result.state,'UNKNOWN');
 reject(Error('late upstream error'));await new Promise(r=>setImmediate(r));assert.equal(result.state,'UNKNOWN');
});
