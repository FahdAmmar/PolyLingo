'use strict';
/**
 * SRT export tests — the pure builder (no DOM) and the export panel's subtitle-file group (jsdom).
 * Run with:  node --test tests/export-srt.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const { buildTimeline } = require('../features/scene-timeline.js');
const { parseSubtitles } = require('../features/subtitle-parse.js');
const { EXPORT_FORMATS } = require('../features/export-doc.js');
const { formatSrtTime, buildSrt, buildSrtFileName } = require('../features/export-srt.js');
const { exportControlMessages, exportText } = require('../features/export-controls.js');

const BOM = '\uFEFF';
const cue = (id, startTime, endTime, text) => ({ id, startTime, endTime, text });
/** The file as a reader sees it: no BOM, one line break style. */
const lines = (srt) => srt.text.replace(BOM, '').split('\r\n');

// ---- time ------------------------------------------------------------------------

test('formatSrtTime: hours, minutes, seconds and milliseconds, comma before the milliseconds', () => {
  assert.equal(formatSrtTime(0), '00:00:00,000');
  assert.equal(formatSrtTime(83.5), '00:01:23,500');
  assert.equal(formatSrtTime(3725.042), '01:02:05,042');
  assert.equal(formatSrtTime(360000), '100:00:00,000');
});

test('formatSrtTime: rounds to the millisecond first, so there is no 60 seconds or 1000 milliseconds', () => {
  assert.equal(formatSrtTime(59.9996), '00:01:00,000');
  assert.equal(formatSrtTime(1.0004), '00:00:01,000');
  assert.equal(formatSrtTime(1.0005), '00:00:01,001');
});

test('formatSrtTime: negative and non-finite values become zero', () => {
  for (const bad of [-5, NaN, Infinity, undefined, null, 'x']) assert.equal(formatSrtTime(bad), '00:00:00,000', String(bad));
});

// ---- one language ------------------------------------------------------------------

test('one language: the track’s own cues with their own end times, numbered from 1', () => {
  const srt = buildSrt({ mode: 'primary', primary: { cues: [cue(0, 1, 2.5, 'Eins'), cue(1, 3, 4, 'Zwei')] } });
  assert.equal(srt.count, 2);
  assert.deepEqual(lines(srt), ['1', '00:00:01,000 --> 00:00:02,500', 'Eins', '', '2', '00:00:03,000 --> 00:00:04,000', 'Zwei', '']);
});

test('one language: the file is UTF-8 with a BOM and uses CRLF; Arabic is kept exactly', () => {
  const srt = buildSrt({ mode: 'secondary', secondary: { cues: [cue(0, 0, 2, 'كيف حالك؟')] } });
  assert.ok(srt.text.startsWith(BOM));
  assert.ok(srt.text.includes('\r\n') && !/[^\r]\n/.test(srt.text), 'every line break is CRLF');
  assert.ok(srt.text.includes('كيف حالك؟'));
  const bytes = Buffer.from(srt.text, 'utf8');
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'the bytes start with the UTF-8 mark');
});

test('one language: the author’s line breaks inside a cue are kept, blank lines are dropped', () => {
  const srt = buildSrt({ mode: 'primary', primary: { cues: [cue(0, 0, 2, 'Erste Zeile\n\n   \nZweite   Zeile\r\nDritte')] } });
  assert.deepEqual(lines(srt).slice(2, 5), ['Erste Zeile', 'Zweite Zeile', 'Dritte']);
  assert.equal(lines(srt).filter((l) => l === '').length, 1, 'only the separator after the cue is blank');
});

test('one language: that language’s timing offset is applied, the other language’s is not', () => {
  const primary = { cues: [cue(0, 1, 2, 'Eins')], offset: 0.5 };
  const secondary = { cues: [cue(0, 1, 2, 'واحد')], offset: -0.25 };
  assert.equal(lines(buildSrt({ mode: 'primary', primary, secondary }))[1], '00:00:01,500 --> 00:00:02,500');
  assert.equal(lines(buildSrt({ mode: 'secondary', primary, secondary }))[1], '00:00:00,750 --> 00:00:01,750');
});

