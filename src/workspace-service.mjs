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
  return {
    async create({name,pageId,targetReleaseId,reviewerId}){
      ensure(typeof name==='string'&&name.trim()&&name.length<=120,'Invalid workspace name');
      ensure(numeric(targetReleaseId),'Invalid release ID');
      ensure(!reviewerId||(account(reviewerId)&&reviewerId!==actorId),'Reviewer must be a different account');
      await requirePage(pageId);
      const w={id:newId(),name:name.trim(),pageId,targetReleaseId,ownerId:actorId,authorIds:[actorId],reviewerIds:reviewerId?[reviewerId]:[],memberIds:reviewerId?[actorId,reviewerId]:[actorId]};
      ensure(await repository.insertWorkspace(w),'Workspace ID collision');
      return w;
    },
    async get(id){
      ensure(workspaceId(id),'Invalid workspace ID');
      const w=await repository.getWorkspace(id);
      ensure(w?.id===id&&w.memberIds.includes(actorId),'Workspace not accessible');
      await requirePage(w.pageId);
      return w;
    }
  }
}
