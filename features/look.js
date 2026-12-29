/** Look — colour themes, theme styles and bundled fonts (PolyLingo 0.5). The first-language colour drives the UI accent. */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.PolyLingoFeatures = Object.assign(root.PolyLingoFeatures || {}, api);
    api.initLookPage();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';
  const LOOK_KEY = 'polylingo.look';
  const SETTINGS_KEY = 'polylingo.settings';
  const COLOR_THEMES = [
    ['#ffffff', 'Classic white', 'أبيض كلاسيكي'], ['#5eead4', 'Teal', 'فيروزي'], ['#7dd3fc', 'Blue', 'أزرق'], ['#c4b5fd', 'Violet', 'بنفسجي'],
    ['#f9a8d4', 'Pink', 'وردي'], ['#fdba74', 'Orange', 'برتقالي'], ['#fcd34d', 'Amber', 'كهرماني'], ['#86efac', 'Green', 'أخضر'],
  ];
  // surfaces are [background, surface, raised surface, border]; `tinted` derives them from the accent hue.
  const STYLES = {
    classic: { en: 'Classic', ar: 'كلاسيكي', r: '14px', c: '10px', line: '.28em' },
    tinted: { en: 'Tinted', ar: 'مغمور باللون', r: '14px', c: '10px', line: '.28em' },
    black: { en: 'Pure black', ar: 'أسود حالك', r: '10px', c: '8px', line: '.28em', panel: '#000000', dark: ['#000000', '#0a0a0a', '#161616', '#303030'], light: ['#ffffff', '#ffffff', '#f0f0f0', '#c8c8c8'] },
    soft: { en: 'Soft rounded', ar: 'ناعم مستدير', r: '22px', c: '18px', line: '.75em', panel: '#1f2235', dark: ['#161826', '#1f2235', '#282c43', '#363c5a'], light: ['#f7f6fb', '#ffffff', '#efedf8', '#d9d5ee'] },
    sharp: { en: 'Sharp flat', ar: 'حاد مسطّح', r: '3px', c: '2px', line: '0' },
  };
  const BASE = { dark: ['#0b1020', '#131a2e', '#1a2340', '#27324f'], light: ['#f4f7fb', '#ffffff', '#eaf0f8', '#cbd5e1'] };
  const FONTS = { cairo: 'Cairo', tajawal: 'Tajawal', 'noto-naskh-arabic': 'Noto Naskh', lexend: 'Lexend', nunito: 'Nunito', 'atkinson-hyperlegible': 'Atkinson', merriweather: 'Merriweather' };
  const fontCss = (id) => (Object.hasOwn(FONTS, id) ? `"PL ${FONTS[id]}", "Segoe UI", Tahoma, sans-serif` : '');
  const fontId = (css) => Object.keys(FONTS).find((id) => String(css).startsWith(`"PL ${FONTS[id]}"`)) ?? '';

  const rgbOf = (hex) => {
    const h = hex.length === 4 ? [...hex.slice(1)].map((c) => c + c).join('') : hex.slice(1);
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  };
  const isHex = (v) => typeof v === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(v);
  function hsl(hex) {
    const [r, g, b] = rgbOf(hex).map((v) => v / 255);
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 2;
    const h = !d ? 0 : max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return { h: h * 60, s: d ? d / (1 - Math.abs(2 * l - 1)) : 0, l, chroma: d };
  }
  function toHex(h, s, l) {
    const f = (n) => {
      const k = (n + h / 30) % 12;
      return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0');
    };
    return `#${f(0)}${f(8)}${f(4)}`;
  }
  function contrast(a, b) {
    const lum = (hex) => rgbOf(hex).map((v) => v / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  }
  const chromatic = (color) => isHex(color) && hsl(color).chroma >= 0.18;

  /** All colour and shape tokens. A white or grey first-language colour keeps the original teal look. */
  function lookTokens(style, color, dark) {
    const s = STYLES[style] ?? STYLES.classic;
    let accent = dark ? '#2dd4bf' : '#0f9f8a', accent2 = dark ? '#6366f1' : '#4f46e5', ink = dark ? '#04211c' : '#ffffff', hue = 172;
    if (chromatic(color)) {
      const c = hsl(color);
      hue = c.h;
      const sat = Math.max(c.s, 0.6);
      let l = dark ? Math.min(0.8, Math.max(0.6, c.l)) : Math.min(0.42, c.l);
      const against = dark ? '#282c43' : '#eaf0f8';
      accent = toHex(hue, sat, l);
      while (contrast(accent, against) < 4.5 && l > 0.05 && l < 0.95) accent = toHex(hue, sat, (l += dark ? 0.02 : -0.02));
      accent2 = toHex((hue + 60) % 360, 0.75, dark ? 0.68 : 0.46);
      ink = contrast('#06121a', accent) >= contrast('#ffffff', accent) ? '#06121a' : '#ffffff';
    }
    let surfaces = s[dark ? 'dark' : 'light'] ?? BASE[dark ? 'dark' : 'light'];
    let panel = s.panel ?? '';
    if (style === 'tinted') {
      surfaces = dark ? [0.07, 0.11, 0.16, 0.26].map((l) => toHex(hue, 0.4, l)) : [toHex(hue, 0.5, 0.96), '#ffffff', toHex(hue, 0.45, 0.92), toHex(hue, 0.3, 0.8)];
      panel = toHex(hue, 0.35, 0.09);
    }
    const [bg, surface, surface2, border] = surfaces;
    return { accent, accent2, ink, hue, bg, surface, surface2, border, panel, r: s.r, c: s.c, line: s.line };
  }

  function sanitizeLook(raw) {
    const r = raw && typeof raw === 'object' ? raw : {};
    return { style: Object.hasOwn(STYLES, r.style) ? r.style : 'classic', uiFont: Object.hasOwn(FONTS, r.uiFont) ? r.uiFont : 'system', holdCopy: r.holdCopy !== false };
  }

  /** Sets the first-language colour. The second language turns white when it would look the same. */
  function applyColorTheme(settings, color) {
    const base = settings && typeof settings === 'object' ? settings : {};
    const next = { ...base, primary: { ...base.primary, textColor: color } };
    const second = base.secondary?.textColor ?? '#55d6be';
    if (chromatic(color) && chromatic(second)) {
      const gap = Math.abs(hsl(color).h - hsl(second).h);
      if (Math.min(gap, 360 - gap) < 30) next.secondary = { ...base.secondary, textColor: '#ffffff' };
    }
    return next;
  }

  /** Calls `apply(look, settings)` now and after every change of either key. */
  function watchLook(apply) {
    const storage = root.chrome?.storage;
    if (!storage?.sync) return;
    const read = () => storage.sync.get([SETTINGS_KEY, LOOK_KEY]).then((v) => apply(sanitizeLook(v[LOOK_KEY]), v[SETTINGS_KEY] ?? {})).catch(() => {});
    storage.onChanged?.addListener((changes, area) => {
      if (area === 'sync' && (changes[SETTINGS_KEY] || changes[LOOK_KEY])) read();
    });
    read();
  }

  // ---- on-video interface (content script): variables on the player element, always the dark variant --------------
  let overlay = null, look = sanitizeLook(), watching = false;
  function paintOverlay() {
    const { el, color } = overlay;
    const t = lookTokens(look.style, color, true);
    const vars = {
      accent: t.accent, rgb: rgbOf(t.accent).join(' '), ink: t.ink, soft: toHex(t.hue, 0.8, 0.77), pale: toHex(t.hue, 0.85, 0.85), 'r-line': t.line, panel: t.panel,
    };
    for (const [key, value] of Object.entries(vars)) {
      // The classic teal keeps the stylesheet fallbacks, so the default look is exactly what it was.
      const keep = value && (chromatic(color) || key === 'r-line' || key === 'panel');
      if (keep) el.style.setProperty(`--pl-${key}`, value);
      else el.style.removeProperty(`--pl-${key}`);
    }
  }
  function themeOverlay(el, color) {
    overlay = { el, color };
    paintOverlay();
    if (watching) return;
    watching = true;
    watchLook((next) => {
      look = next;
      paintOverlay();
    });
  }
  const holdCopyOn = () => look.holdCopy;

  const loaded = new Set();
  /** Loads a bundled font into a web page: the service worker reads the files, so nothing is exposed to the page. */
  function ensureFont(css, doc) {
    const id = fontId(css);
    if (!id || loaded.has(id) || !root.FontFace || !doc.fonts) return;
    loaded.add(id);
    root.chrome.runtime.sendMessage({ type: 'polylingo/font', id }, (reply) => {
      if (root.chrome.runtime.lastError || !reply?.ok) return loaded.delete(id);
      for (const face of reply.faces) {
        const bytes = Uint8Array.from(atob(face.data), (c) => c.charCodeAt(0));
        const font = new root.FontFace(`PL ${FONTS[id]}`, bytes, { weight: face.weight, unicodeRange: face.unicodeRange });
        font.load().then(() => doc.fonts.add(font)).catch(() => loaded.delete(id));
      }
    });
  }

  // ---- extension pages ------------------------------------------------------------------------------------------
  function themePage(doc, prefs, settings) {
    const light = root.matchMedia?.('(prefers-color-scheme: light)').matches === true;
    const dark = settings.theme === 'dark' || (settings.theme !== 'light' && !(settings.theme === 'system' && light));
    const t = lookTokens(prefs.style, settings.primary?.textColor, dark);
    const el = doc.documentElement;
    const vars = { bg: t.bg, surface: t.surface, 'surface-2': t.surface2, border: t.border, accent: t.accent, 'accent-2': t.accent2, 'accent-ink': t.ink, focus: t.accent, radius: t.r, 'r-ctl': t.c, 'ui-font': fontCss(prefs.uiFont) };
    for (const [key, value] of Object.entries(vars)) {
      if (value) el.style.setProperty(`--${key}`, value);
      else el.style.removeProperty(`--${key}`);
    }
    el.dataset.look = prefs.style;
    el.toggleAttribute('data-ui-font', prefs.uiFont !== 'system');
  }

  function initLookPage() {
    const doc = root.document;
    if (!doc || !/^(chrome|moz)-extension:$/.test(root.location?.protocol ?? '')) return;
    let last = null;
    watchLook((prefs, settings) => themePage(doc, prefs, (last = [prefs, settings])[1]));
    root.matchMedia?.('(prefers-color-scheme: light)').addEventListener('change', () => last && themePage(doc, ...last));
  }

  // ---- settings controls (options page: everything; popup: colour swatches only) --------------------------------
  const PANEL_CSS = '.lk{display:grid;gap:14px;padding:12px 0;border-bottom:1px solid var(--border)}.lk h3{margin:0 0 6px;font-size:14px}.lk p{margin:4px 0 0;font-size:12.5px;color:var(--muted)}.lk-row{display:flex;flex-wrap:wrap;gap:8px}.lk button{font:inherit;cursor:pointer;color:var(--text);background:var(--surface-2);border:1px solid var(--border);border-radius:var(--r-ctl,10px);padding:7px 12px}.lk .lk-dot{width:30px;height:30px;padding:0;border-radius:50%;border:2px solid var(--border)}.lk button[aria-pressed=true]{border-color:var(--accent);box-shadow:0 0 0 2px var(--accent)}.lk button:focus-visible,.lk select:focus-visible,.lk input:focus-visible{outline:2px solid var(--accent);outline-offset:3px}.lk select{max-width:260px}.lk input{accent-color:var(--accent)}.lk label{display:flex;gap:8px;align-items:center;cursor:pointer}';

  function mountLook(host, { compact = false } = {}) {
    if (!host || host.dataset.lk) return;
    host.dataset.lk = '1';
    const doc = host.ownerDocument, sync = root.chrome.storage.sync;
    const el = (tag, props, ...kids) => {
      const node = Object.assign(doc.createElement(tag), props);
      node.append(...kids);
      return node;
    };
    const section = (title, ...kids) => el('div', {}, el('h3', { textContent: title }), ...kids);
    const saveLook = async (patch) => sync.set({ [LOOK_KEY]: sanitizeLook({ ...(await sync.get(LOOK_KEY))[LOOK_KEY], ...patch }) });
    watchLook((prefs, settings) => {
      const ui = settings.uiLanguage === 'ar' || settings.uiLanguage === 'en' ? settings.uiLanguage : /^ar/i.test(root.navigator.language) ? 'ar' : 'en';
      const tr = (en, ar) => (ui === 'ar' ? ar : en);
      const color = (settings.primary?.textColor ?? '#ffffff').toLowerCase();
      const dots = el('div', { className: 'lk-row' }, ...COLOR_THEMES.map(([hex, en, ar]) => {
        const b = el('button', { type: 'button', className: 'lk-dot', title: tr(en, ar), onclick: async () => sync.set({ [SETTINGS_KEY]: applyColorTheme((await sync.get(SETTINGS_KEY))[SETTINGS_KEY], hex) }) });
        b.style.background = hex;
        b.setAttribute('aria-label', tr(en, ar));
        b.setAttribute('aria-pressed', String(color === hex));
        return b;
      }));
      const parts = [section(tr('First-language theme', 'سمة اللغة الأولى'), dots)];
      if (!compact) {
        parts[0].append(el('p', { textContent: tr('Colours the first subtitle line and the whole extension. White keeps the classic teal.', 'تلوّن سطر اللغة الأولى والإضافة كلها. الأبيض يُبقي الفيروزي الأصلي.') }));
        const styles = el('div', { className: 'lk-row' }, ...Object.entries(STYLES).map(([id, s]) => {
          const b = el('button', { type: 'button', textContent: s[ui], onclick: () => saveLook({ style: id }) });
          b.setAttribute('aria-pressed', String(prefs.style === id));
          return b;
        }));
        const select = el('select', { onchange: (e) => saveLook({ uiFont: e.target.value }) },
          el('option', { value: 'system', textContent: tr('System font', 'خط النظام') }),
          ...Object.entries(FONTS).map(([id, name]) => el('option', { value: id, textContent: name })));
        select.value = prefs.uiFont;
        select.setAttribute('aria-label', tr('Interface font', 'خط الواجهة'));
        const box = el('input', { type: 'checkbox', checked: prefs.holdCopy, onchange: (e) => saveLook({ holdCopy: e.target.checked }) });
        parts.push(
          section(tr('Theme style', 'شكل السمة'), styles),
          section(tr('Interface font', 'خط الواجهة'), select, el('p', { textContent: tr('For the popup and extension pages. Subtitle fonts are set per language below.', 'للقائمة المنبثقة وصفحات الإضافة. خط الترجمة يُختار لكل لغة بالأسفل.') })),
          section(tr('Copy by holding', 'النسخ بالضغط المطوّل'), el('label', {}, box, tr('Hold the mouse on a word or sentence to copy it', 'اضغط مطوّلاً على كلمة أو جملة لنسخها')),
            el('p', { textContent: tr('Release after half a second: the word. Keep holding about a second: the sentence.', 'أفلت بعد نصف ثانية: تُنسخ الكلمة. استمر نحو ثانية: تُنسخ الجملة.') })));
      }
      host.replaceChildren(el('style', { textContent: PANEL_CSS }), el('div', { className: 'lk', dir: ui === 'ar' ? 'rtl' : 'ltr' }, ...parts));
    });
  }

  return { LOOK_KEY, COLOR_THEMES, THEME_STYLES: STYLES, LOOK_FONTS: FONTS, fontCss, fontId, lookTokens, sanitizeLook, applyColorTheme, lookContrast: contrast, themeOverlay, holdCopyOn, ensureFont, initLookPage, mountLook };
});
