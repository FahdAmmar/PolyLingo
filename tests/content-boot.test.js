'use strict';
// Boots the real content-script chain (manifest order, content.js last) in jsdom on a fake YouTube
// watch page, with an in-memory `chrome`. Checks the 0.1 wiring end to end: extras, channel pairs,
// auto-caption grouping, and the word card's pronounce/define actions.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createFakeChrome, waitFor } = require('./helpers/fake-chrome.js');

let JSDOM;
let VirtualConsole;
try { ({ JSDOM, VirtualConsole } = require('jsdom')); } catch { JSDOM = null; }
const skip = JSDOM ? false : 'jsdom is not installed';
// PL_ROOT=dist/chrome runs the same tests against the minified, bundled package.
const root = process.env.PL_ROOT ? path.resolve(process.env.PL_ROOT) : path.join(__dirname, '..');
const bundled = chain0(root);
function chain0(r) { return JSON.parse(fs.readFileSync(path.join(r, 'manifest.json'), 'utf8')).content_scripts.find((c) => c.js.some((f) => f === 'content.js' || f === 'content.bundle.js')).js.length === 1; }
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const chain = manifest.content_scripts.find((c) => c.js.some((f) => f === 'content.js' || f === 'content.bundle.js')).js;

const CH = 'UC' + 'z'.repeat(22);
const VIDEO = 'dQw4w9WgXcQ';
const trackUrl = (lang, extra = '') => `https://www.youtube.com/api/timedtext?v=${VIDEO}&lang=${lang}${extra}`;

async function boot({ sync = {}, local = {}, chromeOptions } = {}) {
  const { chrome, state } = createFakeChrome(chromeOptions);
  for (const [k, v] of Object.entries(sync)) chrome.storage.sync.data[k] = v;
  for (const [k, v] of Object.entries(local)) chrome.storage.local.data[k] = v;
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', (e) => errors.push(String(e.detail ?? e.message)));
  const dom = new JSDOM(`<!doctype html><html><body><div id="movie_player" class="html5-video-player"><div class="html5-video-container"><video></video></div><div class="ytp-right-controls"><button class="ytp-settings-button"></button></div></div></body></html>`, {
    url: `https://www.youtube.com/watch?v=${VIDEO}`, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole,
  });
  const w = dom.window;
  w.chrome = chrome;
  const roots = [];
  const attach = w.Element.prototype.attachShadow;
  w.Element.prototype.attachShadow = function (init) { const r = attach.call(this, { ...init, mode: 'open' }); roots.push(r); return r; };
  const listeners = [];
  chrome.runtime.onMessage = { addListener: (fn) => listeners.push(fn), removeListener: (fn) => listeners.splice(listeners.indexOf(fn), 1) };
  chrome.runtime.sendMessage = (message, cb) => { state.sent = [...(state.sent ?? []), message]; (state.respond ? state.respond(message) : Promise.resolve(undefined)).then((r) => cb?.(r)); };
  w.HTMLMediaElement.prototype.play = () => Promise.resolve();
  w.HTMLMediaElement.prototype.pause = () => {};
  w.addEventListener('error', (e) => errors.push(String(e.error ?? e.message)));
  w.__toMain = [];
  w.document.addEventListener('polylingo:to-main', (e) => w.__toMain.push(JSON.parse(e.detail)));
  const spoken = [];
  w.speechSynthesis = { cancel() {}, speak: (u) => spoken.push(u), getVoices: () => [] };
  w.SpeechSynthesisUtterance = function (t) { this.text = t; };
  for (const file of chain) dom.window.eval(fs.readFileSync(path.join(root, file), 'utf8') + `\n//# sourceURL=${file}`);
  const video = w.document.querySelector('video');
  let time = 0;
  Object.defineProperty(video, 'currentTime', { get: () => time, set: (v) => { time = v; }, configurable: true });
  const at = (seconds) => { time = seconds; video.dispatchEvent(new w.Event('timeupdate')); video.dispatchEvent(new w.Event('seeking')); };
  const command = (name) => listeners.forEach((l) => l({ type: 'polylingo/command', command: name }, { id: chrome.runtime.id }, () => {}));
  return { dom, w, chrome, state, errors, spoken, roots, video, at, command, listeners, root: () => roots[0] };
}

