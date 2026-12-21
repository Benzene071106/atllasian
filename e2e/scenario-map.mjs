// Browser check for the Scenario Map: text labels, keyboard use, and a narrow Custom UI frame.
import {chromium} from 'playwright';
import {createServer} from 'vite';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
const root=fileURLToPath(new URL('./scenario-map',import.meta.url));
const server=await createServer({root,configFile:false,server:{host:'127.0.0.1',port:4179,strictPort:true,fs:{allow:[fileURLToPath(new URL('..',import.meta.url))]}}});
await server.listen();
let browser;
try{
  browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
  const page=await browser.newPage({viewport:{width:360,height:640}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:4179');
  await page.getByRole('heading',{name:'Scenario Map'}).waitFor();
  assert.equal(await page.locator('button.map-cell').count(),6);
  assert.equal(await page.locator('button.map-cell',{hasText:'Hold'}).count(),3);
  await page.getByRole('button',{name:'CN-2 slips: Approved email survives'}).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('status').getByText('The approved CSV email survives.').waitFor();
  assert.equal(await page.getByRole('button',{name:'CN-2 slips: Approved email survives'}).getAttribute('aria-pressed'),'true');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  await page.getByRole('status').getByText(/CN-1 \+ CN-8|CN-2 \+ CN-8|CN-8 slips/).waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'page must not overflow a narrow frame');
  assert.deepEqual(errors,[]);
  console.log('PASS scenario map: text labels, keyboard, narrow frame');
}finally{await browser?.close();await server.close();}
