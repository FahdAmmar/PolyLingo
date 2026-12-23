/**
 * Word examples — PolyLingo 0.4
 *
 * "Where else have I met this word?" Looks for the word in two places that are already on the device:
 *   - the sentences of the items the learner saved (words keep the sentence they were saved from), which stay forever;
 *   - the subtitles cached for the last few videos watched (see track-cache.js: at most 8 videos, 30 days).
 * Each example carries the video and the second, so the card can link to that moment.
 *
 * `findExamples` is pure (the caller passes what it read); `loadExamples` reads the storage once, on demand, with
 * `getKeys` where it exists so the other keys (settings, schedule, statistics) are not loaded.
 *
 * Matching is by word, not by substring: "Kaffee" is found in "Der Kaffee ist heiß." and not in "Kaffeemaschine".
 * Case and Arabic marks do not matter (the same id the saved words use).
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
  const TRACK_PREFIX = 'polylingo.tc.v.';
  const VIDEO_ID = /^[A-Za-z0-9_-]{6,20}$/;
  const MAX_CUES = 30_000;
  const DEFAULT_LIMIT = 4;

  const baseLanguage = (code) => String(code).toLowerCase().split(/[-_]/)[0];
  const normalize = (text) => text.normalize('NFC').replace(/\s+/g, ' ').trim();
  /** Arabic marks (tashkeel, tatweel) never decide whether two spellings are the same word. */
  const stripMarks = (text) => text.replace(/\u0640|[\u064B-\u065F\u0670]/g, '');
  const text = (value, max) => (typeof value === 'string' ? normalize(value).slice(0, max) : '');

  /**
   * @typedef {{text:string, translation:string, videoId:string, time:number, source:'saved'|'cache'}} Example
   * @param {{language:string, word:string, limit?:number, skipText?:string,
   *          segment:(text:string, language:string)=>Array<{text:string, word:boolean}>,
   *          idOf:(language:string, text:string)=>string,
   *          saved?:Array<Record<string, unknown>>,
   *          tracks?:Array<{videoId:string, key:string, rows:unknown}>}} input
   * @returns {Example[]}
   */
  function findExamples({ language, word, limit = DEFAULT_LIMIT, skipText = '', segment, idOf, saved = [], tracks = [] }) {
    const base = baseLanguage(language);
    const target = idOf(language, word);
    const quick = stripMarks(String(word).normalize('NFC')).toLocaleLowerCase();
    const skip = normalize(skipText).toLocaleLowerCase();
    /** @type {Example[]} */
    const candidates = [];
    const seen = new Set();

    const consider = (sentence, translation, videoId, time, source) => {
      const clean = text(sentence, 400);
      if (clean === '') return;
      const folded = clean.toLocaleLowerCase();
      if (folded === skip || seen.has(folded)) return;
      // Cheap test first; the exact word test (segmenting) only for the lines that can match.
      if (!stripMarks(folded).includes(quick)) return;
      if (!segment(clean, language).some((part) => part.word && idOf(language, part.text) === target)) return;
      seen.add(folded);
      candidates.push({
        text: clean,
        translation: text(translation, 400),
        videoId: VIDEO_ID.test(videoId) ? videoId : '',
        time: Number.isFinite(time) && time >= 0 ? Math.floor(time) : 0,
        source,
      });
    };

    for (const entry of saved) {
      if (typeof entry !== 'object' || entry === null || baseLanguage(String(entry.language ?? '')) !== base) continue;
      const sentence = entry.kind === 'sentence' ? entry.text : entry.sentence;
      consider(sentence, entry.kind === 'sentence' ? entry.translation : '', String(entry.videoId ?? ''), Number(entry.time), 'saved');
    }

    let scanned = 0;
    for (const track of tracks) {
      if (scanned > MAX_CUES || !Array.isArray(track.rows)) continue;
      const [trackLanguage, , translatedTo] = String(track.key).split('|');
      // The original-language track only: a translated track holds the other language.
      if (baseLanguage(trackLanguage ?? '') !== base || (translatedTo ?? '') !== '') continue;
      for (const row of track.rows) {
        if (++scanned > MAX_CUES) break;
        if (Array.isArray(row) && typeof row[2] === 'string') consider(row[2], '', track.videoId, Number(row[0]), 'cache');
      }
    }

    // Different videos first, then the rest, so four examples are not four lines of the same scene.
    const picked = [];
    const used = new Set();
    for (const example of candidates) {
      if (picked.length >= limit) break;
      if (example.videoId === '' || !used.has(example.videoId)) {
        picked.push(example);
        used.add(example.videoId);
      }
    }
    for (const example of candidates) {
      if (picked.length >= limit) break;
      if (!picked.includes(example)) picked.push(example);
    }
    return picked.slice(0, Math.max(0, limit));
  }

  /**
   * Reads the saved items and the cached subtitles, then looks for the word.
   * @param {{storage:any} & Omit<Parameters<typeof findExamples>[0], 'saved'|'tracks'>} input
   * @returns {Promise<Example[]>}
   */
  async function loadExamples({ storage, ...input }) {
    const wanted = (key) => key.startsWith(VOCAB_PREFIX) || key.startsWith(TRACK_PREFIX);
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
    const saved = [];
    const tracks = [];
    for (const key of Object.keys(all)) {
      if (key.startsWith(VOCAB_PREFIX)) saved.push(all[key]);
      else if (key.startsWith(TRACK_PREFIX)) {
        const record = all[key];
        const videoId = key.slice(TRACK_PREFIX.length);
        if (typeof record?.tracks === 'object' && record.tracks !== null) {
          for (const trackKey of Object.keys(record.tracks)) tracks.push({ videoId, key: trackKey, rows: record.tracks[trackKey] });
        }
      }
    }
    return findExamples({ ...input, saved, tracks });
  }

  /** Where an example can be watched: the video at that second. Null for an example without a video. */
  function exampleUrl(example) {
    return VIDEO_ID.test(example.videoId) ? `https://www.youtube.com/watch?v=${example.videoId}&t=${Math.max(0, Math.floor(example.time))}s` : null;
  }

  return { findExamples, loadExamples, exampleUrl };
});
