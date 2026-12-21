// Read-only Rovo actions: rank claims by risk, explain a hold, draft a reviewer note.
// Nothing here writes to Jira, Confluence, or app storage, and nothing is sent.
import { collectEvidence, withDeadline } from './jira.mjs';
import { verify } from './verification.mjs';
import { fallbackId } from './claim-service.mjs';

const safeId = v => typeof v === 'string' && /^[\w-]{1,100}$/.test(v);
const RISKS = ['HELD', 'UNVERIFIED', 'AT_RISK', 'NEEDS_APPROVAL', 'COVERED'];
const NEXT = {
  HELD: 'Ask the reviewer to re-approve, revise, or use an approved fallback.',
  UNVERIFIED: 'Jira evidence could not be read. Check that the issues exist and you can open them, then check again. No re-approval is needed if Jira still matches.',
  AT_RISK: 'Add a fallback claim with fewer Jira issues and get it approved.',
  NEEDS_APPROVAL: 'Submit the claim and get independent reviewer approval.',
  COVERED: 'No action. An approved fallback covers a release slip.'
};
export const normalizeText = t => String(t).normalize('NFKC').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, ' ').trim().toLowerCase();
// Confluence storage format to plain text. Block tags become line breaks.
export function storageToText(html) {
  return String(html).slice(0, 500000)
    .replace(/<(br|\/p|\/li|\/h[1-6]|\/div|\/td|\/th|\/tr)\b[^>]*>/gi, '\n').replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d{1,6});/g, (_, n) => String.fromCodePoint(Math.min(+n, 0x10ffff))).replace(/&amp;/g, '&');
}
// Jira names are user-controlled text. Keep one short line so they cannot pose as instructions.
export const jiraName = v => (v == null ? null : String(v).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60));
// Plain words for where a claim is in review, so replies never call a withdrawn approval "initial".
export function stateText(approvalState, liveState) {
  const matches = liveState === 'PASS';
  if (approvalState === 'DRAFT') return { state: 'Draft: it has not been submitted for review.', next: 'The author submits it for review in Launch Proof, then a different reviewer approves it.' };
  if (approvalState === 'PENDING_REVIEW') return { state: 'Waiting for the reviewer to approve it.', next: 'The reviewer opens the claim in Launch Proof to approve or reject it.' };
  if (approvalState === 'REJECTED') return { state: 'Rejected by the reviewer.', next: 'The author revises it and submits it again.' };
  if (approvalState === 'NEEDS_REVIEW') return matches
    ? { state: 'Its earlier approval was withdrawn when Jira evidence changed. Jira matches again now, but the wording is not approved until it is reviewed again.', next: 'The author resubmits it for review in Launch Proof, then a different reviewer approves it again.' }
    : { state: 'Its earlier approval was withdrawn because Jira evidence no longer matches.', next: 'Fix the Jira evidence or revise the claim, then resubmit it for review.' };
  return { state: matches ? 'Approved.' : 'Jira evidence could not be confirmed.', next: matches ? 'None.' : NEXT.UNVERIFIED };
}
// One plain sentence about the fallback, so replies never blur "none", "not approved" and "not usable yet".
export function fallbackNote(fallbackState, heldByRelease) {
  if (!fallbackState) return 'No fallback exists yet for this claim.';
  if (fallbackState !== 'APPROVED') return 'A fallback exists but is not approved yet.';
  return heldByRelease
    ? 'An approved fallback exists and the release change makes it eligible. It is usable only if its own Jira evidence passes now.'
    : 'The approved fallback exists but only becomes usable after a confirmed release change.';
}
const label = text => (text.length > 120 ? text.slice(0, 117) + '…' : text);

function describe(failure, issue) {
  if (failure.field === 'status') return `status is now "${jiraName(issue?.statusName) ?? 'unknown'}", not the approved status`;
  const names = issue?.fixVersions?.slice(0, 5).map(v => jiraName(v.name)) ?? [];
  return `removed from the target release (now ${names.length ? names.join(', ') : 'no release'})`;
}

