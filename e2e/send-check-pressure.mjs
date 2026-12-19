import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium, firefox, webkit } from 'playwright';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { inboxBuild } from '../scripts/inbox-build.mjs';
import { readTestEmail } from '../static/frontend/inbox/parse-message.mjs';

const frontend = fileURLToPath(new URL('../static/frontend/', import.meta.url));
const approvedFile = new URL('../docs/judge-fixtures/Approved.eml', import.meta.url);
const approvedFields = await readTestEmail(new File([await readFile(approvedFile)], 'Approved.eml'));
const fixture = `
  const base = {releaseId:'20', checkedAt:'2026-12-17T08:00:00Z', withheld:[]};
  const approved = {claimId:'pdf',revision:1,wording:'CSV and PDF exports are available at launch.'};
  export const view = { theme:{enable:async()=>{}}, getContext:async()=>({moduleKey:'launch-proof-copy'}) };
  export const router = { open:async payload=>{window.reviewRequest=payload;} };
  export const rovo = {
    isEnabled:async()=>true,
    open:async payload=>{window.rovoRequest=payload;}
  };
  export async function invoke(key,{cursor}={}) {
    if(key!=='getLaunchReadyCopy') throw Error('Unexpected bridge call');
    if(window.testDenied) return {ok:false,error:'Workspace not accessible'};
    if(!cursor) return {ok:true,data:{...base,nextCursor:'page2',approved:[]}};
    if(window.testCycle) return {ok:true,data:{...base,nextCursor:'page2',approved:[]}};
    const failures = [{issueKey:'CN-8'}];
    if(window.noFallback) return {ok:true,data:{...base,approved:[],withheld:[{claimId:'pdf',reason:'Reviewer approval required',failures}]}};
    const item = window.testSlip
      ? {claimId:'fallback',revision:1,wording:'CSV export is available at launch.',
        issueKeys:['CN-1'],fallbackFor:{claimId:'pdf',revision:1,failures},
        fallbackEmail:${JSON.stringify(approvedFields)}}
      : approved;
    return {ok:true,data:{...base,approved:[item]}};
  }
`;
const adapter = {
  name: 'send-check-pressure-fixture',
  enforce: 'pre',
  resolveId(source) {
    if (source === '@forge/bridge') return '\0send-check-mock';
  },
  load(id) { if (id === '\0send-check-mock') return fixture; }
};
const server = await createServer({
  root: frontend, configFile: false, plugins: [adapter, ...inboxBuild.plugins],
  cacheDir: fileURLToPath(new URL('../node_modules/.vite-send-check-pressure', import.meta.url)),
  server: { host: '127.0.0.1', port: 4197, strictPort: true }
});
await server.listen();
try {
  for (const [name, engine, options] of [
    ['Chromium', chromium, {}], ['Edge', chromium, {channel:'msedge'}], ['Firefox', firefox, {}], ['WebKit', webkit, {}]
  ]) {
    const browser = await engine.launch(options);
    try {
      const page = await browser.newPage({viewport:{width:320,height:760}});
      const errors=[];
      page.on('pageerror', error=>errors.push(error.message));
      await page.goto('http://127.0.0.1:4197');
      await page.locator('#send-workspace').fill('qa-workspace');
      const original = 'CSV and PDF exports are available at launch.';
      await page.locator('#send-original').fill(original);
      await page.locator('#send-record').click();
      await page.getByText(/Draft recorded/).waitFor();
      await page.locator('#send-queued').fill(original);
      await page.locator('#send-check').click();
      await page.getByText(/^Ready for handoff/).waitFor();
      await page.evaluate(() => { window.testSlip=true; });
      await page.locator('#send-check').click();
      const result = page.getByRole('region', {name:'Check results'});
      await result.getByText('Hold.', {exact:true}).waitFor();
      await result.getByText(/Changed Jira evidence.*CN-8/).waitFor();
      const expected = await page.locator('#send-expected').inputValue();
      assert.equal(expected, 'CSV export is available at launch.');
      await page.locator('#send-queued').fill(expected);
      await page.locator('#send-check').click();
      await page.getByText(/^Ready for handoff/).waitFor();
      await page.getByRole('button',{name:'Test email (.eml)'}).click();
      const upload = name => page.locator('#send-email').setInputFiles(fileURLToPath(new URL('../docs/judge-fixtures/'+name,import.meta.url)));
      await upload('Paraphrase.eml');
      await page.locator('#send-check').click();
      const preview = result.getByRole('listitem').filter({hasText:'Hidden preview'});
      await preview.getByText('Get a print-ready version of every report today').waitFor();
      await preview.getByText('Download CSV reports',{exact:true}).waitFor();
      const review = result.getByRole('button',{name:'Open Rovo review in a new tab'});
      await review.click();
      await page.waitForFunction(()=>window.reviewRequest);
      assert.deepEqual(await page.evaluate(()=>window.reviewRequest), {
        target:'module',moduleKey:'launch-proof-home',path:'/review/qa-workspace/pdf'
      });
      await upload('Approved.eml');
      assert.equal(await review.count(),0);
      await page.locator('#send-check').click();
      await page.getByText(/All checked fields match/).waitFor();
      assert.equal(await review.count(),0);
      await page.evaluate(() => { window.noFallback=true; });
      await page.locator('#send-check').click();
      await result.getByText(/needs fresh approval/).waitFor();
      await review.waitFor();
      assert.equal(await page.locator('#send-expected').count(),0);
      await page.evaluate(() => { window.testCycle=true; });
      await page.locator('#send-check').click();
      await page.getByText(/^Hold.*did not advance/).waitFor();
      await page.evaluate(() => { window.testDenied=true; });
      await page.locator('#send-check').click();
      await page.getByText(/^Hold.*Workspace not accessible/).waitFor();
      assert.equal(await page.locator('#send-expected').isVisible(),false);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.deepEqual(errors,[]);
      console.log(name + ': paginated baseline, PDF hold, scoped Rovo handoff, exact CSV clear, cursor cycle, lost access and 320 px passed');
    } finally { await browser.close(); }
  }
} finally { await server.close(); }
