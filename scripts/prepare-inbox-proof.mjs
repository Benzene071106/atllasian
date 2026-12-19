import { cp, mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { inboxBuild } from './inbox-build.mjs';
import { build } from 'vite';

// Install the isolated browser parsers with npm ci --prefix static/frontend/inbox.
const [prior, destination] = process.argv.slice(2);
if (!prior || !destination) throw Error('Expected a hardened Forge package and a new output directory.');
const manifest = await readFile(resolve(prior, 'manifest.yml'), 'utf8');
if (!manifest.includes('id: ari:cloud:ecosystem::app/810ccb98-876e-4551-b2cd-7e76c7135e6b') ||
    !manifest.includes('title: Launch Send Check')) throw Error('Expected the existing Launch Send Check package.');


const output = resolve(destination);
await mkdir(output);
for (const name of ['manifest.yml', 'package.json', 'src']) {
  await cp(resolve(prior, name), resolve(output, name), { recursive: true, force: false, errorOnExist: true });
}
await build({
  ...inboxBuild,
  build: { outDir: resolve(output, 'static/frontend/dist'), emptyOutDir: false }
});
