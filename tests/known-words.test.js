'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const K = require('../features/known-words.js');
const V = require('../features/vocab-tools.js');

/** A storage area with the parts of chrome.storage.local the module uses. */
function area(data, { keys = true } = {}) {
  const listeners = [];
  const calls = [];
  const a = {
    data,
    calls,
    async get(k) {
      calls.push(k);
      if (k === null) return { ...data };
      return Object.fromEntries((Array.isArray(k) ? k : [k]).filter((x) => x in data).map((x) => [x, data[x]]));
    },
    async set(obj) { for (const [k, v] of Object.entries(obj)) { const old = data[k]; data[k] = v; for (const f of listeners) f({ [k]: { oldValue: old, newValue: v } }, 'local'); } },
    onChanged: { addListener: (f) => listeners.push(f), removeListener: (f) => listeners.splice(listeners.indexOf(f), 1) },
    fire(changes, name = 'local') { for (const f of listeners) f(changes, name); },
  };
  if (keys) a.getKeys = async () => Object.keys(data);
  return a;
}
const el = () => { const attrs = {}; return { attrs, setAttribute: (k, v) => { attrs[k] = v; }, removeAttribute: (k) => { delete attrs[k]; } }; };
const wait = (ms = 60) => new Promise((r) => setTimeout(r, ms));

const seed = () => ({
  'polylingo.vocab.w:de:kaffee': { kind: 'word' },
  'polylingo.vocab.s:de:abcdefghijk:100': { kind: 'sentence' },
  'polylingo.srs': { v: 1, cards: {
    'w:de:brot': { phase: 'review', interval: 30 }, 'w:de:milch': { phase: 'review', interval: 5 },
    'w:de:tee#dictation': { phase: 'review', interval: 99 }, 's:de:abcdefghijk:100': { phase: 'review', interval: 99 } } },
  'polylingo.known': { 'w:de:haus': 5, 'not an id': 1 },
  'polylingo.tc.index': { big: 'x' },
});
const make = (data, options = {}) => { const s = area(data, options); return { s, k: K.createKnownWords({ storage: s, onChanged: s.onChanged, enabled: () => true }) }; };

test('the word id is the one the word card writes (vocab-tools)', () => {
  for (const [language, text] of [['de', 'Kaffee'], ['de-AT', ' STRASSE '], ['ar', 'كِتَابٌ'], ['ar', 'كتاب'], ['tr', 'İstanbul'], ['en', 'Don’t'], ['zh-Hans', '你好'], ['fr', 'Été'], ['de', 'ß']]) {
    assert.equal(K.knownWordId(language, text), V.wordId(language, text), `${language} ${text}`);
  }
});

test('status: saved word = learning, mature card or manual mark = known, the rest = new', async () => {
  const { k } = make(seed());
  assert.equal(k.status('de', 'Kaffee'), 'new', 'nothing is known before the storage has been read');
  await k.ensure();
  assert.equal(k.status('de', 'Kaffee'), 'learning');
  assert.equal(k.status('de', 'KAFFEE'), 'learning', 'case does not matter');
  assert.equal(k.status('de', 'Brot'), 'known', 'mature card (30 days)');
  assert.equal(k.status('de', 'Milch'), 'new', 'a young card is not known, and a card without a saved entry is not "learning"');
  assert.equal(k.status('de', 'Haus'), 'known', 'marked by hand');
  assert.equal(k.status('de', 'Tee'), 'new', 'a dictation card does not count');
  assert.equal(k.status('en', 'Kaffee'), 'new', 'the language is part of the id');
});

test('only the keys it needs are read where getKeys exists; older browsers read everything once', async () => {
  const modern = make(seed());
  await modern.k.ensure();
  assert.ok(!modern.s.calls.includes(null));
  assert.ok(Array.isArray(modern.s.calls[0]) && !modern.s.calls[0].includes('polylingo.tc.index'));
  const old = make(seed(), { keys: false });
  await old.k.ensure();
  assert.deepEqual(old.s.calls, [null]);
  assert.equal(old.k.status('de', 'Brot'), 'known');
});

