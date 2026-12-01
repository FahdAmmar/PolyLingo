'use strict';
// UI tests for the 0.1 extension pages. They run the real page scripts in jsdom against an
// in-memory `chrome`. jsdom is a dev dependency; without it the suite is skipped.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { createFakeChrome, waitFor } = require('./helpers/fake-chrome.js');

let JSDOM;
let VirtualConsole;
try { ({ JSDOM, VirtualConsole } = require('jsdom')); } catch { JSDOM = null; }
const skip = JSDOM ? false : 'jsdom is not installed';
const root = process.env.PL_ROOT ? path.resolve(process.env.PL_ROOT) : path.join(__dirname, '..');

const DAY = 86_400_000;
const NOW = Date.now();
const wordEntry = { kind: 'word', text: 'Kaffee', language: 'de', sentence: 'Ich hätte gern einen Kaffee, bitte.', translation: "I'd like a coffee, please.", translationLanguage: 'en', note: '', videoId: 'dQw4w9WgXcQ', time: 12.4, createdAt: NOW - 3 * DAY };
const sentEntry = { kind: 'sentence', text: 'Das macht sechs Euro.', language: 'de', sentence: '', translation: "That's six euros.", translationLanguage: 'en', note: '', videoId: 'dQw4w9WgXcQ', time: 30, createdAt: NOW - 2 * DAY };

async function open(file, { seed = {}, sync = {}, chromeOptions, prepare } = {}) {
  const { chrome, state } = createFakeChrome(chromeOptions);
  for (const [k, v] of Object.entries(seed)) chrome.storage.local.data[k] = JSON.parse(JSON.stringify(v));
  for (const [k, v] of Object.entries(sync)) chrome.storage.sync.data[k] = JSON.parse(JSON.stringify(v));
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (e) => errors.push(e.detail ?? e.message));
  const dom = await JSDOM.fromFile(path.join(root, file), {
    runScripts: 'dangerously', resources: 'usable', pretendToBeVisual: true, virtualConsole,
    beforeParse(window) {
      window.chrome = chrome;
      window.confirm = () => true;
      window.print = () => { window.__printed = true; };
      window.HTMLElement.prototype.scrollIntoView = () => {};
      window.HTMLMediaElement.prototype.play = function () { this.__played = true; return Promise.resolve(); };
      window.HTMLMediaElement.prototype.pause = function () { this.__paused = true; };
      window.__blobs = [];
      window.URL.createObjectURL = (blob) => { window.__blobs.push(blob); return `blob:test/${window.__blobs.length}`; };
      window.URL.revokeObjectURL = () => {};
      window.HTMLAnchorElement.prototype.click = function () { window.__downloads = [...(window.__downloads ?? []), this.download]; };
      window.addEventListener('error', (e) => errors.push(e.error ?? e.message));
      prepare?.(window);
    },
  });
  await new Promise((resolve) => (dom.window.document.readyState === 'complete' ? resolve() : dom.window.addEventListener('load', resolve)));
  return { dom, window: dom.window, document: dom.window.document, chrome, state, errors };
}
const $ = (doc, sel) => doc.querySelector(sel);
const $$ = (doc, sel) => [...doc.querySelectorAll(sel)];
const text = (el) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();
const readBlob = (window, blob) => new Promise((resolve, reject) => { const r = new window.FileReader(); r.onload = () => resolve(r.result); r.onerror = reject; r.readAsText(blob); });
const seedVocab = { 'polylingo.vocab.w:de:kaffee': wordEntry, 'polylingo.vocab.s:de:dQw4w9WgXcQ:30000': sentEntry };
const route = async (page, tab) => { page.window.location.hash = tab; await waitFor(() => $(page.document, `#tab-${tab}[aria-selected="true"]`), { label: `tab ${tab}` }); };

test('hub: empty review tab explains how to save words', { skip }, async () => {
  const p = await open('hub/hub.html');
  await waitFor(() => $(p.document, '.empty'), { label: 'empty state' });
  assert.match(text($(p.document, '.empty')), /Click any word/);
  assert.deepEqual(p.errors, []);
});

