'use strict';
/** Font, size and colour per language in the HTML / PDF export. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const style = require('../features/export-style.js');
const { sanitizeExportDoc, renderExportHtml } = require('../features/export-doc.js');
const look = require('../features/look.js');
const { EXPORT_ORIGINAL, EXPORT_FONT_NAMES } = require('../features/export-style-panel.js');

const EMPTY = { font: '', size: 0, color: '' };
const CUSTOM = { primary: { font: 'merriweather', size: 22, color: '#fb923c' }, secondary: { font: 'cairo', size: 24, color: '#ffee55' } };
const doc = (extra = {}) => ({
  title: 'T', videoId: 'dQw4w9WgXcQ', mode: 'both', uiLanguage: 'en', exportedAt: '2026-12-27T10:00:00.000Z',
  languages: { primary: 'de', secondary: 'ar' }, rows: [{ start: 1, primary: 'Hallo', secondary: 'مرحبا' }], ...extra,
});

test('sanitize: only known fonts, a bounded size and a #rrggbb colour get through', () => {
  assert.deepEqual(style.sanitizeExportStyle(undefined), { primary: EMPTY, secondary: EMPTY });
  for (const font of ['constructor', '__proto__', 'toString', 'Comic', 7]) {
    assert.equal(style.sanitizeExportStyle({ primary: { font } }).primary.font, '', String(font));
  }
  for (const color of ['red', '#fff', '#12345g', '#000000;} body{display:none', null]) {
    assert.equal(style.sanitizeExportStyle({ primary: { color } }).primary.color, '', String(color));
  }
  assert.equal(style.sanitizeExportStyle({ primary: { color: '#ABCDEF' } }).primary.color, '#abcdef');
  const size = (value) => style.sanitizeExportStyle({ primary: { size: value } }).primary.size;
  assert.deepEqual([size(1), size(99), size(18.6), size(0), size(-4), size(NaN), size('20')], [12, 32, 19, 0, 0, 0, 0]);
});

test('an untouched style changes nothing: no style on the document and the same HTML', () => {
  const plain = renderExportHtml(doc());
  assert.equal(sanitizeExportDoc(doc({ style: { primary: {}, secondary: {} } })).style, undefined);
  assert.equal(renderExportHtml(doc({ style: { primary: EMPTY, secondary: EMPTY } })), plain);
  assert.equal(renderExportHtml(doc(), { cairo: [{ weight: '400', unicodeRange: 'U+0000-00FF', data: 'AAAA' }] }), plain);
  assert.doesNotMatch(plain, /font-src|@font-face/);
});

test('a chosen style survives the trust boundary and reaches the stylesheet per language', () => {
  const created = sanitizeExportDoc(doc({ style: CUSTOM }));
  assert.deepEqual(created.style, CUSTOM);
  const html = renderExportHtml(created);
  assert.match(html, /\.sheet\[data-layout\] \.c1\{font-family:PL Merriweather,[^}]*font-size:1\.375rem;\}/);
  assert.match(html, /\.sheet\[data-layout\] \.c2\{font-family:PL Cairo,[^}]*font-size:1\.5rem;\}/);
  assert.match(html, /\.sheet\{--p-ink:#fb923c;--p-bar:var\(--p-ink\);--s-ink:#ffee55\}/);
});

test('colours are set only as variables, so self-test printing can still hide the translation', () => {
  const css = style.exportStyleCss(style.sanitizeExportStyle(CUSTOM));
  assert.doesNotMatch(css, /(^|[{;])color:/);
});

test('readableColor keeps a readable colour and shades an unreadable one to at least 4.5:1', () => {
  const { dark, light } = style.EXPORT_BACKGROUNDS;
  assert.equal(style.readableColor('#ffee55', dark), '#ffee55');
  for (const color of ['#000000', '#ffffff', '#ffee55', '#2dd4bf', '#1d4ed8', '#777777']) {
    for (const background of [dark, light]) {
      const shown = style.readableColor(color, background);
      assert.ok(look.lookContrast(shown, background) >= 4.5, `${color} on ${background} -> ${shown}`);
    }
  }
});

const chosen = style.sanitizeExportStyle(CUSTOM);
const face = { weight: '400', unicodeRange: 'U+0000-00FF,U+0131', data: 'd09GMgAB+/8=' };

test('font faces: valid fields are written, anything that could break out of the stylesheet is dropped', () => {
  const css = (fonts) => style.exportStyleCss(chosen, fonts);
  assert.match(css({ cairo: [face] }), /^@font-face\{font-family:PL Cairo;src:url\(data:font\/woff2;base64,d09GMgAB\+\/8=\)/);
  for (const bad of [{ ...face, weight: '400}' }, { ...face, unicodeRange: 'U+0}body{x' }, { ...face, data: 'AA)}</style>' }]) {
    assert.doesNotMatch(css({ cairo: [bad] }), /@font-face/);
  }
  assert.doesNotMatch(css({ georgia: [face], unknown: [face], constructor: [face] }), /@font-face/, 'only bundled fonts');
});

test('embedding adds font-src only when there is a font to embed', () => {
  const html = renderExportHtml(doc({ style: CUSTOM }), { cairo: [face] });
  assert.match(html, /style-src 'unsafe-inline'; font-src data:; base-uri 'none'/);
  assert.doesNotMatch(renderExportHtml(doc({ style: CUSTOM })), /font-src/);
});

/** A stand-in for `chrome`: `stored` is the saved style, `reply` answers the font message. */
const fakeChrome = (stored, reply = async () => ({ ok: true, faces: [] })) => ({
  storage: { sync: { get: async (key) => ({ [key]: stored }) } },
  runtime: { sendMessage: reply },
});