const json3 = (events) => JSON.stringify({ events: events.map(([start, dur, text]) => ({ tStartMs: start, dDurationMs: dur, segs: [{ utf8: text }] })) });
const send = (w, message) => w.document.dispatchEvent(new w.CustomEvent('polylingo:from-main', { detail: JSON.stringify(message) }));
const tracklist = (extra = {}) => ({ type: 'tracklist', data: { videoId: VIDEO, tracks: [{ languageCode: 'de', kind: 'asr', name: 'German (auto-generated)', baseUrl: trackUrl('de', '&kind=asr'), isTranslatable: true }], translationLanguages: ['en'], ...extra } });

test('the whole content chain boots without errors and exposes the 0.1 hooks', { skip }, async () => {
  const p = await boot({ sync: { 'polylingo.settings': { version: 1, primaryLanguage: 'de', secondaryLanguage: 'en' } } });
  await waitFor(() => p.w.__toMain.some((m) => m.type === 'request-tracklist'), { label: 'content.js asks the page for the track list' });
  assert.equal(typeof p.w.PolyLingoFeatures.extras.get, 'function');
  assert.equal(typeof p.w.PolyLingoFeatures.wordTools.speak, 'function');
  assert.equal(p.w.PolyLingoFeatures.extras.get().smartAsr, true);
  assert.deepEqual(p.errors, []);
});

test('manifest order: every feature is loaded before the script that uses it', { skip: bundled ? 'bundled package: order is fixed by the build' : false }, () => {
  const at = (f) => chain.indexOf(f);
  assert.ok(at('features/boot-extras.js') > at('features/channel-pairs.js'));
  assert.ok(at('features/boot-extras.js') > at('features/stats.js'));
  assert.ok(at('features/boot-extras.js') > at('features/lookup-service.js'));
  assert.ok(at('features/boot-extras.js') > at('features/extras-store.js'));
  assert.equal(at('content.js'), chain.length - 1, 'content.js is last');
  assert.ok(at('features/boot-extras.js') < at('content.js'));
});

test('channel pairs: a remembered pair is restored when the page reports its channel', { skip }, async () => {
  const p = await boot({
    sync: { 'polylingo.settings': { version: 1, primaryLanguage: 'en', secondaryLanguage: 'de', theme: 'dark' } },
    local: { 'polylingo.channels': { [CH]: { p: 'fr', s: 'ar', t: 1 } } },
  });
  await waitFor(() => p.w.__toMain.length > 0);
  send(p.w, tracklist({ channelId: CH }));
  await waitFor(() => p.chrome.storage.sync.data['polylingo.settings'].primaryLanguage === 'fr', { label: 'pair restored' });
  assert.equal(p.chrome.storage.sync.data['polylingo.settings'].secondaryLanguage, 'ar');
  assert.equal(p.chrome.storage.sync.data['polylingo.settings'].theme, 'dark');
  assert.deepEqual(p.errors, []);
});

test('a tracklist without a channel id (older page script) changes nothing and breaks nothing', { skip }, async () => {
  const p = await boot({ sync: { 'polylingo.settings': { version: 1, primaryLanguage: 'en', secondaryLanguage: 'de' } }, local: { 'polylingo.channels': { [CH]: { p: 'fr', s: 'ar', t: 1 } } } });
  await waitFor(() => p.w.__toMain.length > 0);
  send(p.w, tracklist());
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(p.chrome.storage.sync.data['polylingo.settings'].primaryLanguage, 'en');
  assert.deepEqual(p.errors, []);
});

test('progress: saving a word anywhere counts once, replays are counted from the page event', { skip }, async () => {
  const p = await boot({ sync: { 'polylingo.settings': { version: 1 } } });
  await waitFor(() => p.w.__toMain.length > 0);
  await p.chrome.storage.local.set({ 'polylingo.vocab.w:de:haus': { kind: 'word', text: 'Haus', language: 'de' } });
  p.w.document.dispatchEvent(new p.w.CustomEvent('polylingo:stat', { detail: 'replay' }));
  p.w.document.dispatchEvent(new p.w.CustomEvent('polylingo:stat', { detail: 'something-else' }));
  const days = await waitFor(() => { const d = p.chrome.storage.local.data['polylingo.stats']?.days; return d && Object.values(d)[0].replays === 1 ? d : null; }, { label: 'stats written' });
  const day = Object.values(days)[0];
  assert.equal(day.words, 1);
  assert.equal(day.replays, 1);
});

