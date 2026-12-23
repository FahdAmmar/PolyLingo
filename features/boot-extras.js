/**
 * PolyLingo 0.1 extras — content-script wiring (runs on youtube.com, before content.js)
 *
 * Connects the 0.1 modules to the page without touching the player:
 *   - extras store            `PL.extras.get()` is read by content.js (e.g. smart grouping of auto captions)
 *   - word tools              `PL.wordTools.speak / define` are used by the word card
 *   - progress                watch time, saved items and scene replays, counted locally
 *   - channel language pairs  remember / restore the pair per channel
 * Each part is wrapped so that a failure in an extra can never stop the subtitles.
 */
(function () {
  'use strict';
  const PL = globalThis.PolyLingoFeatures;
  if (!PL || typeof chrome === 'undefined' || !chrome.storage?.local) return;
  if (!PL.createExtrasStore || !PL.StatsWriter || !PL.createChannelPairTracker || !PL.speakText) return;

  const guard = (name, fn) => {
    try {
      return fn();
    } catch (error) {
      console.error(`[PolyLingo] ${name} failed to start`, error);
      return undefined;
    }
  };

  const extras = PL.createExtrasStore({ storage: chrome.storage.local, onChanged: chrome.storage.onChanged });
  PL.extras = extras;
  const extrasReady = extras.init().catch(() => {});

  // ---- known words (marks in the subtitles, "I know this word" in the card) ---------------------------------
  // Created whenever the module is present; it reads the storage lazily and paints only while the setting is on.
  guard('known words', () => {
    if (!PL.createKnownWords) return;
    const known = PL.createKnownWords({
      storage: chrome.storage.local,
      onChanged: chrome.storage.onChanged,
      enabled: () => extras.get().knownColors === true,
    });
    PL.knownWords = known;
    // The extras store re-reads its own key; this only has to react when the switch itself changes.
    chrome.storage.onChanged.addListener((changes, area) => {
      // Deferred: the extras store updates its own copy in a listener of its own, which may run after this one.
      if (area === 'local' && changes[PL.EXTRAS_KEY]) setTimeout(() => known.refresh(), 0);
    });
    extrasReady.then(() => known.refresh());
  });

  // ---- word tools for the card --------------------------------------------
  const sendToWorker = (message) =>
    new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(message, (response) => resolve(chrome.runtime.lastError ? undefined : response));
      } catch {
        resolve(undefined);
      }
    });

  PL.wordTools = {
    /** @returns {boolean} false when the browser has no voice support */
    speak(text, language) {
      return PL.speakText({
        text, language, synth: globalThis.speechSynthesis, Utterance: globalThis.SpeechSynthesisUtterance, rate: extras.get().speakRate,
      }).ok;
    },
    /** Word translation on this device (when installed) and, if the learner turned it on, a dictionary entry. */
    async define(text, language, translationLanguage) {
      const [translated, entry] = await Promise.all([
        translationLanguage
          ? PL.translateOnDevice({ text, from: language, to: translationLanguage, api: globalThis.Translator })
          : Promise.resolve({ ok: false }),
        extras.get().dictionary
          ? sendToWorker({ type: 'polylingo/define', word: text, language, definitionLanguage: extras.get().definitionLang })
          : Promise.resolve({ ok: false, reason: 'permission' }),
      ]);
      const items = entry?.ok ? entry.items : [];
      const translation = translated.ok ? translated.text : '';
      return { translation, items, reason: items.length > 0 || translation ? '' : (entry?.reason ?? 'not-found') };
    },
  };

  // ---- progress -------------------------------------------------------------
  guard('progress', () => {
    const writer = new PL.StatsWriter({ storage: chrome.storage.local });
    PL.createWatchTimer({ doc: document, writer, countable: () => !document.querySelector('.html5-video-player.ad-showing') });
    PL.watchSavedItems({ onChanged: chrome.storage.onChanged, writer });
    document.addEventListener('polylingo:stat', (event) => {
      if (/** @type {CustomEvent} */ (event).detail === 'replay') writer.add('replays');
    });
  });

  // ---- language pair per channel ------------------------------------------
  guard('channel pairs', () => {
    PL.createChannelPairTracker({
      doc: document,
      local: chrome.storage.local,
      sync: chrome.storage.sync,
      onChanged: chrome.storage.onChanged,
      enabled: () => extras.get().channelPairs,
    });
  });
})();
