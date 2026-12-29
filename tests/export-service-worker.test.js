'use strict';
/**
 * Service worker tests — the real service-worker.js runs inside a vm with a fake `chrome`,
 * so the shipped file is what is tested. Run with:  node --test tests/
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const EXTENSION_ID = 'abcdefghijklmnopabcdefghijklmnop';
const UUID = '11111111-2222-3333-4444-555555555555';
const PREFIX = 'polylingo.export.';

const validDoc = () => ({
  title: 'Deutsch lernen',
  videoId: 'dQw4w9WgXcQ',
  mode: 'both',
  showTimes: true,
  uiLanguage: 'en',
  exportedAt: '2026-11-28T10:00:00.000Z',
  languages: { primary: 'de', secondary: 'ar' },
  rows: [{ start: 1, primary: '  Guten   Tag ', secondary: 'نهارك سعيد' }],
});

const youtubeSender = (overrides = {}) => ({
  id: EXTENSION_ID,
  url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  tab: { id: 7, index: 3 },
  ...overrides,
});

/** Data that crossed the vm boundary has a different Object.prototype; compare it as plain JSON. */
const plain = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));

/** Load service-worker.js with a recording fake of the extension APIs. */
function loadWorker({ session = {}, failSet = null, permission = false, fetchImpl = null } = {}) {
  const store = new Map(Object.entries(session));
  const state = { created: [], tabMessages: [], listeners: { message: [], command: [], installed: [], startup: [], tabRemoved: [] } };
  const chrome = {
    permissions: { contains: async () => permission },
    runtime: {
      id: EXTENSION_ID,
      getURL: (file) => `chrome-extension://${EXTENSION_ID}/${file}`,
      onInstalled: { addListener: (fn) => state.listeners.installed.push(fn) },
      onStartup: { addListener: (fn) => state.listeners.startup.push(fn) },
      onMessage: { addListener: (fn) => state.listeners.message.push(fn) },
    },
    commands: { onCommand: { addListener: (fn) => state.listeners.command.push(fn) } },
    storage: {
      sync: { get: async () => ({}), set: async () => undefined },
      session: {
        get: async (keys) => {
          if (keys === null) return Object.fromEntries(store);
          const list = Array.isArray(keys) ? keys : [keys];
          return Object.fromEntries(list.filter((key) => store.has(key)).map((key) => [key, store.get(key)]));
        },
        set: async (items) => {
          if (failSet) throw failSet;
          for (const [key, value] of Object.entries(items)) store.set(key, value);
        },
        remove: async (keys) => {
          for (const key of Array.isArray(keys) ? keys : [keys]) store.delete(key);
        },
      },
    },
    tabs: {
      onRemoved: { addListener: (fn) => state.listeners.tabRemoved.push(fn) },
      create: async (options) => {
        state.created.push(plain(options));
      },
      sendMessage: async (tabId, message) => {
        state.tabMessages.push({ tabId, message: plain(message) });
      },
    },
  };
  state.fetched = [];
  const fetchFake = fetchImpl ?? (async (url) => { state.fetched.push(url); return { ok: false, status: 404, text: async () => '' }; });
  const sandbox = { chrome, crypto: { randomUUID: () => UUID }, console, URL, setTimeout, clearTimeout, AbortController, fetch: fetchFake };
  sandbox.importScripts = (...files) => {
    for (const file of files) vm.runInContext(fs.readFileSync(path.join(ROOT, file), 'utf8'), sandbox, { filename: file });
  };
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'service-worker.js'), 'utf8'), sandbox, { filename: 'service-worker.js' });
  state.store = store;
  /** Send a runtime message; resolves with the response, or with 'no-response' when the worker declines it. */
  state.send = (message, sender) =>
    new Promise((resolve) => {
      let answered = false;
      const reply = (value) => {
        answered = true;
        resolve(plain(value));
      };
      // Like the browser: every listener sees the message; one that returns true keeps the channel open.
      const keepOpen = state.listeners.message.map((listener) => listener(message, sender, reply)).some((v) => v === true);
      if (!keepOpen && !answered) resolve('no-response');
    });
  return state;
}

