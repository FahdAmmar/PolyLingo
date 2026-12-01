/**
 * Spaced repetition — PolyLingo 0.1
 *
 * A small, deterministic SM-2 style scheduler for the saved words and sentences.
 * No DOM, no randomness (no "fuzz"): the same grade at the same time always gives the same result,
 * which keeps it unit-testable and keeps the review page predictable.
 *
 * Card life cycle:  new -> learn (steps of 1 and 10 minutes) -> review (days) -> relearn (after a lapse).
 * Everything stored is re-validated on read (storage is an input boundary).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.PolyLingoFeatures = Object.assign(root.PolyLingoFeatures || {}, api);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MINUTE = 60_000;
  const DAY = 86_400_000;
  const SRS_KEY = 'polylingo.srs';
  const LEARN_STEPS = [MINUTE, 10 * MINUTE];
  const RELEARN_STEP = 10 * MINUTE;
  const LEARN_AHEAD = 20 * MINUTE;
  const START_EASE = 2.5;
  const MIN_EASE = 1.3;
  const MAX_EASE = 3;
  const MAX_INTERVAL_DAYS = 365;
  const MAX_CARDS = 50_000;
  const GRADES = /** @type {const} */ (['again', 'hard', 'good', 'easy']);
  const PHASES = ['new', 'learn', 'review', 'relearn'];
  const CARD_ID = /^[ws]:[a-z]{2,3}(?:-[a-z]+)?:.{1,200}$/;

  /**
   * @typedef {'again'|'hard'|'good'|'easy'} Grade
   * @typedef {{phase:string, step:number, interval:number, ease:number, reps:number, lapses:number, due:number, last:number}} CardState
   * @typedef {{v:1, cards:Record<string,CardState>, daily:{date:string, newDone:number}}} SrsData
   */

  const clamp = (value, min, max, fallback) =>
    typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

  /** @param {number} now @returns {CardState} */
  function newState(now) {
    return { phase: 'new', step: 0, interval: 0, ease: START_EASE, reps: 0, lapses: 0, due: now, last: 0 };
  }

  /**
   * @param {CardState} state
   * @param {Grade} grade
   * @param {number} now
   * @returns {CardState} a new object; the input is never mutated
   */
  function schedule(state, grade, now) {
    if (!GRADES.includes(grade)) throw new RangeError(`unknown grade: ${grade}`);
    const next = { ...state, reps: state.reps + 1, last: now };
    const days = (n) => Math.min(MAX_INTERVAL_DAYS, Math.max(1, Math.round(n)));

    if (state.phase === 'new' || state.phase === 'learn') {
      next.phase = 'learn';
      if (grade === 'again') {
        next.step = 0;
        next.due = now + LEARN_STEPS[0];
      } else if (grade === 'hard') {
        next.due = now + LEARN_STEPS[Math.min(state.step, LEARN_STEPS.length - 1)];
      } else if (grade === 'good' && state.step + 1 < LEARN_STEPS.length) {
        next.step = state.step + 1;
        next.due = now + LEARN_STEPS[next.step];
      } else {
        next.phase = 'review';
        next.step = 0;
        next.interval = grade === 'easy' ? 4 : 1;
        next.due = now + next.interval * DAY;
      }
      return next;
    }

    if (state.phase === 'relearn') {
      if (grade === 'again' || grade === 'hard') {
        next.due = now + RELEARN_STEP;
      } else {
        next.phase = 'review';
        next.interval = days(state.interval + (grade === 'easy' ? 1 : 0));
        next.due = now + next.interval * DAY;
      }
      return next;
    }

    // review
    if (grade === 'again') {
      next.phase = 'relearn';
      next.lapses = state.lapses + 1;
      next.ease = Math.max(MIN_EASE, state.ease - 0.2);
      next.interval = days(state.interval * 0.4);
      next.due = now + RELEARN_STEP;
    } else if (grade === 'hard') {
      next.ease = Math.max(MIN_EASE, state.ease - 0.15);
      next.interval = days(Math.max(state.interval + 1, state.interval * 1.2));
      next.due = now + next.interval * DAY;
    } else if (grade === 'good') {
      next.interval = days(Math.max(state.interval + 1, state.interval * state.ease));
      next.due = now + next.interval * DAY;
    } else {
      next.ease = Math.min(MAX_EASE, state.ease + 0.15);
      next.interval = days(Math.max(state.interval + 2, state.interval * state.ease * 1.3));
      next.due = now + next.interval * DAY;
    }
    return next;
  }

  /** @returns {Record<Grade, number>} milliseconds until the card is due again, per grade */
  function previewIntervals(state, now) {
    const out = /** @type {Record<Grade, number>} */ ({ again: 0, hard: 0, good: 0, easy: 0 });
    for (const grade of GRADES) out[grade] = schedule(state, grade, now).due - now;
    return out;
  }

  const UNITS = {
    en: { m: 'm', h: 'h', d: 'd', mo: 'mo', y: 'y' },
    ar: { m: 'د', h: 'س', d: 'ي', mo: 'ش', y: 'سنة' },
  };

  /** 600000 -> "10m", 86400000 -> "1d", 40 days -> "1.3mo" */
  function formatInterval(ms, lang = 'en') {
    const u = UNITS[lang === 'ar' ? 'ar' : 'en'];
    const trim = (n) => String(Math.round(n * 10) / 10);
    if (ms < 90 * MINUTE) return `${Math.max(1, Math.round(ms / MINUTE))}${u.m}`;
    if (ms < DAY) return `${Math.round(ms / (60 * MINUTE))}${u.h}`;
    const days = ms / DAY;
    if (days < 30) return `${Math.round(days)}${u.d}`;
    if (days < 365) return `${trim(days / 30)}${u.mo}`;
    return `${trim(days / 365)}${u.y}`;
  }

  /** @param {unknown} raw @returns {SrsData} */
  function sanitizeSrsData(raw) {
    const data = { v: /** @type {1} */ (1), cards: /** @type {Record<string,CardState>} */ ({}), daily: { date: '', newDone: 0 } };
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return data;
    const source = /** @type {Record<string, any>} */ (raw);
    const cards = typeof source.cards === 'object' && source.cards !== null ? source.cards : {};
    let count = 0;
    for (const id of Object.keys(cards)) {
      if (count >= MAX_CARDS) break;
      const c = cards[id];
      if (!CARD_ID.test(id) || typeof c !== 'object' || c === null || !PHASES.includes(c.phase)) continue;
      data.cards[id] = {
        phase: c.phase,
        step: Math.round(clamp(c.step, 0, LEARN_STEPS.length - 1, 0)),
        interval: clamp(c.interval, 0, MAX_INTERVAL_DAYS, 0),
        ease: clamp(c.ease, MIN_EASE, MAX_EASE, START_EASE),
        reps: Math.round(clamp(c.reps, 0, 1e6, 0)),
        lapses: Math.round(clamp(c.lapses, 0, 1e6, 0)),
        due: clamp(c.due, 0, 2 ** 53 - 1, 0),
        last: clamp(c.last, 0, 2 ** 53 - 1, 0),
      };
      count++;
    }
    const daily = typeof source.daily === 'object' && source.daily !== null ? source.daily : {};
    if (typeof daily.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(daily.date)) {
      data.daily = { date: daily.date, newDone: Math.round(clamp(daily.newDone, 0, 1e4, 0)) };
    }
    return data;
  }

  /** @param {SrsData} data @param {string} today YYYY-MM-DD */
  function newDoneToday(data, today) {
    return data.daily.date === today ? data.daily.newDone : 0;
  }

  /**
   * Records the answer in `data` (returns a new object).
   * @param {SrsData} data
   * @param {string} id
   * @param {Grade} grade
   * @param {number} now
   * @param {string} today YYYY-MM-DD
   */
  function applyGrade(data, id, grade, now, today) {
    const before = data.cards[id] ?? newState(now);
    const wasNew = before.phase === 'new';
    const daily = data.daily.date === today ? { ...data.daily } : { date: today, newDone: 0 };
    if (wasNew) daily.newDone += 1;
    return { v: 1, cards: { ...data.cards, [id]: schedule(before, grade, now) }, daily };
  }

  /**
   * Orders what to study now: learning cards that are due, then due reviews (oldest first), then new
   * cards up to the daily limit, then cards still in learning that come due within the next 20 minutes.
   * @param {{id:string, kind:string, language:string, createdAt:number}[]} cards
   * @param {SrsData} data
   * @param {number} now
   * @param {{newLimit?:number, reviewLimit?:number, kind?:string, language?:string, today?:string}} [options]
   */
  function buildQueue(cards, data, now, options = {}) {
    const newLimit = options.newLimit ?? 10;
    const reviewLimit = options.reviewLimit ?? 100;
    const left = Math.max(0, newLimit - newDoneToday(data, options.today ?? ''));
    const learning = [];
    const reviews = [];
    const fresh = [];
    const ahead = [];
    for (const card of cards) {
      if (options.kind && options.kind !== 'all' && card.kind !== options.kind) continue;
      if (options.language && options.language !== 'all' && card.language !== options.language) continue;
      const state = data.cards[card.id];
      if (!state || state.phase === 'new') {
        fresh.push({ card, state: state ?? newState(now), kind: 'new' });
      } else if (state.phase === 'learn' || state.phase === 'relearn') {
        (state.due <= now ? learning : state.due <= now + LEARN_AHEAD ? ahead : []).push({ card, state, kind: 'learning' });
      } else if (state.due <= now) {
        reviews.push({ card, state, kind: 'review' });
      }
    }
    const byDue = (a, b) => a.state.due - b.state.due;
    learning.sort(byDue);
    ahead.sort(byDue);
    reviews.sort(byDue);
    fresh.sort((a, b) => a.card.createdAt - b.card.createdAt);
    return [...learning, ...reviews.slice(0, reviewLimit), ...fresh.slice(0, left), ...ahead];
  }

  /** Counts for the progress tab. A review card with an interval of 21+ days is "mature". */
  function summarizeSrs(cards, data, now) {
    const out = { total: cards.length, fresh: 0, learning: 0, young: 0, mature: 0, due: 0 };
    for (const card of cards) {
      const s = data.cards[card.id];
      if (!s || s.phase === 'new') out.fresh++;
      else if (s.phase === 'learn' || s.phase === 'relearn') {
        out.learning++;
        if (s.due <= now) out.due++;
      } else {
        if (s.interval >= 21) out.mature++;
        else out.young++;
        if (s.due <= now) out.due++;
      }
    }
    return out;
  }

  async function loadSrs(storage) {
    try {
      return sanitizeSrsData((await storage.get(SRS_KEY))[SRS_KEY]);
    } catch (error) {
      console.error('[PolyLingo] failed to load review data', error);
      return sanitizeSrsData(null);
    }
  }

  async function saveSrs(storage, data) {
    await storage.set({ [SRS_KEY]: data });
  }

  return {
    SRS_KEY, SRS_GRADES: GRADES, newState, schedule, previewIntervals, formatInterval,
    sanitizeSrsData, applyGrade, newDoneToday, buildQueue, summarizeSrs, loadSrs, saveSrs,
  };
});
