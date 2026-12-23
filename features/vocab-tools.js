/**
 * Vocabulary tools — PolyLingo 0.1 (no DOM, unit-tested)
 *
 * Reads the saved words/sentences (`polylingo.vocab.*` in chrome.storage.local, written by the
 * content script and the local player), and turns them into study material:
 *   - Anki import files (tab separated; "Basic" and "Cloze" note types)
 *   - fill-in-the-blank worksheets
 * The entry format and the ids are exactly the ones the content script writes, so entries saved in
 * YouTube, in the local player and in older versions are the same thing.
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
  const LIMITS = { word: 120, sentence: 400, note: 600 };
  const LANG = /^[a-zA-Z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,2}$/;
  const VIDEO_ID = /^[\w-]{11}$/;
  const BIDI = /[\u202A-\u202E\u2066-\u2069]/g;
  const ARABIC_MARKS = /\u0640|[\u064B-\u065F\u0670]/g;
  const WORD_RE = /[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}]+)*/gu;

  /** "en-US" -> "en", "zh-Hans" -> "zh-hans" (same rule the content script uses for ids). */
  function baseLanguage(code) {
    const parts = String(code).toLowerCase().split(/[-_]/);
    const first = parts[0] ?? '';
    return first === 'zh' && (parts[1] === 'hans' || parts[1] === 'hant') ? `zh-${parts[1]}` : first;
  }

  function clean(value, max) {
    if (typeof value !== 'string') return '';
    const text = value.replace(/\p{Cc}/gu, ' ').replace(BIDI, '').replace(/\s+/g, ' ').trim();
    return Array.from(text).slice(0, max).join('');
  }

  function foldWord(text, language) {
    const base = text.normalize('NFC').replace(ARABIC_MARKS, '').trim();
    try {
      return base.toLocaleLowerCase(language === '' ? undefined : language);
    } catch {
      return base.toLowerCase();
    }
  }

  const wordId = (language, text) => `w:${baseLanguage(language)}:${foldWord(text, language)}`;
  const sentenceId = (language, videoId, time) => `s:${baseLanguage(language)}:${videoId}:${Math.round(time * 1000)}`;

  /**
   * @typedef {{id:string, kind:'word'|'sentence', text:string, language:string, sentence:string,
   *            translation:string, translationLanguage:string, note:string, videoId:string,
   *            time:number, createdAt:number}} VocabEntry
   */

  /** @returns {VocabEntry|null} */
  function sanitizeEntry(id, raw) {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
    const kind = raw.kind;
    if (kind !== 'word' && kind !== 'sentence') return null;
    const text = clean(raw.text, kind === 'word' ? LIMITS.word : LIMITS.sentence);
    if (text === '' || typeof raw.language !== 'string' || !LANG.test(raw.language)) return null;
    const translation = clean(raw.translation, LIMITS.sentence);
    const num = (v, max) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, v)) : 0);
    return {
      id,
      kind,
      text,
      language: raw.language,
      sentence: kind === 'word' ? clean(raw.sentence, LIMITS.sentence) : '',
      translation,
      translationLanguage: translation !== '' && typeof raw.translationLanguage === 'string' && LANG.test(raw.translationLanguage) ? raw.translationLanguage : '',
      note: typeof raw.note === 'string' ? raw.note.replace(/\r\n?/g, '\n').replace(/[^\P{Cc}\n]/gu, ' ').replace(BIDI, '').trim().slice(0, LIMITS.note) : '',
      videoId: typeof raw.videoId === 'string' && VIDEO_ID.test(raw.videoId) ? raw.videoId : '',
      time: num(raw.time, 1e6),
      createdAt: num(raw.createdAt, 2 ** 53 - 1),
    };
  }

  /** @param {Record<string, unknown>} all the result of `chrome.storage.local.get(null)` @returns {VocabEntry[]} newest first */
  function readVocab(all) {
    const out = [];
    for (const key of Object.keys(all ?? {})) {
      if (!key.startsWith(VOCAB_PREFIX)) continue;
      const entry = sanitizeEntry(key.slice(VOCAB_PREFIX.length), all[key]);
      if (entry) out.push(entry);
    }
    return out.sort((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id));
  }

  /**
   * Reads only the keys a page needs. `area.get(null)` also returns the subtitle cache (up to 3 MB) and every other
   * key, so the hub pages ask for the key names first (`getKeys`, Chrome 130+) and fall back to reading everything
   * where that call does not exist.
   * @param {{get:(keys:any)=>Promise<Record<string,unknown>>, getKeys?:()=>Promise<string[]>}} area
   * @param {{prefixes?:string[], exact?:string[]}} [want]
   * @returns {Promise<Record<string, unknown>>}
   */
  async function readStored(area, { prefixes = [], exact = [] } = {}) {
    if (typeof area.getKeys === 'function') {
      try {
        const keys = (await area.getKeys()).filter((key) => exact.includes(key) || prefixes.some((p) => key.startsWith(p)));
        return keys.length === 0 ? {} : await area.get(keys);
      } catch {
        // fall through to the full read
      }
    }
    return area.get(null);
  }

  /** Entry for a word or sentence picked outside YouTube (the local player). Same ids as the content script. */
  function makeEntry(input, createdAt) {
    const kind = input.kind === 'sentence' ? 'sentence' : 'word';
    const text = clean(input.text, kind === 'word' ? LIMITS.word : LIMITS.sentence);
    if (text === '') return null;
    const id = kind === 'word' ? wordId(input.language, text) : sentenceId(input.language, input.videoId ?? '', input.time ?? 0);
    return sanitizeEntry(id, { ...input, kind, text, note: '', createdAt });
  }

  /** Finds `word` inside `sentence` as a whole word; accent- and case-insensitive. @returns {{start:number, end:number}|null} */
  function locateWord(sentence, word, language = '') {
    const target = foldWord(word, language);
    if (target === '') return null;
    for (const match of sentence.matchAll(WORD_RE)) {
      if (foldWord(match[0], language) === target) return { start: match.index, end: match.index + match[0].length };
    }
    return null;
  }

  /** "Ich trinke Kaffee." + "Kaffee" -> "Ich trinke {{c1::Kaffee}}." (null when the word is not in the sentence) */
  function makeCloze(sentence, word, language = '') {
    const at = locateWord(sentence, word, language);
    return at ? `${sentence.slice(0, at.start)}{{c1::${sentence.slice(at.start, at.end)}}}${sentence.slice(at.end)}` : null;
  }

  /** "Ich trinke Kaffee." + "Kaffee" -> {text: "Ich trinke ______.", answer: "Kaffee"} */
  function makeBlank(sentence, word, language = '') {
    const at = locateWord(sentence, word, language);
    if (!at) return null;
    const blank = '_'.repeat(Math.min(12, Math.max(4, at.end - at.start)));
    return { text: `${sentence.slice(0, at.start)}${blank}${sentence.slice(at.end)}`, answer: sentence.slice(at.start, at.end) };
  }

  const escapeHtml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const cell = (html) => html.replace(/[\t\r\n]+/g, ' ').trim();
  const withBreaks = (text) => escapeHtml(text).replace(/\n/g, '<br>');

  /**
   * Anki import file. Import with File > Import; the header lines select the note type and deck.
   * @param {VocabEntry[]} entries
   * @param {'basic'|'cloze'} mode
   * @param {{deck?:string, media?:Record<string, {image?:string, audio?:string}>}} [options]
   *   `media` maps an item id to the file names of its picture and sound; they go on the back of the card.
   * @returns {{text:string, count:number, skipped:number}}
   */
  function toAnkiTsv(entries, mode, options = {}) {
    const deck = clean(options.deck ?? 'PolyLingo', 60).replace(/[:]/g, ' ') || 'PolyLingo';
    const rows = [];
    let skipped = 0;
    for (const entry of entries) {
      const tags = ['polylingo', `lang_${baseLanguage(entry.language)}`, entry.videoId ? `video_${entry.videoId}` : ''].filter(Boolean).join(' ');
      const files = options.media?.[entry.id];
      const media = [files?.image ? `<img src="${files.image}">` : '', files?.audio ? `[sound:${files.audio}]` : ''].filter(Boolean).join('<br>');
      const extra = [entry.translation ? withBreaks(entry.translation) : '', entry.note ? withBreaks(entry.note) : '', media].filter(Boolean).join('<br>');
      if (mode === 'cloze') {
        const cloze = entry.kind === 'word' && entry.sentence ? makeCloze(entry.sentence, entry.text, entry.language) : null;
        if (!cloze) { skipped++; continue; }
        rows.push([cell(escapeHtml(cloze)), cell(extra), tags]);
      } else if (entry.kind === 'word') {
        const context = entry.sentence ? `<br><i>${escapeHtml(entry.sentence)}</i>` : '';
        rows.push([cell(`<b>${escapeHtml(entry.text)}</b>${context}`), cell(extra), tags]);
      } else {
        rows.push([cell(escapeHtml(entry.text)), cell(extra), tags]);
      }
    }
    const header = ['#separator:tab', '#html:true', `#notetype:${mode === 'cloze' ? 'Cloze' : 'Basic'}`, `#deck:${deck}`, '#tags column:3'];
    return { text: `${header.join('\n')}\n${rows.map((r) => r.join('\t')).join('\n')}\n`, count: rows.length, skipped };
  }

  /**
   * Fill-in-the-blank worksheet from saved words that still have their sentence.
   * @param {VocabEntry[]} entries
   * @param {{limit?:number, language?:string}} [options]
   * @returns {{items:{n:number, text:string, answer:string, translation:string}[], language:string}}
   */
  function buildWorksheet(entries, options = {}) {
    const limit = Math.min(60, Math.max(1, options.limit ?? 20));
    const items = [];
    const seen = new Set();
    for (const entry of entries) {
      if (items.length >= limit) break;
      if (entry.kind !== 'word' || !entry.sentence) continue;
      if (options.language && options.language !== 'all' && baseLanguage(entry.language) !== baseLanguage(options.language)) continue;
      const blank = makeBlank(entry.sentence, entry.text, entry.language);
      if (!blank || seen.has(blank.text)) continue;
      seen.add(blank.text);
      items.push({ n: items.length + 1, text: blank.text, answer: blank.answer, translation: entry.translation });
    }
    return { items, language: options.language ?? 'all' };
  }

  /** CSV with a UTF-8 BOM so Excel opens Arabic and German correctly. */
  function toCsv(entries) {
    const quote = (v) => `"${String(v).replace(/"/g, '""')}"`;
    const head = ['kind', 'text', 'language', 'sentence', 'translation', 'translationLanguage', 'note', 'videoId', 'time', 'createdAt'];
    const body = entries.map((e) => head.map((h) => quote(e[h])).join(','));
    return `\uFEFF${[head.map(quote).join(','), ...body].join('\r\n')}\r\n`;
  }

  return {
    VOCAB_PREFIX, baseLanguage, wordId, sentenceId, sanitizeVocabEntry: sanitizeEntry, readVocab, readStored, makeVocabEntry: makeEntry,
    locateWord, makeCloze, makeBlank, toAnkiTsv, buildWorksheet, vocabToCsv: toCsv,
  };
});
