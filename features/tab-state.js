/**
 * Per-tab on/off — PolyLingo 0.1.3
 *
 * Before 0.1.3 the toolbar switch wrote `enabled` into the shared settings (chrome.storage.sync), and every
 * open YouTube tab listens to that key — so pausing the extension for one video paused it everywhere.
 *
 * Now the switch belongs to the tab:
 *  - Each tab has an optional override: `true`, `false`, or `null` (no override — follow the shared default).
 *  - The tab runs with `override ?? shared.enabled`. The shared `enabled` (Settings → "Enable dual
 *    subtitles") stays what it was: the default for every tab.
 *  - Asking a tab for the state the default already has stores nothing (the override is cleared), so a
 *    later change of the default still reaches that tab.
 *  - Changing the shared default itself is an "everywhere" decision: tabs drop their override then.
 *  - The override lives in chrome.storage.session under the tab's id, written by the service worker (a
 *    content script does not know its own tab id, and cannot read session storage). It survives a reload
 *    and YouTube's in-page navigation, and is gone when the tab closes or the browser restarts.
 *
 * The pure functions below have no browser dependency; `createTabState` is the content script's small
 * client for the worker and takes its transport as an argument so it can be tested.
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

  const TAB_KEY_PREFIX = 'polylingo.tab.';
  /** Content script → worker, and popup → content script. */
  const TAB_MESSAGES = Object.freeze({
    get: 'polylingo/tab-get',
    set: 'polylingo/tab-set',
    setFromPopup: 'polylingo/set-tab-enabled',
  });
  /** A worker that is slow to wake up must not keep subtitles from starting. */
  const WORKER_TIMEOUT_MS = 1500;

  /** @param {unknown} value @returns {boolean|null} a real boolean, otherwise "no override" */
  function sanitizeTabOverride(value) {
    return typeof value === 'boolean' ? value : null;
  }

  /** The state a tab runs with. */
  function resolveTabEnabled(sharedEnabled, override) {
    const own = sanitizeTabOverride(override);
    return own === null ? Boolean(sharedEnabled) : own;
  }

  /** What to store when the learner asks for `wanted` in this tab: nothing, if the default already says so. */
  function nextTabOverride(sharedEnabled, wanted) {
    return Boolean(wanted) === Boolean(sharedEnabled) ? null : Boolean(wanted);
  }

  /** The override to keep after the shared default changed from `before` to `after`: none — the change is for every tab. */
  function reconcileTabOverride(before, after, override) {
    return Boolean(before) === Boolean(after) ? sanitizeTabOverride(override) : null;
  }

  /** The settings one tab runs with: the shared settings with `enabled` replaced by the tab's own state. */
  function applyTabOverride(settings, override) {
    const enabled = resolveTabEnabled(settings.enabled, override);
    return enabled === settings.enabled ? settings : { ...settings, enabled };
  }

  /** The session-storage key of a tab, or null for anything that is not a tab id. */
  function tabStorageKey(tabId) {
    return Number.isInteger(tabId) && tabId >= 0 ? `${TAB_KEY_PREFIX}${tabId}` : null;
  }

  /** One message to the service worker; never throws, resolves `undefined` when nothing answers. */
  function sendToWorker(message) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(message, (response) => resolve(chrome.runtime.lastError ? undefined : response));
      } catch {
        resolve(undefined);
      }
    });
  }

  function withTimeout(promise, ms) {
    let timer;
    const timeout = new Promise((resolve) => {
      timer = setTimeout(() => resolve(undefined), ms);
    });
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
  }

  /**
   * The content script's view of this tab's override.
   * @param {(message: object) => Promise<any>} [send]
   * @param {{ timeoutMs?: number }} [options]
   */
  function createTabState(send = sendToWorker, { timeoutMs = WORKER_TIMEOUT_MS } = {}) {
    return {
      /** The stored override (`true`, `false` or `null`). Never rejects and never waits longer than `timeoutMs`. */
      async load() {
        try {
          const reply = await withTimeout(send({ type: TAB_MESSAGES.get }), timeoutMs);
          return reply && reply.ok === true ? sanitizeTabOverride(reply.enabled) : null;
        } catch {
          return null;
        }
      },
      /** Store the override (`null` clears it). Best effort: the tab already runs with the new state. */
      async save(override) {
        try {
          const reply = await send({ type: TAB_MESSAGES.set, enabled: sanitizeTabOverride(override) });
          return Boolean(reply && reply.ok === true);
        } catch {
          return false;
        }
      },
    };
  }

  return {
    TAB_KEY_PREFIX,
    TAB_MESSAGES,
    sanitizeTabOverride,
    resolveTabEnabled,
    nextTabOverride,
    reconcileTabOverride,
    applyTabOverride,
    tabStorageKey,
    createTabState,
  };
});
