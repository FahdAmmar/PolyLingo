/**
 * Known words — PolyLingo 0.3
 *
 * Tells the subtitle overlay what the learner already knows, so words can be marked while watching:
 *   new       never saved, never marked   (a dotted underline)
 *   learning  saved to the review list    (a marker tint)
 *   known     a mature review card (interval of 21+ days) or marked "I know this word" in the word card
 *
 * Nothing new is stored except the manual marks (`polylingo.known`, one small map). Everything else is derived
 * from the saved words and the review schedule that are already in `storage.local`.
 *
 * Why this module has its own word id: the content-script chain does not load vocab-tools.js, and ids must match
 * the ones the word card writes (`w:<language>:<folded word>`). tests/known-words.test.js checks both agree.
 *
 * Cost: one `getKeys` + one `get` of the saved-word keys, read lazily the first time it is needed; the sets are then
 * kept up to date from `storage.onChanged`. Painting a word is one Map lookup. Nothing runs while the setting is off.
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

  const VOCAB_PREFIX = 'polylingo.vocab.';
  const SRS_KEY = 'polylingo.srs';
  const KNOWN_KEY = 'polylingo.known';
  const MATURE_DAYS = 21;
  const MAX_MANUAL = 20_000;
  const WORD_ID = /^w:[a-z]{2,3}(?:-[a-z]+)?:.{1,120}$/;
  const ARABIC_MARKS = /\u0640|[\u064B-\u065F\u0670]/g;

  /** Rules for the marks in the overlay. Colour is never the only cue: new words are underlined, learning ones tinted. */
  const KNOWN_WORDS_CSS = `
.w[data-k="new"] { text-decoration: underline dotted rgb(var(--pl-rgb,45 212 191) / .95); text-decoration-thickness: .09em; text-underline-offset: .2em; }
.w[data-k="learning"] { background: rgba(245, 158, 11, .32); box-shadow: 0 .09em 0 #f59e0b; }
`;

  function baseLanguage(code) {
    const parts = String(code).toLowerCase().split(/[-_]/);
    const first = parts[0] ?? '';
    return first === 'zh' && (parts[1] === 'hans' || parts[1] === 'hant') ? `zh-${parts[1]}` : first;
  }

  function foldWord(text, language) {
    const base = text.normalize('NFC').replace(ARABIC_MARKS, '').trim();
    try {
      return base.toLocaleLowerCase(language === '' ? undefined : language);
    } catch {
      return base.toLowerCase();
    }
  }

  const wordId = (language, text) => `w:${baseLanguage(language)}:${foldWord(String(text), language)}`;

  /** @param {unknown} raw @returns {Record<string, number>} id -> time it was marked */
  function sanitizeKnown(raw) {
    const out = {};
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return out;
    let count = 0;
    for (const id of Object.keys(raw)) {
      if (count >= MAX_MANUAL) break;
      if (!WORD_ID.test(id)) continue;
      const at = /** @type {any} */ (raw)[id];
      out[id] = typeof at === 'number' && Number.isFinite(at) && at >= 0 ? at : 0;
      count++;
    }
    return out;
  }

  /** Ids of the word cards that are mature: a review card with an interval of 21 days or more (recall mode only). */
  function matureWordIds(srs) {
    const out = new Set();
    const cards = typeof srs === 'object' && srs !== null && typeof srs.cards === 'object' && srs.cards !== null ? srs.cards : {};
    for (const id of Object.keys(cards)) {
      const c = cards[id];
      if (WORD_ID.test(id) && !id.includes('#') && c && c.phase === 'review' && typeof c.interval === 'number' && c.interval >= MATURE_DAYS) out.add(id);
    }
    return out;
  }

  /**
   * @param {{storage:any, onChanged?:any, enabled?:()=>boolean, now?:()=>number}} deps
   *   `storage` is `chrome.storage.local`; `enabled` says whether the marks are shown (the setting).
   */
  function createKnownWords({ storage, onChanged, enabled = () => true, now = Date.now }) {
    /** @type {Set<string>} */ let saved = new Set();
    /** @type {Set<string>} */ let mature = new Set();
    /** @type {Record<string, number>} */ let manual = {};
    /** @type {Promise<void>|null} */ let loading = null;
    let loaded = false;
    const listeners = new Set();
    /** @type {any} */ let pending = 0;

    const notify = () => {
      if (pending) return;
      pending = setTimeout(() => {
        pending = 0;
        for (const fn of [...listeners]) {
          try {
            fn();
          } catch (error) {
            console.error('[PolyLingo] known-words listener failed', error);
          }
        }
      }, 30);
    };

    async function read() {
      const wanted = (key) => key.startsWith(VOCAB_PREFIX) || key === SRS_KEY || key === KNOWN_KEY;
      let all;
      if (typeof storage.getKeys === 'function') {
        try {
          const keys = (await storage.getKeys()).filter(wanted);
          all = keys.length === 0 ? {} : await storage.get(keys);
        } catch {
          all = await storage.get(null);
        }
      } else {
        all = await storage.get(null);
      }
      saved = new Set();
      for (const key of Object.keys(all)) if (key.startsWith(VOCAB_PREFIX) && WORD_ID.test(key.slice(VOCAB_PREFIX.length))) saved.add(key.slice(VOCAB_PREFIX.length));
      mature = matureWordIds(all[SRS_KEY]);
      manual = sanitizeKnown(all[KNOWN_KEY]);
      loaded = true;
      notify();
    }

    /** Reads the storage once (lazily). Safe to call again. */
    function ensure() {
      loading ??= read().catch((error) => {
        console.error('[PolyLingo] known words could not be read', error);
        loading = null;
      });
      return loading;
    }

    function onStorageChanged(changes, area) {
      if (area !== undefined && area !== 'local') return;
      if (!loaded) return;
      let changed = false;
      for (const key of Object.keys(changes)) {
        if (key.startsWith(VOCAB_PREFIX)) {
          const id = key.slice(VOCAB_PREFIX.length);
          if (!WORD_ID.test(id)) continue;
          if (changes[key].newValue === undefined) saved.delete(id);
          else saved.add(id);
          changed = true;
        } else if (key === SRS_KEY) {
          mature = matureWordIds(changes[key].newValue);
          changed = true;
        } else if (key === KNOWN_KEY) {
          manual = sanitizeKnown(changes[key].newValue);
          changed = true;
        }
      }
      if (changed) notify();
    }
    onChanged?.addListener?.(onStorageChanged);

    /** @returns {'known'|'learning'|'new'} (everything is "new" until the storage has been read) */
    function status(language, text) {
      const id = wordId(language, text);
      if (id in manual || mature.has(id)) return 'known';
      return saved.has(id) ? 'learning' : 'new';
    }

    return {
      ensure,
      status,
      isEnabled: () => enabled() === true,
      /** Sets or removes `data-k` on a word element; removes it while the setting is off. */
      paint(el, language, text) {
        if (!enabled() || !loaded) el.removeAttribute('data-k');
        else el.setAttribute('data-k', status(language, text));
      },
      async isMarkedKnown(language, text) {
        await ensure();
        return wordId(language, text) in manual;
      },
      /** Marks or unmarks a word as known. Reads the stored map first, so two tabs cannot overwrite each other's marks. */
      async setKnown(language, text, on) {
        await ensure();
        const id = wordId(language, text);
        if (!WORD_ID.test(id)) return false;
        const stored = sanitizeKnown((await storage.get(KNOWN_KEY))[KNOWN_KEY]);
        if (on) stored[id] = now();
        else delete stored[id];
        await storage.set({ [KNOWN_KEY]: stored });
        manual = stored;
        notify();
        return on;
      },
      /** Re-reads when needed and tells the listeners (the setting changed). */
      refresh() {
        if (enabled()) void ensure();
        notify();
      },
      subscribe(fn) {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
      dispose() {
        onChanged?.removeListener?.(onStorageChanged);
        listeners.clear();
      },
    };
  }

  return { KNOWN_KEY, KNOWN_WORDS_CSS, createKnownWords, sanitizeKnown, matureWordIds, knownWordId: wordId };
});