test('the player-weight check: the 0.1 additions stay small', () => {
  const size = (f) => fs.statSync(path.join(root, f)).size;
  const added = ['features/extras-store.js', 'features/stats.js', 'features/lookup-service.js', 'features/channel-pairs.js', 'features/boot-extras.js'].reduce((s, f) => s + size(f), 0);
  assert.ok(added < 45_000, `content-script additions are ${added} bytes before minification`);
});

const ASR = [[0, 2000, 'ich hätte gern'], [2000, 2000, 'einen Kaffee bitte'], [6000, 2000, 'danke schön']];
const TRANSLATED = [[0, 4000, 'I would like a coffee please'], [6000, 2000, 'thank you']];
const SETTINGS = { 'polylingo.settings': { version: 1, primaryLanguage: 'de', secondaryLanguage: 'en' } };

async function withCaptions(options = {}) {
  const p = await boot({ sync: SETTINGS, ...options });
  await waitFor(() => p.w.__toMain.length > 0);
  send(p.w, tracklist());
  send(p.w, { type: 'capture', data: { videoId: VIDEO, lang: 'de', tlang: null, kind: 'asr', url: trackUrl('de', '&kind=asr'), body: json3(ASR) } });
  send(p.w, { type: 'capture', data: { videoId: VIDEO, lang: 'de', tlang: 'en', kind: 'asr', url: trackUrl('de', '&kind=asr&tlang=en'), body: json3(TRANSLATED) } });
  await new Promise((r) => setTimeout(r, 150));
  p.at(1);
  await waitFor(() => p.root()?.querySelectorAll('.line .w').length > 0, { label: 'captions on screen' });
  return p;
}

test('auto captions: fragments are grouped into one scene, so “next scene” skips the whole sentence', { skip }, async () => {
  const p = await withCaptions();
  p.command('next-scene');
  await waitFor(() => p.video.currentTime > 3, { label: 'seek' });
  assert.ok(p.video.currentTime >= 6 && p.video.currentTime < 6.1, `jumped to ${p.video.currentTime}`);
  assert.deepEqual(p.errors, []);
});

test('auto captions: with the setting off the fragments stay separate scenes', { skip }, async () => {
  const p = await withCaptions({ local: { 'polylingo.extras': { version: 1, smartAsr: false } } });
  await waitFor(() => p.w.PolyLingoFeatures.extras.get().smartAsr === false, { label: 'extras loaded' });
  p.command('next-scene');
  await waitFor(() => p.video.currentTime > 1.5, { label: 'seek' });
  assert.ok(p.video.currentTime >= 2 && p.video.currentTime < 2.1, `jumped to ${p.video.currentTime}`);
});

function clickWord(p, word) {
  const span = [...p.root().querySelectorAll('.line .w')].find((x) => x.textContent === word);
  assert.ok(span, `word “${word}” is on screen`);
  span.dispatchEvent(new p.w.MouseEvent('click', { bubbles: true, composed: true, cancelable: true }));
}
const cardButton = (p, label) => [...p.root().querySelectorAll('.card button')].find((b) => b.textContent.trim() === label);

test('word card: opens on a word click and offers Pronounce and Define next to the old buttons', { skip }, async () => {
  const p = await withCaptions();
  clickWord(p, 'gern');
  await waitFor(() => cardButton(p, 'Save word'), { label: 'card with its buttons' });
  const labels = [...p.root().querySelectorAll('.card button')].map((b) => b.textContent.trim());
  for (const wanted of ['Save word', 'Save sentence', 'Pronounce', 'Define', 'Copy', 'Replay']) assert.ok(labels.includes(wanted), `${wanted} in ${labels}`);
  assert.equal(p.root().querySelector('.card .def')?.parentElement.hidden, true, 'no definition area until asked');
  assert.deepEqual(p.errors, []);
});

test('word card: Pronounce speaks the word in its language; without a voice engine it says so', { skip }, async () => {
  const p = await withCaptions();
  clickWord(p, 'gern');
  await waitFor(() => cardButton(p, 'Pronounce'));
  cardButton(p, 'Pronounce').click();
  assert.equal(p.spoken.length, 1);
  assert.equal(p.spoken[0].text, 'gern');
  assert.equal(p.spoken[0].lang, 'de');
  p.w.speechSynthesis = undefined;
  cardButton(p, 'Pronounce').click();
  await waitFor(() => /No voice/.test(p.root().querySelector('.card .msg').textContent), { label: 'no-voice message' });
});

