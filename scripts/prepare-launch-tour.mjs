import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build } from 'vite';
import { tourBuild } from './launch-tour-build.mjs';

const [prior, destination, demo] = process.argv.slice(2);
if (!prior || !destination || !demo) throw Error('Supply the prior Forge package, a new package directory and a new demo HTML path.');
const manifest = await readFile(resolve(prior,'manifest.yml'),'utf8');
if (!manifest.includes('app/810ccb98-876e-4551-b2cd-7e76c7135e6b') || !manifest.includes('title: Launch Send Check')) {
  throw Error('Expected Launch Proof with Launch Send Check.');
}
const folder = resolve(destination);
await mkdir(folder);
for (const file of ['src','package.json','manifest.yml']) {
  await cp(resolve(prior,file),resolve(folder,file),{recursive:true,force:false,errorOnExist:true});
}
const release = await build({...tourBuild, build:{outDir: resolve(folder,'static/frontend/dist'),emptyOutDir:false}});
const code = release.output.map(item=>item.code || '').join('');
if (!['Try the PDF slip','Test email (.eml)','getLaunchReadyCopy'].every(text=>code.includes(text)) || code.includes('__lpTestState')) {
  throw Error('The Forge home page or copy action is missing or uses a test bridge.');
}
const [preview] = await build({...tourBuild, define:{'process.env.NODE_ENV':'"production"'},build:{write:false,rollupOptions:{output:{inlineDynamicImports:true}},
  lib:{entry:resolve(tourBuild.root,'inbox/tour-offline.jsx'),name:'LaunchProofTour',formats:['iife']}}});
const css = preview.output.find(item=>item.fileName.endsWith('.css')).source;
const js = preview.output.find(item=>item.type==='chunk').code.replaceAll('</script','<\\/script');
const head = '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Launch Proof · Try the PDF slip</title>';
const style = 'body{margin:0;background:#f1f4fb}main{max-width:880px;margin:clamp(10px,5vw,56px) auto;padding:0 10px}.lp-tour{box-shadow:0 12px 36px #1524470d}';
await writeFile(demo,head+'<style>'+css+style+'</style><main id="root"></main><script>'+js+'</script></html>',{flag:'wx'});
