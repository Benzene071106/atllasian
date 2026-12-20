import assert from 'node:assert/strict';
import {test} from 'node:test';
import {contingencyPlan} from '../src/rovo-contingency-plan.mjs';

test('holds the entire plan when a scenario is missing, duplicated, or unresolved',()=>{
  const rows=[{issueKey:'CN-1',outcome:'HOLD'},{issueKey:'CN-8',outcome:'EMAIL_FALLBACK_READY'}];
  for (const combined of [[],[rows[0]],[{issueKeys:['CN-1','CN-8'],outcome:'UNKNOWN'}]]) {
    const result=contingencyPlan({rows,combined});
    assert.equal(result.status,'HOLD');
    assert.equal(result.priorities,undefined);
  }
});

test('holds if a fallback cites the slipped issue as retained evidence',()=>{
  const result=contingencyPlan({rows:[
    {issueKey:'CN-1',outcome:'HOLD'},
    {issueKey:'CN-8',outcome:'EMAIL_FALLBACK_READY',retainedIssueKeys:['CN-8']}
  ],combined:[{issueKeys:['CN-1','CN-8'],outcome:'HOLD'}]});
  assert.equal(result.status,'HOLD');
});
