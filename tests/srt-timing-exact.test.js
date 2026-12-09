'use strict';
/**
 * Exact subtitle timing (PolyLingo 0.1.2) — the file's times are the video's times.
 *   1. the reader: milliseconds exact, no cue lost to a blank-looking separator, starts never moved
 *   2. the video clock: the scene changes on the very frame whose time reaches the cue, not 250 ms later
 *   3. export → import round trip: what PolyLingo writes, it reads back to the same millisecond
 * Run with:  node --test tests/srt-timing-exact.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const { parseSubtitles } = require('../features/subtitle-parse.js');
const { buildTimeline } = require('../features/scene-timeline.js');
const { createVideoClock } = require('../features/video-clock.js');
const { buildSrt, formatSrtTime } = require('../features/export-srt.js');

const ms = (seconds) => Math.round(seconds * 1000);

// ---- 1. the reader ---------------------------------------------------------------------

test('reader: every time is the exact decimal of the file (integer milliseconds, one division)', () => {
  const { cues } = parseSubtitles('1\n00:04:16,500 --> 00:04:18,001\nA\n\n2\n01:02:03,007 --> 01:02:04,999\nB\n\n3\n00:00:00,010 --> 00:00:00,020\nC\n');
  assert.deepEqual(cues.map((c) => [c.startTime, c.endTime]), [[256.5, 258.001], [0.01, 0.02], [3723.007, 3724.999]].sort((a, b) => a[0] - b[0]));
  // Strict equality with the decimal literal — not "close to".
  assert.equal(cues.find((c) => c.text === 'B').startTime, 3723.007);
});

test('reader: a separator line that only holds spaces or tabs does not swallow the next cue', () => {
  const file = '1\r\n00:00:01,000 --> 00:00:02,000\r\nFirst\r\n \r\n2\r\n00:00:03,000 --> 00:00:04,000\r\nSecond\r\n\t\r\n3\r\n00:00:05,000 --> 00:00:06,000\r\nThird\r\n';
  const { cues } = parseSubtitles(file);
  assert.deepEqual(cues.map((c) => [c.startTime, c.text]), [[1, 'First'], [3, 'Second'], [5, 'Third']]);
});

test('reader: cues with no separator line at all are still separate cues, and the index number is not text', () => {
  const { cues } = parseSubtitles('1\n00:00:01,000 --> 00:00:02,000\nFirst line\nsecond line\n2\n00:00:03,000 --> 00:00:04,000\nNext\n3\n00:00:05,000 --> 00:00:06,000\nLast');
  assert.deepEqual(cues.map((c) => [c.startTime, c.text]), [[1, 'First line\nsecond line'], [3, 'Next'], [5, 'Last']]);
});

test('reader: a cue whose own text is a number keeps it', () => {
  const { cues } = parseSubtitles('1\n00:00:01,000 --> 00:00:02,000\n42\n\n2\n00:00:03,000 --> 00:00:04,000\nok\n');
  assert.equal(cues[0].text, '42');
});

test('reader: WebVTT NOTE and STYLE blocks that contain an arrow are skipped, not read as cues', () => {
  const vtt = 'WEBVTT\n\nNOTE this was 00:00:01.000 --> 00:00:02.000 before\nand continues\n\nSTYLE\n::cue { color: red }\n\n00:00:05.000 --> 00:00:06.000\nReal\n';
  const { cues } = parseSubtitles(vtt);
  assert.deepEqual(cues.map((c) => [c.startTime, c.text]), [[5, 'Real']]);
});

test('reader: start times are never moved — only an overlapping END is trimmed to the next start', () => {
  const { cues } = parseSubtitles('1\n00:00:01,000 --> 00:00:05,000\nA\n\n2\n00:00:03,250 --> 00:00:06,000\nB\n\n3\n00:00:06,000 --> 00:00:06,000\nC\n');
  assert.deepEqual(cues.map((c) => c.startTime), [1, 3.25, 6]);
  assert.equal(cues[0].endTime, 3.25);
  assert.equal(cues[1].endTime, 6);
});

// ---- 2. the video clock ------------------------------------------------------------------

/** A video that can be driven by hand: events, frame callbacks and the clock the page would show. */
function fakeVideo({ frameCallbacks = true } = {}) {
  const target = new EventTarget();
  let nextId = 1;
  const pending = new Map();
  const video = {
    paused: true,
    ended: false,
    currentTime: 0,
    addEventListener: (...args) => target.addEventListener(...args),
    removeEventListener: (...args) => target.removeEventListener(...args),
    emit: (type) => target.dispatchEvent(new Event(type)),
    pending,
    /** Present one frame whose media time is `mediaTime`. */
    present(mediaTime) {
      const [id, callback] = [...pending][0] ?? [];
      if (id === undefined) return false;
      pending.delete(id);
      video.currentTime = mediaTime;
      callback(0, { mediaTime });
      return true;
    },
  };
  if (frameCallbacks) {
    video.requestVideoFrameCallback = (callback) => {
      pending.set(nextId, callback);
      return nextId++;
    };
    video.cancelVideoFrameCallback = (id) => pending.delete(id);
  }
  return video;
}