test('paint sets data-k only while the setting is on and the storage is read', async () => {
  let on = true;
  const s = area(seed());
  const k = K.createKnownWords({ storage: s, onChanged: s.onChanged, enabled: () => on });
  const w = el();
  k.paint(w, 'de', 'Kaffee');
  assert.deepEqual(w.attrs, {}, 'not read yet');
  await k.ensure();
  k.paint(w, 'de', 'Kaffee');
  assert.equal(w.attrs['data-k'], 'learning');
  on = false;
  k.paint(w, 'de', 'Kaffee');
  assert.deepEqual(w.attrs, {}, 'off: the mark is removed');
});

test('changes in storage update the sets and notify once', async () => {
  const { s, k } = make(seed());
  await k.ensure();
  await wait();
  let calls = 0;
  k.subscribe(() => calls++);
  s.fire({ 'polylingo.vocab.w:de:apfel': { oldValue: undefined, newValue: { kind: 'word' } }, 'polylingo.vocab.w:de:kaffee': { oldValue: {}, newValue: undefined } });
  s.fire({ 'polylingo.srs': { newValue: { cards: { 'w:de:milch': { phase: 'review', interval: 40 } } } } });
  s.fire({ 'polylingo.known': { newValue: {} } });
  s.fire({ 'polylingo.vocab.w:de:birne': { newValue: {} } }, 'sync');
  await wait();
  assert.equal(calls, 1, 'one notification for a burst');
  assert.equal(k.status('de', 'Apfel'), 'learning');
  assert.equal(k.status('de', 'Kaffee'), 'new');
  assert.equal(k.status('de', 'Milch'), 'known');
  assert.equal(k.status('de', 'Brot'), 'new', 'the schedule was replaced');
  assert.equal(k.status('de', 'Haus'), 'new', 'the mark was removed');
  assert.equal(k.status('de', 'Birne'), 'new', 'other storage areas are ignored');
});

test('setKnown keeps the marks another tab made, can be undone, and rejects what is not a word', async () => {
  const { s, k } = make({ 'polylingo.known': { 'w:de:haus': 1 } });
  assert.equal(await k.isMarkedKnown('de', 'Haus'), true);
  s.data['polylingo.known'] = { 'w:de:haus': 1, 'w:de:baum': 2 };
  assert.equal(await k.setKnown('de', 'Kaffee', true), true);
  assert.deepEqual(Object.keys(s.data['polylingo.known']).sort(), ['w:de:baum', 'w:de:haus', 'w:de:kaffee']);
  assert.equal(k.status('de', 'Kaffee'), 'known');
  await k.setKnown('de', 'Kaffee', false);
  assert.ok(!('w:de:kaffee' in s.data['polylingo.known']));
  assert.ok('w:de:baum' in s.data['polylingo.known']);
  assert.equal(await k.setKnown('de', '', true), false);
});

test('sanitizeKnown and matureWordIds drop everything that is not valid', () => {
  assert.deepEqual(K.sanitizeKnown({ 'w:de:a': 7, 'w:de:b': 'x', 'bad': 1, 's:de:abcdefghijk:1': 3 }), { 'w:de:a': 7, 'w:de:b': 0 });
  assert.deepEqual(K.sanitizeKnown([1, 2]), {});
  assert.deepEqual(K.sanitizeKnown('x'), {});
  assert.deepEqual([...K.matureWordIds({ cards: { 'w:de:a': { phase: 'review', interval: 21 }, 'w:de:b': { phase: 'review', interval: 20 }, 'w:de:c': { phase: 'learn', interval: 90 }, 'w:de:d': null } })], ['w:de:a']);
  assert.deepEqual([...K.matureWordIds(null)], []);
});

test('a storage failure does not break the module', async () => {
  const original = console.error;
  console.error = () => {};
  try {
    const k = K.createKnownWords({ storage: { async get() { throw new Error('boom'); } }, enabled: () => true });
    await k.ensure();
    assert.equal(k.status('de', 'x'), 'new');
  } finally {
    console.error = original;
  }
});
