import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { chromium, firefox, webkit } from 'playwright';

// Run against the standalone file produced by scripts/inbox-rehearsal.mjs.
const url = pathToFileURL(process.argv[2]).href;
const csv = 'CSV export is available at launch.';
const mail = (subject, html) => 'Subject: ' + subject + '\r\nContent-Type: text/html; charset=utf-8\r\n\r\n' + html;
for (const [name, engine, options] of [
  ['Chromium', chromium, {}], ['Edge', chromium, {channel:'msedge'}], ['Firefox', firefox, {}], ['WebKit', webkit, {}]
]) {
  const browser = await engine.launch(options);
  try {
    const page = await browser.newPage({viewport: {width: 320, height: 820}});
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (/^https?:/.test(request.url())) errors.push('Unexpected network request'); });
    await page.goto(url);
    const pick = selector => page.locator(selector);
    const status = pick('.send-result');
    const input = pick('#send-email');
    async function check(pattern) {
      await pick('#send-check').click();
      await status.filter({hasText:pattern}).waitFor();
    }
    async function upload(text) {
      await input.setInputFiles({name:'test.eml',mimeType:'message/rfc822',buffer:Buffer.from(text)});
      assert.equal(await pick('.inbox-rows').count(), 0);
    }
    await pick('#send-record').click();
    await status.filter({hasText:'Draft recorded'}).waitFor();
    await check(/Test email checked/);
    await pick('#scenario').selectOption('1');
    await page.waitForFunction(() => document.querySelector('#send-email').files[0]?.name === 'missed-preview.eml');
    await check(/Hold.*hidden preview.*SAMPLE-2/i);
    assert.match(await pick('.inbox-rows li[data-flagged=true]').innerText(), /Your PDF is ready/);
    assert.equal(await pick('#send-expected').inputValue(), csv);
    assert.equal(await pick('.inbox-rows li[data-flagged=true]').count(), 1);
    await pick('#scenario').selectOption('2');
    await page.waitForFunction(() => document.querySelector('#send-email').files[0]?.name === 'corrected.eml');
    await check(/Test email checked/);
    assert.equal(await pick('.inbox-rows li').count(), 5);
    await upload(mail('=?UTF-8?Q?Get_P=44F?=', '<p>' + csv + '</p><img src="https://example.invalid/pixel" alt="Download PDF">'));
    await check(/Hold.*subject.*labels/i);
    assert.equal(await pick('.inbox-rows li[data-flagged=true]').count(), 2);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await upload(mail('New CSV', '<p>' + csv + '</p><script>window.ran=true</script>'));
    await check(/unsupported HTML/);
    assert.equal(await page.evaluate(() => window.ran), undefined);
    await upload('bad file');
    await check(/one readable subject/);
    await upload('x'.repeat(1024 * 1024 + 1));
    await check(/1 MB/);
    await page.getByRole('button',{name:'Pasted text'}).click();
    await pick('#send-queued').fill(csv);
    await check(/Ready for handoff/);
    await pick('#send-workspace').fill('denied');
    assert.equal(await pick('#send-check').isDisabled(), true);
    await pick('#send-original').fill(csv);
    await pick('#send-record').click();
    await status.filter({hasText:'Workspace not accessible'}).waitFor();
    await pick('#send-workspace').fill('');
    await pick('#scenario').selectOption('0');
    await page.waitForFunction(() => document.querySelector('#send-email')?.files[0]?.name === 'original.eml');
    assert.deepEqual(errors, []);
    console.log(name + ' passed the original, hidden slip, corrected file, encoded subject, alt text, privacy, bad input, paste, access and mobile checks');
  } finally { await browser.close(); }
}
