/**
 * Word lookup service — PolyLingo 0.1 (no DOM, unit-tested with fakes)
 *
 * Three independent helpers for the word card, each optional and each private by default:
 *   speakText         pronounce a word with the browser's own speech engine (no network, no permission)
 *   translateOnDevice translate a word with Chrome's built-in Translator API when the model is already
 *                     installed (no network; silently unavailable elsewhere)
 *   createDefiner     dictionary definitions from Wiktionary. Runs in the service worker, only after the
 *                     learner enabled it AND granted the optional `*.wiktionary.org` host permission.
 *                     Only the looked-up word is sent; no cookies, no identifiers.
 * All network and browser objects are injected, so nothing here touches the real world in tests.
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

  const LANG = /^[a-zA-Z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,2}$/;
  const SHORT_LANG = /^[a-z]{2,3}$/;
  const WORD = /^[^\p{Cc}\/\\?#%]{1,80}$/u;
  const TIMEOUT_MS = 6000;
  const MAX_BODY = 300_000;
  const MAX_ITEMS = 6;
  const ITEM_LIMIT = 220;
  const WIKTIONARY_ORIGIN = 'https://*.wiktionary.org/*';
  const ENTITIES = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };

  const base = (code) => String(code).toLowerCase().split(/[-_]/)[0] ?? '';

  function stripHtml(html) {
    return String(html)
      .replace(/<(?:style|script)[\s\S]*?<\/(?:style|script)>/gi, '')
      .replace(/<[^>]*>/g, '')
      .replace(/&(?:amp|lt|gt|quot|nbsp|#39);/g, (e) => ENTITIES[e] ?? e)
      .replace(/&#(\d{1,6});/g, (_, n) => (Number(n) > 31 && Number(n) < 0x110000 ? String.fromCodePoint(Number(n)) : ''))
      .replace(/\s+/g, ' ')
      .trim();
  }

  const cap = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

  /** Where to look, in order. English Wiktionary first: it covers entries for words of every language. */
  function planAttempts(definitionLanguage) {
    const own = SHORT_LANG.test(definitionLanguage) && definitionLanguage !== 'en' ? definitionLanguage : null;
    const plan = [];
    if (own) plan.push({ host: `${own}.wiktionary.org`, mode: 'extract' });
    plan.push({ host: 'en.wiktionary.org', mode: 'rest' }, { host: 'en.wiktionary.org', mode: 'extract' });
    return plan;
  }

  function buildUrl({ host, mode }, word) {
    const title = encodeURIComponent(word);
    return mode === 'rest'
      ? `https://${host}/api/rest_v1/page/definition/${title}`
      : `https://${host}/w/api.php?action=query&prop=extracts&explaintext=1&exlimit=1&redirects=1&format=json&formatversion=2&titles=${title}`;
  }

  /** REST shape: { "de": [ { partOfSpeech, language, definitions: [ { definition: "<html>" } ] } ] } */
  function parseRestDefinition(json, wordLanguage) {
    if (typeof json !== 'object' || json === null) return [];
    const sections = json[base(wordLanguage)];
    if (!Array.isArray(sections)) return [];
    const items = [];
    for (const section of sections) {
      if (typeof section !== 'object' || section === null || !Array.isArray(section.definitions)) continue;
      const pos = typeof section.partOfSpeech === 'string' ? cap(stripHtml(section.partOfSpeech), 40) : '';
      for (const entry of section.definitions) {
        const text = cap(stripHtml(typeof entry?.definition === 'string' ? entry.definition : ''), ITEM_LIMIT);
        if (text !== '' && items.length < MAX_ITEMS) items.push({ pos, text });
      }
    }
    return items;
  }

  /** Action-API shape: { query: { pages: [ { extract } ] } } — plain text of the page, first lines only. */
  function parseExtract(json) {
    const extract = json?.query?.pages?.[0]?.extract;
    if (typeof extract !== 'string') return [];
    const text = cap(extract.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 8).join(' · '), 420);
    return text === '' ? [] : [{ pos: '', text }];
  }

  async function readJson(response) {
    const text = await response.text();
    if (text.length > MAX_BODY) throw new Error('response too large');
    return JSON.parse(text);
  }

  /**
   * @param {{fetch:typeof fetch, hasPermission:()=>Promise<boolean>, cacheSize?:number,
   *          timeoutMs?:number, setTimer?:typeof setTimeout, clearTimer?:typeof clearTimeout}} deps
   * @returns {(request:{word:unknown, language:unknown, definitionLanguage?:unknown})=>Promise<
   *           {ok:true, source:'wiktionary', host:string, items:{pos:string,text:string}[]}
   *          |{ok:false, reason:'invalid'|'permission'|'not-found'|'network'}>}
   */
  function createDefiner(deps) {
    const cache = new Map();
    const cacheSize = deps.cacheSize ?? 100;
    // Looked up when used, so merely creating the definer needs no timers (workers, tests).
    const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    const clearTimer = deps.clearTimer ?? ((id) => clearTimeout(id));
    return async function define(request) {
      const word = typeof request?.word === 'string' ? request.word.normalize('NFC').trim() : '';
      const language = request?.language;
      const defLang = typeof request?.definitionLanguage === 'string' ? request.definitionLanguage : 'auto';
      if (!WORD.test(word) || typeof language !== 'string' || !LANG.test(language) || (defLang !== 'auto' && !SHORT_LANG.test(defLang))) {
        return { ok: false, reason: 'invalid' };
      }
      if (!(await deps.hasPermission())) return { ok: false, reason: 'permission' };
      const cacheKey = `${base(language)}|${defLang}|${word.toLowerCase()}`;
      if (cache.has(cacheKey)) return cache.get(cacheKey);
      let sawNetworkError = false;
      for (const step of planAttempts(defLang)) {
        const controller = new AbortController();
        const timer = setTimer(() => controller.abort(), deps.timeoutMs ?? TIMEOUT_MS);
        try {
          const response = await deps.fetch(buildUrl(step, word), { credentials: 'omit', signal: controller.signal, headers: { Accept: 'application/json' } });
          if (!response.ok) { if (response.status !== 404) sawNetworkError = true; continue; }
          const json = await readJson(response);
          const items = step.mode === 'rest' ? parseRestDefinition(json, language) : parseExtract(json);
          if (items.length > 0) {
            const result = { ok: true, source: 'wiktionary', host: step.host, items };
            if (cache.size >= cacheSize) cache.delete(cache.keys().next().value);
            cache.set(cacheKey, result);
            return result;
          }
        } catch {
          sawNetworkError = true;
        } finally {
          clearTimer(timer);
        }
      }
      return { ok: false, reason: sawNetworkError ? 'network' : 'not-found' };
    };
  }

  /** Prefers an installed voice for the language, a local one first. */
  function pickVoice(voices, language) {
    const wanted = base(language);
    const matches = (voices ?? []).filter((v) => base(v.lang ?? '') === wanted);
    return matches.find((v) => v.localService) ?? matches[0] ?? null;
  }

  /** @returns {{ok:boolean, reason?:string}} */
  function speakText({ text, language, synth, Utterance, rate = 0.9 }) {
    if (!synth || typeof Utterance !== 'function') return { ok: false, reason: 'unsupported' };
    const clean = String(text).slice(0, 400);
    if (clean.trim() === '' || !LANG.test(language)) return { ok: false, reason: 'invalid' };
    try {
      synth.cancel();
      const utterance = new Utterance(clean);
      utterance.lang = language;
      utterance.rate = Math.min(1.5, Math.max(0.5, rate));
      const voice = pickVoice(synth.getVoices?.(), language);
      if (voice) utterance.voice = voice;
      synth.speak(utterance);
      return { ok: true };
    } catch {
      return { ok: false, reason: 'failed' };
    }
  }

  /** Chrome's on-device Translator API. Never triggers a model download: only "available" is used. */
  async function translateOnDevice({ text, from, to, api }) {
    if (!api || typeof api.availability !== 'function' || !LANG.test(from) || !LANG.test(to) || base(from) === base(to)) return { ok: false, reason: 'unsupported' };
    try {
      const options = { sourceLanguage: base(from), targetLanguage: base(to) };
      const availability = await api.availability(options);
      if (availability !== 'available') return { ok: false, reason: String(availability) };
      const translator = await api.create(options);
      try {
        const out = await translator.translate(String(text).slice(0, 200));
        return typeof out === 'string' && out.trim() !== '' ? { ok: true, text: cap(out.trim(), ITEM_LIMIT) } : { ok: false, reason: 'empty' };
      } finally {
        translator.destroy?.();
      }
    } catch {
      return { ok: false, reason: 'failed' };
    }
  }

  return {
    WIKTIONARY_ORIGIN, planDefinitionAttempts: planAttempts, buildDefinitionUrl: buildUrl, parseRestDefinition, parseExtract,
    createDefiner, pickVoice, speakText, translateOnDevice, stripHtml,
  };
});