test('clock: while playing it reports the media time of each presented frame', () => {
  const video = fakeVideo();
  const seen = [];
  const clock = createVideoClock(video, (time) => seen.push(time));
  clock.start();
  assert.deepEqual(seen, [0], 'one report on start');
  video.paused = false;
  video.emit('play');
  assert.equal(video.pending.size, 1, 'one frame callback is waiting');
  for (const t of [0.04, 0.08, 0.12]) assert.ok(video.present(t));
  assert.deepEqual(seen.slice(-3), [0.04, 0.08, 0.12]);
  assert.equal(video.pending.size, 1, 'and the next one is already requested');
  clock.stop();
});

test('clock: it stops asking for frames when the video pauses, and reports the paused position once', () => {
  const video = fakeVideo();
  const seen = [];
  const clock = createVideoClock(video, (time) => seen.push(time));
  clock.start();
  video.paused = false;
  video.emit('play');
  video.present(1);
  video.paused = true;
  video.currentTime = 1.04;
  video.emit('pause');
  assert.equal(video.pending.size, 0, 'no frame callback while paused');
  assert.equal(seen.at(-1), 1.04);
  clock.stop();
});

test('clock: a seek reports the new position at once, even while paused', () => {
  const video = fakeVideo();
  const seen = [];
  const clock = createVideoClock(video, (time) => seen.push(time));
  clock.start();
  video.currentTime = 256.5;
  video.emit('seeking');
  assert.equal(seen.at(-1), 256.5);
  clock.stop();
});

test('clock: without requestVideoFrameCallback it falls back to animation frames', () => {
  const video = fakeVideo({ frameCallbacks: false });
  const frames = [];
  const seen = [];
  const clock = createVideoClock(video, (time) => seen.push(time), {
    requestFrame: (callback) => frames.push(callback),
    cancelFrame: () => {},
  });
  clock.start();
  video.paused = false;
  video.emit('play');
  assert.equal(frames.length, 1);
  video.currentTime = 2.5;
  frames.shift()();
  assert.equal(seen.at(-1), 2.5);
  assert.equal(frames.length, 1, 'keeps going while playing');
  clock.stop();
});

test('clock: stop() cancels the waiting frame and removes every listener', () => {
  const video = fakeVideo();
  const seen = [];
  const clock = createVideoClock(video, (time) => seen.push(time));
  clock.start();
  video.paused = false;
  video.emit('play');
  clock.stop();
  assert.equal(video.pending.size, 0);
  assert.equal(clock.running, false);
  const count = seen.length;
  video.emit('seeking');
  video.emit('play');
  assert.equal(seen.length, count, 'nothing is reported after stop');
});

