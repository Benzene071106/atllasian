import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { build } from 'vite';
import { inboxBuild } from './inbox-build.mjs';
import { rehearseRelease } from '../src/release-rehearsal.mjs';

const { baseline, simulated } = await rehearseRelease('pdf-slips');
const original = baseline.approved[0].wording;
const corrected = simulated.approved[0].wording;

function message(subject, preview, plain, body, label) {
  return [
    'Subject: ' + subject, 'MIME-Version: 1.0', 'Content-Type: multipart/alternative; boundary="launch"', '',
    '--launch', 'Content-Type: text/plain; charset=utf-8', '', plain,
    '--launch', 'Content-Type: text/html; charset=utf-8', '',
    '<div style="display:none">' + preview + '</div><p>' + body + '</p><img alt="' + label + '">',
    '--launch--', ''
  ].join('\r\n');
}
const emails = [
  message('Meet CSV and PDF', 'Your PDF is ready', original, original, 'Get PDF'),
  message('Meet CSV', 'Your P&#68;F is ready', corrected, corrected, 'Get CSV'),
  message('Meet CSV', 'Your CSV is ready', corrected, corrected, 'Get CSV')
];

// Only the offline demo substitutes the Atlassian bridge. Both builds mount the same action.
const mock = {
  name: 'rehearsal-only', enforce: 'pre',
  resolveId(id) { if (id === '@forge/bridge') return '\0local-example'; },
  load(id) {
    if (id !== '\0local-example') return;
    return [
      'export const view = { theme: {enable:async()=>{}}, getContext:async()=>({moduleKey:"launch-proof-copy"}) };',
      'export const router = { open:async()=>{} };',
      'export async function invoke(key, payload) {',
      'if (key!=="getLaunchReadyCopy" || payload.workspaceId!=="demo") return {ok:false,error:"Workspace not accessible"};',
      'const data = document.querySelector("#scenario").value==="0" ? ' + JSON.stringify(baseline) + ' : ' + JSON.stringify(simulated) + ';',
      'return {ok:true,data:{...data,checkedAt:new Date().toISOString()}}; }'
    ].join('\n');
  }
};
const [bundle] = await build({
  ...inboxBuild, plugins: [...inboxBuild.plugins, mock], define: { 'process.env.NODE_ENV': '"production"' },
  build: { write: false, lib: { entry: join(inboxBuild.root, 'src.jsx'), name: 'LaunchProof', formats: ['iife'] } }
});
const js = bundle.output.find(item => item.type === 'chunk').code.replaceAll('</script', '<\\/script');
const css = bundle.output.find(item => item.fileName.endsWith('.css')).source;

function setup(original, emails) {
  const pick = selector => document.querySelector(selector);
  const scenario = pick('#scenario');
  function fill(node, value) {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), 'value').set.call(node, value);
    node.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function sample() {
    const data = new DataTransfer();
    const file = new File([emails[scenario.value]], ['original','missed-preview','corrected'][scenario.value] + '.eml', {type:'message/rfc822'});
    data.items.add(file);
    const input = pick('#send-email');
    if (!input) return;
    input.files = data.files;
    input.dispatchEvent(new Event('change', {bubbles:true}));
  }
  const start = () => {
    if (!pick('#send-workspace')) return requestAnimationFrame(start);
    fill(pick('#send-workspace'), 'demo');
    fill(pick('#send-original'), original);
    pick('.inbox-switch button:last-child').click();
    requestAnimationFrame(sample);
  };
  scenario.onchange = () => {
    if (!pick('#send-original')) {
      fill(pick('#send-workspace'), 'demo');
      fill(pick('#send-original'), original);
    }
    if (!pick('#send-email')) pick('.inbox-switch button:last-child').click();
    requestAnimationFrame(sample);
  };
  start();
}
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Launch Proof · Inbox Proof rehearsal</title><style>${css}
body{padding:16px}.demo{background:#f0edff;border-radius:14px;max-width:760px;margin:auto;padding:16px 20px;color:#302357}
.demo select{max-width:100%;display:block;margin-top:8px;padding:8px;font:inherit;border:1px solid #aa9adf;border-radius:6px}
.demo p{font-size:14px;margin-top:6px}.demo label{margin:0}.inbox-action{margin:auto;padding:16px 0}
</style><section class="demo"><label for="scenario">Inbox Proof rehearsal · Sample Jira data</label>
<select id="scenario"><option value="0">Both exports ready · Original email</option>
<option value="1">PDF slips · Corrected body, stale preview</option><option value="2">PDF slips · Corrected everywhere</option></select>
<p>Record the draft once with both exports ready. Switch examples and choose Check test email each time.</p>
</section><div id="root"></div><script>${js}</script><script>(${setup})(${JSON.stringify(original)},${JSON.stringify(emails)})</script></html>`;
await writeFile(process.argv[2], html, { flag: 'wx' });
