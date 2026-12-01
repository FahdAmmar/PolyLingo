'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../features/channel-pairs.js');

const CH_A = 'UC' + 'a'.repeat(22);
const CH_B = 'UC' + 'b'.repeat(22);

function setup({ settings, channels, enabled = true } = {}) {
  const store = { sync: { 'polylingo.settings': settings }, local: { [C.CHANNELS_KEY]: channels } };
  const listeners = [];
  const area = (name) => ({
    get: async (key) => ({ [key]: store[name][key] }),
    set: async (items) => {
      for (const [key, value] of Object.entries(items)) {
        const oldValue = store[name][key];
        store[name][key] = JSON.parse(JSON.stringify(value));
        if (name === 'sync') for (const l of listeners) l({ [key]: { oldValue, newValue: store[name][key] } }, 'sync');
      }
    },
  });
  const handlers = new Map();
  const doc = {
    visibilityState: 'visible',
    addEventListener(type, fn, opts) { handlers.set(type, [...(handlers.get(type) ?? []), { fn, signal: opts?.signal }]); },
    emit(type, detail) { for (const h of handlers.get(type) ?? []) if (!h.signal?.aborted) h.fn({ detail }); },
  };
  let clock = 1000;
  const tracker = C.createChannelPairTracker({
    doc, local: area('local'), sync: area('sync'),
    onChanged: { addListener: (fn) => listeners.push(fn), removeListener: (fn) => listeners.splice(listeners.indexOf(fn), 1) },
    enabled: () => enabled, now: () => clock,
  });
  const tracklist = (channelId) => doc.emit('polylingo:from-main', JSON.stringify({ type: 'tracklist', data: { videoId: 'abcdefghijk', tracks: [], translationLanguages: [], ...(channelId ? { channelId } : {}) } }));
  return { store, doc, tracker, tracklist, tick: (ms) => { clock += ms; }, area, listeners };
}

const SETTINGS = { version: 1, primaryLanguage: 'en', secondaryLanguage: 'de', theme: 'dark' };

test('channelFromMessage only accepts well-formed tracklist messages', () => {
  const msg = (data, type = 'tracklist') => JSON.stringify({ type, data });
  assert.equal(C.channelFromMessage(msg({ channelId: CH_A })), CH_A);
  assert.equal(C.channelFromMessage(msg({ channelId: 'UCshort' })), null);
  assert.equal(C.channelFromMessage(msg({ channelId: CH_A }, 'capture')), null);
  assert.equal(C.channelFromMessage('{not json'), null);
  assert.equal(C.channelFromMessage(undefined), null);
});

test('a pair changed on a channel is remembered for that channel only', async () => {
  const t = setup({ settings: SETTINGS });
  t.tracklist(CH_A);
  await t.tracker.flush();
  await t.area('sync').set({ 'polylingo.settings': { ...SETTINGS, primaryLanguage: 'fr', secondaryLanguage: 'ar' } });
  await t.tracker.flush();
  const map = t.store.local[C.CHANNELS_KEY];
  assert.deepEqual(Object.keys(map), [CH_A]);
  assert.equal(map[CH_A].p, 'fr');
  assert.equal(map[CH_A].s, 'ar');
});

test('returning to a channel restores its pair, keeps other settings, and does not re-record it', async () => {
  const t = setup({ settings: SETTINGS, channels: { [CH_A]: { p: 'fr', s: 'ar', t: 5 } } });
  t.tracklist(CH_A);
  await t.tracker.flush();
  assert.deepEqual(t.store.sync['polylingo.settings'], { ...SETTINGS, primaryLanguage: 'fr', secondaryLanguage: 'ar' });
  assert.equal(t.store.local[C.CHANNELS_KEY][CH_A].t, 5, 'our own write is not recorded again');
});

