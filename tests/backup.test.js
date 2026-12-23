'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const lib = Object.assign({},
  require('../features/vocab-tools.js'), require('../features/srs.js'), require('../features/stats.js'),
  require('../features/channel-pairs.js'), require('../features/layout-store.js'), require('../features/hotkeys.js'),
  require('../features/focus-prefs.js'), require('../features/extras-store.js'), require('../features/known-words.js'), require('../features/backup.js'));
const api = lib.createBackup(lib);

const CH = 'UC' + 'a'.repeat(22);
const word = (text, createdAt = 1) => ({ kind: 'word', text, language: 'de', sentence: `Ich mag ${text}.`, translation: 'x', translationLanguage: 'en', note: '', videoId: '', time: 0, createdAt });
const card = (last, extra = {}) => ({ phase: 'review', step: 0, interval: 3, ease: 2.5, reps: 2, lapses: 0, due: last + 1000, last, ...extra });
const local = () => ({
  'polylingo.vocab.w:de:kaffee': word('Kaffee'),
  'polylingo.vocab.w:de:brot': word('Brot'),
  [lib.SRS_KEY]: { v: 1, cards: { 'w:de:kaffee': card(5000) }, daily: { date: '2026-12-19', newDone: 1 } },
  [lib.STATS_KEY]: { v: 1, days: { '2026-12-18': { ms: 60000, words: 2, sentences: 0, replays: 1, reviews: 3, dictations: 0 } } },
  [lib.CHANNELS_KEY]: { [CH]: { p: 'de', s: 'ar', t: 10 } },
  [lib.KNOWN_KEY]: { 'w:de:haus': 5 },
  'polylingo.tc.index': { big: 'x'.repeat(100) },
});

test('snapshot keeps the learner data and ignores the subtitle cache', () => {
  const state = api.snapshot({ local: local(), settings: { version: 1, primaryLanguage: 'de' } });
  assert.deepEqual(Object.keys(state.vocab).sort(), ['w:de:brot', 'w:de:kaffee']);
  assert.equal(Object.keys(state.srs.cards).length, 1);
  assert.equal(api.countOf(state).hasPreferences, true);
  assert.ok(!JSON.stringify(state).includes('xxxx'), 'cache is not exported');
});

test('build leaves settings out unless asked, and the file round-trips through parse', () => {
  const state = api.snapshot({ local: local(), settings: { version: 1, primaryLanguage: 'de' } });
  const plain = api.build(state, { now: 1, appVersion: '0.2.0' });
  assert.equal(plain.data.preferences, undefined);
  const withPrefs = api.build(state, { now: 1, appVersion: '0.2.0', includePreferences: true });
  const parsed = api.parse(JSON.stringify(withPrefs));
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.counts, { vocab: 2, cards: 1, days: 1, channels: 1, known: 1, hasPreferences: true });
  assert.deepEqual(parsed.state.vocab, state.vocab);
  assert.equal(parsed.appVersion, '0.2.0');
});

test('parse refuses files that are not a backup, are too new or are too large', () => {
  assert.deepEqual(api.parse('not json'), { ok: false, reason: 'invalid' });
  assert.deepEqual(api.parse('[]'), { ok: false, reason: 'invalid' });
  assert.deepEqual(api.parse(JSON.stringify({ format: 'other', v: 1, data: {} })), { ok: false, reason: 'invalid' });
  assert.deepEqual(api.parse(JSON.stringify({ format: api.FORMAT, v: 99, data: {} })), { ok: false, reason: 'newer' });
  assert.deepEqual(api.parse('x'.repeat(25_000_001)), { ok: false, reason: 'too-large' });
  assert.deepEqual(api.parse(null), { ok: false, reason: 'too-large' });
});

test('parse sanitizes every part: damaged items are counted and dropped, never stored', () => {
  const file = {
    format: api.FORMAT, v: 1, createdAt: 5,
    data: {
      vocab: { 'w:de:ok': word('ok'), 'w:de:bad': { kind: 'word', text: '', language: 'de' }, 'not an id': word('z'), 'w:xx!:1': word('q') },
      srs: { v: 1, cards: { 'w:de:ok': card(1), 'junk': card(1), 'w:de:evil': { phase: 'hack' } }, daily: {} },
      stats: { v: 1, days: { '2026-01-01': { ms: -5, words: 'many' }, 'nope': {} } },
      channels: { [CH]: { p: 'de', s: 'ar', t: 3 }, UCbad: { p: 'de', s: 'ar' } },
      preferences: { settings: { a: 'x'.repeat(8000) }, extras: { speakRate: 99, dictionary: 'yes' } },
    },
  };
  const out = api.parse(JSON.stringify(file));
  assert.equal(out.ok, true);
  assert.deepEqual(Object.keys(out.state.vocab), ['w:de:ok']);
  assert.equal(out.skipped, 3);
  assert.deepEqual(Object.keys(out.state.srs.cards), ['w:de:ok']);
  assert.deepEqual(Object.keys(out.state.channels), [CH]);
  assert.equal(out.state.stats.days['2026-01-01'].ms, 0);
  assert.equal(out.state.preferences.settings, undefined, 'settings that cannot fit in sync storage are dropped');
  assert.equal(out.state.preferences.extras.speakRate, 1.5);
  assert.equal(out.state.preferences.extras.dictionary, false);
});

