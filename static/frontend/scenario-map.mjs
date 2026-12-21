// Builds the Scenario Map grid from compareReleaseSlips data. Diagonal = one issue slips,
// upper cells = two issues slip together. Missing scenarios stay HOLD (fail closed).
export const OUTCOMES = {
  EMAIL_FALLBACK_READY: {short:'Email OK', label:'Approved email survives', tone:'pass'},
  COPY_ONLY: {short:'Copy only', label:'Approved wording only', tone:'warn'},
  HOLD: {short:'Hold', label:'Hold', tone:'fail'}
};
export function scenarioGrid(rows = [], combined = []) {
  const keys = [...new Set(rows.map(r => r.issueKey))].sort();
  const find = issues => {
    const id = [...issues].sort().join('/');
    const r = issues.length === 1 ? rows.find(x => x.issueKey === issues[0]) : combined.find(x => [...x.issueKeys].sort().join('/') === id);
    return {id, issues, outcome: OUTCOMES[r?.outcome] ? r.outcome : 'HOLD', reason: r?.reason ?? 'Not rehearsed. Treat as Hold.'};
  };
  return {keys, cells: keys.map((a, i) => keys.map((b, j) => j < i ? null : find(i === j ? [a] : [a, b])))};
}