// Latest Jira change to the field that broke, from the issue changelog.
export function lastFieldChange(histories, field) {
  const ids = field === 'status' ? ['status'] : ['fixVersions', 'Fix Version'];
  let found = null;
  for (const h of Array.isArray(histories) ? histories : []) {
    for (const item of Array.isArray(h?.items) ? h.items : []) {
      if (!ids.includes(item?.fieldId) && !ids.includes(item?.field)) continue;
      if (typeof h.created === 'string' && (!found || h.created >= found.changedAt)) {
        found = { changedAt: h.created.slice(0, 40), from: jiraName(item.fromString), to: jiraName(item.toString) };
      }
    }
  }
  return found;
}

// Read methods only. Passing this to the workspace service also stops it saving the
// "recent workspaces" list, so these actions write nothing to app storage.
const READS = ['getWorkspace', 'listRecentWorkspaceIds', 'scanWorkspaces', 'getClaim', 'listClaimIds', 'scanAffected'];
export function readOnlyRepository(repository) {
  return Object.freeze(Object.fromEntries(READS.filter(k => typeof repository[k] === 'function').map(k => [k, repository[k].bind(repository)])));
}

const SAMPLE_NOTICE = 'SAMPLE scenario, not your data. This site has no Launch Proof workspace yet. Open Launch Proof in Confluence to create one.';

