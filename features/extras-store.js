/**
 * Extras store — PolyLingo 0.1
 *
 * Switches for the 0.1 features, kept under their own key (`polylingo.extras`, chrome.storage.local)
 * for the same reason as the layout and hotkeys: the options page re-saves `polylingo.settings`
 * through its own sanitizer and would drop unknown fields.
 *
 *   smartAsr       group auto-generated caption fragments into sentence-sized scenes
 *   channelPairs   remember the language pair per YouTube channel
 *   dictionary     show dictionary definitions on the word card (needs the optional permission)
 *   definitionLang language of the definitions: "auto" (English first) or a code such as "ar"
 *   speakRate      pronunciation speed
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

  const EXTRAS_KEY = 'polylingo.extras';

  const defaultExtras = () => ({ version: 1, smartAsr: true, channelPairs: true, dictionary: false, knownColors: false, sceneMedia: false, definitionLang: 'auto', speakRate: 0.9 });

  function sanitizeExtras(raw) {
    const d = defaultExtras();
    const r = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? raw : {};
    const bool = (v, fallback) => (typeof v === 'boolean' ? v : fallback);
    return {
      version: 1,
      smartAsr: bool(r.smartAsr, d.smartAsr),
      channelPairs: bool(r.channelPairs, d.channelPairs),
      dictionary: bool(r.dictionary, d.dictionary),
      knownColors: bool(r.knownColors, d.knownColors),
      sceneMedia: bool(r.sceneMedia, d.sceneMedia),
      definitionLang: typeof r.definitionLang === 'string' && (r.definitionLang === 'auto' || /^[a-z]{2,3}$/.test(r.definitionLang)) ? r.definitionLang : d.definitionLang,
      speakRate: typeof r.speakRate === 'number' && Number.isFinite(r.speakRate) ? Math.min(1.5, Math.max(0.5, r.speakRate)) : d.speakRate,
    };
  }

  /**
   * A tiny cached store: `get()` is synchronous (defaults until `init()` has read the storage), so
   * hot paths never await. `set()` merges into the stored value and re-validates it.
   * @param {{storage:any, onChanged:any}} deps
   */
  function createExtrasStore({ storage, onChanged }) {
    let value = defaultExtras();
    const listeners = new Set();
    const apply = (next) => {
      value = sanitizeExtras(next);
      for (const fn of listeners) fn(value);
    };
    return {
      get: () => value,
      async init() {
        try {
          apply((await storage.get(EXTRAS_KEY))[EXTRAS_KEY]);
        } catch (error) {
          console.error('[PolyLingo] failed to load extras', error);
        }
        onChanged.addListener((changes, area) => {
          if (area === 'local' && changes[EXTRAS_KEY]) apply(changes[EXTRAS_KEY].newValue);
        });
      },
      subscribe(fn) {
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
      async set(patch) {
        const stored = sanitizeExtras((await storage.get(EXTRAS_KEY))[EXTRAS_KEY]);
        const next = sanitizeExtras({ ...stored, ...patch });
        await storage.set({ [EXTRAS_KEY]: next });
        return next;
      },
    };
  }

  return { EXTRAS_KEY, defaultExtras, sanitizeExtras, createExtrasStore };
});
