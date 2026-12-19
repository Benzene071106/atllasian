import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rehearsalHandoff } from '../static/frontend/rehearsal-handoff.mjs';

test('handoff puts holds first and keeps customer copy out of the internal brief',()=>{
  const checkedAt='2026-12-18T12:36:48.034Z';
  const text=rehearsalHandoff({checkedAt,releaseId:'10100',rows:[
    {issueKey:'CN-8',outcome:'EMAIL_FALLBACK_READY',reason:'Private email text.'},
    {issueKey:'CN-1',outcome:'HOLD'},
    {issueKey:'CN-3',outcome:'COPY_ONLY'}
  ]},'https://one-atlas-dygw.atlassian.net/wiki');
  assert.match(text,/release 10100 · Checked 2026-12-18/);
  assert.match(text,/CN-1 · https:\/\/one-atlas-dygw\.atlassian\.net\/browse\/CN-1\nHold the launch email/);
  assert.ok(text.indexOf('CN-1')<text.indexOf('CN-3') && text.indexOf('CN-3')<text.indexOf('CN-8'));
  assert.match(text,/Final step: Run Inbox Proof on the exact queued email/);
  assert.doesNotMatch(text,/Private email text/);
});