test('a channel without a remembered pair keeps the active pair', async () => {
  const t = setup({ settings: SETTINGS, channels: { [CH_A]: { p: 'fr', s: 'ar', t: 5 } } });
  t.tracklist(CH_B);
  await t.tracker.flush();
  assert.equal(t.store.sync['polylingo.settings'].primaryLanguage, 'en');
});

test('changes that are not about the pair, or happen with no channel, are ignored', async () => {
  const t = setup({ settings: SETTINGS });
  await t.area('sync').set({ 'polylingo.settings': { ...SETTINGS, primaryLanguage: 'fr' } });
  await t.tracker.flush();
  assert.equal(t.store.local[C.CHANNELS_KEY], undefined, 'no channel known yet');
  t.tracklist(CH_A);
  await t.area('sync').set({ 'polylingo.settings': { ...SETTINGS, primaryLanguage: 'fr', theme: 'light' } });
  await t.tracker.flush();
  assert.equal(t.store.local[C.CHANNELS_KEY], undefined, 'theme only: pair unchanged');
  t.doc.emit('yt-navigate-start');
  await t.area('sync').set({ 'polylingo.settings': { ...SETTINGS, primaryLanguage: 'it', secondaryLanguage: 'es' } });
  await t.tracker.flush();
  assert.equal(t.store.local[C.CHANNELS_KEY], undefined, 'a navigation clears the channel until the next tracklist');
});

test('does nothing when switched off, and stops after dispose', async () => {
  const off = setup({ settings: SETTINGS, channels: { [CH_A]: { p: 'fr', s: 'ar', t: 5 } }, enabled: false });
  off.tracklist(CH_A);
  await off.tracker.flush();
  assert.equal(off.store.sync['polylingo.settings'].primaryLanguage, 'en');
  const on = setup({ settings: SETTINGS, channels: { [CH_A]: { p: 'fr', s: 'ar', t: 5 } } });
  on.tracker.dispose();
  on.tracklist(CH_A);
  await on.tracker.flush();
  assert.equal(on.store.sync['polylingo.settings'].primaryLanguage, 'en');
  assert.equal(on.listeners.length, 0);
});

test('the remembered pairs are bounded (least recently used go first) and validated', () => {
  let map = {};
  for (let i = 0; i < 305; i++) map = C.rememberChannelPair(map, 'UC' + String(i).padStart(22, '0'), 'en', 'de', i);
  assert.equal(Object.keys(map).length, 300);
  assert.equal(map['UC' + '0'.padStart(22, '0')], undefined);
  assert.ok(map['UC' + '304'.padStart(22, '0')]);
  assert.deepEqual(C.sanitizeChannelMap({ [CH_A]: { p: 'de', s: 'en', t: 1 }, bad: { p: 'de', s: 'en' }, [CH_B]: { p: 'xx!', s: 'en' } }), { [CH_A]: { p: 'de', s: 'en', t: 1 } });
});

test('a hidden tab neither records a change made elsewhere nor restores a pair until it is shown', async () => {
  const t = setup({ settings: SETTINGS, channels: { [CH_A]: { p: 'fr', s: 'ar', t: 5 } } });
  t.doc.visibilityState = 'hidden';
  t.tracklist(CH_A);
  await t.tracker.flush();
  assert.equal(t.store.sync['polylingo.settings'].primaryLanguage, 'en', 'a background tab does not switch the pair');
  await t.area('sync').set({ 'polylingo.settings': { ...SETTINGS, primaryLanguage: 'it', secondaryLanguage: 'es' } });
  await t.tracker.flush();
  assert.deepEqual(Object.keys(t.store.local[C.CHANNELS_KEY]), [CH_A], 'the change made elsewhere is not blamed on this tab’s channel');
  assert.equal(t.store.local[C.CHANNELS_KEY][CH_A].p, 'fr');
  t.doc.visibilityState = 'visible';
  t.doc.emit('visibilitychange');
  await t.tracker.flush();
  assert.equal(t.store.sync['polylingo.settings'].primaryLanguage, 'fr', 'restored once the tab is shown');
});
