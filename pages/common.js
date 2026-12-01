/**
 * Shared helpers for the extension pages (hub, local player, welcome) — PolyLingo 0.1.
 * Everything is built with DOM APIs and textContent; no innerHTML anywhere, so saved words and
 * subtitle files can never inject markup into these pages.
 */
(function (root) {
  'use strict';

  const SETTINGS_KEY = 'polylingo.settings';
  const LANGS = [
    ['en', 'English', 'English'], ['de', 'German', 'Deutsch'], ['ar', 'Arabic', 'العربية'], ['es', 'Spanish', 'Español'],
    ['fr', 'French', 'Français'], ['it', 'Italian', 'Italiano'], ['pt', 'Portuguese', 'Português'], ['ru', 'Russian', 'Русский'],
    ['tr', 'Turkish', 'Türkçe'], ['nl', 'Dutch', 'Nederlands'], ['pl', 'Polish', 'Polski'], ['sv', 'Swedish', 'Svenska'],
    ['ja', 'Japanese', '日本語'], ['ko', 'Korean', '한국어'], ['zh-Hans', 'Chinese (Simplified)', '简体中文'], ['zh-Hant', 'Chinese (Traditional)', '繁體中文'],
    ['hi', 'Hindi', 'हिन्दी'], ['fa', 'Persian', 'فارسی'], ['ur', 'Urdu', 'اردو'], ['he', 'Hebrew', 'עברית'],
  ].map(([code, english, native]) => ({ code, english, native }));
  const RTL = new Set(['ar', 'fa', 'ur', 'he', 'iw', 'ps', 'sd', 'yi', 'dv', 'ug']);

  const baseLang = (code) => String(code).toLowerCase().split(/[-_]/)[0];
  const isRtl = (code) => RTL.has(baseLang(code));

  /** DOM builder: h('button', {class:'btn', onclick, dataset:{a:1}}, 'text', node) */
  function h(tag, props, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props ?? {})) {
      if (value === undefined || value === null || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key === 'dataset') Object.assign(node.dataset, value);
      else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
      else if (value === true) node.setAttribute(key, '');
      else node.setAttribute(key, String(value));
    }
    for (const child of children.flat()) {
      if (child === undefined || child === null || child === false) continue;
      node.append(child instanceof Node ? child : String(child));
    }
    return node;
  }

  /** Language name in the interface language (the native name when the UI is Arabic). */
  function langName(code, ui) {
    const item = LANGS.find((l) => l.code.toLowerCase() === String(code).toLowerCase()) ?? LANGS.find((l) => l.code === baseLang(code));
    return item ? (ui === 'ar' ? item.native : item.english) : String(code);
  }

  function langSelect(value, ui, { onChange, id, includeAll } = {}) {
    const select = h('select', { id, onchange: (e) => onChange?.(e.currentTarget.value) });
    if (includeAll) select.append(h('option', { value: 'all', text: includeAll }));
    if (value && value !== 'all' && !LANGS.some((l) => l.code === value)) select.append(h('option', { value, text: value }));
    for (const l of LANGS) select.append(h('option', { value: l.code, text: ui === 'ar' ? `${l.native}` : `${l.english} · ${l.native}` }));
    select.value = value;
    return select;
  }

  function download(filename, text, type) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const link = h('a', { href: url, download: filename });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  function toaster() {
    const node = h('div', { class: 'toast', role: 'status', hidden: true });
    document.body.append(node);
    let timer = 0;
    return (message) => {
      node.textContent = message;
      node.hidden = false;
      clearTimeout(timer);
      timer = setTimeout(() => { node.hidden = true; }, 2600);
    };
  }

  /**
   * Reads the stored interface language and theme and applies lang/dir/theme to the page.
   * @returns {Promise<{ui:'en'|'ar', dir:'ltr'|'rtl', t:(key:string, vars?:Record<string, string|number>)=>string, settings:any, toast:(m:string)=>void}>}
   */
  async function init() {
    let settings = null;
    try {
      settings = (await chrome.storage.sync.get(SETTINGS_KEY))[SETTINGS_KEY] ?? null;
    } catch {
      settings = null;
    }
    const pref = settings?.uiLanguage;
    const ui = pref === 'en' || pref === 'ar' ? pref : navigator.language.toLowerCase().startsWith('ar') ? 'ar' : 'en';
    const dir = ui === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.lang = ui;
    document.documentElement.dir = dir;
    document.documentElement.dataset.theme = ['dark', 'light', 'system'].includes(settings?.theme) ? settings.theme : 'dark';
    const table = root.PLMessages?.[ui] ?? {};
    const fallback = root.PLMessages?.en ?? {};
    const t = (key, vars = {}) => (table[key] ?? fallback[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? ''));
    document.title = `PolyLingo — ${t(document.documentElement.dataset.title ?? 'app.name')}`;
    return { ui, dir, t, settings, toast: toaster() };
  }

  root.PLPage = { SETTINGS_KEY, LANGS, baseLang, isRtl, h, langName, langSelect, download, init };
})(globalThis);
