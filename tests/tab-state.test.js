'use strict';
// Per-tab on/off (0.1.3): the pure rules, the content script's client, and the places that must agree on the
// message names and the storage key (the worker, the content script and the popup each spell them out).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const T = require('../features/tab-state.js');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

test('sanitize: only a real boolean is an override', () => {
  assert.equal(T.sanitizeTabOverride(true), true);
  assert.equal(T.sanitizeTabOverride(false), false);
  for (const bad of [null, undefined, 0, 1, 'true', 'false', {}, []]) assert.equal(T.sanitizeTabOverride(bad), null, String(bad));
});

test('resolve: the tab\'s own state wins, otherwise the shared default', () => {
  assert.equal(T.resolveTabEnabled(true, null), true);
  assert.equal(T.resolveTabEnabled(false, null), false);
  assert.equal(T.resolveTabEnabled(true, false), false);
  assert.equal(T.resolveTabEnabled(false, true), true);
  assert.equal(T.resolveTabEnabled(true, 'garbage'), true, 'a damaged override is ignored');
  assert.equal(T.resolveTabEnabled(undefined, null), false);
});

test('next: asking for what the default already says stores nothing', () => {
  assert.equal(T.nextTabOverride(true, false), false);
  assert.equal(T.nextTabOverride(false, true), true);
  assert.equal(T.nextTabOverride(true, true), null);
  assert.equal(T.nextTabOverride(false, false), null);
});

test('reconcile: a change of the shared default is for every tab, so the override goes; anything else keeps it', () => {
  assert.equal(T.reconcileTabOverride(true, false, false), null);
  assert.equal(T.reconcileTabOverride(false, true, true), null);
  assert.equal(T.reconcileTabOverride(true, false, null), null);
  assert.equal(T.reconcileTabOverride(true, true, false), false, 'a language change does not touch the override');
  assert.equal(T.reconcileTabOverride(false, false, true), true);
  assert.equal(T.reconcileTabOverride(true, true, null), null);
});

test('apply: the tab\'s settings differ from the shared ones in `enabled` only, and the shared object is never changed', () => {
  const shared = Object.freeze({ enabled: true, primaryLanguage: 'de', learning: { shortcuts: true } });
  const paused = T.applyTabOverride(shared, false);
  assert.equal(paused.enabled, false);
  assert.equal(paused.primaryLanguage, 'de');
  assert.equal(paused.learning, shared.learning);
  assert.equal(shared.enabled, true);
  assert.equal(T.applyTabOverride(shared, null), shared, 'no override: the very same object');
  assert.equal(T.applyTabOverride(shared, true), shared, 'an override equal to the default changes nothing');
  assert.equal(T.applyTabOverride({ ...shared, enabled: false }, true).enabled, true);
});

test('storage key: one entry per tab id, and nothing for a value that is not a tab id', () => {
  assert.equal(T.tabStorageKey(0), 'polylingo.tab.0');
  assert.equal(T.tabStorageKey(42), 'polylingo.tab.42');
  for (const bad of [-1, 1.5, NaN, Infinity, '7', null, undefined, {}]) assert.equal(T.tabStorageKey(bad), null, String(bad));
});

test('client load: the stored override, or null for no answer, a refusal, garbage, a failure or a slow worker', async () => {
  const ask = (reply) => T.createTabState(async () => reply).load();
  assert.equal(await ask({ ok: true, enabled: false }), false);
  assert.equal(await ask({ ok: true, enabled: true }), true);
  assert.equal(await ask({ ok: true, enabled: null }), null);
  assert.equal(await ask({ ok: false, reason: 'forbidden' }), null);
  assert.equal(await ask({ ok: true, enabled: 'off' }), null);
  assert.equal(await ask(undefined), null);
  assert.equal(await T.createTabState(async () => { throw new Error('no worker'); }).load(), null);
  const started = Date.now();
  const slow = T.createTabState(() => new Promise(() => {}), { timeoutMs: 30 });
  assert.equal(await slow.load(), null);
  assert.ok(Date.now() - started < 1000, 'gave up after the timeout');
});

test('client: load and save speak the worker\'s message names', async () => {
  const sent = [];
  const client = T.createTabState(async (message) => { sent.push(message); return { ok: true, enabled: false }; });
  await client.load();
  assert.equal(await client.save(true), true);
  assert.equal(await client.save(null), true);
  assert.equal(await client.save('nonsense'), true);
  assert.deepEqual(sent, [
    { type: 'polylingo/tab-get' },
    { type: 'polylingo/tab-set', enabled: true },
    { type: 'polylingo/tab-set', enabled: null },
    { type: 'polylingo/tab-set', enabled: null },
  ]);
  assert.equal(await T.createTabState(async () => undefined).save(false), false);
  assert.equal(await T.createTabState(async () => { throw new Error('x'); }).save(false), false);
});

test('the worker, the content script and the popup spell the same message names and storage key', () => {
  const { get, set, setFromPopup } = T.TAB_MESSAGES;
  const worker = read('service-worker.js');
  const content = read('content.js');
  const popup = read('assets/popup-DXc9CNAL.js');
  for (const name of [get, set]) assert.ok(worker.includes(`'${name}'`), `service-worker.js: ${name}`);
  assert.ok(content.includes(setFromPopup), `content.js: ${setFromPopup}`);
  assert.ok(popup.includes(setFromPopup), `popup: ${setFromPopup}`);
  assert.ok(worker.includes(`TAB_STATE_PREFIX = '${T.TAB_KEY_PREFIX}'`), 'the worker uses the module\'s storage prefix');
});

test('the shared popup switch is the only way the popup changes `enabled` — and it no longer writes it', () => {
  const popup = read('assets/popup-DXc9CNAL.js');
  assert.doesNotMatch(popup, /P\(\{enabled:/, 'the popup does not write the shared `enabled` any more');
  assert.match(popup, /toggleTab/);
});

test('every new interface string exists in English and in Arabic', async () => {
  const ui = await import(require('node:url').pathToFileURL(path.join(root, 'assets', 'ui-OhOBlHyn.js')).href);
  for (const key of ['thisTabOn', 'thisTabOff', 'thisTabHint', 'thisTabNone', 'thisTabNoneHint', 'enableDualHint']) {
    assert.ok(ui.b('en', key)?.length > 8, `en ${key}`);
    assert.ok(/[\u0600-\u06FF]/.test(ui.b('ar', key) ?? ''), `ar ${key}`);
  }
});

test('the module is loaded by the manifest before content.js', () => {
  const manifest = JSON.parse(read('manifest.json'));
  const chain = manifest.content_scripts.find((c) => c.js.includes('content.js')).js;
  assert.ok(chain.indexOf('features/tab-state.js') >= 0 && chain.indexOf('features/tab-state.js') < chain.indexOf('content.js'));
});