test('one language: an offset that pushes the start before 0:00 clamps it; a cue wholly before 0:00 is dropped', () => {
  const track = { cues: [cue(0, 0.5, 2, 'Anfang'), cue(1, 0, 1, 'Weg'), cue(2, 5, 6, 'Ende')], offset: -1 };
  const srt = buildSrt({ mode: 'primary', primary: track });
  assert.equal(srt.count, 2);
  assert.deepEqual(lines(srt).filter((l) => l.includes('-->')), ['00:00:00,000 --> 00:00:01,000', '00:00:04,000 --> 00:00:05,000']);
  assert.ok(!srt.text.includes('Weg'));
});

test('one language: cues come out in start-time order whatever order they arrive in', () => {
  const srt = buildSrt({ mode: 'primary', primary: { cues: [cue(0, 5, 6, 'zweite'), cue(1, 1, 2, 'erste')] } });
  assert.deepEqual(lines(srt).filter((l) => /^\d+$/.test(l) || /^[a-z]+$/.test(l)), ['1', 'erste', '2', 'zweite']);
});

test('a cue whose end is not after its start is shown for half a second instead of being lost', () => {
  const srt = buildSrt({ mode: 'primary', primary: { cues: [cue(0, 4, 4, 'kurz'), cue(1, 9, 3, 'rückwärts')] } });
  assert.deepEqual(lines(srt).filter((l) => l.includes('-->')), ['00:00:04,000 --> 00:00:04,500', '00:00:09,000 --> 00:00:09,500']);
});

test('nothing to write: empty or blank cues, a missing track and bad times give an empty result and never throw', () => {
  const none = { text: '', count: 0 };
  assert.deepEqual(buildSrt({ mode: 'primary', primary: { cues: [cue(0, 0, 1, '   '), cue(1, 1, 2, '\n')] } }), none);
  assert.deepEqual(buildSrt({ mode: 'primary' }), none);
  assert.deepEqual(buildSrt({ mode: 'secondary', primary: { cues: [cue(0, 0, 1, 'x')] } }), none);
  assert.deepEqual(buildSrt({ mode: 'primary', primary: { cues: [cue(0, NaN, 1, 'x'), cue(1, 0, Infinity, 'y'), { text: 'z' }] } }), none);
  assert.deepEqual(buildSrt({ mode: 'both' }), none);
  assert.deepEqual(buildSrt(undefined), none);
  assert.deepEqual(buildSrt(null), none);
});

// ---- both languages ------------------------------------------------------------------

test('both languages: one cue per scene, the first language on the top line and its translation below', () => {
  const timeline = buildTimeline({
    primary: [cue(0, 0, 2, 'Eins'), cue(1, 2, 4, 'Zwei')],
    secondary: [cue(0, 0, 2, 'واحد'), cue(1, 2, 4, 'اثنان')],
  });
  const srt = buildSrt({ mode: 'both', scenes: timeline.scenes });
  assert.equal(srt.count, 2);
  assert.deepEqual(lines(srt), [
    '1', '00:00:00,000 --> 00:00:02,000', 'Eins', 'واحد', '',
    '2', '00:00:02,000 --> 00:00:04,000', 'Zwei', 'اثنان', '',
  ]);
});

test('both languages: several translation cues under one scene share the second line; scene times include the offsets', () => {
  const timeline = buildTimeline({
    primary: [cue(0, 0, 4, 'Ein langer Satz')],
    secondary: [cue(0, 0, 2, 'a long'), cue(1, 2, 4, 'sentence')],
    primaryOffset: 1,
    secondaryOffset: 1,
  });
  const srt = buildSrt({ mode: 'both', scenes: timeline.scenes });
  assert.deepEqual(lines(srt).slice(0, 4), ['1', '00:00:01,000 --> 00:00:05,000', 'Ein langer Satz', 'a long sentence']);
});

test('both languages: a line with no counterpart stays in its own cue on one line; nothing is invented for the gap', () => {
  const timeline = buildTimeline({
    primary: [cue(0, 0, 2, 'Nur Deutsch')],
    secondary: [cue(0, 10, 12, 'only translated')],
  });
  const srt = buildSrt({ mode: 'both', scenes: timeline.scenes });
  assert.deepEqual(lines(srt), [
    '1', '00:00:00,000 --> 00:00:02,000', 'Nur Deutsch', '',
    '2', '00:00:10,000 --> 00:00:12,000', 'only translated', '',
  ]);
});

