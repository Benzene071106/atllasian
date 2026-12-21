import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWorkspaceService } from '../src/workspace-service.mjs';
import { createLaunchCopyAction } from '../src/rovo-launch-copy.mjs';

function fixture() {
  const db = new Map(), recent = new Map(); let n = 0;
  const repository = {
    getWorkspace: async id => db.get(id),
    insertWorkspace: async w => { db.set(w.id, structuredClone(w)); return true; },
    listRecentWorkspaceIds: async a => recent.get(a) ?? [],
    rememberWorkspace: async (a, id) => recent.set(a, [id, ...(recent.get(a) ?? []).filter(x => x !== id)])
  };
  const service = actorId => createWorkspaceService({ repository, actorId, newId: () => 'w' + (++n), readPage: async id => ({ id, status: 'current' }) });
  return { service, db, recent };
}
const input = { name: 'Demo', pageId: '100', targetReleaseId: '10100', reviewerId: 'reviewer' };

test('creator and reviewer see a new workspace without typing its ID', async () => {
  const f = fixture();
  await f.service('author').create(input);
  assert.deepEqual((await f.service('author').mine()).map(w => [w.id, w.role]), [['w1', 'author']]);
  assert.deepEqual((await f.service('reviewer').mine()).map(w => [w.id, w.role]), [['w1', 'reviewer']]);
  assert.deepEqual(await f.service('outsider').mine(), []);
});

test('remembered list never grants access and filters by page', async () => {
  const f = fixture();
  await f.service('author').create(input);
  await f.service('author').create({ ...input, pageId: '200' });
  f.recent.set('outsider', ['w1']);
  assert.deepEqual(await f.service('outsider').mine(), []);
  assert.deepEqual((await f.service('author').mine({ pageId: '200' })).map(w => w.id), ['w2']);
  await assert.rejects(f.service('author').mine({ pageId: '../' }), /page ID/);
});

test('opening an existing workspace remembers it for that account', async () => {
  const f = fixture();
  await f.service('author').create(input);
  f.recent.clear();
  await f.service('reviewer').get('w1');
  assert.deepEqual((await f.service('reviewer').mine()).map(w => w.id), ['w1']);
});

const ctx = { principal: { accountId: 'reviewer' } };
const page = { releaseId: '20', checkedAt: 't', approved: [], withheld: [] };
function action({ mine, primary }) {
  const calls = [];
  const run = createLaunchCopyAction(() => ({
    workspaces: { mine: async q => { calls.push(['mine', q]); return mine; }, get: async id => ({ pageId: '123', id }) },
    claims: { launchCopy: async q => { calls.push(['copy', q]); return q.rehearseAll ? { ...page, scenarios: [] } : page; } },
    primaryClaimId: async () => primary
  }));
  return { run, calls };
}

test('Rovo finds the only workspace and primary claim on the current page', async () => {
  const { run, calls } = action({ mine: [{ id: 'launch' }], primary: 'pdf' });
  await run({ comparisonMode: 'all', context: { confluence: { contentId: '123' } } }, ctx);
  assert.deepEqual(calls[0], ['mine', { pageId: '123' }]);
  const copy = calls.find(c => c[0] === 'copy')[1];
  assert.equal(copy.workspaceId, 'launch');
  assert.equal(copy.claimId, 'pdf');
});

test('Rovo holds instead of guessing when the workspace or claim is ambiguous', async () => {
  for (const mine of [[], [{ id: 'a' }, { id: 'b' }]]) {
    const { run, calls } = action({ mine, primary: 'pdf' });
    assert.equal((await run({ comparisonMode: 'all' }, ctx)).status, 'HOLD');
    // Several workspaces may be probed for approved wording, but never checked with a guessed claim or mode.
    assert.equal(calls.some(c => c[0] === 'copy' && (c[1].claimId || c[1].rehearseAll || c[1].slipIssueKey)), false);
  }
  const { run, calls } = action({ mine: [{ id: 'launch' }], primary: undefined });
  assert.equal((await run({ slipIssueKey: 'KAN-2' }, ctx)).status, 'HOLD');
  assert.equal(calls.some(c => c[0] === 'copy'), false);
});