test('word card: Define without the dictionary explains how to turn it on and sends nothing', { skip }, async () => {
  const p = await withCaptions();
  clickWord(p, 'gern');
  await waitFor(() => cardButton(p, 'Define'));
  cardButton(p, 'Define').click();
  await waitFor(() => /Turn on the dictionary/.test(p.root().querySelector('.card .msg').textContent), { label: 'hint' });
  assert.equal((p.state.sent ?? []).filter((m) => m.type === 'polylingo/define').length, 0);
});

test('word card: Define with the dictionary on shows the definition and escapes it as text', { skip }, async () => {
  const p = await withCaptions({ local: { 'polylingo.extras': { version: 1, dictionary: true } } });
  p.state.respond = async (m) => (m.type === 'polylingo/define' ? { ok: true, source: 'wiktionary', host: 'en.wiktionary.org', items: [{ pos: 'Adverb', text: 'gladly <img src=x onerror=alert(1)>' }] } : undefined);
  await waitFor(() => p.w.PolyLingoFeatures.extras.get().dictionary === true, { label: 'extras loaded' });
  clickWord(p, 'gern');
  await waitFor(() => cardButton(p, 'Define'));
  cardButton(p, 'Define').click();
  await waitFor(() => p.root().querySelector('.card .def p'), { label: 'definition' });
  const entry = p.root().querySelector('.card .def p');
  assert.match(entry.textContent, /Adverb gladly <img src=x onerror=alert\(1\)>/);
  assert.equal(entry.querySelector('img'), null, 'definitions are text, never markup');
  const sent = p.state.sent.find((m) => m.type === 'polylingo/define');
  assert.deepEqual({ word: sent.word, language: sent.language, definitionLanguage: sent.definitionLanguage }, { word: 'gern', language: 'de', definitionLanguage: 'auto' });
});

test('word card: a failed lookup shows a calm message instead of an empty box', { skip }, async () => {
  const p = await withCaptions({ local: { 'polylingo.extras': { version: 1, dictionary: true } } });
  p.state.respond = async () => ({ ok: false, reason: 'network' });
  await waitFor(() => p.w.PolyLingoFeatures.extras.get().dictionary === true);
  clickWord(p, 'gern');
  await waitFor(() => cardButton(p, 'Define'));
  cardButton(p, 'Define').click();
  await waitFor(() => /Could not reach the dictionary/.test(p.root().querySelector('.card .msg').textContent), { label: 'offline message' });
});

test('status report flags auto-generated captions (the popup shows an “auto” badge for them)', { skip }, async () => {
  const p = await withCaptions();
  const report = await new Promise((resolve) => {
    for (const listener of p.listeners) listener({ type: 'polylingo/get-status' }, { id: p.chrome.runtime.id }, resolve);
  });
  assert.equal(report.primary.state, 'ready');
  assert.equal(report.primary.auto, true, 'the native auto-generated German track');
  assert.equal(report.secondary.auto, undefined, 'a translated track is not flagged');
});

test('status report ignores messages from other extensions', { skip }, async () => {
  const p = await withCaptions();
  let answered = false;
  for (const listener of p.listeners) listener({ type: 'polylingo/get-status' }, { id: 'someone-else' }, () => { answered = true; });
  assert.equal(answered, false);
});

// ---- language on/off: which of the two languages is drawn on the video ------------------------------
const lineShown = (p, role) => p.root().querySelector(`.slot[data-line="${role}"] .line`).hasAttribute('data-visible');
const withVisibility = (visibility, extra = {}) => withCaptions({
  sync: { 'polylingo.settings': { version: 1, primaryLanguage: 'de', secondaryLanguage: 'en', visibility } }, ...extra,
});

test('language on/off: both languages are drawn by default', { skip }, async () => {
  const p = await withCaptions();
  assert.equal(lineShown(p, 'primary'), true);
  assert.equal(lineShown(p, 'secondary'), true);
});

test('language on/off: with the second language off only the first is drawn, and nothing is built for the hidden one', { skip }, async () => {
  const p = await withVisibility({ primary: true, secondary: false });
  assert.equal(lineShown(p, 'primary'), true);
  assert.equal(lineShown(p, 'secondary'), false);
  assert.equal(p.root().querySelector('.slot[data-line="secondary"] .line').textContent, '', 'no text, so no word segmentation either');
  assert.match(p.root().querySelector('.slot[data-line="primary"] .line').textContent, /ich hätte gern/);
  assert.deepEqual(p.errors, []);
});

