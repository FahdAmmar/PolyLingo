/**
 * Review reminder — PolyLingo 0.4
 *
 * Optional and off by default. When the learner turns it on (hub → Settings → Reminder):
 *   - the toolbar icon shows how many cards are due (a badge);
 *   - once a day, after the chosen hour, one notification says so, if at least `minDue` cards are due.
 * Click the notification and the review page opens.
 *
 * Privacy and cost
 * - Two optional permissions, `alarms` and `notifications`, asked for only when the switch is turned on and given
 *   back when it is turned off. Nothing is sent anywhere; everything is computed from the device's own storage.
 * - One alarm, every 60 minutes, only while the reminder is on. No listener on `storage.onChanged`, which would wake
 *   the worker on every saved word and every cached subtitle track.
 *
 * `createReminder(deps)` gets the browser APIs as `deps.api` (the object `chrome`) and reads `api.alarms`,
 * `api.notifications` and `api.action` when it needs them, because an optional API does not exist until its
 * permission is granted. The service worker and the settings page use the same code.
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

  const REMINDER_KEY = 'polylingo.reminder';
  const HUB_PREFS_KEY = 'polylingo.hub';
  const SETTINGS_KEY = 'polylingo.settings';
  const ALARM_NAME = 'polylingo-review';
  const NOTIFICATION_ID = 'polylingo-review';
  const PERIOD_MINUTES = 60;
  const REMINDER_PERMISSIONS = Object.freeze(['alarms', 'notifications']);
  const MIN_DUE_CHOICES = Object.freeze([1, 5, 10, 20]);
  const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

  const TEXT = {
    en: {
      title: 'Time to review',
      one: '1 card is due for review.',
      many: '{n} cards are due for review.',
    },
    ar: {
      title: 'حان وقت المراجعة',
      one: 'عندك بطاقة واحدة مستحقة للمراجعة.',
      many: 'عندك {n} بطاقة مستحقة للمراجعة.',
    },
  };

  /** @param {unknown} raw @returns {{enabled:boolean, hour:number, minDue:number, lastDay:string}} */
  function sanitizeReminder(raw) {
    const r = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? /** @type {any} */ (raw) : {};
    const hour = Number.isInteger(r.hour) && r.hour >= 0 && r.hour <= 23 ? r.hour : 18;
    const minDue = MIN_DUE_CHOICES.includes(r.minDue) ? r.minDue : 1;
    return { enabled: r.enabled === true, hour, minDue, lastDay: typeof r.lastDay === 'string' && DAY_KEY.test(r.lastDay) ? r.lastDay : '' };
  }

  /** Cards that are due right now: reviews and cards in (re)learning. New cards and cards "due soon" are not counted. */
  function countDue(items, now) {
    let n = 0;
    for (const item of items) if (item.kind !== 'new' && item.state.due <= now) n++;
    return n;
  }

  /**
   * @param {{prefs:ReturnType<typeof sanitizeReminder>, due:number, day:string, hour:number}} input
   * @returns {{badge:string, notify:boolean}}
   */
  function decide({ prefs, due, day, hour }) {
    if (!prefs.enabled) return { badge: '', notify: false };
    return {
      badge: due <= 0 ? '' : due > 99 ? '99+' : String(due),
      notify: due >= prefs.minDue && hour >= prefs.hour && prefs.lastDay !== day,
    };
  }

  function notificationText(language, due) {
    const t = language === 'ar' ? TEXT.ar : TEXT.en;
    return { title: t.title, message: due === 1 ? t.one : t.many.replace('{n}', String(due)) };
  }

  /**
   * @param {{api:any, features:Record<string, any>, now?:()=>number}} deps
   *   `features` is PolyLingoFeatures (vocab-tools, srs, stats loaded); `api` is `chrome`.
   */
  function createReminder({ api, features: F, now = Date.now }) {
    async function readAll() {
      return F.readStored(api.storage.local, { prefixes: [F.VOCAB_PREFIX], exact: [F.SRS_KEY, REMINDER_KEY, HUB_PREFS_KEY] });
    }

    async function uiLanguage() {
      try {
        const setting = (await api.storage.sync.get(SETTINGS_KEY))[SETTINGS_KEY]?.uiLanguage;
        if (setting === 'ar' || setting === 'en') return setting;
      } catch {
        /* fall back to the browser language */
      }
      return String(api.i18n?.getUILanguage?.() ?? 'en').toLowerCase().startsWith('ar') ? 'ar' : 'en';
    }

    async function setBadge(text) {
      try {
        await api.action?.setBadgeText({ text });
        if (text !== '') await api.action?.setBadgeBackgroundColor({ color: '#0d9488' });
      } catch {
        /* a badge is a courtesy */
      }
    }

    /** Counts the due cards, updates the badge and, at most once a day, notifies. @returns {Promise<{due:number, notified:boolean}>} */
    async function run(at = now()) {
      const all = await readAll();
      const prefs = sanitizeReminder(all[REMINDER_KEY]);
      if (!prefs.enabled) {
        await setBadge('');
        return { due: 0, notified: false };
      }
      const cards = F.readVocab(all);
      const srs = F.sanitizeSrsData(all[F.SRS_KEY]);
      const queue = F.buildQueue(cards, srs, at, { newLimit: 0, today: F.dayKey(at) });
      const due = countDue(queue, at);
      const decision = decide({ prefs, due, day: F.dayKey(at), hour: new Date(at).getHours() });
      await setBadge(decision.badge);
      if (!decision.notify || !api.notifications) return { due, notified: false };
      try {
        const text = notificationText(await uiLanguage(), due);
        await api.notifications.create(NOTIFICATION_ID, { type: 'basic', iconUrl: api.runtime.getURL('icons/icon128.png'), title: text.title, message: text.message });
        await api.storage.local.set({ [REMINDER_KEY]: { ...prefs, lastDay: F.dayKey(at) } });
        return { due, notified: true };
      } catch (error) {
        console.error('[PolyLingo] reminder notification failed', error);
        return { due, notified: false };
      }
    }

    /** Makes the alarm match the preference: one alarm while it is on, none (and no badge) while it is off. */
    async function schedule() {
      const prefs = sanitizeReminder((await api.storage.local.get(REMINDER_KEY))[REMINDER_KEY]);
      if (!api.alarms) return prefs.enabled ? 'unavailable' : 'off';
      if (!prefs.enabled) {
        await api.alarms.clear(ALARM_NAME);
        await setBadge('');
        return 'off';
      }
      if (!(await api.alarms.get(ALARM_NAME))) api.alarms.create(ALARM_NAME, { delayInMinutes: 1, periodInMinutes: PERIOD_MINUTES });
      return 'on';
    }

    return { run, schedule };
  }

  return { REMINDER_KEY, ALARM_NAME, NOTIFICATION_ID, REMINDER_PERMISSIONS, MIN_DUE_CHOICES, sanitizeReminder, countDue, decide, notificationText, createReminder };
});
