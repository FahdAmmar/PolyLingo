'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { createPreviewControl, PREVIEW_CSS } = require('../features/preview-control.js');

const RESULT = (words, canMark = true) => ({
  rows: 3, tokens: 40, unique: 20, canMark,
  tokensBy: { new: 20, learning: 4, known: 16 }, uniqueBy: { new: 12, learning: 2, known: 6 },
  share: { new: 0.5, learning: 0.1, known: 0.4 },
  words: words.map((text, i) => ({ id: `w:de:${text.toLowerCase()}`, text, count: 5 - i, time: i, sentence: `Satz ${text}`, translation: '' })),
});
const setup = (handler) => {
  const dom = new JSDOM('<!doctype html><body></body>');
  const doc = dom.window.document;
  const requests = [];
  const control = createPreviewControl(doc, { onAction: async (r) => { requests.push(r); return handler(r, requests); } });
  doc.body.append(control.element);
  const q = (s) => control.element.querySelector(s);
  const settle = () => new Promise((r) => setTimeout(r, 20));
  return { dom, doc, control, requests, q, settle };
};

test('the button is disabled until subtitles are ready, and the text follows the language', () => {
  const { control, q } = setup(() => ({ ok: false }));
  control.update('en', { ready: false, key: 'v1' });
  assert.equal(q('.pv-run').disabled, true);
  assert.equal(q('.pv-run').textContent, 'Preview words');
  control.update('ar', { ready: true, key: 'v1' });
  assert.equal(q('.pv-run').disabled, false);
  assert.equal(q('.pv-run').textContent, 'معاينة الكلمات');
  assert.equal(control.element.dir, 'rtl');
});

test('analyze shows the summary, the bar with a text equivalent and one row per suggestion', async () => {
  const { control, q, settle } = setup(() => ({ ok: true, result: RESULT(['Kaffee', 'Brot']) }));
  control.update('en', { ready: true, key: 'v1' });
  q('.pv-run').click();
  await settle();
  assert.equal(q('.pv-sum').textContent, '40 words, 20 different. New to you: 12 different (50% of the words you will hear).');
  assert.equal(q('.pv-bar').getAttribute('aria-label'), 'Known 40%, on your list 10%, new 50%');
  assert.deepEqual([...control.element.querySelectorAll('.pv-w')].map((x) => x.textContent), ['Kaffee', 'Brot']);
  assert.equal(q('.pv-all').textContent, 'Save all 2');
  assert.equal(control.element.querySelector('button[data-action="save"]').getAttribute('aria-label'), 'Save to review list: Kaffee');
});

test('a save sends the id, then the list is analysed again without clearing the message', async () => {
  const { control, q, requests, settle } = setup((r, all) => {
    if (r.type === 'analyze') return { ok: true, result: RESULT(all.filter((x) => x.type === 'save-all').length === 0 ? ['Kaffee', 'Brot'] : ['Brot']) };
    return { ok: true, saved: 1 };
  });
  control.update('en', { ready: true, key: 'v1' });
  q('.pv-run').click();
  await settle();
  q('button[data-action="save-all"]').click();
  await settle();
  assert.deepEqual(requests.map((r) => r.type), ['analyze', 'save-all', 'analyze']);
  assert.equal(q('.pv-status').textContent, 'Saved 1 words to your review list.');
  assert.deepEqual([...control.element.querySelectorAll('.pv-w')].map((x) => x.textContent), ['Brot']);
  q('button[data-action="known"]').click();
  await settle();
  assert.deepEqual(requests.slice(-2).map((r) => r.type), ['known', 'analyze']);
  assert.equal(requests.at(-2).id, 'w:de:brot');
  assert.equal(q('.pv-status').textContent, 'Marked as known.');
});

test('failures are shown calmly and the buttons come back', async () => {
  const { control, q, settle } = setup(() => ({ ok: false, reason: 'notReady' }));
  control.update('en', { ready: true, key: 'v1' });
  q('.pv-run').click();
  await settle();
  assert.equal(q('.pv-status').textContent, 'The subtitles are not loaded yet.');
  assert.equal(q('.pv-status').hasAttribute('data-error'), true);
  assert.equal(q('.pv-run').disabled, false);
  assert.equal(q('.pv-result').hidden, true);
});

test('a thrown error does not leave the control busy', async () => {
  const original = console.error;
  console.error = () => {};
  try {
    const { control, q, settle } = setup(() => { throw new Error('boom'); });
    control.update('en', { ready: true, key: 'v1' });
    q('.pv-run').click();
    await settle();
    assert.equal(q('.pv-status').textContent, 'Something went wrong. Try again.');
    assert.equal(q('.pv-run').disabled, false);
  } finally {
    console.error = original;
  }
});

test('a new video clears the old result; the same video keeps it', async () => {
  const { control, q, settle } = setup(() => ({ ok: true, result: RESULT(['Kaffee']) }));
  control.update('en', { ready: true, key: 'v1' });
  q('.pv-run').click();
  await settle();
  control.update('ar', { ready: true, key: 'v1' });
  assert.equal(q('.pv-result').hidden, false);
  assert.match(q('.pv-sum').textContent, /^40 كلمة/);
  control.update('ar', { ready: true, key: 'v2' });
  assert.equal(q('.pv-result').hidden, true);
});

test('words are inserted as text, never as markup, and without a known store the ✓ is hidden', async () => {
  const { control, q, settle } = setup(() => ({ ok: true, result: RESULT(['<img src=x onerror=alert(1)>'], false) }));
  control.update('en', { ready: true, key: 'v1' });
  q('.pv-run').click();
  await settle();
  assert.equal(control.element.querySelectorAll('img').length, 0);
  assert.equal(q('.pv-w').textContent, '<img src=x onerror=alert(1)>');
  assert.equal(q('button[data-action="known"]').hidden, true);
});

test('no suggestions: the list and the save-all button are hidden and a message says why', async () => {
  const { control, q, settle } = setup(() => ({ ok: true, result: RESULT([]) }));
  control.update('en', { ready: true, key: 'v1' });
  q('.pv-run').click();
  await settle();
  assert.equal(q('.pv-all').hidden, true);
  assert.equal(q('.pv-status').textContent, 'No new words to suggest.');
  assert.ok(PREVIEW_CSS.includes('.pv-run'));
});