test('hub: recall session — cloze front, answer, grade buttons with intervals, schedule and stats saved', { skip }, async () => {
  const p = await open('hub/hub.html', { seed: seedVocab });
  await waitFor(() => $$(p.document, '.metric').length === 3, { label: 'review metrics' });
  assert.equal(text($$(p.document, '.metric b')[1]), '2', 'two new cards');
  $$(p.document, 'button').find((b) => text(b) === 'Start').click();
  const q = await waitFor(() => $(p.document, '.q-text'), { label: 'first card' });
  assert.match(text(q), /einen _+, bitte\./, 'the word is blanked out');
  $$(p.document, 'button').find((b) => text(b) === 'Show answer').click();
  await waitFor(() => $(p.document, '.answer .word'), { label: 'answer' });
  assert.equal(text($(p.document, '.answer .word')), 'Kaffee');
  assert.equal(text($(p.document, '.answer mark')), 'Kaffee');
  const grades = $$(p.document, '.grades button');
  assert.deepEqual(grades.map((b) => b.dataset.g), ['again', 'hard', 'good', 'easy']);
  assert.match(text(grades[0]), /1m/);
  assert.match(text(grades[2]), /10m/);
  p.document.dispatchEvent(new p.window.KeyboardEvent('keydown', { key: '3', bubbles: true }));
  await waitFor(() => p.chrome.storage.local.data['polylingo.srs'], { label: 'srs saved' });
  const srs = p.chrome.storage.local.data['polylingo.srs'];
  assert.equal(srs.cards['w:de:kaffee'].phase === 'learn' || srs.cards['s:de:dQw4w9WgXcQ:30000'].phase === 'learn', true);
  await waitFor(() => p.chrome.storage.local.data['polylingo.stats']?.days, { label: 'stats' });
  const day = Object.values(p.chrome.storage.local.data['polylingo.stats'].days)[0];
  assert.equal(day.reviews, 1);
  assert.equal($$(p.document, '.grades').length <= 1, true, 'old keyboard handlers do not stack up');
  assert.deepEqual(p.errors, []);
});

test('hub: keyboard shortcuts do not grade a card twice', { skip }, async () => {
  const p = await open('hub/hub.html', { seed: { 'polylingo.vocab.w:de:kaffee': wordEntry } });
  await waitFor(() => $$(p.document, 'button').find((b) => text(b) === 'Start'));
  $$(p.document, 'button').find((b) => text(b) === 'Start').click();
  await waitFor(() => $(p.document, '.q-text'));
  p.document.dispatchEvent(new p.window.KeyboardEvent('keydown', { key: ' ', bubbles: true }));
  await waitFor(() => $(p.document, '.grades button'));
  p.document.dispatchEvent(new p.window.KeyboardEvent('keydown', { key: '4', bubbles: true }));
  p.document.dispatchEvent(new p.window.KeyboardEvent('keydown', { key: '4', bubbles: true }));
  await waitFor(() => p.chrome.storage.local.data['polylingo.srs']);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(p.chrome.storage.local.data['polylingo.srs'].cards['w:de:kaffee'].reps, 1);
});

test('hub: dictation session — type, check, diff with statuses, accuracy, suggested grade', { skip }, async () => {
  const p = await open('hub/hub.html', { seed: { 'polylingo.vocab.s:de:dQw4w9WgXcQ:30000': sentEntry, 'polylingo.hub': { mode: 'dictation', newLimit: 10 } } });
  await waitFor(() => $$(p.document, 'button').find((b) => text(b) === 'Start'));
  $$(p.document, 'button').find((b) => text(b) === 'Start').click();
  const area = await waitFor(() => $(p.document, 'textarea'), { label: 'dictation input' });
  assert.ok($$(p.document, 'button').some((b) => /Play original clip/.test(text(b))), 'a saved YouTube sentence offers its clip');
  area.value = 'das macht sehr sechs euro';
  $$(p.document, 'button').find((b) => /^Check/.test(text(b))).click();
  await waitFor(() => $(p.document, '.diff'), { label: 'diff' });
  const statuses = $$(p.document, '.tok').map((t) => t.dataset.s);
  assert.deepEqual(statuses, ['ok', 'ok', 'extra', 'ok', 'ok']);
  assert.match(text($$(p.document, '[role=status]').find((n) => /Accuracy/.test(text(n)))), /Accuracy: \d+%/);
  const suggested = $(p.document, '.grades button[data-suggested]');
  assert.ok(suggested, 'a grade is suggested');
  assert.equal(area.readOnly, true);
  suggested.click();
  await waitFor(() => p.chrome.storage.local.data['polylingo.stats']?.days);
  assert.equal(Object.values(p.chrome.storage.local.data['polylingo.stats'].days)[0].dictations, 1);
  assert.deepEqual(Object.keys(p.chrome.storage.local.data['polylingo.srs'].cards), ['s:de:dQw4w9WgXcQ:30000#dictation'], 'dictation has its own schedule, separate from recall');
});

