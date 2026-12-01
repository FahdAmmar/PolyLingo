'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const D = require('../features/dictation.js');

const statuses = (r) => r.ops.map((o) => o.status).join(',');

test('exact answers ignore case and punctuation', () => {
  const r = D.scoreDictation('Guten Morgen! Was möchten Sie bestellen?', 'guten morgen was möchten sie bestellen');
  assert.equal(r.exact, true);
  assert.equal(r.accuracy, 1);
  assert.equal(D.suggestDictationGrade(r), 'good');
});

test('missing umlauts count as accent slips, not mistakes', () => {
  const r = D.scoreDictation('Ich hätte gern einen Kaffee', 'Ich haette gern einen Kaffee');
  assert.match(statuses(r), /near|accent/);
  const loose = D.scoreDictation('Ich hätte gern einen Kaffee', 'Ich hatte gern einen Kaffee');
  assert.equal(statuses(loose), 'ok,accent,ok,ok,ok');
  assert.ok(loose.accuracy > 0.95 && loose.accuracy < 1);
});

test('one missing word does not shift the rest', () => {
  const r = D.scoreDictation('Ja ein Stück Apfelkuchen', 'Ja Stück Apfelkuchen');
  assert.equal(statuses(r), 'ok,miss,ok,ok');
  assert.equal(r.expectedCount, 4);
});

test('an extra word and a wrong word are told apart', () => {
  assert.equal(statuses(D.scoreDictation('Das macht sechs Euro', 'Das macht sehr sechs Euro')), 'ok,ok,extra,ok,ok');
  assert.equal(statuses(D.scoreDictation('Ich trinke Kaffee', 'Ich trinke Wasser')), 'ok,ok,wrong');
});

test('spelling slips are "near"; short words must match exactly', () => {
  assert.equal(statuses(D.scoreDictation('Apfelkuchen', 'Apfelkuchn')), 'near');
  assert.equal(statuses(D.scoreDictation('Kaffee', 'Kafee')), 'near');
  assert.equal(statuses(D.scoreDictation('Haus', 'Maus')), 'wrong');
  assert.equal(statuses(D.scoreDictation('Tisch', 'Tasch')), 'near');
});

test('Arabic: diacritics and alef variants are forgiven', () => {
  const r = D.scoreDictation('أُحِبُّ القهوة', 'احب القهوه');
  assert.equal(statuses(r), 'accent,accent');
  assert.ok(r.accuracy >= 0.85, `accuracy ${r.accuracy}`);
});

test('empty and hostile input stay safe', () => {
  assert.equal(D.scoreDictation('', 'abc').accuracy, 0);
  assert.equal(D.scoreDictation('abc', '').accuracy, 0);
  const long = 'wort '.repeat(500);
  const r = D.scoreDictation(long, long);
  assert.equal(r.expectedCount, 120, 'tokens are capped so the table stays small');
  assert.equal(D.suggestDictationGrade({ exact: false, accuracy: 0.85 }), 'hard');
  assert.equal(D.suggestDictationGrade({ exact: false, accuracy: 0.3 }), 'again');
});

test('editDistance exits early above the limit', () => {
  assert.equal(D.editDistance('kitten', 'sitting', 5), 3);
  assert.equal(D.editDistance('abcdef', 'uvwxyz', 1), 2);
});
