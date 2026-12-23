'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const lib = Object.assign({}, require('../features/stats.js'), require('../features/srs.js'), require('../features/vocab-tools.js'), require('../features/review-reminder.js'));

const AT = new Date(2026, 11, 20, 19, 30).getTime(); // 19:30 local, Sunday
const MORNING = new Date(2026, 11, 20, 9, 0).getTime();
const NEXT_DAY = new Date(2026, 11, 21, 19, 30).getTime();
const word = (text) => ({ kind: 'word', text, language: 'de', sentence: '', translation: '', translationLanguage: '', note: '', videoId: '', time: 0, createdAt: 1 });
const card = (due, phase = 'review') => ({ phase, step: 0, interval: 3, ease: 2.5, reps: 2, lapses: 0, due, last: due - 86400000, stability: 3, difficulty: 5 });

function setup({ prefs = { enabled: true, hour: 18, minDue: 1 }, sync = {}, notifications = true, alarms = true, language = 'en', extra = {} } = {}) {
  const data = {
    'polylingo.vocab.w:de:haus': word('Haus'), 'polylingo.vocab.w:de:baum': word('Baum'), 'polylingo.vocab.w:de:brot': word('Brot'), 'polylingo.vocab.w:de:tisch': word('Tisch'),
    [lib.SRS_KEY]: { v: 1, cards: { 'w:de:haus': card(MORNING - 1000), 'w:de:baum': card(AT + 86400000), 'w:de:brot': card(MORNING - 5, 'learn') }, daily: {} },
    [lib.REMINDER_KEY]: prefs,
    'polylingo.tc.index': { big: 'x'.repeat(50) },
    ...extra,
  };
  const out = { data, badge: null, shown: [], alarmList: {}, cleared: [], logs: 0 };
  const api = {
    storage: {
      local: {
        async get(k) { return k === null ? { ...data } : Object.fromEntries((Array.isArray(k) ? k : [k]).filter((x) => x in data).map((x) => [x, data[x]])); },
        async getKeys() { return Object.keys(data); },
        async set(o) { Object.assign(data, o); },
      },
      sync: { async get() { return sync; } },
    },
    runtime: { getURL: (p) => `chrome-extension://x/${p}` },
    i18n: { getUILanguage: () => language },
    action: { async setBadgeText({ text }) { out.badge = text; }, async setBadgeBackgroundColor() {} },
  };
  if (notifications) api.notifications = { async create(id, o) { out.shown.push({ id, ...o }); } };
  if (alarms) api.alarms = { create(name, info) { out.alarmList[name] = info; }, async get(name) { return out.alarmList[name]; }, async clear(name) { out.cleared.push(name); delete out.alarmList[name]; return true; } };
  return { out, api, reminder: lib.createReminder({ api, features: lib }) };
}

test('preferences are sanitized: off by default, hour 0-23, minimum from a fixed list', () => {
  assert.deepEqual(lib.sanitizeReminder(undefined), { enabled: false, hour: 18, minDue: 1, lastDay: '' });
  assert.deepEqual(lib.sanitizeReminder({ enabled: 'yes', hour: 99, minDue: 7, lastDay: 'x' }), { enabled: false, hour: 18, minDue: 1, lastDay: '' });
  assert.deepEqual(lib.sanitizeReminder({ enabled: true, hour: 7, minDue: 10, lastDay: '2026-12-20' }), { enabled: true, hour: 7, minDue: 10, lastDay: '2026-12-20' });
  assert.equal(lib.sanitizeReminder({ hour: -3 }).hour, 18, 'an impossible hour falls back to the default');
  assert.equal(lib.sanitizeReminder({ hour: 0 }).hour, 0);
  assert.equal(lib.sanitizeReminder({ hour: 1.5 }).hour, 18);
});

test('decide: the badge follows the count; a notification needs the hour, the minimum and a new day', () => {
  const prefs = { enabled: true, hour: 18, minDue: 5, lastDay: '2026-12-19' };
  assert.deepEqual(lib.decide({ prefs, due: 5, day: '2026-12-20', hour: 18 }), { badge: '5', notify: true });
  assert.equal(lib.decide({ prefs, due: 4, day: '2026-12-20', hour: 18 }).notify, false);
  assert.equal(lib.decide({ prefs, due: 9, day: '2026-12-20', hour: 17 }).notify, false);
  assert.equal(lib.decide({ prefs: { ...prefs, lastDay: '2026-12-20' }, due: 9, day: '2026-12-20', hour: 20 }).notify, false);
  assert.equal(lib.decide({ prefs, due: 150, day: '2026-12-20', hour: 20 }).badge, '99+');
  assert.deepEqual(lib.decide({ prefs, due: 0, day: '2026-12-20', hour: 20 }), { badge: '', notify: false });
  assert.deepEqual(lib.decide({ prefs: { ...prefs, enabled: false }, due: 50, day: '2026-12-20', hour: 20 }), { badge: '', notify: false });
});