test('both languages: auto-caption fragments that were grouped into a sentence become one cue', () => {
  const timeline = buildTimeline({
    primary: [cue(0, 0, 2, 'ich hätte gern'), cue(1, 2, 4, 'einen Kaffee bitte')],
    secondary: [cue(0, 0, 4, 'I would like a coffee please')],
    primaryAuto: true,
  });
  const srt = buildSrt({ mode: 'both', scenes: timeline.scenes });
  assert.equal(srt.count, 1);
  assert.deepEqual(lines(srt).slice(0, 4), ['1', '00:00:00,000 --> 00:00:04,000', 'ich hätte gern einen Kaffee bitte', 'I would like a coffee please']);
});

test('both languages: whatever the scenes hold, the same text rules apply and a scene without text is skipped', () => {
  const scenes = [
    { startTime: 0, endTime: 1, primary: { text: '  ' }, secondary: [{ text: '' }] },
    { startTime: 1, endTime: 2, primary: { text: 'a --> b\n\nc' }, secondary: [] },
  ];
  const srt = buildSrt({ mode: 'both', scenes });
  assert.equal(srt.count, 1);
  assert.deepEqual(lines(srt).slice(0, 3), ['1', '00:00:01,000 --> 00:00:02,000', 'a → b c']);
});

test('an unknown mode is treated as both languages, like the study sheet does', () => {
  const scenes = [{ startTime: 0, endTime: 1, primary: { text: 'x' }, secondary: [{ text: 'y' }] }];
  assert.deepEqual(buildSrt({ mode: 'nonsense', scenes }), buildSrt({ mode: 'both', scenes }));
});

// ---- safety and round trip ----------------------------------------------------------------

test('text cannot end a cue early or pose as a timing line, and control characters are removed', () => {
  const srt = buildSrt({ mode: 'primary', primary: { cues: [cue(0, 0, 2, 'eins\n\n99\n00:00:05,000 --> 00:00:06,000\nzwei\u0000\u0007')] } });
  assert.equal(srt.count, 1);
  const body = lines(srt).slice(2, -2);
  assert.ok(body.every((l) => l !== ''), 'no blank line inside the cue');
  assert.equal(body.filter((l) => l.includes('-->')).length, 0, 'no line inside the text reads as a timing line');
  assert.ok(!/[\u0000-\u0008]/.test(srt.text));
});

test('markup-looking text is plain text in the file: it is neither executed nor altered, and the builder does not choke', () => {
  const srt = buildSrt({ mode: 'primary', primary: { cues: [cue(0, 0, 2, '<img src=x onerror=alert(1)> 5 < 6 &amp; “quote”')] } });
  assert.ok(srt.text.includes('<img src=x onerror=alert(1)> 5 < 6 &amp; “quote”'));
});

test('round trip: the importer reads back the same times and the same text lines (one and both languages)', () => {
  const one = buildSrt({ mode: 'primary', primary: { cues: [cue(0, 1.234, 3.5, 'Guten Tag\nwie geht’s?'), cue(1, 3.5, 7.001, 'مرحبا')] } });
  const back = parseSubtitles(one.text);
  assert.equal(back.format, 'srt');
  assert.deepEqual(back.cues.map((c) => [c.startTime, c.endTime, c.text]), [
    [1.234, 3.5, 'Guten Tag\nwie geht’s?'],
    [3.5, 7.001, 'مرحبا'],
  ]);

  const timeline = buildTimeline({ primary: [cue(0, 0, 2, 'Eins')], secondary: [cue(0, 0, 2, 'واحد')] });
  const both = parseSubtitles(buildSrt({ mode: 'both', scenes: timeline.scenes }).text);
  assert.deepEqual(both.cues.map((c) => [c.startTime, c.endTime, c.text]), [[0, 2, 'Eins\nواحد']]);
});

// ---- file name and formats ---------------------------------------------------------------------