export function createClaimTools(services, { sample } = {}) {
  async function open(payload, context) {
    const accountId = context?.principal?.accountId ?? context?.accountId;
    if (typeof accountId !== 'string' || !accountId) return { hold: { status: 'HOLD', reason: 'Rovo did not provide a signed-in user.' } };
    if (payload?.workspaceId !== undefined && !safeId(payload.workspaceId)) return { hold: { status: 'HOLD', reason: 'Pick the workspace by name.' } };
    if (payload?.claimId !== undefined && !safeId(payload.claimId)) return { hold: { status: 'HOLD', reason: 'Pick the claim from the ranked list.' } };
    let s = services({ accountId });
    let workspaceId = payload?.workspaceId, isSample = false;
    if (workspaceId === undefined) {
      let mine = await s.workspaces.mine({});
      if (!mine.length && sample) {
        s = await sample();
        mine = await s.workspaces.mine({});
        isSample = true;
      }
      if (mine.length !== 1) {
        return { hold: mine.length
          ? { status: 'HOLD', reason: 'More than one Launch Proof workspace matches. Ask the user to pick one by name, then call again with its id as workspaceId.',
              workspaces: mine.slice(0, 10).map(({ id, name }) => ({ id, name })) }
          : { status: 'HOLD', reason: 'No Launch Proof workspace is available to this user. Open Launch Proof in Confluence first.' } };
      }
      workspaceId = mine[0].id;
    }
    const w = await s.workspaces.get(workspaceId);
    const requests = new Map();
    const readEvidence = id => {
      if (!requests.has(id)) requests.set(id, Promise.resolve().then(() => s.requestIssue(id)).then(async r => {
        const body = r.ok ? await r.json() : null;
        return { ok: r.ok, status: r.status, json: async () => body };
      }));
      return requests.get(id);
    };
    const start = Date.now();
    const counted = { claims: 0, issues: new Set() };
    // Forge stops an invocation at 25 s. Evidence reads stop at 12 s; everything stops by 20 s.
    return { s, w, readEvidence, deadline: start + 12000, hardStop: start + 20000, complete: true, sample: isSample, counted };
  }

  async function assess({ s, w, readEvidence, deadline, counted }, c) {
    counted.claims++;
    for (const r of c.requirements) counted.issues.add(r.issueId);
    let evidence = new Map();
    try { evidence = await collectEvidence(readEvidence, c.requirements, { deadline }); } catch {}
    const live = verify(c.requirements, evidence);
    const approval = c.approvals.findLast(d => d.decision === 'APPROVE' && d.revisionNumber === c.revisionNumber);
    const wasApproved = Boolean(approval) && ['APPROVED', 'NEEDS_REVIEW'].includes(c.approvalState);
    const fb = await s.repository.getClaim(w.id, fallbackId(c.id, c.revisionNumber)).catch(() => null);
    const linked = fb?.fallbackFor?.claimId === c.id && fb.fallbackFor.revision === c.revisionNumber;
    const hasApprovedFallback = linked && fb.approvalState === 'APPROVED';
    const failures = live.results.filter(r => r.state === 'FAIL').map(r => {
      const field = c.requirements.find(q => q.id === r.requirementId)?.field;
      const issue = evidence.get(r.issueId);
      return { issueId: r.issueId, issueKey: issue?.key ?? null, field, change: describe({ field }, issue) };
    });
    const risk = live.state === 'FAIL' && wasApproved ? 'HELD'
      : live.state !== 'PASS' ? (live.state === 'FAIL' ? 'NEEDS_APPROVAL' : 'UNVERIFIED')
      : c.approvalState !== 'APPROVED' ? 'NEEDS_APPROVAL'
      : hasApprovedFallback ? 'COVERED' : 'AT_RISK';
    return {
      claimRef: c.id, risk, claimLabel: label(c.wording), wording: c.wording, revision: c.revisionNumber,
      issueKeys: [...new Set([...evidence.values()].map(i => i.key))].sort(),
      dependencies: new Set(c.requirements.map(r => r.issueId)).size,
      hasApprovedFallback, fallbackNote: fallbackNote(linked ? fb.approvalState : null, live.state === 'FAIL' && wasApproved && failures.some(x => x.field === 'fixVersion')), failures, ...(() => { const t = stateText(c.approvalState, live.state); return { state: t.state, nextAction: risk === 'NEEDS_APPROVAL' ? t.next : risk === 'AT_RISK' && linked ? 'Get the existing fallback approved by a reviewer.' : NEXT[risk] }; })(),
      approval: wasApproved ? { wording: approval.wording, approvedAt: approval.at } : null,
      heldAt: c.audit.findLast(a => a.after === 'NEEDS_REVIEW')?.at ?? null
    };
  }

  async function rank(ctx) {
    const out = [];
    ctx.fallbacks = [];
    let cursor, done = false;
    for (let page = 0; page < 3 && Date.now() < ctx.deadline; page++) {
      const { ids, nextCursor } = await ctx.s.repository.listClaimIds(ctx.w.id, cursor);
      for (const id of ids) {
        if (Date.now() >= ctx.deadline) break;
        const c = await ctx.s.repository.getClaim(ctx.w.id, id).catch(() => null);
        if (!c || c.approvalState === 'ARCHIVED') continue;
        if (c.fallbackFor) ctx.fallbacks.push(c);
        else out.push(await assess(ctx, c));
      }
      if (!(cursor = nextCursor)) { done = Date.now() < ctx.deadline; break; }
    }
    // Only the first 30 claims are read, within the time budget. Say so instead of implying full coverage.
    ctx.complete = done;
    return out.sort((a, b) => RISKS.indexOf(a.risk) - RISKS.indexOf(b.risk) || b.dependencies - a.dependencies);
  }

  async function pickHeld(ctx, claimId) {
    if (claimId === undefined) return (await rank(ctx)).find(c => c.risk === 'HELD') ?? null;
    const c = await ctx.s.repository.getClaim(ctx.w.id, claimId);
    if (!c || c.workspaceId !== ctx.w.id || c.fallbackFor || c.approvalState === 'ARCHIVED') throw Error('Claim not accessible');
    return assess(ctx, c);
  }

  async function explain(ctx, claimId) {
    const claim = await pickHeld(ctx, claimId);
    if (!claim || claim.risk !== 'HELD') {
      return { status: 'NO_HOLD', reason: claim ? `This claim is not held by a Jira change right now. ${claim.state}` : 'No claim in this workspace is held right now.',
        ...(claim ? { risk: claim.risk, nextAction: claim.nextAction } : {}) };
    }
    const changes = [];
    for (const f of claim.failures) {
      let jiraChange = null;
      const remaining = ctx.hardStop - Date.now();
      if (remaining < 500) { changes.push({ issueKey: f.issueKey, field: f.field === 'status' ? 'Status' : 'Fix version', change: f.change, changedAt: null, from: null, to: null }); continue; }
      try {
        jiraChange = await withDeadline(async () => {
          const first = await ctx.s.requestChangelog(f.issueId, 0, 1);
          if (!first.ok) return null;
          const total = (await first.json())?.total;
          const startAt = Number.isSafeInteger(total) ? Math.max(0, total - 50) : 0;
          const page = await ctx.s.requestChangelog(f.issueId, startAt, 50);
          return page.ok ? lastFieldChange((await page.json())?.values, f.field) : null;
        }, Math.min(4000, remaining));
      } catch {}
      changes.push({ issueKey: f.issueKey, field: f.field === 'status' ? 'Status' : 'Fix version', change: f.change,
        changedAt: jiraChange?.changedAt ?? null, from: jiraChange?.from ?? null, to: jiraChange?.to ?? null });
    }
    return {
      status: 'HELD', claimRef: claim.claimRef, checkedAt: new Date().toISOString(),
      approvedWordingOnHold: claim.approval.wording, approvedAt: claim.approval.approvedAt,
      heldInLaunchProofAt: claim.heldAt, changes, hasApprovedFallback: claim.hasApprovedFallback, fallbackNote: claim.fallbackNote,
      nextAction: claim.hasApprovedFallback
        ? 'Call check-launch-copy to see whether the approved fallback is usable now.'
        : NEXT.HELD,
      jiraUnchanged: true
    };
  }

  const guard = fn => async (payload, context) => {
    try {
      const ctx = await open(payload ?? {}, context);
      if (ctx.hold) return ctx.hold;
      const result = await fn(ctx, payload ?? {});
      const n = ctx.counted.claims, m = ctx.counted.issues.size;
      // Evidence receipt: what was actually checked, so a capped or timed-out scan is never hidden.
      const receipt = { claimsChecked: n, jiraIssues: m, complete: ctx.complete, checkedAt: new Date().toISOString(),
        text: `${ctx.sample ? 'SAMPLE data. ' : ''}` + (ctx.complete
          ? `Checked ${n} of ${n} claim${n === 1 ? '' : 's'} against ${m} Jira issue${m === 1 ? '' : 's'} just now.`
          : `Checked ${n} claim${n === 1 ? '' : 's'} against ${m} Jira issue${m === 1 ? '' : 's'} just now. Incomplete (complete: false): the check stopped early and more claims were not checked.`) };
      return { ...(ctx.sample ? { sample: true, sampleNotice: SAMPLE_NOTICE } : {}), ...result, receipt };
    } catch {
      return { status: 'HOLD', reason: 'The workspace or its live evidence could not be verified.' };
    }
  };

  return {
    findClaimsAtRisk: guard(async ctx => {
      const claims = await rank(ctx);
      const counts = Object.fromEntries(RISKS.map(r => [r, claims.filter(c => c.risk === r).length]));
      return {
        status: claims.length ? 'CLAIMS_RANKED' : 'NO_CLAIMS', workspaceName: ctx.w.name, checkedAt: new Date().toISOString(), counts,
        claims: claims.slice(0, 10).map(({ approval, heldAt, failures, wording, revision, ...c }, i) => ({ rank: i + 1, ...c,
          failures: failures.map(({ issueKey, field, change }) => ({ issueKey, field, change })) })),
        coverage: ctx.complete ? 'ALL_CLAIMS' : 'PARTIAL',
        ...(ctx.complete ? {} : { coverageNote: 'Only the first claims could be checked in time (up to 30). Others were not checked.' }),
        readOnly: true
      };
    }),
    explainHold: guard((ctx, p) => explain(ctx, p.claimId)),
    // Answers "Can I promise X?" Yes only for exact approved wording whose live Jira evidence still matches.
    canPromise: guard(async (ctx, p) => {
      if (typeof p.promise !== 'string' || !p.promise.trim() || p.promise.length > 2000) return { status: 'HOLD', reason: 'Say the exact sentence you want to promise.' };
      const want = normalizeText(p.promise).replace(/[.!]+$/, '');
      const claims = await rank(ctx);
      const ok = c => ['COVERED', 'AT_RISK'].includes(c.risk);
      const exact = claims.find(c => normalizeText(c.wording).replace(/[.!]+$/, '') === want);
      const base = { workspaceName: ctx.w.name, checkedAt: new Date().toISOString(), readOnly: true,
        finalStep: 'Before sending, run Inbox Proof on the exact queued email.' };
      let usableFallback;
      if (exact?.risk === 'HELD' && exact.failures.some(x => x.field === 'fixVersion')) {
        const raw = ctx.fallbacks.find(c => c.fallbackFor?.claimId === exact.claimRef && c.fallbackFor.revision === exact.revision);
        const f = raw && await assess(ctx, raw);
        if (f && ok(f)) usableFallback = { wording: f.wording, issueKeys: f.issueKeys };
      }
      if (exact) return { ...base, answer: ok(exact) ? 'YES' : 'NO', canPromise: ok(exact), ...(usableFallback ? { usableFallback } : {}),
        ...(ok(exact) ? { approvedWording: exact.wording } : { claimLabel: exact.claimLabel }),
        risk: exact.risk, issueKeys: exact.issueKeys, fallbackNote: exact.fallbackNote,
        failures: exact.failures.map(({ issueKey, field, change }) => ({ issueKey, field, change })),
        reason: ok(exact) ? 'This exact wording is approved and its Jira evidence matches now.'
          : usableFallback ? 'No for that sentence: its Jira evidence changed. You may use the approved fallback instead.'
          : exact.risk === 'HELD' ? 'This wording was approved, but its Jira evidence changed. It is held.' : `This wording is not approved to use right now. ${exact.state}`,
        nextAction: ok(exact) ? (exact.risk === 'AT_RISK' ? NEXT.AT_RISK : 'None.') : exact.risk === 'HELD' && exact.hasApprovedFallback
          ? 'Call check-launch-copy to see whether the approved fallback is usable now.' : NEXT[exact.risk] };
      // An approved fallback is promisable only in the situation it was approved for:
      // its primary is held by a release change, and its own Jira evidence matches now.
      const fb = ctx.fallbacks.find(c => normalizeText(c.wording).replace(/[.!]+$/, '') === want);
      if (fb) {
        const f = await assess(ctx, fb);
        const primary = claims.find(c => c.claimRef === fb.fallbackFor.claimId);
        const usable = ok(f) && primary?.risk === 'HELD' && primary.revision === fb.fallbackFor.revision &&
          primary.failures.some(x => x.field === 'fixVersion');
        return { ...base, answer: usable ? 'YES' : 'NO', canPromise: usable, isApprovedFallback: true,
          ...(usable ? { approvedWording: f.wording } : { claimLabel: f.claimLabel }), risk: f.risk, issueKeys: f.issueKeys,
          reason: usable ? 'This is the approved fallback. Its primary claim is held by a release change, and the fallback\'s Jira evidence matches now.'
            : !ok(f) ? 'This fallback is not approved, or its Jira evidence does not match now.'
            : 'A fallback becomes eligible only after a confirmed release change. The primary claim is not held by one now.',
          nextAction: usable ? 'Use this wording exactly.' : 'Call check-launch-copy for the wording approved right now.' };
      }
      const words = t => new Set(normalizeText(t).match(/[\p{L}\p{N}]{4,}/gu) ?? []);
      const asked = words(p.promise);
      const closest = claims.filter(ok).map(c => {
        const w = words(c.wording); let shared = 0; for (const x of asked) if (w.has(x)) shared++;
        return { c, score: asked.size ? shared / asked.size : 0 };
      }).filter(x => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 3);
      return { ...base, answer: 'NO', canPromise: false,
        reason: ctx.complete ? 'No approved claim has this exact wording. Do not promise it unless a reviewer approves it in Launch Proof.'
          : 'No approved claim with this exact wording was found, and the check stopped early (incomplete), so not every claim was checked. Do not promise it.',
        closestApprovedWording: closest.map(({ c }) => ({ wording: c.wording, issueKeys: c.issueKeys })),
        nextAction: closest.length ? 'Use one of the approved sentences exactly, or register the new wording as a claim for review.'
          : 'Register the wording as a claim in Launch Proof and get reviewer approval.' };
    }),
    // Finds exact claim wording in release notes text and says whether each one may stay.
    checkText: guard(async (ctx, p) => {
      if (typeof p.text !== 'string' || !p.text.trim() || p.text.length > 50000) return { status: 'HOLD', reason: 'The page text could not be read.' };
      const text = normalizeText(p.text);
      const found = (await rank(ctx)).filter(c => text.includes(normalizeText(c.wording)));
      const matches = found.map(c => ({
        claimLabel: c.claimLabel, risk: c.risk, issueKeys: c.issueKeys,
        failures: c.failures.map(({ issueKey, field, change }) => ({ issueKey, field, change })),
        verdict: ['COVERED', 'AT_RISK'].includes(c.risk) ? 'OK' : 'REMOVE_OR_REPLACE',
        nextAction: ['COVERED', 'AT_RISK'].includes(c.risk) ? 'Keep. Evidence and approval are current.'
          : c.risk === 'HELD' && c.hasApprovedFallback ? 'Replace it with the approved fallback from Launch Send Check, or remove it.'
          : NEXT[c.risk]
      }));
      const held = matches.some(m => m.verdict !== 'OK');
      return {
        // The headline states the exact-wording limit up front. Never "clear" or "all approved".
        headline: held ? 'Held or unapproved claim wording found. Remove or replace it before sending.'
          : !ctx.complete ? 'Check incomplete (exact wording only): not every claim could be checked, so nothing here is cleared.'
          : matches.length ? 'No held claims found (exact wording only). Reworded promises are not checked.'
          : 'No Launch Proof claim wording found (exact wording only). Reworded promises are not checked.',
        status: held ? 'HOLD' : !ctx.complete ? 'INCOMPLETE' : !matches.length ? 'NO_CLAIMS_FOUND' : 'NO_HELD_CLAIMS_FOUND',
        workspaceName: ctx.w.name, checkedAt: new Date().toISOString(), matches,
        coverage: ctx.complete ? 'ALL_CLAIMS' : 'PARTIAL',
        ...(ctx.complete ? {} : { coverageNote: 'Only the first claims could be checked in time (up to 30). Others were not checked.' }),
        note: 'Only exact claim wording is matched. Reworded promises are not detected.'
      };
    }),
    draftReviewRequest: guard(async (ctx, p) => {
      const why = await explain(ctx, p.claimId);
      if (why.status !== 'HELD') return { ...why, status: 'NOTHING_TO_REQUEST', note: 'No note was drafted: a reviewer note is only drafted when an approved claim is held by a Jira change. Say what state the claim is in (reason) and what is needed (nextAction). Do not draft or invent anything else.' };
      const keys = [...new Set(why.changes.map(c => c.issueKey).filter(Boolean))];
      const lines = why.changes.map(c => `- ${c.issueKey ?? 'A Jira issue'}: ${c.field.toLowerCase()} ${c.from && c.to ? `changed from "${c.from}" to "${c.to}"` : c.change}${c.changedAt ? ` on ${c.changedAt.slice(0, 10)}` : ''}.`);
      const body = [
        'Hi,',
        '',
        'Launch Proof is holding an approved launch claim because its Jira evidence changed.',
        '',
        `Approved wording on hold: "${why.approvedWordingOnHold}"`,
        '',
        'What changed in Jira:',
        ...lines,
        '',
        why.hasApprovedFallback
          ? 'An approved fallback exists for this claim. Please confirm it in Launch Proof before anything is sent.'
          : why.fallbackNote,
        'Please open this claim in Launch Proof in Confluence to re-approve, revise, or archive it.',
        '',
        'Nothing has been sent and no Jira data was changed.'
      ].join('\n');
      return {
        status: 'DRAFT_ONLY', sent: false, recipient: 'The workspace reviewer',
        subject: `Launch Proof hold: review needed after ${keys.join(', ') || 'a Jira change'}`,
        body, claimRef: why.claimRef,
        note: 'Draft only. The user sends it from their own email or chat. It quotes only stored approved wording.'
      };
    })
  };
}
