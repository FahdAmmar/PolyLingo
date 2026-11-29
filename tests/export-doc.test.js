'use strict';
/**
 * Subtitle export tests — run with:  node --test tests/*.test.js
 * No dependencies: node:test only.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const { buildTimeline } = require('../features/scene-timeline.js');
const {
  EXPORT_MODES,
  EXPORT_LIMITS,
  exportDocMessages,
  normalizeText,
  escapeHtml,
  isRtlLanguage,
  languageName,
  cleanVideoTitle,
  buildExportRows,
  sanitizeExportDoc,
  createExportDoc,
  buildExportFileName,
  renderExportHtml,
} = require('../features/export-doc.js');
const { exportControlMessages, exportText, exportAvailableModes } = require('../features/export-controls.js');

// ---- fixtures -----------------------------------------------------------------

const cue = (id, startTime, endTime, text) => ({ id, startTime, endTime, text });

function sampleDoc(overrides = {}) {
  return {
    title: 'Deutsch lernen',
    videoId: 'dQw4w9WgXcQ',
    mode: 'both',
    showTimes: true,
    uiLanguage: 'en',
    exportedAt: '2026-11-28T10:00:00.000Z',
    languages: { primary: 'de', secondary: 'ar' },
    rows: [
      { start: 3.2, primary: 'Guten Tag', secondary: 'نهارك سعيد' },
      { start: 7, primary: 'Wie geht’s?', secondary: 'كيف حالك؟' },
    ],
    ...overrides,
  };
}

// ---- text helpers -------------------------------------------------------------

test('normalizeText: collapses whitespace, strips control characters, rejects non-strings', () => {
  assert.equal(normalizeText('  Hallo \n  Welt\t! '), 'Hallo Welt !');
  assert.equal(normalizeText('a\u0000b\u0007c\u007f'), 'abc');
  assert.equal(normalizeText(undefined), '');
  assert.equal(normalizeText(42), '');
});

test('escapeHtml: escapes the five dangerous characters', () => {
  assert.equal(escapeHtml(`<a href="x" onclick='y'>&</a>`), '&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;');
});

test('isRtlLanguage: Arabic-script and Hebrew codes, with regions; junk is not RTL', () => {
  for (const code of ['ar', 'ar-SA', 'fa', 'he', 'ur', 'ps', 'yi']) assert.equal(isRtlLanguage(code), true, code);
  for (const code of ['en', 'de', 'fr', 'zh-Hans', 'ku', '', 'ar"onload="x', null, 42]) assert.equal(isRtlLanguage(code), false, String(code));
});

test('languageName: named in the interface language; unknown codes fall back to the code', () => {
  assert.equal(languageName('de', 'en'), 'German');
  assert.equal(languageName('de', 'ar'), 'الألمانية');
  assert.equal(languageName('!!', 'en'), '!!');
});

test('cleanVideoTitle: drops the notification counter and the YouTube suffix', () => {
  assert.equal(cleanVideoTitle('(3) Mein Video - YouTube'), 'Mein Video');
  assert.equal(cleanVideoTitle('Mein Video - Teil 2 - YouTube'), 'Mein Video - Teil 2');
  assert.equal(cleanVideoTitle('YouTube'), '');
  assert.equal(cleanVideoTitle(''), '');
  assert.equal(cleanVideoTitle(null), '');
});

// ---- rows ---------------------------------------------------------------------

test('buildExportRows both: uses the scene timeline, joins secondary cues, keeps secondary-only scenes', () => {
  const timeline = buildTimeline({
    primary: [cue(0, 0, 2, 'Eins'), cue(1, 2, 4, 'Zwei')],
    secondary: [cue(0, 0, 1, 'واحد'), cue(1, 1, 2, 'one'), cue(2, 2, 4, 'اثنان'), cue(3, 10, 12, 'يتيم')],
  });
  const rows = buildExportRows({ mode: 'both', scenes: timeline.scenes });
  assert.deepEqual(rows, [
    { start: 0, primary: 'Eins', secondary: 'واحد one' },
    { start: 2, primary: 'Zwei', secondary: 'اثنان' },
    { start: 10, primary: '', secondary: 'يتيم' },
  ]);
});

test('buildExportRows single language: own cues, own offset, other language empty', () => {
  const primary = { cues: [cue(0, 1, 2, 'Eins'), cue(1, 3, 4, '  ')], offset: 0.5 };
  const secondary = { cues: [cue(0, 1.234567, 2, 'واحد')], offset: -2 };
  assert.deepEqual(buildExportRows({ mode: 'primary', primary, secondary }), [{ start: 1.5, primary: 'Eins', secondary: '' }]);
  // A negative result clamps to 0; start is rounded to centiseconds.
  assert.deepEqual(buildExportRows({ mode: 'secondary', primary, secondary }), [{ start: 0, primary: '', secondary: 'واحد' }]);
  assert.deepEqual(buildExportRows({ mode: 'secondary', primary, secondary: { cues: [cue(0, 1.234567, 2, 'x')] } })[0].start, 1.23);
});

test('buildExportRows: missing track, bad mode and non-finite times do not throw', () => {
  assert.deepEqual(buildExportRows({ mode: 'primary' }), []);
  assert.deepEqual(buildExportRows({ mode: 'nonsense', scenes: [] }), []);
  assert.deepEqual(buildExportRows({ mode: 'primary', primary: { cues: [cue(0, NaN, 1, 'x')] } }), []);
});

// ---- validation ---------------------------------------------------------------

test('sanitizeExportDoc: accepts a valid document and returns a normalised copy', () => {
  const input = sampleDoc({ title: '  Deutsch   lernen ' });
  const doc = sanitizeExportDoc(input);
  assert.equal(doc.version, 1);
  assert.equal(doc.title, 'Deutsch lernen');
  assert.notEqual(doc, input);
  assert.notEqual(doc.rows, input.rows);
  assert.equal(doc.rows.length, 2);
});

test('sanitizeExportDoc: rejects anything that is not a well-formed document', () => {
  const bad = [
    null,
    undefined,
    'text',
    [],
    sampleDoc({ mode: 'all' }),
    sampleDoc({ languages: null }),
    sampleDoc({ languages: { primary: 'de', secondary: 'ar"><script>' } }),
    sampleDoc({ languages: { primary: '', secondary: 'ar' } }),
    sampleDoc({ rows: [] }),
    sampleDoc({ rows: 'rows' }),
    sampleDoc({ rows: [{ start: -1, primary: 'a', secondary: 'b' }] }),
    sampleDoc({ rows: [{ start: NaN, primary: 'a', secondary: 'b' }] }),
    sampleDoc({ rows: [null] }),
    sampleDoc({ rows: [{ start: 1, primary: '   ', secondary: '' }] }),
    sampleDoc({ rows: Array.from({ length: EXPORT_LIMITS.maxRows + 1 }, (_, i) => ({ start: i, primary: 'x', secondary: 'y' })) }),
  ];
  for (const input of bad) assert.equal(sanitizeExportDoc(input), null, JSON.stringify(input)?.slice(0, 60));
});

test('sanitizeExportDoc: a single-language document ignores the other language entirely', () => {
  const doc = sanitizeExportDoc(sampleDoc({ mode: 'primary', languages: { primary: 'de', secondary: 'not a code!' } }));
  assert.equal(doc.languages.secondary, '');
  assert.ok(doc.rows.every((row) => row.secondary === ''));
  const only = sanitizeExportDoc(sampleDoc({ mode: 'secondary', languages: { primary: '', secondary: 'ar' } }));
  assert.equal(only.languages.primary, '');
  assert.ok(only.rows.every((row) => row.primary === '' && row.secondary !== ''));
});

test('sanitizeExportDoc: defaults and clamps', () => {
  const doc = sanitizeExportDoc(
    sampleDoc({
      videoId: 'bad id!',
      uiLanguage: 'fr',
      showTimes: undefined,
      exportedAt: 'not a date',
      title: 'x'.repeat(EXPORT_LIMITS.maxTitleLength + 50),
      rows: [{ start: 1, primary: 'y'.repeat(EXPORT_LIMITS.maxTextLength + 10), secondary: 's' }],
    }),
  );
  assert.equal(doc.videoId, '');
  assert.equal(doc.uiLanguage, 'en');
  assert.equal(doc.showTimes, true);
  assert.equal(doc.title.length, EXPORT_LIMITS.maxTitleLength);
  assert.equal(doc.rows[0].primary.length, EXPORT_LIMITS.maxTextLength);
  assert.ok(Number.isFinite(Date.parse(doc.exportedAt)));
  assert.equal(sanitizeExportDoc(sampleDoc({ showTimes: false })).showTimes, false);
});

test('the row limit covers two parser-capped tracks (20,000 events each), so "both" never trips it by itself', () => {
  assert.ok(EXPORT_LIMITS.maxRows >= 2 * 20000);
  const rows = Array.from({ length: 40000 }, (_, i) => ({ start: i, primary: 'a', secondary: 'b' }));
  assert.notEqual(sanitizeExportDoc(sampleDoc({ rows })), null);
});

test('sanitizeExportDoc: an oversized payload is refused, not silently cut', () => {
  const big = 'z'.repeat(EXPORT_LIMITS.maxTextLength);
  // Exactly at the limit still passes; one row more is refused.
  const rowsAt = (count) => Array.from({ length: count }, (_, i) => ({ start: i, primary: big, secondary: big }));
  const perRow = big.length * 2;
  const fits = Math.floor(EXPORT_LIMITS.maxPayloadChars / perRow);
  assert.notEqual(sanitizeExportDoc(sampleDoc({ rows: rowsAt(fits) })), null);
  assert.equal(sanitizeExportDoc(sampleDoc({ rows: rowsAt(fits + 1) })), null);
});

test('createExportDoc: cleans the page title and stamps the time; empty rows give null', () => {
  const doc = createExportDoc({
    title: '(2) Hallo Welt - YouTube',
    videoId: 'dQw4w9WgXcQ',
    mode: 'primary',
    uiLanguage: 'ar',
    languages: { primary: 'de', secondary: 'ar' },
    rows: [{ start: 1, primary: 'Hallo', secondary: '' }],
    now: new Date('2026-11-28T00:00:00Z'),
  });
  assert.equal(doc.title, 'Hallo Welt');
  assert.equal(doc.exportedAt, '2026-11-28T00:00:00.000Z');
  assert.equal(doc.uiLanguage, 'ar');
  assert.equal(createExportDoc({ mode: 'both', languages: { primary: 'de', secondary: 'ar' }, rows: [] }), null);
});

// ---- rendering ----------------------------------------------------------------

test('renderExportHtml: a complete bilingual document with a link per timestamp', () => {
  const html = renderExportHtml(sampleDoc());
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /<html lang="en" dir="ltr">/);
  assert.match(html, /data-mode="both" data-times="on"/);
  assert.match(html, /<h1>Deutsch lernen<\/h1>/);
  assert.match(html, /href="https:\/\/www\.youtube\.com\/watch\?v=dQw4w9WgXcQ&amp;t=3s"/);
  assert.match(html, /href="https:\/\/www\.youtube\.com\/watch\?v=dQw4w9WgXcQ&amp;t=7s"/);
  assert.equal((html.match(/<li class="line" data-flow="/g) ?? []).length, 2);
  assert.match(html, /<p class="c c1" lang="de" dir="ltr">Guten Tag<\/p>/);
  assert.match(html, /<p class="c c2" lang="ar" dir="rtl">نهارك سعيد<\/p>/);
  assert.ok(!html.includes('colhead'), 'the pair is stacked: there are no side-by-side column headers');
  assert.match(html, /German/);
  assert.match(html, /Arabic/);
});

test('renderExportHtml: hostile text is inert — no tag, no attribute break, no script', () => {
  const attack = '<script>alert(1)</script><img src=x onerror=alert(2)>"\'><svg onload=alert(3)>';
  const html = renderExportHtml(
    sampleDoc({
      title: attack,
      rows: [{ start: 1, primary: attack, secondary: attack }],
    }),
  );
  assert.ok(!/<script/i.test(html.replace(/<meta[^>]*>/g, '')), 'no script tag');
  assert.ok(!/<img/i.test(html), 'no img tag');
  assert.ok(!/<svg/i.test(html), 'no svg tag');
  // The words "onerror=" may appear as inert, escaped text; what must not exist is a TAG carrying a handler.
  assert.ok(!/<[^>]*\son(error|load|click)\s*=/i.test(html), 'no tag carries an event handler');
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /&quot;&#39;&gt;&lt;svg onload=alert\(3\)&gt;/);
  // The page also forbids scripts by policy, as a second line of defence.
  assert.match(html, /Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'/);
});

test('renderExportHtml: a forged video id or language code cannot reach an attribute', () => {
  const html = renderExportHtml(sampleDoc({ videoId: 'abc"><b>', languages: { primary: 'de', secondary: 'ar' } }));
  assert.ok(!html.includes('<b>'));
  assert.ok(!html.includes('youtube.com/watch'), 'an invalid id produces no link at all');
  assert.throws(() => renderExportHtml(sampleDoc({ languages: { primary: 'de"x', secondary: 'ar' } })), TypeError);
});

test('renderExportHtml: Arabic interface is right to left with Arabic labels', () => {
  const html = renderExportHtml(sampleDoc({ uiLanguage: 'ar' }));
  assert.match(html, /<html lang="ar" dir="rtl">/);
  assert.match(html, /عدد الأسطر/);
  assert.match(html, /مشاهدة على يوتيوب/);
  assert.match(html, /الألمانية/);
});

test('renderExportHtml: single-language modes render one line per row', () => {
  const first = renderExportHtml(sampleDoc({ mode: 'primary', languages: { primary: 'de', secondary: '' } }));
  assert.match(first, /data-mode="primary"/);
  assert.ok(!first.includes('colhead'), 'no column header with one language');
  assert.equal((first.match(/data-flow="solo"/g) ?? []).length, 2);
  assert.equal((first.match(/class="c c1"/g) ?? []).length, 2);
  assert.equal(first.includes('class="c c2"'), false);

  const second = renderExportHtml(sampleDoc({ mode: 'secondary', languages: { primary: '', secondary: 'ar' } }));
  assert.match(second, /data-mode="secondary"/);
  assert.equal(second.includes('class="c c1"'), false);
  assert.equal((second.match(/class="c c2"/g) ?? []).length, 2);
});

test('renderExportHtml: timestamps can be switched off; a missing video id gives plain times', () => {
  const off = renderExportHtml(sampleDoc({ showTimes: false }));
  assert.match(off, /data-times="off"/);
  assert.equal(off.includes('class="t"'), false);
  const plain = renderExportHtml(sampleDoc({ videoId: '' }));
  assert.match(plain, /<span class="t">0:03<\/span>/);
  assert.equal(plain.includes('<a class="t"'), false);
});

test('renderExportHtml: a secondary-only scene keeps its row and shows just that one line', () => {
  const html = renderExportHtml(sampleDoc({ rows: [{ start: 5, primary: '', secondary: 'يتيم' }] }));
  assert.match(html, /<li class="line" data-flow="solo">.*<div class="pair"><p class="c c2" lang="ar" dir="rtl">يتيم<\/p><\/div><\/li>/s);
  assert.ok(!html.includes('class="c c1'), 'no placeholder for the missing first line');
  assert.ok(!html.includes('aria-hidden'), 'no empty decorative cell is left behind');
});

test('renderExportHtml: untitled fallback, light theme switch, print rules, no scripts at all', () => {
  const html = renderExportHtml(sampleDoc({ title: '' }));
  assert.match(html, /<h1>Untitled video<\/h1>/);
  assert.match(html, /id="pl-light"/);
  assert.match(html, /@media print/);
  assert.match(html, /break-inside: avoid/);
  assert.equal(/<script/i.test(html), false);
});

test('renderExportHtml: a long transcript renders every row', () => {
  const rows = Array.from({ length: 5000 }, (_, i) => ({ start: i * 2, primary: `Satz ${i}`, secondary: `جملة ${i}` }));
  const html = renderExportHtml(sampleDoc({ rows }));
  assert.equal((html.match(/<li class="line" data-flow="mirror">/g) ?? []).length, 5000);
});

// ---- mirrored bilingual layout (original first, translation below, each on its own script's side) ----

/** The line elements of one rendered row, in document order: [{role, dir, lang}]. */
function pairOf(html, rowIndex = 0) {
  const row = html.split('<li class="line"')[rowIndex + 1].split('</li>')[0];
  return [...row.matchAll(/<p class="c (c[12])" lang="([^"]+)" dir="(ltr|rtl)">/g)].map((m) => ({ role: m[1], lang: m[2], dir: m[3] }));
}

