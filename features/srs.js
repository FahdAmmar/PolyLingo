/**
 * Spaced repetition — PolyLingo 0.3
 *
 * A deterministic FSRS-6 scheduler for the saved words and sentences (it replaces the simplified SM-2 of 0.1).
 * No DOM, no randomness (no "fuzz"): the same grade at the same time always gives the same result,
 * which keeps it unit-testable and keeps the review page predictable.
 *
 * Card life cycle:  new -> learn (steps of 1 and 10 minutes) -> review (days) -> relearn (after a lapse).
 * The steps are unchanged from 0.1. What FSRS decides is the memory of the card (`stability` in days, `difficulty`
 * 1..10) and from it the interval for a requested retention (90 % by default).
 *
 * The formulas and the 21 default weights are those of the open-spaced-repetition reference (ts-fsrs 5.4.2, FSRS-6
 * with short-term scheduling, no fuzz); tests/srs.test.js compares the results with values produced by that library.
 * Deliberate differences: the learning steps (Hard repeats the step) and a cap of one year on the interval.
 *
 * Cards stored by 0.1 have no memory state. On their next review the interval becomes the stability and the ease
 * factor maps linearly to a difficulty (1.3 -> 9, 2.5 -> 5, 3.0 -> 1), so nobody starts over.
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
  // `ease` is only the 0.1 (SM-2) leftover: it is kept in storage and used once, to migrate a card to FSRS.
  const START_EASE = 2.5;
  const MIN_EASE = 1.3;
  const MAX_EASE = 3;
  const MAX_INTERVAL_DAYS = 365;
  const DEFAULT_RETENTION = 0.9;
  const S_MIN = 0.001;
  const S_MAX = 36_500;
  /** FSRS-6 default weights (reference implementation). w[20] is the decay of the forgetting curve. */
  const W = Object.freeze([0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542]);
  const GRADE_NUMBER = { again: 1, hard: 2, good: 3, easy: 4 };
  const MAX_CARDS = 50_000;
  const GRADES = /** @type {const} */ (['again', 'hard', 'good', 'easy']);
  const PHASES = ['new', 'learn', 'review', 'relearn'];
  const CARD_ID = /^[ws]:[a-z]{2,3}(?:-[a-z]+)?:.{1,200}$/;

  /**
   * @typedef {'again'|'hard'|'good'|'easy'} Grade
   * @typedef {{phase:string, step:number, interval:number, ease:number, reps:number, lapses:number, due:number, last:number, stability:number, difficulty:number}} CardState
   * @typedef {{v:1, cards:Record<string,CardState>, daily:{date:string, newDone:number}}} SrsData
   */

  const clamp = (value, min, max, fallback) =>
    typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

  /** @param {number} now @returns {CardState} */
  function newState(now) {
    return { phase: 'new', step: 0, interval: 0, ease: START_EASE, reps: 0, lapses: 0, due: now, last: 0, stability: 0, difficulty: 0 };
  }

  const round8 = (x) => Math.round(x * 1e8) / 1e8;
  const between = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
  const DECAY = -W[20];
  const FACTOR = round8(Math.exp(Math.log(0.9) / DECAY) - 1);

  /** @param {unknown} value a requested retention, 0.7 to 0.99; anything else gives the default */
  function sanitizeRetention(value) {
    return typeof value === 'number' && Number.isFinite(value) ? between(value, 0.7, 0.99) : DEFAULT_RETENTION;
  }

  /** Probability of recalling a card `days` after the last review. */
  const recallProbability = (days, stability) => round8((1 + (FACTOR * days) / stability) ** DECAY);
  /** Days until the recall probability falls to `retention`, as the whole days the scheduler uses. */
  const intervalDays = (stability, retention) => Math.max(1, Math.round(stability * round8((retention ** (1 / DECAY) - 1) / FACTOR)));

  const initialDifficulty = (g) => round8(W[4] - Math.exp((g - 1) * W[5]) + 1);
  const initialMemory = (g) => ({ s: Math.max(W[g - 1], 0.1), d: between(initialDifficulty(g), 1, 10) });

  function nextDifficulty(d, g) {
    const damped = d + round8((-W[6] * (g - 3) * (10 - d)) / 9);
    return between(round8(W[7] * initialDifficulty(4) + (1 - W[7]) * damped), 1, 10);
  }

  /** The memory after an answer. `days` is the whole days since the last review (0 inside a learning step). */
  function nextMemory(memory, days, g) {
    const { s, d } = memory;
    const r = recallProbability(days, s);
    let next;
    if (days === 0) {
      // Same-day review (a learning or relearning step): short-term stability.
      const gain = s ** -W[19] * Math.exp(W[17] * (g - 3 + W[18]));
      next = round8(between(s * (g >= 2 ? Math.max(gain, 1) : gain), S_MIN, S_MAX));
    } else if (g === 1) {
      const afterFail = round8(between(W[11] * d ** -W[12] * ((s + 1) ** W[13] - 1) * Math.exp((1 - r) * W[14]), S_MIN, S_MAX));
      next = Math.min(Math.max(round8(s / Math.exp(W[17] * W[18])), S_MIN), afterFail);
    } else {
      const hardPenalty = g === 2 ? W[15] : 1;
      const easyBonus = g === 4 ? W[16] : 1;
      next = round8(between(s * (1 + Math.exp(W[8]) * (11 - d) * s ** -W[9] * (Math.exp((1 - r) * W[10]) - 1) * hardPenalty * easyBonus), S_MIN, S_MAX));
    }
    return { s: next, d: nextDifficulty(d, g) };
  }

  /** The memory of a card; for a 0.1 card the interval and the ease factor stand in for it (see the header). */
  function memoryOf(state) {
    if (state.stability >= S_MIN && state.difficulty >= 1) return { s: state.stability, d: state.difficulty };
    if ((state.phase === 'review' || state.phase === 'relearn') && state.interval > 0) {
      const ease = between(state.ease, MIN_EASE, MAX_EASE);
      const d = ease >= START_EASE ? 5 - (4 * (ease - START_EASE)) / (MAX_EASE - START_EASE) : 5 + (4 * (START_EASE - ease)) / (START_EASE - MIN_EASE);
      return { s: Math.max(state.interval, 0.1), d: between(round8(d), 1, 10) };
    }
    return null;
  }

  /**
   * @param {CardState} state
   * @param {Grade} grade
   * @param {number} now
   * @param {{retention?:number}} [options] requested retention, 0.7 to 0.99 (default 0.9)
   * @returns {CardState} a new object; the input is never mutated
   */
  function schedule(state, grade, now, options = {}) {
    if (!GRADES.includes(grade)) throw new RangeError(`unknown grade: ${grade}`);
    const retention = sanitizeRetention(options.retention);
    const g = GRADE_NUMBER[grade];
    const memory = memoryOf(state);
    const days = state.last > 0 ? Math.max(0, Math.floor((now - state.last) / DAY)) : 0;
    const after = (grade_) => (memory ? nextMemory(memory, days, grade_) : initialMemory(grade_));
    const cap = (n) => Math.min(MAX_INTERVAL_DAYS, Math.max(1, n));
    const mine = after(g);
    const next = { ...state, reps: state.reps + 1, last: now, stability: mine.s, difficulty: mine.d };

    /** Leaving a learning step: the interval comes from the stability of this answer alone. */
    const graduate = () => {
      next.phase = 'review';
      next.step = 0;
      next.interval = cap(intervalDays(mine.s, retention));
      next.due = now + next.interval * DAY;
      return next;
    };
    /** In a review, Hard, Good and Easy never share a day: each is at least one day longer than the one before. */
    const review = () => {
      const goodRaw = intervalDays(after(3).s, retention);
      const hard = Math.min(intervalDays(after(2).s, retention), goodRaw);
      const good = Math.max(goodRaw, hard + 1);
      const ladder = { hard, good, easy: Math.max(intervalDays(after(4).s, retention), good + 1) };
      next.interval = cap(ladder[grade]);
      next.due = now + next.interval * DAY;
      return next;
    };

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
        return graduate();
      }
      return next;
    }

    if (state.phase === 'relearn') {
      if (grade === 'again' || grade === 'hard') {
        next.due = now + RELEARN_STEP;
        return next;
      }
      return graduate();
    }

    // review
    if (grade === 'again') {
      next.phase = 'relearn';
      next.lapses = state.lapses + 1;
      next.interval = cap(intervalDays(mine.s, retention));
      next.due = now + RELEARN_STEP;
      return next;
    }
    return review();
  }

  /** @returns {Record<Grade, number>} milliseconds until the card is due again, per grade */
  function previewIntervals(state, now, options = {}) {
    const out = /** @type {Record<Grade, number>} */ ({ again: 0, hard: 0, good: 0, easy: 0 });
    for (const grade of GRADES) out[grade] = schedule(state, grade, now, options).due - now;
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

  /** A card has both parts of the FSRS memory or neither (a card of 0.1 has none until it is reviewed). */
  function memoryFields(c) {
    const stability = clamp(c.stability, 0, S_MAX, 0);
    const difficulty = clamp(c.difficulty, 0, 10, 0);
    return stability >= S_MIN && difficulty >= 1 ? { stability, difficulty } : { stability: 0, difficulty: 0 };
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
        ...memoryFields(c),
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
   * @param {{retention?:number}} [options]
   */
  function applyGrade(data, id, grade, now, today, options = {}) {
    const before = data.cards[id] ?? newState(now);
    const wasNew = before.phase === 'new';
    const daily = data.daily.date === today ? { ...data.daily } : { date: today, newDone: 0 };
    if (wasNew) daily.newDone += 1;
    return { v: 1, cards: { ...data.cards, [id]: schedule(before, grade, now, options) }, daily };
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
    SRS_KEY, SRS_GRADES: GRADES, DEFAULT_RETENTION, sanitizeRetention, recallProbability, newState, schedule, previewIntervals, formatInterval,
    sanitizeSrsData, applyGrade, newDoneToday, buildQueue, summarizeSrs, loadSrs, saveSrs,
  };
});
