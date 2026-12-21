// A bounded wait includes the response body, not just the initial HTTP response.
// Promise.race does not cancel a provider request; the late result is ignored.
export async function withDeadline(operation, timeoutMs=4000) {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(operation),
      new Promise((_,reject)=>{timer=setTimeout(()=>reject(new EvidenceTimeout()),timeoutMs);})
    ]);
  } finally {clearTimeout(timer);}
}
class EvidenceTimeout extends Error {
  constructor(){super('Evidence request timed out');}
}
export class EvidenceBudgetExceeded extends Error {
  constructor(){super('Jira evidence unavailable: time budget exceeded');}
}
// requestIssue is a trusted server-side callback, using the correct Forge auth context.
export async function readIssue(requestIssue, reference, {timeoutMs=4000}={}) {
  if (typeof reference !== 'string' || !/^(?:[0-9]+|[A-Z][A-Z0-9_]*-[0-9]+)$/i.test(reference) || reference.length > 80) {
    throw new Error('Invalid Jira issue ID or key');
  }
  try {
    return await withDeadline(async()=>{
    const response = await requestIssue(reference);
    if (!response.ok) return {state:'UNKNOWN', reason:[401,403,404].includes(response.status) ? 'Evidence unavailable or access denied' : 'Jira request failed'};
    const issue = await response.json();
    const fields = issue?.fields;
    if (typeof issue?.id !== 'string' || !issue.id || issue.id.length > 32 || typeof issue?.key !== 'string' || !issue.key || issue.key.length > 80 || typeof fields?.status?.id !== 'string' || !fields.status.id || fields.status.id.length > 32 || !fields.status.id.trim() || !Array.isArray(fields.fixVersions) || fields.fixVersions.length > 50 || !Array.from(fields.fixVersions).every(v => typeof v?.id === 'string' && v.id.trim() && v.id.length <= 32)) {
      return {state:'UNKNOWN',reason:'Incomplete Jira evidence'};
    }
    if (/^[0-9]+$/.test(reference) && issue.id !== reference) return {state:'UNKNOWN',reason:'Unexpected issue identity'};
    return {state:'AVAILABLE', evidence:{id:issue.id,key:issue.key,statusId:fields.status.id,statusName:typeof fields.status.name === 'string' ? fields.status.name.slice(0,200) : fields.status.id,fixVersionIds:[...new Set(fields.fixVersions.map(v=>v.id))].sort(),fixVersions:fields.fixVersions.map(v=>({id:v.id,name:typeof v.name === 'string' ? v.name.slice(0,200) : v.id}))}};
    },timeoutMs);
  } catch (error) {
    return {state:'UNKNOWN',reason:'Jira evidence could not be retrieved',...(error instanceof EvidenceTimeout&&{timedOut:true})};
  }
}

export async function collectEvidence(requestIssue, requirements, {deadline=Date.now()+15000, timeoutMs=4000}={}) {
  const ids = [...new Set(requirements.map(r=>r.issueId))];
  const evidence = new Map();
  // Sequential reads keep request fan-out bounded for the MVP.
  for (const id of ids) {
    const remaining=deadline-Date.now();
    if(remaining<=0)throw new EvidenceBudgetExceeded();
    const result = await readIssue(requestIssue,id,{timeoutMs:Math.min(timeoutMs,remaining)});
    // A timer can fire slightly before Date.now() reaches the deadline; a read cut short by the budget is a budget stop.
    if(Date.now()>=deadline||result.timedOut&&remaining<=timeoutMs)throw new EvidenceBudgetExceeded();
    if (result.state === 'AVAILABLE') evidence.set(id,result.evidence);
  }
  return evidence;
}
