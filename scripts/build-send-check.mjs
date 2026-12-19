import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { rehearseRelease } from '../src/release-rehearsal.mjs';

const frontend = fileURLToPath(new URL('../static/frontend/', import.meta.url));
const [mode, output] = process.argv.slice(2);
if (!output || !['demo', 'forge'].includes(mode)) {
  throw Error('Usage: node scripts/build-send-check.mjs <demo|forge> <output>');
}

if (mode === 'forge') {
  await build({
    root: frontend, base: './', configFile: false,
    plugins: [{
      name: 'launch-send-check',
      enforce: 'pre',
      resolveId(source, importer) {
        if (source === './LaunchCopy.jsx' && importer?.replaceAll('\\', '/').endsWith('/static/frontend/src.jsx')) {
          return resolve(frontend, 'LaunchCopyWithSendCheck.jsx');
        }
      }
    }],
    build: { outDir: resolve(output), emptyOutDir: false }
  });
} else {
  const [bundle] = await build({
    root: frontend, configFile: false,
    build: { write: false, lib: { entry: resolve(frontend, 'send-check-view.mjs'), name: 'SendCheck', formats: ['iife'] } }
  });
  const script = bundle.output.find(chunk => chunk.type === 'chunk').code.replaceAll('</script', '<\\/script');
  const scenarios = await Promise.all(['ready', 'pdf-slips', 'both-slip', 'pdf-unavailable'].map(rehearseRelease));
  const data = JSON.stringify(scenarios).replaceAll('<', '\\u003c');
  const page = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Launch Send Check | Launch Proof</title>
<style>
:root{font:16px/1.5 system-ui,sans-serif;color:#eae7f3;background:#181524;color-scheme:dark}
*{box-sizing:border-box}body{margin:0}main{max-width:66rem;margin:auto;padding:clamp(1rem,5vw,4rem)}
header{border-bottom:1px solid #493f5c;padding-bottom:1rem;margin-bottom:1rem}
h1{font-size:clamp(2rem,7vw,3.5rem);letter-spacing:-.05em;line-height:1.1;margin:.3rem 0 .6rem}
p{margin:.4rem 0}.brand{font-weight:750;color:#c5aef6}.muted{color:#c4bdd0}
label{display:block;font-weight:650;margin-bottom:.3rem}
select,button,textarea{max-width:100%;font:inherit;color:inherit;background:#221d31;border:1px solid #746685;border-radius:.5rem;padding:.55rem}
button{cursor:pointer;font-weight:750;background:#bdebd9;color:#181524}button:disabled{opacity:.5;cursor:default}
textarea{display:block;width:100%;margin-bottom:.65rem;resize:vertical}
.send-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1rem;margin:1rem 0}
.send-result,#send-correction{padding:1rem;border:1px solid #746685;border-radius:.65rem;margin:.75rem 0}
[data-state=hold]{border-color:#fdaaa6;color:#ffd0cd}[data-state=ready]{border-color:#91d7b8;color:#bdebd9}
:focus-visible{outline:3px solid #bb9ffa;outline-offset:2px}
@media(max-width:43rem){.send-grid{grid-template-columns:1fr}}
</style>
<main><header><p class="brand">Launch Proof</p><h1>Launch Send Check</h1>
<p>Before a launch email goes out, recheck the exact queued wording against the release.</p>
<p class="muted">Sample Jira evidence. This rehearsal checks the recorded claims and the pasted email body.</p></header>
<label for="scenario">Release change after draft approval</label><select id="scenario">
<option value="0">Nothing slips</option><option value="1">PDF moves to v2.1</option>
<option value="2">Both exports move to v2.1</option><option value="3">PDF evidence unavailable</option>
</select><div id="send"></div></main>
<script>${script}
const scenarios = ${data};
const scenario = document.getElementById('scenario');
const copy = mustRecord => mustRecord ? scenarios[0].baseline : scenarios[+scenario.value].simulated;
const mail = 'Meet Analytics v2.0!\\n' + scenarios[0].baseline.approved[0].wording + '\\nRead the launch brief for details.';
const invalidate = SendCheck.mountSendCheck(document.getElementById('send'), copy, mail);
scenario.addEventListener('change', invalidate);
</script></html>`;
  await writeFile(output, page, { flag: 'wx' });
}
