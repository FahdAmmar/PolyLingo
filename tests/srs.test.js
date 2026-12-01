'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../features/srs.js');

const NOW = Date.UTC(2026, 10, 29, 10, 0, 0);
const MIN = 60_000;
const DAY = 86_400_000;

test('new card: good, good graduates to a 1 day review', () => {
  let s = S.newState(NOW);
  s = S.schedule(s, 'good', NOW);
  assert.equal(s.phase, 'learn');
  assert.equal(s.due, NOW + 10 * MIN);
  s = S.schedule(s, 'good', NOW + 10 * MIN);
  assert.equal(s.phase, 'review');
  assert.equal(s.interval, 1);
  assert.equal(s.due, NOW + 10 * MIN + DAY);
});

test('new card: easy graduates to 4 days; again goes back to the first step', () => {
  assert.equal(S.schedule(S.newState(NOW), 'easy', NOW).interval, 4);
  const learning = S.schedule(S.newState(NOW), 'good', NOW);
  const back = S.schedule(learning, 'again', NOW);
  assert.equal(back.step, 0);
  assert.equal(back.due, NOW + MIN);
});

test('review: intervals grow with ease and never shrink on good/hard/easy', () => {
  const base = { phase: 'review', step: 0, interval: 10, ease: 2.5, reps: 5, lapses: 0, due: NOW, last: 0 };
  assert.equal(S.schedule(base, 'good', NOW).interval, 25);
  assert.equal(S.schedule(base, 'hard', NOW).interval, 12);
  assert.equal(S.schedule(base, 'easy', NOW).interval, 33);
  assert.ok(S.schedule(base, 'hard', NOW).ease < 2.5);
  assert.ok(S.schedule(base, 'easy', NOW).ease > 2.5);
  const tiny = { ...base, interval: 1 };
  assert.equal(S.schedule(tiny, 'good', NOW).interval, 3, 'good always adds at least a day');
});

test('review: a lapse relearns after 10 minutes, keeps 40 % of the interval and lowers ease', () => {
  const base = { phase: 'review', step: 0, interval: 20, ease: 2.5, reps: 9, lapses: 1, due: NOW, last: 0 };
  const lapsed = S.schedule(base, 'again', NOW);
  assert.equal(lapsed.phase, 'relearn');
  assert.equal(lapsed.lapses, 2);
  assert.equal(lapsed.interval, 8);
  assert.ok(Math.abs(lapsed.ease - 2.3) < 1e-9);
  assert.equal(lapsed.due, NOW + 10 * MIN);
  const back = S.schedule(lapsed, 'good', NOW + 10 * MIN);
  assert.equal(back.phase, 'review');
  assert.equal(back.interval, 8);
});

test('ease and interval stay inside their bounds', () => {
  let s = { phase: 'review', step: 0, interval: 300, ease: 2.95, reps: 1, lapses: 0, due: NOW, last: 0 };
  for (let i = 0; i < 6; i++) s = S.schedule(s, 'easy', NOW);
  assert.ok(s.interval <= 365 && s.ease <= 3);
  let h = { ...s, ease: 1.35 };
  for (let i = 0; i < 6; i++) h = S.schedule(h, 'hard', NOW);
  assert.ok(h.ease >= 1.3);
});

test('schedule is pure and rejects unknown grades', () => {
  const s = S.newState(NOW);
  const copy = JSON.stringify(s);
  S.schedule(s, 'good', NOW);
  assert.equal(JSON.stringify(s), copy);
  assert.throws(() => S.schedule(s, 'perfect', NOW), RangeError);
});

test('previewIntervals and formatInterval', () => {
  const p = S.previewIntervals(S.newState(NOW), NOW);
  assert.equal(S.formatInterval(p.again), '1m');
  assert.equal(S.formatInterval(p.good), '10m');
  assert.equal(S.formatInterval(p.easy), '4d');
  assert.equal(S.formatInterval(45 * DAY), '1.5mo');
  assert.equal(S.formatInterval(3 * 3_600_000), '3h');
  assert.equal(S.formatInterval(4 * DAY, 'ar'), '4ي');
});

test('sanitizeSrsData drops junk and clamps values', () => {
  const data = S.sanitizeSrsData({
    cards: {
      'w:de:haus': { phase: 'review', step: 9, interval: 9999, ease: 0, reps: -4, lapses: 2.6, due: 'x', last: 5 },
      'bad id': { phase: 'review' },
      'w:en:cat': { phase: 'nope' },
      's:en:abcdefghijk:1000': 'string',
    },
    daily: { date: '2026-11-29', newDone: 3 },
  });
  assert.deepEqual(Object.keys(data.cards), ['w:de:haus']);
  const c = data.cards['w:de:haus'];
  assert.equal(c.step, 1);
  assert.equal(c.interval, 365);
  assert.equal(c.ease, 1.3);
  assert.equal(c.reps, 0);
  assert.equal(c.lapses, 3);
  assert.equal(c.due, 0);
  assert.deepEqual(data.daily, { date: '2026-11-29', newDone: 3 });
  assert.deepEqual(S.sanitizeSrsData('nonsense'), { v: 1, cards: {}, daily: { date: '', newDone: 0 } });
});

