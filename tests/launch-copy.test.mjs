import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createClaimService} from '../src/claim-service.mjs';
import {createLaunchCopyAction} from '../src/rovo-launch-copy.mjs';

const workspace={id:'w',pageId:'340',targetReleaseId:'20',memberIds:['author','reviewer'],authorIds:['author'],reviewerIds:['reviewer']};
const requirements=(...issueIds)=>issueIds.flatMap(issueId=>[
  {id:`${issueId}-status`,issueId,field:'status',expected:'3'},
  {id:`${issueId}-release`,issueId,field:'fixVersion',expected:'20'}
]);
const now='2026-12-14T00:00:00.000Z';
const combined='CSV and PDF exports are available at launch.';
const control='Download reports as CSV.';
const revised='CSV export is available at launch.';

async function fixture(){
  const claims=new Map();
  const releases=new Map([['1','20'],['2','20']]);
  const denied=new Set();
  const reads=[];
  let seq=0,afterIssueRead;
  const repository={
    getWorkspace:async id=>id==='w'?workspace:null,
    listClaimIds:async (id,cursor)=>({ids:cursor==='primary-only'?['1']:
      cursor==='fallback-only'?[...claims.keys()].filter(key=>key.startsWith('fallback-')):
      cursor?['2']:[...claims.keys()],nextCursor:null}),
    getClaim:async (id,claimId)=>structuredClone(claims.get(claimId)),
    insertClaim:async claim=>{
      if(claims.has(claim.id))return false;
      claims.set(claim.id,structuredClone(claim));
      return true;
    },
    compareAndSet:async (id,claimId,version,claim)=>{
      if(claims.get(claimId)?.version!==version)return false;
      claims.set(claimId,structuredClone(claim));return true;
    }
  };
  const requestIssue=async id=>{
    reads.push(id);
    if(denied.has(id))return {ok:false,status:403};
    return {ok:true,json:async()=>{
      await afterIssueRead?.();
      return {id,key:`CN-${id}`,fields:{status:{id:'3'},fixVersions:[{id:releases.get(id)}]}};
    }};
  };
  const service=actorId=>createClaimService({actorId,repository,requestIssue,clock:()=>now,newId:()=>String(++seq)});
  const command=(actor,claimId,action,expectedVersion,extra={})=>service(actor).command({workspaceId:'w',claimId,action,expectedVersion,...extra});
  for(const [wording,ids] of [[combined,['1','2']],[control,['1']]]){
    const c=await service('author').create({workspaceId:'w',wording,requirements:requirements(...ids)});
    await command('author',c.id,'SUBMIT',1);
    await command('reviewer',c.id,'APPROVE',2);
  }
  reads.length=0;
  const getCopy=(actor='author',params={})=>service(actor).launchCopy({workspaceId:'w',pageId:'340',...params});
  return {claims,releases,denied,reads,getCopy,command,service,onRead:fn=>{afterIssueRead=fn;}};
}

test('copy rechecks shared evidence once, withholds only PDF, and returns revised wording after independent approval',async()=>{
  const f=await fixture();
  const initial=await f.getCopy();
  assert.deepEqual(initial.approved.map(item=>item.wording),[combined,control]);
  assert.deepEqual(f.reads.sort(),['1','2']);
  f.releases.set('2','21');
  const lost=await f.getCopy();
  assert.deepEqual(lost.approved.map(item=>item.wording),[control]);
  assert.deepEqual(lost.withheld,[{claimId:'1',reason:'Jira evidence no longer matches',failures:[{issueKey:'CN-2',field:'fixVersion',expected:'20',actual:['21']}]}]);
  assert.equal(f.claims.get('1').approvalState,'APPROVED','the export does not modify stored approvals');
  await f.command('reviewer','1','RECHECK',3);
  f.releases.set('2','20');
  assert.deepEqual((await f.getCopy()).approved.map(item=>item.wording),[control]);
  await f.command('author','1','REVISE',4,{wording:revised,requirements:requirements('1')});
  const detail=await f.service('reviewer').get({workspaceId:'w',claimId:'1'});
  assert.equal(detail.previousApproval.wording,combined);
  assert.equal(detail.previousApproval.number,1);
  assert.equal(detail.wording,revised);
  assert.deepEqual(detail.previousApproval.requirements,requirements('1','2'));
  await f.command('author','1','SUBMIT',5);
  assert.deepEqual((await f.getCopy()).approved.map(item=>item.wording),[control]);
  await f.command('reviewer','1','APPROVE',6);
  const exported=await f.getCopy();
  assert.deepEqual(exported.approved.map(item=>item.wording),[revised,control]);
  assert.equal(exported.approved[0].revision,2);
  assert.deepEqual((await f.getCopy('author',{cursor:'page-2'})).approved.map(item=>item.wording),[control]);
});

