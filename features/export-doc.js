/**
 * Subtitle export document — PolyLingo 0.8
 *
 * Turns the subtitles the viewer already has on screen into a clean, printable study sheet:
 * both languages as a stacked pair per line (the first language, then its translation right below),
 * or one language alone, with optional timestamps that link back to the exact moment of the video.
 *
 * Layout: every text line is aligned to the side its own script starts from. A Latin line (English,
 * German...) sits on the left and an Arabic/RTL line on the right, so a bilingual pair reads as a
 * mirrored zig-zag; two lines of the same direction sit on the same side, the translation indented.
 *
 * Design decisions
 * - ONE renderer. The HTML download and the PDF preview page both call `renderExportHtml`, so the
 *   two outputs cannot drift apart. PDF = this same document printed by the browser, which shapes
 *   Arabic and handles RTL correctly (a JS PDF library would need an embedded Arabic font).
 * - Subtitle text is UNTRUSTED (YouTube, auto-translation). Every dynamic value goes through
 *   `escapeHtml`, language codes and the video id are matched against strict patterns, and the
 *   document carries a CSP meta (no scripts at all) as a second line of defence.
 * - The document has no JavaScript. The light/dark switch is a CSS-only checkbox, so it also works
 *   inside the extension page, whose CSP forbids inline scripts.
 * - `sanitizeExportDoc` is the single validator. The content script, the service worker and the
 *   preview page all run it, because the message crosses a trust boundary.
 *
 * This file is a classic script (content-script / service-worker / extension-page friendly) and a
 * CommonJS module, so everything here is unit-tested in Node without a browser.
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

  const { formatClock } = nodeRequire ? nodeRequire('./scene-timeline.js') : globalThis.PolyLingoFeatures;
  const { customExportStyle, exportStyleCss } = nodeRequire
    ? nodeRequire('./export-style.js')
    : globalThis.PolyLingoFeatures;

  const EXPORT_MODES = Object.freeze(['both', 'primary', 'secondary']);
  /** What the export panel can ask for. `html` and `pdf` are the study sheet; `srt` is a subtitle file
   *  (built by export-srt.js, which needs start AND end times, so it does not go through the sheet rows). */
  const EXPORT_FORMATS = Object.freeze(['html', 'pdf', 'srt']);

  /**
   * How a "both languages" document is arranged. `stacked` is the original design: every line with its
   * translation right below it. `sequential` writes the whole first language, then the whole second one;
   * `columns` puts them side by side; `practice` hides the translation until it is revealed (and prints
   * writing lines in its place); `topics` writes each topic in full in the first language, then its translation. A one-language document is always a single column, so the layout only
   * counts when mode is 'both' (see sanitizeExportDoc).
   */
  const EXPORT_LAYOUTS = Object.freeze(['stacked', 'sequential', 'columns', 'practice', 'topics']);
  const DEFAULT_EXPORT_LAYOUT = 'stacked';

  /**
   * Hard caps: a message that exceeds them is rejected, never truncated silently into a half document.
   * `maxRows` is two tracks at the subtitle parser's 20,000-event cap: "both languages" can produce one
   * row per primary scene plus one per secondary line that matches no primary line.
   */
  const EXPORT_LIMITS = Object.freeze({
    maxRows: 40000,
    maxTextLength: 2000,
    maxTitleLength: 300,
    maxPayloadChars: 6000000,
  });

  // Same shapes the rest of the extension accepts (see main-world.js).
  const LANGUAGE_CODE = /^[a-zA-Z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;
  const VIDEO_ID = /^[A-Za-z0-9_-]{6,20}$/;

  /** Languages written right to left. Script-ambiguous ones (Kurdish) are left out on purpose. */
  const RTL_LANGUAGES = new Set(['ar', 'fa', 'he', 'iw', 'ur', 'ps', 'sd', 'ug', 'dv', 'yi', 'ckb', 'azb', 'arc']);

  const MESSAGES = {
    en: {
      untitled: 'Untitled video',
      titleSuffix: 'subtitles',
      lines: 'Lines',
      span: 'Runs to',
      watch: 'Watch on YouTube',
      openAt: 'Open the video at {t}',
      exportedOn: 'Exported with PolyLingo on {d}',
      note: 'For personal study. Subtitle text belongs to the video’s owner.',
      themeLight: 'Light',
      themeDark: 'Dark',
      theme: 'Switch theme',
      time: 'Time',
      reveal: 'Show translations',
      topic: 'Topic',
    },
    ar: {
      untitled: 'فيديو بلا عنوان',
      titleSuffix: 'الترجمة',
      lines: 'عدد الأسطر',
      span: 'تمتد حتى',
      watch: 'مشاهدة على يوتيوب',
      openAt: 'فتح الفيديو عند {t}',
      exportedOn: 'صُدِّر بواسطة PolyLingo في {d}',
      note: 'للدراسة الشخصية. نص الترجمة ملك لصاحب الفيديو.',
      themeLight: 'فاتح',
      themeDark: 'داكن',
      theme: 'تبديل المظهر',
      time: 'الوقت',
      reveal: 'إظهار الترجمة',
      topic: 'الموضوع',
    },
  };

  /**
   * @typedef {{start:number, primary:string, secondary:string}} ExportRow
   * @typedef {{version:1, title:string, videoId:string, mode:'both'|'primary'|'secondary',
   *            layout:'stacked'|'sequential'|'columns'|'practice',
   *            showTimes:boolean, uiLanguage:'en'|'ar', exportedAt:string,
   *            languages:{primary:string, secondary:string}, rows:ExportRow[], style?:object}} ExportDoc
 *   `style` (font, size, colour per language; see export-style.js) is present only when something was changed.
   */

  // ---- text helpers ----------------------------------------------------------

  /** Collapse whitespace and drop control characters that are not valid in HTML. */
  function normalizeText(value) {
    if (typeof value !== 'string') return '';
    return value
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function isLanguageCode(value) {
    return typeof value === 'string' && value.length <= 20 && LANGUAGE_CODE.test(value);
  }

  function isVideoId(value) {
    return typeof value === 'string' && VIDEO_ID.test(value);
  }

  function isRtlLanguage(code) {
    if (!isLanguageCode(code)) return false;
    return RTL_LANGUAGES.has(code.split('-')[0].toLowerCase());
  }

  /** "German" / "الألمانية" — the language's name in the UI language; the code when unknown. */
  function languageName(code, uiLanguage) {
    try {
      const name = new Intl.DisplayNames([uiLanguage === 'ar' ? 'ar' : 'en'], { type: 'language' }).of(code);
      return name && name !== code ? name : code;
    } catch {
      return code;
    }
  }

  /** "(3) My lesson - YouTube" -> "My lesson". Returns '' when nothing useful is left. */
  function cleanVideoTitle(rawTitle) {
    const text = normalizeText(rawTitle)
      .replace(/^\(\d+\)\s*/, '')
      .replace(/\s*[-–—]\s*YouTube\s*$/i, '');
    return text.toLowerCase() === 'youtube' ? '' : text;
  }

  // ---- rows ------------------------------------------------------------------

  /**
   * @param {{mode?:string,
   *          scenes?:Array<{startTime:number, primary:{text:string}|null, secondary:Array<{text:string}>}>,
   *          primary?:{cues:Array<{startTime:number,text:string}>, offset?:number},
   *          secondary?:{cues:Array<{startTime:number,text:string}>, offset?:number}}} input
   *   `scenes` is the SceneTimeline's list (times already in video time) and is used for "both".
   *   A single language uses its own cues, so each line keeps its own accurate start time.
   * @returns {ExportRow[]}
   */
  function buildExportRows(input) {
    const mode = EXPORT_MODES.includes(input.mode) ? input.mode : 'both';
    const rows = [];
    const push = (start, primary, secondary) => {
      if ((primary === '' && secondary === '') || !Number.isFinite(start)) return;
      rows.push({ start: Math.round(Math.max(0, start) * 100) / 100, primary, secondary });
    };
    if (mode === 'both') {
      for (const scene of input.scenes ?? []) {
        push(
          scene.startTime,
          normalizeText(scene.primary?.text),
          normalizeText((scene.secondary ?? []).map((cue) => cue.text).join(' ')),
        );
      }
      return rows;
    }
    const track = mode === 'primary' ? input.primary : input.secondary;
    const offset = Number.isFinite(track?.offset) ? track.offset : 0;
    for (const cue of track?.cues ?? []) {
      const text = normalizeText(cue.text);
      push(cue.startTime + offset, mode === 'primary' ? text : '', mode === 'secondary' ? text : '');
    }
    return rows;
  }

  // ---- validation ------------------------------------------------------------

  function clip(text, max) {
    return text.length > max ? text.slice(0, max) : text;
  }

  /**
   * The only gate a document passes through before it is stored or rendered.
   * @param {unknown} raw
   * @returns {ExportDoc|null} a fresh, normalised copy, or null when anything essential is wrong
   */
  function sanitizeExportDoc(raw) {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
    const mode = raw.mode;
    if (!EXPORT_MODES.includes(mode)) return null;
    const languages = raw.languages;
    if (typeof languages !== 'object' || languages === null) return null;
    const needPrimary = mode !== 'secondary';
    const needSecondary = mode !== 'primary';
    if (needPrimary && !isLanguageCode(languages.primary)) return null;
    if (needSecondary && !isLanguageCode(languages.secondary)) return null;
    if (!Array.isArray(raw.rows) || raw.rows.length === 0 || raw.rows.length > EXPORT_LIMITS.maxRows) return null;

    const rows = [];
    let chars = 0;
    for (const item of raw.rows) {
      if (typeof item !== 'object' || item === null) return null;
      const start = item.start;
      if (!Number.isFinite(start) || start < 0 || start > 1e6) return null;
      const primary = needPrimary ? clip(normalizeText(item.primary), EXPORT_LIMITS.maxTextLength) : '';
      const secondary = needSecondary ? clip(normalizeText(item.secondary), EXPORT_LIMITS.maxTextLength) : '';
      if (primary === '' && secondary === '') continue;
      chars += primary.length + secondary.length;
      if (chars > EXPORT_LIMITS.maxPayloadChars) return null;
      rows.push({ start, primary, secondary });
    }
    if (rows.length === 0) return null;

    const exportedAt =
      typeof raw.exportedAt === 'string' && Number.isFinite(Date.parse(raw.exportedAt)) ? raw.exportedAt : new Date().toISOString();
    return {
      version: 1,
      title: clip(normalizeText(raw.title), EXPORT_LIMITS.maxTitleLength),
      videoId: typeof raw.videoId === 'string' && VIDEO_ID.test(raw.videoId) ? raw.videoId : '',
      mode,
      layout: mode === 'both' && EXPORT_LAYOUTS.includes(raw.layout) ? raw.layout : DEFAULT_EXPORT_LAYOUT,
      showTimes: raw.showTimes !== false,
      uiLanguage: raw.uiLanguage === 'ar' ? 'ar' : 'en',
      exportedAt,
      languages: {
        primary: needPrimary ? languages.primary : '',
        secondary: needSecondary ? languages.secondary : '',
      },
      rows,
      ...(raw.layout === 'topics' && sanitizeChapters(raw.chapters)),
      ...customExportStyle(raw.style),
    };
  }

  /**
   * Build the document the content script sends or renders.
   * @param {{title?:string, videoId?:string, mode:string, layout?:string, showTimes?:boolean, uiLanguage?:string,
   *          languages:{primary:string, secondary:string}, rows:ExportRow[], now?:Date}} input
   * @returns {ExportDoc|null} null when there is nothing to export
   */
  function createExportDoc(input) {
    return sanitizeExportDoc({
      title: cleanVideoTitle(input.title ?? ''),
      videoId: input.videoId ?? '',
      mode: input.mode,
      layout: input.layout,
      showTimes: input.showTimes !== false,
      uiLanguage: input.uiLanguage,
      exportedAt: (input.now ?? new Date()).toISOString(),
      languages: input.languages,
      rows: input.rows,
      chapters: input.chapters,
    });
  }

  // ---- file name -------------------------------------------------------------

  /** "My: lesson?" + en/de -> "My lesson - en-de.html". Safe on Windows, macOS and Linux. */
  function buildExportFileName(doc, extension) {
    const codes =
      doc.mode === 'both'
        ? `${doc.languages.primary}-${doc.languages.secondary}`
        : doc.mode === 'primary'
          ? doc.languages.primary
          : doc.languages.secondary;
    const base = (doc.title || '')
      .replace(/[\\/:*?"<>|\u0000-\u001F\u007F]/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[.\s]+|[.\s]+$/g, '')
      .slice(0, 80)
      .trim();
    return `${base || doc.videoId || 'subtitles'} - ${codes.toLowerCase()}.${extension}`;
  }

  // ---- rendering -------------------------------------------------------------

  const CSS = `
:root {
  color-scheme: dark;
  --bg: #0e1320; --surface: #151b2b; --line: #263049; --text: #edf0f7; --muted: #93a0bd;
  --accent: #2dd4bf; --p-ink: #f3f5fb; --p-bar: #8ea0c9; --s-ink: #5fdcc6; --chip: rgba(255,255,255,.06);
  --t-w: 4.25rem;
}
:root:has(#pl-light:checked) {
  color-scheme: light;
  --bg: #f6f7fb; --surface: #ffffff; --line: #dde2ec; --text: #171c2b; --muted: #5a6479;
  --accent: #0f766e; --p-ink: #141a2a; --p-bar: #64748b; --s-ink: #0b6b62; --chip: rgba(15,23,42,.06);
}
*, *::before, *::after { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body {
  margin: 0; background: var(--bg); color: var(--text);
  font: 400 16px/1.6 "Segoe UI", system-ui, -apple-system, "Noto Sans", "Noto Naskh Arabic", Tahoma, Arial, sans-serif;
}
.pl-toggle { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
.sheet {
  --cols: var(--t-w) minmax(0, 1fr); --pair-col: 2;
  max-width: 56rem; margin: 0 auto; padding: clamp(1.25rem, 4vw, 3rem) clamp(1rem, 4vw, 2.5rem) 4rem;
}
.sheet[data-mode="primary"], .sheet[data-mode="secondary"] { max-width: 46rem; }
.sheet[data-times="off"] { --cols: minmax(0, 1fr); --pair-col: 1; }

.masthead { padding-bottom: 1.5rem; border-bottom: 2px solid var(--accent); }
.masthead-top { display: flex; gap: 1rem; align-items: flex-start; justify-content: space-between; }
h1 {
  margin: 0; max-width: 40ch; text-wrap: balance;
  font: 700 clamp(1.5rem, 3.4vw, 2.25rem)/1.25 Georgia, "Iowan Old Style", "Noto Serif", "Segoe UI", "Noto Naskh Arabic", Tahoma, serif;
}
.pl-theme {
  flex: none; display: inline-flex; align-items: center; padding: .35rem .8rem; border-radius: 999px; cursor: pointer;
  color: var(--text); background: var(--chip); border: 1px solid var(--line); font-size: .8125rem; font-weight: 600; user-select: none;
}
.pl-theme:hover { border-color: var(--accent); }
:root:has(#pl-light:focus-visible) .pl-theme { outline: 2px solid var(--accent); outline-offset: 2px; }
.to-dark { display: none; }
:root:has(#pl-light:checked) .to-dark { display: inline; }
:root:has(#pl-light:checked) .to-light { display: none; }

.langs { display: flex; flex-wrap: wrap; gap: .5rem; margin: 1.1rem 0 0; padding: 0; list-style: none; }
.langs li {
  display: inline-flex; align-items: center; gap: .5rem; padding: .3rem .8rem; border-radius: 999px;
  background: var(--chip); border: 1px solid var(--line); font-size: .9375rem; font-weight: 600;
}
.swatch { width: .22rem; height: 1rem; border-radius: 2px; flex: none; }
.swatch[data-role="primary"] { background: var(--p-bar); }
.swatch[data-role="secondary"] { background: var(--s-ink); }
.facts { display: flex; flex-wrap: wrap; gap: .5rem 2rem; margin: 1.1rem 0 0; font-size: .9375rem; }
.facts div { display: flex; gap: .5rem; align-items: baseline; }
.facts dt { color: var(--muted); }
.facts dd { margin: 0; font-weight: 600; font-variant-numeric: tabular-nums; }
.source { margin: .9rem 0 0; }
.watch { color: var(--accent); font-weight: 600; text-decoration: none; }
.watch:hover { text-decoration: underline; }

/* One card per subtitle line: the time, then the pair (original first, translation below). */
.lines { display: grid; gap: .6rem; margin: 1.25rem 0 0; padding: 0; list-style: none; }
.line {
  display: grid; grid-template-columns: var(--cols); column-gap: clamp(.75rem, 2.5vw, 1.5rem); align-items: start;
  padding: .85rem clamp(.85rem, 2.5vw, 1.25rem); background: var(--surface);
  border: 1px solid var(--line); border-radius: .85rem; break-inside: avoid;
}
.t {
  grid-column: 1; padding-top: .3rem; direction: ltr; unicode-bidi: isolate; text-align: start;
  font-size: .8125rem; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--muted); text-decoration: none;
}
a.t:hover { color: var(--accent); text-decoration: underline; }
.pair { grid-column: var(--pair-col); min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr); row-gap: .4rem; }

/* Each line hugs the side its own script starts from: Latin on the left, Arabic/RTL on the right.
   The bar sits on the line's own leading edge, so it flips together with the text. */
.c {
  margin: 0; width: fit-content; max-width: min(100%, 42rem);
  padding-inline-start: .85rem; border-inline-start: 3px solid var(--bar, var(--line));
  font-size: 1.0625rem; line-height: 1.7; overflow-wrap: anywhere; text-align: start;
}
.c[dir="ltr"] { margin-right: auto; }
.c[dir="rtl"] { margin-left: auto; }
.c1 { --bar: var(--p-bar); color: var(--p-ink); font-size: 1.125rem; font-family: Georgia, "Iowan Old Style", "Noto Serif", "Segoe UI", "Noto Naskh Arabic", Tahoma, serif; }
.c2 { --bar: var(--s-ink); color: var(--s-ink); font-weight: 500; }
.c[dir="rtl"] { font-family: "Segoe UI", "Noto Naskh Arabic", "Noto Sans Arabic", Tahoma, Arial, sans-serif; font-size: 1.1875rem; line-height: 1.95; }
/* Same side (English + German): the translation steps in, so it reads as the answer to the line above. */
.line[data-flow="same"] .c2 { margin-inline-start: 1.25rem; max-width: min(calc(100% - 1.25rem), 42rem); }

/* ---- layout: sequential — the whole first language, then the whole second language ---- */
.parts { display: grid; gap: 2.25rem; margin: 1.5rem 0 0; }
.part-title { display: flex; align-items: center; gap: .6rem; margin: 0 0 .5rem; font-size: 1.0625rem; font-weight: 700; }
.slines { display: grid; margin: 0; padding: 0; list-style: none; }
.sline {
  display: grid; grid-template-columns: 2.5rem var(--cols); column-gap: clamp(.5rem, 2vw, 1rem); align-items: start;
  padding: .55rem 0; border-bottom: 1px solid var(--line); break-inside: avoid;
}
.sline:last-child { border-bottom: 0; }
.sline .t { grid-column: auto; }
.no {
  padding-top: .3rem; direction: ltr; unicode-bidi: isolate; text-align: end;
  font-size: .75rem; font-weight: 600; font-variant-numeric: tabular-nums; color: var(--muted);
}

/* ---- layout: topics — each topic in full, then its translation ---- */
.topic { margin-top: 2rem; }
.topic-title { display: flex; flex-wrap: wrap; justify-content: space-between; gap: .75rem; font-size: 1.25rem; border-bottom: 1px solid var(--muted); padding-bottom: .35rem; break-after: avoid; }
.topic .part-title { margin-top: 1rem; break-after: avoid; }
.topic p { margin: 0; line-height: 1.9; }

/* ---- layout: columns — the two languages side by side ---- */
.sheet[data-layout="columns"] { max-width: 72rem; }
.cols { width: 100%; margin: 1.5rem 0 0; border-collapse: separate; border-spacing: 0; table-layout: fixed; }
.cols .col-t { width: var(--t-w); }
.cols th {
  position: sticky; top: 0; z-index: 1; padding: .65rem .9rem; background: var(--bg); border-bottom: 2px solid var(--accent);
  text-align: start; font-size: .9375rem; font-weight: 700;
}
.cols th .swatch { display: inline-block; margin-inline-end: .5rem; vertical-align: -.15rem; }
.cols td { padding: .7rem .9rem; vertical-align: top; border-bottom: 1px solid var(--line); overflow-wrap: anywhere; line-height: 1.7; text-align: start; }
.cols td.tc { padding-inline: 0 .25rem; }
html[dir="ltr"] .cols td.cell:has(+ td.cell) { border-right: 1px solid var(--line); }
html[dir="rtl"] .cols td.cell:has(+ td.cell) { border-left: 1px solid var(--line); }
.cols tr { break-inside: avoid; }
.cols .cell[dir="rtl"] { font-family: "Segoe UI", "Noto Naskh Arabic", "Noto Sans Arabic", Tahoma, Arial, sans-serif; font-size: 1.1875rem; line-height: 1.95; }

/* ---- layout: practice — the translation stays hidden until you ask for it ---- */
.pl-tools { display: flex; flex: none; flex-wrap: wrap; gap: .5rem; justify-content: flex-end; }
:root:has(#pl-reveal:focus-visible) .pl-reveal { outline: 2px solid var(--accent); outline-offset: 2px; }
:root:has(#pl-reveal:checked) .pl-reveal { color: var(--accent); border-color: var(--accent); }
.sheet[data-layout="practice"] .ans { filter: blur(.4em); transition: filter .15s ease; user-select: none; }
.sheet[data-layout="practice"] .line:hover .ans, .sheet[data-layout="practice"] .line:focus-within .ans,
:root:has(#pl-reveal:checked) .sheet[data-layout="practice"] .ans { filter: none; user-select: text; }
@media (prefers-reduced-motion: reduce) { .sheet[data-layout="practice"] .ans { transition: none; } }

.colophon { margin-top: 2.5rem; padding-top: 1rem; border-top: 1px solid var(--line); color: var(--muted); font-size: .8125rem; }
.colophon p { margin: .25rem 0; }

@media screen and (max-width: 44rem) {
  .line { grid-template-columns: minmax(0, 1fr); row-gap: .35rem; }
  .t, .pair { grid-column: 1; }
  .c { max-width: 100%; }
  .cols, .cols tbody, .cols tr { display: block; }
  .cols thead, .cols colgroup, .cols td.cell.empty { display: none; }
  .cols tr { padding: .65rem 0; border-bottom: 1px solid var(--line); }
  .cols td, html[dir] .cols td.cell:has(+ td.cell) { display: block; padding: .15rem 0; border: 0; }
}
@media print {
  @page { margin: 14mm 12mm; }
  :root, :root:has(#pl-light:checked) {
    color-scheme: light;
    --bg: #ffffff; --surface: #ffffff; --line: #d5d9e3; --text: #111827; --muted: #4b5563;
    --accent: #0f766e; --p-ink: #111827; --p-bar: #6b7280; --s-ink: #0b6b62; --chip: #eef1f6;
  }
  body { font-size: 11pt; }
  .pl-theme { display: none !important; }
  .sheet { max-width: none; padding: 0; }
  a, a.t:hover, .watch:hover { color: inherit; text-decoration: none; }
  .masthead { break-after: avoid; }
  .lines { gap: 0; margin-top: .75rem; }
  .line { padding: .5rem 0; background: none; border: 0; border-top: 1px solid var(--line); border-radius: 0; }
  .line:first-child { border-top-color: transparent; }
  .langs li, .swatch { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .pl-tools { display: none !important; }
  .part + .part { break-before: page; }
  .sline { padding: .35rem 0; }
  .cols thead { display: table-header-group; }
  .cols th { position: static; background: none; }
  /* Practice sheet: no translation on paper, just a line to write on (unless "Show translations" is on). */
  .sheet[data-layout="practice"] .ans { filter: none; transition: none; color: transparent; user-select: text; border-bottom: 1px solid var(--muted); min-height: 1.9em; }
  :root:has(#pl-reveal:checked) .sheet[data-layout="practice"] .ans { color: var(--s-ink); border-bottom: 0; min-height: 0; }
}
`;

  function languageChip(role, code, uiLanguage) {
    return `<li><span class="swatch" data-role="${role}"></span>${escapeHtml(languageName(code, uiLanguage))}</li>`;
  }

  function timeCell(start, videoId, messages) {
    const label = formatClock(start);
    if (videoId === '') return `<span class="t">${label}</span>`;
    const href = `https://www.youtube.com/watch?v=${videoId}&amp;t=${Math.floor(start)}s`;
    const title = escapeHtml(messages.openAt.replace('{t}', label));
    return `<a class="t" href="${href}" target="_blank" rel="noopener noreferrer" title="${title}">${label}</a>`;
  }

  /** One text line; a language with no line here (a scene the other track does not cover) draws nothing. */
  function textCell(role, text, code) {
    if (text === '') return '';
    return `<p class="c ${role}" lang="${escapeHtml(code)}" dir="${isRtlLanguage(code) ? 'rtl' : 'ltr'}">${escapeHtml(text)}</p>`;
  }

  function formatDate(iso, uiLanguage) {
    try {
      // Latin digits in both interface languages, to match the timestamps.
      const locale = uiLanguage === 'ar' ? 'ar-u-nu-latn' : 'en';
      return new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(new Date(iso));
    } catch {
      return iso.slice(0, 10);
    }
  }

  /** Heading for one language: its colour swatch and its name in the interface language. */
  function languageHeading(role, code, uiLanguage) {
    return `<span class="swatch" data-role="${role}"></span>${escapeHtml(languageName(code, uiLanguage))}`;
  }

  /** `stacked` (the original design) and `practice` (same markup, translation concealed by CSS). */
  function renderPairs(doc, ctx) {
    const { messages, withPrimary, withSecondary } = ctx;
    const answerRole = doc.layout === 'practice' ? 'c2 ans' : 'c2';
    // 'mirror': the pair sits on opposite sides (Latin + Arabic); 'same': one side, translation indented; 'solo': one line.
    const sameSide = isRtlLanguage(doc.languages.primary) === isRtlLanguage(doc.languages.secondary);
    const items = doc.rows
      .map((row) => {
        const flow = row.primary !== '' && row.secondary !== '' ? (sameSide ? 'same' : 'mirror') : 'solo';
        const pair = [
          withPrimary ? textCell('c1', row.primary, doc.languages.primary) : '',
          withSecondary ? textCell(answerRole, row.secondary, doc.languages.secondary) : '',
        ].join('');
        const time = doc.showTimes ? timeCell(row.start, doc.videoId, messages) : '';
        return `<li class="line" data-flow="${flow}">${time}<div class="pair">${pair}</div></li>`;
      })
      .join('\n');
    return `<ol class="lines">\n${items}\n</ol>`;
  }

  /** The whole first language, then the whole second. Numbers are the row numbers, so both parts can be cross-checked. */
  function renderSequential(doc, ctx) {
    const { messages, ui } = ctx;
    const part = (role, key, className) => {
      const code = doc.languages[key];
      const lines = [];
      doc.rows.forEach((row, index) => {
        if (row[key] === '') return;
        const time = doc.showTimes ? timeCell(row.start, doc.videoId, messages) : '';
        lines.push(
          `<li class="sline" value="${index + 1}"><span class="no" aria-hidden="true">${index + 1}</span>${time}${textCell(className, row[key], code)}</li>`,
        );
      });
      const dir = isRtlLanguage(code) ? 'rtl' : 'ltr';
      return `<section class="part" data-role="${role}">\n<h2 class="part-title">${languageHeading(role, code, ui)}</h2>\n<ol class="slines" dir="${dir}">\n${lines.join('\n')}\n</ol>\n</section>`;
    };
    return `<div class="parts">\n${part('primary', 'primary', 'c1')}\n${part('secondary', 'secondary', 'c2')}\n</div>`;
  }

  // ---- topics ----------------------------------------------------------------

  const SENTENCE_END = /[.!?…。！？؟]["'”’»)]*$/;

  /** `{ chapters }` to spread into a document, else null. At least two are needed to divide anything. */
  function sanitizeChapters(raw) {
    const byStart = new Map();
    for (const item of Array.isArray(raw) ? raw.slice(0, 200) : []) {
      const title = clip(normalizeText(item?.title), EXPORT_LIMITS.maxTitleLength);
      if (title && Number.isFinite(item.start) && item.start >= 0) byStart.set(item.start, { start: item.start, title });
    }
    return byStart.size > 1 ? { chapters: [...byStart.values()].sort((a, b) => a.start - b.start) } : null;
  }

  /** The video's own chapters, from YouTube's chapter list. Entries left over from another video are ignored. */
  function readChapters(page, videoId) {
    return Array.from(page.querySelectorAll('ytd-macro-markers-list-item-renderer'), (item) => {
      const href = item.querySelector('a#endpoint')?.getAttribute('href') ?? '';
      const query = new URLSearchParams(href.split('?')[1] ?? '');
      if (query.get('v') !== videoId) return null;
      return { start: parseInt(query.get('t') ?? '0', 10), title: item.querySelector('h4')?.textContent ?? '' };
    }).filter(Boolean);
  }

  /**
   * Complete topics: the video's chapters when it has them. Otherwise a topic ends at a pause of 10 s, at the
   * first sentence end after a minute, or after 150 s for subtitles without punctuation.
   */
  function splitTopics(rows, chapters) {
    const topics = [];
    let chapter = -1;
    for (const row of rows) {
      const current = topics.at(-1);
      let title = '';
      let isNew = !current;
      if (chapters) {
        while (chapter + 1 < chapters.length && chapters[chapter + 1].start <= row.start) {
          chapter += 1;
          isNew = true;
        }
        title = chapters[chapter]?.title ?? '';
      } else if (current) {
        const last = current.rows.at(-1);
        const age = row.start - current.rows[0].start;
        isNew = row.start - last.start >= 10 || age >= 150 || (age >= 60 && SENTENCE_END.test(last.primary));
      }
      if (isNew) topics.push({ title, rows: [row] });
      else current.rows.push(row);
    }
    return topics;
  }

  function renderTopics(doc, ctx) {
    const { messages, ui } = ctx;
    const block = (role, key, className, rows) => {
      const code = doc.languages[key];
      const text = rows.filter((row) => row[key]).map((row) => `<span>${escapeHtml(row[key])}</span>`).join(' ');
      if (!text) return '';
      return `<h3 class="part-title">${languageHeading(role, code, ui)}</h3>\n<p class="c ${className}" lang="${escapeHtml(code)}" dir="${isRtlLanguage(code) ? 'rtl' : 'ltr'}">${text}</p>`;
    };
    return splitTopics(doc.rows, doc.chapters)
      .map((topic, index) => {
        const time = doc.showTimes ? timeCell(topic.rows[0].start, doc.videoId, messages) : '';
        const title = topic.title || `${messages.topic} ${index + 1}`;
        return `<section class="topic">\n<h2 class="topic-title"><bdi>${escapeHtml(title)}</bdi>${time}</h2>\n${block('primary', 'primary', 'c1', topic.rows)}\n${block('secondary', 'secondary', 'c2', topic.rows)}\n</section>`;
      })
      .join('\n');
  }

  /** Two parallel columns in one table: the classic bilingual study sheet. */
  function renderColumns(doc, ctx) {
    const { messages, ui } = ctx;
    const cell = (role, text, code) =>
      text === ''
        ? '<td class="cell empty"></td>'
        : `<td class="cell ${role}" lang="${escapeHtml(code)}" dir="${isRtlLanguage(code) ? 'rtl' : 'ltr'}">${escapeHtml(text)}</td>`;
    const head = [
      doc.showTimes ? `<th scope="col" class="th-t">${escapeHtml(messages.time)}</th>` : '',
      `<th scope="col" dir="${isRtlLanguage(doc.languages.primary) ? 'rtl' : 'ltr'}">${languageHeading('primary', doc.languages.primary, ui)}</th>`,
      `<th scope="col" dir="${isRtlLanguage(doc.languages.secondary) ? 'rtl' : 'ltr'}">${languageHeading('secondary', doc.languages.secondary, ui)}</th>`,
    ].join('');
    const body = doc.rows
      .map((row) => {
        const time = doc.showTimes ? `<td class="tc">${timeCell(row.start, doc.videoId, messages)}</td>` : '';
        return `<tr>${time}${cell('c1', row.primary, doc.languages.primary)}${cell('c2', row.secondary, doc.languages.secondary)}</tr>`;
      })
      .join('\n');
    const cols = `${doc.showTimes ? '<col class="col-t">' : ''}<col><col>`;
    return `<table class="cols">\n<colgroup>${cols}</colgroup>\n<thead><tr>${head}</tr></thead>\n<tbody>\n${body}\n</tbody>\n</table>`;
  }

  /**
   * @param {unknown} input an ExportDoc (it is re-validated here)
   * @param {Record<string, any[]>} [fonts] font files to embed (the preview page links them instead)
   * @returns {string} a complete, self-contained HTML document with no scripts
   */
  function renderExportHtml(input, fonts) {
    const doc = sanitizeExportDoc(input);
    if (!doc) throw new TypeError('invalid export document');
    const ui = doc.uiLanguage;
    const messages = MESSAGES[ui];
    const custom = doc.style ? exportStyleCss(doc.style, fonts) : '';
    const title = doc.title || messages.untitled;
    const withPrimary = doc.mode !== 'secondary';
    const withSecondary = doc.mode !== 'primary';

    const chips = [
      withPrimary ? languageChip('primary', doc.languages.primary, ui) : '',
      withSecondary ? languageChip('secondary', doc.languages.secondary, ui) : '',
    ].join('');

    const lastStart = doc.rows.reduce((max, row) => Math.max(max, row.start), 0);
    const watch =
      doc.videoId === ''
        ? ''
        : `<p class="source"><a class="watch" href="https://www.youtube.com/watch?v=${doc.videoId}" target="_blank" rel="noopener noreferrer">${escapeHtml(messages.watch)}</a></p>`;

    const ctx = { messages, ui, withPrimary, withSecondary };
    const body =
      doc.layout === 'topics' ? renderTopics(doc, ctx) : doc.layout === 'sequential' ? renderSequential(doc, ctx) : doc.layout === 'columns' ? renderColumns(doc, ctx) : renderPairs(doc, ctx);
    const practice = doc.layout === 'practice';
    const themeToggle = `<label class="pl-theme" for="pl-light"><span class="to-light">${escapeHtml(messages.themeLight)}</span><span class="to-dark">${escapeHtml(messages.themeDark)}</span></label>`;
    const tools = practice
      ? `<div class="pl-tools"><label class="pl-theme pl-reveal" for="pl-reveal">${escapeHtml(messages.reveal)}</label>${themeToggle}</div>`
      : themeToggle;

    return `<!doctype html>
<html lang="${ui}" dir="${ui === 'ar' ? 'rtl' : 'ltr'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; ${custom.includes('@font-face') ? 'font-src data:; ' : ''}base-uri 'none'; form-action 'none'">
<meta name="generator" content="PolyLingo">
<title>${escapeHtml(title)} — ${escapeHtml(messages.titleSuffix)}</title>
<style>${CSS}${custom}</style>
</head>
<body>
<input type="checkbox" id="pl-light" class="pl-toggle" aria-label="${escapeHtml(messages.theme)}">
${practice ? `<input type="checkbox" id="pl-reveal" class="pl-toggle" aria-label="${escapeHtml(messages.reveal)}">\n` : ''}<div class="sheet" data-mode="${doc.mode}" data-times="${doc.showTimes ? 'on' : 'off'}" data-layout="${doc.layout}">
<header class="masthead">
<div class="masthead-top">
<h1>${escapeHtml(title)}</h1>
${tools}
</div>
<ul class="langs">${chips}</ul>
<dl class="facts">
<div><dt>${escapeHtml(messages.lines)}</dt><dd>${doc.rows.length}</dd></div>
<div><dt>${escapeHtml(messages.span)}</dt><dd>${formatClock(lastStart)}</dd></div>
</dl>
${watch}
</header>
${body}
<footer class="colophon">
<p>${escapeHtml(messages.exportedOn.replace('{d}', formatDate(doc.exportedAt, ui)))}</p>
<p>${escapeHtml(messages.note)}</p>
</footer>
</div>
</body>
</html>
`;
  }

  return {
    EXPORT_MODES,
    EXPORT_FORMATS,
    EXPORT_LAYOUTS,
    DEFAULT_EXPORT_LAYOUT,
    EXPORT_LIMITS,
    exportDocMessages: MESSAGES,
    normalizeText,
    escapeHtml,
    isLanguageCode,
    isVideoId,
    isRtlLanguage,
    languageName,
    cleanVideoTitle,
    buildExportRows,
    readChapters,
    splitTopics,
    sanitizeExportDoc,
    createExportDoc,
    buildExportFileName,
    renderExportHtml,
  };
});
