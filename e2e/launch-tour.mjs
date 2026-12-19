import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium, firefox, webkit } from 'playwright';
import { createServer } from 'vite';
import { tourBuild } from '../scripts/launch-tour-build.mjs';

const mock = fileURLToPath(new URL('./mock-bridge.mjs',import.meta.url));
const spy = {name:'test-bridge',enforce:'pre',resolveId(id){if(id==='@forge/bridge')return '\0test-bridge';},
  load(id){if(id==='\0test-bridge')return 'import * as b from '+JSON.stringify(mock.replaceAll('\\','/'))+
  ';export const view={...b.view,getContext:async()=>location.search==="?jira"?{moduleKey:"launch-proof-jira-panel"}:b.view.getContext(),createHistory:async()=>({location:{pathname:location.pathname}})};export const {router,rovo}=b;export const invoke=(...args)=>{(window.calls??=[]).push(args[0]);return b.invoke(...args)};';}};
const server=await createServer({...tourBuild,plugins:[...tourBuild.plugins,spy],server:{host:'127.0.0.1',port:0},
  cacheDir:fileURLToPath(new URL('../node_modules/.vite-tour',import.meta.url))});
await server.listen();
const url=server.resolvedUrls.local[0];
try {
  for(const [name,engine,options] of [['Chromium',chromium,{}],['Edge',chromium,{channel:'msedge'}],['Firefox',firefox,{}],['WebKit',webkit,{}]]) {
    const browser=await engine.launch(options);
    try {
      const page=await browser.newPage({viewport:{width:1100,height:860}});
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      page.on('request',r=>{if(/^https?:/.test(r.url()) && !r.url().startsWith(url))errors.push('Unexpected network request');});
      page.setDefaultTimeout(8500);
      const btn=name=>page.getByRole('button',{name,exact:true});
      const state=async pattern=>page.locator('.lp-state').filter({hasText:pattern}).waitFor();
      const risk=()=>page.locator('.lp-columns li[data-risk=true]').count();
      const fit=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.goto(pathToFileURL(process.argv[2]).href);
      await state(/Hold.*preview still promises PDF/);
      assert.equal(await risk(),1);
      assert.match(await page.locator('.lp-mail').innerText(),/Your PDF is ready/);
      if(name==='Chromium' && process.argv[3])await page.locator('.lp-tour').screenshot({path:process.argv[3]});
      await page.setViewportSize({width:320,height:800});
      await fit();
      await btn('Fix preview and recheck').click();
      await state(/Clear.*only CSV/);
      assert.equal(await risk(),0);
      assert.equal(await page.locator('.lp-columns li').count(),5);
      await btn('Replay from original').click();
      await state(/Hold.*draft/);
      assert.equal(await risk(),3);
      await btn('Use approved CSV body').click();
      await state(/Hold.*preview/);
      for(const [value,reason] of [['3',/Hold.*out of scope/],['4',/Hold.*cannot be verified/]]) {
        await page.locator('select').selectOption(value);
        await state(reason);await fit();
        assert.equal(await page.locator('.lp-columns li').count(),0);
      }
      await btn('Return to PDF delay').click();await state(/Clear.*only CSV/);
      await page.goto(url);
      await page.locator('#reference').fill('KEEP-1');
      await page.waitForFunction(()=>window.calls?.includes('session'));
      const before=await page.evaluate(()=>window.calls);
      const start=btn('Try the PDF slip');
      await start.press('Enter');await state(/Hold.*preview/);
      await btn('Fix preview and recheck').click();await state(/Clear.*only CSV/);
      await btn('Close example').click();
      assert.equal(await page.locator('#reference').inputValue(),'KEEP-1');
      assert.ok(await start.evaluate(e=>document.activeElement===e));
      assert.deepEqual(await page.evaluate(()=>window.calls),before);
      await page.goto(url+'?surface=copy');await page.locator('#send-workspace').fill('demo');
      await btn('Test email (.eml)').click();await page.locator('#send-email').waitFor();
      assert.equal(await start.count(),0);
      await page.goto(url+'?jira');await page.locator('#reference').waitFor();assert.equal(await start.count(),0);
      await page.goto(new URL('/review/workspace/pdf',url).href);
      await page.getByRole('heading',{name:'Review a held launch claim'}).waitFor();
      await btn('Check this claim in Rovo').click();
      await page.waitForFunction(()=>window.__lpTestState?.rovoRequest);
      const request=await page.evaluate(()=>window.__lpTestState.rovoRequest);
      assert.match(request.prompt,/workspaceId workspace and claimId pdf\./);
      assert.equal(request.agentKey,'launch-proof-release-agent');
      await page.goto(new URL('/review/workspace/pdf/extra',url).href);
      await page.getByText('This claim review link is incomplete.').waitFor();
      assert.equal(await btn('Check this claim in Rovo').count(),0);
      assert.deepEqual(errors,[]);
      console.log(name+' PASS · five outcomes, 320px, keyboard, data isolation, copy action and Jira panel');
    } finally { await browser.close(); }
  }
} finally {await server.close();}
