/**
 * Dictation scoring — PolyLingo 0.1 (no DOM, unit-tested)
 *
 * Compares what the learner typed with the original sentence, word by word.
 *   ok      same word (case and punctuation ignored)
 *   accent  same word except accents/umlauts/Arabic marks  (typing "ü" on a foreign keyboard is hard)
 *   near    one or two letters off: a spelling slip
 *   wrong   a different word in the same place
 *   miss    a word that was not typed
 *   extra   a word that was typed but is not in the sentence
 * The alignment is a small edit-distance table, so one missing word does not turn the rest red.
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

  const MAX_TOKENS = 120;
  const WEIGHT = { ok: 1, accent: 0.85, near: 0.5, wrong: 0, miss: 0 };

  /** Case, punctuation and bidi marks removed; accents kept. */
  function foldCase(text) {
    return String(text)
      .normalize('NFC')
      .replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '')
      .toLocaleLowerCase()
      .replace(/ß/g, 'ss')
      .replace(/[^\p{L}\p{M}\p{N}\s'’]/gu, ' ')
      .replace(/’/g, "'");
  }

  /** Accents, umlauts and Arabic diacritics removed too, alef/ya/ta-marbuta variants unified. */
  function foldLoose(word) {
    return word
      .normalize('NFD')
      .replace(/[\u0300-\u036f\u064B-\u065F\u0670\u0640]/g, '')
      .normalize('NFC')
      .replace(/[\u0622\u0623\u0625\u0671]/g, '\u0627')
      .replace(/\u0649/g, '\u064A')
      .replace(/\u0629/g, '\u0647')
      .replace(/'/g, '');
  }

  /** @returns {{raw:string, key:string, loose:string}[]} */
  function tokenize(text) {
    return foldCase(text)
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, MAX_TOKENS)
      .map((key) => ({ raw: key, key, loose: foldLoose(key) }));
  }

  /** Levenshtein distance with an early exit above `limit`. */
  function editDistance(a, b, limit) {
    if (Math.abs(a.length - b.length) > limit) return limit + 1;
    const x = Array.from(a);
    const y = Array.from(b);
    let prev = Array.from({ length: y.length + 1 }, (_, i) => i);
    for (let i = 1; i <= x.length; i++) {
      const row = [i];
      let min = i;
      for (let j = 1; j <= y.length; j++) {
        const value = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
        row.push(value);
        if (value < min) min = value;
      }
      if (min > limit) return limit + 1;
      prev = row;
    }
    return prev[y.length];
  }

  /** Short words differ by meaning with one letter (Haus/Maus), so only longer words get a tolerance. */
  function nearLimit(length) {
    return length >= 9 ? 2 : length >= 5 ? 1 : 0;
  }

  /** @returns {'ok'|'accent'|'near'|null} how close two tokens are, or null when different */
  function compareTokens(expected, typed) {
    if (expected.key === typed.key) return 'ok';
    if (expected.loose === typed.loose) return 'accent';
    const limit = nearLimit(Math.max(expected.loose.length, typed.loose.length));
    return limit > 0 && editDistance(expected.loose, typed.loose, limit) <= limit ? 'near' : null;
  }

  /**
   * @param {string} expected the original sentence
   * @param {string} typed what the learner wrote
   * @returns {{ops:{status:string, expected?:string, typed?:string}[], accuracy:number,
   *            expectedCount:number, typedCount:number, exact:boolean}}
   */
  function scoreDictation(expected, typed) {
    const exp = tokenize(expected);
    const typ = tokenize(typed);
    const n = exp.length;
    const m = typ.length;
    const cost = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    for (let i = 1; i <= n; i++) cost[i][0] = i;
    for (let j = 1; j <= m; j++) cost[0][j] = j;
    const pair = (i, j) => {
      const kind = compareTokens(exp[i], typ[j]);
      return kind === 'ok' || kind === 'accent' ? 0 : kind === 'near' ? 0.4 : 1.2;
    };
    for (let i = 1; i <= n; i++) {
      for (let j = 1; j <= m; j++) {
        cost[i][j] = Math.min(cost[i - 1][j] + 1, cost[i][j - 1] + 1, cost[i - 1][j - 1] + pair(i - 1, j - 1));
      }
    }
    const ops = [];
    let i = n;
    let j = m;
    while (i > 0 || j > 0) {
      if (i > 0 && j > 0 && Math.abs(cost[i][j] - (cost[i - 1][j - 1] + pair(i - 1, j - 1))) < 1e-9) {
        const kind = compareTokens(exp[i - 1], typ[j - 1]);
        ops.push({ status: kind ?? 'wrong', expected: exp[i - 1].raw, typed: typ[j - 1].raw });
        i--;
        j--;
      } else if (i > 0 && Math.abs(cost[i][j] - (cost[i - 1][j] + 1)) < 1e-9) {
        ops.push({ status: 'miss', expected: exp[i - 1].raw });
        i--;
      } else {
        ops.push({ status: 'extra', typed: typ[j - 1].raw });
        j--;
      }
    }
    ops.reverse();
    const extras = ops.filter((op) => op.status === 'extra').length;
    const earned = ops.reduce((sum, op) => sum + (WEIGHT[op.status] ?? 0), 0);
    const accuracy = n === 0 ? 0 : Math.max(0, (earned - 0.25 * extras) / n);
    return { ops, accuracy, expectedCount: n, typedCount: m, exact: n > 0 && ops.every((op) => op.status === 'ok') };
  }

  /** Suggested review grade for an accuracy; the learner can always override it. */
  function suggestGrade(result) {
    if (result.exact || result.accuracy >= 0.97) return 'good';
    return result.accuracy >= 0.8 ? 'hard' : 'again';
  }

  return { foldCase, foldLoose, tokenizeDictation: tokenize, editDistance, scoreDictation, suggestDictationGrade: suggestGrade };
});