test('buildSrtFileName: .srt, language suffix per mode, page-title noise and forbidden characters removed', () => {
  const meta = { title: '(3) Deutsch: lernen? - YouTube', videoId: 'dQw4w9WgXcQ', languages: { primary: 'de', secondary: 'ar' } };
  assert.equal(buildSrtFileName({ ...meta, mode: 'both' }), 'Deutsch lernen - de-ar.srt');
  assert.equal(buildSrtFileName({ ...meta, mode: 'primary' }), 'Deutsch lernen - de.srt');
  assert.equal(buildSrtFileName({ ...meta, mode: 'secondary' }), 'Deutsch lernen - ar.srt');
});

test('buildSrtFileName: an empty title falls back to the video id, then to “subtitles”; hostile values never reach the name', () => {
  const languages = { primary: 'de', secondary: 'en' };
  assert.equal(buildSrtFileName({ title: '', videoId: 'dQw4w9WgXcQ', mode: 'both', languages }), 'dQw4w9WgXcQ - de-en.srt');
  assert.equal(buildSrtFileName({ title: 'YouTube', videoId: '', mode: 'both', languages }), 'subtitles - de-en.srt');
  const hostile = buildSrtFileName({ title: '../../etc/passwd', videoId: '../x', mode: 'both', languages: { primary: '../..', secondary: 'a/b' } });
  assert.ok(!/[\\/]/.test(hostile), hostile);
  assert.ok(hostile.endsWith('.srt'));
  assert.equal(buildSrtFileName(undefined), 'subtitles - sub-sub.srt');
});

test('the panel may ask for srt, next to html and pdf', () => {
  assert.deepEqual([...EXPORT_FORMATS], ['html', 'pdf', 'srt']);
});

test('the SRT messages exist in both languages and say what the format is', () => {
  for (const language of ['en', 'ar']) {
    const m = exportControlMessages[language];
    for (const key of ['srt', 'srtHintBoth', 'srtHintOne']) assert.ok(m[key].trim() !== '', `${language}.${key}`);
    assert.ok(m.srt.includes('SRT'));
    assert.ok(exportText(language, 'srtSaved').includes('SRT'));
  }
});

// ---- the panel ----------------------------------------------------------------------------------------

let JSDOM = null;
try {
  ({ JSDOM } = require('jsdom'));
} catch {
  /* optional */
}
const dom = (name, fn) => (JSDOM ? test(name, fn) : test(name, { skip: 'jsdom is not installed' }, fn));

const { createExportControl } = require('../features/export-controls.js');

