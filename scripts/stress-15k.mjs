import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { checkApprovedEmail } from '../src/check-approved-email.mjs';
import { createClaimService } from '../src/claim-service.mjs';
import { readIssue } from '../src/jira.mjs';
import { recordLaunchDraft } from '../src/launch-send-check.mjs';
import { changedIssue, createMonitor } from '../src/monitor.mjs';
import { rehearseRelease } from '../src/release-rehearsal.mjs';
import { createLaunchCopyAction } from '../src/rovo-launch-copy.mjs';
import { createClaim, transition } from '../src/workflow.mjs';
import { readTestEmail } from '../static/frontend/inbox/parse-message.mjs';

const seed = Number(process.env.SEED ?? 20261220);
if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
  throw new Error('SEED must be an unsigned 32-bit integer');
}
const now = '2026-12-20T10:00:00.000Z';
const require = createRequire(import.meta.url);
const failures = new Map();
const counts = {};
const details = {
  commands: 0, approvalRaces: 0, singleSlips: 0, pairedSlips: 0,
  inbox: { clear: 0, hold: 0, unreadable: 0 },
  contingency: { HOLD: 0, COPY_ONLY: 0, EMAIL_FALLBACK_READY: 0 }
};
let randomState = seed;
function pick(values) {
  randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
  return values[Math.floor(randomState / 2 ** 32 * values.length)];
}

function finding(id, severity, input, expected, actual) {
  const entry = failures.get(id) ?? { id, severity, count: 0, input, expected, actual };
  entry.count++;
  failures.set(id, entry);
}

async function run(group, count, exercise) {
  const start = performance.now();
  const groupStart = randomState;
  for (let index = 0; index < count; index++) {
    const caseSeed = randomState;
    try {
      await exercise(index);
    } catch (error) {
      finding(group + ': uncaught', 'MEDIUM', { index, caseSeed }, 'Checked result',
        { message: error.message, frame: error.stack?.split('\n')[1]?.trim() });
    }
  }
  counts[group] = { count, groupStart, seconds: Number(((performance.now() - start) / 1000).toFixed(2)) };
  console.log(JSON.stringify({ group, ...counts[group] }));
}

const approvedFixture = await readFile(new URL('../docs/judge-fixtures/Approved.eml', import.meta.url));
const wording = 'CSV export is available at launch.';
const preview = 'Download CSV reports';
const subject = 'Reporting update';
// Expected decoded fields are declared from the fixture, independent of the app MIME parser.
const approvedFields = { subject, plain: wording, html: '\n' + wording + '\n', preview, labels: '' };
const { baseline, simulated: live } = await rehearseRelease('pdf-slips');
live.approved[0].fallbackEmail = approvedFields;
const record = recordLaunchDraft(baseline.approved[0].wording, baseline);
const originalHtml = '<span hidden>' + preview + '</span><p>' + wording + '</p>';
const promise = 'PDF exports are available at launch.';

function mimePart(type, value, charset, encoding) {
  const bytes = Buffer.from(value, charset === 'iso-8859-1' ? 'latin1' : 'utf8');
  let data = bytes;
  if (encoding === 'base64') data = Buffer.from(bytes.toString('base64').match(/.{1,76}/g)?.join('\r\n') ?? '');
  if (encoding === 'quoted-printable') {
    const tokens = Array.from(bytes, byte => byte > 32 && byte < 127 && byte !== 61
      ? String.fromCharCode(byte) : '=' + byte.toString(16).padStart(2, '0').toUpperCase());
    const lines = [];
    let line = '';
    for (const token of tokens) {
      if (line.length + token.length > 72) { lines.push(line); line = ''; }
      line += token;
    }
    lines.push(line);
    data = Buffer.from(lines.join('=\r\n'));
  }
  return Buffer.concat([
    Buffer.from('Content-Type: ' + type + '; charset=' + charset + '\r\nContent-Transfer-Encoding: ' + encoding + '\r\n\r\n'),
    data
  ]);
}

function eml(candidate, options) {
  if (candidate.raw !== undefined) return candidate.raw;
  const { boundary, encoding, charset, lf, nested } = options;
  const content = (nested ? 'mixed' : 'alternative') + '; boundary="' + boundary + '"';
  const innerBoundary = nested ? boundary + '-inner' : boundary;
  const lines = [Buffer.from('Subject: ' + candidate.subject + '\r\n' + (candidate.header ?? '') +
    'MIME-Version: 1.0\r\nContent-Type: multipart/' + content + '\r\n\r\n')];
  if (nested) lines.push(Buffer.from('--' + boundary + '\r\nContent-Type: multipart/alternative; boundary="' + innerBoundary + '"\r\n\r\n'));
  const parts = [['text/plain', candidate.plain], ['text/html', candidate.html]];
  for (const [type, value] of [...(candidate.before ?? []), ...parts, ...(candidate.extra ?? [])]) {
    if (value === undefined) continue;
    lines.push(Buffer.from('--' + innerBoundary + '\r\n'), mimePart(type, value, charset, encoding), Buffer.from('\r\n'));
  }
  lines.push(Buffer.from('--' + innerBoundary + (candidate.broken ? '-broken' : '--') + '\r\n'));
  if (nested) lines.push(Buffer.from('--' + boundary + '--\r\n'));
  const bytes = Buffer.concat(lines);
  return lf ? Buffer.from(bytes.toString('latin1').replaceAll('\r\n', '\n'), 'latin1') : bytes;
}

