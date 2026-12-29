'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const { createVideoPopup, popupSceneAt } = require('../features/video-popup.js');

const scenes = [{ startTime: 0, endTime: 2, primary: { text: '<i>hi</i>' }, secondary: [{ text: 'مرحبا' }] }];

test('popupSceneAt: gaps between lines show nothing', () => {
  assert.equal(popupSceneAt(scenes, 1), scenes[0]);
  assert.equal(popupSceneAt(scenes, 2), null);
});

test('popup moves the video in with both lines as text, and puts it back on close', async () => {
  const page = new JSDOM('<div id="home"><video></video></div>').window;
  const pip = new JSDOM('').window;
  pip.close = () => {};
  const video = page.document.querySelector('video');
  const host = { documentPictureInPicture: { requestWindow: async () => pip }, dispatchEvent() {}, Event: page.Event };
  const popup = createVideoPopup({ window: host, getVideo: () => video, getScenes: () => scenes, getLanguage: () => 'en', notify: assert.fail });
  await popup.toggle();
  assert.equal(video.ownerDocument, pip.document);
  assert.deepEqual([...pip.document.querySelectorAll('.subs p:not(.note)')].map((p) => p.textContent), ['<i>hi</i>', 'مرحبا']);
  pip.dispatchEvent(new pip.Event('pagehide'));
  assert.equal(video.parentNode.id, 'home');
  assert.equal(video.controls, false);
});
