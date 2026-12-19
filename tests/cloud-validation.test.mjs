import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validationAllowed,runCloudValidation} from '../src/cloud-validation.mjs';
const fixture=({missingSlot,locked=false,failCleanup=false}={})=>{
 const rows=new Map(),locks=new Map();let counter=0;
 if(locked)locks.set('lp:live-validation-lock',{runId:'other'});
 const kvs={async set(k,v){if(locks.has(k))throw Error('locked');locks.set(k,v)},async delete(k){locks.delete(k)},entity:()=>({async delete(k){if(failCleanup)throw Error('offline');rows.delete(k)}})};
 const key=(w,c)=>'claim:'+w+':'+c;
 const repository={
 async insertClaim(c){const k=key(c.workspaceId,c.id);if(rows.has(k))return false;rows.set(k,structuredClone(c));return true;},
 async getClaim(w,c){return structuredClone(rows.get(key(w,c)))},
 async compareAndSet(w,c,v,n){const k=key(w,c);if(rows.get(k)?.version!==v)return false;rows.set(k,structuredClone(n));return true;},
 async listClaimIds(w){return {ids:[...rows.values()].filter(c=>c.workspaceId===w).map(c=>c.id)}},
 async scanAffected(id){
   return [...rows].filter(([,c])=>{
     const slots=[...new Set(c.requirements.map(r=>r.issueId))];
     const slot=slots.indexOf(id);
     return slot>=0&&slot!==missingSlot;
   }).map(([key])=>({key}));
 }
 };
 return {rows,locks,args:{kvs,repository,id:()=>String(++counter).padStart(32,'0'),wait:async()=>{}}};
};
test('cloud diagnostic authorization fails closed in every non-development environment',()=>{
 for(const environmentType of ['PRODUCTION','STAGING','development',undefined,null])assert.equal(validationAllowed({environmentType,accountId:'a',allowedAccount:'a'}),false);
 assert.equal(validationAllowed({environmentType:'DEVELOPMENT',accountId:'a',allowedAccount:'b'}),false);
 assert.equal(validationAllowed({environmentType:'DEVELOPMENT',accountId:'a'}),false);
 assert.equal(validationAllowed({environmentType:'DEVELOPMENT',accountId:'a',allowedAccount:'a'}),true);
});
test('diagnostic verifies actual adapter contract and cleans all synthetic records',async()=>{
 const f=fixture();const r=await runCloudValidation(f.args);
 assert.equal(r.ok,true);assert.equal(r.checks.length,4);assert.deepEqual(r.checks[1].details,{attempted:4,committed:1,rejected:3});
 assert.deepEqual(r.checks.at(-1).details,{attempts:1,issueSlotsVerified:5});
 assert.equal(f.rows.size,0);assert.equal(f.locks.size,0);
});
test('index invisibility never reported as success and cleanup still runs',async()=>{
 const f=fixture({missingSlot:4});const r=await runCloudValidation(f.args);
 assert.equal(r.ok,false);assert.equal(r.checks.at(-1).ok,false);assert.equal(r.cleanup,true);assert.equal(f.rows.size,0);
});
test('concurrent diagnostic lock rejects new run without touching prior lock',async()=>{
 const f=fixture({locked:true});const r=await runCloudValidation(f.args);assert.equal(r.ok,false);assert.equal(f.rows.size,0);assert.equal(f.locks.get('lp:live-validation-lock').runId,'other');
});
test('cleanup failure makes diagnostic fail and preserves lock for manual inspection',async()=>{
 const f=fixture({failCleanup:true});const r=await runCloudValidation(f.args);assert.equal(r.ok,false);assert.equal(r.cleanup,false);assert.equal(f.locks.size,1);
});
