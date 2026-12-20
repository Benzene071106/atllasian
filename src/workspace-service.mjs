import {randomUUID} from 'node:crypto';
const ensure=(condition,message)=>{if(!condition)throw new Error(message)};
const numeric=id=>typeof id==='string'&&/^\d{1,32}$/.test(id);
const account=id=>typeof id==='string'&&/^[A-Za-z0-9:_-]{1,128}$/.test(id);
const workspaceId=id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(id);
export function createWorkspaceService({repository,actorId,readPage,newId=randomUUID}){
  ensure(account(actorId),'Authentication required');
  async function requirePage(pageId){
    ensure(numeric(pageId),'Invalid Confluence page ID');
    const page=await readPage(pageId);
    ensure(page?.id===pageId&&page.status==='current','Confluence page unavailable');
    return page;
  }
  // Remembering is best effort; it never grants access.
  const remember=async(accountId,id)=>{try{await repository.rememberWorkspace?.(accountId,id)}catch{}};
  return {
    async create({name,pageId,targetReleaseId,reviewerId}){
      ensure(typeof name==='string'&&name.trim()&&name.length<=120,'Invalid workspace name');
      ensure(numeric(targetReleaseId),'Invalid release ID');
      ensure(!reviewerId||(account(reviewerId)&&reviewerId!==actorId),'Reviewer must be a different account');
      await requirePage(pageId);
      const w={id:newId(),name:name.trim(),pageId,targetReleaseId,ownerId:actorId,authorIds:[actorId],reviewerIds:reviewerId?[reviewerId]:[],memberIds:reviewerId?[actorId,reviewerId]:[actorId]};
      ensure(await repository.insertWorkspace(w),'Workspace ID collision');
      for(const member of w.memberIds)await remember(member,w.id);
      return w;
    },
    async get(id){
      ensure(workspaceId(id),'Invalid workspace ID');
      const w=await repository.getWorkspace(id);
      ensure(w?.id===id&&w.memberIds.includes(actorId),'Workspace not accessible');
      await requirePage(w.pageId);
      await remember(actorId,id);
      return w;
    },
    // Workspaces this account created, was added to, or opened before. Optional page filter.
    async mine({pageId}={}){
      ensure(pageId===undefined||numeric(pageId),'Invalid Confluence page ID');
      let ids=await repository.listRecentWorkspaceIds?.(actorId)??[];
      if(!ids.length&&repository.scanWorkspaces){
        // Membership is still checked below for every workspace.
        const all=await repository.scanWorkspaces().catch(()=>[]);
        ids=all.filter(w=>Array.isArray(w.memberIds)&&w.memberIds.includes(actorId)).map(w=>w.id).slice(0,10);
        for(const id of [...ids].reverse())await remember(actorId,id);
      }
      const found=[];
      for(const id of ids){
        const w=await repository.getWorkspace(id).catch(()=>null);
        if(w?.id!==id||!w.memberIds.includes(actorId)||(pageId&&w.pageId!==pageId))continue;
        if(!await readPage(w.pageId).then(p=>p?.id===w.pageId&&p.status==='current',()=>false))continue;
        found.push({id:w.id,name:w.name,pageId:w.pageId,targetReleaseId:w.targetReleaseId,role:w.reviewerIds.includes(actorId)?'reviewer':'author'});
      }
      return found;
    }
  }
}