test('clock: the scene flips on the first frame at or after the cue time (≤ one frame), never 250 ms late', () => {
  const cues = [
    { id: 0, startTime: 4.16, endTime: 4.19, text: 'Guten Tag, was möchten Sie?' },
    { id: 1, startTime: 4.19, endTime: 4.23, text: 'Ich hätte gern einen Kaffee.' },
  ];
  const timeline = buildTimeline({ primary: cues, secondary: [] });
  const video = fakeVideo();
  let index = -1;
  const changes = [];
  const clock = createVideoClock(video, (time) => {
    const next = timeline.indexAt(time);
    if (next !== index) {
      index = next;
      changes.push({ at: time, index: next });
    }
  });
  clock.start();
  video.paused = false;
  video.emit('play');
  const frame = 1 / 25;
  for (let n = 0; n < 125; n++) video.present(4 + n * frame); // 4.00 s … 8.96 s at 25 fps
  const first = changes.find((c) => c.index === 0);
  const second = changes.find((c) => c.index === 1);
  assert.ok(first && first.at >= 4.16 && first.at - 4.16 < frame, `first cue shown at ${first?.at}`);
  assert.ok(second && second.at >= 4.19 && second.at - 4.19 < frame, `second cue shown at ${second?.at}`);
  clock.stop();
});

// ---- 3. export → import round trip ------------------------------------------------------------

const srtCue = (id, startTime, endTime, text) => ({ id, startTime, endTime, text });
const SOURCE = [
  srtCue(0, 4.16, 4.19, 'Guten Tag, was möchten Sie?'),
  srtCue(1, 4.19, 4.231, 'Ich hätte gern einen Kaffee, bitte.'),
  srtCue(2, 256.5, 258.001, 'Still oder mit Kohlensäure?'),
  srtCue(3, 3723.007, 3724.999, 'Eine Stunde später'),
];
const pairs = (cues) => cues.map((c) => [ms(c.startTime), ms(c.endTime), c.text]);

test('round trip: one language, no offset — every start and end comes back to the same millisecond', () => {
  const srt = buildSrt({ mode: 'primary', primary: { cues: SOURCE, offset: 0 }, secondary: null, scenes: [] });
  assert.equal(srt.count, SOURCE.length);
  assert.deepEqual(pairs(parseSubtitles(srt.text).cues), pairs(SOURCE));
});

test('round trip: a timing offset moves every time by exactly that offset and nothing else', () => {
  const srt = buildSrt({ mode: 'primary', primary: { cues: SOURCE, offset: 0.35 }, secondary: null, scenes: [] });
  const back = parseSubtitles(srt.text).cues;
  assert.deepEqual(back.map((c) => ms(c.startTime)), SOURCE.map((c) => ms(c.startTime) + 350));
  assert.deepEqual(back.map((c) => ms(c.endTime)), SOURCE.map((c) => ms(c.endTime) + 350));
});

test('round trip: both languages — each scene keeps the exact times of its first-language cue', () => {
  // Sentence-sized cues (a translation that starts 100 ms late still overlaps its sentence).
  const first = [srtCue(0, 4.16, 6.19, 'Guten Tag, was möchten Sie?'), srtCue(1, 6.19, 8.231, 'Ich hätte gern einen Kaffee.'), srtCue(2, 256.5, 258.001, 'Still oder mit Kohlensäure?'), srtCue(3, 3723.007, 3724.999, 'Eine Stunde später')];
  const second = first.map((c) => srtCue(c.id, c.startTime + 0.1, c.endTime + 0.1, `AR ${c.text}`));
  const timeline = buildTimeline({ primary: first, secondary: second });
  const srt = buildSrt({ mode: 'both', scenes: timeline.scenes, primary: null, secondary: null });
  const back = parseSubtitles(srt.text).cues;
  assert.deepEqual(back.map((c) => [ms(c.startTime), ms(c.endTime)]), first.map((c) => [ms(c.startTime), ms(c.endTime)]));
  assert.ok(back.every((c, i) => c.text === `${first[i].text}\nAR ${first[i].text}`), 'the translation sits under its sentence');
});

test('round trip: formatSrtTime and the reader are inverse for every millisecond of a long video', () => {
  for (const total of [0, 1, 999, 1000, 59999, 60000, 3599999, 3600000, 36000001, 359999999]) {
    const text = formatSrtTime(total / 1000);
    const { cues } = parseSubtitles(`1\n${text} --> ${formatSrtTime(total / 1000 + 1)}\nx\n`);
    assert.equal(ms(cues[0].startTime), total, `${text}`);
  }
});
