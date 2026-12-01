'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../features/subtitle-parse.js');

const SRT = '\uFEFF1\r\n00:00:01,000 --> 00:00:03,500\r\n<i>Guten</i> Morgen!\r\nWas möchten Sie?\r\n\r\n2\r\n00:00:04,000 --> 00:00:05,000 X1:0\r\n{\\an8}Ein Kaffee &amp; Kuchen\r\n\r\n3\r\n01:02:03,5 --> 01:02:06,000\r\nSpäter\r\n';

test('parses SRT: BOM, CRLF, markup, entities, hours', () => {
  const { format, cues } = P.parseSubtitles(SRT);
  assert.equal(format, 'srt');
  assert.equal(cues.length, 3);
  assert.deepEqual(cues[0], { id: 0, startTime: 1, endTime: 3.5, text: 'Guten Morgen!\nWas möchten Sie?' });
  assert.equal(cues[1].text, 'Ein Kaffee & Kuchen');
  assert.equal(cues[2].startTime, 3723.5);
});

test('parses WebVTT: header, notes, ids, short times, settings, voice tags', () => {
  const vtt = 'WEBVTT - demo\n\nNOTE a comment\nwith two lines\n\nSTYLE\n::cue { color: red }\n\nintro\n00:01.500 --> 00:03.000 align:start position:10%\n<v Anna>Hello <c.yellow>world</c>\n\n00:04.000 --> 00:05.250\nSecond\n';
  const { format, cues } = P.parseSubtitles(vtt);
  assert.equal(format, 'vtt');
  assert.deepEqual(cues.map((c) => [c.startTime, c.endTime, c.text]), [[1.5, 3, 'Hello world'], [4, 5.25, 'Second']]);
});

test('repairs overlapping and missing ends, sorts, and numbers cues', () => {
  const cues = P.normalizeSubtitleCues([
    { startTime: 5, endTime: 9, text: 'b' },
    { startTime: 1, endTime: 6, text: 'a' },
    { startTime: 10, endTime: NaN, text: 'c' },
    { startTime: -1, endTime: 2, text: 'neg' },
    { startTime: 12, endTime: 13, text: '' },
  ]);
  assert.deepEqual(cues.map((c) => [c.id, c.startTime, c.endTime, c.text]), [[0, 1, 5, 'a'], [1, 5, 9, 'b'], [2, 10, 13, 'c']]);
});

test('rejects files without subtitles or that are too large, never loops on garbage', () => {
  assert.throws(() => P.parseSubtitles('hello world'), P.SubtitleFileError);
  assert.throws(() => P.parseSubtitles('x'.repeat(8_000_001)), P.SubtitleFileError);
  assert.throws(() => P.parseSubtitles(42), P.SubtitleFileError);
  assert.equal(P.parseSubtitles('1\n00:00:01,000 --> 00:00:02,000\n\u0007\u200Bok\n').cues[0].text, 'ok');
});

test('caps the number of cues', () => {
  let big = '';
  for (let i = 0; i < 20_050; i++) big += `${i}\n00:00:${String(i % 60).padStart(2, '0')},000 --> 00:00:${String(i % 60).padStart(2, '0')},500\nx${i}\n\n`;
  const { cues, truncated } = P.parseSubtitles(big);
  assert.ok(truncated);
  assert.ok(cues.length <= 20_000);
});

test('decodeSubtitleBytes: UTF-8, UTF-16 BOM, Windows-1252 fallback and an explicit Windows-1256', () => {
  const enc = new TextEncoder();
  assert.equal(P.decodeSubtitleBytes(enc.encode('Grüße').buffer), 'Grüße');
  assert.equal(P.decodeSubtitleBytes(Uint8Array.from([0xff, 0xfe, 0x41, 0x00, 0x42, 0x00]).buffer), 'AB');
  assert.equal(P.decodeSubtitleBytes(Uint8Array.from([0x47, 0x72, 0xfc, 0xdf, 0x65]).buffer), 'Grüße');
  assert.equal(P.decodeSubtitleBytes(Uint8Array.from([0xc7, 0xe1, 0xda, 0xd1, 0xc8, 0xed, 0xc9]).buffer, 'windows-1256'), 'العربية');
});