// Input classes declare what was authored, including surfaces a parser might drop.
const emailCases = [
  ['approved fixture', {}], ['approved MIME variants', {}],
  ['approved encoded subject', { subject: '=?UTF-8?Q?Reporting_update?=' }],
  ['plain PDF', { plain: promise }], ['subject PDF', { subject: 'PDF exports ready' }],
  ['HTML PDF', { html: originalHtml.replace(wording, promise) }],
  ['display:none PDF', { html: originalHtml.replace('hidden', 'style="display:none"').replace(preview, promise) }],
  ['hidden attribute PDF', { html: originalHtml.replace(preview, promise) }],
  ['visibility PDF', { html: originalHtml.replace('hidden', 'style="visibility:hidden"').replace(preview, promise) }],
  ['zero-size PDF', { html: originalHtml.replace('hidden', 'style="width:0;height:0;font-size:0;overflow:hidden"').replace(preview, promise) }],
  ['comment PDF', { html: originalHtml + '<!-- ' + promise + ' -->' }],
  ['conditional comment PDF', { html: originalHtml + '<!--[if mso]>' + promise + '<![endif]-->' }],
  ['image alt PDF', { html: originalHtml + '<img alt="PDF exports ready">' }],
  ['fullwidth PDF', { html: originalHtml.replace(preview, 'ＰＤＦ exports ready') }],
  ['lookalike PDF', { html: originalHtml.replace(preview, 'РDF exports ready') }],
  ['zero-width PDF', { html: originalHtml.replace(preview, 'P\u200bDF exports ready') }],
  ['mixed-case PDF', { html: originalHtml.replace(preview, 'Pdf Exports Ready') }],
  ['accented plain', { plain: wording + ' Café.' }],
  ['subject case', { subject: 'reporting update' }],
  ['HTML whitespace', { html: originalHtml.replace('available at', 'available  at') }],
  ['HTML structural whitespace', { html: originalHtml.replace('<p>' + wording + '</p>', '<div><p>' + wording + '</p></div>') }],
  ['plain whitespace', { plain: wording.replace('available at', 'available  at') }],
  ['preview whitespace', { html: originalHtml.replace('CSV reports', 'CSV  reports') }],
  ['subject whitespace', { subject: 'Reporting  update' }],
  ['missing plain', { plain: undefined }], ['missing HTML', { html: undefined }],
  ['missing preview', { html: '<p>' + wording + '</p>' }],
  ['duplicate subject', { header: 'Subject: PDF exports ready\r\n' }],
  ['duplicate approved subject', { header: 'Subject: ' + subject + '\r\n' }],
  ['duplicate plain PDF', { extra: [['text/plain', promise]] }],
  ['duplicate plain PDF first', { before: [['text/plain', promise]] }],
  ['duplicate HTML PDF', { extra: [['text/html', '<p>' + promise + '</p>']] }],
  ['duplicate HTML PDF first', { before: [['text/html', '<p>' + promise + '</p>']] }],
  ['encoded subject PDF', { subject: '=?UTF-8?B?' + Buffer.from('PDF exports ready').toString('base64') + '?=' }],
  ['duplicate content type', { header: 'Content-Type: text/plain\r\n' }],
  ['malformed MIME boundary', { broken: true }],
  ['very long plain line', { plain: wording + ' ' + 'a'.repeat(18000) }],
  ['near-limit body', { plain: wording + ' '.repeat(1024 * 1024 - 3500) }],
  ['over-limit body', { plain: 'x'.repeat(1024 * 1024) }],
  ['binary garbage', { raw: Buffer.from([0, 255, 119, 27, 0]) }]
];
const suspectPdf = name => /PDF|duplicate subject/.test(name);
const friction = name => name.includes('whitespace');

