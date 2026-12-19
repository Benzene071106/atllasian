import { writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { rehearseRelease } from '../src/release-rehearsal.mjs';

const output = process.argv[2];
if (!output) throw Error('Usage: node scripts/build-release-rehearsal.mjs <new-output.html>');

const scenarios = [
  ['ready', 'Both ready', 'v2.0', 'v2.0'],
  ['pdf-slips', 'PDF slips', 'v2.0', 'v2.1'],
  ['both-slip', 'Both slip', 'v2.1', 'v2.1'],
  ['pdf-unavailable', 'PDF evidence unavailable', 'v2.0', 'Unavailable']
];
const results = await Promise.all(scenarios.map(([id]) => rehearseRelease(id)));
const [ready, pdfSlips, bothSlip, unavailable] = results.map(result => result.simulated);
for (const { baseline } of results) {
  assert.deepEqual(baseline.approved.map(item => item.wording), ['CSV and PDF exports are available at launch.']);
}
assert.equal(ready.approved.length, 1);
assert.equal(pdfSlips.approved.length, 1);
assert.equal(pdfSlips.approved[0].wording, 'CSV export is available at launch.');
assert.equal(pdfSlips.approved[0].fallbackFor.failures[0].issueKey, 'SAMPLE-2');
assert.equal(bothSlip.approved.length, 0);
assert.equal(unavailable.approved.length, 0);
assert.equal(unavailable.withheld[0].reason, 'Live Jira evidence is unavailable');

const data = results.map(({ baseline, simulated }, i) => {
  const [, label, csv, pdf] = scenarios[i];
  const item = simulated.approved[0];
  return {
    label, csv, pdf, original: baseline.approved[0].wording, wording: item?.wording ?? '',
    note: item?.fallbackFor ? 'Pre-approved fallback. PDF moved from v2.0 to v2.1.'
      : simulated.withheld[0]?.reason ?? 'The original approval still applies.'
  };
});

const page = `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Launch Proof | Release rehearsal</title>
<style>
:root{color-scheme:light;font:16px/1.55 system-ui,sans-serif;color:#211a38;background:#f4f1fb}
*{box-sizing:border-box}body{margin:0}main{max-width:58rem;margin:auto;padding:clamp(1rem,5vw,4rem)}
header{border-bottom:1px solid #d8d0e8;padding-bottom:1.25rem}
h1{font-size:clamp(2rem,6vw,3.3rem);letter-spacing:-.05em;line-height:1.04;margin:.35rem 0 .65rem}
h2{font-size:.85rem;text-transform:uppercase;letter-spacing:.08em;margin:0 0 .55rem}
p{margin:.35rem 0}.brand{color:#5135a2;font-weight:800}.muted{color:#554965}
fieldset{margin:1.6rem 0;border:0;padding:0;display:flex;gap:.55rem;flex-wrap:wrap}
legend{font-weight:750;margin-bottom:.5rem}label{display:flex;gap:.4rem;align-items:center;border:1px solid #b1a7c6;border-radius:.6rem;padding:.5rem .75rem;background:white;cursor:pointer}
label:has(input:checked){background:#34226c;color:white;border-color:#34226c}
input{accent-color:#704ed4}label:focus-within{outline:3px solid #825fe9;outline-offset:2px}
dl{display:flex;gap:1.4rem;flex-wrap:wrap;margin:0 0 1rem}dt{font-size:.85rem;color:#554965}dd{margin:0;font-weight:750}
.compare{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1rem}
article{background:white;border:1px solid #d8d0e8;border-radius:.85rem;padding:1.2rem}
article:last-child{border-color:#8568d0}article p{font-size:1.2rem;font-weight:650}
#note{margin-top:.9rem}footer{margin-top:1.5rem;font-size:.86rem}
@media(max-width:36rem){.compare{grid-template-columns:1fr}}
</style>
<main>
<header><p class="brand">Launch Proof</p><h1>Rehearse a release slip</h1>
<p class="muted">See what marketing can say when an approved feature moves out of v2.0.</p></header>
<fieldset id="scenarios"><legend>Sample Jira evidence</legend>
${data.map(({label}, i) => `<label><input type="radio" name="scenario" value="${i}"${i === 0 ? ' checked' : ''}>${label}</label>`).join('')}
</fieldset>
<section aria-live="polite" aria-atomic="true">
<dl><div><dt>Target release</dt><dd>v2.0</dd></div><div><dt>CSV issue</dt><dd id="csv"></dd></div><div><dt>PDF issue</dt><dd id="pdf"></dd></div></dl>
<div class="compare"><article><h2>Initially approved</h2><p id="original"></p></article>
<article><h2>Wording after recheck</h2><p id="wording"></p></article></div>
<p id="note"></p></section>
<footer class="muted">Sample data evaluated by Launch Proof's approval and copy logic. This rehearsal leaves Jira and Confluence data untouched.</footer>
</main>
<script>
const scenarios = ${JSON.stringify(data).replaceAll('<', '\\u003c')};
function show(index) {
  const {csv, pdf, original, wording, note} = scenarios[index];
  for (const [id, value] of Object.entries({csv, pdf, original, wording: wording || 'No approved wording available.', note})) {
    document.getElementById(id).textContent = value;
  }
}
document.getElementById('scenarios').addEventListener('change', event => show(Number(event.target.value)));
show(0);
</script>
</html>`;

await writeFile(output, page, { flag: 'wx' });
console.log('Four release rehearsal scenarios verified. Created ' + output);
