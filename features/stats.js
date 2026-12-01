/**
 * Local progress — PolyLingo 0.1
 *
 * Counts, per calendar day, minutes watched with PolyLingo on, words and sentences saved, scene
 * replays and review answers. Everything stays in chrome.storage.local (`polylingo.stats`); nothing
 * is sent anywhere. Only the last 120 days are kept.
 *
 * - `StatsWriter` serialises read-modify-write so two quick events in one tab never lose an update.
 *   (Two tabs writing at the same instant can still overwrite each other; the loss is a few seconds.)
 * - `createWatchTimer` has no polling: it only reads the clock on play / pause / ended / hide events.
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

  const STATS_KEY = 'polylingo.stats';
  const KEEP_DAYS = 120;
  const FIELDS = ['ms', 'words', 'sentences', 'replays', 'reviews', 'dictations'];
  const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;
  const MAX_SEGMENT_MS = 6 * 3_600_000;
  const ACTIVE_MS = 60_000;

  const pad = (n) => String(n).padStart(2, '0');

  /** Local calendar day, e.g. "2026-11-29". */
  function dayKey(ms) {
    const d = new Date(ms);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function shiftDay(key, delta) {
    const [y, m, d] = key.split('-').map(Number);
    return dayKey(new Date(y, m - 1, d + delta, 12).getTime());
  }

  const emptyDay = () => ({ ms: 0, words: 0, sentences: 0, replays: 0, reviews: 0, dictations: 0 });
  const emptyStats = () => ({ v: 1, days: {} });

  function sanitizeStats(raw) {
    const out = emptyStats();
    const days = typeof raw === 'object' && raw !== null && typeof raw.days === 'object' && raw.days !== null ? raw.days : {};
    for (const key of Object.keys(days)) {
      if (!DAY_KEY.test(key) || typeof days[key] !== 'object' || days[key] === null) continue;
      const day = emptyDay();
      for (const field of FIELDS) {
        const value = days[key][field];
        day[field] = typeof value === 'number' && Number.isFinite(value) ? Math.min(1e9, Math.max(0, Math.round(value))) : 0;
      }
      out.days[key] = day;
    }
    return out;
  }

  function bump(stats, key, field, amount) {
    if (!FIELDS.includes(field) || !DAY_KEY.test(key) || !(amount > 0)) return stats;
    const day = stats.days[key] ?? emptyDay();
    return { v: 1, days: { ...stats.days, [key]: { ...day, [field]: day[field] + Math.round(amount) } } };
  }

  function prune(stats, todayKey, keep = KEEP_DAYS) {
    const oldest = shiftDay(todayKey, -(keep - 1));
    const days = {};
    for (const key of Object.keys(stats.days)) if (key >= oldest) days[key] = stats.days[key];
    return { v: 1, days };
  }

  const isActive = (day) => !!day && (day.ms >= ACTIVE_MS || day.words + day.sentences + day.replays + day.reviews + day.dictations > 0);

  /** @returns {{current:number, best:number}} consecutive active days; today may still be empty. */
  function streaks(stats, todayKey) {
    let current = 0;
    let cursor = isActive(stats.days[todayKey]) ? todayKey : shiftDay(todayKey, -1);
    while (isActive(stats.days[cursor])) {
      current++;
      cursor = shiftDay(cursor, -1);
    }
    let best = 0;
    let run = 0;
    let prev = '';
    for (const key of Object.keys(stats.days).sort()) {
      if (!isActive(stats.days[key])) continue;
      run = prev !== '' && shiftDay(prev, 1) === key ? run + 1 : 1;
      prev = key;
      best = Math.max(best, run);
    }
    return { current, best: Math.max(best, current) };
  }

  function lastDays(stats, todayKey, count) {
    const out = [];
    for (let i = count - 1; i >= 0; i--) {
      const key = shiftDay(todayKey, -i);
      out.push({ key, ...(stats.days[key] ?? emptyDay()) });
    }
    return out;
  }

  function summarizeStats(stats, todayKey) {
    const sum = (rows) => rows.reduce((a, r) => {
      for (const f of FIELDS) a[f] += r[f];
      return a;
    }, emptyDay());
    return {
      today: { ...emptyDay(), ...(stats.days[todayKey] ?? {}) },
      week: sum(lastDays(stats, todayKey, 7)),
      total: sum(Object.values(stats.days)),
      ...streaks(stats, todayKey),
    };
  }

  class StatsWriter {
    /** @param {{storage:any, now?:()=>number}} deps */
    constructor({ storage, now = Date.now }) {
      this.storage = storage;
      this.now = now;
      this.chain = Promise.resolve();
    }

    add(field, amount = 1) {
      const at = this.now();
      this.chain = this.chain
        .then(async () => {
          const key = dayKey(at);
          const current = sanitizeStats((await this.storage.get(STATS_KEY))[STATS_KEY]);
          await this.storage.set({ [STATS_KEY]: prune(bump(current, key, field, amount), key) });
        })
        .catch((error) => console.error('[PolyLingo] failed to save progress', error));
      return this.chain;
    }

    flush() {
      return this.chain;
    }
  }

  async function loadStats(storage) {
    try {
      return sanitizeStats((await storage.get(STATS_KEY))[STATS_KEY]);
    } catch (error) {
      console.error('[PolyLingo] failed to load progress', error);
      return emptyStats();
    }
  }

  /**
   * Counts the time a <video> is actually playing. `play`/`pause` do not bubble, but they can be
   * captured on the document, so one pair of listeners covers YouTube's player and its replacements.
   * @param {{doc:any, writer:StatsWriter, now?:()=>number, countable?:(video:any)=>boolean}} deps
   */
  function createWatchTimer({ doc, writer, now = Date.now, countable = () => true }) {
    const abort = new AbortController();
    const options = { capture: true, signal: abort.signal };
    let since = null;
    const stop = () => {
      if (since === null) return;
      const delta = now() - since;
      since = null;
      if (delta >= 1000) writer.add('ms', Math.min(delta, MAX_SEGMENT_MS));
    };
    const isVideo = (event) => event.target && event.target.tagName === 'VIDEO';
    doc.addEventListener('playing', (event) => {
      if (!isVideo(event) || !countable(event.target)) return;
      stop();
      since = now();
    }, options);
    for (const type of ['pause', 'ended', 'emptied']) doc.addEventListener(type, (event) => isVideo(event) && stop(), options);
    doc.addEventListener('visibilitychange', () => doc.visibilityState === 'hidden' && stop(), options);
    doc.addEventListener('yt-navigate-start', stop, options);
    const view = doc.defaultView;
    view?.addEventListener('pagehide', stop, { signal: abort.signal });
    return { dispose: () => { stop(); abort.abort(); } };
  }

  /** Counts a saved word / sentence when a new `polylingo.vocab.*` key appears (any tab, any page). */
  function watchSavedItems({ onChanged, writer }) {
    const handler = (changes, area) => {
      if (area !== 'local') return;
      for (const key of Object.keys(changes)) {
        if (!key.startsWith('polylingo.vocab.') || changes[key].oldValue !== undefined || changes[key].newValue === undefined) continue;
        writer.add(changes[key].newValue?.kind === 'sentence' ? 'sentences' : 'words');
      }
    };
    onChanged.addListener(handler);
    return () => onChanged.removeListener(handler);
  }

  return {
    STATS_KEY, STATS_FIELDS: FIELDS, dayKey, shiftDay, emptyStats, sanitizeStats, bumpStats: bump, pruneStats: prune,
    streaks, lastDays, summarizeStats, StatsWriter, loadStats, createWatchTimer, watchSavedItems,
  };
});