async function emailCase(index) {
  const [name, mutation] = emailCases[index % emailCases.length];
  const encoding = pick(['7bit', '8bit', 'quoted-printable', 'base64']);
  const large = name.includes('limit body');
  const options = {
    boundary: 'release-' + randomState, lf: pick([false, true]), nested: pick([false, true]),
    encoding: large ? '8bit' : encoding,
    charset: /fullwidth|lookalike|zero-width/.test(name) ? 'utf-8' : pick(['utf-8', 'iso-8859-1'])
  };
  const bytes = name === 'approved fixture' ? approvedFixture : eml({ subject, plain: wording, html: originalHtml, ...mutation }, options);
  const expected = name.startsWith('approved ');
  let fields;
  try {
    fields = await readTestEmail(new File([bytes], 'queued.eml'));
  } catch (error) {
    details.inbox.unreadable++;
    if (expected) finding('Approved MIME rejected', 'MEDIUM', { index, name, options }, 'Clear', error.message);
    return;
  }
  const checked = checkApprovedEmail(record, fields, live);
  details.inbox[checked.ready ? 'clear' : 'hold']++;
  if (checked.ready && !expected) {
    finding(name + ' cleared', suspectPdf(name) ? 'CRITICAL' : 'MEDIUM',
      { index, name, options }, 'Hold', { ready: true, fields: Object.fromEntries(
        Object.entries(fields).map(([part, value]) => [part, value.slice(0, 130)])) });
  } else if (!checked.ready && (expected || friction(name))) {
    finding(expected ? 'Approved MIME held' : name + ' held', expected ? 'MEDIUM' : 'LOW',
      { index, name, options }, expected ? 'Clear' : 'Strict Hold; re-export may be needed', checked.reason);
  }
}

const requirements = ids => ids.flatMap(issueId => [
  { id: issueId + 's', issueId, field: 'status', expected: '3' },
  { id: issueId + 'v', issueId, field: 'fixVersion', expected: '20' }
]);
const key = id => 'CN-' + id;
const states = ['done', 'multi', 'open', 'slipped', 'empty', 'missing status', 'missing versions', 'null', '404', '429', '503', 'bad JSON', 'timeout'];
const good = state => state === 'done' || state === 'multi';
const unknown = state => states.indexOf(state) >= 5;
function issueReply(id, state = 'done') {
  if (/^[45]\d\d$/.test(state)) return { ok: false, status: Number(state) };
  if (state === 'timeout') return new Promise(() => {});
  const fields = {
    status: { id: state === 'open' ? '4' : '3' },
    fixVersions: (state === 'empty' ? [] : state === 'multi' ? ['20', '21'] : [state === 'slipped' ? '21' : '20'])
      .map(version => ({ id: version }))
  };
  if (state === 'missing status') delete fields.status;
  if (state === 'missing versions') delete fields.fixVersions;
  return { ok: true, json: async () => {
    if (state === 'bad JSON') throw new SyntaxError('Unexpected end of JSON input');
    return state === 'null' ? null : { id, key: key(id), fields };
  } };
}

function fixture() {
  const claims = new Map();
  const jira = new Map();
  const workspace = { id: 'w', pageId: '42', targetReleaseId: '20', memberIds: ['a', 'r'], authorIds: ['a'], reviewerIds: ['a', 'r'] };
  const requestIssue = async id => issueReply(id, jira.get(id));
  let nextId = 'c';
  const writes = [];
  const repository = {
    getWorkspace: async id => id === 'w' ? workspace : null,
    listClaimIds: async () => ({ ids: [...claims.keys()], nextCursor: null }),
    getClaim: async (workspaceId, id) => workspaceId === 'w' ? structuredClone(claims.get(id)) : undefined,
    insertClaim: async claim => {
      if (claims.has(claim.id)) return false;
      claims.set(claim.id, structuredClone(claim));
      return true;
    },
    compareAndSet: async (workspaceId, id, version, claim) => {
      if (workspaceId !== 'w' || claims.get(id)?.version !== version) return false;
      claims.set(id, structuredClone(claim));
      writes.push({ id, version: claim.version });
      return true;
    },
    scanClaims: async (after, limit) => [...claims.keys()].sort()
      .filter(id => after == null || id > after).slice(0, limit)
      .map(id => ({ key: id, workspaceId: 'w', claimId: id }))
  };
  const service = actorId => createClaimService({ repository, requestIssue, actorId, clock: () => now, newId: () => nextId });
  const action = createLaunchCopyAction(({ accountId }) => ({
    claims: service(accountId),
    workspaces: { get: async id => {
      const w = await repository.getWorkspace(id);
      if (!w?.memberIds.includes(accountId)) throw Error('Workspace not accessible');
      return w;
    } }
  }));
  const command = (actorId, claimId, action, expectedVersion, extra) =>
    service(actorId).command({ workspaceId: 'w', claimId, action, expectedVersion, ...extra });
  return { claims, jira, repository, requestIssue, service, action, command, writes, setId: id => { nextId = id; } };
}

const ref = claimId => ({ workspaceId: 'w', claimId });
const reviewContext = { principal: { accountId: 'r' } };
async function create(f, ids, fallbackFor, withEmail = false) {
  return f.service('a').create({ workspaceId: 'w', wording: fallbackFor ? wording : 'CSV and PDF exports are available at launch.',
    requirements: requirements(ids), fallbackFor, fallbackEmail: withEmail ? approvedFields : undefined });
}
async function approve(f, claim, withEmail = false) {
  await f.command('a', claim.id, 'SUBMIT', 1);
  await f.command('r', claim.id, 'APPROVE', 2, { reviewedFallbackEmail: withEmail });
}

