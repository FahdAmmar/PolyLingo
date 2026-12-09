/**
 * Video clock — PolyLingo 0.1.2
 *
 * "What time is the video at?" answered at the moment a frame is shown, not a quarter of a second later.
 *
 * Why it exists: the `timeupdate` event of a <video> fires only about four times a second, so a subtitle
 * driven by it appears up to 250 ms after its time in the SRT file and disappears just as late. This
 * clock reports the time of every presented frame instead:
 *
 *   playing   requestVideoFrameCallback (the exact media time of the frame on screen), or
 *             requestAnimationFrame + currentTime where the browser has no frame callback
 *   otherwise (paused, seeking, rate change, ...)  one report straight from the media events
 *
 * `onTime` is called with the video time in seconds. It must be cheap and idempotent (the caller compares
 * the cue index before touching the DOM); nothing runs while the video is paused or the clock is stopped.
 *
 * Classic script (extension pages) and CommonJS module, so it is unit-tested in Node with a fake video.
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

  /** Media events after which the time can have changed without a new frame being presented. */
  const SYNC_EVENTS = ['seeking', 'seeked', 'timeupdate', 'play', 'playing', 'pause', 'ratechange', 'waiting', 'loadedmetadata', 'emptied', 'ended'];

  /**
   * @param {HTMLVideoElement} video
   * @param {(seconds:number)=>void} onTime
   * @param {{requestFrame?:(cb:()=>void)=>number, cancelFrame?:(id:number)=>void}} [options]
   *   animation-frame functions used when the video has no `requestVideoFrameCallback` (tests inject fakes)
   * @returns {{start:()=>void, stop:()=>void, readonly running:boolean}}
   */
  function createVideoClock(video, onTime, options = {}) {
    const requestFrame = options.requestFrame ?? ((cb) => globalThis.requestAnimationFrame(cb));
    const cancelFrame = options.cancelFrame ?? ((id) => globalThis.cancelAnimationFrame(id));
    /** @type {AbortController|null} */
    let abort = null;
    let handle = 0;
    let frameKind = '';

    const hasFrameCallback = () => typeof video.requestVideoFrameCallback === 'function';

    function cancelLoop() {
      if (!handle) return;
      if (frameKind === 'video') video.cancelVideoFrameCallback?.(handle);
      else cancelFrame(handle);
      handle = 0;
    }

    function loop() {
      if (!abort || handle || video.paused || video.ended) return;
      if (hasFrameCallback()) {
        frameKind = 'video';
        handle = video.requestVideoFrameCallback((_now, metadata) => {
          handle = 0;
          const mediaTime = metadata?.mediaTime;
          onTime(Number.isFinite(mediaTime) ? /** @type {number} */ (mediaTime) : video.currentTime);
          loop();
        });
      } else {
        frameKind = 'animation';
        handle = requestFrame(() => {
          handle = 0;
          onTime(video.currentTime);
          loop();
        });
      }
    }

    function handleEvent() {
      onTime(video.currentTime);
      // A seek or rate change can leave a frame callback aimed at the old position: start over.
      cancelLoop();
      loop();
    }

    return {
      get running() {
        return abort !== null;
      },
      start() {
        if (abort) return;
        abort = new AbortController();
        for (const type of SYNC_EVENTS) video.addEventListener(type, handleEvent, { signal: abort.signal });
        handleEvent();
      },
      stop() {
        cancelLoop();
        abort?.abort();
        abort = null;
      },
    };
  }

  return { createVideoClock, VIDEO_CLOCK_EVENTS: SYNC_EVENTS };
});