function makePanel({ language = 'en', ready = { primary: true, secondary: true }, onAction } = {}) {
  const window = new JSDOM('<!doctype html><body></body>').window;
  // In a browser these globals belong to the page; the control uses them for instanceof checks and listeners.
  Object.assign(globalThis, { AbortController: window.AbortController, Element: window.Element, HTMLInputElement: window.HTMLInputElement });
  const calls = [];
  const control = createExportControl(window.document, {
    onAction: onAction ?? ((request) => { calls.push(request); return { ok: true }; }),
  });
  window.document.body.append(control.element);
  control.update(language, { primary: { code: 'de', ready: ready.primary }, secondary: { code: 'en', ready: ready.secondary } });
  const $ = (selector) => control.element.querySelector(selector);
  const pick = (value) => {
    const radio = $(`input[type="radio"][value="${value}"]`);
    radio.checked = true;
    radio.dispatchEvent(new window.Event('change', { bubbles: true }));
  };
  return { window, control, calls, $, pick };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

dom('panel: the SRT button sits in the same row as HTML and PDF, and the timestamps option stays where it was', () => {
  const { $, control } = makePanel();
  const rows = control.element.querySelectorAll('.ex-actions');
  assert.equal(rows.length, 1, 'one row of actions, not a second section');
  assert.deepEqual([...rows[0].querySelectorAll('button')].map((b) => b.dataset.action), ['html', 'pdf', 'srt']);
  assert.deepEqual([...rows[0].querySelectorAll('button')].map((b) => b.textContent), ['Download HTML', 'Save as PDF', 'Download SRT']);
  assert.equal(control.element.getAttribute('role'), 'group', 'the widget itself is the group');
  assert.equal(control.element.querySelectorAll('[role="group"]').length, 0, 'no second section inside it');
  assert.equal(control.element.querySelectorAll('input[type="checkbox"]').length, 1);
  assert.ok($('[data-action="srt"]').classList.contains('ex-srt'), 'SRT takes its own full row (see the stylesheet)');
});

dom('panel: the SRT button sends format “srt” with the chosen language mode', async () => {
  const { $, pick, calls } = makePanel();
  $('[data-action="srt"]').click();
  await tick();
  pick('primary');
  $('[data-action="srt"]').click();
  await tick();
  pick('secondary');
  $('[data-action="srt"]').click();
  await tick();
  assert.deepEqual(calls.map((c) => [c.format, c.mode]), [['srt', 'both'], ['srt', 'primary'], ['srt', 'secondary']]);
});

dom('panel: HTML and PDF still send their own formats', async () => {
  const { $, calls } = makePanel();
  $('[data-action="html"]').click();
  await tick();
  $('[data-action="pdf"]').click();
  await tick();
  assert.deepEqual(calls.map((c) => c.format), ['html', 'pdf']);
});

dom('panel: the SRT note says what the file holds for the language chosen, and that the timestamps option is not for it', () => {
  const { $, pick } = makePanel();
  const note = () => $('.ex-srt-hint').textContent;
  assert.match(note(), /first language on top/);
  assert.match(note(), /timestamps option does not apply/);
  pick('secondary');
  assert.doesNotMatch(note(), /first language on top/);
  assert.match(note(), /timestamps option does not apply/);
  pick('both');
  assert.match(note(), /first language on top/);
  assert.match($('.ex-hint:not(.ex-srt-hint)').textContent, /print dialog/, 'the PDF note is still there, separate');
});

dom('panel: the Arabic interface labels the button and the note in Arabic and reads right to left', () => {
  const { $, pick } = makePanel({ language: 'ar' });
  assert.equal($('[data-action="srt"]').textContent, 'تنزيل SRT');
  assert.equal($('.ex-body').dir, 'rtl');
  assert.match($('.ex-srt-hint').textContent, /اللغة الأولى فوق/);
  pick('primary');
  assert.doesNotMatch($('.ex-srt-hint').textContent, /اللغة الأولى فوق/);
  assert.match($('.ex-srt-hint').textContent, /لا ينطبق/);
});

dom('panel: only the languages that are loaded can be chosen for SRT, and with none the button is off', () => {
  const only = makePanel({ ready: { primary: true, secondary: false } });
  assert.equal(only.$('input[value="both"]').disabled, true);
  assert.equal(only.$('input[value="secondary"]').disabled, true);
  assert.equal(only.$('input[value="primary"]').checked, true);
  assert.equal(only.$('[data-action="srt"]').disabled, false);

  const none = makePanel({ ready: { primary: false, secondary: false } });
  assert.equal(none.$('[data-action="srt"]').disabled, true);
  assert.equal(none.$('[data-action="toggle"]').disabled, true);
});

dom('panel: while a download is being prepared every action is off; a refusal shows its reason and keeps the panel open', async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const results = [gate.then(() => ({ ok: false, reason: 'empty' }))];
  const { $, control } = makePanel({ onAction: () => results.shift() });
  $('[data-action="toggle"]').click();
  $('[data-action="srt"]').click();
  assert.equal($('[data-action="srt"]').disabled, true);
  assert.equal($('[data-action="html"]').disabled, true);
  assert.equal($('[data-action="pdf"]').disabled, true);
  release();
  await tick();
  await tick();
  assert.equal($('[data-action="srt"]').disabled, false);
  assert.equal($('.ex-status').textContent, 'There is nothing to export');
  assert.equal($('.ex-pop').hidden, false);
  control.destroy();
});

dom('panel: a successful SRT download closes the panel', async () => {
  const { $ } = makePanel();
  $('[data-action="toggle"]').click();
  assert.equal($('.ex-pop').hidden, false);
  $('[data-action="srt"]').click();
  await tick();
  await tick();
  assert.equal($('.ex-pop').hidden, true);
});
