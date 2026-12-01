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
        toggle('pairs', t('settings.channelPairs'), t('settings.channelPairsHint'), e.channelPairs, (v) => extras.set({ channelPairs: v }))));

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
      root.append(h('section', { class: 'card stack', 'aria-labelledby': 's4' },
        h('h3', { id: 's4', text: t('settings.review') }),
        h('label', { class: 'field', for: 'limit' }, t('settings.newLimit'), limit)));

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
          h('button', { class: 'btn danger small', type: 'button', onclick: wipe(PL.SRS_KEY, 'settings.resetSrs'), text: t('settings.resetSrs') })),
        h('p', { class: 'muted' }, h('a', { href: '../options/options.html', text: t('settings.allSettings') }))));
    },
  });
})();