test('copy and revision comparison respect page membership and individual Jira permissions',async()=>{
  const f=await fixture();
  await assert.rejects(f.getCopy('outsider'),/Workspace not accessible/);
  await assert.rejects(f.getCopy('author',{pageId:'341'}),/not linked to this Confluence page/);
  assert.equal(f.reads.length,0);
  f.denied.add('2');
  const output=await f.getCopy();
  assert.deepEqual(output.approved.map(item=>item.wording),[control]);
  assert.deepEqual(output.withheld,[{claimId:'1',reason:'Live Jira evidence is unavailable'}]);
  assert.equal(f.claims.get('1').approvalState,'APPROVED');
  await f.command('author','1','REVISE',3,{wording:revised,requirements:requirements('1')});
  assert.deepEqual((await f.service('reviewer').get({workspaceId:'w',claimId:'1'})).previousApproval,{unavailable:true});
});

test('copy withholds a snapshot if a concurrent transition changes its version',async()=>{
  const f=await fixture();
  f.onRead(()=>{f.claims.get('1').version=4;});
  const output=await f.getCopy();
  assert.deepEqual(output.approved.map(item=>item.wording),[control]);
  assert.deepEqual(output.withheld,[{claimId:'1',reason:'Claim changed during the check. Try again.'}]);
});

async function addFallback(f, extra={}) {
  return f.service('author').create({workspaceId:'w',wording:revised,requirements:requirements('1'),
    fallbackFor:{claimId:'1',revision:1},...extra});
}

test('Rovo rehearses one Jira release slip without releasing any email text or changing records', async () => {
  const f = await fixture();
  const fallbackEmail = {subject:'Reporting update',preview:'Download CSV reports',plain:revised};
  const fallback = await addFallback(f,{fallbackEmail});
  const check = createLaunchCopyAction(({accountId}) => ({
    workspaces:{get:async()=>workspace},claims:f.service(accountId)
  }));
  const simulate = (slipIssueKey, accountId='author', claimId='1') =>
    check({workspaceId:'w',claimId,slipIssueKey},{accountId});
  assert.equal((await simulate('CN-2')).outcome,'HOLD');
  await f.command('author',fallback.id,'SUBMIT',1);
  await f.command('reviewer',fallback.id,'APPROVE',2,{reviewedFallbackEmail:true});
  const priorClaims = structuredClone(f.claims);
  f.reads.length = 0;
  const ready = await simulate('cn-2','reviewer');
  assert.equal(ready.status,'REHEARSAL_ONLY');
  assert.equal(ready.outcome,'EMAIL_FALLBACK_READY');
  assert.deepEqual(f.reads.sort(),['1','2']);
  assert.doesNotMatch(JSON.stringify(ready),/Reporting update|Download CSV reports|CSV export is available/);
  assert.equal((await simulate('CN-1')).outcome,'HOLD');
  assert.equal((await simulate('CN-3')).outcome,'ISSUE_OUTSIDE_CLAIM');
  assert.equal((await simulate('CN-2','outsider')).status,'HOLD');
  assert.equal((await simulate('CN-2','author','')).status,'HOLD');
  assert.deepEqual(f.claims,priorClaims);
  assert.equal(f.releases.get('2'),'20');
  f.denied.add('2');
  assert.equal((await simulate('CN-2')).outcome,'BASELINE_HOLD');
});