test('plan only adds what is missing and never deletes', () => {
  const current = api.snapshot({ local: local() });
  const incoming = api.parse(JSON.stringify({
    format: api.FORMAT, v: 1,
    data: {
      vocab: { 'w:de:kaffee': word('Kaffee', 99), 'w:de:milch': word('Milch') },
      srs: { v: 1, cards: { 'w:de:kaffee': card(9000, { reps: 7 }), 'w:de:milch': card(100) }, daily: {} },
      stats: { v: 1, days: { '2026-12-18': { ms: 30000, words: 5, sentences: 0, replays: 0, reviews: 1, dictations: 0 }, '2026-12-17': { ms: 1000, words: 1, sentences: 0, replays: 0, reviews: 0, dictations: 0 } } },
      channels: { [CH]: { p: 'en', s: 'ar', t: 20 } },
    },
  })).state;
  const out = api.plan(current, incoming, { today: '2026-12-19' });
  assert.deepEqual(Object.keys(out.local).sort(), [lib.CHANNELS_KEY, lib.SRS_KEY, lib.STATS_KEY, 'polylingo.vocab.w:de:milch'].sort());
  assert.equal(out.local['polylingo.vocab.w:de:kaffee'], undefined, 'the stored word is kept as it is');
  assert.equal(out.local[lib.SRS_KEY].cards['w:de:kaffee'].reps, 7, 'the more recent review wins');
  assert.ok(out.local[lib.SRS_KEY].cards['w:de:milch']);
  assert.equal(out.local[lib.SRS_KEY].daily.newDone, 1, 'today\'s new-card count is not touched');
  assert.equal(out.local[lib.STATS_KEY].days['2026-12-18'].words, 5, 'the larger count wins');
  assert.equal(out.local[lib.STATS_KEY].days['2026-12-18'].reviews, 3);
  assert.ok(out.local[lib.STATS_KEY].days['2026-12-17']);
  assert.equal(out.local[lib.CHANNELS_KEY][CH].p, 'en', 'the newer pair wins');
  assert.deepEqual(out.sync, {});
  assert.deepEqual(out.summary, { added: 3, updated: 3, kept: 1 });
});

test('plan is a no-op for a file that holds nothing new, and idempotent', () => {
  const current = api.snapshot({ local: local() });
  const file = api.parse(JSON.stringify(api.build(current, { now: 1 })));
  assert.deepEqual(api.plan(current, file.state, {}).local, {});
  const first = api.plan({ vocab: {}, srs: lib.sanitizeSrsData(null), stats: lib.emptyStats(), channels: {}, preferences: {} }, file.state, {});
  const applied = { ...local(), ...first.local };
  const again = api.plan(api.snapshot({ local: applied }), file.state, {});
  assert.deepEqual(again.local, {});
});

test('settings and layout are restored only when asked for', () => {
  const current = api.snapshot({ local: local(), settings: { version: 1, primaryLanguage: 'de' } });
  const incoming = { ...current, preferences: { settings: { version: 1, primaryLanguage: 'fr' }, extras: lib.sanitizeExtras({ dictionary: true }) } };
  assert.deepEqual(api.plan(current, incoming, {}).sync, {});
  const out = api.plan(current, incoming, { preferences: true });
  assert.equal(out.sync[api.SETTINGS_KEY].primaryLanguage, 'fr');
  assert.equal(out.local[lib.EXTRAS_KEY].dictionary, true);
});

test('readStored reads only the wanted keys where getKeys exists, and falls back to a full read', async () => {
  const data = { ...local(), other: 1 };
  const calls = [];
  const modern = { getKeys: async () => Object.keys(data), get: async (k) => { calls.push(k); return Object.fromEntries((k === null ? Object.keys(data) : k).map((x) => [x, data[x]])); } };
  const got = await lib.readStored(modern, { prefixes: [lib.VOCAB_PREFIX], exact: [lib.SRS_KEY] });
  assert.deepEqual(Object.keys(got).sort(), ['polylingo.srs', 'polylingo.vocab.w:de:brot', 'polylingo.vocab.w:de:kaffee']);
  assert.ok(!calls.includes(null));
  const old = { get: async () => ({ ...data }) };
  assert.ok('polylingo.tc.index' in (await lib.readStored(old, { prefixes: [lib.VOCAB_PREFIX] })));
  const broken = { getKeys: async () => { throw new Error('nope'); }, get: async () => ({ ...data }) };
  assert.ok('other' in (await lib.readStored(broken, {})));
  assert.deepEqual(await lib.readStored({ getKeys: async () => [], get: async () => { throw new Error('unused'); } }, { prefixes: ['x'] }), {});
});

test('file name uses the local calendar day', () => {
  assert.match(api.fileName(Date.now()), /^polylingo-backup-\d{4}-\d{2}-\d{2}\.json$/);
});

test('words marked as known are merged, never removed', () => {
  const current = api.snapshot({ local: local() });
  const incoming = api.parse(JSON.stringify({ format: api.FORMAT, v: 1, data: { known: { 'w:de:haus': 99, 'w:de:baum': 4, 'bad id': 1 } } })).state;
  const out = api.plan(current, incoming, {});
  assert.deepEqual(out.local[lib.KNOWN_KEY], { 'w:de:haus': 5, 'w:de:baum': 4 }, 'the older mark of a word is kept');
  assert.deepEqual(api.plan(current, current, {}).local[lib.KNOWN_KEY], undefined);
});