const card = (id, createdAt, extra = {}) => ({ id, kind: 'word', language: 'de', createdAt, ...extra });

test('buildQueue: learning first, then due reviews, then new up to the daily limit, then learn-ahead', () => {
  const cards = [card('w:de:neu1', 1), card('w:de:neu2', 2), card('w:de:neu3', 3), card('w:de:rev', 4), card('w:de:lern', 5), card('w:de:spaeter', 6), card('w:de:fern', 7)];
  const rev = { ...S.newState(0), phase: 'review', interval: 3, due: NOW - DAY };
  const data = S.sanitizeSrsData({
    cards: {
      'w:de:rev': rev,
      'w:de:lern': { ...rev, phase: 'learn', due: NOW - MIN },
      'w:de:spaeter': { ...rev, phase: 'learn', due: NOW + 5 * MIN },
      'w:de:fern': { ...rev, phase: 'review', due: NOW + 5 * DAY },
    },
    daily: { date: '2026-11-29', newDone: 0 },
  });
  const queue = S.buildQueue(cards, data, NOW, { newLimit: 2, today: '2026-11-29' });
  assert.deepEqual(queue.map((q) => q.card.id), ['w:de:lern', 'w:de:rev', 'w:de:neu1', 'w:de:neu2', 'w:de:spaeter']);
  assert.deepEqual(queue.map((q) => q.kind), ['learning', 'review', 'new', 'new', 'learning']);
});

test('buildQueue: the daily new-card limit counts what was already started today', () => {
  const cards = [card('w:de:a', 1), card('w:de:b', 2)];
  const data = S.sanitizeSrsData({ cards: {}, daily: { date: '2026-11-29', newDone: 1 } });
  assert.equal(S.buildQueue(cards, data, NOW, { newLimit: 1, today: '2026-11-29' }).length, 0);
  assert.equal(S.buildQueue(cards, data, NOW, { newLimit: 1, today: '2026-11-30' }).length, 1);
});

test('buildQueue: filters by kind and language', () => {
  const cards = [card('w:de:a', 1), card('s:en:abcdefghijk:1', 2, { kind: 'sentence', language: 'en' })];
  const data = S.sanitizeSrsData(null);
  assert.deepEqual(S.buildQueue(cards, data, NOW, { kind: 'sentence' }).map((q) => q.card.id), ['s:en:abcdefghijk:1']);
  assert.deepEqual(S.buildQueue(cards, data, NOW, { language: 'de' }).map((q) => q.card.id), ['w:de:a']);
});

test('applyGrade counts new cards once per day and does not mutate the input', () => {
  const data = S.sanitizeSrsData(null);
  const a = S.applyGrade(data, 'w:de:a', 'good', NOW, '2026-11-29');
  assert.equal(a.daily.newDone, 1);
  const b = S.applyGrade(a, 'w:de:a', 'good', NOW, '2026-11-29');
  assert.equal(b.daily.newDone, 1, 'second answer for the same card is not a new card');
  assert.equal(Object.keys(data.cards).length, 0);
  assert.equal(S.applyGrade(b, 'w:de:b', 'easy', NOW, '2026-11-30').daily.newDone, 1, 'a new day starts from zero');
});

test('summarizeSrs counts phases', () => {
  const cards = [card('w:de:a', 1), card('w:de:b', 2), card('w:de:c', 3), card('w:de:d', 4)];
  const data = S.sanitizeSrsData({ cards: {
    'w:de:b': { phase: 'learn', due: NOW - 1 },
    'w:de:c': { phase: 'review', interval: 5, due: NOW - 1 },
    'w:de:d': { phase: 'review', interval: 40, due: NOW + DAY },
  } });
  assert.deepEqual(S.summarizeSrs(cards, data, NOW), { total: 4, fresh: 1, learning: 1, young: 1, mature: 1, due: 2 });
});

test('loadSrs falls back to empty data when storage fails', async () => {
  const original = console.error;
  console.error = () => {};
  try {
    const data = await S.loadSrs({ get: async () => { throw new Error('boom'); } });
    assert.deepEqual(data.cards, {});
  } finally {
    console.error = original;
  }
});