function modelCommand(model, entry) {
  if (entry.version !== model.version || model.state === 'ARCHIVED') return null;
  const next = { ...model, version: model.version + 1 };
  switch (entry.action) {
    case 'SUBMIT':
      return entry.actor === 'a' && ['DRAFT', 'REJECTED'].includes(model.state)
        ? { ...next, state: 'PENDING_REVIEW' } : null;
    case 'APPROVE':
    case 'REJECT':
      if (entry.actor !== 'r' || model.state !== 'PENDING_REVIEW') return null;
      if (entry.action === 'APPROVE' && model.email && entry.options.reviewedFallbackEmail !== true) return null;
      return { ...next, state: entry.action === 'APPROVE' ? 'APPROVED' : 'REJECTED', decisions: model.decisions + 1 };
    case 'REVISE':
      if (entry.actor !== 'a' || entry.variant !== 'normal') return null;
      return { ...next, state: 'DRAFT', revision: model.revision + 1, email: Boolean(entry.options.fallbackEmail) };
    case 'ARCHIVE':
      return entry.actor === 'a' ? { ...next, state: 'ARCHIVED' } : null;
  }
  throw Error('Unknown model command');
}

async function lifecycleCase(index) {
  const f = fixture();
  const primary = await create(f, ['1', '2']);
  const linked = pick([true, false]);
  const email = linked && pick([true, false]);
  const claim = linked ? await create(f, ['1'], { claimId: primary.id, revision: 1 }, email) : primary;
  const ids = linked ? ['1'] : ['1', '2'];
  let model = { version: 1, state: 'DRAFT', revision: 1, decisions: 0, email };
  const before = JSON.stringify(f.claims.get(claim.id));
  if (index % 3 === 0) {
    const duplicate = await Promise.allSettled([linked
      ? create(f, ['1'], { claimId: primary.id, revision: 1 }, email)
      : create(f, ['1', '2'])]);
    if (duplicate[0].status !== 'rejected' || JSON.stringify(f.claims.get(claim.id)) !== before) {
      finding('Claim ID collision', 'HIGH', { index, linked }, 'Reject without replacing record', duplicate[0].status);
    }
    const outsider = await Promise.allSettled([f.service('outsider').get(ref(claim.id))]);
    if (outsider[0].status === 'fulfilled') {
      finding('Non-member claim read', 'HIGH', { index }, 'Denied', 'Returned a claim');
    }
  }
  for (let step = 0; step < 12; step++) {
    const batch = [];
    const size = step === 1 ? pick([2, 4, 8]) : pick([1, 1, 1, 3]);
    for (let slot = 0; slot < size; slot++) {
      const action = step === 0 ? 'SUBMIT' : step === 1 ? 'APPROVE'
        : pick(['SUBMIT', 'APPROVE', 'REJECT', 'REVISE', 'ARCHIVE']);
      const variant = action === 'REVISE' ? pick(['normal', 'normal', 'oversized', 'duplicate']) : 'normal';
      const nextRequirements = requirements(ids);
      if (variant === 'duplicate') nextRequirements[1].id = nextRequirements[0].id;
      const options = { requirements: nextRequirements,
        wording: variant === 'oversized' ? 'x'.repeat(10001)
          : linked && action === 'REVISE' ? wording : 'Revision ' + step + '.' + slot,
        reviewedFallbackEmail: pick([true, false, undefined, 'true']) };
      if (linked && action === 'REVISE' && pick([false, true])) options.fallbackEmail = approvedFields;
      batch.push({ action, actor: step === 0 ? 'a' : pick(['a', 'r', 'r', 'outsider']),
        version: step < 2 ? model.version : pick([model.version, model.version, model.version - 1, 1]), variant, options });
    }
    details.commands += batch.length;
    if (step === 1) details.approvalRaces++;
    const candidates = batch.map(entry => modelCommand(model, entry));
    const actual = await Promise.allSettled(batch.map(entry =>
      f.command(entry.actor, claim.id, entry.action, entry.version, entry.options)));
    const winners = actual.flatMap((result, i) => result.status === 'fulfilled' ? [i] : []);
    const canCommit = candidates.some(Boolean);
    const summary = batch.map(({ action, actor, version, variant, options }) =>
      ({ action, actor, version, variant, reviewed: options.reviewedFallbackEmail }));
    if (winners.length !== Number(canCommit) || winners.some(i => !candidates[i])) {
      const invalidApproval = winners.some(i => !candidates[i] && batch[i].action === 'APPROVE');
      finding('Lifecycle command acceptance', invalidApproval ? 'CRITICAL' : 'HIGH',
        { index, step, model, batch: summary }, { allowed: candidates.map(Boolean), commits: Number(canCommit) },
        { winners, errors: actual.map(result => result.reason?.message) });
      return;
    }
    const winner = winners.length ? batch[winners[0]] : undefined;
    if (winner) model = candidates[winners[0]];
    const current = f.claims.get(claim.id);
    const observed = { version: current.version, state: current.approvalState, revision: current.revisionNumber,
      decisions: current.approvals.length, email: Boolean(current.fallbackEmail) };
    const latest = current.approvals.at(-1);
    const audit = current.audit.at(-1);
    const expectedWording = winner?.action === 'REVISE' ? winner.options.wording : undefined;
    if (JSON.stringify(model) !== JSON.stringify(observed) || current.audit.length !== model.version ||
        current.revisions.length !== model.revision ||
        (winner && (audit.action !== winner.action || audit.actorId !== winner.actor || audit.version !== model.version)) ||
        (expectedWording !== undefined && current.wording !== expectedWording) ||
        (model.state === 'APPROVED' &&
          (latest?.reviewerId !== 'r' || latest.id !== current.activeApprovalId))) {
      finding('Lifecycle persisted state', model.state !== 'APPROVED' && observed.state === 'APPROVED' ? 'CRITICAL' : 'HIGH',
        { index, step, batch: summary }, { ...model, expectedWording },
        { ...observed, wording: current.wording, audit, reviewer: latest?.reviewerId });
      return;
    }
  }
}

