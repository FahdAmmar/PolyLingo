/** Tab registry and the few things the hub tabs share (preferences, "today"). */
(function (root) {
  'use strict';
  const PREFS_KEY = 'polylingo.hub';
  const defaults = () => ({ newLimit: 10, mode: 'recall', kind: 'all', language: 'all', retention: 0.9 });

  function sanitizePrefs(raw) {
    const d = defaults();
    const r = typeof raw === 'object' && raw !== null ? raw : {};
    return {
      newLimit: typeof r.newLimit === 'number' && Number.isFinite(r.newLimit) ? Math.min(50, Math.max(0, Math.round(r.newLimit))) : d.newLimit,
      retention: typeof r.retention === 'number' && Number.isFinite(r.retention) ? Math.round(Math.min(0.99, Math.max(0.7, r.retention)) * 100) / 100 : d.retention,
      mode: r.mode === 'dictation' ? 'dictation' : 'recall',
      kind: r.kind === 'word' || r.kind === 'sentence' ? r.kind : 'all',
      language: typeof r.language === 'string' && /^(all|[a-zA-Z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,2})$/.test(r.language) ? r.language : 'all',
    };
  }

  const tabs = [];
  root.HubTabs = {
    PREFS_KEY,
    tabs,
    register: (tab) => tabs.push(tab),
    sanitizePrefs,
    async loadPrefs() {
      return sanitizePrefs((await chrome.storage.local.get(PREFS_KEY))[PREFS_KEY]);
    },
    async savePrefs(patch) {
      const next = sanitizePrefs({ ...(await this.loadPrefs()), ...patch });
      await chrome.storage.local.set({ [PREFS_KEY]: next });
      return next;
    },
  };
})(globalThis);
