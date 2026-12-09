import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createWorkspaceService} from '../src/workspace-service.mjs';
function fixture(){
 const db=new Map();let denied=false,reads=0;
 const repository={getWorkspace:async id=>db.get(id),insertWorkspace:async w=>{if(db.has(w.id))return false;db.set(w.id,structuredClone(w));return true}};
 const service=actorId=>createWorkspaceService({repository,actorId,newId:()=> 'w',readPage:async id=>{reads++;return denied?null:{id,status:'current'}}});
 const input={name:'Demo',pageId:'3407874',targetReleaseId:'10100',reviewerId:'reviewer'};
 return {service,input,db,deny:()=>denied=true,reads:()=>reads};
}
test('owner identity comes from authenticated context',async()=>{const f=fixture(),w=await f.service('author').create({...f.input,ownerId:'outsider'});assert.equal(w.ownerId,'author');assert.deepEqual(w.memberIds,['author','reviewer']);assert.equal((await f.service('reviewer').get('w')).id,'w')});
test('self review rejected',async()=>{const f=fixture();await assert.rejects(f.service('author').create({...f.input,reviewerId:'author'}),/different account/);assert.equal(f.db.size,0)});
test('nonmember cannot probe Confluence page',async()=>{const f=fixture();await f.service('author').create(f.input);const n=f.reads();await assert.rejects(f.service('outsider').get('w'),/not accessible/);assert.equal(f.reads(),n)});
test('revoked page permission denies existing workspace',async()=>{const f=fixture();await f.service('author').create(f.input);f.deny();await assert.rejects(f.service('author').get('w'),/page unavailable/)});
test('invalid page and release IDs rejected',async()=>{const f=fixture();await assert.rejects(f.service('author').create({...f.input,pageId:'../'}),/page ID/);await assert.rejects(f.service('author').create({...f.input,targetReleaseId:'v2.0'}),/release ID/)});