test('layout: the first language is written first and its translation comes right after it', () => {
  for (const languages of [
    { primary: 'en', secondary: 'ar' },
    { primary: 'ar', secondary: 'de' },
    { primary: 'de', secondary: 'en' },
  ]) {
    const pair = pairOf(renderExportHtml(sampleDoc({ languages })));
    assert.deepEqual(
      pair.map((line) => [line.role, line.lang]),
      [['c1', languages.primary], ['c2', languages.secondary]],
    );
  }
});

test('layout: every line carries the direction of its own language (Latin ltr, Arabic rtl)', () => {
  const enAr = pairOf(renderExportHtml(sampleDoc({ languages: { primary: 'en', secondary: 'ar' } })));
  assert.deepEqual(enAr.map((line) => line.dir), ['ltr', 'rtl']);
  const arDe = pairOf(renderExportHtml(sampleDoc({ languages: { primary: 'ar', secondary: 'de' } })));
  assert.deepEqual(arDe.map((line) => line.dir), ['rtl', 'ltr']);
  // The interface language does not move a line to the other side: only the language of the text does.
  const arUi = pairOf(renderExportHtml(sampleDoc({ uiLanguage: 'ar', languages: { primary: 'en', secondary: 'de' } })));
  assert.deepEqual(arUi.map((line) => line.dir), ['ltr', 'ltr']);
});