test('rehearsal distinguishes approved copy from an approved exact email', async () => {
  const f = await fixture();
  const fallback = await addFallback(f);
  await f.command('author',fallback.id,'SUBMIT',1);
  await f.command('reviewer',fallback.id,'APPROVE',2);
  const {rehearsal} = await f.getCopy('reviewer',{claimId:'1',slipIssueKey:'CN-2'});
  assert.equal(rehearsal.outcome,'COPY_ONLY');
});

test('side-by-side rehearsal uses shared live evidence and exposes only outcomes', async () => {
  const f = await fixture();
  const fallback = await addFallback(f,{fallbackEmail:{subject:'Reporting update',preview:'Download CSV',plain:revised}});
  await f.command('author',fallback.id,'SUBMIT',1);
  await f.command('reviewer',fallback.id,'APPROVE',2,{reviewedFallbackEmail:true});
  f.reads.length = 0;
  const before = structuredClone(f.claims);
  const comparison = await f.getCopy('author',{claimId:'1',rehearseAll:true});
  assert.deepEqual(comparison.rows.map(({issueKey,outcome})=>[issueKey,outcome]),[
    ['CN-1','HOLD'],['CN-2','EMAIL_FALLBACK_READY']
  ]);
  assert.deepEqual(comparison.combined.map(({issueKeys,outcome})=>[issueKeys,outcome]),[
    [['CN-1','CN-2'],'HOLD']
  ]);
  assert.deepEqual(f.reads.sort(),['1','2']);
  const runRovo=createLaunchCopyAction(({accountId})=>({
    workspaces:{get:async()=>workspace},claims:f.service(accountId)
  }));
  const input={workspaceId:'w',claimId:'1',comparisonMode:'all'};
  const plan=await runRovo(input,{accountId:'reviewer'});
  assert.equal(plan.status,'CONTINGENCY_REHEARSAL');
  assert.deepEqual(plan.priorities.map(({issues,outcome})=>[issues,outcome]),[
    [['CN-1'],'HOLD'],[['CN-1','CN-2'],'HOLD'],[['CN-2'],'EMAIL_FALLBACK_READY']
  ]);
  assert.deepEqual(plan.coverage,{HOLD:2,COPY_ONLY:0,EMAIL_FALLBACK_READY:1});
  assert.deepEqual(plan.priorities[2].retainedIssueKeys,['CN-1']);
  assert.doesNotMatch(JSON.stringify(plan),/Reporting update|Download CSV|CSV export is available/);
  assert.equal((await runRovo({...input,slipIssueKey:'CN-2'},{accountId:'reviewer'})).status,'HOLD');
  assert.equal((await runRovo(input,{accountId:'outsider'})).status,'HOLD');
  assert.deepEqual(f.claims,before);
  assert.doesNotMatch(JSON.stringify(comparison),/Reporting update|Download CSV|CSV export is available/);
  f.denied.add('2');
  assert.deepEqual((await f.getCopy('author',{claimId:'1',rehearseAll:true})).rows,[]);
  await assert.rejects(f.getCopy('outsider',{claimId:'1',rehearseAll:true}),/Workspace not accessible/);
  await assert.rejects(f.getCopy('author',{rehearseAll:true}),/Invalid release slip rehearsal/);
});

test('rehearsal picker lists only the selected primary claim’s accessible Jira issues without mutating it', async () => {
  const f = await fixture();
  const fallback = await addFallback(f);
  const list = (actor='author',claimId='1') =>
    f.service(actor).listRehearsalIssues({workspaceId:'w',claimId});
  const initial = structuredClone(f.claims);
  f.releases.set('2','21');
  assert.deepEqual(await list(),['CN-1','CN-2']);
  assert.deepEqual(f.claims,initial);
  await assert.rejects(list('outsider'),/Workspace not accessible/);
  await assert.rejects(list('author',fallback.id),/Claim not accessible/);
  f.denied.add('2');
  await assert.rejects(list(),/Jira evidence unavailable/);
});

