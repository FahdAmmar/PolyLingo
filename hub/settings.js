/** Settings tab: switches for the 0.1 features, the optional dictionary permission, data controls. */
(function () {
  'use strict';
  const { h, langName } = PLPage;
  const PL = PolyLingoFeatures;
  const DEFINITION_LANGS = ['ar', 'de', 'fr', 'es', 'it', 'pt', 'tr', 'ru'];

  function toggle(id, label, hint, checked, onChange) {
    const input = h('input', { type: 'checkbox', id, role: 'switch', checked });
    input.addEventListener('change', () => onChange(input.checked, input));
    return h('div', { class: 'stack' }, h('label', { class: 'switch', for: id }, input, h('span', { class: 'track' }), h('span', { text: label })), hint ? h('p', { class: 'muted', text: hint }) : null);
  }

  HubTabs.register({
    id: 'settings',
    async render(root, ctx) {
      const { t, ui, toast, extras } = ctx;
      const origins = { origins: [PL.WIKTIONARY_ORIGIN] };
      const hasPermission = async () => { try { return await chrome.permissions.contains(origins); } catch { return false; } };
      let granted = await hasPermission();
      const prefs = await HubTabs.loadPrefs();
      const e = extras.get();
      root.append(h('h2', { text: t('settings.title') }));

      // learning aids
      root.append(h('section', { class: 'card stack', 'aria-labelledby': 's1' },
        h('h3', { id: 's1', text: t('settings.aids') }),
        toggle('smart', t('settings.smartAsr'), t('settings.smartAsrHint'), e.smartAsr, (v) => extras.set({ smartAsr: v })),
        toggle('pairs', t('settings.channelPairs'), t('settings.channelPairsHint'), e.channelPairs, (v) => extras.set({ channelPairs: v })),
        toggle('known', t('settings.knownColors'), t('settings.knownColorsHint'), e.knownColors, (v) => extras.set({ knownColors: v })),
        toggle('media', t('settings.sceneMedia'), t('settings.sceneMediaHint'), e.sceneMedia, (v) => extras.set({ sceneMedia: v }))));

      // dictionary
      const status = h('p', { class: 'chip', role: 'status' });
      const showStatus = () => { status.textContent = granted ? t('settings.dictOn') : t('settings.dictOff'); };
      showStatus();
      const defLang = h('select', { id: 'deflang', onchange: (ev) => extras.set({ definitionLang: ev.currentTarget.value }) },
        h('option', { value: 'auto', text: t('settings.defAuto') }), ...DEFINITION_LANGS.map((l) => h('option', { value: l, text: langName(l, ui) })));
      defLang.value = e.definitionLang;
      root.append(h('section', { class: 'card stack', 'aria-labelledby': 's2' },
        h('h3', { id: 's2', text: t('settings.dictionary') }),
        h('p', { class: 'muted', text: t('settings.dictionaryHow') }),
        toggle('dict', t('settings.dictEnable'), null, e.dictionary && granted, async (on, input) => {
          if (on) {
            // The browser only shows its permission prompt for a call made while the click is still fresh.
            let ok = false;
            try { ok = await chrome.permissions.request(origins); } catch { ok = false; }
            granted = ok;
            if (!ok) { input.checked = false; toast(t('settings.dictDenied')); }
            await extras.set({ dictionary: ok });
          } else {
            await extras.set({ dictionary: false });
            try { await chrome.permissions.remove(origins); } catch { /* keep going */ }
            granted = false;
          }
          showStatus();
        }),
        status,
        h('label', { class: 'field', for: 'deflang' }, t('settings.defLang'), defLang)));

      // pronunciation
      const rate = h('input', { type: 'range', id: 'rate', min: '0.5', max: '1.5', step: '0.1', value: String(e.speakRate) });
      rate.addEventListener('change', () => extras.set({ speakRate: Number(rate.value) }));
      const sampleLang = ctx.settings?.secondaryLanguage ?? 'de';
      root.append(h('section', { class: 'card stack', 'aria-labelledby': 's3' },
        h('h3', { id: 's3', text: t('settings.speech') }),
        h('label', { class: 'field', for: 'rate' }, t('settings.rate'), rate),
        h('div', { class: 'row' }, h('button', { class: 'btn ghost small', type: 'button', text: t('settings.test'), onclick: () => {
          const ok = PL.speakText({ text: t('settings.sample'), language: sampleLang, synth: globalThis.speechSynthesis, Utterance: globalThis.SpeechSynthesisUtterance, rate: Number(rate.value) }).ok;
          if (!ok) toast(t('review.noVoice'));
        } }))));

      // review limit
      const limit = h('input', { type: 'number', id: 'limit', min: '0', max: '50', value: String(prefs.newLimit) });
      limit.addEventListener('change', async () => { await HubTabs.savePrefs({ newLimit: Number(limit.value) }); toast(t('settings.saved')); });
      const retention = h('select', { id: 'retention' }, ...[0.8, 0.85, 0.9, 0.95].map((v) => h('option', { value: String(v), text: `${Math.round(v * 100)}%` })));
      retention.value = String(prefs.retention);
      retention.addEventListener('change', async () => { await HubTabs.savePrefs({ retention: Number(retention.value) }); toast(t('settings.saved')); });
      root.append(h('section', { class: 'card stack', 'aria-labelledby': 's4' },
        h('h3', { id: 's4', text: t('settings.review') }),
        h('label', { class: 'field', for: 'limit' }, t('settings.newLimit'), limit),
        h('label', { class: 'field', for: 'retention' }, t('settings.retention'), retention),
        h('p', { class: 'muted', text: t('settings.retentionHint') })));

      // reminder (optional permissions: alarms and notifications, asked for only when the switch is turned on)
      // Only what the manifest lists as optional is requested (Firefox has `alarms` as a plain permission).
      const optionalPermissions = chrome.runtime.getManifest().optional_permissions ?? PL.REMINDER_PERMISSIONS;
      const reminderPerms = { permissions: PL.REMINDER_PERMISSIONS.filter((p) => optionalPermissions.includes(p)) };
      const readReminder = async () => PL.sanitizeReminder((await chrome.storage.local.get(PL.REMINDER_KEY))[PL.REMINDER_KEY]);
      const saveReminder = async (patch) => chrome.storage.local.set({ [PL.REMINDER_KEY]: { ...(await readReminder()), ...patch } });
      const reminder = PL.createReminder({ api: chrome, features: PL });
      let reminderGranted = false;
      try { reminderGranted = await chrome.permissions.contains(reminderPerms); } catch { /* treated as not granted */ }
      const reminderPrefs = await readReminder();
      const hour = h('select', { id: 'reminder-hour' }, ...Array.from({ length: 24 }, (_, i) => h('option', { value: String(i), text: `${String(i).padStart(2, '0')}:00` })));
      hour.value = String(reminderPrefs.hour);
      hour.addEventListener('change', async () => { await saveReminder({ hour: Number(hour.value) }); toast(t('settings.saved')); });
      const minDue = h('select', { id: 'reminder-min' }, ...PL.MIN_DUE_CHOICES.map((n) => h('option', { value: String(n), text: String(n) })));
      minDue.value = String(reminderPrefs.minDue);
      minDue.addEventListener('change', async () => { await saveReminder({ minDue: Number(minDue.value) }); toast(t('settings.saved')); });
      root.append(h('section', { class: 'card stack', 'aria-labelledby': 's6' },
        h('h3', { id: 's6', text: t('settings.reminder') }),
        h('p', { class: 'muted', text: t('settings.reminderHow') }),
        toggle('reminder', t('settings.reminderEnable'), null, reminderPrefs.enabled && reminderGranted, async (on, input) => {
          if (on) {
            // The permission prompt needs the click that turned the switch on, so nothing is awaited before it.
            let ok = false;
            try { ok = await chrome.permissions.request(reminderPerms); } catch { ok = false; }
            if (!ok) { input.checked = false; toast(t('settings.reminderDenied')); return; }
            await saveReminder({ enabled: true });
            await reminder.schedule();
            await reminder.run();
          } else {
            await saveReminder({ enabled: false });
            await reminder.schedule();
            try { await chrome.permissions.remove(reminderPerms); } catch { /* keep going */ }
          }
        }),
        h('label', { class: 'field', for: 'reminder-hour' }, t('settings.reminderHour'), hour),
        h('label', { class: 'field', for: 'reminder-min' }, t('settings.reminderMin'), minDue)));

      // data
      const wipe = (key, messageKey) => async () => {
        if (!confirm(t(`${messageKey}.confirm`))) return;
        await chrome.storage.local.remove(key);
        toast(t(`${messageKey}.done`));
      };
      root.append(h('section', { class: 'card stack', 'aria-labelledby': 's5' },
        h('h3', { id: 's5', text: t('settings.data') }),
        h('p', { class: 'muted', text: t('settings.privacy') }),
        h('div', { class: 'row' },
          h('button', { class: 'btn danger small', type: 'button', onclick: wipe(PL.STATS_KEY, 'settings.clearStats'), text: t('settings.clearStats') }),
          h('button', { class: 'btn danger small', type: 'button', onclick: wipe(PL.SRS_KEY, 'settings.resetSrs'), text: t('settings.resetSrs') }),
          h('button', { class: 'btn danger small', type: 'button', id: 'clear-media', text: t('settings.clearMedia'), onclick: async () => {
            if (!confirm(t('settings.clearMedia.confirm'))) return;
            const stored = await PL.readStored(chrome.storage.local, { prefixes: [PL.MEDIA_PREFIX] });
            await chrome.storage.local.remove(Object.keys(stored));
            toast(t('settings.clearMedia.done'));
          } })),
        h('p', { class: 'muted' }, h('a', { href: '../options/options.html', text: t('settings.allSettings') }))));
    },
  });
})();
