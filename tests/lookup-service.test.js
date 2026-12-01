'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../features/lookup-service.js');

const REST = { de: [{ partOfSpeech: 'Noun', language: 'German', definitions: [{ definition: '<a href="/wiki/house" title="house">house</a>, <i>building</i> &amp; home' }, { definition: '' }] }], en: [{ partOfSpeech: 'Verb', definitions: [{ definition: 'wrong language' }] }] };
const EXTRACT = { query: { pages: [{ title: 'Haus', extract: 'Deutsch\n\nHaus (Substantiv)\nGebäude zum Wohnen\n' }] } };

const ok = (json) => ({ ok: true, status: 200, text: async () => JSON.stringify(json) });
const status = (code) => ({ ok: false, status: code, text: async () => '' });

function definer(routes, { permission = true } = {}) {
  const calls = [];
  const fetchFn = async (url, init) => {
    calls.push({ url, init });
    for (const [needle, response] of routes) if (url.includes(needle)) return typeof response === 'function' ? response() : response;
    return status(404);
  };
  return { calls, define: L.createDefiner({ fetch: fetchFn, hasPermission: async () => permission }) };
}

test('parseRestDefinition picks the word language, strips HTML and drops empty items', () => {
  assert.deepEqual(L.parseRestDefinition(REST, 'de-AT'), [{ pos: 'Noun', text: 'house, building & home' }]);
  assert.deepEqual(L.parseRestDefinition(REST, 'fr'), []);
  assert.deepEqual(L.parseRestDefinition(null, 'de'), []);
  assert.deepEqual(L.parseRestDefinition({ de: 'nope' }, 'de'), []);
});

test('parseExtract returns the first lines as one item', () => {
  assert.deepEqual(L.parseExtract(EXTRACT), [{ pos: '', text: 'Deutsch · Haus (Substantiv) · Gebäude zum Wohnen' }]);
  assert.deepEqual(L.parseExtract({}), []);
});

test('attempt order: English REST first; an own language adds an extract attempt before it', () => {
  assert.deepEqual(L.planDefinitionAttempts('auto').map((a) => `${a.host}:${a.mode}`), ['en.wiktionary.org:rest', 'en.wiktionary.org:extract']);
  assert.deepEqual(L.planDefinitionAttempts('ar').map((a) => `${a.host}:${a.mode}`), ['ar.wiktionary.org:extract', 'en.wiktionary.org:rest', 'en.wiktionary.org:extract']);
  assert.equal(L.planDefinitionAttempts('en').length, 2);
});

test('buildDefinitionUrl encodes the word and only produces wiktionary hosts', () => {
  const url = L.buildDefinitionUrl({ host: 'en.wiktionary.org', mode: 'rest' }, 'Straße & Co');
  assert.equal(url, 'https://en.wiktionary.org/api/rest_v1/page/definition/Stra%C3%9Fe%20%26%20Co');
  assert.match(L.buildDefinitionUrl({ host: 'ar.wiktionary.org', mode: 'extract' }, 'بيت'), /^https:\/\/ar\.wiktionary\.org\/w\/api\.php\?.*titles=%D8%A8%D9%8A%D8%AA$/);
});

test('define: success from REST, with credentials omitted, and the answer is cached', async () => {
  const { define, calls } = definer([['/rest_v1/', ok(REST)]]);
  const first = await define({ word: 'Haus', language: 'de' });
  assert.deepEqual(first, { ok: true, source: 'wiktionary', host: 'en.wiktionary.org', items: [{ pos: 'Noun', text: 'house, building & home' }] });
  assert.equal(calls[0].init.credentials, 'omit');
  await define({ word: 'Haus', language: 'de' });
  assert.equal(calls.length, 1, 'second lookup is served from the cache');
});

test('define: falls back to the extract when REST has nothing', async () => {
  const { define, calls } = definer([['/rest_v1/', status(404)], ['/w/api.php', ok(EXTRACT)]]);
  const r = await define({ word: 'Haus', language: 'de' });
  assert.equal(r.ok, true);
  assert.equal(calls.length, 2);
});