test('only an independently approved, live fallback replaces the slipped primary across pages',async()=>{
  const f=await fixture();
  const fallbackEmail={subject:'Reporting update',preview:'Download CSV reports',plain:revised};
  const fallback=await addFallback(f,{fallbackEmail});
  const checkRovo=createLaunchCopyAction(({accountId})=>({
    workspaces:{get:async()=>workspace},claims:f.service(accountId)
  }));
  const checkClaim=()=>checkRovo({workspaceId:'w',claimId:'1'},{accountId:'reviewer'});
  assert.equal((await f.service('author').get({workspaceId:'w',claimId:'1'})).fallbackClaimId,fallback.id);
  assert.equal((await f.service('reviewer').get({workspaceId:'w',claimId:fallback.id})).fallbackContext.wording,combined);
  await assert.rejects(addFallback(f),/Fallback already exists/);
  await f.command('author',fallback.id,'SUBMIT',1);
  f.releases.set('2','21');
  assert.deepEqual((await f.getCopy()).approved.map(item=>item.wording),[control]);
  assert.equal((await checkClaim()).status,'HOLD');
  await assert.rejects(f.command('author',fallback.id,'APPROVE',2),/Action not authorized/);
  await f.command('reviewer',fallback.id,'APPROVE',2,{reviewedFallbackEmail:true});
  const output=await f.getCopy('author',{cursor:'primary-only'});
  assert.deepEqual(output.approved.map(item=>item.wording),[revised]);
  assert.deepEqual(output.approved[0].fallbackFor,{claimId:'1',revision:1,failures:[
    {issueKey:'CN-2',field:'fixVersion',expected:'20',actual:['21']}
  ]});
  assert.deepEqual(output.withheld,[]);
  const scoped = await f.getCopy('reviewer',{claimId:'1'});
  assert.deepEqual(scoped,output);
  assert.deepEqual((await checkClaim()).approved[0].approvedEmail,{
    subject:fallbackEmail.subject,preview:fallbackEmail.preview
  });
  assert.deepEqual((await f.getCopy('reviewer',{claimId:fallback.id})).approved,[]);
  assert.deepEqual((await f.getCopy('reviewer',{claimId:'missing'})).approved,[]);
  await assert.rejects(f.getCopy('outsider',{claimId:'1'}),/Workspace not accessible/);
  await assert.rejects(f.getCopy('reviewer',{claimId:'1',cursor:'next'}),/Invalid scoped copy check/);
  assert.deepEqual((await f.getCopy('author',{cursor:'fallback-only'})).approved,[]);
  f.releases.set('2','20');
  assert.deepEqual((await f.getCopy()).approved.map(item=>item.wording),[combined,control]);
  f.releases.set('2','21');
  f.denied.add('2');
  assert.deepEqual((await f.getCopy()).approved.map(item=>item.wording),[control]);
  assert.deepEqual((await checkClaim()).approved,[]);
  f.denied.delete('2');
  f.onRead(()=>{f.claims.get('1').version=4;});
  const changed=await f.getCopy();
  assert.deepEqual(changed.approved.map(item=>item.wording),[control]);
  assert.deepEqual(changed.withheld,[{claimId:'1',reason:'Claim changed during the check. Try again.'}]);
  f.onRead(undefined);
  f.releases.set('1','21');
  assert.deepEqual((await f.getCopy()).approved,[]);
});

test('fallbacks cannot add evidence, chain, or follow a revised primary',async()=>{
  const f=await fixture();
  await assert.rejects(addFallback(f,{requirements:requirements('1','2')}),/exact subset/);
  await assert.rejects(addFallback(f,{requirements:requirements('3')}),/exact subset/);
  const fallback=await addFallback(f);
  await assert.rejects(addFallback(f,{fallbackFor:{claimId:fallback.id,revision:1}}),/primary revision/);
  await assert.rejects(f.command('author',fallback.id,'REVISE',1,{wording:revised,requirements:requirements('3')}),/exact subset/);
  await f.command('author',fallback.id,'SUBMIT',1);
  await f.command('reviewer',fallback.id,'APPROVE',2);
  await f.command('author','1','REVISE',3,{wording:'Both formats ship this release.',requirements:requirements('1','2')});
  await f.command('author','1','SUBMIT',4);
  await f.command('reviewer','1','APPROVE',5);
  f.releases.set('2','21');
  assert.deepEqual((await f.getCopy()).approved.map(item=>item.wording),[control]);
  await assert.rejects(addFallback(f),/primary revision/);
});
