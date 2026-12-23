'use strict';
// Language on/off (popup + settings) and the export-layout picker (settings).
// The popup and options page ship as built bundles, so the tests bundle the real files with esbuild and
// run them in jsdom with an in-memory `chrome`: what is checked is what the browser will run.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createFakeChrome, waitFor } = require('./helpers/fake-chrome.js');

let JSDOM;
let esbuild;
try { ({ JSDOM } = require('jsdom')); } catch { JSDOM = null; }
try { esbuild = require('esbuild'); } catch { esbuild = null; }
const skip = JSDOM && esbuild ? false : 'jsdom or esbuild is not installed';

const assets = path.join(__dirname, '..', 'assets');
const KEY = 'polylingo.settings';
const stored = (chrome) => chrome.storage.sync.data[KEY];

async function openPage(entry, { sync = {}, hash = '' } = {}) {
  const built = await esbuild.build({
    entryPoints: [path.join(assets, entry)], bundle: true, format: 'iife', write: false, platform: 'browser', logLevel: 'silent',
  });
  const { chrome } = createFakeChrome();
  chrome.storage.sync.data[KEY] = { version: 1, primaryLanguage: 'en', secondaryLanguage: 'de', uiLanguage: 'en', ...sync };
  chrome.tabs.query = async () => [];
  chrome.tabs.sendMessage = async () => undefined;
  const dom = new JSDOM('<!doctype html><html><body><div id="app"></div></body></html>', {
    url: `chrome-extension://test-extension/page.html${hash}`, runScripts: 'outside-only', pretendToBeVisual: true,
  });
  dom.window.chrome = chrome;
  dom.window.structuredClone = structuredClone; // browsers have it; jsdom's window does not
  dom.window.eval(built.outputFiles[0].text);
  return { w: dom.window, chrome, $: (selector) => dom.window.document.querySelector(selector) };
}

const ui = () => import(pathToFileURL(path.join(assets, 'ui-OhOBlHyn.js')).href);

// ---- settings model ----------------------------------------------------------------------------

test('settings: both languages are shown and the export layout is the original one by default', { skip }, async () => {
  const { i: defaults } = await ui();
  assert.deepEqual(defaults().visibility, { primary: true, secondary: true });
  assert.equal(defaults().exportLayout, 'stacked');
});

test('settings: one language can be off, but never both (that would be the extension off)', { skip }, async () => {
  const { r: sanitize } = await ui();
  assert.deepEqual(sanitize({ visibility: { primary: true, secondary: false } }).visibility, { primary: true, secondary: false });
  assert.deepEqual(sanitize({ visibility: { primary: false, secondary: true } }).visibility, { primary: false, secondary: true });
  assert.deepEqual(sanitize({ visibility: { primary: false, secondary: false } }).visibility, { primary: true, secondary: true });
  assert.deepEqual(sanitize({ visibility: 'nonsense' }).visibility, { primary: true, secondary: true });
  assert.deepEqual(sanitize({ visibility: { primary: 'no' } }).visibility, { primary: true, secondary: true });
  assert.deepEqual(sanitize({}).visibility, { primary: true, secondary: true }, 'settings saved before this feature keep both');
});

test('settings: the export layout is one of the known layouts, otherwise the original one', { skip }, async () => {
  const { r: sanitize } = await ui();
  for (const layout of ['stacked', 'sequential', 'columns', 'practice']) assert.equal(sanitize({ exportLayout: layout }).exportLayout, layout);
  for (const bad of ['', 'grid', null, 3, {}, '__proto__']) assert.equal(sanitize({ exportLayout: bad }).exportLayout, 'stacked');
});

test('every new interface string exists in English and in Arabic', { skip }, async () => {
  const { b: text } = await ui();
  const keys = ['showOnVideo', 'hideOnVideo', 'lastLanguageOn', 'onlyPrimaryShown', 'onlySecondaryShown', 'visibilityTitle', 'visibilityHint',
    'navExport', 'exportDesc', 'exportLayoutTitle', 'exportLayoutNote',
    ...['Stacked', 'Sequential', 'Columns', 'Practice'].flatMap((n) => [`layout${n}`, `layout${n}Desc`])];
  for (const key of keys) {
    assert.ok(text('en', key)?.length > 3, `en ${key}`);
    assert.ok(/[\u0600-\u06FF]/.test(text('ar', key) ?? ''), `ar ${key}`);
  }
});

// ---- popup ----------------------------------------------------------------------------------------

test('popup: each language has an on/off button, both on by default', { skip }, async () => {
  const p = await openPage('popup-DXc9CNAL.js');
  await waitFor(() => p.$('[data-testid="toggle-primary"]'), { label: 'popup rendered' });
  assert.equal(p.$('[data-testid="toggle-primary"]').getAttribute('aria-pressed'), 'true');
  assert.equal(p.$('[data-testid="toggle-secondary"]').getAttribute('aria-pressed'), 'true');
  assert.equal(p.$('[data-testid="toggle-primary"]').getAttribute('aria-disabled'), 'false');
  assert.equal(p.$('.lang-note'), null, 'no note while both are shown');
});