test('prepare: the stored style is sanitized and attached to the document', async () => {
  const target = { mode: 'both' };
  await style.prepareExportStyle(target, fakeChrome({ primary: { size: 500 } }), true);
  assert.equal(target.style.primary.size, 32);
});

test('prepare: only the fonts of the exported languages are read, and none for the PDF preview', async () => {
  assert.deepEqual(style.exportStyleFontIds(chosen, 'both'), ['merriweather', 'cairo']);
  assert.deepEqual(style.exportStyleFontIds(chosen, 'secondary'), ['cairo']);
  assert.deepEqual(style.exportStyleFontIds(undefined, 'both'), []);
  assert.deepEqual(style.exportStyleFontIds(style.sanitizeExportStyle({ primary: { font: 'georgia' } }), 'both'), []);
  assert.deepEqual(await style.prepareExportStyle({ mode: 'secondary' }, fakeChrome(CUSTOM), true), { fonts: { cairo: [] }, missing: false });
  assert.deepEqual(await style.prepareExportStyle({ mode: 'both' }, fakeChrome(CUSTOM), false), { fonts: {}, missing: false });
});

test('prepare: a font that cannot be read is reported, not hidden', async () => {
  const warn = console.warn;
  console.warn = () => {};
  try {
    for (const reply of [async () => ({ ok: false }), async () => Promise.reject(new Error('gone'))]) {
      assert.equal((await style.prepareExportStyle({ mode: 'both' }, fakeChrome(CUSTOM, reply), true)).missing, true);
    }
  } finally {
    console.warn = warn;
  }
});

test('drift guard: bundled ids exist in fonts/index.json and the colours match the export stylesheet', () => {
  const index = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'fonts', 'index.json'), 'utf8'));
  const bundled = Object.keys(style.EXPORT_FONTS).filter(style.exportFontFamily);
  assert.deepEqual(bundled.sort(), Object.keys(index).sort());
  assert.deepEqual(Object.keys(EXPORT_FONT_NAMES).sort(), Object.keys(style.EXPORT_FONTS).sort(), 'every font has a label');
  const html = renderExportHtml(doc());
  const { dark, light } = style.EXPORT_BACKGROUNDS;
  const { colors } = EXPORT_ORIGINAL;
  for (const value of [`--surface: ${dark}`, `--bg: ${light}`, `--p-ink: ${colors.dark.primary}`, `--s-ink: ${colors.dark.secondary}`,
    `--p-ink: ${colors.light.primary}`, `--s-ink: ${colors.light.secondary}`]) {
    assert.ok(html.includes(value), value);
  }
});
