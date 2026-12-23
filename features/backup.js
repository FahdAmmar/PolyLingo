/**
 * Backup and restore — PolyLingo 0.2
 *
 * One JSON file holds what a learner cannot get back: saved words and sentences, the review schedule, the progress
 * days, the words marked as known and the language pair per channel. Settings and layout are optional extras.
 *
 * Design decisions
 * - No DOM and no storage access: the page reads storage, this module builds, validates and merges, the page writes.
 * - A backup file is untrusted input. Every part goes back through the same sanitizer the extension uses when it
 *   reads its own storage, so a hand-edited or damaged file can never put an invalid value into storage.
 * - Restoring never deletes. Missing items are added; for items present on both sides the more recent review wins
 *   (schedule), the larger count wins (progress days) and the stored copy wins (saved words).
 * - Settings are replaced only when the learner asks for it, and only when they still fit the sync item limit.
 * - The subtitle cache is not part of a backup: it is rebuilt from YouTube on demand.
 *
 * `createBackup(lib)` receives the other feature modules (the page passes `PolyLingoFeatures`), so it is unit-tested
 * in Node without loading a browser.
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

  const FORMAT = 'polylingo-backup';
  const VERSION = 1;
  const MAX_CHARS = 25_000_000;
  const MAX_VOCAB = 50_000;
  const MAX_CHANNELS = 300;
  /** chrome.storage.sync allows 8192 bytes per item; keep a margin for the key. */
  const MAX_SETTINGS_CHARS = 7_500;
  const SETTINGS_KEY = 'polylingo.settings';
  const ITEM_ID = /^[ws]:[a-z]{2,3}(?:-[a-z]+)?:.{1,200}$/;

  const isPlain = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  /** @param {Record<string, any>} lib the feature modules (vocab-tools, srs, stats, channel-pairs, layout-store, hotkeys, focus-prefs, extras-store) */
  function createBackup(lib) {
    const PREFERENCE_KEYS = {
      layout: lib.LAYOUT_KEY,
      hotkeys: lib.HOTKEYS_KEY,
      focus: lib.FOCUS_PREFS_KEY,
      extras: lib.EXTRAS_KEY,
    };
    const SANITIZERS = {
      layout: lib.sanitizeLayout,
      hotkeys: lib.sanitizeHotkeys,
      focus: lib.sanitizeFocusPrefs,
      extras: lib.sanitizeExtras,
    };
    /** What the page must read from `chrome.storage.local` (see `readStored`). */
    const LOCAL_PREFIXES = [lib.VOCAB_PREFIX];
    const LOCAL_KEYS = [lib.SRS_KEY, lib.STATS_KEY, lib.CHANNELS_KEY, lib.KNOWN_KEY, ...Object.values(PREFERENCE_KEYS)];

    function readVocabMap(local) {
      const out = {};
      for (const key of Object.keys(local ?? {})) {
        if (!key.startsWith(lib.VOCAB_PREFIX)) continue;
        const id = key.slice(lib.VOCAB_PREFIX.length);
        if (!ITEM_ID.test(id)) continue;
        const entry = lib.sanitizeVocabEntry(id, local[key]);
        if (entry) out[id] = entry;
      }
      return out;
    }

    function readPreferences(local, settings) {
      const preferences = {};
      for (const [name, key] of Object.entries(PREFERENCE_KEYS)) {
        if (local?.[key] !== undefined) preferences[name] = SANITIZERS[name](local[key]);
      }
      if (isPlain(settings) && JSON.stringify(settings).length <= MAX_SETTINGS_CHARS) preferences.settings = settings;
      return preferences;
    }

    /**
     * Current state out of storage, in the shape of a backup.
     * @param {{local:Record<string,unknown>, settings?:unknown}} input `local` is the result of `readStored`
     */
    function snapshot({ local, settings }) {
      return {
        vocab: readVocabMap(local),
        srs: lib.sanitizeSrsData(local?.[lib.SRS_KEY]),
        stats: lib.sanitizeStats(local?.[lib.STATS_KEY]),
        channels: lib.sanitizeChannelMap(local?.[lib.CHANNELS_KEY]),
        known: lib.sanitizeKnown(local?.[lib.KNOWN_KEY]),
        preferences: readPreferences(local, settings),
      };
    }

    /** The file content. `includePreferences: false` leaves settings and layout out. */
    function build(state, { now, appVersion = '', includePreferences = false }) {
      const data = { vocab: state.vocab, srs: state.srs, stats: state.stats, channels: state.channels, known: state.known };
      if (includePreferences) data.preferences = state.preferences;
      return { format: FORMAT, v: VERSION, createdAt: now, appVersion, data };
    }

    const countOf = (state) => ({
      vocab: Object.keys(state.vocab).length,
      cards: Object.keys(state.srs.cards).length,
      days: Object.keys(state.stats.days).length,
      channels: Object.keys(state.channels).length,
      known: Object.keys(state.known).length,
      hasPreferences: Object.keys(state.preferences ?? {}).length > 0,
    });

    /**
     * Validates a file. Nothing is trusted: every part passes through the extension's own sanitizers.
     * @param {string} text
     * @returns {{ok:true, state:any, counts:any, skipped:number, createdAt:number, appVersion:string} | {ok:false, reason:'too-large'|'invalid'|'newer'}}
     */
    function parse(text) {
      if (typeof text !== 'string' || text.length > MAX_CHARS) return { ok: false, reason: 'too-large' };
      let file;
      try {
        file = JSON.parse(text);
      } catch {
        return { ok: false, reason: 'invalid' };
      }
      if (!isPlain(file) || file.format !== FORMAT || !Number.isInteger(file.v) || file.v < 1 || !isPlain(file.data)) {
        return { ok: false, reason: 'invalid' };
      }
      if (file.v > VERSION) return { ok: false, reason: 'newer' };

      const data = file.data;
      const vocab = {};
      let skipped = 0;
      const source = isPlain(data.vocab) ? data.vocab : {};
      for (const id of Object.keys(source)) {
        if (Object.keys(vocab).length >= MAX_VOCAB) { skipped++; continue; }
        const entry = ITEM_ID.test(id) ? lib.sanitizeVocabEntry(id, source[id]) : null;
        if (entry) vocab[id] = entry;
        else skipped++;
      }
      const preferences = {};
      const rawPrefs = isPlain(data.preferences) ? data.preferences : {};
      for (const name of Object.keys(PREFERENCE_KEYS)) {
        if (rawPrefs[name] !== undefined) preferences[name] = SANITIZERS[name](rawPrefs[name]);
      }
      if (isPlain(rawPrefs.settings) && JSON.stringify(rawPrefs.settings).length <= MAX_SETTINGS_CHARS) preferences.settings = rawPrefs.settings;

      const state = {
        vocab,
        srs: lib.sanitizeSrsData(data.srs),
        stats: lib.sanitizeStats(data.stats),
        channels: lib.sanitizeChannelMap(data.channels),
        known: lib.sanitizeKnown(data.known),
        preferences,
      };
      return {
        ok: true,
        state,
        counts: countOf(state),
        skipped,
        createdAt: typeof file.createdAt === 'number' && Number.isFinite(file.createdAt) ? file.createdAt : 0,
        appVersion: typeof file.appVersion === 'string' ? file.appVersion.slice(0, 20) : '',
      };
    }

    /**
     * What to write so that `incoming` is merged into `current`. Pure: nothing is stored here.
     * @param {any} current @param {any} incoming
     * @param {{preferences?:boolean, today?:string}} [options] `today` (a day key) prunes the merged progress to the kept window
     * @returns {{local:Record<string,unknown>, sync:Record<string,unknown>, summary:{added:number, updated:number, kept:number}}}
     */
    function plan(current, incoming, { preferences = false, today } = {}) {
      const local = {};
      const sync = {};
      const summary = { added: 0, updated: 0, kept: 0 };

      for (const id of Object.keys(incoming.vocab)) {
        if (current.vocab[id]) summary.kept++;
        else {
          local[lib.VOCAB_PREFIX + id] = incoming.vocab[id];
          summary.added++;
        }
      }

      const cards = { ...current.srs.cards };
      for (const id of Object.keys(incoming.srs.cards)) {
        const have = cards[id];
        const card = incoming.srs.cards[id];
        if (!have) {
          cards[id] = card;
          summary.added++;
        } else if (card.last > have.last) {
          cards[id] = card;
          summary.updated++;
        }
      }
      const srs = { ...current.srs, cards };
      if (!same(srs, current.srs)) local[lib.SRS_KEY] = lib.sanitizeSrsData(srs);

      const days = { ...current.stats.days };
      for (const key of Object.keys(incoming.stats.days)) {
        const have = days[key];
        const day = incoming.stats.days[key];
        if (!have) {
          days[key] = day;
          summary.added++;
          continue;
        }
        const merged = { ...have };
        for (const field of lib.STATS_FIELDS) merged[field] = Math.max(have[field] ?? 0, day[field] ?? 0);
        if (!same(merged, have)) {
          days[key] = merged;
          summary.updated++;
        }
      }
      if (!same(days, current.stats.days)) {
        const merged = { v: 1, days };
        local[lib.STATS_KEY] = typeof today === 'string' ? lib.pruneStats(merged, today) : merged;
      }

      const channels = { ...current.channels };
      for (const id of Object.keys(incoming.channels)) {
        const have = channels[id];
        if (!have) {
          channels[id] = incoming.channels[id];
          summary.added++;
        } else if (incoming.channels[id].t > have.t) {
          channels[id] = incoming.channels[id];
          summary.updated++;
        }
      }
      const ids = Object.keys(channels);
      if (ids.length > MAX_CHANNELS) {
        ids.sort((a, b) => channels[a].t - channels[b].t);
        for (const old of ids.slice(0, ids.length - MAX_CHANNELS)) delete channels[old];
      }
      if (!same(channels, current.channels)) local[lib.CHANNELS_KEY] = channels;

      const known = { ...current.known };
      for (const id of Object.keys(incoming.known)) {
        if (!(id in known)) {
          known[id] = incoming.known[id];
          summary.added++;
        }
      }
      if (!same(known, current.known)) local[lib.KNOWN_KEY] = known;

      if (preferences) {
        for (const [name, key] of Object.entries(PREFERENCE_KEYS)) {
          if (incoming.preferences[name] !== undefined && !same(incoming.preferences[name], current.preferences?.[name])) {
            local[key] = incoming.preferences[name];
            summary.updated++;
          }
        }
        if (incoming.preferences.settings !== undefined && !same(incoming.preferences.settings, current.preferences?.settings)) {
          sync[SETTINGS_KEY] = incoming.preferences.settings;
          summary.updated++;
        }
      }
      return { local, sync, summary };
    }

    /** "polylingo-backup-2026-12-19.json" (local calendar day). */
    const fileName = (now) => `polylingo-backup-${lib.dayKey(now)}.json`;

    return { FORMAT, VERSION, SETTINGS_KEY, LOCAL_PREFIXES, LOCAL_KEYS, snapshot, build, countOf, parse, plan, fileName };
  }

  return { createBackup };
});