test('the worker registers its four message listeners (export, dictionary, tab state, fonts) and still forwards browser commands', async () => {
  const worker = loadWorker();
  assert.equal(worker.listeners.message.length, 4);
  assert.equal(worker.listeners.command.length, 1);
  worker.listeners.command[0]('next-scene', { id: 9 });
  await Promise.resolve();
  assert.deepEqual(worker.tabMessages, [{ tabId: 9, message: { type: 'polylingo/command', command: 'next-scene' } }]);
});

test('messages of other types are ignored (not claimed, no response)', async () => {
  const worker = loadWorker();
  for (const message of [{ type: 'polylingo/get-status' }, { type: 'other' }, {}, null, 'text', 42]) {
    assert.equal(await worker.send(message, youtubeSender()), 'no-response');
  }
  assert.equal(worker.created.length, 0);
});

test('a valid request is stored as a normalised document and opens the preview next to the video tab', async () => {
  const worker = loadWorker();
  const response = await worker.send({ type: 'polylingo/export-pdf', doc: validDoc() }, youtubeSender());
  assert.deepEqual(response, { ok: true });

  const record = worker.store.get(PREFIX + UUID);
  assert.ok(record, 'stored under the prefixed key');
  assert.equal(record.doc.rows[0].primary, 'Guten Tag', 'the stored copy is the sanitised one');
  assert.equal(typeof record.t, 'number');

  assert.deepEqual(worker.created, [
    { url: `chrome-extension://${EXTENSION_ID}/export/export.html#${UUID}`, openerTabId: 7, index: 4 },
  ]);
});

test('the chosen export style is kept for the preview, and sanitised', async () => {
  const worker = loadWorker();
  const doc = { ...validDoc(), style: { primary: { font: 'cairo', size: 900, color: 'url(x)' } } };
  assert.deepEqual(await worker.send({ type: 'polylingo/export-pdf', doc }, youtubeSender()), { ok: true });
  assert.deepEqual(plain(worker.store.get(PREFIX + UUID).doc.style.primary), { font: 'cairo', size: 32, color: '' });
});

test('senders that are not our content script on youtube.com are refused, nothing is stored or opened', async () => {
  const worker = loadWorker();
  const message = { type: 'polylingo/export-pdf', doc: validDoc() };
  const senders = [
    youtubeSender({ id: 'someotherextensionidsomeotherext' }),
    youtubeSender({ tab: undefined }),
    youtubeSender({ url: 'https://www.youtube.com.evil.example/watch' }),
    youtubeSender({ url: 'http://www.youtube.com/watch?v=dQw4w9WgXcQ' }),
    youtubeSender({ url: 'https://music.youtube.com/watch' }),
    youtubeSender({ url: undefined }),
    youtubeSender({ url: 'not a url' }),
    undefined,
  ];
  for (const sender of senders) {
    const response = await worker.send(message, sender);
    assert.deepEqual(response, { ok: false, reason: 'forbidden' }, JSON.stringify(sender));
  }
  assert.equal(worker.created.length, 0);
  assert.equal(worker.store.size, 0);
});

test('an invalid document is refused before anything is stored', async () => {
  const worker = loadWorker();
  const bad = [
    undefined,
    null,
    'doc',
    { ...validDoc(), mode: 'everything' },
    { ...validDoc(), rows: [] },
    { ...validDoc(), languages: { primary: 'de', secondary: '"><script>' } },
  ];
  for (const doc of bad) {
    assert.deepEqual(await worker.send({ type: 'polylingo/export-pdf', doc }, youtubeSender()), { ok: false, reason: 'invalid' });
  }
  assert.equal(worker.created.length, 0);
  assert.equal(worker.store.size, 0);
});

test('stale previews are swept on the next export; fresh ones and other keys are kept', async () => {
  const now = Date.now();
  const worker = loadWorker({
    session: {
      [`${PREFIX}old`]: { t: now - 31 * 60 * 1000, doc: {} },
      [`${PREFIX}broken`]: { doc: {} },
      [`${PREFIX}fresh`]: { t: now - 60 * 1000, doc: {} },
      'unrelated.key': 'keep me',
    },
  });
  await worker.send({ type: 'polylingo/export-pdf', doc: validDoc() }, youtubeSender());
  assert.deepEqual([...worker.store.keys()].sort(), [`${PREFIX}${UUID}`, `${PREFIX}fresh`, 'unrelated.key'].sort());
});

