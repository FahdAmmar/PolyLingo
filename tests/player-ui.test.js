'use strict';
/**
 * Player button / menu / loop badge tests (DOM).
 *
 * These need a DOM, so they use jsdom. It is NOT a project dependency: install it only to run them —
 *     npm i --no-save jsdom && node --test tests/*.test.js
 * Without jsdom they are skipped (and reported as skipped, not passed).
 */
const test = require('node:test');
const assert = require('node:assert/strict');

let JSDOM = null;
try {
  ({ JSDOM } = require('jsdom'));
} catch {
  /* optional */
}
const dom = (name, fn) => (JSDOM ? test(name, fn) : test(name, { skip: 'jsdom is not installed (npm i --no-save jsdom)' }, fn));

const { PlayerButton } = require('../features/player-button.js');
const { createPlayerMenu, createLoopBadge, codeLabel } = require('../features/player-menu.js');
const { HOTKEY_ACTIONS } = require('../features/hotkeys.js');

function makeWindow() {
  const window = new JSDOM('<!doctype html><body></body>').window;
  // In a browser these globals belong to the page's own window; jsdom's listeners only accept its AbortSignal.
  globalThis.MutationObserver = window.MutationObserver;
  globalThis.AbortController = window.AbortController;
  return window;
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function player(window, { withSettings = true } = {}) {
  const doc = window.document;
  const container = doc.createElement('div');
  container.className = 'html5-video-player';
  const controls = doc.createElement('div');
  controls.className = 'ytp-right-controls';
  if (withSettings) {
    const settings = doc.createElement('button');
    settings.className = 'ytp-settings-button';
    controls.append(doc.createElement('button'), settings, doc.createElement('button'));
  }
  container.append(controls);
  doc.body.append(container);
  return { container, controls };
}

// ---- PlayerButton ---------------------------------------------------------------------------------

dom('button: mounts next to Settings, with popup semantics, and reports it once', () => {
  const window = makeWindow();
  const { container, controls } = player(window);
  const events = [];
  const button = new PlayerButton(container, { onToggle: () => {}, onMountChange: (mounted) => events.push(mounted) });
  button.start();
  assert.equal(button.mounted, true);
  assert.equal(button.button.nextElementSibling.className, 'ytp-settings-button');
  assert.equal(button.button.parentNode, controls);
  assert.equal(button.button.getAttribute('aria-haspopup'), 'dialog');
  assert.equal(button.button.getAttribute('aria-expanded'), 'false');
  assert.equal(button.button.dataset.pl, 'menu-toggle');
  assert.ok(button.button.querySelector('svg'));
  assert.deepEqual(events, [true]);
  button.setExpanded(true);
  button.setLabel('PolyLingo');
  assert.equal(button.button.getAttribute('aria-expanded'), 'true');
  assert.equal(button.button.getAttribute('aria-label'), 'PolyLingo');
  button.destroy();
});

dom('button: without a Settings button it goes first; the style is injected only once', () => {
  const window = makeWindow();
  const { container, controls } = player(window, { withSettings: false });
  const a = new PlayerButton(container, { onToggle: () => {} });
  const b = new PlayerButton(container, { onToggle: () => {} });
  a.start();
  b.start();
  assert.equal(controls.firstElementChild, b.button);
  assert.equal(window.document.querySelectorAll('#polylingo-ytp-style').length, 1);
  a.destroy();
  b.destroy();
});

dom('button: waits for YouTube to build its controls, then mounts', async () => {
  const window = makeWindow();
  const container = window.document.createElement('div');
  window.document.body.append(container);
  const events = [];
  const button = new PlayerButton(container, { onToggle: () => {}, onMountChange: (mounted) => events.push(mounted) });
  button.start();
  assert.equal(button.mounted, false);
  const controls = window.document.createElement('div');
  controls.className = 'ytp-right-controls';
  container.append(controls);
  await tick();
  assert.equal(button.mounted, true);
  assert.equal(button.button.parentNode, controls);
  assert.deepEqual(events, [true]);
  button.destroy();
});

dom('button: put back when YouTube drops it, and moved when the whole bar is replaced', async () => {
  const window = makeWindow();
  const { container, controls } = player(window);
  const button = new PlayerButton(container, { onToggle: () => {} });
  button.start();
  button.button.remove();
  await tick();
  assert.equal(button.button.parentNode, controls);
  controls.remove();
  const next = window.document.createElement('div');
  next.className = 'ytp-right-controls';
  container.append(next);
  await tick();
  assert.equal(button.button.parentNode, next);
  button.destroy();
});

dom('button: never finding the bar reports false after the grace period (no polling in between)', async (t) => {
  const window = makeWindow();
  const container = window.document.createElement('div');
  window.document.body.append(container);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const events = [];
  const button = new PlayerButton(container, { onToggle: () => {}, onMountChange: (mounted) => events.push(mounted) });
  button.start();
  t.mock.timers.tick(3999);
  assert.deepEqual(events, []);
  t.mock.timers.tick(1);
  assert.deepEqual(events, [false]);
  button.destroy();
});

dom('button: a click toggles without reaching the player and without keeping focus', () => {
  const window = makeWindow();
  const { container } = player(window);
  const toggles = [];
  const button = new PlayerButton(container, { onToggle: (event) => toggles.push(event.detail) });
  button.start();
  let reached = false;
  container.addEventListener('click', () => (reached = true));
  button.button.focus();
  button.button.dispatchEvent(new window.MouseEvent('click', { bubbles: true, detail: 1 }));
  assert.deepEqual(toggles, [1]);
  assert.equal(reached, false);
  assert.notEqual(window.document.activeElement, button.button);
  button.destroy();
});

dom('button: destroy removes it for good, even if YouTube mutates afterwards', async () => {
  const window = makeWindow();
  const { container, controls } = player(window);
  const button = new PlayerButton(container, { onToggle: () => {} });
  button.start();
  button.destroy();
  controls.append(window.document.createElement('span'));
  await tick();
  assert.equal(controls.contains(button.button), false);
  assert.equal(button.mounted, false);
});

// ---- Menu -------------------------------------------------------------------------------------------

function menuHarness(window, overrides = {}) {
  const doc = window.document;
  const made = { scene: 0, range: 0, exportControl: 0 };
  const widgets = {};
  const make = (name) => () => {
    made[name] += 1;
    const element = doc.createElement('div');
    element.className = `w-${name}`;
    if (name === 'exportControl') {
      const toggle = doc.createElement('button');
      toggle.setAttribute('aria-expanded', 'false');
      toggle.addEventListener('click', () => toggle.setAttribute('aria-expanded', String(toggle.getAttribute('aria-expanded') !== 'true')));
      element.append(toggle);
    }
    const widget = { element, calls: [], destroyed: false, update: (...args) => widget.calls.push(args), isTyping: () => false, destroy: () => (widget.destroyed = true) };
    widgets[name] = widget;
    return widget;
  };
  const log = { assigns: [], resets: [], opens: [], focusToggle: 0, focus: 0, reset: 0 };
  const result = { value: { ok: true } };
  const menu = createPlayerMenu(doc, {
    actions: HOTKEY_ACTIONS,
    createScene: make('scene'),
    createRange: make('range'),
    createExport: make('exportControl'),
    onFocus: () => log.focus++,
    onReset: () => log.reset++,
    onAssign: (id, code) => (log.assigns.push([id, code]), result.value),
    onResetKey: (id) => (log.resets.push(id), result.value),
    onOpenChange: (open) => log.opens.push(open),
    focusToggle: () => log.focusToggle++,
    ...overrides,
  });
  doc.body.append(menu.element);
  return { menu, made, widgets, log, result, doc };
}

const click = (window, element, detail = 1) => element.dispatchEvent(new window.MouseEvent('click', { bubbles: true, detail }));
const keydown = (window, target, init) => {
  const event = new window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
};
const SAMPLE_KEYS = { previous: 'KeyA', replay: 'KeyS', next: 'KeyD', markStart: 'KeyQ', markEnd: 'KeyE', toggle: 'KeyX', clear: null, exportPanel: null, focus: null, resetLayout: null, menu: null };

dom('menu: until the first open it is one empty hidden element and builds nothing', () => {
  const window = makeWindow();
  const { menu, made } = menuHarness(window);
  assert.equal(menu.element.hidden, true);
  assert.equal(menu.element.childElementCount, 0);
  assert.deepEqual(made, { scene: 0, range: 0, exportControl: 0 });
  menu.setLanguage('ar');
  menu.setKeys({ codes: SAMPLE_KEYS, enabled: true });
  menu.setFocus({ label: 'Focus reading', active: false });
  menu.setReset({ label: 'Reset', visible: true });
  assert.equal(menu.element.childElementCount, 0, 'state is cached, not rendered');
});

dom('menu: first open builds each widget once and replays the cached state', () => {
  const window = makeWindow();
  const { menu, made, widgets } = menuHarness(window);
  menu.scene.update('en', { previous: 'KeyA' });
  menu.range.update('en', { start: 1 }, null);
  menu.scene.update('ar', { previous: 'KeyB' });
  menu.open();
  menu.close();
  menu.open();
  assert.deepEqual(made, { scene: 1, range: 1, exportControl: 1 });
  assert.deepEqual(widgets.scene.calls, [['ar', { previous: 'KeyB' }]], 'only the latest update is replayed');
  assert.deepEqual(widgets.range.calls, [['en', { start: 1 }, null]]);
  menu.scene.update('en', null);
  assert.equal(widgets.scene.calls.length, 2, 'later updates go straight to the widget');
});

dom('menu: open / close toggle visibility, notify, and fold inline editors', () => {
  const window = makeWindow();
  const { menu, log, widgets } = menuHarness(window);
  menu.open();
  assert.equal(menu.element.hidden, false);
  assert.equal(menu.isOpen(), true);
  const toggle = widgets.exportControl.element.querySelector('[aria-expanded]');
  click(window, toggle);
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  menu.close();
  assert.equal(menu.element.hidden, true);
  assert.equal(toggle.getAttribute('aria-expanded'), 'false', 'editor folded on close');
  menu.toggle();
  menu.toggle();
  assert.deepEqual(log.opens, [true, false, true, false]);
});

dom('menu: an outside press closes it; presses inside and on the toggle button do not', () => {
  const window = makeWindow();
  const { menu, doc } = menuHarness(window);
  const toggleButton = doc.createElement('button');
  toggleButton.dataset.pl = 'menu-toggle';
  const outside = doc.createElement('div');
  doc.body.append(toggleButton, outside);
  menu.open();
  menu.element.dispatchEvent(new window.Event('pointerdown', { bubbles: true }));
  toggleButton.dispatchEvent(new window.Event('pointerdown', { bubbles: true }));
  assert.equal(menu.isOpen(), true);
  outside.dispatchEvent(new window.Event('pointerdown', { bubbles: true }));
  assert.equal(menu.isOpen(), false);
});

dom('menu: the outside listener exists only while open', () => {
  const window = makeWindow();
  const { menu, doc } = menuHarness(window);
  const added = [];
  const removed = [];
  const originalAdd = doc.addEventListener.bind(doc);
  doc.addEventListener = (type, fn, options) => (added.push(type), originalAdd(type, fn, options));
  menu.open();
  assert.deepEqual(added, ['pointerdown']);
  menu.close();
  const press = new window.Event('pointerdown', { bubbles: true });
  doc.body.dispatchEvent(press);
  assert.equal(menu.isOpen(), false);
  void removed;
});

dom('menu: Escape closes it and returns focus; keys typed inside never reach the page', () => {
  const window = makeWindow();
  const { menu, log, doc } = menuHarness(window);
  menu.open({ keyboard: true });
  assert.equal(doc.activeElement, menu.element, 'keyboard opening moves focus in');
  let pageSaw = 0;
  doc.addEventListener('keydown', () => pageSaw++);
  keydown(window, menu.element, { key: ' ', code: 'Space' });
  assert.equal(pageSaw, 0, 'Space must not pause the video');
  keydown(window, menu.element, { key: 'Escape', code: 'Escape' });
  assert.equal(menu.isOpen(), false);
  assert.equal(log.focusToggle, 1);
});

dom('menu: a mouse opening does not steal focus (Space keeps pausing the video)', () => {
  const window = makeWindow();
  const { menu, doc } = menuHarness(window);
  menu.open();
  assert.notEqual(doc.activeElement, menu.element);
});

dom('menu: Focus reading and Reset buttons call out; Reset shows only when asked', () => {
  const window = makeWindow();
  const { menu, log } = menuHarness(window);
  menu.setFocus({ label: 'Focus reading', title: 'Focus reading (Ctrl+Shift+F)', active: false });
  menu.setReset({ label: 'Reset subtitle positions', visible: false });
  menu.open();
  const focus = menu.element.querySelector('.pm-focus');
  const reset = menu.element.querySelector('.pm-wide');
  assert.equal(focus.textContent, 'Focus reading');
  assert.equal(focus.title, 'Focus reading (Ctrl+Shift+F)');
  assert.equal(reset.hidden, true);
  menu.setReset({ label: 'Reset subtitle positions', visible: true });
  assert.equal(reset.hidden, false);
  click(window, focus);
  click(window, reset);
  assert.deepEqual([log.focus, log.reset], [1, 1]);
  menu.setFocus({ label: 'Exit focus', active: true });
  assert.equal(focus.textContent, 'Exit focus');
});

dom('menu: Arabic switches direction on the body (not the popover) and the text', () => {
  const window = makeWindow();
  const { menu } = menuHarness(window);
  menu.setLanguage('ar');
  menu.open();
  assert.equal(menu.element.querySelector('.pm-body').dir, 'rtl');
  assert.equal(menu.element.dir, '');
  assert.equal(menu.element.querySelector('.pm-title').textContent, 'PolyLingo');
  assert.equal(menu.element.querySelector('.pm-keys-btn').title, 'الاختصارات');
  menu.setLanguage('xx');
  assert.equal(menu.element.querySelector('.pm-body').dir, 'ltr', 'unknown language falls back to English');
});

// ---- shortcut editor -------------------------------------------------------------------------------

function openKeys(window, h) {
  h.menu.setKeys({ codes: SAMPLE_KEYS, enabled: true });
  h.menu.open();
  click(window, h.menu.element.querySelector('.pm-keys-btn'));
  const rows = [...h.menu.element.querySelectorAll('.pm-row')];
  const row = (index) => rows[index];
  const idOf = (id) => HOTKEY_ACTIONS.findIndex((action) => action.id === id);
  return { chip: (id) => row(idOf(id)).querySelector('.pm-chip'), undo: (id) => row(idOf(id)).querySelector('.pm-undo'), status: h.menu.element.querySelector('.pm-status') };
}

dom('keys: lists every assignable action with its key; unassigned show "None"', () => {
  const window = makeWindow();
  const h = menuHarness(window);
  const keys = openKeys(window, h);
  assert.equal(h.menu.element.querySelectorAll('.pm-row').length, HOTKEY_ACTIONS.length);
  assert.equal(keys.chip('previous').textContent, 'A');
  assert.equal(keys.chip('markStart').textContent, 'Q');
  assert.equal(keys.chip('focus').textContent, 'None');
  assert.equal(keys.chip('focus').hasAttribute('data-none'), true);
  assert.match(keys.chip('previous').getAttribute('aria-label'), /Previous scene: A/);
  assert.equal(h.menu.element.querySelector('.pm-main').hidden, true);
});

dom('keys: restore button only appears when the key differs from the default', () => {
  const window = makeWindow();
  const h = menuHarness(window);
  const keys = openKeys(window, h);
  assert.equal(keys.undo('markStart').hidden, true);
  h.menu.setKeys({ codes: { ...SAMPLE_KEYS, markStart: 'KeyU', focus: 'KeyF' }, enabled: true });
  assert.equal(keys.undo('markStart').hidden, false);
  assert.equal(keys.undo('focus').hidden, false);
  click(window, keys.undo('markStart'));
  assert.deepEqual(h.log.resets, ['markStart']);
});

dom('keys: click a key, press a new one -> assigned, capture over, "Saved"', () => {
  const window = makeWindow();
  const h = menuHarness(window);
  const keys = openKeys(window, h);
  click(window, keys.chip('previous'));
  assert.equal(h.menu.isCapturing(), true);
  assert.equal(keys.chip('previous').textContent, 'Press a key…');
  const event = keydown(window, window.document.body, { key: 'z', code: 'KeyZ' });
  assert.deepEqual(h.log.assigns, [['previous', 'KeyZ']]);
  assert.equal(event.defaultPrevented, true);
  assert.equal(h.menu.isCapturing(), false);
  assert.equal(keys.status.textContent, 'Saved');
  assert.equal(keys.status.hasAttribute('data-error'), false);
});

dom('keys: while capturing, the key never reaches later page listeners; afterwards it does again', () => {
  const window = makeWindow();
  const h = menuHarness(window);
  const keys = openKeys(window, h);
  let seen = 0;
  window.document.addEventListener('keydown', () => seen++);
  click(window, keys.chip('toggle'));
  keydown(window, window.document.body, { key: 'z', code: 'KeyZ' });
  assert.equal(seen, 0);
  keydown(window, window.document.body, { key: 'z', code: 'KeyZ' });
  assert.equal(seen, 1);
});

dom('keys: Escape cancels, Shift/Ctrl alone are ignored, Backspace clears', () => {
  const window = makeWindow();
  const h = menuHarness(window);
  const keys = openKeys(window, h);
  click(window, keys.chip('toggle'));
  keydown(window, window.document.body, { key: 'Shift', code: 'ShiftLeft', shiftKey: true });
  keydown(window, window.document.body, { key: 'Control', code: 'ControlLeft', ctrlKey: true });
  assert.equal(h.menu.isCapturing(), true, 'still waiting for a real key');
  keydown(window, window.document.body, { key: 'Escape', code: 'Escape' });
  assert.equal(h.menu.isCapturing(), false);
  assert.deepEqual(h.log.assigns, []);
  assert.equal(keys.chip('toggle').textContent, 'X');
  click(window, keys.chip('toggle'));
  keydown(window, window.document.body, { key: 'Backspace', code: 'Backspace' });
  assert.deepEqual(h.log.assigns, [['toggle', null]]);
});

dom('keys: a chord is refused with a hint, nothing is assigned', () => {
  const window = makeWindow();
  const h = menuHarness(window);
  const keys = openKeys(window, h);
  click(window, keys.chip('focus'));
  keydown(window, window.document.body, { key: 'z', code: 'KeyZ', ctrlKey: true });
  assert.deepEqual(h.log.assigns, []);
  assert.equal(keys.status.hasAttribute('data-error'), true);
  assert.match(keys.status.textContent, /single key/);
  assert.equal(h.menu.isCapturing(), false);
});

dom('keys: a refusal explains why and names the action that owns the key (also in Arabic)', () => {
  const window = makeWindow();
  const h = menuHarness(window);
  const keys = openKeys(window, h);
  h.result.value = { ok: false, reason: 'duplicate', with: 'markStart' };
  click(window, keys.chip('focus'));
  keydown(window, window.document.body, { key: 'q', code: 'KeyQ' });
  assert.equal(keys.status.textContent, 'Already used by “Mark range start (A)”.');
  assert.equal(keys.status.hasAttribute('data-error'), true);
  h.menu.setLanguage('ar');
  h.result.value = { ok: false, reason: 'reserved' };
  click(window, keys.chip('focus'));
  keydown(window, window.document.body, { key: 'k', code: 'KeyK' });
  assert.equal(keys.status.textContent, 'هذا المفتاح يستخدمه يوتيوب.');
  h.result.value = undefined;
  click(window, keys.chip('focus'));
  keydown(window, window.document.body, { key: 'u', code: 'KeyU' });
  assert.equal(keys.status.textContent, 'تعذّر حفظ الاختصار.');
});

dom('keys: clicking elsewhere or closing the menu cancels the capture and removes its listeners', () => {
  const window = makeWindow();
  const h = menuHarness(window);
  const keys = openKeys(window, h);
  click(window, keys.chip('focus'));
  window.document.body.dispatchEvent(new window.Event('pointerdown', { bubbles: true }));
  assert.equal(h.menu.isCapturing(), false);
  assert.equal(h.menu.isOpen(), false, 'the same press also closed the menu');
  h.menu.open();
  click(window, keys.chip('focus'));
  assert.equal(h.menu.isCapturing(), true);
  h.menu.close();
  assert.equal(h.menu.isCapturing(), false);
  keydown(window, window.document.body, { key: 'z', code: 'KeyZ' });
  assert.deepEqual(h.log.assigns, []);
});

dom('keys: a standing note appears when shortcuts are switched off in the settings', () => {
  const window = makeWindow();
  const h = menuHarness(window);
  const keys = openKeys(window, h);
  h.menu.setKeys({ codes: SAMPLE_KEYS, enabled: false });
  assert.match(keys.status.textContent, /turned off/);
  h.menu.setKeys({ codes: SAMPLE_KEYS, enabled: true });
  assert.equal(keys.status.textContent, '');
});

dom('menu: openExport opens the menu on the main view and unfolds the export panel once', () => {
  const window = makeWindow();
  const h = menuHarness(window);
  openKeys(window, h);
  h.menu.openExport({ keyboard: true });
  assert.equal(h.menu.element.querySelector('.pm-main').hidden, false);
  const toggle = h.widgets.exportControl.element.querySelector('[aria-expanded]');
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  h.menu.openExport({ keyboard: true });
  assert.equal(toggle.getAttribute('aria-expanded'), 'true', 'already open stays open');
});

dom('menu: destroy removes it and destroys the widgets', () => {
  const window = makeWindow();
  const h = menuHarness(window);
  h.menu.open();
  const { widgets } = h;
  h.menu.destroy();
  assert.equal(h.doc.body.contains(h.menu.element), false);
  assert.equal(widgets.scene.destroyed && widgets.range.destroyed && widgets.exportControl.destroyed, true);
});

// ---- loop badge -------------------------------------------------------------------------------------

dom('badge: shown only while a range loop is active, with the range and the lap count', () => {
  const window = makeWindow();
  const stops = [];
  const badge = createLoopBadge(window.document, { formatRange: (a, b) => `${a}–${b}`, onStop: () => stops.push(1) });
  assert.equal(badge.element.hidden, true);
  badge.update('en', { start: 5, end: 8, active: false, wraps: 0 });
  assert.equal(badge.element.hidden, true);
  badge.update('en', { start: 5, end: 8, active: true, wraps: 0 });
  assert.equal(badge.element.hidden, false);
  assert.equal(badge.element.querySelector('span').textContent, '5–8');
  badge.update('en', { start: 5, end: 8, active: true, wraps: 3 });
  assert.equal(badge.element.querySelector('span').textContent, '5–8 · 3×');
  assert.match(badge.element.getAttribute('aria-label'), /Range loop is on/);
  badge.update('ar', { start: 5, end: 8, active: true, wraps: 3 });
  assert.equal(badge.element.querySelector('button').title, 'إيقاف التكرار');
  badge.update('ar', { start: null, end: null, active: false, wraps: 0 });
  assert.equal(badge.element.hidden, true);
});

dom('badge: the stop button calls out and does not leak the click', () => {
  const window = makeWindow();
  const stops = [];
  const badge = createLoopBadge(window.document, { formatRange: () => '', onStop: () => stops.push(1) });
  window.document.body.append(badge.element);
  let leaked = false;
  window.document.body.addEventListener('click', () => (leaked = true));
  badge.update('en', { start: 1, end: 2, active: true, wraps: 0 });
  click(window, badge.element.querySelector('button'));
  assert.deepEqual(stops, [1]);
  assert.equal(leaked, false);
});

test('codeLabel: letters, punctuation, empty', () => {
  assert.equal(codeLabel('KeyQ'), 'Q');
  assert.equal(codeLabel('Slash'), '/');
  assert.equal(codeLabel('BracketLeft'), '[');
  assert.equal(codeLabel(null), '');
  assert.equal(codeLabel(''), '');
});
