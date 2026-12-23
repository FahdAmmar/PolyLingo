'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../features/srs.js');

const NOW = Date.UTC(2026, 10, 29, 10, 0, 0);
const MIN = 60_000;
const DAY = 86_400_000;

const REF = require('./fixtures/fsrs-reference.json');
const REF_NOW = Date.UTC(2026, 11, 19, 10, 0, 0);
const near = (a, b, what) => assert.ok(Math.abs(a - b) < 1e-6, `${what}: ${a} vs ${b}`);
const PHASE = { 1: 'learn', 2: 'review', 3: 'relearn' };

test('new card: good, good graduates to a review after the two learning steps', () => {
  let s = S.newState(NOW);
  s = S.schedule(s, 'good', NOW);
  assert.equal(s.phase, 'learn');
  assert.equal(s.due, NOW + 10 * MIN);
  s = S.schedule(s, 'good', NOW + 10 * MIN);
  assert.equal(s.phase, 'review');
  assert.equal(s.interval, 2);
  assert.equal(s.due, NOW + 10 * MIN + 2 * DAY);
});

test('new card: easy graduates at once; again goes back to the first step; hard repeats the step', () => {
  const easy = S.schedule(S.newState(NOW), 'easy', NOW);
  assert.equal(easy.phase, 'review');
  assert.equal(easy.interval, 8);
  const learning = S.schedule(S.newState(NOW), 'good', NOW);
  assert.equal(S.schedule(learning, 'again', NOW).due, NOW + MIN);
  assert.equal(S.schedule(learning, 'hard', NOW).due, NOW + 10 * MIN);
});

test('FSRS matches the reference library (ts-fsrs): the first answer on a new card', () => {
  assert.equal(REF.firstAnswer.length, 4);
  for (const row of REF.firstAnswer) {
    const c = S.schedule(S.newState(REF_NOW), row.grade, REF_NOW);
    near(c.stability, row.stability, `${row.grade} stability`);
    near(c.difficulty, row.difficulty, `${row.grade} difficulty`);
  }
});

test('FSRS matches the reference library: every review answer over a grid of stability, difficulty, delay and retention', () => {
  assert.equal(REF.review.length, 225);
  let intervals = 0;
  for (const row of REF.review) {
    const base = { phase: 'review', step: 0, interval: 5, ease: 2.5, reps: 4, lapses: 0, due: REF_NOW, last: REF_NOW - row.days * DAY, stability: row.stability, difficulty: row.difficulty };
    for (const grade of ['again', 'hard', 'good', 'easy']) {
      const got = S.schedule(base, grade, REF_NOW, { retention: row.retention });
      const want = row[grade];
      const label = `S=${row.stability} D=${row.difficulty} t=${row.days} r=${row.retention} ${grade}`;
      near(got.stability, want.stability, `${label} stability`);
      near(got.difficulty, want.difficulty, `${label} difficulty`);
      assert.equal(got.phase, grade === 'again' ? 'relearn' : 'review', label);
      if (grade !== 'again' && want.scheduledDays <= 365) {
        assert.equal(got.interval, want.scheduledDays, `${label} interval`);
        intervals++;
      }
    }
  }
  assert.ok(intervals > 400, `${intervals} intervals compared`);
});

test('FSRS matches the reference library along whole paths through learning, review, a lapse and relearning', () => {
  assert.equal(REF.paths.length, 4);
  for (const { path, steps } of REF.paths) {
    let card = S.newState(REF_NOW);
    let at = REF_NOW;
    path.forEach(([grade, minutes], i) => {
      at += minutes * MIN;
      card = S.schedule(card, grade, at);
      const want = steps[i];
      const label = `${JSON.stringify(path)} step ${i} (${grade})`;
      assert.equal(card.phase, PHASE[want.state], label);
      near(card.stability, want.stability, `${label} stability`);
      near(card.difficulty, want.difficulty, `${label} difficulty`);
      if (card.phase === 'review') assert.equal(card.interval, want.scheduledDays, `${label} interval`);
      assert.equal(card.lapses, want.lapses, label);
    });
  }
});

test('review: Hard < Good < Easy by at least a day, and the interval never passes a year', () => {
  const base = { phase: 'review', step: 0, interval: 1, ease: 2.5, reps: 3, lapses: 0, due: NOW, last: NOW - DAY, stability: 0.5, difficulty: 6 };
  const [h, g, e] = ['hard', 'good', 'easy'].map((x) => S.schedule(base, x, NOW).interval);
  assert.ok(h >= 1 && g > h && e > g, `${h} ${g} ${e}`);
  const old = { ...base, stability: 20000, difficulty: 1, last: NOW - 30 * DAY };
  for (const grade of ['hard', 'good', 'easy']) assert.equal(S.schedule(old, grade, NOW).interval, 365);
});

