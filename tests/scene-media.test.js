'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../features/scene-media.js');
const V = require('../features/vocab-tools.js');
const { createZip } = require('../features/zip-writer.js');

const b64 = (bytes) => Buffer.from(bytes).toString('base64');
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);
const AUDIO = Uint8Array.from([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4, 5]);
const image = `data:image/jpeg;base64,${b64(JPEG)}`;
const audio = `data:audio/webm;codecs=opus;base64,${b64(AUDIO)}`;

const word = (text, extra = {}) => V.makeVocabEntry({ kind: 'word', text, language: 'de', sentence: `Ich mag ${text}.`, translation: 'x', translationLanguage: 'en', videoId: 'dQw4w9WgXcQ', time: 3, ...extra }, 1000);

test('sanitizeMedia keeps a JPEG picture and a known audio type, and nothing else', () => {
  assert.deepEqual(M.sanitizeMedia({ image, audio, t: 5 }), { image, audio });
  assert.deepEqual(M.sanitizeMedia({ image }), { image, audio: '' });
  assert.deepEqual(M.sanitizeMedia({ audio: 'data:audio/ogg;codecs=opus;base64,AAAA' }), { image: '', audio: 'data:audio/ogg;codecs=opus;base64,AAAA' });
  for (const bad of [null, undefined, 'x', [], {}, { image: 'data:image/svg+xml;base64,AAAA' }, { image: 'javascript:alert(1)' }, { image: 'data:image/jpeg;base64,<script>' }, { audio: 'data:video/mp4;base64,AAAA' }, { image: 5, audio: {} }]) {
    assert.equal(M.sanitizeMedia(bad), null, JSON.stringify(bad));
  }
  assert.equal(M.sanitizeMedia({ image: `data:image/jpeg;base64,${'A'.repeat(150_000)}` }), null, 'too large');
  assert.deepEqual(M.sanitizeMedia({ image, audio: 'junk' }), { image, audio: '' });
});

test('decodeDataUrl returns the bytes and the mime type', () => {
  assert.deepEqual([...M.decodeDataUrl(image).bytes], [...JPEG]);
  assert.equal(M.decodeDataUrl(audio).mime, 'audio/webm');
});

test('the Anki package has notes for every item, media for the ones that have them, and safe ASCII names', () => {
  const haus = word('Haus');
  const baum = word('Baum');
  const satz = V.makeVocabEntry({ kind: 'sentence', text: 'Das ist ein Haus.', language: 'de', translation: 'That is a house.', translationLanguage: 'en', videoId: 'dQw4w9WgXcQ', time: 9 }, 2000);
  const out = M.buildAnkiPackage(V, { entries: [haus, baum, satz], media: { [haus.id]: { image, audio }, [satz.id]: { audio } }, deck: 'Deutsch' });
  assert.equal(out.notes, 3);
  assert.equal(out.withMedia, 2);
  assert.equal(out.mediaFiles, 3);
  const names = out.files.map((f) => f.name);
  assert.deepEqual(names.filter((n) => !n.startsWith('media/')), ['README.txt', 'basic.txt', 'cloze.txt']);
  for (const name of names.filter((n) => n.startsWith('media/'))) assert.match(name, /^media\/polylingo-[0-9a-f]{8}\.(jpg|webm)$/);
  const text = new TextDecoder().decode(out.files.find((f) => f.name === 'basic.txt').data);
  const stem = M.mediaStem(haus.id);
  assert.ok(text.includes(`<img src="${stem}.jpg">`));
  assert.ok(text.includes(`[sound:${stem}.webm]`));
  assert.ok(text.includes(`[sound:${M.mediaStem(satz.id)}.webm]`));
  assert.ok(!text.includes(M.mediaStem(baum.id)), 'an item without media gets none');
  assert.ok(text.includes('#deck:Deutsch'));
  const jpg = out.files.find((f) => f.name === `media/${stem}.jpg`);
  assert.deepEqual([...jpg.data], [...JPEG]);
});

test('media of a saved item the learner removed, and damaged media, never reach the package', () => {
  const haus = word('Haus');
  const out = M.buildAnkiPackage(V, { entries: [haus], media: { 'w:de:ghost': { image }, [haus.id]: { image: 'javascript:alert(1)' } } });
  assert.equal(out.withMedia, 0);
  assert.equal(out.mediaFiles, 0);
  assert.ok(!out.files.some((f) => f.name.startsWith('media/')));
});

test('without cloze candidates there is no cloze file, and the package turns into a valid zip', () => {
  const kaffee = word('Kaffee', { sentence: '' });
  const out = M.buildAnkiPackage(V, { entries: [kaffee], media: { [kaffee.id]: { image } } });
  assert.ok(!out.files.some((f) => f.name === 'cloze.txt'));
  const zip = createZip(out.files);
  assert.equal(zip[0], 0x50);
  assert.equal(zip[1], 0x4b);
});

test('toAnkiTsv: the picture and the sound go on the back, after the translation', () => {
  const haus = word('Haus');
  const { text } = V.toAnkiTsv([haus], 'basic', { media: { [haus.id]: { image: 'a.jpg', audio: 'a.webm' } } });
  const row = text.trim().split('\n').at(-1).split('\t');
  assert.equal(row[1], 'x<br><img src="a.jpg"><br>[sound:a.webm]');
  assert.ok(!row[0].includes('a.jpg'));
  assert.equal(V.toAnkiTsv([haus], 'basic').text.trim().split('\n').at(-1).split('\t')[1], 'x', 'unchanged without media');
});

test('file name stems are stable, short and different for different ids', () => {
  assert.equal(M.mediaStem('w:de:haus'), M.mediaStem('w:de:haus'));
  assert.notEqual(M.mediaStem('w:de:haus'), M.mediaStem('w:de:baum'));
  assert.match(M.mediaStem('w:ar:كتاب'), /^polylingo-[0-9a-f]{8}$/);
});