test('define: not-found vs network failure vs missing permission vs invalid input', async () => {
  assert.deepEqual(await definer([]).define({ word: 'Zzzz', language: 'de' }), { ok: false, reason: 'not-found' });
  assert.deepEqual(await definer([['wiktionary', status(500)]]).define({ word: 'Haus', language: 'de' }), { ok: false, reason: 'network' });
  assert.deepEqual(await definer([['wiktionary', () => { throw new TypeError('offline'); }]]).define({ word: 'Haus', language: 'de' }), { ok: false, reason: 'network' });
  const denied = definer([['wiktionary', ok(REST)]], { permission: false });
  assert.deepEqual(await denied.define({ word: 'Haus', language: 'de' }), { ok: false, reason: 'permission' });
  assert.equal(denied.calls.length, 0, 'no request without the permission');
  for (const bad of [{}, { word: '', language: 'de' }, { word: 'a/b', language: 'de' }, { word: 'a?b', language: 'de' }, { word: 'Haus', language: 'de!' }, { word: 'Haus', language: 'de', definitionLanguage: 'xx-evil' }, { word: 'x'.repeat(81), language: 'de' }]) {
    assert.deepEqual(await definer([]).define(bad), { ok: false, reason: 'invalid' });
  }
});

test('define: an oversized response is rejected', async () => {
  const huge = { ok: true, status: 200, text: async () => 'x'.repeat(300_001) };
  assert.equal((await definer([['wiktionary', huge]]).define({ word: 'Haus', language: 'de' })).ok, false);
});

test('define: the cache is bounded', async () => {
  const calls = [];
  const define = L.createDefiner({ cacheSize: 2, hasPermission: async () => true, fetch: async (url) => { calls.push(url); return ok(REST); } });
  for (const w of ['a1', 'b2', 'c3', 'a1']) await define({ word: w, language: 'de' });
  assert.equal(calls.length, 4, 'a1 was evicted by c3 and had to be fetched again');
});

test('speakText: picks a local voice for the language, clamps the rate, handles missing support', () => {
  const spoken = [];
  const voices = [{ lang: 'de-DE', localService: false, name: 'net' }, { lang: 'de-AT', localService: true, name: 'local' }, { lang: 'en-US', name: 'en' }];
  const synth = { cancel() { spoken.push('cancel'); }, speak(u) { spoken.push(u); }, getVoices: () => voices };
  class Utterance { constructor(text) { this.text = text; } }
  assert.deepEqual(L.speakText({ text: 'Haus', language: 'de-DE', synth, Utterance, rate: 9 }), { ok: true });
  assert.equal(spoken[0], 'cancel');
  assert.equal(spoken[1].voice.name, 'local');
  assert.equal(spoken[1].rate, 1.5);
  assert.equal(spoken[1].lang, 'de-DE');
  assert.deepEqual(L.speakText({ text: 'x', language: 'de', synth: null, Utterance }), { ok: false, reason: 'unsupported' });
  assert.deepEqual(L.speakText({ text: '  ', language: 'de', synth, Utterance }), { ok: false, reason: 'invalid' });
  assert.deepEqual(L.speakText({ text: 'x', language: 'de', synth: { cancel() { throw new Error('x'); } }, Utterance }), { ok: false, reason: 'failed' });
});

test('translateOnDevice only uses an already installed model', async () => {
  const created = [];
  const api = (availability) => ({
    availability: async () => availability,
    create: async (o) => { created.push(o); return { translate: async (t) => `[${t}]`, destroy() { created.push('destroyed'); } }; },
  });
  assert.deepEqual(await L.translateOnDevice({ text: 'Haus', from: 'de-DE', to: 'en', api: api('available') }), { ok: true, text: '[Haus]' });
  assert.deepEqual(created, [{ sourceLanguage: 'de', targetLanguage: 'en' }, 'destroyed']);
  assert.deepEqual(await L.translateOnDevice({ text: 'Haus', from: 'de', to: 'en', api: api('downloadable') }), { ok: false, reason: 'downloadable' });
  assert.equal((await L.translateOnDevice({ text: 'Haus', from: 'de', to: 'de', api: api('available') })).ok, false);
  assert.equal((await L.translateOnDevice({ text: 'Haus', from: 'de', to: 'en', api: undefined })).reason, 'unsupported');
});
