// requestIssue is a trusted server-side callback, using the correct Forge auth context.
export async function readIssue(requestIssue, reference) {
  if (typeof reference !== 'string' || !/^(?:[0-9]+|[A-Z][A-Z0-9_]*-[0-9]+)$/i.test(reference) || reference.length > 80) {
    throw new Error('Invalid Jira issue ID or key');
  }
  try {
    const response = await requestIssue(reference);
    if (!response.ok) return {state:'UNKNOWN', reason:[401,403,404].includes(response.status) ? 'Evidence unavailable or access denied' : 'Jira request failed'};
    const issue = await response.json();
    const fields = issue?.fields;
    if (typeof issue?.id !== 'string' || !issue.id || issue.id.length > 32 || typeof issue?.key !== 'string' || !issue.key || issue.key.length > 80 || typeof fields?.status?.id !== 'string' || !fields.status.id || fields.status.id.length > 32 || !fields.status.id.trim() || !Array.isArray(fields.fixVersions) || fields.fixVersions.length > 50 || !Array.from(fields.fixVersions).every(v => typeof v?.id === 'string' && v.id.trim() && v.id.length <= 32)) {
      return {state:'UNKNOWN',reason:'Incomplete Jira evidence'};
    }
    if (/^[0-9]+$/.test(reference) && issue.id !== reference) return {state:'UNKNOWN',reason:'Unexpected issue identity'};
    return {state:'AVAILABLE', evidence:{id:issue.id,key:issue.key,statusId:fields.status.id,statusName:typeof fields.status.name === 'string' ? fields.status.name.slice(0,200) : fields.status.id,fixVersionIds:[...new Set(fields.fixVersions.map(v=>v.id))].sort(),fixVersions:fields.fixVersions.map(v=>({id:v.id,name:typeof v.name === 'string' ? v.name.slice(0,200) : v.id}))}};
  } catch {
    return {state:'UNKNOWN',reason:'Jira evidence could not be retrieved'};
  }
}

export async function collectEvidence(requestIssue, requirements) {
  const ids = [...new Set(requirements.map(r=>r.issueId))];
  const evidence = new Map();
  // Sequential reads keep request fan-out bounded for the MVP.
  for (const id of ids) {
    const result = await readIssue(requestIssue,id);
    if (result.state === 'AVAILABLE') evidence.set(id,result.evidence);
  }
  return evidence;
}