test('layout: a Latin + Arabic row is a mirror pair, two Latin languages share a side, a lone line is solo', () => {
  const flows = (languages, rows) =>
    [...renderExportHtml(sampleDoc({ languages, rows })).matchAll(/<li class="line" data-flow="(\w+)"/g)].map((m) => m[1]);
  const rows = [
    { start: 1, primary: 'Hello', secondary: 'مرحبا' },
    { start: 2, primary: '', secondary: 'وحده' },
    { start: 3, primary: 'Alone', secondary: '' },
  ];
  assert.deepEqual(flows({ primary: 'en', secondary: 'ar' }, rows), ['mirror', 'solo', 'solo']);
  assert.deepEqual(flows({ primary: 'ar', secondary: 'en' }, rows), ['mirror', 'solo', 'solo']);
  assert.deepEqual(flows({ primary: 'en', secondary: 'de' }, rows), ['same', 'solo', 'solo']);
  assert.deepEqual(flows({ primary: 'ar', secondary: 'fa' }, rows), ['same', 'solo', 'solo']);
});

test('layout: the stylesheet pins each direction to its own physical side and prints without card backgrounds', () => {
  const html = renderExportHtml(sampleDoc());
  assert.match(html, /\.c\[dir="ltr"\] \{ margin-right: auto; \}/, 'Latin lines hug the left edge');
  assert.match(html, /\.c\[dir="rtl"\] \{ margin-left: auto; \}/, 'Arabic lines hug the right edge');
  assert.match(html, /border-inline-start: 3px solid/, 'the accent bar sits on the leading edge of each line');
  const print = html.slice(html.indexOf('@media print'));
  assert.match(print, /\.line \{[^}]*background: none; border: 0;/, 'print drops the cards and keeps a hairline');
  assert.ok(!html.includes('.colhead') && !html.includes('--col1'), 'the old two-column grid is gone');
});

