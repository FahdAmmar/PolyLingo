/**
 * Export section of the settings page: font, size and colour of each language, with a live preview.
 *
 * The settings UI is a prebuilt bundle, so this is mounted into one element of it (like `mountLook`).
 * The DOM is built once and then only updated, so focus stays on the control being used.
 * Values are previewed at once and written to sync storage shortly after the last committed change, which keeps
 * a held arrow key inside the sync write quota. A read that started before a newer edit is ignored.
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PolyLingoFeatures = Object.assign(root.PolyLingoFeatures || {}, api);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';

  const SETTINGS_KEY = 'polylingo.settings';
  const ROLES = ['primary', 'secondary'];
  const SWATCHES = [
    ['#2dd4bf', 'Teal', 'فيروزي'], ['#60a5fa', 'Blue', 'أزرق'], ['#a78bfa', 'Violet', 'بنفسجي'], ['#f472b6', 'Pink', 'وردي'],
    ['#fb923c', 'Orange', 'برتقالي'], ['#facc15', 'Amber', 'كهرماني'], ['#4ade80', 'Green', 'أخضر'],
  ];
  const FONT_NAMES = {
    cairo: 'Cairo', tajawal: 'Tajawal', 'noto-naskh-arabic': 'Noto Naskh', lexend: 'Lexend', nunito: 'Nunito',
    'atkinson-hyperlegible': 'Atkinson', merriweather: 'Merriweather', 'system-sans': 'System sans-serif',
    georgia: 'Georgia', times: 'Times New Roman', arial: 'Arial', tahoma: 'Tahoma',
  };
  /** Bundled fonts that also carry Arabic letters (all of them carry Latin). */
  const ARABIC_FONTS = ['cairo', 'tajawal', 'noto-naskh-arabic'];
  // The stylesheet's own look (export-doc.js): what '' and 0 stand for.
  const ORIGINAL = {
    colors: {
      dark: { primary: '#f3f5fb', secondary: '#5fdcc6' },
      light: { primary: '#141a2a', secondary: '#0b6b62' },
    },
    size: { primary: 18, secondary: 17, rtl: 19 },
    stack: {
      primary: 'Georgia,"Iowan Old Style","Noto Serif","Segoe UI","Noto Naskh Arabic",Tahoma,serif',
      secondary: '"Segoe UI",system-ui,"Noto Sans",Tahoma,Arial,sans-serif',
      rtl: '"Segoe UI","Noto Naskh Arabic","Noto Sans Arabic",Tahoma,Arial,sans-serif',
    },
  };
  const SAMPLES = {
    ar: 'الطقس جميل اليوم.', de: 'Das Wetter ist heute schön.', en: 'The weather is lovely today.', es: 'Hoy hace muy buen tiempo.',
    fa: 'امروز هوا خیلی خوب است.', fr: 'Il fait très beau aujourd’hui.', it: 'Oggi il tempo è bellissimo.', ja: '今日はいい天気ですね。',
    ko: '오늘은 날씨가 정말 좋아요.', nl: 'Het is vandaag mooi weer.', pt: 'O tempo está ótimo hoje.', ru: 'Сегодня прекрасная погода.',
    tr: 'Bugün hava çok güzel.', zh: '今天天气很好。',
  };
  const TEXT = {
    en: {
      title: 'Text style for each language',
      hint: 'Used by HTML and PDF exports. SRT files carry no styling.',
      preview: 'Preview', dark: 'Dark screen', light: 'Light and paper',
      first: 'First language', second: 'Second language',
      font: 'Font', size: 'Size', color: 'Colour', custom: 'Custom colour',
      original: 'Original', reset: 'Restore original style',
      bundled: 'Included with PolyLingo, saved inside the file', device: 'Installed on the reader’s device',
      noLetters: '{font} has no letters for {language}, so the device’s own font is used.',
      adjusted: 'Some colours are shaded on this background so the text stays readable.',
      saveFailed: 'The style could not be saved. Try again.',
      loadFailed: 'The saved style could not be read. Reload this page.',
    },
    ar: {
      title: 'شكل النص لكل لغة',
      hint: 'يُطبَّق على التصدير إلى HTML و PDF. ملفات SRT لا تحمل تنسيقًا.',
      preview: 'معاينة', dark: 'شاشة داكنة', light: 'فاتح وللطباعة',
      first: 'اللغة الأولى', second: 'اللغة الثانية',
      font: 'نوع الخط', size: 'حجم الخط', color: 'لون الخط', custom: 'لون مخصص',
      original: 'الأصلي', reset: 'استعادة الشكل الأصلي',
      bundled: 'مرفقة مع PolyLingo وتُحفظ داخل الملف', device: 'مثبّتة على جهاز القارئ',
      noLetters: 'الخط {font} لا يحوي حروف {language}، لذلك يُستخدم خط الجهاز.',
      adjusted: 'عُدّلت درجة بعض الألوان على هذه الخلفية ليبقى النص مقروءًا.',
      saveFailed: 'تعذّر حفظ الشكل. حاول مرة أخرى.',
      loadFailed: 'تعذّرت قراءة الشكل المحفوظ. أعد تحميل الصفحة.',
    },
  };

  const CSS = `
.xs{display:grid;gap:12px;padding:6px 0 14px;border-top:1px solid var(--border);margin-top:12px}
.xs .subhead{margin:10px 0 0}.xs .hint{margin:0}
.xs-bar{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between}
.xs-page{display:grid;grid-template-columns:auto minmax(0,1fr);gap:6px 16px;align-items:start;padding:16px;border-radius:12px;border:1px solid var(--border);min-height:118px}
.xs-time{direction:ltr;font-size:13px;font-weight:600;font-variant-numeric:tabular-nums;padding-top:4px}
.xs-lines{display:grid;gap:8px;min-width:0}
.xs-line{margin:0;width:fit-content;max-width:100%;padding-inline-start:12px;border-inline-start:3px solid;line-height:1.7;overflow-wrap:anywhere}
.xs-line[dir=ltr]{margin-right:auto}.xs-line[dir=rtl]{margin-left:auto;line-height:1.95}
.xs-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px}
.xs-card{display:grid;gap:12px;align-content:start;min-width:0;margin:0;padding:12px 14px 14px;border:1px solid var(--border);border-radius:12px;background:var(--surface-2)}
.xs-card legend{float:inline-start;width:100%;padding:0;font-weight:700}
.xs-card legend span{font-weight:400;color:var(--muted);font-size:12.5px;margin-inline-start:8px}
.xs-row{display:grid;gap:5px;clear:both}.xs-row>span:first-child,.xs-row>label{font-size:12.5px;color:var(--muted)}
.xs-dots{display:flex;flex-wrap:wrap;gap:7px;align-items:center}
.xs-dot{width:28px;height:28px;padding:0;border-radius:50%;border:2px solid var(--border);cursor:pointer}
.xs-dot[data-original]{background:linear-gradient(135deg,#f3f5fb 50%,#141a2a 50%)}
.xs-dot[aria-pressed=true]{border-color:var(--text);box-shadow:0 0 0 2px var(--accent)}
.xs-dot:focus-visible{outline:2px solid var(--accent);outline-offset:3px}
.xs-card .color{justify-content:flex-start}.xs-card .color input{width:38px;height:28px}
.xs-card .btn{justify-self:start}.xs-card .btn:disabled{cursor:default;opacity:.45}
.xs-warn{margin:0;font-size:12.5px;color:var(--warn)}.xs-error{margin:0;font-size:13px;color:var(--danger)}
.xs [hidden]{display:none}`;

  const SAVE_DELAY_MS = 250;
  let reload = null;
  let flush = null;
  let listening = false;

  function sampleFor(code) {
    const base = String(code).split('-')[0].toLowerCase();
    if (Object.hasOwn(SAMPLES, base)) return SAMPLES[base];
    try {
      return new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? code;
    } catch {
      return code;
    }
  }

  /** True when a bundled font has letters for the language (they cover Latin, and three of them Arabic). */
  function fontCovers(id, code) {
    if (!root.PolyLingoFeatures.exportFontFamily(id)) return true;
    try {
      const script = new Intl.Locale(code).maximize().script;
      return script === 'Latn' || (ARABIC_FONTS.includes(id) && script === 'Arab');
    } catch {
      return true;
    }
  }

  function mountExportStyle(host) {
    const PL = root.PolyLingoFeatures;
    const storage = root.chrome?.storage;
    if (!host || host.dataset.xs || !storage?.sync) return;
    host.dataset.xs = '1';
    flush?.();
    const doc = host.ownerDocument;
    const el = (tag, props = {}, ...kids) => {
      const node = Object.assign(doc.createElement(tag), props);
      node.append(...kids);
      return node;
    };

    let settings = {};
    let style = PL.sanitizeExportStyle();
    let theme = 'dark';
    let loaded = false;
    let failure = '';
    let edits = 0;
    let timer = 0;
    let writing = 0;
    let text = TEXT.en;
    let ui = 'en';

    async function save() {
      clearTimeout(timer);
      timer = 0;
      writing += 1;
      try {
        await storage.sync.set({ [PL.EXPORT_STYLE_KEY]: style });
        failure = '';
      } catch (cause) {
        console.error('[PolyLingo] could not save the export style', cause);
        failure = 'saveFailed';
      } finally {
        writing -= 1;
      }
      paint();
    }

    function update(role, patch, commit = true) {
      style = PL.sanitizeExportStyle({ ...style, [role]: { ...style[role], ...patch } });
      edits += 1;
      paint();
      if (!commit) return;
      clearTimeout(timer);
      timer = root.setTimeout(save, SAVE_DELAY_MS);
    }

    // ---- preview ----
    const themeInputs = ['dark', 'light'].map((value) => {
      const input = el('input', { type: 'radio', name: 'xs-theme', value, onchange: () => { theme = value; paint(); } });
      const caption = el('span');
      return { value, input, caption, label: el('label', { className: 'seg' }, input, caption) };
    });
    const segmented = el('div', { className: 'segmented' }, ...themeInputs.map((t) => t.label));
    segmented.setAttribute('role', 'radiogroup');
    const lines = Object.fromEntries(ROLES.map((role) => [role, el('p', { className: 'xs-line' })]));
    const time = el('span', { className: 'xs-time', textContent: '0:12' });
    const page = el('div', { className: 'xs-page' }, time, el('div', { className: 'xs-lines' }, lines.primary, lines.secondary));
    page.dataset.testid = 'export-preview';
    const note = el('p', { className: 'hint' });

    // ---- one card per language ----
    const cards = Object.fromEntries(ROLES.map((role) => {
      const id = `xs-${role}`;
      const name = el('strong');
      const order = el('span');
      const fontLabel = el('label', { htmlFor: `${id}-font` });
      const original = el('option', { value: '' });
      const groups = [true, false].map((isBundled) => el('optgroup', {}, ...Object.keys(PL.EXPORT_FONTS)
        .filter((value) => Boolean(PL.exportFontFamily(value)) === isBundled)
        .map((value) => el('option', { value, textContent: FONT_NAMES[value] }))));
      const select = el('select', { id: `${id}-font`, onchange: (e) => update(role, { font: e.target.value }) }, original, ...groups);
      select.dataset.testid = `${id}-font`;
      const warn = el('p', { className: 'xs-warn' });

      const sizeLabel = el('label', { htmlFor: `${id}-size` });
      const size = el('input', {
        type: 'range', id: `${id}-size`, min: String(PL.EXPORT_SIZE.min), max: String(PL.EXPORT_SIZE.max), step: '1',
        oninput: (e) => update(role, { size: Number(e.target.value) }, false),
        onchange: (e) => update(role, { size: Number(e.target.value) }),
      });
      size.dataset.testid = `${id}-size`;
      // 'auto' keeps "22 px" in that order inside the Arabic interface.
      const output = el('output', { htmlFor: `${id}-size`, dir: 'auto' });

      const colorLabel = el('span', { id: `${id}-color-label` });
      const dots = [['', '', ''], ...SWATCHES].map(([hex, en, ar]) => {
        const dot = el('button', { type: 'button', className: 'xs-dot', onclick: () => update(role, { color: hex }) });
        if (hex) dot.style.background = hex;
        else dot.dataset.original = '';
        return { hex, en, ar, dot };
      });
      const picker = el('input', {
        type: 'color',
        oninput: (e) => update(role, { color: e.target.value }, false),
        onchange: (e) => update(role, { color: e.target.value }),
      });
      picker.dataset.testid = `${id}-color`;
      const swatches = el('div', { className: 'xs-dots color' }, ...dots.map((d) => d.dot), picker);
      swatches.setAttribute('role', 'group');
      swatches.setAttribute('aria-labelledby', `${id}-color-label`);

      const reset = el('button', { type: 'button', className: 'btn ghost', onclick: () => update(role, { font: '', size: 0, color: '' }) });
      reset.dataset.testid = `${id}-reset`;

      const card = el('fieldset', { className: 'xs-card' },
        el('legend', {}, name, order),
        el('div', { className: 'xs-row' }, fontLabel, select, warn),
        el('div', { className: 'xs-row' }, sizeLabel, el('div', { className: 'range' }, size, output)),
        el('div', { className: 'xs-row' }, colorLabel, swatches),
        reset);
      return [role, { card, name, order, fontLabel, original, groups, select, warn, sizeLabel, size, output, colorLabel, dots, picker, reset }];
    }));

    const title = el('h3', { className: 'subhead' });
    const hint = el('p', { className: 'hint' });
    const previewTitle = el('strong');
    const error = el('p', { className: 'xs-error', hidden: true });
    error.setAttribute('role', 'alert');
    const wrap = el('div', { className: 'xs' }, title, hint,
      el('div', { className: 'xs-bar' }, previewTitle, segmented), page, note,
      el('div', { className: 'xs-cards' }, cards.primary.card, cards.secondary.card), error);
    host.replaceChildren(el('style', { textContent: CSS }), wrap);

    function paint() {
      ui = settings.uiLanguage === 'ar' || settings.uiLanguage === 'en' ? settings.uiLanguage : /^ar/i.test(root.navigator.language) ? 'ar' : 'en';
      text = TEXT[ui];
      wrap.dir = ui === 'ar' ? 'rtl' : 'ltr';
      page.dir = wrap.dir; // the exported sheet follows the interface language
      title.textContent = text.title;
      hint.textContent = text.hint;
      previewTitle.textContent = text.preview;
      error.textContent = failure ? text[failure] : '';
      error.hidden = !failure;
      for (const t of themeInputs) {
        t.caption.textContent = text[t.value];
        t.input.checked = theme === t.value;
        t.label.dataset.checked = String(theme === t.value);
      }

      const colors = ORIGINAL.colors[theme];
      const background = PL.EXPORT_BACKGROUNDS[theme];
      const paper = theme === 'light';
      page.style.background = paper ? '#ffffff' : background;
      time.style.color = paper ? '#5a6479' : '#93a0bd';
      let adjusted = false;

      for (const role of ROLES) {
        const code = settings[`${role}Language`] ?? (role === 'primary' ? 'en' : 'de');
        const language = PL.languageName(code, ui);
        const { font, size, color } = style[role];
        const rtl = PL.isRtlLanguage(code);
        const originalSize = rtl ? ORIGINAL.size.rtl : ORIGINAL.size[role];
        const shown = color ? PL.readableColor(color, background) : colors[role];
        if (color && shown !== color) adjusted = true;

        const line = lines[role];
        line.textContent = sampleFor(code);
        line.lang = code;
        line.dir = rtl ? 'rtl' : 'ltr';
        line.style.fontFamily = font ? PL.EXPORT_FONTS[font] : ORIGINAL.stack[rtl ? 'rtl' : role];
        line.style.fontSize = `${(size || originalSize) / 16}rem`;
        line.style.color = shown;
        line.style.borderColor = role === 'primary' && !color ? (paper ? '#64748b' : '#8ea0c9') : shown;

        const card = cards[role];
        card.card.disabled = !loaded;
        card.name.textContent = language;
        card.order.textContent = role === 'primary' ? text.first : text.second;
        card.fontLabel.textContent = text.font;
        card.original.textContent = text.original;
        card.groups[0].label = text.bundled;
        card.groups[1].label = text.device;
        card.select.value = font;
        card.warn.hidden = !font || fontCovers(font, code);
        card.warn.textContent = card.warn.hidden ? '' : text.noLetters.replace('{font}', FONT_NAMES[font]).replace('{language}', language);
        card.sizeLabel.textContent = text.size;
        card.size.value = String(size || originalSize);
        card.output.textContent = size ? `${size} px` : text.original;
        card.colorLabel.textContent = text.color;
        for (const d of card.dots) {
          const label = d.hex ? (ui === 'ar' ? d.ar : d.en) : text.original;
          d.dot.title = label;
          d.dot.setAttribute('aria-label', label);
          d.dot.setAttribute('aria-pressed', String(color === d.hex));
        }
        card.picker.title = text.custom;
        card.picker.setAttribute('aria-label', text.custom);
        // The picker needs a value even when nothing is chosen.
        card.picker.value = color || colors[role];
        card.reset.textContent = text.reset;
        card.reset.disabled = !font && !size && !color;
      }
      note.textContent = adjusted ? text.adjusted : '';
      note.hidden = !adjusted;
    }

    async function read() {
      const seen = edits;
      try {
        const stored = await storage.sync.get([SETTINGS_KEY, PL.EXPORT_STYLE_KEY]);
        settings = stored[SETTINGS_KEY] ?? {};
        // An edit made here and not yet stored wins over what was just read.
        if (seen === edits && !timer && !writing) style = PL.sanitizeExportStyle(stored[PL.EXPORT_STYLE_KEY]);
        loaded = true;
        if (failure === 'loadFailed') failure = '';
      } catch (cause) {
        console.error('[PolyLingo] could not read the export style', cause);
        failure = 'loadFailed';
      }
      paint();
    }

    // One set of page listeners; they always act on the panel mounted last.
    reload = read;
    flush = () => { if (timer) void save(); };
    if (!listening) {
      listening = true;
      // Leaving the page within the delay must not lose the last change.
      root.addEventListener('pagehide', () => flush());
      storage.onChanged.addListener((changes, area) => {
        if (area === 'sync' && (changes[SETTINGS_KEY] || changes[PL.EXPORT_STYLE_KEY])) void reload();
      });
    }
    paint();
    void read();
  }

  return { mountExportStyle, EXPORT_ORIGINAL: ORIGINAL, EXPORT_FONT_NAMES: FONT_NAMES };
});
