import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { createClaim, transition } from '../src/workflow.mjs';
import { checkApprovedEmail } from '../src/check-approved-email.mjs';
import { recordLaunchDraft } from '../src/launch-send-check.mjs';
import { rehearseRelease } from '../src/release-rehearsal.mjs';
import { readTestEmail } from '../static/frontend/inbox/parse-message.mjs';
import { heldClaimId } from '../static/frontend/inbox/held-claim.mjs';

const wording = 'CSV export is available at launch.';
const fallbackEmail = {subject:'Reporting update', preview:'Download CSV', plain:wording, html:wording, labels:''};

test('judge email fixtures differ only in the hidden preview and reproduce both verdicts', async () => {
  const fixtures = await Promise.all(['Approved.eml', 'Paraphrase.eml'].map(async name => {
    const bytes = await readFile(new URL('../docs/judge-fixtures/' + name, import.meta.url));
    return readTestEmail(new File([bytes], name));
  }));
  const [approved, paraphrased] = fixtures;
  assert.deepEqual({ ...paraphrased, preview: approved.preview }, approved);
  const { baseline, simulated } = await rehearseRelease('pdf-slips');
  simulated.approved[0].fallbackEmail = approved;
  const record = recordLaunchDraft(baseline.approved[0].wording, baseline);
  assert.equal(checkApprovedEmail(record, approved, simulated).ready, true);
  const hold = checkApprovedEmail(record, paraphrased, simulated);
  assert.equal(hold.ready, false);
  assert.deepEqual(hold.rows.filter(row => row.reason).map(row => row.part), ['preview']);
  assert.equal(heldClaimId(hold, record), baseline.approved[0].claimId);
  assert.equal(heldClaimId({ ...hold, ready: true }, record), undefined);
  assert.equal(heldClaimId({ ...hold, corrections: [...hold.corrections, ...hold.corrections] }, record), undefined);
  assert.equal(heldClaimId({ ...hold, corrections: [{ ...hold.corrections[0], failures: [] }] }, record), undefined);
});

test('full fallback approval requires an independent reviewer and is discarded on revision', () => {
  const requirements = [{id:'release',issueId:'1',field:'fixVersion',expected:'20'}];
  const evidence = new Map([['1',{id:'1',statusId:'3',fixVersionIds:['20']}]]);
  const actor = actorId => ({actorId, evidence, reviewerIds:['r'], now:'2026-12-18T00:00:00Z'});
  const input = {id:'c',workspaceId:'w',authorId:'a',wording,requirements,fallbackEmail};
  const draft = createClaim(input, actor('a').now);
  assert.throws(() => createClaim({...input, fallbackEmail:{...fallbackEmail,plain:'wrong'}},actor('a').now), /Fallback email/);
  const pending = transition(draft,{action:'SUBMIT',expectedVersion:1},actor('a'));
  assert.throws(() => transition(pending,{action:'APPROVE',expectedVersion:2,reviewedFallbackEmail:true},actor('a')), /Authorized reviewer/);
  assert.throws(() => transition(pending,{action:'APPROVE',expectedVersion:2},actor('r')), /Fallback email must be reviewed/);
  const approved = transition(pending,{action:'APPROVE',expectedVersion:2,reviewedFallbackEmail:true},actor('r'));
  assert.deepEqual(approved.approvals[0].fallbackEmail,fallbackEmail);
  const revised = transition(approved,{action:'REVISE',expectedVersion:3,wording,requirements},actor('a'));
  assert.equal(revised.fallbackEmail,undefined);
  assert.equal(revised.activeApprovalId,null);
  assert.throws(() => transition(revised,{action:'APPROVE',expectedVersion:2,reviewedFallbackEmail:true},actor('r')), /Stale/);
});

test('paraphrased subject and preview, missing body and old fallback hold; approved email clears', async () => {
  const { baseline, simulated } = await rehearseRelease('pdf-slips');
  const record = recordLaunchDraft(baseline.approved[0].wording, baseline);
  const fields = { ...fallbackEmail, labels:'' };
  assert.equal(checkApprovedEmail(record,fields,simulated).ready,false);
  simulated.approved[0].fallbackEmail = fields;
  assert.equal(checkApprovedEmail(record,fields,simulated).ready,true);
  const paraphrase = 'Print-ready versions of every report are here';
  const mismatch = checkApprovedEmail(record,{...fields,preview:paraphrase},simulated);
  assert.deepEqual(mismatch.rows.find(row => row.part === 'preview').comparison,
    {uploaded:paraphrase,approved:fields.preview});
  for (const candidate of [
    {...fields,preview:'Print-ready versions of every report are here'},
    {...fields,subject:'A printable report is here'},
    {...fields,html:undefined},
    {...fields,labels:'Print-ready report'}
  ]) assert.equal(checkApprovedEmail(record,candidate,simulated).ready,false);
});

test('stale wording hidden in an HTML comment holds the approved email', async () => {
  const bytes = await readFile(new URL('../docs/judge-fixtures/Approved.eml', import.meta.url));
  const approved = await readTestEmail(new File([bytes], 'Approved.eml'));
  const text = new TextDecoder().decode(bytes).replace('</p>', '</p><!-- PDF exports are available at launch. -->');
  const withComment = await readTestEmail(new File([text], 'c.eml'));
  assert.equal(approved.labels, '');
  assert.match(withComment.labels, /PDF exports/);
});