// ---- file names ---------------------------------------------------------------

test('buildExportFileName: language suffix per mode, extension as asked', () => {
  const doc = sanitizeExportDoc(sampleDoc());
  assert.equal(buildExportFileName(doc, 'html'), 'Deutsch lernen - de-ar.html');
  assert.equal(buildExportFileName(sanitizeExportDoc(sampleDoc({ mode: 'primary' })), 'pdf'), 'Deutsch lernen - de.pdf');
  assert.equal(buildExportFileName(sanitizeExportDoc(sampleDoc({ mode: 'secondary' })), 'html'), 'Deutsch lernen - ar.html');
});

test('buildExportFileName: forbidden characters, dots, length and empty titles', () => {
  const name = (title, videoId = 'dQw4w9WgXcQ') => buildExportFileName(sanitizeExportDoc(sampleDoc({ title, videoId })), 'html');
  assert.equal(name('A/B\\C:D*E?F"G<H>I|J'), 'A B C D E F G H I J - de-ar.html');
  assert.equal(name('..hidden.. '), 'hidden - de-ar.html');
  assert.equal(name(''), 'dQw4w9WgXcQ - de-ar.html');
  assert.equal(name('', ''), 'subtitles - de-ar.html');
  assert.ok(name('x'.repeat(200)).length <= 80 + ' - de-ar.html'.length);
  assert.equal(name('درس الألمانية'), 'درس الألمانية - de-ar.html');
  assert.ok(!/[\\/:*?"<>|]/.test(name('../../etc/passwd')), 'no path separators survive');
});

// ---- messages -----------------------------------------------------------------

function keysOf(object, prefix = '') {
  return Object.entries(object).flatMap(([key, value]) =>
    typeof value === 'object' ? keysOf(value, `${prefix}${key}.`) : [`${prefix}${key}`],
  );
}

test('every English message has an Arabic twin (document and widget)', () => {
  assert.deepEqual(keysOf(exportDocMessages.ar).sort(), keysOf(exportDocMessages.en).sort());
  assert.deepEqual(keysOf(exportControlMessages.ar).sort(), keysOf(exportControlMessages.en).sort());
  for (const language of ['en', 'ar']) {
    for (const value of Object.values(exportDocMessages[language])) assert.ok(value.trim() !== '');
  }
});

test('exportText: known keys in both languages, unknown language falls back to English, unknown key is empty', () => {
  assert.equal(exportText('en', 'htmlSaved'), 'Subtitles saved as HTML');
  assert.equal(exportText('ar', 'htmlSaved'), 'تم حفظ الترجمة بصيغة HTML');
  assert.equal(exportText('xx', 'htmlSaved'), 'Subtitles saved as HTML');
  assert.equal(exportText('en', 'nope'), '');
  // every reason the controller can return has a message
  for (const reason of ['notReady', 'notLoaded', 'empty', 'failed', 'tooLarge', 'tooLong', 'invalid', 'unavailable']) {
    assert.ok(exportText('en', reason) !== '' && exportText('ar', reason) !== '', reason);
  }
});

test('exportAvailableModes: both needs both languages; each language alone needs itself', () => {
  const info = (p, s) => ({ primary: { code: 'de', ready: p }, secondary: { code: 'ar', ready: s } });
  assert.deepEqual(exportAvailableModes(info(true, true)), ['both', 'primary', 'secondary']);
  assert.deepEqual(exportAvailableModes(info(true, false)), ['primary']);
  assert.deepEqual(exportAvailableModes(info(false, true)), ['secondary']);
  assert.deepEqual(exportAvailableModes(info(false, false)), []);
  assert.deepEqual([...EXPORT_MODES], ['both', 'primary', 'secondary']);
});
