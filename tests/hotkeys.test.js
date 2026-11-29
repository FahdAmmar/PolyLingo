'use strict';
/**
 * Hotkeys tests — run with:  node --test tests/*.test.js
 * No dependencies: node:test + a fake storage area and a fake document.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  HOTKEYS_KEY,
  HOTKEY_ACTIONS,
  HOTKEY_LOCAL_IDS,
  defaultHotkeys,
  sanitizeHotkeys,
  hotkeyHolders,
  validateHotkeyAssignment,
  activeHotkeyCodes,
  loadHotkeys,
  saveHotkeys,
  watchHotkeys,
} = require('../features/hotkeys.js');
const { bindRangeLoopKeys } = require('../features/range-loop-controls.js');

const SCENE = { previous: 'KeyA', next: 'KeyD', replay: 'KeyS', loop: 'KeyR' };
const FOCUS = { search: 'Slash', cycleView: 'KeyV', reveal: 'KeyW', autoPause: 'KeyP', save: 'KeyB', fontBigger: 'BracketRight', fontSmaller: 'BracketLeft' };
const context = (hotkeys = defaultHotkeys(), scene = SCENE) => ({ scene, focusKeys: FOCUS, hotkeys });

test('registry: scene ids live in settings, the rest locally; ids are unique', () => {
  const ids = HOTKEY_ACTIONS.map((action) => action.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(HOTKEY_ACTIONS.filter((action) => action.store === 'settings').map((action) => action.id), ['previous', 'replay', 'next']);
  assert.ok(HOTKEY_LOCAL_IDS.includes('menu') && HOTKEY_LOCAL_IDS.includes('focus') && HOTKEY_LOCAL_IDS.includes('exportPanel'));
});

test('defaults: Q / E / X keep their meaning, new actions start unassigned', () => {
  const { codes } = defaultHotkeys();
  assert.deepEqual(
    { markStart: codes.markStart, markEnd: codes.markEnd, toggle: codes.toggle },
    { markStart: 'KeyQ', markEnd: 'KeyE', toggle: 'KeyX' },
  );
  for (const id of ['clear', 'exportPanel', 'focus', 'resetLayout', 'menu']) assert.equal(codes[id], null);
});

test('sanitize: garbage in, defaults out', () => {
  for (const raw of [undefined, null, 'x', 5, [], { codes: 'x' }, { codes: [] }]) assert.deepEqual(sanitizeHotkeys(raw), defaultHotkeys());
});

test('sanitize: invalid, reserved and non-string codes are dropped back to the default', () => {
  const { codes } = sanitizeHotkeys({ codes: { markStart: 'Digit1', markEnd: 'KeyK', toggle: 42, focus: 'ArrowUp', menu: 'KeyU' } });
  assert.equal(codes.markStart, 'KeyQ');
  assert.equal(codes.markEnd, 'KeyE');
  assert.equal(codes.toggle, 'KeyX');
  assert.equal(codes.focus, null);
  assert.equal(codes.menu, 'KeyU');
});

test('sanitize: null means unassigned on purpose; a repeated code keeps only the first action', () => {
  const { codes } = sanitizeHotkeys({ codes: { markStart: null, focus: 'KeyU', menu: 'KeyU' } });
  assert.equal(codes.markStart, null);
  assert.equal(codes.focus, 'KeyU');
  assert.equal(codes.menu, null);
});

test('sanitize: an explicit code wins over another action’s default, which becomes unassigned', () => {
  const { codes } = sanitizeHotkeys({ codes: { focus: 'KeyQ' } });
  assert.equal(codes.focus, 'KeyQ');
  assert.equal(codes.markStart, null);
  assert.equal(codes.markEnd, 'KeyE');
});

test('sanitize is idempotent and ignores unknown ids', () => {
  const once = sanitizeHotkeys({ codes: { focus: 'KeyU', nonsense: 'KeyZ' } });
  assert.deepEqual(sanitizeHotkeys(once), once);
  assert.equal(Object.hasOwn(once.codes, 'nonsense'), false);
});

test('validate: free letter and allowed punctuation pass', () => {
  assert.deepEqual(validateHotkeyAssignment('focus', 'KeyU', context()), { ok: true });
  assert.deepEqual(validateHotkeyAssignment('menu', 'Semicolon', context()), { ok: true });
  assert.deepEqual(validateHotkeyAssignment('markStart', 'KeyQ', context()), { ok: true }, 'an action may keep its own code');
});

test('validate: YouTube hotkeys are reserved', () => {
  for (const code of ['KeyK', 'KeyJ', 'KeyL', 'KeyF', 'KeyM', 'KeyC']) {
    assert.deepEqual(validateHotkeyAssignment('menu', code, context()), { ok: false, reason: 'reserved' });
  }
});

test('validate: digits, arrows, space, F-keys and non-strings are invalid', () => {
  for (const code of ['Digit1', 'ArrowLeft', 'Space', 'F5', 'Comma', '', 'keyq', 7, null, undefined]) {
    assert.deepEqual(validateHotkeyAssignment('menu', code, context()), { ok: false, reason: 'invalid' }, String(code));
  }
  assert.deepEqual(validateHotkeyAssignment('nope', 'KeyU', context()), { ok: false, reason: 'invalid' });
});

test('validate: scene keys must be letters (the settings sanitizer needs them), local ones may use punctuation', () => {
  assert.deepEqual(validateHotkeyAssignment('previous', 'Slash', context()), { ok: false, reason: 'invalid' });
  assert.deepEqual(validateHotkeyAssignment('toggle', 'Semicolon', context()), { ok: true });
  // '/' is free of YouTube but taken by the Focus-reading search key.
  assert.deepEqual(validateHotkeyAssignment('toggle', 'Slash', context()), { ok: false, reason: 'duplicate', with: 'focus:search' });
});

test('validate: a code used by ANY other PolyLingo action is a duplicate and names the owner', () => {
  assert.deepEqual(validateHotkeyAssignment('focus', 'KeyA', context()), { ok: false, reason: 'duplicate', with: 'previous' });
  assert.deepEqual(validateHotkeyAssignment('focus', 'KeyR', context()), { ok: false, reason: 'duplicate', with: 'loop' });
  assert.deepEqual(validateHotkeyAssignment('focus', 'KeyV', context()), { ok: false, reason: 'duplicate', with: 'focus:cycleView' });
  assert.deepEqual(validateHotkeyAssignment('focus', 'KeyQ', context()), { ok: false, reason: 'duplicate', with: 'markStart' });
  assert.deepEqual(validateHotkeyAssignment('next', 'KeyE', context()), { ok: false, reason: 'duplicate', with: 'markEnd' });
});

test('validate: a code freed by clearing its owner can be reused', () => {
  const freed = sanitizeHotkeys({ codes: { markStart: null } });
  assert.deepEqual(validateHotkeyAssignment('focus', 'KeyQ', context(freed)), { ok: true });
});

test('holders: lists scene, loop, focus and local codes; unassigned ones are skipped', () => {
  const holders = hotkeyHolders(context());
  const byId = Object.fromEntries(holders.map((holder) => [holder.id, holder.code]));
  assert.equal(byId.previous, 'KeyA');
  assert.equal(byId.loop, 'KeyR');
  assert.equal(byId['focus:save'], 'KeyB');
  assert.equal(byId.markStart, 'KeyQ');
  assert.equal(Object.hasOwn(byId, 'menu'), false);
  assert.deepEqual(hotkeyHolders({}), []);
});

test('activeHotkeyCodes: only assigned local actions', () => {
  assert.deepEqual(activeHotkeyCodes(defaultHotkeys()), { markStart: 'KeyQ', markEnd: 'KeyE', toggle: 'KeyX' });
  assert.deepEqual(activeHotkeyCodes(sanitizeHotkeys({ codes: { focus: 'KeyU', toggle: null } })), { markStart: 'KeyQ', markEnd: 'KeyE', focus: 'KeyU' });
});

// ---- storage -----------------------------------------------------------------------------

function fakeArea(initial = {}) {
  const data = { ...initial };
  return { data, async get(key) { return key in data ? { [key]: data[key] } : {}; }, async set(values) { Object.assign(data, values); } };
}

test('storage: load returns defaults when empty and re-validates what was stored', async () => {
  assert.deepEqual(await loadHotkeys(fakeArea()), defaultHotkeys());
  const loaded = await loadHotkeys(fakeArea({ [HOTKEYS_KEY]: { codes: { focus: 'KeyU', menu: 'KeyK', toggle: 'Digit9' } } }));
  assert.equal(loaded.codes.focus, 'KeyU');
  assert.equal(loaded.codes.menu, null);
  assert.equal(loaded.codes.toggle, 'KeyX');
});

test('storage: save sanitises and round-trips; a failing area reports false instead of throwing', async () => {
  const area = fakeArea();
  assert.equal(await saveHotkeys({ codes: { focus: 'KeyU', menu: 'ArrowUp' } }, area), true);
  assert.equal(area.data[HOTKEYS_KEY].codes.menu, null);
  assert.equal((await loadHotkeys(area)).codes.focus, 'KeyU');
  const broken = { async get() { throw new Error('boom'); }, async set() { throw new Error('boom'); } };
  const quiet = console.error;
  console.error = () => {};
  try {
    assert.equal(await saveHotkeys(defaultHotkeys(), broken), false);
    assert.deepEqual(await loadHotkeys(broken), defaultHotkeys());
  } finally {
    console.error = quiet;
  }
});

test('storage: watch reacts to local changes of its own key only and unsubscribes', () => {
  const listeners = new Set();
  const events = { addListener: (fn) => listeners.add(fn), removeListener: (fn) => listeners.delete(fn) };
  const seen = [];
  const stop = watchHotkeys((hotkeys) => seen.push(hotkeys), events);
  const [listener] = listeners;
  listener({ [HOTKEYS_KEY]: { newValue: { codes: { focus: 'KeyU' } } } }, 'local');
  listener({ [HOTKEYS_KEY]: { newValue: { codes: { focus: 'KeyI' } } } }, 'sync');
  listener({ other: { newValue: 1 } }, 'local');
  listener({ [HOTKEYS_KEY]: { newValue: undefined } }, 'local');
  assert.equal(seen.length, 2);
  assert.equal(seen[0].codes.focus, 'KeyU');
  assert.deepEqual(seen[1], defaultHotkeys());
  stop();
  assert.equal(listeners.size, 0);
});

// ---- the key binder reads the assigned codes on every press ----------------------------------

function keyEvent(code, flags = {}) {
  const event = new Event('keydown', { cancelable: true });
  return Object.assign(event, { code, repeat: false, ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, ...flags });
}

function binderHarness(initial, extra = {}) {
  const doc = new EventTarget();
  const abort = new AbortController();
  const calls = [];
  let current = initial;
  const handlers = {};
  for (const id of ['markStart', 'markEnd', 'toggle', 'clear', 'exportPanel', 'focus', 'resetLayout', 'menu']) handlers[id] = () => calls.push(id);
  bindRangeLoopKeys({ doc, signal: abort.signal, enabled: () => true, isTyping: () => false, reserved: () => [], getKeys: () => current, handlers, ...extra });
  return { calls, press: (code, flags) => doc.dispatchEvent(keyEvent(code, flags)), set: (next) => (current = next), abort };
}

test('binder: a code assigned from the menu applies immediately, the old one stops', () => {
  const h = binderHarness({ markStart: 'KeyQ' });
  h.press('KeyQ');
  h.set({ markStart: 'KeyU' });
  h.press('KeyQ');
  h.press('KeyU');
  assert.deepEqual(h.calls, ['markStart', 'markStart']);
});

test('binder: new actions fire their handlers; unassigned ones do nothing', () => {
  const h = binderHarness({ focus: 'KeyU', menu: 'Semicolon', exportPanel: 'KeyO' });
  for (const code of ['KeyU', 'Semicolon', 'KeyO', 'KeyZ']) h.press(code);
  assert.deepEqual(h.calls, ['focus', 'menu', 'exportPanel']);
});

test('binder: modifiers, repeats and typing still block it; a code reserved by another action keeps its meaning', () => {
  let typing = false;
  const h = binderHarness({ focus: 'KeyU' }, { isTyping: () => typing, reserved: () => ['KeyU'] });
  h.press('KeyU');
  assert.deepEqual(h.calls, [], 'reserved by another PolyLingo action');
  const h2 = binderHarness({ focus: 'KeyU' }, { isTyping: () => typing });
  h2.press('KeyU', { ctrlKey: true });
  h2.press('KeyU', { shiftKey: true });
  h2.press('KeyU', { repeat: true });
  typing = true;
  h2.press('KeyU');
  assert.deepEqual(h2.calls, []);
  typing = false;
  h2.press('KeyU');
  assert.deepEqual(h2.calls, ['focus']);
});

test('binder: without getKeys it keeps the original fixed Q / E / X', () => {
  const doc = new EventTarget();
  const calls = [];
  bindRangeLoopKeys({ doc, signal: new AbortController().signal, enabled: () => true, isTyping: () => false, handlers: { markStart: () => calls.push('a'), markEnd: () => calls.push('b'), toggle: () => calls.push('c') } });
  for (const code of ['KeyQ', 'KeyE', 'KeyX']) doc.dispatchEvent(keyEvent(code));
  assert.deepEqual(calls, ['a', 'b', 'c']);
});
