// First-run guide on the real home build: its sample button starts the tour, and skip never blocks it.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { tourBuild } from '../scripts/launch-tour-build.mjs';

const mock = fileURLToPath(new URL('./mock-bridge.mjs',import.meta.url));
const bridge = {name:'test-bridge',enforce:'pre',resolveId(id){if(id==='@forge/bridge')return '\0test-bridge';},
  load(id){if(id==='\0test-bridge')return 'import * as b from '+JSON.stringify(mock.replaceAll('\\','/'))+
  ';export const view={...b.view,getContext:async()=>({moduleKey:"launch-proof-home"}),createHistory:async()=>({location:{pathname:"/"}})};export const {router,rovo,invoke}=b;';}};
const server = await createServer({...tourBuild,plugins:[...tourBuild.plugins,bridge],server:{host:'127.0.0.1',port:0},
  cacheDir:fileURLToPath(new URL('../node_modules/.vite-guide',import.meta.url))});
await server.listen();
const url = server.resolvedUrls.local[0];
let browser;
try {
  browser = await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
  const page = await browser.newPage({viewport:{width:360,height:700}});
  const errors = []; page.on('pageerror',e=>errors.push(e.message));
  await page.goto(url);
  await page.getByRole('heading',{name:'What Launch Proof is for'}).waitFor();
  await page.getByRole('button',{name:'Start the sample (2 clicks, no setup)'}).click();
  await page.locator('.lp-state').filter({hasText:/Hold.*preview/}).waitFor();
  assert.equal(await page.getByRole('heading',{name:'What Launch Proof is for'}).count(),0);
  await page.getByRole('button',{name:'Show guide again'}).waitFor();
  await page.reload();
  assert.equal(await page.getByRole('heading',{name:'What Launch Proof is for'}).count(),0,'starting the sample counts as seeing the guide');
  await page.getByRole('button',{name:'Try the PDF slip'}).waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.deepEqual(errors,[]);
  console.log('PASS guide sample button starts the tour; skip never blocks it; narrow frame');
} finally { await browser?.close(); await server.close(); }
