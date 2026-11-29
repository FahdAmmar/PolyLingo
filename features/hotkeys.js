/**
 * Hotkeys — PolyLingo 0.9
 *
 * One registry for every shortcut the player menu lets the viewer change.
 *
 * Design decisions
 * - Scene keys (previous / replay / next) stay in `polylingo.settings` (chrome.storage.sync), the single
 *   source of truth shared with the options page. Everything new lives under its own key,
 *   `polylingo.hotkeys` (chrome.storage.local), for the same reason as the layout store: the options
 *   page re-saves its whole object through its own sanitizer and would drop unknown fields.
 * - Shortcuts are plain keys (no modifiers), like the existing ones. Letters and a few punctuation keys
 *   only: digits, arrows, Space and F-keys belong to YouTube or the browser.
 * - A code may belong to exactly one action across ALL PolyLingo shortcuts (scene, sentence loop,
 *   Focus-reading keys and these), and never to one of YouTube's own hotkeys.
 * - Everything read back from storage is re-validated (storage is an input boundary).
 */
(function (root, factory) {
  const api = factory(typeof require === 'function' ? require : null, root);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.PolyLingoFeatures = Object.assign(root.PolyLingoFeatures || {}, api);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (nodeRequire, root) {
  'use strict';

  // focus-prefs.js is loaded first in the extension; under Node it is required directly.
  const shared = nodeRequire ? nodeRequire('./focus-prefs.js') : root.PolyLingoFeatures;

  const HOTKEYS_KEY = 'polylingo.hotkeys';
  /** Scene shortcuts are stored in the settings object and must stay letters (the options page accepts more). */
  const SCENE_PATTERN = /^Key[A-Z]$/;
  const LOCAL_PATTERN = shared.FOCUS_KEY_PATTERN;
  const RESERVED = shared.YOUTUBE_RESERVED_CODES;

  /**
   * `store: 'settings'` actions can never be empty (the settings sanitizer needs a code);
   * `store: 'local'` actions may be unassigned (`def: null`).
   */
  const ACTIONS = Object.freeze([
    { id: 'previous', group: 'scene', store: 'settings', def: 'KeyA' },
    { id: 'replay', group: 'scene', store: 'settings', def: 'KeyS' },
    { id: 'next', group: 'scene', store: 'settings', def: 'KeyD' },
    { id: 'markStart', group: 'range', store: 'local', def: 'KeyQ' },
    { id: 'markEnd', group: 'range', store: 'local', def: 'KeyE' },
    { id: 'toggle', group: 'range', store: 'local', def: 'KeyX' },
    { id: 'clear', group: 'range', store: 'local', def: null },
    { id: 'exportPanel', group: 'tools', store: 'local', def: null },
    { id: 'focus', group: 'tools', store: 'local', def: null },
    { id: 'resetLayout', group: 'tools', store: 'local', def: null },
    { id: 'menu', group: 'tools', store: 'local', def: null },
  ]);
  const BY_ID = new Map(ACTIONS.map((action) => [action.id, action]));
  const LOCAL_IDS = ACTIONS.filter((action) => action.store === 'local').map((action) => action.id);
  const SCENE_IDS = ACTIONS.filter((action) => action.store === 'settings').map((action) => action.id);

  function isObject(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  function isLocalCode(code) {
    return typeof code === 'string' && LOCAL_PATTERN.test(code) && !RESERVED.has(code);
  }

  function defaultHotkeys() {
    const codes = {};
    for (const id of LOCAL_IDS) codes[id] = BY_ID.get(id).def;
    return { version: 1, codes };
  }

  /**
   * Missing id -> its default. `null` -> deliberately unassigned. Invalid, reserved or repeated codes are
   * dropped. An explicit code wins over somebody else's default (that default becomes unassigned).
   */
  function sanitizeHotkeys(raw) {
    const input = isObject(raw) && isObject(raw.codes) ? raw.codes : {};
    const custom = new Map();
    const taken = new Set();
    for (const id of LOCAL_IDS) {
      const value = input[id];
      if (isLocalCode(value) && !taken.has(value)) {
        custom.set(id, value);
        taken.add(value);
      }
    }
    const codes = {};
    for (const id of LOCAL_IDS) {
      if (custom.has(id)) {
        codes[id] = custom.get(id);
      } else if (input[id] === null) {
        codes[id] = null;
      } else {
        const fallback = BY_ID.get(id).def;
        codes[id] = fallback !== null && !taken.has(fallback) ? fallback : null;
        if (codes[id] !== null) taken.add(codes[id]);
      }
    }
    return { version: 1, codes };
  }

  /**
   * Every code in use as `[{ id, code }]`.
   * @param {{scene:Record<string,string>, loop?:string, focusKeys:Record<string,string>, hotkeys:{codes:Record<string,string|null>}}} context
   *   `scene` = settings.learning.shortcutCodes (previous/next/replay/loop), `focusKeys` = Focus-reading keys.
   */
  function hotkeyHolders(context) {
    const holders = [];
    const scene = isObject(context.scene) ? context.scene : {};
    for (const id of SCENE_IDS) if (typeof scene[id] === 'string') holders.push({ id, code: scene[id] });
    if (typeof scene.loop === 'string') holders.push({ id: 'loop', code: scene.loop });
    const focusKeys = isObject(context.focusKeys) ? context.focusKeys : {};
    for (const [action, code] of Object.entries(focusKeys)) if (typeof code === 'string') holders.push({ id: `focus:${action}`, code });
    const codes = isObject(context.hotkeys) && isObject(context.hotkeys.codes) ? context.hotkeys.codes : {};
    for (const id of LOCAL_IDS) if (typeof codes[id] === 'string') holders.push({ id, code: codes[id] });
    return holders;
  }

  /**
   * @returns {{ok:true}|{ok:false, reason:'invalid'|'reserved'|'duplicate', with?:string}}
   */
  function validateHotkeyAssignment(id, code, context) {
    const action = BY_ID.get(id);
    if (!action || typeof code !== 'string') return { ok: false, reason: 'invalid' };
    const pattern = action.store === 'settings' ? SCENE_PATTERN : LOCAL_PATTERN;
    if (!pattern.test(code)) return { ok: false, reason: 'invalid' };
    if (RESERVED.has(code)) return { ok: false, reason: 'reserved' };
    const other = hotkeyHolders(context).find((holder) => holder.code === code && holder.id !== id);
    return other ? { ok: false, reason: 'duplicate', with: other.id } : { ok: true };
  }

  /** The shape `bindRangeLoopKeys` reads: action -> code, unassigned actions left out. */
  function activeHotkeyCodes(hotkeys) {
    const out = {};
    for (const id of LOCAL_IDS) if (typeof hotkeys.codes[id] === 'string') out[id] = hotkeys.codes[id];
    return out;
  }

  function localArea() {
    return globalThis.chrome.storage.local;
  }

  async function loadHotkeys(area = localArea()) {
    try {
      const stored = await area.get(HOTKEYS_KEY);
      return stored[HOTKEYS_KEY] === undefined ? defaultHotkeys() : sanitizeHotkeys(stored[HOTKEYS_KEY]);
    } catch (error) {
      console.error('[PolyLingo] failed to load hotkeys', error);
      return defaultHotkeys();
    }
  }

  async function saveHotkeys(hotkeys, area = localArea()) {
    try {
      await area.set({ [HOTKEYS_KEY]: sanitizeHotkeys(hotkeys) });
      return true;
    } catch (error) {
      console.error('[PolyLingo] failed to save hotkeys', error);
      return false;
    }
  }

  /** Subscribe to changes made in another tab. Returns an unsubscribe function. */
  function watchHotkeys(callback, events = globalThis.chrome.storage.onChanged) {
    const listener = (changes, areaName) => {
      if (areaName !== 'local') return;
      const change = changes[HOTKEYS_KEY];
      if (change) callback(change.newValue === undefined ? defaultHotkeys() : sanitizeHotkeys(change.newValue));
    };
    events.addListener(listener);
    return () => events.removeListener(listener);
  }

  return {
    HOTKEYS_KEY,
    HOTKEY_ACTIONS: ACTIONS,
    HOTKEY_LOCAL_IDS: LOCAL_IDS,
    HOTKEY_SCENE_IDS: SCENE_IDS,
    defaultHotkeys,
    sanitizeHotkeys,
    hotkeyHolders,
    validateHotkeyAssignment,
    activeHotkeyCodes,
    loadHotkeys,
    saveHotkeys,
    watchHotkeys,
  };
});