test('storage quota errors are reported as too-large; other errors as failed; no tab is opened', async () => {
  const quota = loadWorker({ failSet: new Error('QUOTA_BYTES quota exceeded') });
  assert.deepEqual(await quota.send({ type: 'polylingo/export-pdf', doc: validDoc() }, youtubeSender()), { ok: false, reason: 'too-large' });
  assert.equal(quota.created.length, 0);

  const other = loadWorker({ failSet: new Error('disk on fire') });
  assert.deepEqual(await other.send({ type: 'polylingo/export-pdf', doc: validDoc() }, youtubeSender()), { ok: false, reason: 'failed' });
});

test('a sender without a tab index still opens the preview (no index property)', async () => {
  const worker = loadWorker();
  await worker.send({ type: 'polylingo/export-pdf', doc: validDoc() }, youtubeSender({ tab: { id: 5 } }));
  assert.deepEqual(worker.created, [{ url: `chrome-extension://${EXTENSION_ID}/export/export.html#${UUID}`, openerTabId: 5 }]);
});

// ---- PolyLingo 0.1: welcome page and dictionary lookups ----------------------------------------

const REST = { de: [{ partOfSpeech: 'Noun', definitions: [{ definition: '<a>house</a>' }] }] };
const define = (over = {}) => ({ type: 'polylingo/define', word: 'Haus', language: 'de', ...over });

test('the welcome page opens once, on a fresh install only', async () => {
  const worker = loadWorker();
  for (const listener of worker.listeners.installed) listener({ reason: 'update' });
  for (const listener of worker.listeners.installed) listener({ reason: 'chrome_update' });
  await Promise.resolve();
  assert.equal(worker.created.length, 0);
  for (const listener of worker.listeners.installed) listener({ reason: 'install' });
  await Promise.resolve();
  assert.deepEqual(worker.created, [{ url: `chrome-extension://${EXTENSION_ID}/onboarding/onboarding.html` }]);
});

test('dictionary: nothing is fetched without the optional permission', async () => {
  const worker = loadWorker({ permission: false });
  assert.deepEqual(await worker.send(define(), youtubeSender()), { ok: false, reason: 'permission' });
  assert.equal(worker.fetched.length, 0);
});

test('dictionary: with permission the definition comes back, from wiktionary only, without cookies', async () => {
  const seen = [];
  const worker = loadWorker({ permission: true, fetchImpl: async (url, init) => { seen.push({ url, credentials: init.credentials }); return { ok: true, status: 200, text: async () => JSON.stringify(REST) }; } });
  const response = await worker.send(define(), youtubeSender());
  assert.deepEqual(response, { ok: true, source: 'wiktionary', host: 'en.wiktionary.org', items: [{ pos: 'Noun', text: 'house' }] });
  assert.equal(seen.length, 1);
  assert.match(seen[0].url, /^https:\/\/en\.wiktionary\.org\/api\/rest_v1\/page\/definition\/Haus$/);
  assert.equal(seen[0].credentials, 'omit');
});

test('dictionary: only our content script on youtube.com may ask, and bad input is refused', async () => {
  const worker = loadWorker({ permission: true });
  for (const sender of [youtubeSender({ id: 'someotherextensionidsomeotherext' }), youtubeSender({ tab: undefined }), youtubeSender({ url: 'https://evil.example/' }), undefined]) {
    assert.deepEqual(await worker.send(define(), sender), { ok: false, reason: 'forbidden' }, JSON.stringify(sender));
  }
  assert.deepEqual(await worker.send(define({ word: '../../etc/passwd' }), youtubeSender()), { ok: false, reason: 'invalid' });
  assert.deepEqual(await worker.send(define({ language: 'de!' }), youtubeSender()), { ok: false, reason: 'invalid' });
  assert.equal(worker.fetched.length, 0);
});

