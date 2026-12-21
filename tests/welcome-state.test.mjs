import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WELCOME_KEY, guideHidden, setGuideHidden } from '../static/frontend/welcome-state.mjs';

const memory = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k), m }; };

test('skipping the guide is remembered in the browser and can be undone', () => {
  const s = memory();
  assert.equal(guideHidden(s), false);
  assert.equal(setGuideHidden(s, true), true);
  assert.equal(s.m.get(WELCOME_KEY), '1');
  assert.equal(guideHidden(s), true);
  setGuideHidden(s, false);
  assert.equal(guideHidden(s), false);
});

test('blocked or missing localStorage just shows the guide again and never throws', () => {
  const blocked = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() { throw new Error('denied'); } };
  assert.equal(guideHidden(blocked), false);
  assert.equal(setGuideHidden(blocked, true), false);
  assert.equal(guideHidden(undefined), false);
  assert.equal(setGuideHidden(undefined, true), false);
});

test('the guide uses only browser storage: no Forge calls, no resolver, no network', () => {
  for (const f of ['Welcome.jsx', 'welcome-state.mjs']) {
    const text = readFileSync(new URL('../static/frontend/' + f, import.meta.url), 'utf8');
    assert.doesNotMatch(text, /@forge\/bridge|invoke\(|fetch\(|requestJira|kvs/, f);
  }
  const ui = readFileSync(new URL('../static/frontend/Welcome.jsx', import.meta.url), 'utf8');
  assert.match(ui, />Skip guide</);
  assert.match(ui, />Show guide again</);
});
