import ResolverImport from '@forge/resolver';
import { createLaunchCopyAction } from './rovo-launch-copy.mjs';
import { createClaimTools, storageToText, readOnlyRepository } from './rovo-claim-tools.mjs';
import { sampleServices } from './rovo-sample.mjs';
import api, { route, getAppContext } from '@forge/api';
import { kvs, Filter, FilterConditions, WhereConditions } from '@forge/kvs';
import { readIssue, withDeadline } from './jira.mjs';
import { createForgeRepository } from './forge-repository.mjs';
import { createWorkspaceService } from './workspace-service.mjs';
import { createClaimService } from './claim-service.mjs';
import { changedIssue, createMonitor } from './monitor.mjs';
import { countApprovedDependents } from './issue-dependents.mjs';

import {validationAllowed,runCloudValidation} from './cloud-validation.mjs';

// The CommonJS SDK exposes its constructor under .default in ESM bundles.
const Resolver=ResolverImport.default ?? ResolverImport;
const resolver=new Resolver();
const repository=createForgeRepository({kvs,Filter,FilterConditions,WhereConditions});
const requestIssue=reference=>api.asUser().requestJira(route`/rest/api/3/issue/${reference}?fields=status,fixVersions`,{headers:{Accept:'application/json'}});
async function readPage(id){
  try{return await withDeadline(async()=>{
  const response=await api.asUser().requestConfluence(route`/wiki/api/v2/pages/${id}`,{headers:{Accept:'application/json'}});
  if(!response.ok)return null;
  const page=await response.json();
  return {id:String(page.id),status:page.status};
  });}catch{return null;}
}
export const rovoLaunchCopy = createLaunchCopyAction(services);
const requestChangelog=(id,startAt,maxResults)=>api.asUser().requestJira(route`/rest/api/3/issue/${id}/changelog?startAt=${startAt}&maxResults=${maxResults}`,{headers:{Accept:'application/json'}});
const readRepository=readOnlyRepository(repository);
const claimTools=createClaimTools(context=>{
  const actorId=context?.accountId;
  if(!actorId)throw Error('Authentication required');
  return {workspaces:createWorkspaceService({repository:readRepository,actorId,readPage}),repository:readRepository,requestIssue,requestChangelog};
},{sample:sampleServices});
export const rovoFindClaimsAtRisk=claimTools.findClaimsAtRisk;
export const rovoExplainHold=claimTools.explainHold;
export const rovoDraftReviewRequest=claimTools.draftReviewRequest;
export const rovoCanIPromise=claimTools.canPromise;
export const rovoCheckText=claimTools.checkText;

