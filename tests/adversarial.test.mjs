import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createClaim,transition} from '../src/workflow.mjs';
import {verify} from '../src/verification.mjs';
import {readIssue} from '../src/jira.mjs';
import {createClaimService} from '../src/claim-service.mjs';
import {changedIssue,createMonitor} from '../src/monitor.mjs';
const now='2026-12-10T00:00:00Z';
const req=(id='1')=>[{id:id+'s',issueId:id,field:'status',expected:'3'},{id:id+'v',issueId:id,field:'fixVersion',expected:'20'}];
const good=id=>({id,key:'CN-'+id,statusId:'3',fixVersionIds:['20']});
function fixture(){
 const claims=new Map(),jira=new Map([['1',good('1')],['2',good('2')]]),w={id:'w',authorIds:['a'],reviewerIds:['r'],memberIds:['a','r','v']};
 const repository={getWorkspace:async id=>id==='w'?w:null,getClaim:async(w,id)=>structuredClone(claims.get(id)),insertClaim:async c=>{if(claims.has(c.id))return false;claims.set(c.id,structuredClone(c));return true},compareAndSet:async(w,id,v,c)=>{if(claims.get(id)?.version!==v)return false;claims.set(id,structuredClone(c));return true},scanClaims:async(after,n)=>[...claims.keys()].sort().filter(k=>!after||k>after).slice(0,n).map(k=>({key:k,workspaceId:'w',claimId:k}))};
 const requestIssue=async id=>{const i=jira.get(id);return i?{ok:true,json:async()=>({id,key:i.key,fields:{status:{id:i.statusId},fixVersions:i.fixVersionIds.map(id=>({id}))}})}:{ok:false,status:404}};
 const svc=actorId=>createClaimService({repository,requestIssue,actorId,newId:()=> 'c',clock:()=>now});
 const cmd=(actorId,action,expectedVersion,extra={})=>svc(actorId).command({workspaceId:'w',claimId:'c',action,expectedVersion,...extra});
 function approved(id,requirements){let c=createClaim({id,workspaceId:'w',authorId:'a',wording:'claim '+id,requirements},now);for(const [action,actorId] of [['SUBMIT','a'],['APPROVE','r']])c=transition(c,{action,expectedVersion:c.version},{actorId,reviewerIds:['r'],evidence:jira,now});claims.set(id,c);}
 return {claims,jira,repository,requestIssue,svc,cmd,approved};
}
test('10,000 seeded evidence permutations match independent oracle',()=>{
 let seed=246813579;const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
 for(let n=0;n<10000;n++){
  const count=1+Math.floor(random()*5),requirements=[],evidence=new Map(),expected=[];
  for(let j=0;j<count;j++){const id=String(j+1);requirements.push(...req(id));const s=Math.floor(random()*4),v=Math.floor(random()*4);if(s===0){expected.push('UNKNOWN','UNKNOWN');continue;}evidence.set(id,{statusId:s===1?'3':s===2?'4':null,fixVersionIds:v===0?null:v===1?['20']:v===2?['21']:[]});expected.push(s===1?'PASS':s===2?'FAIL':'UNKNOWN',v===0?'UNKNOWN':v===1?'PASS':'FAIL');}
  const expectedState=expected.includes('FAIL')?'FAIL':expected.includes('UNKNOWN')?'UNKNOWN':'PASS';
  const actual=verify(requirements,evidence);assert.equal(actual.state,expectedState);assert.deepEqual(actual.results.map(r=>r.state),expected);
 }
});
test('100 competing submissions commit only one transition',async()=>{const f=fixture();await f.svc('a').create({workspaceId:'w',wording:'CSV',requirements:req()});const r=await Promise.allSettled(Array.from({length:100},()=>f.cmd('a','SUBMIT',1)));assert.equal(r.filter(x=>x.status==='fulfilled').length,1);assert.equal(f.claims.get('c').version,2);assert.equal(f.claims.get('c').audit.length,2);});
test('100 competing approvals commit one human decision',async()=>{const f=fixture();await f.svc('a').create({workspaceId:'w',wording:'CSV',requirements:req()});await f.cmd('a','SUBMIT',1);const r=await Promise.allSettled(Array.from({length:100},()=>f.cmd('r','APPROVE',2)));assert.equal(r.filter(x=>x.status==='fulfilled').length,1);assert.equal(f.claims.get('c').approvals.length,1);});
test('100 hostile actor/payload attempts cannot approve or mutate',async()=>{const f=fixture();await f.svc('a').create({workspaceId:'w',wording:'CSV',requirements:req()});await f.cmd('a','SUBMIT',1);const r=await Promise.allSettled(Array.from({length:100},(_,i)=>f.cmd(['a','v','outsider'][i%3],'APPROVE',2,{actorId:'r',system:true,reviewerIds:['a','v','outsider']})));assert.equal(r.filter(x=>x.status==='fulfilled').length,0);assert.equal(f.claims.get('c').version,2);});
test('1,000 claims in bounded batches invalidate exactly 500 linked claims',async()=>{const f=fixture();for(let i=0;i<1000;i++)f.approved(String(i).padStart(4,'0'),i%2?req('1'):req('2'));f.jira.get('2').fixVersionIds=['21'];const m=createMonitor({repository:f.repository,requestIssue:f.requestIssue,clock:()=>now});let after,scanned=0,invalidated=0;for(let i=0;i<100;i++){const r=await m.sweep({after,changed:'2',maxClaims:30});scanned+=r.scanned;invalidated+=r.invalidated;if(r.complete)break;after=r.after;}assert.equal(scanned,1000);assert.equal(invalidated,500);assert.equal([...f.claims.values()].filter(c=>c.approvalState==='APPROVED').length,500);});
test('500 duplicate event rechecks do not grow audit or restore approvals',async()=>{const f=fixture();f.approved('c',req());f.jira.get('1').fixVersionIds=['21'];const m=createMonitor({repository:f.repository,requestIssue:f.requestIssue,clock:()=>now});for(let i=0;i<500;i++)await m.sweep({changed:'1'});assert.equal(f.claims.get('c').version,4);assert.equal(f.claims.get('c').audit.length,4);assert.equal(f.claims.get('c').approvalState,'NEEDS_REVIEW');});
test('HTTP errors and malformed Jira bodies never establish available evidence',async()=>{for(const code of [401,403,404,429,500,503])assert.equal((await readIssue(async()=>({ok:false,status:code}),'1')).state,'UNKNOWN');for(const body of [null,{},[],{id:'1',key:'CN-1',fields:{status:{id:'3'},fixVersions:[null]}},{id:'2',key:'CN-2',fields:{status:{id:'3'},fixVersions:[]}}])assert.equal((await readIssue(async()=>({ok:true,json:async()=>body}),'1')).state,'UNKNOWN');});
test('unknown changelog field cannot silently suppress recheck',()=>{assert.equal(changedIssue({eventType:'avi:jira:updated:issue',issue:{id:'1'},changelog:{items:[{field:'unexpected-future-field'}]}}),'1');});
test('empty Jira status is unknown rather than a definite mismatch',()=>{assert.equal(verify([req()[0]],new Map([['1',{statusId:''}]])).state,'UNKNOWN');});
test('oversized requirement ID rejected before storing claim',async()=>{const f=fixture();await assert.rejects(f.svc('a').create({workspaceId:'w',wording:'CSV',requirements:[{...req()[0],id:'x'.repeat(200000)}]}),/Invalid requirement/);assert.equal(f.claims.size,0);});
test('malformed Jira display labels cannot reach React as objects',async()=>{const r=await readIssue(async()=>({ok:true,json:async()=>({id:'1',key:'CN-1',fields:{status:{id:'3',name:{x:1}},fixVersions:[{id:'20',name:{x:1}}]}})}),'1');assert.equal(r.state,'AVAILABLE');assert.equal(typeof r.evidence.statusName,'string');assert.equal(typeof r.evidence.fixVersions[0].name,'string');});
test('malformed undefined verification evidence is fail closed',()=>{assert.equal(verify(req(),undefined).state,'UNKNOWN');});

