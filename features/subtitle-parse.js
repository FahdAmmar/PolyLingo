/**
 * SRT / WebVTT parser — PolyLingo 0.1 (no DOM, unit-tested)
 *
 * Used by the local player so PolyLingo also works on videos that are not on YouTube.
 * Lenient on purpose: BOMs, CRLF, "," or "." before the milliseconds, short "01:02.500" VTT times,
 * cue ids, cue settings, NOTE/STYLE/REGION blocks, {\an8} style tags and <i>/<c.x> markup.
 * Output cues have the same shape as the YouTube ones: {id, startTime, endTime, text} in seconds.
 *
 * Timing contract (PolyLingo 0.1.2): a cue's START time is never changed — it is exactly the time in the
 * file, computed from integer milliseconds, so 00:04:16,500 is 256.5 and nothing else. An END time changes
 * only when the file itself is broken (missing, not after the start) or when it overlaps the next cue,
 * because the scene timeline needs cues that do not overlap. The reader is line based: a cue ends at the
 * next blank line (a line with only spaces counts as blank), at the next timing line, or at the end of the
 * file, so a missing or "invisible" separator can no longer swallow the cues that follow it.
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

  const MAX_BYTES = 8_000_000;
  const MAX_CUES = 20_000;
  const TIME = /^\s*(?:(\d{1,3}):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?\s*$/;
  const ARROW = /\s*-->\s*/;
  const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&apos;': "'", '&nbsp;': ' ', '&lrm;': '', '&rlm;': '' };

  class SubtitleFileError extends Error {
    constructor(message) {
      super(message);
      this.name = 'SubtitleFileError';
    }
  }

  /** "00:04:16,500" -> 256.5. Integer milliseconds first, one division last, so the value is the exact decimal. */
  function parseTime(text) {
    const m = TIME.exec(text);
    if (!m) return NaN;
    const ms = m[4] ? Number(m[4].padEnd(3, '0')) : 0;
    return (Number(m[1] ?? 0) * 3600000 + Number(m[2]) * 60000 + Number(m[3]) * 1000 + ms) / 1000;
  }

  function cleanText(lines) {
    return lines
      .join('\n')
      .replace(/\{\\[^}]*\}/g, '')
      .replace(/<\/?[a-zA-Z][^>]*>/g, '')
      .replace(/&(?:amp|lt|gt|quot|apos|nbsp|lrm|rlm|#39);/g, (e) => ENTITIES[e] ?? e)
      .replace(/&#(\d{1,6});/g, (_, n) => (Number(n) > 31 && Number(n) < 0x110000 ? String.fromCodePoint(Number(n)) : ''))
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B\uFEFF]/g, '')
      .split('\n')
      .map((line) => line.replace(/[ \t\u00A0]+/g, ' ').trim())
      .filter(Boolean)
      .join('\n')
      .slice(0, 600);
  }

  const BLOCK_HEAD = /^(?:NOTE|STYLE|REGION)(?:\s|$)/;
  const INDEX_LINE = /^\d+$/;

  /** The two times of a timing line, or null when the line is not one. */
  function timingOf(line) {
    if (!ARROW.test(line)) return null;
    const [from, rest] = line.split(ARROW);
    const start = parseTime(from);
    if (!Number.isFinite(start)) return null;
    return { start, end: parseTime((rest ?? '').split(/\s+/)[0] ?? '') };
  }

  /**
   * @param {string} text file content
   * @returns {{format:'srt'|'vtt', cues:{id:number,startTime:number,endTime:number,text:string}[], truncated:boolean}}
   */
  function parseSubtitles(text) {
    if (typeof text !== 'string' || text.length > MAX_BYTES) throw new SubtitleFileError('file too large');
    const source = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const format = /^WEBVTT/.test(source) ? 'vtt' : 'srt';
    const lines = source.split('\n');
    const timings = lines.map(timingOf);
    const raw = [];
    let truncated = false;
    let atBlockStart = true;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const blank = line.trim() === '';
      if (!timings[i]) {
        // NOTE / STYLE / REGION blocks (WebVTT) may contain "-->" in their text: skip them whole.
        if (atBlockStart && format === 'vtt' && BLOCK_HEAD.test(line.trim())) {
          while (i + 1 < lines.length && lines[i + 1].trim() !== '') i++;
        }
        atBlockStart = blank;
        continue;
      }
      const body = [];
      let j = i + 1;
      for (; j < lines.length; j++) {
        if (lines[j].trim() === '' || timings[j]) break;
        // The number on the line right before the next timing line is that cue's index, not text.
        if (timings[j + 1] && INDEX_LINE.test(lines[j].trim())) break;
        body.push(lines[j]);
      }
      const cleaned = cleanText(body);
      const { start, end } = timings[i];
      if (cleaned !== '') {
        if (raw.length >= MAX_CUES) { truncated = true; break; }
        raw.push({ startTime: start, endTime: end, text: cleaned });
      }
      i = j - 1;
      atBlockStart = false;
    }
    if (raw.length === 0) throw new SubtitleFileError('no subtitles found');
    return { format, cues: normalizeCues(raw), truncated };
  }

  /** Sorts, repairs missing/overlapping ends and numbers the cues (same rules as the YouTube parser). */
  function normalizeCues(cues) {
    const sorted = cues.filter((c) => Number.isFinite(c.startTime) && c.startTime >= 0 && c.text !== '').sort((a, b) => a.startTime - b.startTime);
    const out = [];
    for (let i = 0; i < sorted.length; i++) {
      const cue = sorted[i];
      const next = sorted[i + 1];
      let end = cue.endTime;
      if (!Number.isFinite(end) || end <= cue.startTime) end = next ? next.startTime : cue.startTime + 3;
      if (next && end > next.startTime) end = next.startTime;
      if (end - cue.startTime < 0.001) continue;
      out.push({ id: out.length, startTime: cue.startTime, endTime: end, text: cue.text });
    }
    return out;
  }

  /**
   * Decodes file bytes. "auto" tries UTF-8 first (BOMs for UTF-16 are honoured) and falls back to
   * Windows-1252, because that is what most legacy Western .srt files are.
   * @param {ArrayBuffer} buffer
   * @param {string} [label] "auto", "utf-8", "windows-1256", "windows-1252", ...
   */
  function decodeSubtitleBytes(buffer, label = 'auto') {
    if (buffer.byteLength > MAX_BYTES) throw new SubtitleFileError('file too large');
    const bytes = new Uint8Array(buffer);
    if (label === 'auto') {
      if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
      if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
      try {
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      } catch {
        return new TextDecoder('windows-1252').decode(bytes);
      }
    }
    return new TextDecoder(label).decode(bytes);
  }

  return { SubtitleFileError, parseSubtitles, normalizeSubtitleCues: normalizeCues, decodeSubtitleBytes, parseSubtitleTime: parseTime };
});