test('language on/off: with the first language off only the translation is drawn', { skip }, async () => {
  const p = await withVisibility({ primary: false, secondary: true });
  assert.equal(lineShown(p, 'primary'), false);
  assert.equal(lineShown(p, 'secondary'), true);
  assert.match(p.root().querySelector('.slot[data-line="secondary"] .line').textContent, /coffee/);
});

test('language on/off: changing it in the popup or settings takes effect at once, without waiting for the next subtitle', { skip }, async () => {
  const p = await withCaptions();
  const current = () => p.chrome.storage.sync.data['polylingo.settings'];
  await p.chrome.storage.sync.set({ 'polylingo.settings': { ...current(), visibility: { primary: false, secondary: true } } });
  await waitFor(() => !lineShown(p, 'primary') && lineShown(p, 'secondary'), { label: 'first language hidden' });
  await p.chrome.storage.sync.set({ 'polylingo.settings': { ...current(), visibility: { primary: true, secondary: true } } });
  await waitFor(() => lineShown(p, 'primary') && lineShown(p, 'secondary'), { label: 'both back' });
  assert.match(p.root().querySelector('.slot[data-line="primary"] .line').textContent, /ich hätte gern/, 'the line comes back with its text');
  assert.deepEqual(p.errors, []);
});

test('language on/off: a saved value with both off is treated as both on', { skip }, async () => {
  const p = await withVisibility({ primary: false, secondary: false });
  assert.equal(lineShown(p, 'primary'), true);
  assert.equal(lineShown(p, 'secondary'), true);
});

test('language on/off: a Focus display mode that keeps only the hidden language cannot leave the video empty', { skip }, async () => {
  const p = await withVisibility({ primary: true, secondary: false }, { local: { 'polylingo.focus': { view: 'secondary' } } });
  await waitFor(() => p.root().host.dataset.view, { label: 'display mode applied' });
  assert.equal(p.root().host.dataset.view, 'both', 'the mode falls back instead of hiding the one language that is on');
  assert.equal(lineShown(p, 'primary'), true);
});

test('language on/off: a Focus display mode that agrees with the setting is kept', { skip }, async () => {
  const p = await withVisibility({ primary: true, secondary: true }, { local: { 'polylingo.focus': { view: 'secondary' } } });
  await waitFor(() => p.root().host.dataset.view === 'secondary', { label: 'display mode applied' });
});