test('workspaces made before the remembered list are found for members only', async () => {
  const f = fixture();
  await f.service('author').create(input);
  f.recent.clear();
  f.db.set('w9', { ...f.db.get('w1'), id: 'w9', memberIds: ['someone'] });
  const repoScan = [...f.db.values()];
  const svc = a => createWorkspaceService({ repository: {
    getWorkspace: async id => f.db.get(id), listRecentWorkspaceIds: async x => f.recent.get(x) ?? [],
    rememberWorkspace: async (x, id) => f.recent.set(x, [id, ...(f.recent.get(x) ?? [])]), scanWorkspaces: async () => repoScan
  }, actorId: a, readPage: async id => ({ id, status: 'current' }) });
  assert.deepEqual((await svc('reviewer').mine()).map(w => w.id), ['w1']);
  assert.deepEqual(f.recent.get('reviewer'), ['w1']);
  assert.deepEqual(await svc('outsider').mine(), []);
});

test('Launch Send Check (the real InboxAction path) finds workspaces without typing', async () => {
  const { findSendWorkspaces } = await import('../static/frontend/inbox/pick-workspace.mjs');
  const a = { id: 'a', name: 'A' }, b = { id: 'b', name: 'B' };
  const read = async q => q.pageId === '1' ? [a] : q.pageId ? [] : [a, b];
  assert.deepEqual(await findSendWorkspaces(read, 1), { list: [a], auto: 'a' });
  assert.deepEqual(await findSendWorkspaces(read, '2'), { list: [a, b], auto: '' });
  assert.deepEqual(await findSendWorkspaces(read, undefined), { list: [a, b], auto: '' });
  const { readFile } = await import('node:fs/promises');
  const build = await readFile(new URL('../scripts/inbox-build.mjs', import.meta.url), 'utf8');
  assert.match(build, /inbox\/InboxAction\.jsx/);
  const action = await readFile(new URL('../static/frontend/inbox/InboxAction.jsx', import.meta.url), 'utf8');
  assert.match(action, /findSendWorkspaces/);
});

test('Rovo lists workspace names on ambiguity so the user picks by name', async () => {
  const { run } = action({ mine: [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Beta' }], primary: 'pdf' });
  const r = await run({ comparisonMode: 'all' }, ctx);
  assert.equal(r.status, 'HOLD');
  assert.deepEqual(r.workspaces, [{ id: 'a', name: 'Alpha' }, { id: 'b', name: 'Beta' }]);
});

test('with several workspaces Rovo picks the only one that has approved wording, else asks once', async () => {
  const approved = { ...page, checkedAt: '2026-12-21T00:00:00.000Z', approved: [{ claimId: 'c', wording: 'Download reports as CSV.', issueKeys: ['CN-1'] }] };
  const make = withApproved => createLaunchCopyAction(() => ({
    workspaces: { mine: async () => [{ id: 'a', name: 'A', pageId: '1' }, { id: 'b', name: 'B', pageId: '2' }, { id: 'c', name: 'C', pageId: '3' }],
      get: async id => ({ pageId: { a: '1', b: '2', c: '3' }[id], id }) },
    claims: { launchCopy: async q => withApproved.includes(q.workspaceId) ? approved : page },
    primaryClaimId: async () => undefined
  }));
  const one = await make(['b'])({}, ctx);
  assert.equal(one.status, 'APPROVED_COPY_AVAILABLE');
  assert.equal(one.approved[0].wording, 'Download reports as CSV.');
  const two = await make(['a', 'b'])({}, ctx);
  assert.equal(two.status, 'HOLD');
  assert.deepEqual(two.workspaces.map(w => w.name), ['A', 'B', 'C']);
  assert.equal((await make([])({}, ctx)).status, 'HOLD');
});
