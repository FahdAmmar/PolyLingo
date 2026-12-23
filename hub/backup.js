/** Backup tab: save everything that cannot be re-downloaded to one file, and merge such a file back in (never deletes). */
(function () {
  'use strict';
  const { h, download } = PLPage;
  const PL = PolyLingoFeatures;
  const MAX_FILE_BYTES = 25_000_000;

  HubTabs.register({
    id: 'backup',
    async render(root, ctx) {
      const { t, toast } = ctx;
      const api = PL.createBackup(PL);
      const readState = async () => {
        const [local, sync] = await Promise.all([
          PL.readStored(chrome.storage.local, { prefixes: api.LOCAL_PREFIXES, exact: api.LOCAL_KEYS }),
          chrome.storage.sync.get(api.SETTINGS_KEY).catch(() => ({})),
        ]);
        return api.snapshot({ local, settings: sync[api.SETTINGS_KEY] });
      };

      root.append(h('h2', { text: t('backup.title') }), h('p', { class: 'lead', text: t('backup.lead') }));

      // ---- save ----
      const withPrefs = h('input', { type: 'checkbox', id: 'bk-prefs' });
      const state = await readState();
      const counts = api.countOf(state);
      root.append(h('section', { class: 'card stack', 'aria-labelledby': 'bk-save-h' },
        h('h3', { id: 'bk-save-h', text: t('backup.exportTitle') }),
        h('p', { class: 'muted', text: t('backup.exportBody', { n: counts.vocab }) }),
        h('label', { class: 'row', for: 'bk-prefs' }, withPrefs, t('backup.prefsOut')),
        h('div', { class: 'row' }, h('button', {
          class: 'btn', type: 'button', text: t('backup.exportBtn'),
          onclick: async () => {
            const now = Date.now();
            const file = api.build(await readState(), { now, appVersion: chrome.runtime.getManifest().version, includePreferences: withPrefs.checked });
            download(api.fileName(now), JSON.stringify(file), 'application/json;charset=utf-8');
            toast(t('backup.exported', { n: counts.vocab + counts.cards }));
          },
        }))));

      // ---- restore ----
      const preview = h('div', { class: 'stack' });
      const input = h('input', { type: 'file', id: 'bk-file', accept: '.json,application/json', hidden: true });
      const errorKey = { 'too-large': 'backup.err.tooLarge', newer: 'backup.err.newer', invalid: 'backup.err.invalid' };

      input.addEventListener('change', async () => {
        const file = input.files?.[0];
        input.value = '';
        preview.replaceChildren();
        if (!file) return;
        if (file.size > MAX_FILE_BYTES) return toast(t('backup.err.tooLarge'));
        const result = api.parse(await file.text());
        if (!result.ok) return toast(t(errorKey[result.reason] ?? 'backup.err.invalid'));
        const { counts: c } = result;
        const restorePrefs = h('input', { type: 'checkbox', id: 'bk-restore-prefs', disabled: !c.hasPreferences });
        preview.append(h('div', { class: 'card stack', role: 'group', 'aria-labelledby': 'bk-found-h' },
          h('h3', { id: 'bk-found-h', text: t('backup.found') }),
          h('ul', { class: 'muted' },
            h('li', { text: t('backup.pWords', { n: c.vocab }) }),
            h('li', { text: t('backup.pCards', { n: c.cards }) }),
            h('li', { text: t('backup.pDays', { n: c.days }) }),
            h('li', { text: t('backup.pChannels', { n: c.channels }) }),
            c.known > 0 && h('li', { text: t('backup.pKnown', { n: c.known }) }),
            result.skipped > 0 && h('li', { text: t('backup.pSkipped', { n: result.skipped }) })),
          h('label', { class: 'row', for: 'bk-restore-prefs' }, restorePrefs, t(c.hasPreferences ? 'backup.prefsIn' : 'backup.noPrefs')),
          h('div', { class: 'row' },
            h('button', {
              class: 'btn', type: 'button', text: t('backup.importBtn'),
              onclick: async (event) => {
                const button = event.currentTarget;
                button.disabled = true;
                try {
                  const next = api.plan(await readState(), result.state, { preferences: restorePrefs.checked, today: PL.dayKey(Date.now()) });
                  const changed = Object.keys(next.local).length + Object.keys(next.sync).length;
                  if (changed === 0) toast(t('backup.nothing'));
                  else {
                    if (Object.keys(next.local).length > 0) await chrome.storage.local.set(next.local);
                    if (Object.keys(next.sync).length > 0) await chrome.storage.sync.set(next.sync);
                    toast(t('backup.done', { added: next.summary.added, updated: next.summary.updated }));
                  }
                  preview.replaceChildren();
                } catch (error) {
                  console.error('[PolyLingo] restore failed', error);
                  toast(t('backup.err.write'));
                  button.disabled = false;
                }
              },
            }),
            h('button', { class: 'btn ghost', type: 'button', text: t('backup.cancel'), onclick: () => preview.replaceChildren() }))));
      });

      root.append(h('section', { class: 'card stack', 'aria-labelledby': 'bk-load-h' },
        h('h3', { id: 'bk-load-h', text: t('backup.importTitle') }),
        h('p', { class: 'muted', text: t('backup.importBody') }),
        input,
        h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', text: t('backup.pick'), onclick: () => input.click() })),
        preview));
    },
  });
})();
