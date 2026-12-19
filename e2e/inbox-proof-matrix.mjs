import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rehearseRelease } from '../src/release-rehearsal.mjs';
import { readTestEmail } from '../static/frontend/inbox/parse-message.mjs';
import { recordLaunchDraft } from '../src/launch-send-check.mjs';
import { checkInbox } from '../src/check-inbox.mjs';

test('1,440 MIME messages preserve the Jira verdict across encodings and email surfaces', async () => {
  const { baseline, simulated } = await rehearseRelease('pdf-slips');
  const { simulated: unavailable } = await rehearseRelease('pdf-unavailable');
  const { simulated: both } = await rehearseRelease('both-slip');
  const corrected = simulated.approved[0].wording;
  const encode = (value, encoding) => encoding === 'base64' ? Buffer.from(value).toString('base64') :
    encoding === 'quoted-printable' ? value.replace(/[= ]/g, c => c === '=' ? '=3D' : '=20') : value;
  let count = 0;
  for (const feature of ['PDF','PNG','XLSX','SVG','DOCX','ZIP','TSV','JSON','XML','PPTX','ODS','JPEG','TIFF','EPUB','RTF','YAML','TAR','BMP','GIF','WEBP']) {
    const original = 'CSV and ' + feature + ' exports are available at launch.';
    const before = structuredClone(baseline);
    before.approved[0].wording = original;
    const record = recordLaunchDraft(original, before);
    const stale = 'Get ' + feature;
    for (const encoding of ['8bit','base64','quoted-printable']) {
      for (const newline of ['\r\n','\n']) {
        for (const [subject,preview,plain,html,alt,live,ready] of [
          ['Report','Get CSV',corrected,corrected,'Reports',simulated,true],
          [stale,'Get CSV',corrected,corrected,'Reports',simulated,false],
          ['Report',stale,corrected,corrected,'Reports',simulated,false],
          ['Report','Get CSV',original,corrected,'Reports',simulated,false],
          ['Report','Get CSV',corrected,original,'Reports',simulated,false],
          ['Report','Get CSV',corrected,corrected,stale,simulated,false],
          ['Report',stale,original,original,stale,simulated,false],
          ['Report','Get CSV',corrected,corrected,'Reports',unavailable,false],
          ['Report','Get CSV',corrected,corrected,'Reports',both,false],
          ['Report',stale,original,original,stale,before,true],
          ['Report','Get CSV',corrected,corrected,'Reports',before,false],
          ['CSV available','Download your CSV',corrected,corrected,'Get CSV',simulated,true]
        ]) {
          const htmlPart = '<span hidden>' + preview + '</span><p>' + html + '</p><img alt="' + alt + '">';
          const message = ['Subject: ' + subject,'MIME-Version: 1.0','Content-Type: multipart/alternative; boundary="release"','',
            '--release','Content-Type: text/plain; charset=utf-8','Content-Transfer-Encoding: '+encoding,'',encode(plain,encoding),
            '--release','Content-Type: text/html; charset=utf-8','Content-Transfer-Encoding: '+encoding,'',encode(htmlPart,encoding),
            '--release--',''].join(newline);
          const fields = await readTestEmail(new File([message], 'release.eml'));
          assert.equal(checkInbox(record, fields, live).ready, ready, [feature, encoding, count, subject, preview].join(' / '));
          count++;
        }
      }
    }
  }
  assert.equal(count, 1440);
});
