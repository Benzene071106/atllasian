import { cp, mkdir, readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { build } from 'vite';
import { tourBuild } from './launch-tour-build.mjs';

const [base, destination] = process.argv.slice(2);
if (!base || !destination) throw Error('Supply the Rovo staging package and a new destination.');
const manifest = await readFile(join(base, 'manifest.yml'), 'utf8');
if (!manifest.includes('app/810ccb98-876e-4551-b2cd-7e76c7135e6b') ||
    !manifest.includes('handler: index.rovoLaunchCopy')) throw Error('Expected the Launch Proof Rovo package.');
const folder = resolve(destination);
await mkdir(folder);
for (const file of ['src', 'manifest.yml', 'package.json']) {
  await cp(join(base, file), join(folder, file), { recursive: true, force: false, errorOnExist: true });
}
for (const name of ['workflow.mjs', 'claim-service.mjs', 'fallback-email.mjs']) {
  await cp(new URL('../src/' + name, import.meta.url), join(folder, 'src', name));
}
const release = await build({ ...tourBuild, build: { outDir: join(folder, 'static/frontend/dist'), emptyOutDir: false } });
const code = release.output.map(item => item.code || '').join('');
for (const label of ['Exact fallback email (optional)', 'All checked fields match the reviewer-approved fallback email.']) {
  if (!code.includes(label)) throw Error('Missing email approval interface: ' + label);
}
