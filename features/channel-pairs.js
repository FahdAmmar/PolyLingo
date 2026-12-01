/**
 * Language pair per channel — PolyLingo 0.1
 *
 * A learner who watches a German channel with English subtitles and a French channel with Arabic
 * subtitles should not have to swap the pair by hand every time.
 *
 *  - When the page reports a video's channel, the pair last used on that channel is restored.
 *  - When the learner changes the pair while on a channel, that pair is remembered for it.
 *  - Nothing is guessed: a channel without a remembered pair keeps whatever pair is active.
 *  - Only the visible tab acts. A background tab must neither switch the pair under the learner's feet
 *    nor take the blame for a change made in another tab (storage events reach every open tab).
 *    A restore that arrives while the tab is hidden waits until it becomes visible.
 *
 * The tracker only listens to what the page already reports (`polylingo:from-main`, one tracklist
 * message per video) and to `polylingo.settings` changes; it does not touch the player. The
 * remembered pairs are a small LRU map in chrome.storage.local (`polylingo.channels`, 300 entries).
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

  const CHANNELS_KEY = 'polylingo.channels';
  const SETTINGS_KEY = 'polylingo.settings';
  const MAX_CHANNELS = 300;
  const CHANNEL_ID = /^UC[\w-]{22}$/;
  const LANG = /^[a-zA-Z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,2}$/;
  const SELF_WRITE_MS = 3000;

  function sanitizeChannelMap(raw) {
    const out = {};
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return out;
    for (const id of Object.keys(raw)) {
      const e = raw[id];
      if (!CHANNEL_ID.test(id) || typeof e !== 'object' || e === null || !LANG.test(e.p) || !LANG.test(e.s)) continue;
      out[id] = { p: e.p, s: e.s, t: typeof e.t === 'number' && Number.isFinite(e.t) ? e.t : 0 };
    }
    return out;
  }

  function remember(map, id, primary, secondary, now) {
    const next = { ...map, [id]: { p: primary, s: secondary, t: now } };
    const ids = Object.keys(next);
    if (ids.length > MAX_CHANNELS) {
      ids.sort((a, b) => next[a].t - next[b].t);
      for (const old of ids.slice(0, ids.length - MAX_CHANNELS)) delete next[old];
    }
    return next;
  }

  /** The channel id out of the page's tracklist message, or null. */
  function channelFromMessage(detail) {
    try {
      const message = typeof detail === 'string' && detail.length < 4e6 ? JSON.parse(detail) : null;
      const id = message?.type === 'tracklist' ? message.data?.channelId : undefined;
      return typeof id === 'string' && CHANNEL_ID.test(id) ? id : null;
    } catch {
      return null;
    }
  }

  /**
   * @param {{doc:any, local:any, sync:any, onChanged:any, enabled:()=>boolean, now?:()=>number}} deps
   */
  function createChannelPairTracker({ doc, local, sync, onChanged, enabled, now = Date.now }) {
    const visible = () => doc.visibilityState !== 'hidden';
    const abort = new AbortController();
    let channel = null;
    let applying = null;
    let queue = Promise.resolve();
    const enqueue = (task) => {
      queue = queue.then(task).catch((error) => console.error('[PolyLingo] channel pairs', error));
      return queue;
    };

    const loadMap = async () => sanitizeChannelMap((await local.get(CHANNELS_KEY))[CHANNELS_KEY]);

    const restore = (id) => {
      if (!enabled()) return;
      enqueue(async () => {
        const preset = (await loadMap())[id];
        if (!preset || channel !== id || !visible()) return;
        const raw = (await sync.get(SETTINGS_KEY))[SETTINGS_KEY];
        if (typeof raw !== 'object' || raw === null) return;
        if (raw.primaryLanguage === preset.p && raw.secondaryLanguage === preset.s) return;
        applying = { p: preset.p, s: preset.s, until: now() + SELF_WRITE_MS };
        await sync.set({ [SETTINGS_KEY]: { ...raw, primaryLanguage: preset.p, secondaryLanguage: preset.s } });
      });
    };

    doc.addEventListener('polylingo:from-main', (event) => {
      const id = channelFromMessage(event.detail);
      if (id === null) return;
      channel = id;
      if (visible()) restore(id);
    }, { signal: abort.signal });
    // A tab opened in the background restores its channel's pair when the learner gets to it.
    doc.addEventListener('visibilitychange', () => {
      if (visible() && channel !== null) restore(channel);
    }, { signal: abort.signal });

    // A new page: until it reports its channel, pair changes belong to nobody.
    doc.addEventListener('yt-navigate-start', () => { channel = null; }, { signal: abort.signal });

    const onStorage = (changes, area) => {
      const change = area === 'sync' ? changes[SETTINGS_KEY] : undefined;
      const next = change?.newValue;
      if (!change || typeof next !== 'object' || next === null || channel === null || !enabled() || !visible()) return;
      if (!LANG.test(next.primaryLanguage) || !LANG.test(next.secondaryLanguage)) return;
      const before = change.oldValue;
      if (before && before.primaryLanguage === next.primaryLanguage && before.secondaryLanguage === next.secondaryLanguage) return;
      if (applying && now() < applying.until && applying.p === next.primaryLanguage && applying.s === next.secondaryLanguage) {
        applying = null;
        return;
      }
      const id = channel;
      enqueue(async () => {
        await local.set({ [CHANNELS_KEY]: remember(await loadMap(), id, next.primaryLanguage, next.secondaryLanguage, now()) });
      });
    };
    onChanged.addListener(onStorage);

    return {
      dispose() {
        abort.abort();
        onChanged.removeListener(onStorage);
      },
      flush: () => queue,
    };
  }

  return { CHANNELS_KEY, sanitizeChannelMap, rememberChannelPair: remember, channelFromMessage, createChannelPairTracker };
});
