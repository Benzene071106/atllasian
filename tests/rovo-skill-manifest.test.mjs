import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const manifest = readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const skill = readFileSync(new URL('../skills/launch-claim-checker/SKILL.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

test('rovo skill matches Forge rules and adds no scopes', () => {
  const front = skill.match(/^---\n([\s\S]*?)\n---\n/)[1];
  const field = k => front.match(new RegExp('^' + k + ': (.*)$', 'm'))?.[1];
  assert.equal(field('name'), 'launch-claim-checker');
  assert.ok(field('name').length <= 55 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(field('name')));
  assert.ok(field('description').length >= 50 && field('description').length <= 1024);
  assert.equal(field('allowed-tools'), 'can-i-promise');
  assert.ok(skill.split('\n').length <= 500);
  assert.match(manifest, /dir: skills\/launch-claim-checker/);
  assert.match(manifest, /tools:\n\s+- can-i-promise/);
  assert.match(manifest, /- key: can-i-promise/);
  const tag = manifest.match(/rovo:\n\s+tag: (\S+)/)[1];
  assert.ok(tag.length <= 8);
  const scopes = manifest.split('permissions:')[1].match(/- (\S+)/g).map(s => s.slice(2));
  assert.deepEqual(scopes, ['read:jira-work', 'storage:app', 'read:page:confluence']);
});
