'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { analyzeVideo } = require('../features/video-preview.js');
const { knownWordId } = require('../features/known-words.js');

const segment = (text) => text.split(/(\s+|[.,!?])/).filter((x) => x !== '').map((x) => ({ text: x, word: /\p{L}/u.test(x) }));
const rows = [
  { start: 1, primary: 'Der Kaffee ist heiß, der Kaffee ist gut.', secondary: 'The coffee is hot, the coffee is good.' },
  { start: 5, primary: 'Ich liebe Brot und Käse!', secondary: 'I love bread and cheese!' },
  { start: 9, primary: '', secondary: 'only a translation' },
  { start: 12, primary: 'Käse, Käse, Käse.', secondary: 'Cheese.' },
];
const run = (status, extra = {}) => analyzeVideo({ rows, language: 'de', segment, idOf: knownWordId, status, ...extra });

test('counts every word and splits them by status', () => {
  const status = (_l, text) => (text.toLowerCase() === 'brot' ? 'learning' : ['der', 'ist', 'ich', 'und'].includes(text.toLowerCase()) ? 'known' : 'new');
  const r = run(status);
  assert.equal(r.tokens, 16);
  assert.equal(r.unique, 10);
  assert.deepEqual(r.tokensBy, { new: 9, learning: 1, known: 6 });
  assert.deepEqual(r.uniqueBy, { new: 5, learning: 1, known: 4 });
  assert.equal(r.rows, 4);
  assert.ok(Math.abs(r.share.new - 9 / 16) < 1e-12);
  assert.ok(Math.abs(r.share.new + r.share.learning + r.share.known - 1) < 1e-12);
});

test('suggestions: new words only, most frequent first, short words left out, ties by first appearance', () => {
  const r = run(() => 'new');
  assert.deepEqual(r.words.map((w) => [w.text, w.count]), [['Käse', 4], ['Kaffee', 2], ['heiß', 1], ['liebe', 1], ['Brot', 1]]);
});

test('each suggestion carries the first sentence it appears in, its translation and time', () => {
  const kaese = run(() => 'new').words.find((w) => w.text === 'Käse');
  assert.equal(kaese.sentence, 'Ich liebe Brot und Käse!');
  assert.equal(kaese.translation, 'I love bread and cheese!');
  assert.equal(kaese.time, 5);
  assert.equal(kaese.id, 'w:de:käse');
});

test('words that are learning or known are never suggested; the limit applies', () => {
  assert.deepEqual(run(() => 'known').words, []);
  assert.deepEqual(run(() => 'learning').words, []);
  assert.equal(run(() => 'new', { limit: 2 }).words.length, 2);
  assert.equal(run(() => 'new', { limit: 0 }).words.length, 0);
});

test('case does not split a word; scripts without spaces keep their short words', () => {
  const r = analyzeVideo({ rows: [{ start: 0, primary: 'KAFFEE kaffee Kaffee', secondary: '' }], language: 'de', segment, idOf: knownWordId, status: () => 'new' });
  assert.equal(r.unique, 1);
  assert.equal(r.words[0].count, 3);
  const cjk = analyzeVideo({ rows: [{ start: 0, primary: '你好', secondary: '' }], language: 'zh', segment: (t) => [{ text: t, word: true }], idOf: knownWordId, status: () => 'new' });
  assert.deepEqual(cjk.words.map((w) => w.text), ['你好']);
});

test('empty and broken input gives an empty result, never an error', () => {
  for (const input of [[], null, undefined, [{ start: 0 }], [{ start: 0, primary: 5 }]]) {
    const r = analyzeVideo({ rows: input, language: 'de', segment, idOf: knownWordId, status: () => 'new' });
    assert.equal(r.tokens, 0);
    assert.deepEqual(r.words, []);
    assert.deepEqual(r.share, { new: 0, learning: 0, known: 0 });
  }
});