test('popup: turning one language off is saved at once, and the last one cannot be turned off', { skip }, async () => {
  const p = await openPage('popup-DXc9CNAL.js');
  await waitFor(() => p.$('[data-testid="toggle-secondary"]'));
  p.$('[data-testid="toggle-secondary"]').click();
  await waitFor(() => stored(p.chrome).visibility?.secondary === false, { label: 'saved' });
  assert.deepEqual(stored(p.chrome).visibility, { primary: true, secondary: false });
  await waitFor(() => p.$('[data-testid="toggle-secondary"]').getAttribute('aria-pressed') === 'false');
  assert.match(p.$('.lang-note').textContent, /primary language only/i);
  // The only language still shown is locked.
  const last = p.$('[data-testid="toggle-primary"]');
  assert.equal(last.getAttribute('aria-disabled'), 'true');
  last.click();
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.deepEqual(stored(p.chrome).visibility, { primary: true, secondary: false }, 'unchanged');
  // And the other one comes back.
  p.$('[data-testid="toggle-secondary"]').click();
  await waitFor(() => stored(p.chrome).visibility?.secondary === true, { label: 'turned back on' });
  await waitFor(() => p.$('.lang-note') === null);
});

test('popup: swapping the languages takes the on/off state along with the language', { skip }, async () => {
  const p = await openPage('popup-DXc9CNAL.js', { sync: { visibility: { primary: true, secondary: false } } });
  await waitFor(() => p.$('.swap'));
  assert.equal(p.$('[data-testid="toggle-secondary"]').getAttribute('aria-pressed'), 'false');
  p.$('.swap').click();
  await waitFor(() => stored(p.chrome).primaryLanguage === 'de', { label: 'swapped' });
  assert.equal(stored(p.chrome).secondaryLanguage, 'en');
  assert.deepEqual(stored(p.chrome).visibility, { primary: false, secondary: true }, 'German stays the hidden one');
});

test('popup: the buttons and the note speak Arabic when the interface is Arabic', { skip }, async () => {
  const p = await openPage('popup-DXc9CNAL.js', { sync: { uiLanguage: 'ar', visibility: { primary: false, secondary: true } } });
  await waitFor(() => p.$('.lang-note'));
  assert.match(p.$('.lang-note').textContent, /اللغة الثانوية/);
  assert.match(p.$('[data-testid="toggle-primary"]').getAttribute('aria-label'), /إظهار على الفيديو/);
  await waitFor(() => p.w.document.documentElement.dir === 'rtl', { label: 'document direction' }); // set by an effect after the first paint
});

// ---- settings page ------------------------------------------------------------------------------------

test('settings › Languages: a switch per language, with the same “never both off” guard', { skip }, async () => {
  const p = await openPage('options-dEKc61s7.js', { hash: '#languages' });
  await waitFor(() => p.$('[data-testid="show-primary"]'), { label: 'languages section' });
  assert.equal(p.$('[data-testid="show-primary"]').getAttribute('aria-checked'), 'true');
  p.$('[data-testid="show-primary"]').click();
  await waitFor(() => stored(p.chrome).visibility?.primary === false, { label: 'saved' });
  await waitFor(() => p.$('[data-testid="show-secondary"]').getAttribute('aria-disabled') === 'true');
  p.$('[data-testid="show-secondary"]').click();
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.deepEqual(stored(p.chrome).visibility, { primary: false, secondary: true });
});

test('settings › Export: four layouts, the original one selected by default, the choice is saved', { skip }, async () => {
  const p = await openPage('options-dEKc61s7.js', { hash: '#export' });
  await waitFor(() => p.$('[data-testid="layout-stacked"]'), { label: 'export section' });
  const ids = [...p.w.document.querySelectorAll('input[name="export-layout"]')].map((input) => input.value);
  assert.deepEqual(ids, ['stacked', 'sequential', 'columns', 'practice']);
  assert.equal(p.$('[data-testid="layout-stacked"]').checked, true);
  assert.match(p.w.document.querySelector('h1').textContent, /Export/);

  p.$('[data-testid="layout-sequential"]').click();
  await waitFor(() => stored(p.chrome).exportLayout === 'sequential', { label: 'saved' });
  await waitFor(() => p.$('[data-testid="layout-sequential"]').checked === true);
  assert.equal(p.$('[data-testid="layout-stacked"]').checked, false);
  assert.equal(p.w.document.querySelectorAll('.layout-card[data-checked="true"]').length, 1);
});

test('settings › Export: the nav lists it and the page is in Arabic for an Arabic interface', { skip }, async () => {
  const p = await openPage('options-dEKc61s7.js', { hash: '#export', sync: { uiLanguage: 'ar', exportLayout: 'columns' } });
  await waitFor(() => p.$('[data-testid="layout-columns"]'));
  assert.ok(p.$('[data-testid="nav-export"]'));
  assert.equal(p.$('[data-testid="layout-columns"]').checked, true);
  assert.match(p.w.document.querySelector('h1').textContent, /التصدير/);
  assert.match(p.w.document.querySelector('.layout-grid').textContent, /عمودان متجاوران/);
});