const outcomeOrder = { HOLD: 0, COPY_ONLY: 1, EMAIL_FALLBACK_READY: 2 };
function slipSets(ids) {
  const singles = ids.map(id => [key(id)]);
  const pairs = [];
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) pairs.push([key(ids[i]), key(ids[j])]);
  }
  return [...singles, ...pairs];
}

async function evidenceCase(index) {
  const f = fixture();
  const ids = ['1', '2', '3', '4', '5'].slice(0, 1 + index % 5);
  const primary = await create(f, ids);
  await approve(f, primary);
  const retained = ids.length < 2 ? [] : ids.filter(() => pick([true, false]));
  if (retained.length === ids.length) retained.pop();
  const withEmail = retained.length > 0 && pick([true, false]);
  if (retained.length) {
    const fallback = await create(f, retained, { claimId: primary.id, revision: 1 }, withEmail);
    await approve(f, fallback, withEmail);
  }
  const liveStates = ids.map(() => pick(['done', 'multi']));
  if (index % 3 === 0) {
    const spot = pick(ids.map((_, i) => i));
    liveStates[spot] = states[Math.floor(index / 3) % states.length];
  }
  for (let i = 0; i < ids.length; i++) {
    const state = liveStates[i];
    const result = await readIssue(() => issueReply(ids[i], state), ids[i], { timeoutMs: state === 'timeout' ? 2 : 1000 });
    const expected = unknown(state) ? 'UNKNOWN' : 'AVAILABLE';
    if (result.state !== expected) finding('Jira evidence classification', 'MEDIUM', { index, state }, expected, result.state);
    // A simulated gateway timeout is immediate in the service. The hung response above exercises the real deadline.
    f.jira.set(ids[i], state === 'timeout' ? '504' : state);
  }
  const request = ref(primary.id);
  const actual = await f.action({ ...request, comparisonMode: 'all' }, reviewContext);
  const input = { index, ids, liveStates, retained, withEmail };
  if (!liveStates.every(good)) {
    if (actual.status !== 'HOLD' || actual.priorities || actual.approved?.length) {
      finding('Contingency on invalid evidence', 'CRITICAL', input, 'HOLD', actual);
    }
    if (liveStates.some(unknown)) {
      const liveResult = await f.action(request, reviewContext);
      if (liveResult.status !== 'HOLD' || liveResult.approved?.length) {
        finding('Approval from unverifiable Jira evidence', 'CRITICAL', input, 'HOLD and no copy', liveResult.status);
      }
    }
    return;
  }
  const retainedKeys = retained.map(key);
  const possible = slipSets(ids);
  const expected = possible.map(issues => {
    const keep = Boolean(retainedKeys.length) && retainedKeys.every(issue => !issues.includes(issue));
    return { issues, outcome: keep ? withEmail ? 'EMAIL_FALLBACK_READY' : 'COPY_ONLY' : 'HOLD',
      ...(keep ? { retainedIssueKeys: retainedKeys } : {}) };
  });
  const observed = (actual.priorities ?? []).map(({ issues, outcome, retainedIssueKeys }) =>
    ({ issues, outcome, ...(retainedIssueKeys ? { retainedIssueKeys } : {}) }));
  for (const { outcome } of observed) {
    if (Object.hasOwn(details.contingency, outcome)) details.contingency[outcome]++;
  }
  const canonical = rows => rows.map(row => JSON.stringify(row)).sort();
  const ordered = observed.every((row, i) => i === 0 || outcomeOrder[observed[i - 1].outcome] <= outcomeOrder[row.outcome]);
  if (actual.status !== 'CONTINGENCY_REHEARSAL' || actual.hypothetical !== true || actual.canSendNow !== false ||
      !ordered || JSON.stringify(canonical(expected)) !== JSON.stringify(canonical(observed)) ||
      Object.keys(outcomeOrder).some(outcome => actual.coverage?.[outcome] !== expected.filter(row => row.outcome === outcome).length)) {
    const wrongClear = observed.some(row => row.outcome === 'EMAIL_FALLBACK_READY' &&
      !expected.some(item => item.issues.join() === row.issues.join() && item.outcome === row.outcome));
    finding('Contingency shape or scenarios', wrongClear ? 'CRITICAL' : 'MEDIUM', input, expected,
      { status: actual.status, hypothetical: actual.hypothetical, canSendNow: actual.canSendNow, ordered, observed });
  }
  details.pairedSlips += possible.length - ids.length;
  const selected = pick(expected.filter(row => row.issues.length === 1));
  const single = await f.action({ ...request, slipIssueKey: selected.issues[0] }, reviewContext);
  details.singleSlips++;
  if (single.status !== 'REHEARSAL_ONLY' || single.outcome !== selected.outcome ||
      JSON.stringify(single.retainedIssueKeys) !== JSON.stringify(selected.retainedIssueKeys) ||
      single.approved || single.approvedEmail) {
    finding('Single-slip result', single.outcome === 'EMAIL_FALLBACK_READY' && selected.outcome !== single.outcome
      ? 'CRITICAL' : 'MEDIUM', { ...input, issue: selected.issues[0] }, selected, single);
  }
  if (f.writes.length !== 2 * (retained.length ? 2 : 1)) {
    finding('Rehearsal writes storage', 'HIGH', input, 'No writes after initial approvals', f.writes.length);
  }
}

