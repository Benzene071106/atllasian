import {validSlipIssueKey} from './release-slip-rehearsal.mjs';
import {releaseSlipPairs} from './release-slip-pairs.mjs';

const outcomes = ['HOLD','COPY_ONLY','EMAIL_FALLBACK_READY'];
const nextAction = {
  HOLD:'Prepare a fallback and get independent reviewer approval.',
  COPY_ONLY:'Get independent approval for the exact fallback email.',
  EMAIL_FALLBACK_READY:'Stage the approved fallback and run Inbox Proof at send time.'
};

export function contingencyPlan({rows,combined,checkedAt,releaseId,reason}) {
  if (!rows?.length) return {status:'HOLD',reason:reason ?? 'No rehearsals could be verified.'};
  const scenarios = [...rows,...(combined ?? [])].map(scenario=>({
    issues:scenario?.issueKeys ?? [scenario?.issueKey],outcome:scenario?.outcome,
    retainedIssueKeys:scenario?.retainedIssueKeys
  }));
  const keys = [...new Set(rows.map(row=>row?.issueKey))].sort();
  const expected = new Set([...keys.map(key=>[key]),...releaseSlipPairs(keys)].map(issues=>issues.join('/')));
  if (scenarios.length !== expected.size || !scenarios.every(({issues,outcome})=>
    Array.isArray(issues) && issues.every(validSlipIssueKey) && outcomes.includes(outcome) &&
    expected.delete([...issues].sort().join('/'))
  )) return {status:'HOLD',reason:'Some rehearsal outcomes could not be verified. Run the contingency review again.'};
  if (scenarios.some(({issues,outcome,retainedIssueKeys})=>outcome!=='HOLD' &&
      (!Array.isArray(retainedIssueKeys) || !retainedIssueKeys.length || !retainedIssueKeys.every(key=>
        validSlipIssueKey(key) && keys.includes(key) && !issues.includes(key))))) {
    return {status:'HOLD',reason:'The Jira evidence retained by a fallback could not be verified.'};
  }
  const priorities = outcomes.flatMap(outcome => scenarios
    .filter(scenario => scenario.outcome === outcome)
    .map(({issues,retainedIssueKeys})=>({issues,outcome,
      ...(outcome==='HOLD'?{}:{retainedIssueKeys}),nextAction:nextAction[outcome]})));
  const coverage=Object.fromEntries(outcomes.map(outcome=>[
    outcome,priorities.filter(scenario=>scenario.outcome===outcome).length
  ]));
  return {status:'CONTINGENCY_REHEARSAL',hypothetical:true,canSendNow:false,releaseId,checkedAt,priorities,coverage,
    finalStep:'Run Inbox Proof on the exact queued email at send time.'};
}