test('the export listener ignores dictionary messages and the dictionary listener ignores export ones', async () => {
  const worker = loadWorker({ permission: true });
  const exportReply = await worker.send({ type: 'polylingo/export-pdf', doc: validDoc() }, youtubeSender());
  assert.deepEqual(exportReply, { ok: true });
  assert.equal(worker.fetched.length, 0, 'an export never triggers a dictionary request');
  await worker.send(define(), youtubeSender());
  assert.equal(worker.created.length, 1, 'a dictionary request never opens a tab');
});

// ---- per-tab on/off (0.1.3) ---------------------------------------------------------------------

const TAB_KEY = (id) => `polylingo.tab.${id}`;
const tabGet = (worker, sender = youtubeSender()) => worker.send({ type: 'polylingo/tab-get' }, sender);
const tabSet = (worker, enabled, sender = youtubeSender()) => worker.send({ type: 'polylingo/tab-set', enabled }, sender);

test('tab state: a tab with nothing stored follows the shared default (enabled: null)', async () => {
  const worker = loadWorker();
  assert.deepEqual(await tabGet(worker), { ok: true, enabled: null });
});

test('tab state: the state is stored per tab and read back; null clears it', async () => {
  const worker = loadWorker();
  assert.deepEqual(await tabSet(worker, false), { ok: true });
  assert.equal(worker.store.get(TAB_KEY(7)), false);
  assert.deepEqual(await tabGet(worker), { ok: true, enabled: false });
  assert.deepEqual(await tabSet(worker, true), { ok: true });
  assert.deepEqual(await tabGet(worker), { ok: true, enabled: true });
  assert.deepEqual(await tabSet(worker, null), { ok: true });
  assert.equal(worker.store.has(TAB_KEY(7)), false);
  assert.deepEqual(await tabGet(worker), { ok: true, enabled: null });
});

test('tab state: one tab never sees or changes another tab\'s state', async () => {
  const worker = loadWorker();
  const other = youtubeSender({ tab: { id: 8, index: 4 } });
  await tabSet(worker, false);
  assert.deepEqual(await tabGet(worker, other), { ok: true, enabled: null });
  await tabSet(worker, true, other);
  assert.deepEqual(await tabGet(worker), { ok: true, enabled: false });
  assert.deepEqual(await tabGet(worker, other), { ok: true, enabled: true });
});

test('tab state: only our own content script on youtube.com is served', async () => {
  const worker = loadWorker();
  const refused = { ok: false, reason: 'forbidden' };
  assert.deepEqual(await tabSet(worker, false, youtubeSender({ id: 'someone-else' })), refused);
  assert.deepEqual(await tabSet(worker, false, youtubeSender({ url: 'https://evil.example/watch?v=x' })), refused);
  assert.deepEqual(await tabSet(worker, false, youtubeSender({ tab: undefined })), refused);
  assert.deepEqual(await tabGet(worker, youtubeSender({ tab: { id: -1 } })), refused);
  assert.deepEqual(await tabGet(worker, null), refused, 'no sender at all');
  assert.equal(worker.store.size, 0, 'nothing was written');
});

test('tab state: anything but true, false or null is refused and not stored', async () => {
  const worker = loadWorker();
  for (const bad of ['yes', 1, 0, {}, [], undefined]) {
    assert.deepEqual(await tabSet(worker, bad), { ok: false, reason: 'invalid' }, String(bad));
  }
  assert.equal(worker.store.size, 0);
});

test('tab state: a failing storage answers with failed instead of leaving the tab waiting', async () => {
  const worker = loadWorker({ failSet: new Error('boom') });
  assert.deepEqual(await tabSet(worker, false), { ok: false, reason: 'failed' });
});

test('tab state: closing the tab removes its entry and only its entry', async () => {
  const worker = loadWorker({ session: { [TAB_KEY(7)]: false, [TAB_KEY(8)]: true } });
  assert.equal(worker.listeners.tabRemoved.length, 1);
  worker.listeners.tabRemoved[0](7);
  await Promise.resolve();
  assert.equal(worker.store.has(TAB_KEY(7)), false);
  assert.equal(worker.store.get(TAB_KEY(8)), true);
});

test('tab state: other messages are left to the other listeners', async () => {
  const worker = loadWorker();
  assert.equal(await worker.send({ type: 'polylingo/nothing' }, youtubeSender()), 'no-response');
  assert.equal(await worker.send('tab-get', youtubeSender()), 'no-response');
});