test('hub: progress tab shows streak, today and an accessible table', { skip }, async () => {
  const today = new Date();
  const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const yesterday = new Date(today.getTime() - DAY);
  const stats = { v: 1, days: { [key(today)]: { ms: 600000, words: 2, sentences: 1, replays: 4, reviews: 3, dictations: 0 }, [key(yesterday)]: { ms: 120000, words: 0, sentences: 0, replays: 0, reviews: 1, dictations: 0 } } };
  const p = await open('hub/hub.html', { seed: { ...seedVocab, 'polylingo.stats': stats } });
  await route(p, 'progress');
  await waitFor(() => $$(p.document, '.metric').length === 6, { label: 'progress metrics' });
  const values = $$(p.document, '.metric b').map(text);
  assert.deepEqual(values, ['2', '2', '10', '3', '3', '4']);
  assert.equal($$(p.document, 'table.sr-only tbody tr').length, 14);
  assert.deepEqual(p.errors, []);
});

test('hub: library exports Anki files with the right header, and builds a worksheet', { skip }, async () => {
  const p = await open('hub/hub.html', { seed: seedVocab });
  await route(p, 'library');
  await waitFor(() => $$(p.document, 'button').find((b) => /^Basic cards/.test(text(b))), { label: 'library buttons' });
  $$(p.document, 'button').find((b) => /^Cloze cards \(1\)/.test(text(b))).click();
  assert.deepEqual(p.window.__downloads, ['polylingo-anki-cloze.txt']);
  const out = await readBlob(p.window, p.window.__blobs[0]);
  assert.match(out, /^#separator:tab\n#html:true\n#notetype:Cloze\n#deck:PolyLingo/);
  assert.match(out, /\{\{c1::Kaffee\}\}/);
  $$(p.document, 'button').find((b) => /^Create worksheet/.test(text(b))).click();
  await waitFor(() => p.document.getElementById('sheet'), { label: 'worksheet' });
  assert.match(text(p.document.getElementById('sheet')), /einen _+, bitte\./);
  assert.match(text(p.document.getElementById('sheet')), /Answer key/);
  $$(p.document, 'button').find((b) => /Print/.test(text(b))).click();
  assert.equal(p.window.__printed, true);
  await route(p, 'review');
  assert.equal(p.document.getElementById('sheet'), null, 'leaving the tab removes the print sheet');
});

test('hub: appearance applies a preset to the stored settings without touching other fields', { skip }, async () => {
  const settings = { version: 1, primaryLanguage: 'de', secondaryLanguage: 'ar', primary: { fontSize: 18 }, secondary: {}, timing: { primaryOffsetMs: 150 } };
  const p = await open('hub/hub.html', { sync: { 'polylingo.settings': settings } });
  await route(p, 'appearance');
  await waitFor(() => $$(p.document, '.presets article').length === 4, { label: 'presets' });
  assert.match(text($$(p.document, '.presets .chip')[1]), /AAA/);
  $$(p.document, '.presets article')[1].querySelector('button').click();
  await waitFor(() => p.chrome.storage.sync.data['polylingo.settings'].primary.fontSize === 24, { label: 'preset applied' });
  const next = p.chrome.storage.sync.data['polylingo.settings'];
  assert.equal(next.primaryLanguage, 'de');
  assert.deepEqual(next.timing, { primaryOffsetMs: 150 });
  assert.equal(next.secondary.textColor, '#ffe066');
});

test('hub: dictionary switch asks for the optional permission and stays off when it is refused', { skip }, async () => {
  const granted = await open('hub/hub.html');
  await route(granted, 'settings');
  await waitFor(() => granted.document.getElementById('dict'), { label: 'settings' });
  granted.document.getElementById('dict').click();
  await waitFor(() => granted.chrome.storage.local.data['polylingo.extras']?.dictionary === true, { label: 'dictionary on' });
  assert.deepEqual(JSON.parse(JSON.stringify(granted.state.requested)), [{ origins: ['https://*.wiktionary.org/*'] }]);
  granted.document.getElementById('dict').click();
  await waitFor(() => granted.chrome.storage.local.data['polylingo.extras'].dictionary === false, { label: 'dictionary off' });
  assert.equal(granted.state.removed.length, 1, 'turning it off gives the permission back');

  const denied = await open('hub/hub.html', { chromeOptions: { grantOnRequest: false } });
  await route(denied, 'settings');
  await waitFor(() => denied.document.getElementById('dict'));
  denied.document.getElementById('dict').click();
  await waitFor(() => denied.chrome.storage.local.data['polylingo.extras'], { label: 'extras saved' });
  assert.equal(denied.chrome.storage.local.data['polylingo.extras'].dictionary, false);
  assert.equal(denied.document.getElementById('dict').checked, false);
});

test('hub: resetting the schedule and the statistics asks first and removes only those keys', { skip }, async () => {
  const p = await open('hub/hub.html', { seed: { ...seedVocab, 'polylingo.srs': { v: 1, cards: {}, daily: { date: '', newDone: 0 } }, 'polylingo.stats': { v: 1, days: {} } } });
  await route(p, 'settings');
  await waitFor(() => $$(p.document, 'button').find((b) => text(b) === 'Reset review schedule'));
  $$(p.document, 'button').find((b) => text(b) === 'Reset review schedule').click();
  $$(p.document, 'button').find((b) => text(b) === 'Clear progress statistics').click();
  await waitFor(() => !('polylingo.srs' in p.chrome.storage.local.data) && !('polylingo.stats' in p.chrome.storage.local.data), { label: 'keys removed' });
  assert.ok('polylingo.vocab.w:de:kaffee' in p.chrome.storage.local.data, 'saved words are untouched');
});

test('hub: Arabic interface is right-to-left with Arabic labels', { skip }, async () => {
  const p = await open('hub/hub.html', { sync: { 'polylingo.settings': { uiLanguage: 'ar', theme: 'light' } } });
  await waitFor(() => $(p.document, '#tabs button'));
  assert.equal(p.document.documentElement.dir, 'rtl');
  assert.equal(p.document.documentElement.dataset.theme, 'light');
  assert.equal(text($(p.document, '#tabs button')), 'المراجعة');
});

test('welcome page: choosing the pair saves it and the last step links to practice', { skip }, async () => {
  const p = await open('onboarding/onboarding.html', { sync: { 'polylingo.settings': { version: 1, primaryLanguage: 'en', secondaryLanguage: 'de', theme: 'dark' } } });
  await waitFor(() => p.document.getElementById('a'), { label: 'step 1' });
  p.document.getElementById('a').value = 'fr';
  p.document.getElementById('a').dispatchEvent(new p.window.Event('change'));
  $$(p.document, '.swap')[0].click();
  assert.equal(p.document.getElementById('a').value, 'de');
  $$(p.document, 'button').find((b) => text(b) === 'Next').click();
  await waitFor(() => p.chrome.storage.sync.data['polylingo.settings'].primaryLanguage === 'de', { label: 'pair saved' });
  const saved = p.chrome.storage.sync.data['polylingo.settings'];
  assert.equal(saved.secondaryLanguage, 'fr');
  assert.equal(saved.theme, 'dark');
  $$(p.document, 'button').find((b) => text(b) === 'Next').click();
  await waitFor(() => $$(p.document, 'kbd').length === 4, { label: 'shortcuts step' });
  assert.deepEqual($$(p.document, 'kbd').map(text), ['A', 'D', 'S', 'R']);
  assert.ok($$(p.document, 'a').some((a) => a.getAttribute('href') === '../hub/hub.html'));
});

const SRT_A = '1\n00:00:01,000 --> 00:00:03,000\nGuten Morgen!\n\n2\n00:00:04,000 --> 00:00:06,000\nIch hätte gern einen Kaffee.\n';
const SRT_B = '1\n00:00:01,000 --> 00:00:03,000\nGood morning!\n\n2\n00:00:04,000 --> 00:00:06,000\nI would like a coffee.\n';
const fakeFile = (name, content) => ({ name, size: content.length, arrayBuffer: async () => new TextEncoder().encode(content).buffer });

test('local player: files in, transcript out, click a word, save it in the shared vocabulary', { skip }, async () => {
  const p = await open('player/player.html', { sync: { 'polylingo.settings': { version: 1, primaryLanguage: 'de', secondaryLanguage: 'en', theme: 'dark' } } });
  const pick = (id, file) => Object.defineProperty(p.document.getElementById(id), 'files', { value: [file], configurable: true });
  await waitFor(() => p.document.getElementById('video'), { label: 'setup' });
  $$(p.document, 'button').find((b) => text(b) === 'Start watching').click();
  await waitFor(() => $(p.document, '[role=alert]:not([hidden])'), { label: 'validation message' });
  assert.match(text($(p.document, '[role=alert]')), /Choose a video file/);
  pick('video', { name: 'clip.mp4', size: 10 });
  pick('subA', fakeFile('de.srt', SRT_A));
  pick('subB', fakeFile('en.srt', SRT_B));
  $$(p.document, 'button').find((b) => text(b) === 'Start watching').click();
  await waitFor(() => $$(p.document, '.scene').length === 2, { label: 'transcript' });
  assert.match(text($$(p.document, '.scene')[1]), /Ich hätte gern einen Kaffee\./);
  const video = $(p.document, 'video');
  Object.defineProperty(video, 'currentTime', { value: 4.5, writable: true, configurable: true });
  video.dispatchEvent(new p.window.Event('timeupdate'));
  await waitFor(() => $$(p.document, '.lines .w').some((w) => text(w) === 'Kaffee'), { label: 'clickable words' });
  assert.equal($$(p.document, '.scene')[1].getAttribute('aria-current'), 'true');
  $$(p.document, '.lines .w').find((w) => text(w) === 'Kaffee').click();
  await waitFor(() => !$(p.document, '.wordcard').hidden, { label: 'word card' });
  assert.equal(video.__paused, true, 'opening the card pauses the video');
  $$(p.document, '.wordcard button').find((b) => text(b) === 'Save word').click();
  await waitFor(() => p.chrome.storage.local.data['polylingo.vocab.w:de:kaffee'], { label: 'word saved' });
  const saved = p.chrome.storage.local.data['polylingo.vocab.w:de:kaffee'];
  assert.equal(saved.sentence, 'Ich hätte gern einen Kaffee.');
  assert.equal(saved.translation, 'I would like a coffee.');
  assert.equal(saved.translationLanguage, 'en');
  assert.equal(saved.videoId, '');
  $$(p.document, '.wordcard button').find((b) => text(b) === 'Define').click();
  await waitFor(() => /Turn on the dictionary/.test(text($(p.document, '.wordcard'))), { label: 'dictionary hint' });
  const search = $(p.document, 'input[type=search]');
  search.value = 'morgen';
  search.dispatchEvent(new p.window.Event('input'));
  assert.deepEqual($$(p.document, '.scene').map((s) => s.hidden), [false, true]);
  assert.deepEqual(p.errors, []);
});

test('local player: a subtitle file with no cues is rejected with a clear message', { skip }, async () => {
  const p = await open('player/player.html');
  await waitFor(() => p.document.getElementById('video'));
  const pick = (id, file) => Object.defineProperty(p.document.getElementById(id), 'files', { value: [file], configurable: true });
  pick('video', { name: 'clip.mp4', size: 10 });
  pick('subA', fakeFile('bad.srt', 'not a subtitle file'));
  $$(p.document, 'button').find((b) => text(b) === 'Start watching').click();
  await waitFor(() => $(p.document, '[role=alert]:not([hidden])'), { label: 'error' });
  assert.match(text($(p.document, '[role=alert]')), /no subtitles found/);
});

test('hub: tabs follow the ARIA tab pattern — one tab stop, arrow keys move and activate, direction-aware', { skip }, async () => {
  const p = await open('hub/hub.html', { sync: { 'polylingo.settings': { uiLanguage: 'ar' } } });
  await waitFor(() => $(p.document, '#tab-review[aria-selected="true"]'), { label: 'first tab' });
  const tabs = $$(p.document, '[role=tab]');
  assert.deepEqual(tabs.map((t) => t.tabIndex), [0, -1, -1, -1, -1], 'roving tabindex');
  assert.ok(tabs.every((t) => t.getAttribute('aria-controls') === 'panel'));
  tabs[0].focus();
  tabs[0].dispatchEvent(new p.window.KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
  await waitFor(() => $(p.document, '#tab-progress[aria-selected="true"]'), { label: 'ArrowLeft moves forward in an RTL page' });
  p.document.activeElement.dispatchEvent(new p.window.KeyboardEvent('keydown', { key: 'End', bubbles: true }));
  await waitFor(() => $(p.document, '#tab-settings[aria-selected="true"]'), { label: 'End' });
  assert.equal(p.document.activeElement.id, 'tab-settings');
});
