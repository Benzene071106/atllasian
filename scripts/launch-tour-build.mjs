import { join } from 'node:path';
import { inboxBuild } from './inbox-build.mjs';
import { rehearseRelease } from '../src/release-rehearsal.mjs';

// Resolve sample claims with the existing service at build time. No simulated bridge in Forge.
const { baseline, simulated: slip } = await rehearseRelease('pdf-slips');
const { simulated: both } = await rehearseRelease('both-slip');
const { simulated: unknown } = await rehearseRelease('pdf-unavailable');
if (slip.approved[0]?.fallbackFor?.failures[0]?.issueKey !== 'SAMPLE-2' || both.approved.length || unknown.approved.length) {
  throw Error('Release fixtures changed. Check the sample before packaging.');
}
const sample = JSON.stringify({baseline, slip, both, unknown});
const id = 'virtual:launch-samples';
const tour = {
  name: 'launch-tour', enforce: 'pre',
  resolveId(source) { if (source === id) return '\0' + id; },
  load(key) { if (key === '\0' + id) return 'export default ' + sample; },
  transform(code, filename) {
    if (filename.replaceAll('\\','/') !== join(inboxBuild.root,'src.jsx').replaceAll('\\','/')) return;
    const edits = [
      ["import LaunchCopy from './LaunchCopy.jsx';", "const Copy = React.lazy(()=>import('./LaunchCopy.jsx')); function LaunchCopy(){return <React.Suspense fallback={<p role='status'>Loading Launch Send Check…</p>}><Copy/></React.Suspense>;}"],
      ['function App({siteUrl})', 'function App({siteUrl,showTour})'],
      ['</header>', '</header>{showTour && <LaunchTour/>}'],
      ['<App siteUrl={context.siteUrl}/>', '<App siteUrl={context.siteUrl} showTour={context.moduleKey==="launch-proof-home"}/>']
    ];
    for (const [anchor, change] of edits) {
      if (code.split(anchor).length !== 2) throw Error('Check Launch Proof home entry before building.');
      code = code.replace(anchor,change);
    }
    return "import LaunchTour from './inbox/LaunchTour.jsx';\n" + code;
  }
};
export const tourBuild = { ...inboxBuild, plugins: [...inboxBuild.plugins, tour] };
