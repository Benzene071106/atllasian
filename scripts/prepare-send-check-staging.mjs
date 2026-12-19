import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const [priorStaging, destination] = process.argv.slice(2);
if (!priorStaging || !destination) {
  throw Error('Usage: node scripts/prepare-send-check-staging.mjs <prior-staging> <new-directory>');
}
const prior = resolve(priorStaging);
const output = resolve(destination);
const frontend = fileURLToPath(new URL('../static/frontend/', import.meta.url));
const appId = 'ari:cloud:ecosystem::app/810ccb98-876e-4551-b2cd-7e76c7135e6b';
const manifest = await readFile(resolve(prior, 'manifest.yml'), 'utf8');
const title = 'title: Get launch-ready copy';
if (!manifest.includes('id: ' + appId) || manifest.split(title).length !== 2) {
  throw Error('Expected the existing Launch Proof app and its copy action.');
}

await mkdir(output);
await Promise.all([
  cp(resolve(prior, 'src'), resolve(output, 'src'), { recursive: true, force: false, errorOnExist: true }),
  cp(resolve(prior, 'package.json'), resolve(output, 'package.json'), { force: false, errorOnExist: true }),
  writeFile(resolve(output, 'manifest.yml'), manifest.replace(title, 'title: Launch Send Check'), { flag: 'wx' })
]);
await build({
  root: frontend, base: './', configFile: false,
  plugins: [{
    name: 'send-check-primary-action',
    enforce: 'pre',
    resolveId(source, importer) {
      if (source === './LaunchCopy.jsx' && importer?.replaceAll('\\', '/').endsWith('/static/frontend/src.jsx')) {
        return resolve(frontend, 'LaunchSendCheckAction.jsx');
      }
    }
  }],
  build: { outDir: resolve(output, 'static/frontend/dist'), emptyOutDir: false }
});
console.log('Prepared Launch Proof staging package at ' + output);
