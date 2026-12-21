import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Limits come from the Forge manifest docs (function module: key max 23 chars, ^[a-zA-Z0-9_-]+$;
// rovo:agent name max 30; skill name max 55, <tag>-<name> max 64; manifest.yml max 200 KB;
// app.rovo tag 8, description 100, keywords combined 50). `forge lint` enforces more than this.
const text = readFileSync(fileURLToPath(new URL('../manifest.yml', import.meta.url)), 'utf8').replace(/\r\n/g, '\n');
const index = readFileSync(fileURLToPath(new URL('../src/index.js', import.meta.url)), 'utf8');

// Minimal reader for this manifest's shape: "  type:" blocks of "    - key: x" items with simple scalars.
function modules() {
  const out = {};
  let type;
  const lines = text.split('\n');
  const start = lines.indexOf('modules:');
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line)) break;
    const t = line.match(/^  ([a-zA-Z:]+):\s*$/);
    if (t) { type = t[1]; out[type] = []; continue; }
    const k = line.match(/^    - key: (\S+)\s*$/);
    if (k) { out[type].push({ key: k[1] }); continue; }
    const f = line.match(/^      (name|title|function|handler|resource): (.*)$/);
    if (f && out[type]?.length) out[type].at(-1)[f[1]] = f[2].trim();
  }
  return out;
}
const mods = modules();

test('manifest is small and every module key uses allowed characters and is unique', () => {
  assert.ok(Buffer.byteLength(text) < 200 * 1024);
  const keys = Object.values(mods).flat().map(m => m.key);
  assert.ok(keys.length > 20);
  for (const key of keys) assert.match(key, /^[a-zA-Z0-9_-]+$/, key);
  for (const [type, items] of Object.entries(mods)) {
    assert.equal(new Set(items.map(i => i.key)).size, items.length, 'duplicate key in ' + type);
  }
});

test('function keys are at most 23 characters and every handler is exported by index.js', () => {
  assert.equal(mods.function.length, 9);
  for (const { key, handler } of mods.function) {
    assert.ok(key.length <= 23, `function key "${key}" is ${key.length} characters (max 23)`);
    const name = handler.split('.')[1];
    assert.match(index, new RegExp(`export (const|async function|function) ${name}\\b`), `index.js must export ${name}`);
  }
});

test('actions, agent and skill reference things that exist', () => {
  const functions = new Set(mods.function.map(f => f.key));
  for (const type of ['action', 'trigger', 'scheduledTrigger', 'confluence:contentAction', 'confluence:globalPage', 'jira:issuePanel']) {
    for (const m of mods[type] ?? []) {
      const fn = m.function ?? text.slice(text.indexOf(`key: ${m.key}`)).match(/function: (\S+)/)?.[1];
      assert.ok(functions.has(fn), `${type} ${m.key} points at missing function ${fn}`);
    }
  }
  const actions = new Set(mods.action.map(a => a.key));
  const agent = text.slice(text.indexOf('rovo:agent:'), text.indexOf('  action:'));
  const listed = [...agent.match(/      actions:\n((?:        - \S+\n)+)/)[1].matchAll(/- (\S+)/g)].map(m => m[1]);
  assert.deepEqual([...listed].sort(), [...actions].sort(), 'agent must list every action exactly once');
  assert.ok(mods['rovo:agent'][0].name.length <= 30, 'agent name max 30 characters');
  const skills = new Set(mods['rovo:skill'].map(s => s.key));
  for (const s of agent.match(/      skills:\n((?:        - \S+\n)+)/)[1].matchAll(/- (\S+)/g)) assert.ok(skills.has(s[1]));
  for (const s of skills) {
    assert.ok(s.length <= 55);
    const tag = text.match(/rovo:\n\s+tag: (\S+)/)[1];
    assert.ok(tag.length + 1 + s.length <= 64, 'tag-skill name max 64');
  }
});

test('every action input key is simple and each action has a description', () => {
  const block = text.slice(text.indexOf('  action:'), text.indexOf('  rovo:skill:'));
  for (const m of block.matchAll(/^          (\w+):\n            title:/gm)) assert.match(m[1], /^[a-zA-Z0-9_-]+$/);
  assert.equal([...block.matchAll(/^      description: \S/gm)].length, mods.action.length);
});