test('due cards are reviews and learning cards that are due now; new cards and later ones are not counted', async () => {
  const { reminder, out } = setup();
  assert.deepEqual(await reminder.run(AT), { due: 2, notified: true });
  assert.equal(out.badge, '2');
});

test('one notification a day, with the count; the day is remembered; the next day it comes again', async () => {
  const { reminder, out, api } = setup();
  await reminder.run(AT);
  assert.equal(out.shown.length, 1);
  assert.deepEqual([out.shown[0].title, out.shown[0].message, out.shown[0].type], ['Time to review', '2 cards are due for review.', 'basic']);
  assert.match(out.shown[0].iconUrl, /icons\/icon128\.png$/);
  assert.equal((await api.storage.local.get(lib.REMINDER_KEY))[lib.REMINDER_KEY].lastDay, '2026-12-20');
  assert.equal((await reminder.run(AT + 60000)).notified, false);
  assert.equal(out.shown.length, 1);
  assert.equal((await reminder.run(NEXT_DAY)).notified, true);
});

test('before the chosen hour only the badge is set; a higher minimum waits for more cards', async () => {
  const early = setup();
  assert.deepEqual(await early.reminder.run(MORNING), { due: 2, notified: false });
  assert.equal(early.out.badge, '2');
  const picky = setup({ prefs: { enabled: true, hour: 8, minDue: 5 } });
  assert.deepEqual(await picky.reminder.run(AT), { due: 2, notified: false });
  assert.equal(picky.out.badge, '2');
});

test('turned off: the badge is cleared and nothing is shown', async () => {
  const { reminder, out } = setup({ prefs: { enabled: false } });
  out.badge = '7';
  assert.deepEqual(await reminder.run(AT), { due: 0, notified: false });
  assert.equal(out.badge, '');
  assert.equal(out.shown.length, 0);
});

test('without the notifications permission the badge still works, and a failing notification is not counted as shown', async () => {
  const bare = setup({ notifications: false });
  assert.deepEqual(await bare.reminder.run(AT), { due: 2, notified: false });
  assert.equal(bare.out.badge, '2');
  const failing = setup();
  failing.api.notifications.create = async () => { throw new Error('blocked'); };
  const original = console.error;
  console.error = () => {};
  try {
    assert.deepEqual(await failing.reminder.run(AT), { due: 2, notified: false });
  } finally {
    console.error = original;
  }
  assert.equal(lib.sanitizeReminder(failing.out.data[lib.REMINDER_KEY]).lastDay, '', 'it will be tried again');
});

test('the text follows the interface language: the setting first, then the browser language', async () => {
  const chosen = setup({ sync: { 'polylingo.settings': { uiLanguage: 'ar' } } });
  await chosen.reminder.run(AT);
  assert.equal(chosen.out.shown[0].message, 'عندك 2 بطاقة مستحقة للمراجعة.');
  const browser = setup({ language: 'ar-EG' });
  await browser.reminder.run(AT);
  assert.equal(browser.out.shown[0].title, 'حان وقت المراجعة');
  assert.equal(lib.notificationText('en', 1).message, '1 card is due for review.');
});

test('only the keys it needs are read: the subtitle cache is left alone', async () => {
  const { reminder, api } = setup();
  const reads = [];
  const get = api.storage.local.get;
  api.storage.local.get = async (k) => { reads.push(k); return get(k); };
  await reminder.run(AT);
  assert.ok(!reads.includes(null));
  assert.ok(!reads.flat().includes('polylingo.tc.index'));
});

test('schedule: one hourly alarm while on (not duplicated), removed with the badge when off, harmless without the permission', async () => {
  const on = setup();
  assert.equal(await on.reminder.schedule(), 'on');
  assert.deepEqual(on.out.alarmList[lib.ALARM_NAME], { delayInMinutes: 1, periodInMinutes: 60 });
  on.out.alarmList[lib.ALARM_NAME] = { periodInMinutes: 60, marker: true };
  await on.reminder.schedule();
  assert.equal(on.out.alarmList[lib.ALARM_NAME].marker, true, 'an existing alarm is kept');
  on.out.data[lib.REMINDER_KEY] = { enabled: false };
  on.out.badge = '3';
  assert.equal(await on.reminder.schedule(), 'off');
  assert.deepEqual(on.out.cleared, [lib.ALARM_NAME]);
  assert.equal(on.out.badge, '');
  assert.equal(await setup({ alarms: false }).reminder.schedule(), 'unavailable');
  assert.equal(await setup({ alarms: false, prefs: { enabled: false } }).reminder.schedule(), 'off');
});
