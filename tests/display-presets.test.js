'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../features/display-presets.js');
const X = require('../features/extras-store.js');

// The ranges and the font-family rule of the content script's own sanitizer.
const FONT = /^[\p{L}\p{N} ,'"._-]{1,120}$/u;
const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;
const RANGE = { fontSize: [10, 72], fontWeight: [100, 900], backgroundOpacity: [0, 1], outlineWidth: [0, 6], lineHeight: [1, 2.4], letterSpacing: [-1, 6] };

test('every preset value is something the content script will accept unchanged', () => {
  for (const id of P.DISPLAY_PRESET_IDS) {
    for (const line of ['primary', 'secondary']) {
      for (const [key, value] of Object.entries(P.DISPLAY_PRESETS[id][line])) {
        if (key === 'fontFamily') assert.match(value, FONT, `${id}.${line}.${key}`);
        else if (/Color$/.test(key)) assert.match(value, HEX, `${id}.${line}.${key}`);
        else if (key in RANGE) assert.ok(value >= RANGE[key][0] && value <= RANGE[key][1], `${id}.${line}.${key}=${value}`);
        else assert.equal(typeof value, 'boolean', `${id}.${line}.${key}`);
      }
    }
  }
});

test('applyDisplayPreset only touches the style of the two lines', () => {
  const settings = { primaryLanguage: 'de', secondaryLanguage: 'ar', timing: { primaryOffsetMs: 200 }, primary: { fontSize: 18, alignment: 'left' }, secondary: {} };
  const out = P.applyDisplayPreset(settings, 'highContrast');
  assert.equal(out.primaryLanguage, 'de');
  assert.deepEqual(out.timing, { primaryOffsetMs: 200 });
  assert.equal(out.primary.alignment, 'left', 'fields the preset does not name are kept');
  assert.equal(out.primary.fontSize, 24);
  assert.equal(settings.primary.fontSize, 18, 'input is not mutated');
  assert.throws(() => P.applyDisplayPreset(settings, 'nope'), RangeError);
  assert.equal(P.applyDisplayPreset(undefined, 'large').secondary.fontSize, 28);
});

test('the high-contrast preset really has high contrast (WCAG AAA, 7:1) even at its lowest opacity case', () => {
  const hc = P.DISPLAY_PRESETS.highContrast;
  assert.ok(P.contrastRatio(hc.primary.textColor, hc.primary.backgroundColor) >= 7);
  assert.ok(P.contrastRatio(hc.secondary.textColor, hc.secondary.backgroundColor) >= 7);
  assert.ok(P.contrastRatio('#000000', '#ffffff') > 20.9);
  const normal = P.DISPLAY_PRESETS.default;
  assert.ok(P.contrastRatio(normal.secondary.textColor, normal.secondary.backgroundColor) >= 4.5);
});

test('extras: defaults, sanitizing, cached store with subscribe and merge-on-set', async () => {
  assert.deepEqual(X.sanitizeExtras(undefined), X.defaultExtras());
  assert.deepEqual(X.sanitizeExtras({ smartAsr: 'yes', speakRate: 99, definitionLang: 'Arabic!', dictionary: true }), { version: 1, smartAsr: true, channelPairs: true, dictionary: true, knownColors: false, sceneMedia: false, definitionLang: 'auto', speakRate: 1.5 });
  assert.equal(X.sanitizeExtras({ knownColors: true }).knownColors, true);
  assert.equal(X.sanitizeExtras({ knownColors: 'yes' }).knownColors, false, 'off unless it is exactly true');
  const data = {};
  let changed;
  const storage = { get: async (k) => ({ [k]: data[k] }), set: async (o) => Object.assign(data, o) };
  const store = X.createExtrasStore({ storage, onChanged: { addListener: (fn) => { changed = fn; } } });
  assert.equal(store.get().smartAsr, true, 'defaults before init');
  await store.init();
  const seen = [];
  store.subscribe((v) => seen.push(v.dictionary));
  await store.set({ dictionary: true });
  await store.set({ speakRate: 0.7 });
  assert.equal(data[X.EXTRAS_KEY].dictionary, true, 'a later set keeps earlier values');
  changed({ [X.EXTRAS_KEY]: { newValue: { dictionary: false } } }, 'local');
  changed({ [X.EXTRAS_KEY]: { newValue: { dictionary: true } } }, 'sync');
  assert.equal(store.get().dictionary, false, 'changes from other tabs are applied; other areas ignored');
  assert.deepEqual(seen, [false]);
});
