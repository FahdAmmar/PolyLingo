'use strict';
/** A small in-memory `chrome` for page tests: storage areas, onChanged, permissions, tabs, runtime. */
function area(name, bus) {
  const data = {};
  const read = (keys) => {
    if (keys === null || keys === undefined) return { ...data };
    const list = Array.isArray(keys) ? keys : [keys];
    const out = {};
    for (const k of list) if (k in data) out[k] = data[k];
    return out;
  };
  const emit = (changes) => { if (Object.keys(changes).length) for (const l of bus) l(changes, name); };
  return {
    data,
    async get(keys) { return JSON.parse(JSON.stringify(read(keys))); },
    async getKeys() { return Object.keys(data); },
    async set(items) {
      const changes = {};
      for (const [k, v] of Object.entries(items)) {
        changes[k] = { oldValue: data[k], newValue: JSON.parse(JSON.stringify(v)) };
        data[k] = changes[k].newValue;
      }
      emit(changes);
    },
    async remove(keys) {
      const changes = {};
      for (const k of Array.isArray(keys) ? keys : [keys]) if (k in data) { changes[k] = { oldValue: data[k] }; delete data[k]; }
      emit(changes);
    },
  };
}

function createFakeChrome({ granted = false, grantOnRequest = true } = {}) {
  const bus = [];
  const state = { granted, requested: [], removed: [], tabs: [], alarms: {}, badge: '', notifications: [] };
  const chrome = {
    storage: {
      local: area('local', bus), sync: area('sync', bus), session: area('session', bus),
      onChanged: { addListener: (fn) => bus.push(fn), removeListener: (fn) => bus.splice(bus.indexOf(fn), 1) },
    },
    runtime: {
      id: 'test-extension', getManifest: () => ({ version: '0.0.0-test', optional_permissions: ['alarms', 'notifications'] }), getURL: (p) => `chrome-extension://test-extension/${p}`, lastError: undefined,
      sendMessage: (_m, cb) => cb?.(undefined), onMessage: { addListener() {}, removeListener() {} },
    },
    permissions: {
      async contains() { return state.granted; },
      async request(p) { state.requested.push(p); if (grantOnRequest) state.granted = true; return grantOnRequest; },
      async remove(p) { state.removed.push(p); state.granted = false; return true; },
    },
    tabs: { create: async (o) => { state.tabs.push(o); } },
    alarms: {
      create(name, info) { state.alarms[name] = info; },
      async get(name) { return state.alarms[name]; },
      async clear(name) { const had = name in state.alarms; delete state.alarms[name]; return had; },
    },
    action: { async setBadgeText({ text }) { state.badge = text; }, async setBadgeBackgroundColor() {} },
    notifications: { async create(id, options) { state.notifications.push({ id, ...options }); return id; } },
    i18n: { getUILanguage: () => 'en' },
  };
  return { chrome, state };
}

async function waitFor(fn, { timeout = 4000, step = 10, label = 'condition' } = {}) {
  const start = Date.now();
  for (;;) {
    let value;
    try { value = await fn(); } catch { value = undefined; }
    if (value) return value;
    if (Date.now() - start > timeout) throw new Error(`timed out waiting for ${label}`);
    await new Promise((r) => setTimeout(r, step));
  }
}

module.exports = { createFakeChrome, waitFor };
