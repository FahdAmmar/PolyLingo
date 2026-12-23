/**
 * Video preview — PolyLingo 0.3
 *
 * Before a lesson: how many of the words in this video are new to the learner, and which new words come up most
 * often, so they can be saved to the review list before watching ("pre-teach").
 *
 * Pure: no DOM, no storage, no network. It works on the rows the export already builds
 * (`{start, primary, secondary}` per scene, from the subtitles that are loaded) and on three functions the caller
 * supplies: how to split a line into words, the id of a word, and the status of a word (see known-words.js).
 *
 * What the numbers mean: "new" is a word the learner has neither saved nor marked as known, which is not the same
 * as unknown. The more words are marked, the closer the two get. Short words (under 4 letters in a script with
 * spaces) are left out of the suggestions: they are mostly articles and particles, and ranking by frequency alone
 * would fill the list with them.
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

  const MAX_ROWS = 20_000;
  const DEFAULT_LIMIT = 15;
  const MIN_LENGTH = 4;
  /** Kana, Han, Hangul and Thai words are short by nature, so no minimum length applies to them. */
  const NO_SPACES = /[\u0e00-\u0e7f\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/u;

  /**
   * @typedef {{start:number, primary:string, secondary:string}} Row
   * @typedef {'new'|'learning'|'known'} Status
   * @typedef {{id:string, text:string, count:number, time:number, sentence:string, translation:string}} Suggestion
   * @typedef {{rows:number, tokens:number, unique:number, tokensBy:Record<Status, number>, uniqueBy:Record<Status, number>, share:Record<Status, number>, words:Suggestion[]}} Preview
   */

  /**
   * @param {{rows:Row[], language:string,
   *          segment:(text:string, language:string)=>Array<{text:string, word:boolean}>,
   *          idOf:(language:string, text:string)=>string,
   *          status:(language:string, text:string)=>Status,
   *          limit?:number}} input
   * @returns {Preview}
   */
  function analyzeVideo({ rows, language, segment, idOf, status, limit = DEFAULT_LIMIT }) {
    /** @type {Map<string, {text:string, count:number, time:number, sentence:string, translation:string, status:Status}>} */
    const seen = new Map();
    const tokensBy = { new: 0, learning: 0, known: 0 };
    let tokens = 0;
    const list = Array.isArray(rows) ? rows.slice(0, MAX_ROWS) : [];

    for (const row of list) {
      if (typeof row?.primary !== 'string' || row.primary === '') continue;
      for (const part of segment(row.primary, language)) {
        if (!part.word) continue;
        const id = idOf(language, part.text);
        let entry = seen.get(id);
        if (!entry) {
          entry = {
            text: part.text,
            count: 0,
            time: Number.isFinite(row.start) ? row.start : 0,
            sentence: row.primary,
            translation: typeof row.secondary === 'string' ? row.secondary : '',
            status: status(language, part.text),
          };
          seen.set(id, entry);
        }
        entry.count++;
        tokens++;
        tokensBy[entry.status]++;
      }
    }

    const uniqueBy = { new: 0, learning: 0, known: 0 };
    const candidates = [];
    for (const [id, entry] of seen) {
      uniqueBy[entry.status]++;
      if (entry.status !== 'new') continue;
      if (!NO_SPACES.test(entry.text) && [...entry.text].length < MIN_LENGTH) continue;
      candidates.push({ id, text: entry.text, count: entry.count, time: entry.time, sentence: entry.sentence, translation: entry.translation });
    }
    // Most frequent first; for equal counts the word that comes up first in the video (Map keeps insertion order).
    candidates.sort((a, b) => b.count - a.count || a.time - b.time);

    const share = (n) => (tokens === 0 ? 0 : n / tokens);
    return {
      rows: list.length,
      tokens,
      unique: seen.size,
      tokensBy,
      uniqueBy,
      share: { new: share(tokensBy.new), learning: share(tokensBy.learning), known: share(tokensBy.known) },
      words: candidates.slice(0, Math.max(0, limit)),
    };
  }

  return { analyzeVideo, PREVIEW_LIMIT: DEFAULT_LIMIT };
});
