/**
 * Player button — PolyLingo 0.9
 *
 * One small button inside YouTube's own control bar (next to CC / Settings). It replaces the row of
 * buttons that used to sit on top of the video.
 *
 * Resource use
 * - No polling and no timers while idle. Until YouTube has built its controls, one observer waits on
 *   the player (childList + subtree) and `attempt()` is a single querySelector; it is disconnected the
 *   moment the bar exists, or after GIVE_UP_MS.
 * - After that the observer watches only the control bar and its parent (childList, no subtree), which
 *   YouTube touches rarely, to put the button back if the bar is rebuilt.
 * - If the bar never appears (embed, a layout change) `onMountChange(false)` lets the caller show a
 *   fallback button instead.
 * Everything uses DOM APIs only (no innerHTML).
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
  const STYLE_ID = 'polylingo-ytp-style';
  const GIVE_UP_MS = 4000;
  const CONTROLS = '.ytp-right-controls';
  const SETTINGS = '.ytp-settings-button';

  /** Two stacked subtitle lines (the extension's idea in one glyph). `size` is the viewBox. */
  function createGlyph(doc, size = 36) {
    const svg = doc.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    const bars = [
      { x: 8, y: 10.5, width: 20, opacity: 1 },
      { x: 8, y: 19.5, width: 14, opacity: 0.7 },
    ];
    for (const bar of bars) {
      const rect = doc.createElementNS(SVG_NS, 'rect');
      rect.setAttribute('x', String(bar.x));
      rect.setAttribute('y', String(bar.y));
      rect.setAttribute('width', String(bar.width));
      rect.setAttribute('height', '6.5');
      rect.setAttribute('rx', '2.5');
      rect.setAttribute('fill', 'currentColor');
      rect.setAttribute('opacity', String(bar.opacity));
      svg.append(rect);
    }
    return svg;
  }

  const CSS = `
.pl-ytp-btn { color: #fff; opacity: .9; }
.pl-ytp-btn:hover, .pl-ytp-btn[aria-expanded="true"] { opacity: 1; }
.pl-ytp-btn[aria-expanded="true"] { color: var(--pl-accent,#2dd4bf); }
.pl-ytp-btn svg { display: block; width: 100%; height: 100%; }
`;

  function ensureStyle(doc) {
    if (doc.getElementById(STYLE_ID)) return;
    const style = doc.createElement('style');
    style.id = STYLE_ID;
    style.textContent = CSS;
    (doc.head ?? doc.documentElement).append(style);
  }

  class PlayerButton {
    /**
     * @param {Element} container  the player element (`.html5-video-player`)
     * @param {{onToggle:(event:MouseEvent)=>void, onMountChange?:(mounted:boolean)=>void}} options
     */
    constructor(container, options) {
      this.container = container;
      this.options = options;
      const doc = container.ownerDocument;
      this.button = doc.createElement('button');
      this.button.type = 'button';
      this.button.className = 'ytp-button pl-ytp-btn';
      this.button.dataset.pl = 'menu-toggle';
      this.button.setAttribute('aria-haspopup', 'dialog');
      this.button.setAttribute('aria-expanded', 'false');
      this.button.append(createGlyph(doc));
      this.button.addEventListener('click', this.onClick);
      this.mounted = false;
      this.observer = null;
      this.giveUpTimer = 0;
      this.destroyed = false;
    }

    onClick = (event) => {
      // Never let the click reach the player (it would toggle play), and never keep keyboard focus after
      // a mouse click (a focused button would swallow YouTube's Space shortcut).
      event.stopPropagation();
      if (event.detail > 0) this.button.blur();
      this.options.onToggle(event);
    };

    start() {
      ensureStyle(this.container.ownerDocument);
      this.attempt();
      if (this.mounted || this.destroyed || typeof MutationObserver === 'undefined') return;
      this.observer = new MutationObserver(() => this.attempt());
      this.observer.observe(this.container, { childList: true, subtree: true });
      this.giveUpTimer = setTimeout(() => {
        this.giveUpTimer = 0;
        if (!this.mounted) {
          this.observer?.disconnect();
          this.observer = null;
          this.options.onMountChange?.(false);
        }
      }, GIVE_UP_MS);
    }

    /** Put the button into the control bar if it is not there. @returns {boolean} mounted */
    attempt() {
      if (this.destroyed) return false;
      const controls = this.container.querySelector(CONTROLS);
      if (!controls) {
        this.setMounted(false);
        return false;
      }
      if (this.button.parentNode !== controls) {
        const settings = controls.querySelector(SETTINGS);
        controls.insertBefore(this.button, settings && settings.parentNode === controls ? settings : controls.firstChild);
        this.watch(controls);
      }
      this.setMounted(true);
      return true;
    }

    /** Narrow the observer to the bar and its parent: no subtree, so it is nearly free. */
    watch(controls) {
      if (this.giveUpTimer) {
        clearTimeout(this.giveUpTimer);
        this.giveUpTimer = 0;
      }
      if (typeof MutationObserver === 'undefined') return;
      this.observer?.disconnect();
      this.observer = new MutationObserver(() => this.attempt());
      this.observer.observe(controls, { childList: true });
      if (controls.parentNode) this.observer.observe(controls.parentNode, { childList: true });
    }

    setMounted(value) {
      if (this.mounted === value) return;
      this.mounted = value;
      this.options.onMountChange?.(value);
    }

    setLabel(text) {
      this.button.setAttribute('aria-label', text);
      this.button.title = text;
    }

    setExpanded(open) {
      this.button.setAttribute('aria-expanded', String(open));
    }

    destroy() {
      this.destroyed = true;
      if (this.giveUpTimer) clearTimeout(this.giveUpTimer);
      this.giveUpTimer = 0;
      this.observer?.disconnect();
      this.observer = null;
      this.button.removeEventListener('click', this.onClick);
      this.button.remove();
      this.mounted = false;
    }
  }

  return { PlayerButton, createPlayerGlyph: createGlyph };
});