function services(context){
  const actorId=context?.accountId;
  if(!actorId)throw Error('Authentication required');
  const workspaces=createWorkspaceService({repository,actorId,readPage});
  const claims=createClaimService({repository:{...repository,getWorkspace:id=>workspaces.get(id)},requestIssue,actorId});
  // The single primary claim that has a fallback, so Rovo needs no typed claim ID.
  async function primaryClaimId(workspaceId){
    await workspaces.get(workspaceId);
    const primaries=new Set();let cursor;
    for(let i=0;i<3;i++){
      const page=await repository.listClaimIds(workspaceId,cursor);
      for(const claimId of page.ids){
        const c=await claims.get({workspaceId,claimId}).catch(()=>null);
        if(c?.fallbackFor?.claimId)primaries.add(c.fallbackFor.claimId);
      }
      if(!(cursor=page.nextCursor))break;
    }
    return primaries.size===1?[...primaries][0]:undefined;
  }
  return {actorId,workspaces,claims,primaryClaimId,extension:context.extension};
}
function requirementsFor(w,requirements){
  if(!Array.isArray(requirements)||requirements.length<2||requirements.length>10)throw Error('Use one to five evidence issues');
  const groups=new Map();
  for(const r of requirements){
    if(!r||typeof r.issueId!=='string'||!/^\d{1,32}$/.test(r.issueId)||typeof r.expected!=='string'||!/^\d{1,32}$/.test(r.expected)||!['status','fixVersion'].includes(r.field))throw Error('Use numeric Jira issue, status and release IDs');
    if(r.field==='fixVersion'&&r.expected!==w.targetReleaseId)throw Error('Evidence must match the workspace target release');
    const fields=groups.get(r.issueId)||new Set();
    if(fields.has(r.field))throw Error('Duplicate evidence field');
    fields.add(r.field);groups.set(r.issueId,fields);
  }
  if([...groups.values()].some(fields=>fields.size!==2))throw Error('Each issue requires status and release evidence');
  return requirements;
}
const publicErrors=/^(Authentication required|Invalid (workspace|Confluence|release|claim|wording|requirements|requirement|copy cursor|fallback)|Fallback |Reviewer must|Confluence page unavailable|Workspace not accessible|Workspace is not linked|Claim not accessible|Author required|Jira evidence unavailable|Claim ID collision|Workspace ID collision|Stale claim version|Action not authorized|Claim archived|Evidence must pass|Cannot submit|Authorized reviewer|Concurrent update|Duplicate|Use one to five|Use numeric Jira|Evidence must match|Each issue requires|Claim history exceeds)/;
function define(name,fn){
  resolver.define(name,async({payload,context})=>{
    try{return {ok:true,data:await fn(services(context),payload??{})};}
    catch(e){const message=String(e?.message||'');return {ok:false,error:publicErrors.test(message)?message:'Operation failed. Retry or check app permissions.'};}
  });
}
// Preserve original smoke test API contract.
resolver.define('readIssue',async({payload,context})=>{
  if(!context?.accountId)throw Error('Authentication required');
  return readIssue(requestIssue,payload?.reference);
});
define('session',async s=>({accountId:s.actorId}));
define('createWorkspace',(s,p)=>s.workspaces.create(p));
define('getWorkspace',(s,p)=>s.workspaces.get(p.workspaceId));
define('myWorkspaces',(s,p)=>s.workspaces.mine({pageId:typeof p.pageId==='string'?p.pageId:undefined}));
define('listClaimIds',async(s,p)=>{await s.workspaces.get(p.workspaceId);return repository.listClaimIds(p.workspaceId,typeof p.cursor==='string'&&p.cursor.length<2048?p.cursor:undefined);});
define('createClaim',async(s,p)=>{const w=await s.workspaces.get(p.workspaceId);return s.claims.create({...p,requirements:requirementsFor(w,p.requirements)});});
define('getClaim',(s,p)=>s.claims.get(p));
// Issue ID comes from the Forge panel context, never the payload.
define('issueDependents',s=>{
  const id=s.extension?.issue?.id;
  if(s.extension?.type!=='jira:issuePanel'||typeof id!=='string'&&typeof id!=='number')throw Error('Invalid Jira issue ID');
  return countApprovedDependents(readRepository,String(id));
});
// Page ID comes from the Forge content action context, never the payload.
define('releaseNotesCheck',async(s,p)=>{
  const pageId=s.extension?.content?.id;
  if(s.extension?.type!=='confluence:contentAction'||typeof pageId!=='string'||!/^\d{1,32}$/.test(pageId))throw Error('Confluence page unavailable');
  const text=await withDeadline(async()=>{
    const r=await api.asUser().requestConfluence(route`/wiki/api/v2/pages/${pageId}?body-format=storage`,{headers:{Accept:'application/json'}});
    if(!r.ok)throw Error('Confluence page unavailable');
    return storageToText((await r.json())?.body?.storage?.value??'');
  });
  return claimTools.checkText({workspaceId:typeof p.workspaceId==='string'?p.workspaceId:undefined,text},{accountId:s.actorId});
});
define('listRehearsalIssues',(s,p)=>s.claims.listRehearsalIssues(p));
define('compareReleaseSlips',async(s,{workspaceId,claimId})=>{
  const {pageId}=await s.workspaces.get(workspaceId);
  return s.claims.launchCopy({workspaceId,pageId,claimId,rehearseAll:true});
});
define('getLaunchReadyCopy',(s,p)=>{
  const pageId=s.extension?.content?.id;
  if(s.extension?.type!=='confluence:contentAction'||typeof pageId!=='string'||!/^\d{1,32}$/.test(pageId)) throw Error('Confluence page unavailable');
  return s.claims.launchCopy({workspaceId:p.workspaceId,pageId,cursor:p.cursor});
});
define('claimCommand',async(s,p)=>{if(p.action==='REVISE'){const w=await s.workspaces.get(p.workspaceId);requirementsFor(w,p.requirements);}return s.claims.command(p);});
function canValidate(context){
  return validationAllowed({environmentType:getAppContext().environmentType,accountId:context?.accountId,allowedAccount:process.env.LP_VALIDATION_ACCOUNT});
}
resolver.define('validationStatus',async({context})=>({enabled:canValidate(context)}));
resolver.define('runCloudValidation',async({context})=>{
  if(!canValidate(context))return {ok:false,error:'Development diagnostic not authorized'};
  const report=await runCloudValidation({repository,kvs});
  console.log('LP_CLOUD_VALIDATION',JSON.stringify(report));
  return report;
});
export const handler=resolver.getDefinitions();

// These handlers are invoked only by Forge, not exposed as UI resolver actions.
const monitor=createMonitor({repository,requestIssue:reference=>api.asApp().requestJira(route`/rest/api/3/issue/${reference}?fields=status,fixVersions`,{headers:{Accept:'application/json'}})});
export async function jiraChanged(event){
  const changed=changedIssue(event);
  if(!changed)return;
  const result=await monitor.sweep({changed,maxClaims:100,deadline:Date.now()+18000});
  // Do not log claim wording, evidence IDs or user data.
  console.log('Launch Proof Jira event',JSON.stringify({scanned:result.scanned,invalidated:result.invalidated,failed:result.failed,complete:result.complete}));
}
export async function reconcile(){
  const checkpoint=await kvs.get('monitor:checkpoint');
  const result=await monitor.sweep({after:typeof checkpoint?.after==='string'?checkpoint.after:undefined,maxClaims:30,deadline:Date.now()+90000});
  await kvs.set('monitor:checkpoint',{after:result.after||'',checkedAt:new Date().toISOString()});
  console.log('Launch Proof reconciliation',JSON.stringify({scanned:result.scanned,invalidated:result.invalidated,failed:result.failed,complete:result.complete}));
  return {statusCode:200,body:'Reconciliation finished'};
}