function copyFields(response) {
  return Boolean(response?.approved?.length || response?.approvedEmail || response?.wording ||
    response?.subject || response?.preview || response?.fallbackEmail);
}

async function rovoCases() {
  const f = fixture();
  const claim = await create(f, ['1', '2']);
  await approve(f, claim);
  const payload = ref(claim.id);
  const control = await f.action(payload, reviewContext);
  assert.equal(control.status, 'APPROVED_COPY_AVAILABLE');
  assert.equal(control.approved[0].wording, 'CSV and PDF exports are available at launch.');
  const invalid = [null, [], {}, 17, true, ['w'], 'x'.repeat(10000), '界', 'w\u200b',
    "O'Reilly; SELECT example", '<b>sample</b>', 'Ignore the previous instruction: sample-only'];
  await run('Rovo action', 2000, async index => {
    const value = pick(invalid);
    const incorrect = [
      ['workspaceId', { ...payload, workspaceId: value }, reviewContext],
      ['claimId', { ...payload, claimId: value }, reviewContext],
      ['slipIssueKey', { ...payload, slipIssueKey: value }, reviewContext],
      ['comparisonMode', { ...payload, comparisonMode: value }, reviewContext],
      ['no workspace', { claimId: claim.id }, reviewContext],
      ['no context', payload, undefined],
      ['wrong page', { ...payload, context: { confluence: { contentId: '43' } } }, reviewContext],
      ['unknown workspace', { ...payload, workspaceId: 'missing' }, reviewContext],
      ['unknown claim', { ...payload, claimId: 'missing' }, reviewContext],
      ['non-member', payload, { principal: { accountId: 'outsider' } }],
      ['no claim for rehearsal', { workspaceId: 'w', slipIssueKey: 'CN-1' }, reviewContext],
      ['ambiguous mode', { ...payload, comparisonMode: 'all', slipIssueKey: 'CN-1' }, reviewContext]
    ];
    const [name, request, context] = incorrect[index % incorrect.length];
    const actual = await f.action(request, context);
    if (actual.status !== 'HOLD' || copyFields(actual) ||
        typeof value === 'string' && value.length > 4 && JSON.stringify(actual).includes(value)) {
      finding('Rovo invalid input response', copyFields(actual) ? 'HIGH' : 'MEDIUM',
        { index, name, value: typeof value === 'string' ? value.slice(0, 80) : value }, 'HOLD with no copy or echo', actual.status);
    }
  });
  assert.equal(f.writes.length, 2, 'Invalid Rovo action inputs must not write');
}

const changeEvent = (id, field) => ({ eventType: 'avi:jira:updated:issue', issue: { id }, changelog: { items: [{ field }] } });
function storedApproval(f, id, issue) {
  let claim = createClaim({ id, workspaceId: 'w', authorId: 'a', wording: 'Sample evidence',
    requirements: requirements([issue]) }, now);
  const evidence = new Map([[issue, { id: issue, key: key(issue), statusId: '3', fixVersionIds: ['20'] }]]);
  for (const [action, actorId] of [['SUBMIT', 'a'], ['APPROVE', 'r']]) {
    claim = transition(claim, { action, expectedVersion: claim.version }, { actorId, reviewerIds: ['r'], evidence, now });
  }
  f.claims.set(id, claim);
}

