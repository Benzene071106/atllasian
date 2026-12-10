import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createForgeRepository} from '../src/forge-repository.mjs';
function fixture(){
 const ws=new Map(),rows=new Map();let failure=false;
 const put=(m,k,v,o)=>{if(o?.keyPolicy==='FAIL_IF_EXISTS'&&m.has(k))throw Error('exists');m.set(k,structuredClone(v));};
 class Filter{and(name,predicate){this.name=name;this.predicate=predicate;return this;}}
 const FilterConditions={equalTo:v=>v};
 const kvs={get:async k=>structuredClone(ws.get(k)),set:async(k,v,o)=>put(ws,k,v,o),
 entity:()=>({get:async k=>structuredClone(rows.get(k)),set:async(k,v,o)=>put(rows,k,v,o),query:()=>{let partition,cursor,index,where,limit=10;return {index(n,o){index=n;partition=o?.partition?.[0];return this},where(p){where=p;return this},limit(n){limit=n;return this},cursor(c){cursor=c;return this},async getMany(){const matched=[...rows].filter(([k,v])=>index==='by-key'?where(k):v.workspaceId===partition).sort(([a],[b])=>a.localeCompare(b));return {results:matched.slice(0,limit).map(([key,value])=>({key,value})),nextCursor:cursor?'next':undefined}}}}}),
 transact:()=>{let action;return {set(k,v,o){action={k,v,o};return this},async execute(){if(failure)throw Error('storage offline');const {k,v,o}=action;assert.equal(o.entityName,'lp-claim');if(rows.get(k)?.[o.conditions.name]!==o.conditions.predicate)throw Error('condition failed');rows.set(k,structuredClone(v));}}}};
 return {repo:createForgeRepository({kvs,Filter,FilterConditions,WhereConditions:{greaterThan:x=>k=>k>x,beginsWith:x=>k=>k.startsWith(x)}}),rows,fail:()=>failure=true};
}
const claim=(w='w',id='c',version=1)=>({workspaceId:w,id,version,wording:'CSV',audit:[{actorId:null}]});
test('workspace insert is immutable on duplicate',async()=>{const {repo}=fixture();assert.equal(await repo.insertWorkspace({id:'w',name:'First'}),true);assert.equal(await repo.insertWorkspace({id:'w',name:'Other'}),false);assert.equal((await repo.getWorkspace('w')).name,'First')});
test('claim roundtrip preserves JSON null and history',async()=>{const {repo}=fixture();const c=claim();assert.equal(await repo.insertClaim(c),true);assert.deepEqual(await repo.getClaim('w','c'),c);assert.equal(await repo.insertClaim({...c,wording:'Other'}),false);assert.deepEqual(await repo.getClaim('w','c'),c)});
test('conditional transaction rejects stale version',async()=>{const {repo}=fixture();await repo.insertClaim(claim());assert.equal(await repo.compareAndSet('w','c',1,claim('w','c',2)),true);assert.equal(await repo.compareAndSet('w','c',1,{...claim('w','c',2),wording:'wrong'}),false);assert.equal((await repo.getClaim('w','c')).wording,'CSV')});
test('parallel transitions allow only one writer',async()=>{const {repo}=fixture();await repo.insertClaim(claim());const r=await Promise.all([repo.compareAndSet('w','c',1,claim('w','c',2)),repo.compareAndSet('w','c',1,{...claim('w','c',2),wording:'PDF'})]);assert.equal(r.filter(Boolean).length,1)});
test('storage outage is not reported as successful write',async()=>{const f=fixture();await f.repo.insertClaim(claim());f.fail();await assert.rejects(f.repo.compareAndSet('w','c',1,claim('w','c',2)),/offline/);assert.equal((await f.repo.getClaim('w','c')).version,1)});
test('cross workspace writes and invalid IDs rejected',async()=>{const {repo}=fixture();await assert.rejects(repo.compareAndSet('w','c',1,claim('other','c',2)),/transition/);await assert.rejects(repo.getClaim('w:other','c'),/Invalid/)});
test('history size limit fails without overwriting',async()=>{const {repo}=fixture();await repo.insertClaim(claim());await assert.rejects(repo.compareAndSet('w','c',1,{...claim('w','c',2),wording:'x'.repeat(120001)}),/storage limit/);assert.equal((await repo.getClaim('w','c')).version,1)});
test('workspace query returns only matching claim IDs',async()=>{const {repo}=fixture();await repo.insertClaim(claim());await repo.insertClaim(claim('other','d'));assert.deepEqual(await repo.listClaimIds('w'),{ids:['c'],nextCursor:null})});

test('active approval history reserves space for emergency invalidation',async()=>{const {repo}=fixture();const c={...claim(),approvalState:'APPROVED',history:'x'.repeat(60000)};await repo.insertClaim(c);await assert.rejects(repo.compareAndSet('w','c',1,{...c,version:2,history:'x'.repeat(65000)}),/storage limit/);assert.equal(await repo.compareAndSet('w','c',1,{...c,version:2,approvalState:'NEEDS_REVIEW',history:'x'.repeat(100000)}),true);assert.equal((await repo.getClaim('w','c')).approvalState,'NEEDS_REVIEW')});
test('stable-key scan advances past malformed stored rows',async()=>{const {repo,rows}=fixture();await repo.insertClaim(claim('w','a'));rows.set('claim:w:b',{workspaceId:'bad:id',claimId:'b'});await repo.insertClaim(claim('w','c'));const a=await repo.scanClaims(null,2);assert.deepEqual(a,[{key:'claim:w:a',workspaceId:'w',claimId:'a'},{key:'claim:w:b',invalid:true}]);assert.deepEqual(await repo.scanClaims(a.at(-1).key,2),[{key:'claim:w:c',workspaceId:'w',claimId:'c'}])});
