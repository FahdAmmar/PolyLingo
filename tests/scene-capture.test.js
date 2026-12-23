'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { captureFrame, recordSceneAudio } = require('../features/scene-capture.js');
const { sanitizeMedia } = require('../features/scene-media.js');

function fakeVideo({ audioTracks = 1, hasCapture = true, pausedAtStart = true, time = 40, tickEvery = 0.25 } = {}) {
  const listeners = {};
  const v = {
    paused: pausedAtStart, playbackRate: 1.5, readyState: 4, videoWidth: 1280, videoHeight: 720, log: [],
    _t: time, playing: false,
    get currentTime() { if (this.playing) this._t += tickEvery; return this._t; },
    set currentTime(x) { this._t = x; this.log.push(['seek', x]); setTimeout(() => (listeners.seeked ?? []).forEach((f) => f()), 1); },
    addEventListener(type, f) { (listeners[type] ??= []).push(f); },
    removeEventListener(type, f) { listeners[type] = (listeners[type] ?? []).filter((x) => x !== f); },
    async play() { this.paused = false; this.playing = true; this.log.push(['play']); },
    pause() { this.paused = true; this.playing = false; this.log.push(['pause']); },
  };
  if (hasCapture) v.captureStream = () => ({ getAudioTracks: () => Array.from({ length: audioTracks }, () => ({})) });
  return v;
}
class FakeStream { constructor(tracks) { this.tracks = tracks; } }
function fakeRecorderClass({ size = 3000, type = 'audio/webm;codecs=opus', supported = ['audio/webm;codecs=opus'] } = {}) {
  return class FakeRecorder {
    static isTypeSupported(t) { return supported.includes(t); }
    constructor(stream, options) { this.stream = stream; this.options = options; this.state = 'inactive'; this.mimeType = type; FakeRecorder.last = this; }
    start() { this.state = 'recording'; }
    stop() { if (this.state === 'inactive') return; this.state = 'inactive'; this.ondataavailable?.({ data: new Blob([new Uint8Array(size).fill(7)], { type }) }); setTimeout(() => this.onstop?.(), 1); }
  };
}

test('captureFrame draws the frame at 480 px and returns a JPEG data URL; anything unreadable gives an empty string', () => {
  const drawn = [];
  const canvas = { getContext: () => ({ drawImage: (...a) => drawn.push(a.slice(1)) }), toDataURL: (type, q) => `data:${type};base64,QUJD#${q}`.replace('#', '') };
  const out = captureFrame(fakeVideo(), { createCanvas: () => canvas });
  assert.match(out, /^data:image\/jpeg;base64,QUJD/);
  assert.deepEqual([canvas.width, canvas.height], [480, 270]);
  assert.deepEqual(drawn[0], [0, 0, 480, 270]);
  assert.equal(captureFrame({ ...fakeVideo(), readyState: 1 }, { createCanvas: () => canvas }), '');
  assert.equal(captureFrame({ ...fakeVideo(), videoWidth: 0 }, { createCanvas: () => canvas }), '');
  assert.equal(captureFrame(fakeVideo(), { createCanvas: () => ({ getContext: () => ({ drawImage() { throw new Error('tainted'); } }) }) }), '');
  assert.equal(captureFrame(fakeVideo(), { createCanvas: () => ({ getContext: () => null }) }), '');
  assert.equal(captureFrame(fakeVideo(), { createCanvas: () => ({ getContext: () => ({ drawImage() {} }), toDataURL: () => 'data:image/png;base64,AA' }) }), '');
  assert.equal(captureFrame(null), '');
  const small = { ...fakeVideo(), videoWidth: 320, videoHeight: 180 };
  captureFrame(small, { createCanvas: () => canvas });
  assert.equal(canvas.width, 320, 'a small video is not enlarged');
});

test('recordSceneAudio plays the scene once, records it, and puts playback back as it was', async () => {
  const video = fakeVideo();
  const Recorder = fakeRecorderClass();
  const url = await recordSceneAudio(video, { start: 10, end: 11, env: { MediaRecorder: Recorder, MediaStream: FakeStream } });
  assert.match(url, /^data:audio\/webm;codecs=opus;base64,/);
  assert.notEqual(sanitizeMedia({ audio: url }), null, 'what is recorded passes the sanitizer that reads it back');
  assert.deepEqual(video.log[0], ['seek', 10]);
  assert.deepEqual(video.log.at(-1), ['seek', 40], 'back where it was');
  assert.ok(video.log.some((x) => x[0] === 'pause'), 'it was paused, so it is paused again');
  assert.equal(video.playbackRate, 1.5);
  assert.equal(Recorder.last.options.mimeType, 'audio/webm;codecs=opus');
});

test('a video that was playing keeps playing', async () => {
  const video = fakeVideo({ pausedAtStart: false });
  await recordSceneAudio(video, { start: 5, end: 5.6, env: { MediaRecorder: fakeRecorderClass(), MediaStream: FakeStream } });
  assert.ok(!video.log.some((x) => x[0] === 'pause'));
  assert.deepEqual(video.log.at(-1), ['seek', 40]);
});

test('nothing is recorded, and playback is restored, when the browser cannot or the clip is unusable', async () => {
  const env = { MediaRecorder: fakeRecorderClass(), MediaStream: FakeStream };
  assert.equal(await recordSceneAudio(fakeVideo({ hasCapture: false }), { start: 1, end: 2, env }), '');
  assert.equal(await recordSceneAudio(fakeVideo(), { start: 1, end: 2, env: { MediaRecorder: undefined, MediaStream: FakeStream } }), '');
  assert.equal(await recordSceneAudio(fakeVideo(), { start: 1, end: 2, env: { MediaRecorder: fakeRecorderClass({ supported: [] }), MediaStream: FakeStream } }), '');
  assert.equal(await recordSceneAudio(fakeVideo(), { start: 2, end: 1, env }), '', 'empty range');
  assert.equal(await recordSceneAudio(fakeVideo(), { start: 0, end: 60, env }), '', 'longer than 12 seconds');
  const silent = fakeVideo({ audioTracks: 0 });
  assert.equal(await recordSceneAudio(silent, { start: 1, end: 2, env }), '', 'no audio track (a protected video)');
  assert.deepEqual(silent.log.at(-1), ['seek', 40]);
  const big = fakeVideo();
  assert.equal(await recordSceneAudio(big, { start: 1, end: 2, env: { MediaRecorder: fakeRecorderClass({ size: 300_000 }), MediaStream: FakeStream } }), '', 'too large');
  assert.deepEqual(big.log.at(-1), ['seek', 40]);
});

test('if the learner moves on, the recording is dropped and playback is restored', async () => {
  const video = fakeVideo({ tickEvery: 0.01 });
  let calls = 0;
  const url = await recordSceneAudio(video, { start: 10, end: 12, aborted: () => ++calls > 4, env: { MediaRecorder: fakeRecorderClass(), MediaStream: FakeStream } });
  assert.equal(url, '');
  assert.deepEqual(video.log.at(-1), ['seek', 40]);
});

test('an error inside the browser APIs is logged, never thrown, and playback is restored', async () => {
  const original = console.error;
  console.error = () => {};
  try {
    const video = fakeVideo();
    video.play = async () => { throw new Error('NotAllowedError'); };
    assert.equal(await recordSceneAudio(video, { start: 1, end: 2, env: { MediaRecorder: fakeRecorderClass(), MediaStream: FakeStream } }), '');
    assert.deepEqual(video.log.at(-1), ['seek', 40]);
  } finally {
    console.error = original;
  }
});