test('excessive Jira version lists fail closed instead of consuming audit capacity',async()=>{const r=await readIssue(async()=>({ok:true,json:async()=>({id:'1',key:'CN-1',fields:{status:{id:'3'},fixVersions:Array.from({length:1000},(_,i)=>({id:String(i)}))}})}),'1');assert.equal(r.state,'UNKNOWN')});
test('corrupted scan row does not hide subsequent affected claim',async()=>{const f=fixture();f.approved('b',req());f.jira.get('1').fixVersionIds=['21'];const scan=f.repository.scanClaims;f.repository.scanClaims=async(after,n)=>after?scan(after,n):[{key:'a',invalid:true},...(await scan(after,n-1))];const m=createMonitor({repository:f.repository,requestIssue:f.requestIssue,clock:()=>now});const r=await m.sweep();assert.equal(r.failed,1);assert.equal(r.invalidated,1);assert.equal(f.claims.get('b').approvalState,'NEEDS_REVIEW')});

test('authorized author can replace deleted evidence without seeing inaccessible historical data',async()=>{const f=fixture();f.approved('c',req('1'));f.jira.delete('1');const redacted=await f.svc('a').get({workspaceId:'w',claimId:'c'});assert.equal(redacted.unavailable,true);assert.equal(redacted.wording,undefined);assert.equal(redacted.requirements,undefined);assert.equal(redacted.audit,undefined);assert.equal(redacted.version,3);await assert.rejects(f.svc('r').get({workspaceId:'w',claimId:'c'}),/unavailable/);const next=await f.cmd('a','REVISE',3,{wording:'Replacement evidence',requirements:req('2')});assert.equal(next.approvalState,'DRAFT');assert.equal(f.claims.get('c').activeApprovalId,null);assert.equal(f.claims.get('c').approvals.length,1);assert.equal((await f.svc('a').get({workspaceId:'w',claimId:'c'})).wording,'Replacement evidence');});
