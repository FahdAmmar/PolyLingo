'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../features/stats.js');

const local = (y, m, d, h = 12) => new Date(y, m - 1, d, h).getTime();

test('dayKey and shiftDay use the local calendar', () => {
  assert.equal(T.dayKey(local(2026, 11, 29)), '2026-11-29');
  assert.equal(T.shiftDay('2026-12-01', -1), '2026-11-30');
  assert.equal(T.shiftDay('2026-03-01', -1), '2026-02-28');
});

test('bumpStats is pure and ignores unknown fields and non-positive amounts', () => {
  const s = T.emptyStats();
  const a = T.bumpStats(s, '2026-11-29', 'words', 2);
  assert.equal(a.days['2026-11-29'].words, 2);
  assert.deepEqual(s.days, {});
  assert.equal(T.bumpStats(a, '2026-11-29', 'nope', 1), a);
  assert.equal(T.bumpStats(a, '2026-11-29', 'words', 0), a);
  assert.equal(T.bumpStats(a, 'tomorrow', 'words', 1), a);
});

test('sanitizeStats drops bad days and clamps numbers', () => {
  const s = T.sanitizeStats({ days: { '2026-11-29': { ms: -5, words: 2.6, replays: 'x' }, nope: { ms: 1 }, '2026-11-28': null } });
  assert.deepEqual(Object.keys(s.days), ['2026-11-29']);
  assert.equal(s.days['2026-11-29'].ms, 0);
  assert.equal(s.days['2026-11-29'].words, 3);
  assert.equal(s.days['2026-11-29'].replays, 0);
});

test('pruneStats keeps the last N days', () => {
  let s = T.emptyStats();
  for (const key of ['2026-07-01', '2026-11-20', '2026-11-29']) s = T.bumpStats(s, key, 'words', 1);
  assert.deepEqual(Object.keys(T.pruneStats(s, '2026-11-29', 30).days), ['2026-11-20', '2026-11-29']);
});

test('streaks: today may still be empty; a gap resets the current streak but not the best', () => {
  let s = T.emptyStats();
  for (const key of ['2026-11-20', '2026-11-21', '2026-11-22', '2026-11-23', '2026-11-27', '2026-11-28']) s = T.bumpStats(s, key, 'reviews', 1);
  assert.deepEqual(T.streaks(s, '2026-11-29'), { current: 2, best: 4 });
  s = T.bumpStats(s, '2026-11-29', 'ms', 90_000);
  assert.deepEqual(T.streaks(s, '2026-11-29'), { current: 3, best: 4 });
  s = T.bumpStats(T.emptyStats(), '2026-11-29', 'ms', 20_000);
  assert.equal(T.streaks(s, '2026-11-29').current, 0, 'twenty seconds of video is not a study day');
});

test('summarizeStats and lastDays', () => {
  let s = T.emptyStats();
  s = T.bumpStats(s, '2026-11-29', 'words', 3);
  s = T.bumpStats(s, '2026-11-25', 'words', 2);
  s = T.bumpStats(s, '2026-10-01', 'words', 10);
  const sum = T.summarizeStats(s, '2026-11-29');
  assert.equal(sum.today.words, 3);
  assert.equal(sum.week.words, 5);
  assert.equal(sum.total.words, 15);
  const rows = T.lastDays(s, '2026-11-29', 3);
  assert.deepEqual(rows.map((r) => r.key), ['2026-11-27', '2026-11-28', '2026-11-29']);
});

function fakeStorage() {
  const data = {};
  return { data, get: async (key) => ({ [key]: data[key] }), set: async (items) => Object.assign(data, JSON.parse(JSON.stringify(items))) };
}

test('StatsWriter serialises quick writes without losing any', async () => {
  const storage = fakeStorage();
  const at = local(2026, 11, 29);
  const writer = new T.StatsWriter({ storage, now: () => at });
  writer.add('words');
  writer.add('words');
  writer.add('replays', 3);
  await writer.flush();
  const day = storage.data[T.STATS_KEY].days['2026-11-29'];
  assert.equal(day.words, 2);
  assert.equal(day.replays, 3);
});

test('StatsWriter survives a failing storage', async () => {
  const original = console.error;
  console.error = () => {};
  try {
    const writer = new T.StatsWriter({ storage: { get: async () => { throw new Error('x'); }, set: async () => {} } });
    await writer.add('words');
    await writer.add('words');
  } finally {
    console.error = original;
  }
});

function fakeDoc() {
  const handlers = new Map();
  return {
    visibilityState: 'visible',
    defaultView: { addEventListener() {} },
    addEventListener(type, fn, opts) {
      const list = handlers.get(type) ?? [];
      list.push({ fn, signal: opts?.signal });
      handlers.set(type, list);
    },
    emit(type, event = {}) {
      for (const h of handlers.get(type) ?? []) if (!h.signal?.aborted) h.fn({ target: { tagName: 'VIDEO' }, ...event });
    },
  };
}

test('watch timer adds only the time between playing and pause', async () => {
  const doc = fakeDoc();
  const storage = fakeStorage();
  let clock = local(2026, 11, 29, 9);
  const writer = new T.StatsWriter({ storage, now: () => clock });
  const timer = T.createWatchTimer({ doc, writer, now: () => clock });
  doc.emit('playing');
  clock += 125_000;
  doc.emit('pause');
  doc.emit('pause');
  clock += 50_000;
  doc.emit('playing');
  clock += 400;
  doc.emit('pause');
  await writer.flush();
  assert.equal(storage.data[T.STATS_KEY].days['2026-11-29'].ms, 125_000, 'sub-second segments and repeated pauses add nothing');
  timer.dispose();
});

test('watch timer ignores other elements, ads, and stops on dispose', async () => {
  const doc = fakeDoc();
  const storage = fakeStorage();
  let clock = local(2026, 11, 29, 9);
  const writer = new T.StatsWriter({ storage, now: () => clock });
  let ad = true;
  const timer = T.createWatchTimer({ doc, writer, now: () => clock, countable: () => !ad });
  doc.emit('playing');
  clock += 10_000;
  doc.emit('pause');
  doc.emit('playing', { target: { tagName: 'AUDIO' } });
  ad = false;
  doc.emit('playing');
  clock += 5_000;
  timer.dispose();
  doc.emit('pause');
  await writer.flush();
  assert.equal(storage.data[T.STATS_KEY].days['2026-11-29'].ms, 5_000);
});

test('watchSavedItems counts only brand-new vocabulary keys', async () => {
  let handler;
  const onChanged = { addListener: (fn) => { handler = fn; }, removeListener: () => { handler = null; } };
  const storage = fakeStorage();
  const writer = new T.StatsWriter({ storage, now: () => local(2026, 11, 29) });
  const off = T.watchSavedItems({ onChanged, writer });
  handler({ 'polylingo.vocab.w:de:haus': { newValue: { kind: 'word' } } }, 'local');
  handler({ 'polylingo.vocab.s:de:x:1': { newValue: { kind: 'sentence' } } }, 'local');
  handler({ 'polylingo.vocab.w:de:alt': { oldValue: { kind: 'word' }, newValue: { kind: 'word', note: 'x' } } }, 'local');
  handler({ 'polylingo.vocab.w:de:weg': { oldValue: { kind: 'word' } } }, 'local');
  handler({ 'polylingo.vocab.w:de:sync': { newValue: { kind: 'word' } } }, 'sync');
  await writer.flush();
  const day = storage.data[T.STATS_KEY].days['2026-11-29'];
  assert.equal(day.words, 1);
  assert.equal(day.sentences, 1);
  off();
  assert.equal(handler, null);
});
