/**
 * Subtitle display presets — PolyLingo 0.1 (no DOM, unit-tested)
 *
 * One-click looks for people who need more contrast, larger type or calmer letter shapes.
 * A preset only touches the style fields of the two subtitle lines; the language pair, timing,
 * position and shortcuts stay as they are. Every value stays inside the ranges the content script's
 * own sanitizer accepts (font 10–72 px, outline 0–6, line height 1–2.4, letter spacing −1–6).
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

  const BASE_FONT = 'system-ui, "Segoe UI", Roboto, Tahoma, Arial, sans-serif';
  const READABLE_FONT = 'Verdana, "Atkinson Hyperlegible", "Trebuchet MS", Tahoma, sans-serif';

  /** @type {Record<string, {primary:Record<string, unknown>, secondary:Record<string, unknown>}>} */
  const PRESETS = {
    default: {
      primary: { fontFamily: BASE_FONT, fontSize: 22, fontWeight: 600, textColor: '#ffffff', backgroundColor: '#000000', backgroundOpacity: 0.65, textShadow: false, outlineColor: '#000000', outlineWidth: 0, lineHeight: 1.35, letterSpacing: 0 },
      secondary: { fontFamily: BASE_FONT, fontSize: 20, fontWeight: 500, textColor: '#55d6be', backgroundColor: '#000000', backgroundOpacity: 0.65, textShadow: false, outlineColor: '#000000', outlineWidth: 0, lineHeight: 1.35, letterSpacing: 0 },
    },
    highContrast: {
      primary: { fontSize: 24, fontWeight: 700, textColor: '#ffffff', backgroundColor: '#000000', backgroundOpacity: 0.92, outlineColor: '#000000', outlineWidth: 1 },
      secondary: { fontSize: 22, fontWeight: 700, textColor: '#ffe066', backgroundColor: '#000000', backgroundOpacity: 0.92, outlineColor: '#000000', outlineWidth: 1 },
    },
    large: {
      primary: { fontSize: 32, fontWeight: 600, lineHeight: 1.5, letterSpacing: 0.4, backgroundOpacity: 0.8 },
      secondary: { fontSize: 28, fontWeight: 600, lineHeight: 1.5, letterSpacing: 0.4, backgroundOpacity: 0.8 },
    },
    readable: {
      primary: { fontFamily: READABLE_FONT, fontSize: 24, fontWeight: 500, lineHeight: 1.7, letterSpacing: 0.8, textColor: '#fff8e1', backgroundColor: '#101820', backgroundOpacity: 0.82 },
      secondary: { fontFamily: READABLE_FONT, fontSize: 22, fontWeight: 500, lineHeight: 1.7, letterSpacing: 0.8, textColor: '#bff3e8', backgroundColor: '#101820', backgroundOpacity: 0.82 },
    },
  };

  const PRESET_IDS = Object.keys(PRESETS);

  /**
   * @param {Record<string, any>} settings the stored `polylingo.settings` object
   * @param {string} id one of PRESET_IDS
   * @returns {Record<string, any>} a new settings object
   */
  function applyDisplayPreset(settings, id) {
    const preset = PRESETS[id];
    if (!preset) throw new RangeError(`unknown preset: ${id}`);
    const base = typeof settings === 'object' && settings !== null ? settings : {};
    return {
      ...base,
      primary: { ...(base.primary ?? {}), ...preset.primary },
      secondary: { ...(base.secondary ?? {}), ...preset.secondary },
    };
  }

  /** WCAG relative luminance contrast between two #rrggbb colours (1–21). */
  function contrastRatio(foreground, background) {
    const lum = (hex) => {
      const n = parseInt(hex.slice(1), 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
        .map((v) => v / 255)
        .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
        .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
    };
    const [hi, lo] = [lum(foreground), lum(background)].sort((a, b) => b - a);
    return (hi + 0.05) / (lo + 0.05);
  }

  return { DISPLAY_PRESETS: PRESETS, DISPLAY_PRESET_IDS: PRESET_IDS, applyDisplayPreset, contrastRatio };
});
