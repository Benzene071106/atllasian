import { readFile, writeFile } from 'node:fs/promises';
import { rehearseRelease } from '../src/release-rehearsal.mjs';

const output = process.argv[2];
if (!output) throw Error('Usage: node scripts/build-copy-recall.mjs <new-output.html>');

const [template, engine, ...samples] = await Promise.all([
  readFile(new URL('../static/copy-recall.html', import.meta.url), 'utf8'),
  readFile(new URL('../src/launch-copy-recall.mjs', import.meta.url), 'utf8'),
  ...['pdf-slips', 'ready', 'both-slip', 'pdf-unavailable'].map(rehearseRelease)
]);
const serialized = JSON.stringify(samples).replaceAll('<', '\\u003c');
const page = template.replace('/* RECALL_ENGINE */', () => engine)
  .replace('/* RELEASE_SAMPLES */ []', () => serialized);
await writeFile(output, page, { flag: 'wx' });
console.log('Built ' + output);
