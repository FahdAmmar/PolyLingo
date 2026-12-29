/**
 * Export text style — PolyLingo 0.5
 *
 * Font, size and colour of each language in the HTML / PDF export.
 *
 * Design decisions
 * - Kept in its own sync key, so the main settings schema and its sanitizers stay untouched.
 * - '' / 0 mean "original design": an untouched setup exports exactly the same document as before.
 * - The export has a dark screen theme and a light one that is also used on paper. A chosen colour is kept
 *   where it is readable and otherwise moved towards white or black (same hue) until it is.
 * - Bundled fonts are embedded into the downloaded file, so it looks the same on any machine.
 * - This file is part of the content bundle, which has a size budget: what only the settings page needs
 *   (labels, preview colours) lives in export-style-panel.js.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PolyLingoFeatures = Object.assign(root.PolyLingoFeatures || {}, api);
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const EXPORT_STYLE_KEY = 'polylingo.exportStyle';
  const EXPORT_SIZE = { min: 12, max: 32 };
  const HEX = /^#[0-9a-f]{6}$/i;
  const ROLES = ['primary', 'secondary'];

  /** id → font families. "PL …" ones are bundled (ids of fonts/index.json), the rest come from the reader's device. */
  const EXPORT_FONTS = {};
  for (const [id, families] of Object.entries({
    cairo: 'PL Cairo', tajawal: 'PL Tajawal', 'noto-naskh-arabic': 'PL Noto Naskh', lexend: 'PL Lexend',
    nunito: 'PL Nunito', 'atkinson-hyperlegible': 'PL Atkinson', merriweather: 'PL Merriweather',
    'system-sans': 'system-ui', georgia: 'Georgia', times: '"Times New Roman"', arial: 'Arial', tahoma: 'Tahoma',
  })) EXPORT_FONTS[id] = `${families},"Segoe UI",Tahoma,sans-serif`;

  /** The family name of a bundled font, '' for a device font. */
  const exportFontFamily = (id) => (Object.hasOwn(EXPORT_FONTS, id) && EXPORT_FONTS[id].match(/^PL [^,]+/)?.[0]) || '';

  /** The hardest background of each export theme to read on. */
  const EXPORT_BACKGROUNDS = { dark: '#151b2b', light: '#f6f7fb' };

  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const toHex = (channels) => `#${channels.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  const luminance = (channels) =>
    channels.reduce((sum, value, i) => {
      const c = value / 255;
      return sum + (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][i];
    }, 0);

  /** `color` itself when it reaches 4.5:1 on `background` (WCAG AA), else the nearest readable shade of it. */
  function readableColor(color, background) {
    const from = rgb(color);
    const back = luminance(rgb(background));
    const target = back < 0.4 ? 255 : 0;
    for (let step = 0; ; step += 1) {
      const mixed = from.map((v) => Math.round(v + ((target - v) * step) / 20));
      const own = luminance(mixed);
      if (step === 20 || (Math.max(own, back) + 0.05) / (Math.min(own, back) + 0.05) >= 4.5) return toHex(mixed);
    }
  }

  function sanitizeRole(raw) {
    const { font, size, color } = raw ?? {};
    return {
      font: typeof font === 'string' && Object.hasOwn(EXPORT_FONTS, font) ? font : '',
      size: Number.isFinite(size) && size > 0 ? Math.min(EXPORT_SIZE.max, Math.max(EXPORT_SIZE.min, Math.round(size))) : 0,
      color: typeof color === 'string' && HEX.test(color) ? color.toLowerCase() : '',
    };
  }

  /** Storage and messages are untrusted: only known fonts, a bounded size and a #rrggbb colour get through. */
  function sanitizeExportStyle(raw) {
    return { primary: sanitizeRole(raw?.primary), secondary: sanitizeRole(raw?.secondary) };
  }

  /** `{ style }` to spread into a document when something was changed, else null. */
  function customExportStyle(raw) {
    const style = sanitizeExportStyle(raw);
    return ROLES.some((role) => style[role].font || style[role].size || style[role].color) ? { style } : null;
  }

  /**
   * What is appended after the export stylesheet: the embedded fonts, then the rules. Colours are set as
   * variables, so the "practice" layout can still hide the translation.
   */
  function exportStyleCss(style, fonts) {
    const rules = [fontFaceCss(fonts)];
    const dark = [];
    const light = [];
    for (const role of ROLES) {
      const { font, size, color } = style[role];
      const first = role === 'primary';
      const text = `${font ? `font-family:${EXPORT_FONTS[font]};` : ''}${size ? `font-size:${size / 16}rem;` : ''}`;
      if (text) rules.push(`.sheet[data-layout] .${first ? 'c1' : 'c2'}{${text}}`);
      if (!color) continue;
      const ink = `--${role[0]}-ink:`; // --p-ink or --s-ink
      dark.push(ink + readableColor(color, EXPORT_BACKGROUNDS.dark));
      light.push(ink + readableColor(color, EXPORT_BACKGROUNDS.light));
      if (first) dark.push('--p-bar:var(--p-ink)'); // the bar beside the line follows its text
    }
    if (dark.length) {
      const paper = `.sheet{${light.join(';')}}`;
      rules.push(`.sheet{${dark.join(';')}}`, `:root:has(#pl-light:checked) ${paper}`, `@media print{:root ${paper}}`);
    }
    return rules.join('');
  }

  /** The bundled fonts a document with this language choice needs. */
  function exportStyleFontIds(style, mode) {
    const ids = ROLES.filter((role) => mode === 'both' || mode === role).map((role) => style?.[role]?.font);
    return [...new Set(ids.filter(exportFontFamily))];
  }

  /** @font-face rules with the font files inline. Every field is pattern-checked before it enters the stylesheet. */
  function fontFaceCss(fonts) {
    let css = '';
    for (const [id, faces] of Object.entries(fonts ?? {})) {
      const family = exportFontFamily(id);
      if (!family || !Array.isArray(faces)) continue;
      for (const face of faces) {
        if (!/^[1-9]00$/.test(face?.weight) || !/^[U+0-9A-F?, -]{1,2000}$/i.test(face.unicodeRange) || !/^[A-Za-z0-9+/]+={0,2}$/.test(face.data)) continue;
        css += `@font-face{font-family:${family};src:url(data:font/woff2;base64,${face.data}) format("woff2");font-weight:${face.weight};unicode-range:${face.unicodeRange}}`;
      }
    }
    return css;
  }

  /**
   * Attaches the stored style to `doc` and, for a file to download, reads the fonts to embed (the service worker
   * serves them). `missing` is true when a chosen font could not be read.
   * @param {{mode:string, style?:object}} doc
   * @param {any} chrome
   * @param {boolean} embed
   */
  async function prepareExportStyle(doc, { storage, runtime }, embed) {
    doc.style = sanitizeExportStyle((await storage.sync.get(EXPORT_STYLE_KEY))?.[EXPORT_STYLE_KEY]);
    const fonts = {};
    let missing = false;
    await Promise.all(
      (embed ? exportStyleFontIds(doc.style, doc.mode) : []).map(async (id) => {
        const reply = await runtime.sendMessage({ type: 'polylingo/font', id }).catch((error) => console.warn('[PolyLingo] font', id, error));
        if (reply?.ok) fonts[id] = reply.faces;
        else missing = true;
      }),
    );
    return { fonts, missing };
  }

  return {
    EXPORT_STYLE_KEY,
    EXPORT_SIZE,
    EXPORT_FONTS,
    EXPORT_BACKGROUNDS,
    exportFontFamily,
    readableColor,
    sanitizeExportStyle,
    customExportStyle,
    exportStyleCss,
    exportStyleFontIds,
    prepareExportStyle,
  };
});
