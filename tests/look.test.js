'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const look = require('../features/look.js');

test('sanitizeLook: unknown styles and fonts fall back, and hold-copy stays on unless switched off', () => {
  assert.deepEqual(look.sanitizeLook(undefined), { style: 'classic', uiFont: 'system', holdCopy: true });
  assert.deepEqual(look.sanitizeLook({ style: 'constructor', uiFont: 'toString', holdCopy: false }), { style: 'classic', uiFont: 'system', holdCopy: false });
  assert.deepEqual(look.sanitizeLook({ style: 'soft', uiFont: 'cairo' }), { style: 'soft', uiFont: 'cairo', holdCopy: true });
});

test('fontCss and fontId: only bundled fonts map to and from a family', () => {
  for (const id of Object.keys(look.LOOK_FONTS)) {
    assert.equal(look.fontId(look.fontCss(id)), id);
  }
  assert.equal(look.fontCss('unknown'), '');
  assert.equal(look.fontCss('constructor'), '');
  assert.equal(look.fontId('"Segoe UI", sans-serif'), '');
});

test('lookTokens: white keeps the classic teal, a colour theme changes the accent and keeps it readable', () => {
  const plain = look.lookTokens('classic', '#ffffff', true);
  assert.equal(plain.accent, '#2dd4bf');
  assert.equal(plain.bg, '#0b1020');
  const pink = look.lookTokens('classic', '#f9a8d4', true);
  assert.notEqual(pink.accent, plain.accent);
  assert.ok(look.lookContrast(pink.accent, '#282c43') >= 4.5);
  assert.ok(look.lookContrast(pink.ink, pink.accent) >= 4.5);
});

test('lookTokens: theme styles change the shape and surfaces, and an unknown style falls back to classic', () => {
  assert.deepEqual(['r', 'c', 'line'].map((key) => look.lookTokens('sharp', '#ffffff', true)[key]), ['3px', '2px', '0']);
  assert.equal(look.lookTokens('black', '#ffffff', true).panel, '#000000');
  assert.equal(look.lookTokens('unknown', '#ffffff', true).r, '14px');
  assert.notEqual(look.lookTokens('tinted', '#7dd3fc', true).surface, look.lookTokens('classic', '#7dd3fc', true).surface);
});

test('applyColorTheme: sets the first-language colour and only forces the second line to white when the colours are close', () => {
  const settings = { primary: { textColor: '#ffffff', fontSize: 22 }, secondary: { textColor: '#55d6be' }, theme: 'dark' };
  const close = look.applyColorTheme(settings, '#5eead4');
  assert.equal(close.primary.textColor, '#5eead4');
  assert.equal(close.primary.fontSize, 22);
  assert.equal(close.secondary.textColor, '#ffffff');
  assert.equal(close.theme, 'dark');
  assert.equal(settings.primary.textColor, '#ffffff');
  assert.equal(look.applyColorTheme(settings, '#f9a8d4').secondary.textColor, '#55d6be');
});

test('themeOverlay: a colour theme paints the overlay variables and white keeps the stylesheet defaults', () => {
  const paint = (color) => {
    const props = {};
    look.themeOverlay({ style: { setProperty: (key, value) => { props[key] = value; }, removeProperty: (key) => { delete props[key]; } } }, color);
    return props;
  };
  const plain = paint('#ffffff');
  assert.deepEqual(plain, { '--pl-r-line': '.28em' });
  const pink = paint('#f9a8d4');
  assert.match(pink['--pl-accent'], /^#[0-9a-f]{6}$/);
  assert.match(pink['--pl-rgb'], /^\d+ \d+ \d+$/);
  assert.equal(pink['--pl-accent'], look.lookTokens('classic', '#f9a8d4', true).accent);
});