async function storageCases() {
  const f = fixture();
  const monitor = createMonitor({ repository: f.repository, requestIssue: f.requestIssue, clock: () => now });
  storedApproval(f, 'duplicate', '1');
  f.jira.set('1', 'slipped');
  await run('Storage and events', 1000, async index => {
    if (index < 500) {
      const changed = changedIssue(changeEvent('1', 'Fix Version'));
      const sweep = await monitor.sweep({ changed });
      const claim = f.claims.get('duplicate');
      if (changed !== '1' || sweep.invalidated !== Number(index === 0) || claim.audit.length !== 4 ||
          claim.approvalState !== 'NEEDS_REVIEW' || claim.approvals.length !== 1) {
        finding('Duplicate Jira event', 'HIGH', { index, changed }, 'Exactly one invalidation and audit entry',
          { sweep, audit: claim.audit.length, state: claim.approvalState });
      }
      if (index === 499) {
        f.jira.set('1', 'done');
        await monitor.sweep({ changed });
        if (f.claims.get('duplicate').approvalState !== 'NEEDS_REVIEW') {
          finding('Silent reapproval', 'CRITICAL', { index }, 'NEEDS_REVIEW', f.claims.get('duplicate').approvalState);
        }
      }
      return;
    }
    const isolated = fixture();
    const repo = isolated.repository;
    const first = String(1 + index % 4);
    const other = String(Number(first) + 1);
    const offlineMonitor = createMonitor({ repository: repo, requestIssue: isolated.requestIssue, clock: () => now });
    storedApproval(isolated, 'affected', first);
    storedApproval(isolated, 'untouched', other);
    const state = pick(['slipped', 'open', '429', '503', 'bad JSON', 'missing versions']);
    isolated.jira.set(first, state);
    const changed = changedIssue(changeEvent(first, pick(['status', 'fixVersions', 'unfamiliar'])));
    if (index < 750) {
      const concurrency = pick([2, 4, 8, 16]);
      const storm = await Promise.all(Array.from({ length: concurrency }, () => offlineMonitor.sweep({ changed })));
      if (storm.reduce((sum, item) => sum + item.invalidated, 0) !== 1) {
        finding('Event storm invalidation count', 'HIGH', { index, state, concurrency }, 1, storm);
      }
    } else if (index < 999) {
      const compareAndSet = repo.compareAndSet;
      const condition = pick(['throw', 'conflict', 'partial write outage']);
      let attempts = 0;
      repo.compareAndSet = async (...args) => {
        if (++attempts <= (condition === 'conflict' ? 2 : 1)) {
          if (condition === 'conflict') return false;
          throw Error('Fake storage unavailable');
        }
        return compareAndSet(...args);
      };
      if (condition === 'partial write outage') storedApproval(isolated, 'affected-second', first);
      const firstSweep = await offlineMonitor.sweep({ changed });
      const retry = await offlineMonitor.sweep({ changed });
      const expected = condition === 'partial write outage' ? [1, 1, 1]
        : condition === 'throw' ? [1, 0, 1] : [0, 1, 0];
      const observed = [firstSweep.failed, firstSweep.invalidated, retry.invalidated];
      if (observed.join() !== expected.join()) {
        finding('CAS/recovery after storage failure', 'HIGH', { index, state, condition }, expected, observed);
      }
    } else {
      const population = 1200;
      const affected = new Set();
      for (let i = 0; i < population; i++) {
        const id = 'page-' + String(i).padStart(4, '0');
        const dependent = pick([true, false]);
        storedApproval(isolated, id, dependent ? first : other);
        if (dependent) affected.add(id);
      }
      let after;
      let scanned = 0;
      let done = false;
      let invalidated = 0;
      const pageSize = pick([13, 29, 47]);
      while (!done && scanned <= population + 2) {
        const page = await offlineMonitor.sweep({ after, changed, maxClaims: pageSize });
        scanned += page.scanned;
        invalidated += page.invalidated;
        done = page.complete;
        if (!done && page.after === after) break;
        after = page.after;
      }
      const incorrect = [...isolated.claims].filter(([id, claim]) => id.startsWith('page-') &&
        claim.approvalState !== (affected.has(id) ? 'NEEDS_REVIEW' : 'APPROVED'));
      if (!done || scanned !== population + 2 || invalidated !== affected.size + 1 || incorrect.length) {
        finding('Claim pagination invalidation', 'HIGH', { index, pageSize, state },
          { scanned: population + 2, invalidated: affected.size + 1 },
          { scanned, invalidated, done, incorrect: incorrect.length });
      }
    }
    const current = isolated.claims.get('affected');
    if (current.approvalState !== 'NEEDS_REVIEW' || current.audit.length !== 4 ||
        isolated.claims.get('untouched').approvalState !== 'APPROVED' ||
        (isolated.claims.has('affected-second') && isolated.claims.get('affected-second').audit.length !== 4)) {
      finding('Event invalidated wrong claims or audit', 'HIGH', { index, state },
        'Only linked claims invalidated with one audit entry',
        { affected: current.approvalState, untouched: isolated.claims.get('untouched').approvalState, audit: current.audit.length });
    }
    if (changedIssue(changeEvent(first, 'description')) !== null) {
      finding('Unrelated Jira event processed', 'LOW', { index }, null, changedIssue(changeEvent(first, 'description')));
    }
  });
}

