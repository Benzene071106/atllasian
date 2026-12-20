import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collectEvidence, EvidenceBudgetExceeded } from '../src/jira.mjs';

// Timers can fire a little before Date.now() reaches the deadline. A read cut short
// by the remaining budget must still count as an exhausted budget, never as missing evidence.
test('budget-capped Jira timeout is a budget stop even if the clock lags the timer', async () => {
  const realNow = Date.now;
  let lag = 0;
  Date.now = () => realNow() - lag;
  try {
    const deadline = Date.now() + 30;
    const hang = () => { lag = 25; return new Promise(() => {}); };
    await assert.rejects(collectEvidence(hang, [{ issueId: '1' }], { deadline }), EvidenceBudgetExceeded);
  } finally { Date.now = realNow; }
});

test('a timeout shorter than the remaining budget is still unavailable evidence', async () => {
  const evidence = await collectEvidence(() => new Promise(() => {}), [{ issueId: '1' }], { deadline: Date.now() + 5000, timeoutMs: 20 });
  assert.equal(evidence.size, 0);
});
