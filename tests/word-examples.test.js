'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { findExamples, loadExamples, exampleUrl } = require('../features/word-examples.js');
const { knownWordId } = require('../features/known-words.js');

const segment = (text) => text.split(/(\s+|[.,!?])/).filter((x) => x !== '').map((x) => ({ text: x, word: /\p{L}/u.test(x) }));
const base = { language: 'de', word: 'Kaffee', segment, idOf: knownWordId };
const VID1 = 'aaaaaaaaaaa';
const VID2 = 'bbbbbbbbbbb';
const VID3 = 'ccccccccccc';

const saved = [
  { kind: 'word', text: 'Kaffee', language: 'de', sentence: 'Ich trinke Kaffee am Morgen.', videoId: VID1, time: 12.7 },
  { kind: 'word', text: 'Brot', language: 'de', sentence: 'Brot und Kaffee schmecken gut.', videoId: VID1, time: 40 },
  { kind: 'sentence', text: 'Der Kaffee ist heiß.', translation: 'The coffee is hot.', language: 'de', videoId: VID2, time: 3 },
  { kind: 'word', text: 'Kaffee', language: 'en', sentence: 'Kaffee in English settings.', videoId: VID3, time: 1 },
  { kind: 'word', text: 'Kaffeemaschine', language: 'de', sentence: 'Die Kaffeemaschine ist kaputt.', videoId: VID3, time: 9 },
  null, 'junk', { kind: 'word', language: 'de', sentence: 5 },
];
const tracks = [
  { videoId: VID3, key: 'de|asr|', rows: [[1, 3, 'Noch ein KAFFEE bitte'], [5, 7, 'danke schön'], [9, 11, 'Kaffeepause']] },
  { videoId: VID3, key: 'de|standard|en', rows: [[1, 3, 'Another Kaffee please']] },
  { videoId: VID3, key: 'fr|standard|', rows: [[1, 3, 'Un Kaffee svp']] },
];

test('finds whole words in saved sentences and cached subtitles, case-insensitively, never inside another word', () => {
  const out = findExamples({ ...base, saved, tracks, limit: 10 });
  assert.deepEqual(out.map((e) => e.text), ['Ich trinke Kaffee am Morgen.', 'Der Kaffee ist heiß.', 'Noch ein KAFFEE bitte', 'Brot und Kaffee schmecken gut.']);
  assert.deepEqual(out.map((e) => e.source), ['saved', 'saved', 'cache', 'saved']);
});

test('a translated track, another language and other languages’ saved items are ignored', () => {
  const out = findExamples({ ...base, saved, tracks, limit: 10 });
  assert.ok(!out.some((e) => /English settings|Another|Un Kaffee/.test(e.text)));
});

test('different videos come first, so the list is not four lines of one scene', () => {
  const out = findExamples({ ...base, saved, tracks, limit: 3 });
  assert.deepEqual(out.map((e) => e.videoId), [VID1, VID2, VID3]);
});

test('the line on screen is skipped, duplicates are merged, and the limit applies', () => {
  const skipped = findExamples({ ...base, saved, tracks, limit: 10, skipText: 'ich  trinke KAFFEE am morgen.' });
  assert.ok(!skipped.some((e) => e.text.startsWith('Ich trinke')));
  const twice = findExamples({ ...base, saved: [...saved, saved[0]], tracks, limit: 10 });
  assert.equal(twice.filter((e) => e.text.startsWith('Ich trinke')).length, 1);
  assert.equal(findExamples({ ...base, saved, tracks, limit: 0 }).length, 0);
});

test('each example has the second to jump to, the translation when there is one, and a clean link', () => {
  const out = findExamples({ ...base, saved, tracks, limit: 10 });
  assert.equal(out[0].time, 12);
  assert.equal(exampleUrl(out[0]), `https://www.youtube.com/watch?v=${VID1}&t=12s`);
  assert.equal(out[1].translation, 'The coffee is hot.');
  assert.equal(exampleUrl({ videoId: 'bad id!', time: 3 }), null);
  assert.equal(exampleUrl({ videoId: '', time: 3 }), null);
});

test('loadExamples reads only the saved-item and subtitle keys, and survives odd records', async () => {
  const data = {
    'polylingo.vocab.w:de:kaffee': saved[0],
    'polylingo.tc.v.cccccccccc': { t: 1, tracks: { 'de|asr|': tracks[0].rows } },
    'polylingo.tc.v.dddddddddd': 'broken',
    'polylingo.settings': { big: 'x' },
  };
  const calls = [];
  const storage = { getKeys: async () => Object.keys(data), get: async (k) => { calls.push(k); return Object.fromEntries(k.map((x) => [x, data[x]])); } };
  const out = await loadExamples({ ...base, storage });
  assert.deepEqual(calls[0].sort(), ['polylingo.tc.v.cccccccccc', 'polylingo.tc.v.dddddddddd', 'polylingo.vocab.w:de:kaffee']);
  assert.deepEqual(out.map((e) => e.source), ['saved', 'cache']);
  const old = await loadExamples({ ...base, storage: { get: async () => ({ ...data }) } });
  assert.equal(old.length, 2);
  assert.deepEqual(await loadExamples({ ...base, storage: { get: async () => ({}) } }), []);
});

test('Arabic words match whatever marks the spelling carries', () => {
  const ar = (sentence) => [{ kind: 'word', language: 'ar', text: 'كتاب', sentence, videoId: VID1, time: 2 }];
  for (const sentence of ['هذا كِتَابٌ جميل', 'هذا كتاب جميل', 'هذا كتـاب جميل']) {
    assert.equal(findExamples({ language: 'ar', word: 'كتاب', segment, idOf: knownWordId, saved: ar(sentence) }).length, 1, sentence);
  }
  assert.equal(findExamples({ language: 'ar', word: 'كتاب', segment, idOf: knownWordId, saved: ar('هذه كتب كثيرة') }).length, 0);
});
