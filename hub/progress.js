/** Progress tab: local statistics only (nothing is sent anywhere). */
(function () {
  'use strict';
  const { h, langName } = PLPage;
  const PL = PolyLingoFeatures;

  HubTabs.register({
    id: 'progress',
    async render(root, ctx) {
      const { t, ui } = ctx;
      const [stats, all] = await Promise.all([
        PL.loadStats(chrome.storage.local),
        PL.readStored(chrome.storage.local, { prefixes: [PL.VOCAB_PREFIX], exact: [PL.SRS_KEY] }),
      ]);
      const now = Date.now();
      const today = PL.dayKey(now);
      const sum = PL.summarizeStats(stats, today);
      const entries = PL.readVocab(all);
      const dist = PL.summarizeSrs(entries, PL.sanitizeSrsData(all[PL.SRS_KEY]), now);
      const minutes = (ms) => Math.round(ms / 60000);
      const metric = (value, label) => h('div', { class: 'card metric' }, h('b', { text: value }), h('span', { text: label }));

      root.append(h('h2', { text: t('progress.title') }), h('p', { class: 'lead', text: t('progress.lead') }));
      root.append(h('div', { class: 'metrics' },
        metric(sum.current, t('progress.streak')),
        metric(sum.best, t('progress.best')),
        metric(minutes(sum.today.ms), t('progress.minutesToday')),
        metric(sum.today.words + sum.today.sentences, t('progress.savedToday')),
        metric(sum.today.reviews + sum.today.dictations, t('progress.reviewsToday')),
        metric(sum.today.replays, t('progress.replaysToday'))));

      // 14 days of watch time. The bars are decoration; the table below is what a screen reader gets.
      const days = PL.lastDays(stats, today, 14);
      const peak = Math.max(10, ...days.map((d) => minutes(d.ms)));
      const dayLabel = (key) => {
        const [y, m, d] = key.split('-').map(Number);
        return new Date(y, m - 1, d).toLocaleDateString(ui, { day: 'numeric' });
      };
      root.append(h('section', { class: 'card stack', 'aria-labelledby': 'chart-h' },
        h('h3', { id: 'chart-h', text: t('progress.last14') }),
        h('div', { class: 'bars', 'aria-hidden': 'true' }, ...days.map((d) => h('div', { ...(d.key === today ? { 'data-today': '' } : {}), title: `${d.key}: ${t('progress.minutes', { n: minutes(d.ms) })}` },
          h('i', { style: `height:${Math.max(2, (minutes(d.ms) / peak) * 100)}%` }), h('span', { text: dayLabel(d.key) })))),
        h('table', { class: 'sr-only' },
          h('caption', { text: t('progress.last14') }),
          h('thead', {}, h('tr', {}, ...['progress.date', 'progress.watched', 'progress.saved', 'progress.reviews'].map((k) => h('th', { scope: 'col', text: t(k) })))),
          h('tbody', {}, ...days.map((d) => h('tr', {}, h('th', { scope: 'row', text: d.key }), h('td', { text: minutes(d.ms) }), h('td', { text: d.words + d.sentences }), h('td', { text: d.reviews + d.dictations })))))));

      const parts = [['fresh', 'var(--muted)'], ['learning', 'var(--warn)'], ['young', 'var(--accent-2)'], ['mature', 'var(--accent)']];
      root.append(h('section', { class: 'card stack', 'aria-labelledby': 'dist-h' },
        h('h3', { id: 'dist-h', text: t('progress.deck') }),
        dist.total === 0
          ? h('p', { class: 'muted', text: t('progress.deckEmpty') })
          : [h('div', { class: 'dist', 'aria-hidden': 'true' }, ...parts.map(([k, c]) => h('i', { style: `width:${(dist[k] / dist.total) * 100}%;background:${c}` }))),
            h('div', { class: 'swatches' }, ...parts.map(([k, c]) => h('span', {}, h('b', { style: `background:${c}` }), `${t(`progress.${k}`)}: ${dist[k]}`)))],
        h('p', { class: 'muted', text: t('progress.totals', { w: sum.total.words, s: sum.total.sentences, m: minutes(sum.total.ms) }) })));

      const langs = [...new Set(entries.map((e) => PL.baseLanguage(e.language)))];
      if (langs.length > 0) root.append(h('p', { class: 'muted', text: t('progress.languages', { list: langs.map((l) => langName(l, ui)).join(' · ') }) }));
    },
  });
})();
