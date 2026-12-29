/** Press and hold to copy (PolyLingo 0.5): release after WORD_MS copies the word, holding to SENTENCE_MS copies the sentence. */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.PolyLingoFeatures = Object.assign(root.PolyLingoFeatures || {}, api);
    // Extension pages (player, review, library) attach themselves; the content script attaches to its shadow root.
    if (/^(chrome|moz)-extension:$/.test(root.location?.protocol ?? '')) api.attachHoldCopy(root.document, {});
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
  'use strict';
  const WORD_MS = 450;
  const SENTENCE_MS = 1100;
  const LINE_ONLY_MS = 600;
  const MOVE_PX = 5; // same threshold as the subtitle dragger: moving means dragging, not holding
  const WORDS = '.w, .word';
  const LINES = '.line, .rp-p, .rp-s, .card .text, .q-text, .pair > *';
  const CSS = '[data-hold]{outline:2px solid var(--pl-accent,var(--accent,#2dd4bf))!important;outline-offset:2px;border-radius:4px}';

  async function copyText(doc, text) {
    try {
      await doc.defaultView.navigator.clipboard.writeText(text);
      return true;
    } catch {
      const area = doc.createElement('textarea');
      area.value = text;
      area.style.cssText = 'position:fixed;opacity:0';
      doc.body.append(area);
      area.select();
      const ok = doc.execCommand?.('copy') === true;
      area.remove();
      return ok;
    }
  }

  /**
   * @param {Document|ShadowRoot} target
   * @param {{enabled?:()=>boolean, blocked?:(line:Element)=>boolean, onHold?:()=>void,
   *          onCopied?:(kind:'word'|'sentence', text:string, ok:boolean)=>void, copy?:(text:string)=>Promise<boolean>}} options
   */
  function attachHoldCopy(target, options) {
    const doc = target.ownerDocument ?? target;
    const style = doc.createElement('style');
    style.textContent = CSS;
    (target === doc ? doc.head ?? doc.documentElement : target).append(style);
    const copy = options.copy ?? ((text) => copyText(doc, text));
    let press = null;
    let held = false;

    const report = async (kind, text) => options.onCopied?.(kind, text, await copy(text));
    function end() {
      if (!press) return;
      clearTimeout(press.wordTimer);
      clearTimeout(press.lineTimer);
      press.marked?.removeAttribute('data-hold');
      press.abort.abort();
      press = null;
    }
    function mark(el, kind) {
      press.marked?.removeAttribute('data-hold');
      el.setAttribute('data-hold', kind);
      press.marked = el;
      held = true;
      press.stage = kind;
      options.onHold?.();
    }

    target.addEventListener('pointerdown', (event) => {
      end();
      held = false;
      const from = event.target;
      if (event.button !== 0 || options.enabled?.() === false || !from?.closest) return;
      const word = from.closest(WORDS);
      const line = from.closest(LINES);
      if ((!word && !line) || (line && (line.closest('[data-recall]') || options.blocked?.(line)))) return;
      // Keep the press away from the YouTube player (holding the video there changes the speed).
      if (target !== doc) event.stopPropagation();
      // The text is read now: the subtitle may change while the button is still down.
      const wordText = word?.textContent.trim() ?? '';
      const lineText = line?.textContent.trim() ?? '';
      const abort = new AbortController();
      press = { x: event.clientX, y: event.clientY, abort, stage: '', marked: null };
      if (wordText) press.wordTimer = setTimeout(() => mark(word, 'word'), WORD_MS);
      if (lineText && lineText !== wordText) {
        press.lineTimer = setTimeout(() => {
          mark(line, 'sentence');
          void report('sentence', lineText);
        }, wordText ? SENTENCE_MS : LINE_ONLY_MS);
      }
      const opts = { capture: true, signal: abort.signal };
      doc.addEventListener('pointermove', (e) => {
        if (press && !press.stage && Math.hypot(e.clientX - press.x, e.clientY - press.y) > MOVE_PX) end();
      }, opts);
      doc.addEventListener('pointerup', () => {
        if (press?.stage === 'word') void report('word', wordText);
        end();
      }, opts);
      doc.addEventListener('pointercancel', end, opts);
      doc.addEventListener('contextmenu', (e) => e.preventDefault(), opts);
      doc.addEventListener('dragstart', (e) => e.preventDefault(), opts);
    });
    target.addEventListener('mousedown', (event) => press && target !== doc && event.stopPropagation());
    // The click that ends a hold must not open the word card, seek the video or pause it.
    target.addEventListener('click', (event) => {
      if (!held || event.detail === 0) return;
      held = false;
      event.preventDefault();
      event.stopPropagation();
    }, true);
  }

  return { attachHoldCopy, HOLD_WORD_MS: WORD_MS, HOLD_SENTENCE_MS: SENTENCE_MS };
});
