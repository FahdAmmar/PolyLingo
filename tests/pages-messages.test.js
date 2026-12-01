'use strict';
// Every message key used by the extension pages exists in English and Arabic, with the same
// {placeholders}, and no page builds markup from strings (no innerHTML).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const messages = require('../pages/messages.js');

const root = path.join(__dirname, '..');
const pageFiles = [...fs.readdirSync(path.join(root, 'hub')), ...fs.readdirSync(path.join(root, 'onboarding'))]
  .filter((f) => f.endsWith('.js')).map((f) => path.join(root, fs.existsSync(path.join(root, 'hub', f)) ? 'hub' : 'onboarding', f))
  .concat(path.join(root, 'player', 'player.js'), path.join(root, 'pages', 'common.js'));
const source = pageFiles.map((f) => fs.readFileSync(f, 'utf8')).join('\n');

const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');

test('English and Arabic define exactly the same keys, with the same placeholders', () => {
  assert.deepEqual(Object.keys(messages.ar).sort(), Object.keys(messages.en).sort());
  for (const key of Object.keys(messages.en)) assert.equal(placeholders(messages.ar[key]), placeholders(messages.en[key]), key);
});

test('every literal key used by a page exists', () => {
  const used = new Set([...source.matchAll(/\bt\(\s*['`]([a-zA-Z0-9_.]+)['`]/g)].map((m) => m[1]));
  for (const extra of ['progress.date', 'progress.watched', 'progress.saved', 'progress.reviews']) used.add(extra);
  assert.ok(used.size > 100);
  const missing = [...used].filter((key) => !(key in messages.en));
  assert.deepEqual(missing, []);
});

test('every dynamic key family is complete', () => {
  const families = {
    'tab.': ['review', 'progress', 'library', 'appearance', 'settings'],
    'review.mode.': ['recall', 'dictation'], 'review.mode.recall.': ['hint'], 'review.mode.dictation.': ['hint'],
    'review.kind.': ['all', 'word', 'sentence'], 'grade.': ['again', 'hard', 'good', 'easy'],
    'dictation.s.': ['ok', 'accent', 'near', 'wrong', 'miss', 'extra'],
    'preset.': ['default', 'highContrast', 'large', 'readable'],
    'progress.': ['fresh', 'learning', 'young', 'mature'], 'player.view.': ['both', 'primary', 'secondary'],
  };
  for (const [prefix, names] of Object.entries(families)) for (const n of names) assert.ok(`${prefix}${n}` in messages.en, `${prefix}${n}`);
  for (const id of ['default', 'highContrast', 'large', 'readable']) assert.ok(`preset.${id}.hint` in messages.en);
  for (const k of ['settings.clearStats', 'settings.resetSrs']) for (const s of ['confirm', 'done']) assert.ok(`${k}.${s}` in messages.en);
});

test('the pages never write HTML from strings', () => {
  assert.doesNotMatch(source, /\.innerHTML\s*=|insertAdjacentHTML|document\.write|outerHTML\s*=/);
  assert.doesNotMatch(source, /\beval\(|new Function\(/);
});
