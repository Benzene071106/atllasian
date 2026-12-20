const ENTITY='lp-claim';
const MAX_BYTES=120000;
// Reserve space for a fail-closed invalidation even when audit history is large.
const ACTIVE_MAX_BYTES=64000;
const check=(ok,msg)=>{if(!ok)throw new Error(msg)};
const validId=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(id);
function key(w,c){check(validId(w)&&validId(c),'Invalid record ID');return 'claim:'+w+':'+c;}
function workspaceKey(id){check(validId(id),'Invalid workspace ID');return 'workspace:'+id;}
const RECENT_MAX=10;
function recentKey(a){check(typeof a==='string'&&/^[A-Za-z0-9:_-]{1,128}$/.test(a),'Invalid account ID');return 'recent:'+a;}
function encode(c){
  const payload=JSON.stringify(c);
  check(Number.isSafeInteger(c.version)&&c.version>0&&c.version<=2147483647,'Invalid claim version');
  const max=['APPROVED','PENDING_REVIEW'].includes(c.approvalState)?ACTIVE_MAX_BYTES:MAX_BYTES;
  check(Buffer.byteLength(payload,'utf8')<=max,'Claim history exceeds demo storage limit');
  const active=['APPROVED','PENDING_REVIEW'].includes(c.approvalState);
  const ids=active?[...new Set((c.requirements||[]).map(r=>r.issueId))]:[];
  check(ids.length<=5&&ids.every(id=>typeof id==='string'&&/^\d{1,32}$/.test(id)),'Invalid indexed evidence IDs');
  return {workspaceId:c.workspaceId,claimId:c.id,revisionVersion:c.version,payload,
    scanKey:key(c.workspaceId,c.id),...Object.fromEntries(Array.from({length:5},(_,i)=>['issue'+(i+1),ids[i]||'-']))};
}
function decode(row,w,c){
  if(!row)return undefined;
  const value=JSON.parse(row.payload);
  check(row.workspaceId===w&&row.claimId===c&&value.workspaceId===w&&value.id===c&&row.revisionVersion===value.version,'Stored claim identity mismatch');
  return value;
}
// All storage writes use the current installation's namespace. No process-local locks.
export function createForgeRepository({kvs,Filter,FilterConditions,WhereConditions}){
  const entity=()=>kvs.entity(ENTITY);
  return {
    async getWorkspace(id){const w=await kvs.get(workspaceKey(id));if(w)check(w.id===id,'Stored workspace identity mismatch');return w;},
    async insertWorkspace(w){
      const k=workspaceKey(w.id);
      try{await kvs.set(k,w,{keyPolicy:'FAIL_IF_EXISTS'});return true;}
      catch(e){if(await kvs.get(k))return false;throw e;}
    },
    // Bounded backfill for workspaces created before the remembered list existed.
    async scanWorkspaces(max=60){
      const found=[];let cursor;
      while(found.length<max){
        let q=kvs.query().where('key',WhereConditions.beginsWith('workspace:')).limit(20);
        if(cursor)q=q.cursor(cursor);
        const page=await q.getMany();
        for(const r of page.results){const w=r.value;if(w&&validId(w.id)&&r.key===workspaceKey(w.id))found.push(w);}
        if(!(cursor=page.nextCursor))break;
      }
      return found.slice(0,max);
    },
    async listRecentWorkspaceIds(accountId){
      const ids=await kvs.get(recentKey(accountId));
      return Array.isArray(ids)?ids.filter(validId).slice(0,RECENT_MAX):[];
    },
    // Convenience list only. Every read still goes through the membership-checked workspace service.
    async rememberWorkspace(accountId,id){
      check(validId(id),'Invalid workspace ID');
      const k=recentKey(accountId),ids=await kvs.get(k);
      const old=Array.isArray(ids)?ids:[];
      if(old[0]===id)return;
      await kvs.set(k,[id,...old.filter(x=>x!==id&&validId(x))].slice(0,RECENT_MAX));
    },
    async getClaim(w,c){return decode(await entity().get(key(w,c)),w,c);},
    async insertClaim(c){
      const k=key(c.workspaceId,c.id),value=encode(c);
      try{await entity().set(k,value,{keyPolicy:'FAIL_IF_EXISTS'});return true;}
      catch(e){if(await entity().get(k))return false;throw e;}
    },
    async compareAndSet(w,c,expected,next){
      const k=key(w,c);
      check(next.workspaceId===w&&next.id===c&&next.version===expected+1,'Invalid claim transition');
      const value=encode(next);
      try{
        await kvs.transact().set(k,value,{entityName:ENTITY,conditions:new Filter().and('revisionVersion',FilterConditions.equalTo(expected))}).execute();
        return true;
      }catch(e){
        const current=await entity().get(k);
        if(!current||current.revisionVersion!==expected)return false;
        throw e;
      }
    },
    async ensureIndexed(c){
      const k=key(c.workspaceId,c.id),value=encode(c);
      const current=await entity().get(k);
      if(!current||current.revisionVersion!==c.version)return false;
      if(['scanKey','issue1','issue2','issue3','issue4','issue5'].every(field=>current[field]===value[field]))return true;
      try{
        await kvs.transact().set(k,value,{entityName:ENTITY,conditions:new Filter().and('revisionVersion',FilterConditions.equalTo(c.version))}).execute();
        return true;
      }catch(e){
        const latest=await entity().get(k);
        if(!latest||latest.revisionVersion!==c.version)return false;
        throw e;
      }
    },
    async scanClaims(after,limit=10){
      check(!after||typeof after==='string'&&after.startsWith('claim:'),'Invalid scan checkpoint');
      const q=entity().query().index('by-key').where(after?WhereConditions.greaterThan(after):WhereConditions.beginsWith('claim:')).limit(Math.max(1,Math.min(10,limit)));
      const page=await q.getMany();
      return page.results.map(r=>{const w=r.value?.workspaceId,c=r.value?.claimId;return validId(w)&&validId(c)&&key(w,c)===r.key?{key:r.key,workspaceId:w,claimId:c,...(r.value.scanKey!==r.key?{needsIndex:true}:{})}:{key:r.key,invalid:true};});
    },
    async scanAffected(issueId,after,limit=10){
      check(typeof issueId==='string'&&/^\d{1,32}$/.test(issueId),'Invalid indexed issue ID');
      check(!after||typeof after==='string'&&after.startsWith('claim:'),'Invalid scan checkpoint');
      const count=Math.max(1,Math.min(10,limit));
      const found=new Map();
      // All five indexes share the same unique, stable range key. Merge their
      // first N rows before returning N results, so a checkpoint skips none.
      for(let i=1;i<=5;i++){
        let q=entity().query().index('by-issue-'+i,{partition:[issueId]}).limit(count);
        if(after)q=q.where(WhereConditions.greaterThan(after));
        const page=await q.getMany();
        for(const r of page.results){
          const w=r.value?.workspaceId,c=r.value?.claimId;
          const valid=validId(w)&&validId(c)&&key(w,c)===r.key&&r.value.scanKey===r.key;
          found.set(r.key,valid?{key:r.key,workspaceId:w,claimId:c}:{key:r.key,invalid:true});
        }
      }
      return [...found.values()].sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0).slice(0,count);
    },
    async listClaimIds(w,cursor){
      check(validId(w),'Invalid workspace ID');
      let q=entity().query().index('by-workspace',{partition:[w]}).limit(10);
      if(cursor)q=q.cursor(cursor);
      const page=await q.getMany();
      const ids=page.results.filter(r=>r.value.workspaceId===w&&validId(r.value.claimId)).map(r=>r.value.claimId);
      return {ids,nextCursor:page.nextCursor??null};
    }
  };
}
