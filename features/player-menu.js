/**
 * Player menu — PolyLingo 0.9
 *
 * The popover that opens from the player-bar button: Focus reading, scene navigation, range loop,
 * subtitle export, and a shortcut editor listing every assignable action. Also the small loop badge
 * that is the only thing left on the video, and only while a range loop is running.
 *
 * Resource use
 * - Until the first open the menu is ONE empty hidden <div>. Its content, and the three widgets
 *   (scene / range / export), are built on first open; their state is cached meanwhile and replayed.
 * - Closed means `hidden` (display: none): no layout, no paint, no compositing layer.
 * - The outside-click and capture listeners exist only while the menu is open / a key is being captured.
 * Built with DOM APIs only (no innerHTML), like the other widgets.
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

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const GROUPS = ['scene', 'range', 'tools'];

  const ICONS = {
    keys: [
      ['rect', { x: 2.5, y: 6, width: 19, height: 12, rx: 2 }],
      ['path', { d: 'M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10' }],
    ],
    close: [['path', { d: 'M6 6l12 12M18 6 6 18' }]],
    undo: [
      ['path', { d: 'M4.5 12a7.5 7.5 0 1 0 2.4-5.5' }],
      ['path', { d: 'M4 4.5v4.5h4.5' }],
    ],
    loop: [
      ['path', { d: 'M17 3l3 3-3 3' }],
      ['path', { d: 'M4 11V9.5A3.5 3.5 0 0 1 7.5 6H20' }],
      ['path', { d: 'M7 21l-3-3 3-3' }],
      ['path', { d: 'M20 13v1.5a3.5 3.5 0 0 1-3.5 3.5H4' }],
    ],
  };

  const T = {
    en: {
      menu: 'PolyLingo menu', title: 'PolyLingo', keys: 'Shortcuts', back: 'Back', close: 'Close',
      scene: 'Scenes', range: 'Repeat a range', preview: 'Preview', subtitles: 'Subtitles', tools: 'Tools',
      press: 'Press a key…', none: 'None', resetKey: 'Restore the default',
      hint: 'Click a shortcut, then press the new key. Esc cancels, Backspace clears.',
      disabled: 'Shortcuts are turned off in the extension settings.', saved: 'Saved',
      loopOn: 'Range loop is on', stopLoop: 'Turn the loop off',
      errors: {
        invalid: 'This key can’t be used.', reserved: 'YouTube already uses this key.',
        duplicate: 'Already used by “{name}”.', modifier: 'Use a single key, without Ctrl, Alt or Shift.',
        unavailable: 'Couldn’t save the shortcut.',
      },
      names: {
        previous: 'Previous scene', replay: 'Repeat scene', next: 'Next scene', markStart: 'Mark range start (A)',
        markEnd: 'Mark range end (B)', toggle: 'Range loop on / off', clear: 'Clear the range',
        exportPanel: 'Export subtitles', focus: 'Focus reading', resetLayout: 'Reset subtitle positions',
        menu: 'Open this menu', loop: 'Sentence loop', 'focus:search': 'Search (Focus reading)',
        'focus:cycleView': 'Change display mode', 'focus:reveal': 'Reveal / hide line', 'focus:autoPause': 'Auto-pause',
        'focus:save': 'Save sentence', 'focus:fontBigger': 'Larger text', 'focus:fontSmaller': 'Smaller text',
      },
    },
    ar: {
      menu: 'قائمة PolyLingo', title: 'PolyLingo', keys: 'الاختصارات', back: 'رجوع', close: 'إغلاق',
      scene: 'المشاهد', range: 'تكرار مقطع', preview: 'معاينة', subtitles: 'الترجمة', tools: 'أدوات',
      press: 'اضغط مفتاحًا…', none: 'بدون', resetKey: 'استعادة الافتراضي',
      hint: 'اضغط على الاختصار ثم اضغط المفتاح الجديد. Esc للإلغاء وBackspace للحذف.',
      disabled: 'الاختصارات متوقفة من إعدادات الإضافة.', saved: 'تم الحفظ',
      loopOn: 'تكرار المقطع مفعّل', stopLoop: 'إيقاف التكرار',
      errors: {
        invalid: 'لا يمكن استخدام هذا المفتاح.', reserved: 'هذا المفتاح يستخدمه يوتيوب.',
        duplicate: 'مستخدم بالفعل لـ «{name}».', modifier: 'استخدم مفتاحًا واحدًا بدون Ctrl أو Alt أو Shift.',
        unavailable: 'تعذّر حفظ الاختصار.',
      },
      names: {
        previous: 'المشهد السابق', replay: 'إعادة المشهد', next: 'المشهد التالي', markStart: 'تحديد بداية المقطع (A)',
        markEnd: 'تحديد نهاية المقطع (B)', toggle: 'تشغيل / إيقاف التكرار', clear: 'مسح المقطع',
        exportPanel: 'تصدير الترجمة', focus: 'وضع القراءة المركّزة', resetLayout: 'إعادة مواضع الترجمة',
        menu: 'فتح هذه القائمة', loop: 'تكرار الجملة', 'focus:search': 'البحث (القراءة المركّزة)',
        'focus:cycleView': 'تغيير وضع العرض', 'focus:reveal': 'إظهار / إخفاء السطر', 'focus:autoPause': 'الإيقاف التلقائي',
        'focus:save': 'حفظ الجملة', 'focus:fontBigger': 'تكبير النص', 'focus:fontSmaller': 'تصغير النص',
      },
    },
  };

  const PUNCTUATION = { Slash: '/', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Backquote: '`', Backslash: '\\' };

  /** "KeyQ" -> "Q", "Slash" -> "/" ; '' for no key. */
  function codeLabel(code) {
    if (typeof code !== 'string' || code === '') return '';
    if (/^Key[A-Z]$/.test(code)) return code.slice(3);
    return PUNCTUATION[code] ?? code;
  }

  const MESSAGES = (language) => T[language] ?? T.en;

  function node(doc, tag, className, text) {
    const element = doc.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function icon(doc, shapes) {
    const svg = doc.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    for (const [tag, attributes] of shapes) {
      const shape = doc.createElementNS(SVG_NS, tag);
      for (const [name, value] of Object.entries(attributes)) shape.setAttribute(name, String(value));
      svg.append(shape);
    }
    return svg;
  }

  function iconButton(doc, className, shapes) {
    const button = node(doc, 'button', `pm-ic ${className}`);
    button.type = 'button';
    button.append(icon(doc, shapes));
    return button;
  }

  /** A widget that is only created when first needed; its last `update(...)` is replayed on creation. */
  function lazy(factory) {
    let widget = null;
    let args = null;
    return {
      get widget() {
        return widget;
      },
      build() {
        if (!widget) {
          widget = factory();
          if (args) widget.update(...args);
        }
        return widget;
      },
      update(...next) {
        args = next;
        if (widget) widget.update(...next);
      },
      isTyping() {
        return widget && typeof widget.isTyping === 'function' ? widget.isTyping() : false;
      },
      destroy() {
        if (widget) widget.destroy();
        widget = null;
      },
    };
  }

  /**
   * @param {Document} doc
   * @param {{
   *   actions:Array<{id:string,group:string,def:string|null}>,
   *   createScene:()=>object, createRange:()=>object, createExport:()=>object, createPreview?:()=>object,
   *   onFocus:()=>void, onReset:()=>void,
   *   onAssign:(id:string, code:string|null)=>({ok:boolean,reason?:string,with?:string}),
   *   onResetKey:(id:string)=>({ok:boolean,reason?:string,with?:string}),
   *   onOpenChange?:(open:boolean)=>void, focusToggle?:()=>void
   * }} options
   */
  const popupText = (language) =>
    (typeof module === 'object' && module.exports ? require('./video-popup.js') : globalThis.PolyLingoFeatures).popupText(language);

  function createPlayerMenu(doc, options) {
    const element = node(doc, 'div', 'pm');
    element.hidden = true;
    element.tabIndex = -1;
    element.setAttribute('role', 'dialog');

    const scene = lazy(options.createScene);
    const range = lazy(options.createRange);
    const exportControl = lazy(options.createExport);
    // [PolyLingo 0.3] optional: the word preview section
    const preview = options.createPreview ? lazy(options.createPreview) : null;

    let language = 'en';
    let keyState = { codes: {}, enabled: true };
    let focusState = { label: '', title: '', active: false };
    let resetState = { label: '', visible: false };
    let built = false;
    let isOpen = false;
    let view = 'main';
    let capture = null;
    let outsideAbort = null;
    let statusTimer = 0;
    const ui = { rows: new Map(), headings: {}, sections: {} };

    const t = () => MESSAGES(language);
    const nameOf = (id) => t().names[id] ?? id;

    // ---- building (first open only) --------------------------------------------------------------
    function section(key, content) {
      const wrap = node(doc, 'div', 'pm-sec');
      ui.headings[key] = node(doc, 'div', 'pm-h');
      wrap.append(ui.headings[key], content);
      return wrap;
    }

    function ensureBuilt() {
      if (built) return;
      built = true;
      ui.body = node(doc, 'div', 'pm-body');

      const top = node(doc, 'div', 'pm-top');
      ui.title = node(doc, 'span', 'pm-title');
      ui.keysButton = iconButton(doc, 'pm-keys-btn', ICONS.keys);
      ui.closeButton = iconButton(doc, 'pm-close-btn', ICONS.close);
      top.append(ui.title, ui.keysButton, ui.closeButton);

      ui.main = node(doc, 'div', 'pm-main');
      ui.focusButton = node(doc, 'button', 'pm-focus');
      ui.focusButton.type = 'button';
      ui.popupButton = node(doc, 'button', 'pm-focus');
      ui.popupButton.type = 'button';
      ui.resetButton = node(doc, 'button', 'pm-wide');
      ui.resetButton.type = 'button';
      ui.main.append(
        ui.focusButton,
        ui.popupButton,
        section('scene', scene.build().element),
        section('range', range.build().element),
        ...(preview ? [section('preview', preview.build().element)] : []),
        section('subtitles', exportControl.build().element),
        ui.resetButton,
      );

      ui.keysView = node(doc, 'div', 'pm-keys-view');
      ui.hint = node(doc, 'p', 'pm-hint');
      ui.list = node(doc, 'div', 'pm-keys');
      ui.status = node(doc, 'p', 'pm-status');
      ui.status.setAttribute('role', 'status');
      ui.keysView.append(ui.hint, ui.list, ui.status);
      ui.keysView.hidden = true;

      ui.body.append(top, ui.main, ui.keysView);
      element.append(ui.body);

      ui.keysButton.addEventListener('click', () => showView(view === 'keys' ? 'main' : 'keys'));
      ui.closeButton.addEventListener('click', (event) => {
        setOpen(false);
        // Only a keyboard activation hands focus back (a mouse-focused button would swallow Space).
        if (event.detail === 0) options.focusToggle?.();
      });
      ui.focusButton.addEventListener('click', () => options.onFocus());
      ui.popupButton.addEventListener('click', () => options.onPopup?.());
      ui.resetButton.addEventListener('click', () => options.onReset());
      applyText();
      renderKeys();
    }

    /** The shortcut rows (11 x ~6 nodes) are only built when the Shortcuts view is first shown. */
    function buildKeyRows() {
      if (ui.rows.size > 0) return;
      for (const group of GROUPS) {
        const actions = options.actions.filter((action) => action.group === group);
        if (actions.length === 0) continue;
        ui.list.append((ui.headings[`k-${group}`] = node(doc, 'div', 'pm-h')));
        for (const action of actions) {
          const row = node(doc, 'div', 'pm-row');
          const label = node(doc, 'span');
          const chip = node(doc, 'button', 'pm-chip');
          chip.type = 'button';
          chip.dir = 'ltr';
          chip.addEventListener('click', () => beginCapture(action.id));
          const undo = iconButton(doc, 'pm-undo', ICONS.undo);
          undo.addEventListener('click', () => {
            endCapture();
            report(options.onResetKey(action.id));
          });
          row.append(label, chip, undo);
          ui.list.append(row);
          ui.rows.set(action.id, { action, label, chip, undo });
        }
      }
    }

    function applyText() {
      if (!built) return;
      const m = t();
      element.setAttribute('aria-label', m.menu);
      ui.body.dir = language === 'ar' ? 'rtl' : 'ltr';
      ui.title.textContent = view === 'keys' ? m.keys : m.title;
      const keysLabel = view === 'keys' ? m.back : m.keys;
      ui.keysButton.title = keysLabel;
      ui.keysButton.setAttribute('aria-label', keysLabel);
      ui.closeButton.title = m.close;
      ui.closeButton.setAttribute('aria-label', m.close);
      ui.headings.scene.textContent = m.scene;
      ui.headings.range.textContent = m.range;
      if (ui.headings.preview) ui.headings.preview.textContent = m.preview;
      ui.headings.subtitles.textContent = m.subtitles;
      for (const group of GROUPS) if (ui.headings[`k-${group}`]) ui.headings[`k-${group}`].textContent = m[group];
      ui.hint.textContent = m.hint;
      for (const [id, row] of ui.rows) {
        row.label.textContent = nameOf(id);
        row.undo.title = m.resetKey;
        row.undo.setAttribute('aria-label', `${nameOf(id)} — ${m.resetKey}`);
      }
      ui.focusButton.textContent = focusState.label;
      ui.focusButton.title = focusState.title || focusState.label;
      ui.popupButton.textContent = popupText(language).open;
      ui.resetButton.textContent = resetState.label;
      ui.resetButton.hidden = !resetState.visible;
      setStatus(keyState.enabled ? '' : m.disabled, false, true);
      renderKeys();
    }

    function renderKeys() {
      if (!built) return;
      const m = t();
      for (const [id, row] of ui.rows) {
        const code = keyState.codes[id] ?? null;
        const text = code ? codeLabel(code) : m.none;
        row.chip.textContent = capture && capture.id === id ? m.press : text;
        row.chip.toggleAttribute('data-none', !code);
        row.chip.toggleAttribute('data-capturing', capture !== null && capture.id === id);
        row.chip.setAttribute('aria-label', `${nameOf(id)}: ${text}`);
        row.undo.hidden = code === row.action.def;
      }
    }

    function setStatus(text, isError = false, persistent = false) {
      if (!built) return;
      clearTimeout(statusTimer);
      ui.status.textContent = text;
      ui.status.toggleAttribute('data-error', isError);
      // Messages other than the standing "shortcuts are off" note fade after a few seconds.
      if (text && !persistent) {
        statusTimer = setTimeout(() => setStatus(keyState.enabled ? '' : t().disabled, false, true), 4000);
      }
    }

    function report(result) {
      const m = t();
      if (result && result.ok) {
        setStatus(m.saved);
        return;
      }
      const reason = (result && result.reason) || 'unavailable';
      const template = m.errors[reason] ?? m.errors.unavailable;
      setStatus(template.replace('{name}', result && result.with ? nameOf(result.with) : ''), true);
    }

    function showView(next) {
      view = next;
      endCapture();
      if (!built) return;
      if (next === 'keys') buildKeyRows();
      ui.main.hidden = next !== 'main';
      ui.keysView.hidden = next !== 'keys';
      ui.keysButton.setAttribute('aria-pressed', String(next === 'keys'));
      applyText();
    }

    // ---- shortcut capture ---------------------------------------------------------------------------
    function beginCapture(id) {
      endCapture();
      const abort = new AbortController();
      capture = { id, abort };
      renderKeys();
      // Capture phase on the document, so the key never reaches YouTube or PolyLingo's own handlers
      // (those also stand down while `isCapturing()` is true).
      doc.addEventListener('keydown', onCaptureKey, { capture: true, signal: abort.signal });
      doc.addEventListener('pointerdown', onCapturePointer, { capture: true, signal: abort.signal });
    }

    function endCapture() {
      if (!capture) return;
      capture.abort.abort();
      capture = null;
      renderKeys();
    }

    function onCapturePointer(event) {
      const row = ui.rows.get(capture.id);
      const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
      // A click on the same chip is handled by its own click listener; anything else cancels.
      if (!path.includes(row.chip)) endCapture();
    }

    function onCaptureKey(event) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.repeat || !capture) return;
      if (event.key === 'Escape') return endCapture();
      if (['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock'].includes(event.key)) return;
      const id = capture.id;
      if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) {
        endCapture();
        return report({ ok: false, reason: 'modifier' });
      }
      const clearing = event.key === 'Backspace' || event.key === 'Delete';
      endCapture();
      report(clearing ? options.onAssign(id, null) : options.onAssign(id, event.code));
    }

    // ---- open / close ---------------------------------------------------------------------------------
    function onOutside(event) {
      const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
      const shadow = element.getRootNode();
      // The overlay lives in a closed shadow root: from the document its events are retargeted to the host.
      if (path.includes(element) || (shadow && shadow.host && path.includes(shadow.host))) return;
      if (path.some((item) => item && item.dataset && item.dataset.pl === 'menu-toggle')) return;
      setOpen(false);
    }

    function setOpen(next, { keyboard = false } = {}) {
      if (next === isOpen) {
        // Closing is idempotent, but a capture must never outlive the menu.
        if (!next) endCapture();
        return;
      }
      if (next) {
        ensureBuilt();
        isOpen = true;
        element.hidden = false;
        outsideAbort = new AbortController();
        doc.addEventListener('pointerdown', onOutside, { capture: true, signal: outsideAbort.signal });
        // Keyboard / shortcut opening moves focus in; a mouse click must not (a focused button would
        // swallow YouTube's Space = play/pause).
        if (keyboard) element.focus({ preventScroll: true });
      } else {
        endCapture();
        isOpen = false;
        outsideAbort?.abort();
        outsideAbort = null;
        // Fold the inline editors so the next opening starts clean.
        for (const open of element.querySelectorAll('[aria-expanded="true"]')) open.click();
        const active = element.getRootNode().activeElement;
        if (active && element.contains(active)) active.blur();
        element.hidden = true;
      }
      element.toggleAttribute('data-open', isOpen);
      options.onOpenChange?.(isOpen);
    }

    element.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        event.preventDefault();
        setOpen(false);
        options.focusToggle?.();
      }
      // Keys typed in the menu must not reach YouTube's player (Space would pause the video).
      event.stopPropagation();
    });

    return {
      element,
      scene,
      range,
      exportControl,
      preview,
      isOpen: () => isOpen,
      label: () => t().menu,
      isCapturing: () => capture !== null,
      open: (settings) => setOpen(true, settings),
      close: () => setOpen(false),
      toggle: (settings) => setOpen(!isOpen, settings),
      /** Open the menu with the export panel unfolded (used by the export shortcut). */
      openExport(settings) {
        setOpen(true, settings);
        showView('main');
        const toggle = exportControl.widget && exportControl.widget.element.querySelector('[aria-expanded]');
        if (toggle && toggle.getAttribute('aria-expanded') !== 'true') toggle.click();
      },
      setLanguage(next) {
        if (language === next) return;
        language = MESSAGES(next) === T[next] ? next : 'en';
        applyText();
      },
      /** @param {{label:string, title?:string, active:boolean}} state */
      setFocus(state) {
        focusState = state;
        if (built) {
          ui.focusButton.textContent = state.label;
          ui.focusButton.title = state.title || state.label;
        }
      },
      /** @param {{label:string, visible:boolean}} state */
      setReset(state) {
        resetState = state;
        if (built) {
          ui.resetButton.textContent = state.label;
          ui.resetButton.hidden = !state.visible;
        }
      },
      /** @param {{codes:Record<string,string|null>, enabled:boolean}} state  every assignable action -> its code */
      setKeys(state) {
        keyState = state;
        renderKeys();
        if (built) setStatus(state.enabled ? '' : t().disabled, false, true);
      },
      setAnchor(anchor) {
        element.dataset.anchor = anchor;
      },
      destroy() {
        endCapture();
        outsideAbort?.abort();
        clearTimeout(statusTimer);
        scene.destroy();
        range.destroy();
        exportControl.destroy();
        preview?.destroy();
        element.remove();
      },
    };
  }

  /**
   * The only element left on the video: a pill with the running range and a stop button.
   * @param {Document} doc
   * @param {{formatRange:(start:number|null,end:number|null)=>string, onStop:()=>void}} options
   */
  function createLoopBadge(doc, options) {
    const element = node(doc, 'div', 'badge');
    element.hidden = true;
    element.setAttribute('role', 'group');
    const text = node(doc, 'span');
    const stop = node(doc, 'button', 'badge-x');
    stop.type = 'button';
    stop.append(icon(doc, ICONS.close));
    element.append(icon(doc, ICONS.loop), text, stop);
    stop.addEventListener('click', (event) => {
      event.stopPropagation();
      if (event.detail > 0) stop.blur();
      options.onStop();
    });
    let last = '';
    return {
      element,
      /** @param {'en'|'ar'} lang @param {{start:number|null,end:number|null,active:boolean,wraps:number}} state */
      update(lang, state) {
        element.hidden = !state.active;
        if (!state.active) {
          last = '';
          return;
        }
        const label = `${options.formatRange(state.start, state.end)}${state.wraps > 0 ? ` · ${state.wraps}×` : ''}`;
        const key = `${lang}|${label}`;
        if (key === last) return;
        last = key;
        const m = MESSAGES(lang);
        text.textContent = label;
        element.setAttribute('aria-label', `${m.loopOn}: ${label}`);
        stop.title = m.stopLoop;
        stop.setAttribute('aria-label', m.stopLoop);
      },
      destroy() {
        element.remove();
      },
    };
  }

  const CSS = `
.pm {
  position: absolute; inset-inline-end: 12px; bottom: 66px; z-index: 60; box-sizing: border-box;
  width: min(21rem, calc(100% - 24px)); max-height: calc(100% - 90px); overflow: auto; padding: .7rem;
  border-radius: .9rem; color: #fff; background: rgba(16,19,29,.97); border: 1px solid rgba(255,255,255,.18);
  box-shadow: 0 12px 34px rgba(0,0,0,.5); font: 500 13px/1.4 system-ui, "Segoe UI", Tahoma, sans-serif; pointer-events: auto;
}
.pm[hidden], .pm [hidden] { display: none !important; }
.pm[data-anchor="fab"] { top: 3.6rem; bottom: auto; }
.pm-body { display: grid; gap: .7rem; }
.pm-top { display: flex; align-items: center; gap: .35rem; }
.pm-title { flex: 1; font: 700 14px system-ui, "Segoe UI", Tahoma, sans-serif; }
.pm-ic {
  width: 30px; height: 30px; padding: 0; display: inline-grid; place-items: center; flex: none; cursor: pointer; color: #fff;
  border-radius: .5rem; border: 1px solid rgba(255,255,255,.2); background: rgba(255,255,255,.06);
}
.pm-ic:hover, .pm-ic[aria-pressed="true"] { background: rgb(var(--pl-rgb,45 212 191) / .22); border-color: rgb(var(--pl-rgb,45 212 191) / .6); }
.pm-ic svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.pm-main { display: grid; gap: .7rem; }
.pm-sec { display: grid; gap: .35rem; }
.pm-h { font-size: 11px; font-weight: 600; color: #aab2c5; }
.pm-focus, .pm-wide {
  width: 100%; min-height: 34px; padding: 0 .8rem; cursor: pointer; text-align: start; color: #fff;
  border-radius: .6rem; border: 1px solid rgba(255,255,255,.22); background: rgba(255,255,255,.06); font: 600 13px system-ui, "Segoe UI", Tahoma, sans-serif;
}
.pm-wide:hover { background: rgb(var(--pl-rgb,45 212 191) / .22); border-color: rgb(var(--pl-rgb,45 212 191) / .6); }
.pm-focus { background: var(--pl-accent,#2dd4bf); border-color: var(--pl-accent,#2dd4bf); color: var(--pl-ink,#04211c); font-weight: 700; }
.pm-focus:hover { background: var(--pl-soft,#5eead4); border-color: var(--pl-soft,#5eead4); }
.pm .rl, .pm .ex { display: flex; flex-wrap: wrap; gap: .25rem; }
.pm .rl-pop, .pm .ex-pop { position: static; flex: 1 0 100%; width: auto; margin-top: .35rem; box-shadow: none; background: rgba(255,255,255,.05); }
.pm-keys, .pm-keys-view { display: grid; gap: .3rem; }
.pm-hint { margin: 0; font-size: 12px; color: #aab2c5; }
.pm-row { display: flex; align-items: center; gap: .4rem; min-height: 32px; }
.pm-row > span { flex: 1; min-width: 0; }
.pm-chip {
  min-width: 2.6rem; height: 28px; padding: 0 .5rem; cursor: pointer; color: #fff; border-radius: .45rem;
  border: 1px solid rgba(255,255,255,.25); background: rgba(255,255,255,.08); font: 700 12px ui-monospace, Consolas, monospace;
}
.pm-chip:hover { border-color: rgb(var(--pl-rgb,45 212 191) / .7); }
.pm-chip[data-none] { color: #aab2c5; font-weight: 500; }
.pm-chip[data-capturing] { background: var(--pl-accent,#2dd4bf); border-color: var(--pl-accent,#2dd4bf); color: var(--pl-ink,#04211c); }
.pm-undo { width: 28px; height: 28px; }
.pm-status { min-height: 1.2em; margin: 0; font-size: 12px; color: var(--pl-pale,#99f6e4); }
.pm-status[data-error] { color: #fca5a5; }
.pm :focus-visible { outline: 2px solid var(--pl-accent,#2dd4bf); outline-offset: 2px; }
.pm-body[dir="rtl"] .pm-focus, .pm-body[dir="rtl"] .pm-wide { text-align: right; }
.fab {
  position: absolute; top: 1rem; inset-inline-end: 1rem; z-index: 50; width: 34px; height: 34px; padding: 0; display: grid; place-items: center;
  cursor: pointer; pointer-events: auto; color: #fff; border-radius: .6rem; border: 1px solid rgba(255,255,255,.3); background: rgba(18,21,32,.92);
  transition: opacity 160ms ease;
}
.fab[hidden] { display: none; }
.fab[aria-expanded="true"] { color: var(--pl-accent,#2dd4bf); border-color: rgb(var(--pl-rgb,45 212 191) / .6); }
.fab svg { width: 100%; height: 100%; }
:host-context(.html5-video-player.ytp-autohide) .fab:not([aria-expanded="true"]) { opacity: 0; pointer-events: none; }
.badge {
  position: absolute; top: 1rem; inset-inline-end: 1rem; z-index: 50; display: flex; align-items: center; gap: .4rem; height: 30px;
  padding: 0 .3rem 0 .6rem; color: var(--pl-pale,#99f6e4); pointer-events: auto; border-radius: 999px; border: 1px solid rgb(var(--pl-rgb,45 212 191) / .6);
  background: rgba(18,21,32,.92); font: 700 12px system-ui, "Segoe UI", Tahoma, sans-serif; font-variant-numeric: tabular-nums;
}
.badge[hidden] { display: none; }
.fab:not([hidden]) ~ .badge { inset-inline-end: 3.4rem; }
.badge svg { width: 15px; height: 15px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.badge-x { width: 22px; height: 22px; padding: 0; display: grid; place-items: center; cursor: pointer; color: inherit; border-radius: 50%; border: 0; background: rgba(255,255,255,.1); }
.badge-x:hover { background: rgba(251,113,133,.35); color: #fff; }
.badge-x svg { width: 12px; height: 12px; }
.badge :focus-visible, .fab:focus-visible { outline: 2px solid var(--pl-accent,#2dd4bf); outline-offset: 2px; }
:host([data-focus]) .pm, :host([data-focus]) .fab, :host([data-focus]) .badge { display: none; }
@media (prefers-reduced-motion: reduce) { .fab { transition: none; } }
`;

  return { PLAYER_MENU_CSS: CSS, createPlayerMenu, createLoopBadge, codeLabel };
});
