'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../features/scene-timeline.js');

const cue = (id, start, end, text) => ({ id, startTime: start, endTime: end, text });

test('groups continuous fragments and splits on a real pause', () => {
  const cues = [cue(0, 0, 2, 'so today we are going'), cue(1, 2, 4, 'to talk about coffee'), cue(2, 6, 8, 'it comes from many places'), cue(3, 8, 10, 'around the world')];
  const groups = T.segmentAutoCues(cues);
  assert.deepEqual(groups.map((g) => [g.startTime, g.endTime, g.text, g.members]), [
    [0, 4, 'so today we are going to talk about coffee', [0, 1]],
    [6, 10, 'it comes from many places around the world', [2, 3]],
  ]);
});

test('splits at sentence punctuation when the track has some', () => {
  const groups = T.segmentAutoCues([cue(0, 0, 2, 'Good morning.'), cue(1, 2, 4, 'What would you like to order?'), cue(2, 4, 6, 'A coffee please')]);
  assert.deepEqual(groups.map((g) => g.members), [[0], [1], [2]]);
});

test('never builds a scene longer than the limits, even without pauses', () => {
  const cues = Array.from({ length: 12 }, (_, i) => cue(i, i * 2, i * 2 + 2, `word${i} word${i} word${i}`));
  const groups = T.segmentAutoCues(cues);
  assert.ok(groups.length > 1);
  for (const g of groups) {
    assert.ok(g.endTime - g.startTime <= 10 + 2, `scene of ${g.endTime - g.startTime}s`);
    assert.ok(g.text.length <= 160);
  }
  assert.deepEqual(groups.flatMap((g) => g.members), cues.map((c) => c.id), 'every fragment lands in exactly one scene, in order');
});

test('a tiny leftover joins the scene before it', () => {
  const groups = T.segmentAutoCues([cue(0, 0, 3, 'this is a rather long fragment'), cue(1, 3.9, 4.5, 'yes')]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].text, 'this is a rather long fragment yes');
});

test('does not change the input cues', () => {
  const cues = [cue(0, 0, 2, 'a b c d e f g'), cue(1, 2, 3, 'h i j')];
  const copy = JSON.stringify(cues);
  T.segmentAutoCues(cues);
  assert.equal(JSON.stringify(cues), copy);
});

test('buildTimeline with primaryAuto: one scene per group, every member cue finds it', () => {
  const primary = [cue(0, 0, 2, 'so today we are going'), cue(1, 2, 4, 'to talk about coffee'), cue(2, 6, 8, 'next topic is tea okay')];
  const secondary = [cue(10, 0.2, 3.9, 'heute sprechen wir über Kaffee'), cue(11, 6.1, 7.9, 'als nächstes Tee')];
  const timeline = T.buildTimeline({ primary, secondary, primaryAuto: true });
  assert.equal(timeline.size, 2);
  assert.equal(timeline.scenes[0].secondary.length, 1);
  assert.equal(timeline.sceneForCues(primary[0], null), 0);
  assert.equal(timeline.sceneForCues(primary[1], null), 0, 'the second fragment of a grouped scene maps to the same scene');
  assert.equal(timeline.sceneForCues(primary[2], null), 1);
  assert.equal(timeline.sceneForCues(null, secondary[1]), 1);
});

test('buildTimeline without primaryAuto is unchanged: one scene per cue', () => {
  const primary = [cue(0, 0, 2, 'a'), cue(1, 2, 4, 'b')];
  assert.equal(T.buildTimeline({ primary, secondary: [] }).size, 2);
});
