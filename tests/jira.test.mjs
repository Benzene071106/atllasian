import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readIssue, collectEvidence, EvidenceBudgetExceeded } from '../src/jira.mjs';
import { verify } from '../src/verification.mjs';
const issue = {id:'100',key:'LP-1',fields:{status:{id:'3',name:'Done'},fixVersions:[{id:'20',name:'v2.0'}],description:'private'}};
const reply = (data=issue) => ({ok:true,json:async()=>data});
test('normalizes Jira response and excludes description',async()=>{const r=await readIssue(async()=>reply(),'100');assert.equal(r.state,'AVAILABLE');assert.deepEqual(r.evidence.fixVersionIds,['20']);assert.equal(r.evidence.statusId,'3');assert.equal('description' in r.evidence,false);});
test('accepts issue key',async()=>assert.equal((await readIssue(async()=>reply(),'LP-1')).state,'AVAILABLE'));
test('blocks invalid paths before invoking API',async()=>{let called=false;await assert.rejects(readIssue(async()=>{called=true;},'../issue'),/Invalid/);assert.equal(called,false);});
test('permission and missing issue errors fail closed',async()=>{for(const status of [401,403,404])assert.equal((await readIssue(async()=>({ok:false,status}),'100')).state,'UNKNOWN');});
test('network and rate limit errors fail closed',async()=>{assert.equal((await readIssue(async()=>{throw Error('network');},'100')).state,'UNKNOWN');assert.equal((await readIssue(async()=>({ok:false,status:429}),'100')).state,'UNKNOWN');});
test('malformed fields cannot pass',async()=>assert.equal((await readIssue(async()=>reply({id:'100',key:'LP-1',fields:{status:{id:'3'}}}),'100')).state,'UNKNOWN'));
test('different numeric issue ID cannot pass',async()=>assert.equal((await readIssue(async()=>reply(),'101')).state,'UNKNOWN'));
test('empty fix versions are valid evidence but fail release requirement',async()=>{const data=structuredClone(issue);data.fields.fixVersions=[];const e=await collectEvidence(async()=>reply(data),[{issueId:'100'}]);assert.equal(verify([{id:'v',issueId:'100',field:'fixVersion',expected:'20'}],e).state,'FAIL');});
test('collect deduplicates issue calls and handles missing evidence',async()=>{let calls=0;const e=await collectEvidence(async id=>{calls++;return id==='100'?reply():{ok:false,status:404};},[{issueId:'100'},{issueId:'100'},{issueId:'101'}]);assert.equal(calls,2);assert.equal(e.size,1);assert.equal(e.has('101'),false);});

test('100 stalled Jira requests are bounded and fail closed',async()=>{const results=await Promise.all(Array.from({length:100},()=>readIssue(()=>new Promise(()=>{}),'100',{timeoutMs:10})));assert.equal(results.length,100);assert.ok(results.every(r=>r.state==='UNKNOWN'));});
test('stalled response body is bounded too',async()=>{const r=await readIssue(async()=>({ok:true,json:()=>new Promise(()=>{})}),'100',{timeoutMs:10});assert.equal(r.state,'UNKNOWN');});
test('expired evidence budget does not start a network request',async()=>{let called=false;await assert.rejects(collectEvidence(async()=>{called=true;return reply();},[{issueId:'100'}],{deadline:Date.now()-1}),EvidenceBudgetExceeded);assert.equal(called,false);});
