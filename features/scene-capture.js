/**
 * Scene capture — PolyLingo 0.4
 *
 * Takes the picture and the sound of the scene being watched, for `scene-media.js`.
 *   - Picture: the current video frame drawn on a canvas (480 px wide, JPEG).
 *   - Sound: the scene is played once and its audio recorded with `MediaRecorder` from `video.captureStream()`.
 *     That is the only way to get the audio of a stream the page plays through Media Source Extensions; it needs the
 *     scene to play in real time, so it takes as long as the scene lasts (2 to 12 seconds, never more).
 *
 * Playback is always put back as it was: position, paused or playing, speed. If the learner moves on (another video,
 * another page) the recording is dropped. If the browser cannot capture (no `captureStream`, no `MediaRecorder`, a
 * protected video, a canvas it will not read) the function returns an empty result and the item is saved without
 * media: nothing here may fail a save.
 *
 * These functions need a real video element and recorder, so they are tested with fakes (tests/scene-capture.test.js)
 * and have to be tried in a real browser too.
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

  const MIME_TYPES = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'];
  const MAX_IMAGE_CHARS = 150_000;
  const MAX_AUDIO_BYTES = 200_000;
  const MAX_SECONDS = 12;
  const POLL_MS = 40;

  /**
   * @param {HTMLVideoElement} video
   * @param {{maxWidth?:number, quality?:number, createCanvas?:()=>HTMLCanvasElement}} [options]
   * @returns {string} a JPEG data URL, or '' when the frame cannot be read
   */
  function captureFrame(video, { maxWidth = 480, quality = 0.7, createCanvas = () => document.createElement('canvas') } = {}) {
    try {
      if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return '';
      const scale = Math.min(1, maxWidth / video.videoWidth);
      const canvas = createCanvas();
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
      const context = canvas.getContext('2d');
      if (!context) return '';
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const url = canvas.toDataURL('image/jpeg', quality);
      return url.startsWith('data:image/jpeg;base64,') && url.length <= MAX_IMAGE_CHARS ? url : '';
    } catch {
      return ''; // a tainted canvas, a protected video
    }
  }

  const once = (target, type, ms) =>
    new Promise(/** @type {(resolve:(value?:unknown)=>void)=>void} */ ((resolve) => {
      const done = () => { clearTimeout(timer); target.removeEventListener(type, done); resolve(); };
      const timer = setTimeout(done, ms);
      target.addEventListener(type, done, { once: true });
    }));

  async function toDataUrl(blob, fallbackType) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return `data:${blob.type || fallbackType};base64,${btoa(binary)}`;
  }

  /**
   * Plays the scene `start`..`end` (seconds on the video clock) once and records its sound.
   * @param {HTMLVideoElement & {captureStream?:()=>MediaStream}} video `captureStream` is not in every DOM typing
   * @param {{start:number, end:number, aborted?:()=>boolean, env?:{MediaRecorder?:any, MediaStream?:any}}} options
   * @returns {Promise<string>} an audio data URL, or '' when nothing could be recorded
   */
  async function recordSceneAudio(video, { start, end, aborted = () => false, env = {} }) {
    const Recorder = env.MediaRecorder ?? globalThis.MediaRecorder;
    const Stream = env.MediaStream ?? globalThis.MediaStream;
    const length = end - start;
    if (!Recorder || !Stream || typeof video?.captureStream !== 'function' || !(length > 0) || length > MAX_SECONDS) return '';
    const mime = MIME_TYPES.find((type) => Recorder.isTypeSupported?.(type));
    if (!mime) return '';
    const before = { time: video.currentTime, paused: video.paused, rate: video.playbackRate };
    let recorder = null;
    try {
      video.playbackRate = 1;
      video.currentTime = start;
      await once(video, 'seeked', 2000);
      if (aborted()) return '';
      await video.play();
      // The audio tracks of a stream played through MSE appear once playback has started.
      const tracks = video.captureStream().getAudioTracks();
      if (tracks.length === 0) return '';
      recorder = new Recorder(new Stream(tracks), { mimeType: mime, audioBitsPerSecond: 48_000 });
      /** @type {Blob[]} */ const chunks = [];
      recorder.ondataavailable = (event) => { if (event.data?.size > 0) chunks.push(event.data); };
      const stopped = new Promise(/** @type {(resolve:(value?:unknown)=>void)=>void} */ ((resolve) => { recorder.onstop = resolve; recorder.onerror = resolve; }));
      recorder.start();
      const deadline = Date.now() + (length + 1.5) * 1000;
      while (!aborted() && video.currentTime < end - 0.03 && Date.now() < deadline) await new Promise((r) => setTimeout(r, POLL_MS));
      if (recorder.state !== 'inactive') recorder.stop();
      await stopped;
      if (aborted() || chunks.length === 0) return '';
      const blob = new Blob(chunks, { type: recorder.mimeType || mime });
      return blob.size > 0 && blob.size <= MAX_AUDIO_BYTES ? await toDataUrl(blob, mime) : '';
    } catch (error) {
      console.error('[PolyLingo] the scene sound could not be recorded', error);
      return '';
    } finally {
      try {
        if (recorder && recorder.state !== 'inactive') recorder.stop();
        if (before.paused) video.pause();
        video.currentTime = before.time;
        video.playbackRate = before.rate;
      } catch {
        /* the video may be gone */
      }
    }
  }

  return { captureFrame, recordSceneAudio };
});
