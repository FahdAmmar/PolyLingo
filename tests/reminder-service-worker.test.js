'use strict';
/** The real service-worker.js in a vm with a fake `chrome`: what the reminder part of the worker does. */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const AT = new Date(2026, 11, 20, 19, 30).getTime();
const plain = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

function loadWorker({ withAlarms = true, withNotifications = true, prefs = { enabled: true, hour: 18, minDue: 1 } } = {}) {
  const data = {
    'polylingo.vocab.w:de:haus': { kind: 'word', text: 'Haus', language: 'de', sentence: '', translation: '', translationLanguage: '', note: '', videoId: '', time: 0, createdAt: 1 },
    'polylingo.srs': { v: 1, cards: { 'w:de:haus': { phase: 'review', step: 0, interval: 3, ease: 2.5, reps: 2, lapses: 0, due: AT - 1000, last: AT - 86400000, stability: 3, difficulty: 5 } }, daily: {} },
    'polylingo.reminder': prefs,
  };
  const state = { l: { alarm: [], click: [], startup: [], installed: [], message: [] }, badge: null, shown: [], tabs: [], alarms: {}, cleared: [], now: AT };
  const chrome = {
    runtime: {
      id: 'ext', getURL: (p) => `chrome-extension://ext/${p}`,
      onInstalled: { addListener: (f) => state.l.installed.push(f) }, onStartup: { addListener: (f) => state.l.startup.push(f) },
      onMessage: { addListener: (f) => state.l.message.push(f) },
    },
    commands: { onCommand: { addListener() {} } },
    permissions: { contains: async () => false },
    storage: {
      local: {
        async get(k) { return k === null ? { ...data } : Object.fromEntries((Array.isArray(k) ? k : [k]).filter((x) => x in data).map((x) => [x, data[x]])); },
        async getKeys() { return Object.keys(data); },
        async set(o) { Object.assign(data, o); },
      },
      sync: { async get() { return {}; } },
      session: { async get() { return {}; }, async set() {}, async remove() {} },
    },
    tabs: { onRemoved: { addListener() {} }, create: async (o) => { state.tabs.push(plain(o)); }, sendMessage: async () => {} },
    action: { async setBadgeText({ text }) { state.badge = text; }, async setBadgeBackgroundColor() {} },
    i18n: { getUILanguage: () => 'en' },
  };
  if (withAlarms) chrome.alarms = { onAlarm: { addListener: (f) => state.l.alarm.push(f) }, create: (n, i) => { state.alarms[n] = plain(i); }, get: async (n) => state.alarms[n], clear: async (n) => { state.cleared.push(n); delete state.alarms[n]; } };
  if (withNotifications) chrome.notifications = { onClicked: { addListener: (f) => state.l.click.push(f) }, create: async (id, o) => { state.shown.push({ id, ...plain(o) }); }, clear: (id) => { state.cleared.push(id); } };
  const RealDate = Date;
  const sandbox = { chrome, crypto: { randomUUID: () => 'u' }, console, URL, setTimeout, clearTimeout, AbortController, fetch: async () => ({ ok: false }), Intl };
  sandbox.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [state.now])); } static now() { return state.now; } };
  sandbox.importScripts = (...files) => { for (const f of files) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), sandbox, { filename: f }); };
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'service-worker.js'), 'utf8'), sandbox, { filename: 'service-worker.js' });
  state.data = data;
  return state;
}
const settle = () => new Promise((r) => setTimeout(r, 30));

test('an alarm counts the due cards, sets the badge and shows one notification', async () => {
  const w = loadWorker();
  assert.equal(w.l.alarm.length, 1);
  w.l.alarm[0]({ name: 'polylingo-review' });
  await settle();
  assert.equal(w.badge, '1');
  assert.equal(w.shown.length, 1);
  assert.equal(w.shown[0].message, '1 card is due for review.');
  w.l.alarm[0]({ name: 'some-other-alarm' });
  w.l.alarm[0]({ name: 'polylingo-review' });
  await settle();
  assert.equal(w.shown.length, 1, 'the same day, only one');
});

test('clicking the notification opens the review page and clears it; other notifications are ignored', async () => {
  const w = loadWorker();
  w.l.click[0]('somebody-else');
  assert.deepEqual(w.tabs, []);
  w.l.click[0]('polylingo-review');
  await settle();
  assert.deepEqual(w.tabs, [{ url: 'chrome-extension://ext/hub/hub.html#review' }]);
  assert.ok(w.cleared.includes('polylingo-review'));
});

test('on browser start the alarm is put back and the badge refreshed; after an install or update only the alarm', async () => {
  const w = loadWorker();
  for (const f of w.l.startup) f();
  await settle();
  assert.deepEqual(w.alarms['polylingo-review'], { delayInMinutes: 1, periodInMinutes: 60 });
  assert.equal(w.badge, '1');
  const u = loadWorker();
  for (const f of u.l.installed) f({ reason: 'update' });
  await settle();
  assert.ok(u.alarms['polylingo-review']);
  assert.equal(u.badge, null);
});

test('with the reminder off nothing is scheduled and the badge is cleared', async () => {
  const w = loadWorker({ prefs: { enabled: false } });
  w.badge = '5';
  for (const f of w.l.startup) f();
  await settle();
  assert.deepEqual(w.alarms, {});
  assert.equal(w.badge, '');
  assert.equal(w.shown.length, 0);
});

test('without the optional permissions the worker starts and registers no alarm or notification listener', async () => {
  const w = loadWorker({ withAlarms: false, withNotifications: false });
  assert.equal(w.l.alarm.length + w.l.click.length, 0);
  for (const f of w.l.startup) f();
  await settle();
  assert.equal(w.badge, '1', 'the badge needs no permission');
});
