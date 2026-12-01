'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const V = require('../features/vocab-tools.js');

const word = (over = {}) => ({ kind: 'word', text: 'Kaffee', language: 'de', sentence: 'Ich hätte gern einen Kaffee, bitte.', translation: "I'd like a coffee, please.", translationLanguage: 'en', note: '', videoId: 'dQw4w9WgXcQ', time: 3.3, createdAt: 2000, ...over });
const sent = (over = {}) => ({ kind: 'sentence', text: 'Das macht 6,50 Euro.', language: 'de', sentence: '', translation: "That's 6 euros 50.", translationLanguage: 'en', note: 'Preise', videoId: 'dQw4w9WgXcQ', time: 11.6, createdAt: 1000, ...over });

test('ids match the content script (language base + folded word / rounded time)', () => {
  assert.equal(V.wordId('de-AT', 'KAFFEE'), 'w:de:kaffee');
  assert.equal(V.wordId('ar', 'كِتَابٌ'), 'w:ar:كتاب', 'Arabic marks are not part of the id');
  assert.equal(V.sentenceId('en', 'dQw4w9WgXcQ', 12.3456), 's:en:dQw4w9WgXcQ:12346');
  assert.equal(V.baseLanguage('zh-Hans-CN'), 'zh-hans');
});

test('readVocab validates every stored value and sorts newest first', () => {
  const all = {
    'polylingo.settings': { a: 1 },
    'polylingo.vocab.w:de:kaffee': word(),
    'polylingo.vocab.s:de:dQw4w9WgXcQ:11600': sent(),
    'polylingo.vocab.w:xx:bad': { kind: 'word', text: 'x', language: 'not a language' },
    'polylingo.vocab.w:de:evil': { kind: 'word', text: '\u202Eevil\u0007', language: 'de', videoId: '../x' },
    'polylingo.vocab.w:de:null': null,
  };
  const list = V.readVocab(all);
  assert.deepEqual(list.map((e) => e.id), ['w:de:kaffee', 's:de:dQw4w9WgXcQ:11600', 'w:de:evil']);
  const evil = list[2];
  assert.equal(evil.text, 'evil');
  assert.equal(evil.videoId, '');
});

test('makeVocabEntry builds the same record the content script would save', () => {
  const entry = V.makeVocabEntry({ kind: 'word', text: ' Haus ', language: 'de', sentence: 'Das Haus ist groß.', translation: 'The house is big.', translationLanguage: 'en', videoId: '', time: 4 }, 99);
  assert.equal(entry.id, 'w:de:haus');
  assert.equal(entry.createdAt, 99);
  assert.equal(entry.note, '');
  assert.equal(V.makeVocabEntry({ kind: 'word', text: '   ', language: 'de' }, 1), null);
  assert.equal(V.makeVocabEntry({ kind: 'sentence', text: 'Hallo.', language: 'de', videoId: '', time: 1.5 }, 1).id, 's:de::1500');
});

test('makeCloze finds whole words only, ignoring case and Arabic marks', () => {
  assert.equal(V.makeCloze('Ich hätte gern einen Kaffee, bitte.', 'Kaffee', 'de'), 'Ich hätte gern einen {{c1::Kaffee}}, bitte.');
  assert.equal(V.makeCloze('Kaffeepause ist wichtig.', 'Kaffee', 'de'), null, 'a word inside another word is not a match');
  assert.equal(V.makeCloze('Der KAFFEE ist heiß.', 'kaffee', 'de'), 'Der {{c1::KAFFEE}} ist heiß.');
  assert.equal(V.makeCloze('أُحِبُّ القهوةَ كثيرا', 'القهوة', 'ar'), 'أُحِبُّ {{c1::القهوةَ}} كثيرا');
  assert.equal(V.makeCloze("It's the dog's bone", "dog's", 'en'), "It's the {{c1::dog's}} bone");
});

test('toAnkiTsv: header lines, escaping, one tab-separated row per entry, tags', () => {
  const entries = [word({ translation: 'a <b>&</b>\tcoffee', note: 'line1\nline2' }), sent()];
  const basic = V.toAnkiTsv(entries, 'basic', { deck: 'Deutsch: A1' });
  const lines = basic.text.trimEnd().split('\n');
  assert.deepEqual(lines.slice(0, 5), ['#separator:tab', '#html:true', '#notetype:Basic', '#deck:Deutsch  A1', '#tags column:3']);
  assert.equal(lines.length, 7);
  const [front, back, tags] = lines[5].split('\t');
  assert.match(front, /^<b>Kaffee<\/b><br><i>Ich hätte/);
  assert.match(back, /a &lt;b&gt;&amp;&lt;\/b&gt; coffee<br>line1<br>line2/);
  assert.equal(tags, 'polylingo lang_de video_dQw4w9WgXcQ');
  assert.equal(lines[5].split('\t').length, 3, 'tabs inside fields never create extra columns');
  assert.equal(basic.count, 2);
});

test('toAnkiTsv cloze mode keeps only words whose sentence contains them', () => {
  const entries = [word(), word({ text: 'Tee', sentence: 'Ich trinke Kaffee.' }), sent()];
  const cloze = V.toAnkiTsv(entries, 'cloze');
  assert.equal(cloze.count, 1);
  assert.equal(cloze.skipped, 2);
  assert.match(cloze.text, /#notetype:Cloze/);
  assert.match(cloze.text, /\{\{c1::Kaffee\}\}/);
});

test('buildWorksheet blanks the saved word and skips duplicates', () => {
  const entries = [word(), word({ text: 'gern', createdAt: 3000 }), word({ text: 'Kaffee', createdAt: 4000 }), sent()];
  const sheet = V.buildWorksheet(entries, { limit: 10 });
  assert.equal(sheet.items.length, 2);
  assert.equal(sheet.items[0].text, 'Ich hätte gern einen ______, bitte.');
  assert.equal(sheet.items[0].answer, 'Kaffee');
  assert.equal(V.buildWorksheet(entries, { limit: 1 }).items.length, 1);
  assert.equal(V.buildWorksheet(entries, { language: 'fr' }).items.length, 0);
});

test('vocabToCsv quotes fields and starts with a BOM', () => {
  const csv = V.vocabToCsv([word({ text: 'say "hi"', sentence: 'a, b' })]);
  assert.ok(csv.startsWith('\uFEFF"kind"'));
  assert.match(csv, /"say ""hi"""/);
  assert.match(csv, /"a, b"/);
});