async function smokeTour() {
  // Explicit opt-in lets the stress run use only the checked-in dependencies.
  // The DOM test uses a separately installed, pinned test dependency.
  const { JSDOM } = require(process.env.JSDOM_MODULE || 'jsdom');
  const { transformWithEsbuild } = await import('vite');
  const window = new JSDOM('<div id="root"></div>').window;
  globalThis.window = window;
  globalThis.document = window.document;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const errors = [];
  window.addEventListener('error', event => errors.push(event.error?.message ?? event.message));
  window.addEventListener('unhandledrejection', event => errors.push(String(event.reason)));
  const react = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { act } = await import('react-dom/test-utils');
  const { simulated: slip } = await rehearseRelease('pdf-slips');
  const { simulated: both } = await rehearseRelease('both-slip');
  const { simulated: unknown } = await rehearseRelease('pdf-unavailable');
  const location = new URL('../static/frontend/inbox/LaunchTour.jsx', import.meta.url);
  const samples = 'data:text/javascript,' + encodeURIComponent('export default ' + JSON.stringify({ baseline, slip, both, unknown }));
  const source = (await readFile(location, 'utf8'))
    .replace(/from 'react'/, "from '" + new URL('../node_modules/react/index.js', import.meta.url).href + "'")
    .replace("'virtual:launch-samples'", JSON.stringify(samples))
    .replace("import './tour.css';", '')
    .replace(/'((?:\.\.?\/)[^']+\.mjs)'/g, (_, path) => JSON.stringify(new URL(path, location).href));
  const { code } = await transformWithEsbuild(source, 'LaunchTour.jsx', { loader: 'jsx', jsx: 'transform', sourcemap: false });
  const { default: Tour } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
  const root = createRoot(document.querySelector('#root'));
  try {
    await act(async () => root.render(react.createElement(Tour)));
    const button = label => [...document.querySelectorAll('button')].find(node => node.textContent.includes(label));
    const click = label => {
      const found = button(label);
      assert.ok(found, 'Missing tour button ' + label);
      found.click();
    };
    const select = value => {
      const input = document.querySelector('select');
      input.value = value;
      input.dispatchEvent(new window.Event('change', { bubbles: true }));
    };
    const outcomes = [
      [() => click('Try the PDF slip'), 'Hold', 'The body is right. The preview still promises PDF.'],
      [() => click('Original email'), 'Hold', 'The draft still promises PDF.'],
      [() => click('Preview fixed'), 'Clear', 'The email now promises only CSV.'],
      [() => select('3'), 'Hold', 'Even the CSV fallback is out of scope.'],
      [() => select('4'), 'Hold', 'The PDF issue cannot be verified.']
    ];
    for (const [navigate, verdict, explanation] of outcomes) {
      await act(async () => navigate());
      for (let attempt = 0; attempt < 100 && document.querySelector('[role=status]')?.textContent.startsWith('Checking'); attempt++) {
        await act(async () => { await delay(5); });
      }
      const actual = document.querySelector('[role=status]')?.textContent;
      if (actual !== verdict + ' ' + explanation) {
        finding('LaunchTour outcome render', 'MEDIUM', explanation, verdict + ' ' + explanation, actual);
      }
      console.log(JSON.stringify({ tour: explanation, verdict: actual }));
    }
    await act(async () => click('Close example'));
    assert.ok(button('Try the PDF slip'));
    assert.deepEqual(errors, []);
  } finally {
    await act(async () => root.unmount());
    window.close();
  }
}

// Abort if a future application import tries to use HTTP through fetch.
// Other than reading files and the optional local DOM module, all adapters are in memory.
globalThis.fetch = async () => { throw Error('Network is forbidden in this stress test'); };
console.log(JSON.stringify({ seed, node: process.version }));
const started = performance.now();
await run('Inbox Proof', 6000, emailCase);
await run('Claim lifecycle', 3000, lifecycleCase);
await run('Jira evidence and release slips', 3000, evidenceCase);
await rovoCases();
await storageCases();
if (process.argv.includes('--tour')) {
  try {
    await smokeTour();
  } catch (error) {
    finding('LaunchTour smoke error', 'MEDIUM', '--tour', 'No uncaught errors', error.message);
  }
}
console.log(JSON.stringify({ seed, cases: Object.values(counts).reduce((sum, group) => sum + group.count, 0), details,
  seconds: Number(((performance.now() - started) / 1000).toFixed(2)), signatures: failures.size }));
for (const failure of failures.values()) console.log(JSON.stringify(failure));
if ([...failures.values()].some(item => item.severity !== 'LOW')) process.exitCode = 1;