test('review: a lapse relearns after 10 minutes and good brings the card back to review', () => {
  const base = { phase: 'review', step: 0, interval: 20, ease: 2.5, reps: 9, lapses: 1, due: NOW, last: NOW - 20 * DAY, stability: 20, difficulty: 5 };
  const lapsed = S.schedule(base, 'again', NOW);
  assert.equal(lapsed.phase, 'relearn');
  assert.equal(lapsed.lapses, 2);
  assert.equal(lapsed.due, NOW + 10 * MIN);
  assert.ok(lapsed.stability < base.stability, 'forgetting lowers the stability');
  assert.ok(lapsed.difficulty > base.difficulty, 'and raises the difficulty');
  assert.equal(S.schedule(lapsed, 'hard', NOW + 10 * MIN).phase, 'relearn');
  const back = S.schedule(lapsed, 'good', NOW + 10 * MIN);
  assert.equal(back.phase, 'review');
  assert.ok(back.interval >= 1);
});

test('a higher requested retention gives shorter intervals; the retention is sanitized', () => {
  const base = { phase: 'review', step: 0, interval: 10, ease: 2.5, reps: 5, lapses: 0, due: NOW, last: NOW - 10 * DAY, stability: 10, difficulty: 5 };
  const at = (retention) => S.schedule(base, 'good', NOW, { retention }).interval;
  assert.ok(at(0.85) > at(0.9) && at(0.9) > at(0.95), `${at(0.85)} ${at(0.9)} ${at(0.95)}`);
  assert.equal(at(undefined), at(0.9));
  assert.equal(at('x'), at(0.9));
  assert.equal(S.sanitizeRetention(5), 0.99);
  assert.equal(S.sanitizeRetention(0.1), 0.7);
  assert.equal(S.sanitizeRetention(NaN), 0.9);
  near(S.recallProbability(10, 10), 0.9, 'recall after exactly one stability');
});

test('a card saved by 0.1 (SM-2) carries on: interval becomes stability, ease maps to difficulty', () => {
  const legacy = { phase: 'review', step: 0, interval: 10, ease: 2.5, reps: 5, lapses: 0, due: NOW, last: NOW - 10 * DAY };
  const equal = { ...legacy, stability: 10, difficulty: 5 };
  for (const grade of ['again', 'hard', 'good', 'easy']) {
    assert.deepEqual(S.schedule(legacy, grade, NOW), { ...S.schedule(equal, grade, NOW) }, grade);
  }
  assert.ok(S.schedule(legacy, 'good', NOW).stability > 10, 'the answer writes a real memory state');
  const difficulty = (ease) => S.schedule({ ...legacy, ease }, 'good', NOW).difficulty;
  assert.ok(difficulty(1.3) > difficulty(2.5) && difficulty(2.5) > difficulty(3), 'harder cards stay harder');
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
  assert.equal(S.formatInterval(p.easy), '8d');
  assert.equal(S.formatInterval(45 * DAY), '1.5mo');
  assert.equal(S.formatInterval(3 * 3_600_000), '3h');
  assert.equal(S.formatInterval(4 * DAY, 'ar'), '4ي');
});

test('sanitizeSrsData drops junk and clamps values', () => {
  const data = S.sanitizeSrsData({
    cards: {
      'w:de:haus': { phase: 'review', step: 9, interval: 9999, ease: 0, reps: -4, lapses: 2.6, due: 'x', last: 5, stability: 7, difficulty: 0.2 },
      'w:de:mit': { phase: 'review', stability: 7.5, difficulty: 4.5, interval: 8 },
      'bad id': { phase: 'review' },
      'w:en:cat': { phase: 'nope' },
      's:en:abcdefghijk:1000': 'string',
    },
    daily: { date: '2026-11-29', newDone: 3 },
  });
  assert.deepEqual(Object.keys(data.cards), ['w:de:haus', 'w:de:mit']);
  const c = data.cards['w:de:haus'];
  assert.equal(c.step, 1);
  assert.equal(c.interval, 365);
  assert.equal(c.ease, 1.3);
  assert.equal(c.reps, 0);
  assert.equal(c.lapses, 3);
  assert.equal(c.due, 0);
  assert.deepEqual([c.stability, c.difficulty], [0, 0], 'both parts of the memory or neither');
  assert.deepEqual([data.cards['w:de:mit'].stability, data.cards['w:de:mit'].difficulty], [7.5, 4.5]);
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
