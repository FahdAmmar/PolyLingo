/**
 * Export controls — PolyLingo 0.8
 *
 * The on-video widget that exports the subtitles:   [download icon]
 * Clicking it opens a small panel:
 *   Languages   (o) both   ( ) first language only   ( ) second language only
 *   [x] Include timestamps        (study sheet only: SRT cues always carry their own times)
 *   [Download HTML]  [Save as PDF]
 *   [Download SRT]                (a subtitle file for video players; follows the language choice)
 *
 * Built with DOM APIs only (no innerHTML): YouTube enforces Trusted Types, and it also leaves no
 * injection surface. Keys typed inside the panel never reach YouTube's hotkeys (arrows seek,
 * k = play, f = fullscreen), and single-key PolyLingo shortcuts pause while focus is in the panel.
 *
 * This module only collects the choice; building and delivering the document is done by the
 * controller (content.js) through `onAction`.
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

  const features = nodeRequire
    ? { ...nodeRequire('./export-doc.js'), ...nodeRequire('./range-loop-controls.js') }
    : globalThis.PolyLingoFeatures;
  const { createIcon, createNode, stopKeys, languageName } = features;

  const ICON = [
    ['path', { d: 'M12 3.5v10.5' }],
    ['path', { d: 'M7.5 10l4.5 4.5 4.5-4.5' }],
    ['path', { d: 'M5 19.5h14' }],
  ];

  const MESSAGES = {
    en: {
      group: 'Export subtitles',
      title: 'Export subtitles',
      languages: 'Languages',
      both: 'Both languages',
      only: '{name} only',
      times: 'Include timestamps',
      html: 'Download HTML',
      pdf: 'Save as PDF',
      pdfHint: 'PDF opens a preview and the print dialog. Choose “Save as PDF” as the printer.',
      srt: 'Download SRT',
      srtHintBoth: 'SRT is for video players: first language on top, translation below. The timestamps option does not apply.',
      srtHintOne: 'SRT is for video players. The timestamps option does not apply.',
      busy: 'Preparing…',
      text: {
        htmlSaved: 'Subtitles saved as HTML',
        noFont: 'Saved without the chosen font',
        srtSaved: 'Subtitles saved as SRT',
        pdfOpened: 'PDF preview opened — choose “Save as PDF”',
        notReady: 'The subtitles are not loaded yet',
        notLoaded: 'Load subtitles first: nothing to export',
        empty: 'There is nothing to export',
        failed: 'Export failed. Try again.',
        tooLarge: 'Too long for PDF. Use HTML instead.',
        tooLong: 'This video has too many lines to export',
        invalid: 'Choose a language and a format',
        unavailable: 'The video is not ready yet',
      },
    },
    ar: {
      group: 'تصدير الترجمة',
      title: 'تصدير الترجمة',
      languages: 'اللغات',
      both: 'اللغتان معاً',
      only: '{name} فقط',
      times: 'إضافة الأوقات',
      html: 'تنزيل HTML',
      pdf: 'حفظ كـ PDF',
      pdfHint: 'يفتح PDF معاينة ونافذة الطباعة. اختر «حفظ كـ PDF» كطابعة.',
      srt: 'تنزيل SRT',
      srtHintBoth: 'SRT لمشغّلات الفيديو: اللغة الأولى فوق وترجمتها تحتها. خيار الأوقات لا ينطبق عليه.',
      srtHintOne: 'SRT لمشغّلات الفيديو. خيار الأوقات لا ينطبق عليه.',
      busy: 'جارٍ التجهيز…',
      text: {
        htmlSaved: 'تم حفظ الترجمة بصيغة HTML',
        noFont: 'حُفظ دون الخط المختار',
        srtSaved: 'تم حفظ الترجمة بصيغة SRT',
        pdfOpened: 'فُتحت معاينة PDF — اختر «حفظ كـ PDF»',
        notReady: 'الترجمة لم تُحمَّل بعد',
        notLoaded: 'لا توجد ترجمة محمّلة للتصدير',
        empty: 'لا يوجد ما يُصدَّر',
        failed: 'فشل التصدير. حاول مرة أخرى.',
        tooLarge: 'الفيديو طويل جداً لـ PDF. استخدم HTML.',
        tooLong: 'عدد أسطر الفيديو أكبر من أن يُصدَّر',
        invalid: 'اختر اللغة والصيغة',
        unavailable: 'الفيديو غير جاهز بعد',
      },
    },
  };

  const CSS = `
.ex { position: relative; display: inline-flex; align-items: center; }
.ex-btn {
  min-width: 34px; height: 34px; padding: 0 .35rem; display: inline-flex; gap: .3rem; align-items: center; justify-content: center;
  box-sizing: border-box; border-radius: .6rem; border: 1px solid rgba(255,255,255,.22); cursor: pointer; color: #fff;
  background: rgba(18,21,32,.92); font: 700 13px system-ui, "Segoe UI", Tahoma, sans-serif;
  transition: background 120ms ease, border-color 120ms ease, transform 120ms ease;
}
.ex-btn:hover:not(:disabled) { background: rgb(var(--pl-rgb,45 212 191) / .22); border-color: rgb(var(--pl-rgb,45 212 191) / .6); }
.ex-btn:active:not(:disabled) { transform: scale(.95); }
.ex-btn:focus-visible, .ex-opt input:focus-visible { outline: 2px solid var(--pl-accent,#2dd4bf); outline-offset: 2px; }
.ex-btn:disabled { opacity: .45; cursor: default; }
.ex-btn[aria-expanded="true"] { background: rgb(var(--pl-rgb,45 212 191) / .34); border-color: var(--pl-accent,#2dd4bf); color: var(--pl-pale,#99f6e4); }
.ex-btn svg { width: 18px; height: 18px; flex: none; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.ex-pop {
  position: absolute; top: calc(100% + .45rem); inset-inline-end: 0; z-index: 60; box-sizing: border-box; width: 18rem;
  padding: .85rem; border-radius: .8rem; color: #fff;
  background: rgba(12,14,22,.96); border: 1px solid rgba(255,255,255,.2);
  font: 500 13px system-ui, "Segoe UI", Tahoma, sans-serif; box-shadow: 0 10px 30px rgba(0,0,0,.45);
}
.ex-body { display: grid; gap: .65rem; }
.ex-title { margin: 0; font-size: 14px; font-weight: 700; }
.ex-set { margin: 0; padding: 0; border: 0; min-width: 0; display: grid; gap: .15rem; }
.ex-legend { padding: 0; margin-bottom: .2rem; font-size: 12px; color: #aab2c5; }
.ex-opt { display: flex; gap: .55rem; align-items: center; min-height: 30px; padding: 0 .3rem; border-radius: .45rem; cursor: pointer; }
.ex-opt:hover { background: rgba(255,255,255,.07); }
.ex-opt input { margin: 0; width: 16px; height: 16px; flex: none; accent-color: var(--pl-accent,#2dd4bf); cursor: pointer; }
.ex-opt[data-disabled] { opacity: .45; cursor: default; }
.ex-opt[data-disabled]:hover { background: none; }
.ex-opt[data-disabled] input { cursor: default; }
.ex-status { min-height: 1.1em; margin: 0; font-size: 12px; color: #fca5a5; }
/* Buttons size to their text and share the spare room; a long label wraps to a new row, never inside a button. */
.ex-actions { display: flex; flex-wrap: wrap; gap: .45rem; }
.ex-text-btn {
  flex: 1 1 auto; white-space: nowrap; height: 34px; padding: 0 .75rem; border-radius: .55rem; border: 1px solid rgba(255,255,255,.25); cursor: pointer; color: #fff;
  background: rgba(255,255,255,.08); font: 700 13px system-ui, "Segoe UI", Tahoma, sans-serif;
}
.ex-text-btn:hover:not(:disabled) { background: rgba(255,255,255,.16); }
.ex-text-btn:focus-visible { outline: 2px solid var(--pl-accent,#2dd4bf); outline-offset: 2px; }
.ex-text-btn:disabled { opacity: .5; cursor: default; }
/* SRT is the third action: it always takes a full row of its own, under HTML and PDF, in every language. */
.ex-srt { flex: 1 1 100%; }
.ex-primary { background: var(--pl-accent,#2dd4bf); border-color: var(--pl-accent,#2dd4bf); color: var(--pl-ink,#04211c); }
.ex-primary:hover:not(:disabled) { background: var(--pl-soft,#5eead4); border-color: var(--pl-soft,#5eead4); }
.ex-hint { margin: 0; font-size: 12px; line-height: 1.45; color: #aab2c5; }
.toolbar:has(.ex-pop:not([hidden])) { opacity: 1 !important; pointer-events: auto !important; }
/* Focus reading hides most toolbar buttons because the dock repeats them; exporting is not in the dock. */
:host([data-focus]) .toolbar > .ex { display: inline-flex; }
@media (prefers-reduced-motion: reduce) { .ex-btn { transition: none; } }
`;

  /** @param {'en'|'ar'} language @param {string} key @param {{name?:string}} [detail] */
  function exportText(language, key, detail) {
    return ((MESSAGES[language] ?? MESSAGES.en).text[key] ?? '').replace('{name}', detail?.name ?? '');
  }

  /** Which modes the loaded subtitles allow. @param {{primary:{ready:boolean}, secondary:{ready:boolean}}} info */
  function availableModes(info) {
    const modes = [];
    if (info.primary.ready && info.secondary.ready) modes.push('both');
    if (info.primary.ready) modes.push('primary');
    if (info.secondary.ready) modes.push('secondary');
    return modes;
  }

  let controlCounter = 0;

  /**
   * @param {Document} doc
   * @param {{onAction:(request:{format:'html'|'pdf'|'srt', mode:'both'|'primary'|'secondary', showTimes:boolean})
   *            =>(Promise<{ok:boolean,reason?:string}>|{ok:boolean,reason?:string})}} options
   *   A failed result keeps the panel open and shows the reason; success closes it.
   */
  function createExportControl(doc, options) {
    const groupName = `ex-mode-${++controlCounter}`;
    const element = createNode(doc, 'div', 'ex');
    element.setAttribute('role', 'group');

    const toggle = createNode(doc, 'button', 'ex-btn');
    toggle.type = 'button';
    toggle.dataset.action = 'toggle';
    toggle.setAttribute('aria-haspopup', 'dialog');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.append(createIcon(doc, ICON));

    const pop = createNode(doc, 'div', 'ex-pop');
    pop.hidden = true;
    pop.setAttribute('role', 'dialog');
    stopKeys(pop);

    const body = createNode(doc, 'div', 'ex-body');
    const title = createNode(doc, 'p', 'ex-title');

    const set = createNode(doc, 'fieldset', 'ex-set');
    const legend = createNode(doc, 'legend', 'ex-legend');
    set.append(legend);
    /** @type {Record<string, {row:HTMLElement, input:HTMLInputElement, text:HTMLElement}>} */
    const radios = {};
    for (const mode of ['both', 'primary', 'secondary']) {
      const row = createNode(doc, 'label', 'ex-opt');
      const input = createNode(doc, 'input');
      input.type = 'radio';
      input.name = groupName;
      input.value = mode;
      const text = createNode(doc, 'span');
      row.append(input, text);
      set.append(row);
      radios[mode] = { row, input, text };
    }

    const timesRow = createNode(doc, 'label', 'ex-opt');
    const timesInput = createNode(doc, 'input');
    timesInput.type = 'checkbox';
    timesInput.checked = true;
    const timesText = createNode(doc, 'span');
    timesRow.append(timesInput, timesText);

    const status = createNode(doc, 'p', 'ex-status');
    status.setAttribute('role', 'status');

    const actions = createNode(doc, 'div', 'ex-actions');
    const htmlButton = createNode(doc, 'button', 'ex-text-btn');
    htmlButton.type = 'button';
    htmlButton.dataset.action = 'html';
    const pdfButton = createNode(doc, 'button', 'ex-text-btn ex-primary');
    pdfButton.type = 'button';
    pdfButton.dataset.action = 'pdf';
    const srtButton = createNode(doc, 'button', 'ex-text-btn ex-srt');
    srtButton.type = 'button';
    srtButton.dataset.action = 'srt';
    actions.append(htmlButton, pdfButton, srtButton);

    const hint = createNode(doc, 'p', 'ex-hint');
    const srtHint = createNode(doc, 'p', 'ex-hint ex-srt-hint');

    body.append(title, set, timesRow, status, actions, hint, srtHint);
    pop.append(body);
    element.append(toggle, pop);

    let language = 'en';
    let info = { primary: { code: '', ready: false }, secondary: { code: '', ready: false } };
    let mode = null;
    let busy = false;
    let destroyed = false;
    let outsideAbort = null;

    const messages = () => MESSAGES[language] ?? MESSAGES.en;

    function showStatus(reason) {
      status.textContent = reason ? exportText(language, reason) : '';
    }

    function setBusy(value) {
      busy = value;
      htmlButton.disabled = value || mode === null;
      pdfButton.disabled = value || mode === null;
      srtButton.disabled = value || mode === null;
      if (value) status.textContent = messages().busy;
    }

    function closePanel() {
      if (pop.hidden) return;
      pop.hidden = true;
      toggle.setAttribute('aria-expanded', 'false');
      outsideAbort?.abort();
      outsideAbort = null;
      // A focused control would keep swallowing YouTube's Space (play/pause).
      const active = element.getRootNode().activeElement;
      if (active && element.contains(active)) active.blur();
    }

    function openPanel() {
      showStatus('');
      pop.hidden = false;
      toggle.setAttribute('aria-expanded', 'true');
      outsideAbort = new AbortController();
      // A click elsewhere closes the panel. The listener exists only while it is open.
      doc.addEventListener(
        'pointerdown',
        (event) => {
          const host = element.getRootNode().host;
          if (!host || !event.composedPath().includes(host)) closePanel();
        },
        { capture: true, signal: outsideAbort.signal },
      );
      (mode !== null ? radios[mode].input : toggle).focus();
      // Inside the PolyLingo menu the panel unfolds in a scrolling list taller than a small player. Bring its
      // top into view so the language choice and every download button are in reach without hunting for them.
      pop.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    }

    /** The SRT note says what the file will hold, so it follows the language choice. */
    function refreshSrtHint() {
      srtHint.textContent = mode === 'both' ? messages().srtHintBoth : messages().srtHintOne;
    }

    /** Keep the selection valid for what is loaded; prefer both languages, then the first. */
    function refreshModes() {
      const modes = availableModes(info);
      if (mode === null || !modes.includes(mode)) mode = modes[0] ?? null;
      const m = messages();
      const name = (role) => languageName(info[role].code, language) || info[role].code;
      radios.both.text.textContent = m.both;
      radios.primary.text.textContent = m.only.replace('{name}', info.primary.code ? name('primary') : '…');
      radios.secondary.text.textContent = m.only.replace('{name}', info.secondary.code ? name('secondary') : '…');
      for (const [key, radio] of Object.entries(radios)) {
        const enabled = modes.includes(key);
        radio.input.disabled = !enabled;
        radio.input.checked = key === mode;
        radio.row.toggleAttribute('data-disabled', !enabled);
      }
      refreshSrtHint();
      setBusy(busy);
    }

    async function run(format) {
      if (busy || mode === null) return;
      setBusy(true);
      let result;
      try {
        result = await options.onAction({ format, mode, showTimes: timesInput.checked });
      } catch {
        result = { ok: false, reason: 'failed' };
      }
      if (destroyed) return;
      setBusy(false);
      if (result && result.ok === false) {
        showStatus(result.reason ?? 'failed');
        return;
      }
      showStatus('');
      closePanel();
    }

    const onClick = (event) => {
      // Keep YouTube from treating any click in the widget as "toggle play" on the player.
      event.stopPropagation();
      const target = event.target instanceof Element ? event.target.closest('button[data-action]') : null;
      if (!target) return;
      event.preventDefault();
      const action = target.dataset.action;
      if (action === 'toggle') {
        pop.hidden ? openPanel() : closePanel();
        return;
      }
      if (action === 'html' || action === 'pdf' || action === 'srt') void run(action);
    };
    element.addEventListener('click', onClick);
    // A double click on the widget must not reach YouTube (it toggles fullscreen).
    const onDoubleClick = (event) => event.stopPropagation();
    element.addEventListener('dblclick', onDoubleClick);

    const onChange = (event) => {
      const target = event.target;
      if (target instanceof HTMLInputElement && target.type === 'radio' && target.checked) {
        mode = target.value;
        refreshSrtHint();
        showStatus('');
      }
    };
    pop.addEventListener('change', onChange);

    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closePanel();
        toggle.focus();
      }
    };
    pop.addEventListener('keydown', onKey);

    return {
      element,
      /**
       * @param {'en'|'ar'} nextLanguage
       * @param {{primary:{code:string,ready:boolean}, secondary:{code:string,ready:boolean}}} nextInfo
       */
      update(nextLanguage, nextInfo) {
        language = MESSAGES[nextLanguage] ? nextLanguage : 'en';
        info = nextInfo;
        const m = messages();
        element.setAttribute('aria-label', m.group);
        toggle.title = m.group;
        toggle.setAttribute('aria-label', m.group);
        toggle.disabled = availableModes(info).length === 0;
        pop.setAttribute('aria-label', m.title);
        // Direction lives on the inner body: on the popover itself it would flip its inset-inline-end anchor.
        body.dir = language === 'ar' ? 'rtl' : 'ltr';
        title.textContent = m.title;
        legend.textContent = m.languages;
        timesText.textContent = m.times;
        htmlButton.textContent = m.html;
        pdfButton.textContent = m.pdf;
        hint.textContent = m.pdfHint;
        srtButton.textContent = m.srt;
        refreshModes();
        if (toggle.disabled) closePanel();
      },
      /** True while focus is inside the open panel, so single-key shortcuts stay out of the way. */
      isTyping() {
        if (pop.hidden) return false;
        const active = element.getRootNode().activeElement;
        return active !== null && active !== undefined && pop.contains(active);
      },
      closePanel,
      destroy() {
        destroyed = true;
        closePanel();
        element.removeEventListener('click', onClick);
        element.removeEventListener('dblclick', onDoubleClick);
        pop.removeEventListener('change', onChange);
        pop.removeEventListener('keydown', onKey);
        element.remove();
      },
    };
  }

  /**
   * Save text as a file through a temporary link. No `downloads` permission is needed.
   * @param {Document} doc the page document (not the shadow root)
   */
  function downloadTextFile(doc, fileName, text, mimeType) {
    const view = doc.defaultView;
    const url = view.URL.createObjectURL(new view.Blob([text], { type: `${mimeType};charset=utf-8` }));
    const link = doc.createElement('a');
    link.href = url;
    link.download = fileName;
    link.rel = 'noopener';
    link.hidden = true;
    doc.body.append(link);
    link.click();
    link.remove();
    // Revoke late: the download starts asynchronously.
    view.setTimeout(() => view.URL.revokeObjectURL(url), 15000);
  }

  return {
    EXPORT_CSS: CSS,
    exportText,
    exportAvailableModes: availableModes,
    exportControlMessages: MESSAGES,
    createExportControl,
    downloadTextFile,
  };
});
