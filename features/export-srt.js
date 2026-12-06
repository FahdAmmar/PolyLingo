/**
 * SRT export — turns the loaded subtitle tracks into a subtitle file other players and editors can open.
 *
 *   one language   the track's own cues, line breaks kept, shifted by that language's timing offset
 *   both languages one cue per scene: the first language on the top line, its translation right below
 *
 * Why it does not reuse the study-sheet rows (`buildExportRows`): a sheet needs only a start time and
 * flattens line breaks; a subtitle file needs a start AND an end for every cue. So this module reads the
 * cues and scenes directly and shares only the text clean-up and the file-name rules with the sheet.
 *
 * Output details
 * - UTF-8 with a byte-order mark, because some Windows players guess a legacy code page without one and
 *   turn Arabic into question marks. The BOM is harmless to every parser (ours strips it on import).
 * - CRLF line endings, the form every SRT reader accepts.
 * - No blank line can appear inside a cue (it would end the cue), and "-->" inside text is replaced, since
 *   some readers treat it as a timing line.
 * - Cues are numbered 1..n in start-time order. Timing offsets from the settings are applied, so the file
 *   matches what the viewer saw; a cue shifted entirely before 0:00 is dropped.
 *
 * Classic script (content script) and CommonJS module, so it is unit-tested in Node without a browser.
 */
(function (root, factory) {
  const api = factory(typeof require === 'function' && typeof module === 'object' ? require : null);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.PolyLingoFeatures = Object.assign(root.PolyLingoFeatures || {}, api);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (nodeRequire) {
  'use strict';

  const docApi = nodeRequire ? nodeRequire('./export-doc.js') : globalThis.PolyLingoFeatures;
  const { normalizeText, cleanVideoTitle, buildExportFileName, isLanguageCode, isVideoId, EXPORT_MODES } = docApi;

  const BOM = '\uFEFF';
  const EOL = '\r\n';
  /** Shown for at least this long when an offset leaves a cue with no usable end. */
  const MIN_CUE_SECONDS = 0.5;

  /**
   * @typedef {{startTime:number, endTime:number, text:string}} SrtCue
   * @typedef {{cues:SrtCue[], offset?:number}} SrtTrack
   * @typedef {{startTime:number, endTime:number, primary?:{text:string}|null, secondary?:Array<{text:string}>}} SrtScene
   * @typedef {{start:number, end:number, lines:string[]}} Block
   */

  const pad = (value, width = 2) => String(value).padStart(width, '0');

  /** 83.5 -> "00:01:23,500". Rounds to the millisecond before splitting, so 59.9996 becomes 00:01:00,000. */
  function formatSrtTime(seconds) {
    const total = Math.round(Math.max(0, Number.isFinite(seconds) ? seconds : 0) * 1000);
    const hours = Math.floor(total / 3600000);
    const minutes = Math.floor(total / 60000) % 60;
    const secs = Math.floor(total / 1000) % 60;
    return `${pad(hours)}:${pad(minutes)}:${pad(secs)},${pad(total % 1000, 3)}`;
  }

  /** One line of subtitle text: control characters out, spaces collapsed, nothing that reads as a timing line. */
  function cleanLine(value) {
    return normalizeText(value).replace(/-->/g, '→');
  }

  /** A cue's text as lines: the author's breaks are kept, blank lines dropped. */
  function textLines(value) {
    if (typeof value !== 'string') return [];
    return value
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map(cleanLine)
      .filter((line) => line !== '');
  }

  /** Collect a block, or skip it when it cannot be shown. @param {Block[]} blocks */
  function addBlock(blocks, start, end, lines) {
    if (lines.length === 0 || !Number.isFinite(start) || !Number.isFinite(end)) return;
    if (end <= 0) return;
    const from = Math.max(0, start);
    blocks.push({ start: from, end: end > from ? end : from + MIN_CUE_SECONDS, lines });
  }

  /** @param {SrtTrack|null|undefined} track @returns {Block[]} */
  function singleLanguageBlocks(track) {
    const offset = Number.isFinite(track?.offset) ? track.offset : 0;
    const blocks = [];
    for (const cue of track?.cues ?? []) addBlock(blocks, cue.startTime + offset, cue.endTime + offset, textLines(cue.text));
    return blocks;
  }

  /** Scene times already include both offsets. @param {SrtScene[]|undefined} scenes @returns {Block[]} */
  function bothLanguageBlocks(scenes) {
    const blocks = [];
    for (const scene of scenes ?? []) {
      const first = cleanLine(scene.primary?.text ?? '');
      const second = cleanLine((scene.secondary ?? []).map((cue) => cue.text).join(' '));
      addBlock(blocks, scene.startTime, scene.endTime, [first, second].filter((line) => line !== ''));
    }
    return blocks;
  }

  /**
   * @param {{mode?:string, scenes?:SrtScene[], primary?:SrtTrack|null, secondary?:SrtTrack|null}} input
   *   `scenes` is the SceneTimeline's list and is used for "both"; one language uses its own track.
   * @returns {{text:string, count:number}} `text` is '' when there is nothing to write
   */
  function buildSrt(input) {
    const mode = EXPORT_MODES.includes(input?.mode) ? input.mode : 'both';
    const blocks =
      mode === 'both'
        ? bothLanguageBlocks(input?.scenes)
        : singleLanguageBlocks(mode === 'primary' ? input?.primary : input?.secondary);
    if (blocks.length === 0) return { text: '', count: 0 };
    blocks.sort((a, b) => a.start - b.start);
    const body = blocks
      .map((block, index) => `${index + 1}${EOL}${formatSrtTime(block.start)} --> ${formatSrtTime(block.end)}${EOL}${block.lines.join(EOL)}${EOL}`)
      .join(EOL);
    return { text: BOM + body, count: blocks.length };
  }

  /**
   * "My lesson - de-en.srt". Same rules as the study sheet: forbidden characters out, 80 characters at most.
   * @param {{title?:string, videoId?:string, mode?:string, languages?:{primary?:string, secondary?:string}}} meta
   */
  function buildSrtFileName(meta) {
    const mode = EXPORT_MODES.includes(meta?.mode) ? meta.mode : 'both';
    const code = (value) => (isLanguageCode(value) ? value : 'sub');
    return buildExportFileName(
      {
        title: cleanVideoTitle(meta?.title ?? ''),
        videoId: isVideoId(meta?.videoId) ? meta.videoId : '',
        mode,
        languages: { primary: code(meta?.languages?.primary), secondary: code(meta?.languages?.secondary) },
      },
      'srt',
    );
  }

  return { formatSrtTime, buildSrt, buildSrtFileName };
});
