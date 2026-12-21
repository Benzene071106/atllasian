import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scenarioGrid } from '../static/frontend/scenario-map.mjs';

test('scenario grid puts singles on the diagonal and pairs above it', () => {
  const g = scenarioGrid(
    [{ issueKey: 'CN-2', outcome: 'EMAIL_FALLBACK_READY', reason: 'r2' }, { issueKey: 'CN-1', outcome: 'HOLD', reason: 'r1' }],
    [{ issueKeys: ['CN-2', 'CN-1'], outcome: 'COPY_ONLY', reason: 'both' }]);
  assert.deepEqual(g.keys, ['CN-1', 'CN-2']);
  assert.equal(g.cells[0][0].outcome, 'HOLD');
  assert.equal(g.cells[1][1].outcome, 'EMAIL_FALLBACK_READY');
  assert.equal(g.cells[0][1].outcome, 'COPY_ONLY');
  assert.equal(g.cells[1][0], null);
});

test('missing or unknown outcomes are shown as Hold', () => {
  const g = scenarioGrid([{ issueKey: 'A-1', outcome: 'WEIRD' }, { issueKey: 'A-2', outcome: 'COPY_ONLY' }], []);
  assert.equal(g.cells[0][0].outcome, 'HOLD');
  assert.equal(g.cells[0][1].outcome, 'HOLD');
  assert.match(g.cells[0][1].reason, /Not rehearsed/);
  assert.deepEqual(scenarioGrid().keys, []);
});