// ---- export: the layout chosen in the settings reaches the exported file ------------------------------
async function exportHtml(layout, { mode } = {}) {
  const settings = { version: 1, primaryLanguage: 'de', secondaryLanguage: 'en', ...(layout ? { exportLayout: layout } : {}) };
  const p = await withCaptions({ sync: { 'polylingo.settings': settings } });
  let blob = null;
  p.w.URL.createObjectURL = (b) => { blob = b; return 'blob:test'; };
  p.w.URL.revokeObjectURL = () => {};
  const root = p.root();
  root.querySelector('.fab').click();
  await waitFor(() => root.querySelector('[data-action="toggle"]'), { label: 'export entry in the menu' });
  root.querySelector('[data-action="toggle"]').click();
  if (mode) {
    const radio = await waitFor(() => root.querySelector(`input[type="radio"][value="${mode}"]`), { label: 'mode option' });
    radio.click();
  }
  root.querySelector('[data-action="html"]').click();
  await waitFor(() => blob, { label: 'the HTML file' });
  const text = await new Promise((resolve, reject) => {
    const reader = new p.w.FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
  return { p, text };
}

test('export: no layout chosen exports the original design', { skip }, async () => {
  const { text } = await exportHtml(undefined);
  assert.match(text, /<div class="sheet"[^>]*data-layout="stacked"/);
  assert.match(text, /<ol class="lines">/);
});

for (const layout of ['sequential', 'columns', 'practice']) {
  test(`export: the “${layout}” layout chosen in the settings is what gets exported`, { skip }, async () => {
    const { text } = await exportHtml(layout);
    assert.match(text, new RegExp(`<div class="sheet"[^>]*data-layout="${layout}"`));
    assert.match(text, /ich hätte gern/);
    assert.match(text, /I would like a coffee please/);
    const markers = { sequential: 'class="parts"', columns: '<table class="cols">', practice: 'class="c c2 ans"' };
    assert.ok(text.includes(markers[layout]), markers[layout]);
  });
}

test('export: a one-language export stays a single column whatever the layout setting says', { skip }, async () => {
  const { text } = await exportHtml('columns', { mode: 'primary' });
  assert.match(text, /<div class="sheet"[^>]*data-layout="stacked"/);
  assert.doesNotMatch(text, /<table class="cols">/);
  assert.doesNotMatch(text, /I would like a coffee please/);
});

// ---- export: the subtitle file (SRT) downloaded through the real panel ------------------------------
async function exportSrt(mode, settings = {}) {
  const base = { version: 1, primaryLanguage: 'de', secondaryLanguage: 'en', ...settings };
  const p = await withCaptions({ sync: { 'polylingo.settings': base } });
  let blob = null;
  const names = [];
  p.w.URL.createObjectURL = (b) => { blob = b; return 'blob:test'; };
  p.w.URL.revokeObjectURL = () => {};
  p.w.document.addEventListener('click', (e) => { if (e.target.download) names.push(e.target.download); }, true);
  const root = p.root();
  root.querySelector('.fab').click();
  await waitFor(() => root.querySelector('[data-action="toggle"]'), { label: 'export entry in the menu' });
  root.querySelector('[data-action="toggle"]').click();
  if (mode) (await waitFor(() => root.querySelector(`input[type="radio"][value="${mode}"]`), { label: 'mode option' })).click();
  root.querySelector('[data-action="srt"]').click();
  await waitFor(() => blob, { label: 'the SRT file' });
  const buffer = await new Promise((resolve, reject) => {
    const reader = new p.w.FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
  const bytes = new Uint8Array(buffer);
  return { p, bytes, names, type: blob.type, lines: new TextDecoder().decode(bytes).split('\r\n') };
}

test('srt: both languages — one file, the first language on top and its translation below, ASR fragments grouped', { skip }, async () => {
  const { bytes, lines, names, type } = await exportSrt();
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'UTF-8 byte-order mark');
  assert.deepEqual(lines, [
    '1', '00:00:00,000 --> 00:00:04,000', 'ich hätte gern einen Kaffee bitte', 'I would like a coffee please', '',
    '2', '00:00:06,000 --> 00:00:08,000', 'danke schön', 'thank you', '',
  ]);
  assert.deepEqual(names, [`${VIDEO} - de-en.srt`]);
  assert.match(type, /^application\/x-subrip/);
});

test('srt: first language only — its own cues, nothing of the translation', { skip }, async () => {
  const { lines, names } = await exportSrt('primary');
  const text = lines.join('\n');
  assert.match(text, /ich hätte gern/);
  assert.doesNotMatch(text, /coffee|thank you/);
  assert.equal(lines.filter((l) => l.includes('-->')).length, 3, 'the three German cues, not the grouped scenes');
  assert.deepEqual(names, [`${VIDEO} - de.srt`]);
});

test('srt: second language only — its own cues, nothing of the first language', { skip }, async () => {
  const { lines, names } = await exportSrt('secondary');
  assert.deepEqual(lines, ['1', '00:00:00,000 --> 00:00:04,000', 'I would like a coffee please', '', '2', '00:00:06,000 --> 00:00:08,000', 'thank you', '']);
  assert.deepEqual(names, [`${VIDEO} - en.srt`]);
});

test('srt: the timing offsets from the settings are in the file', { skip }, async () => {
  const { lines } = await exportSrt('secondary', { timing: { primaryOffsetMs: 0, secondaryOffsetMs: 1500 } });
  assert.deepEqual(lines.filter((l) => l.includes('-->')), ['00:00:01,500 --> 00:00:05,500', '00:00:07,500 --> 00:00:09,500']);
});

test('srt: hiding a language on the video does not take it out of the file', { skip }, async () => {
  const { lines } = await exportSrt(undefined, { visibility: { primary: true, secondary: false } });
  assert.ok(lines.includes('I would like a coffee please'));
  assert.ok(lines.includes('ich hätte gern einen Kaffee bitte'));
});

// ---- Focus reading without full screen (0.1.2) -------------------------------------------------

/** jsdom has no Fullscreen API: a tiny one, so the test can see whether anything asks for it. */
function fakeFullscreen(p) {
  const doc = p.w.document;
  const player = doc.getElementById('movie_player');
  const state = { requests: 0, exits: 0 };
  let element = null;
  // jsdom does not scroll; the reading panel's list does (a no-op here is enough).
  p.w.Element.prototype.scrollTo ??= function () {};
  p.w.Element.prototype.scrollIntoView ??= function () {};
  Object.defineProperty(doc, 'fullscreenElement', { get: () => element, configurable: true });
  player.requestFullscreen = () => { state.requests++; element = player; doc.dispatchEvent(new p.w.Event('fullscreenchange')); return Promise.resolve(); };
  doc.exitFullscreen = () => { state.exits++; element = null; doc.dispatchEvent(new p.w.Event('fullscreenchange')); return Promise.resolve(); };
  return { state, player, enter: () => player.requestFullscreen(), leave: () => doc.exitFullscreen() };
}
const focusOn = (p) => p.w.document.getElementById('movie_player').hasAttribute('data-polylingo-focus');
const key = (p, init) => p.w.document.body.dispatchEvent(new p.w.KeyboardEvent('keydown', { bubbles: true, composed: true, cancelable: true, ...init }));

test('focus reading: the toggle starts it inside the player and does NOT ask for full screen', { skip }, async () => {
  const p = await withCaptions();
  const fs = fakeFullscreen(p);
  p.command('toggle-focus-reading');
  await waitFor(() => focusOn(p), { label: 'focus on' });
  assert.equal(fs.state.requests, 0, 'no full-screen request');
  assert.equal(p.w.document.fullscreenElement, null);
  p.command('toggle-focus-reading');
  await waitFor(() => !focusOn(p), { label: 'focus off' });
  assert.equal(fs.state.requests, 0);
  assert.deepEqual(p.errors, []);
});

test('focus reading: the dock has a full-screen button that enters and leaves full screen, and focus survives both', { skip }, async () => {
  const p = await withCaptions();
  const fs = fakeFullscreen(p);
  p.command('toggle-focus-reading');
  await waitFor(() => focusOn(p), { label: 'focus on' });
  const button = p.root().querySelector('.dk-tool[data-tool="fullscreen"]');
  assert.ok(button, 'the full-screen button exists');
  assert.equal(button.getAttribute('aria-pressed'), 'false');
  button.click();
  assert.equal(fs.state.requests, 1);
  assert.equal(button.getAttribute('aria-pressed'), 'true', 'pressed while in full screen');
  assert.ok(focusOn(p));
  button.click();
  assert.equal(fs.state.exits, 1);
  assert.equal(button.getAttribute('aria-pressed'), 'false');
  assert.ok(focusOn(p), 'leaving full screen does not end focus reading');
  // The browser itself leaving full screen (Esc, YouTube's own button) is the same thing.
  fs.enter();
  fs.leave();
  assert.ok(focusOn(p));
  assert.deepEqual(p.errors, []);
});

test('focus reading: Escape leaves it outside full screen, but not in full screen, not while typing, not with the settings popover open', { skip }, async () => {
  const p = await withCaptions();
  const fs = fakeFullscreen(p);
  p.command('toggle-focus-reading');
  await waitFor(() => focusOn(p), { label: 'focus on' });

  fs.enter();
  key(p, { key: 'Escape' });
  assert.ok(focusOn(p), 'in full screen the browser owns Escape');
  fs.leave();

  p.root().querySelector('.dk-tool[data-tool="settings"]').click();
  assert.ok(p.root().querySelector('.dk-pop[data-open]'));
  key(p, { key: 'Escape' });
  assert.ok(focusOn(p), 'the popover is closed first by its own handler, focus reading stays');
  if (p.root().querySelector('.dk-pop[data-open]')) p.root().querySelector('.dk-tool[data-tool="settings"]').click();

  const input = p.root().querySelector('.dk-input');
  input.focus();
  input.dispatchEvent(new p.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true }));
  assert.ok(focusOn(p), 'typing in the search box');
  input.blur();

  key(p, { key: 'Escape' });
  assert.ok(!focusOn(p), 'plain Escape in the normal page ends it');
  assert.deepEqual(p.errors, []);
});

test('focus reading: Escape does nothing when focus reading is off', { skip }, async () => {
  const p = await withCaptions();
  key(p, { key: 'Escape' });
  assert.ok(!focusOn(p));
  assert.deepEqual(p.errors, []);
});
