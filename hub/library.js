/** Library tab: Anki export (basic / cloze), CSV, and a printable fill-in-the-blank worksheet. */
(function () {
  'use strict';
  const { h, langName, download } = PLPage;
  const PL = PolyLingoFeatures;

  HubTabs.register({
    id: 'library',
    async render(root, ctx) {
      const { t, ui, toast } = ctx;
      const entries = PL.readVocab(await chrome.storage.local.get(null));
      const words = entries.filter((e) => e.kind === 'word').length;
      root.append(h('h2', { text: t('library.title') }), h('p', { class: 'lead', text: t('library.lead') }));
      root.append(h('div', { class: 'metrics' },
        h('div', { class: 'card metric' }, h('b', { text: words }), h('span', { text: t('library.words') })),
        h('div', { class: 'card metric' }, h('b', { text: entries.length - words }), h('span', { text: t('library.sentences') }))));
      if (entries.length === 0) {
        root.append(h('div', { class: 'card empty' }, h('p', { class: 'muted', text: t('review.emptyBody') })));
        return;
      }

      // ---- Anki / CSV ----
      const deck = h('input', { type: 'text', id: 'deck', maxlength: '60', value: 'PolyLingo' });
      const exportAnki = (mode) => {
        const out = PL.toAnkiTsv(entries, mode, { deck: deck.value });
        if (out.count === 0) return toast(t('library.nothing'));
        download(`polylingo-anki-${mode}.txt`, out.text, 'text/tab-separated-values;charset=utf-8');
        toast(t('library.exported', { n: out.count }));
      };
      const clozeCount = PL.toAnkiTsv(entries, 'cloze').count;
      root.append(h('section', { class: 'card stack', 'aria-labelledby': 'anki-h' },
        h('h3', { id: 'anki-h', text: t('library.anki') }),
        h('p', { class: 'muted', text: t('library.ankiHow') }),
        h('label', { class: 'field', for: 'deck' }, t('library.deck'), deck),
        h('div', { class: 'row' },
          h('button', { class: 'btn', type: 'button', onclick: () => exportAnki('basic'), text: t('library.basic', { n: entries.length }) }),
          h('button', { class: 'btn', type: 'button', disabled: clozeCount === 0, onclick: () => exportAnki('cloze'), text: t('library.cloze', { n: clozeCount }) }),
          h('button', { class: 'btn ghost', type: 'button', onclick: () => download('polylingo-vocabulary.csv', PL.vocabToCsv(entries), 'text/csv;charset=utf-8'), text: t('library.csv') }))));

      // ---- worksheet ----
      const langs = [...new Set(entries.filter((e) => e.kind === 'word' && e.sentence).map((e) => PL.baseLanguage(e.language)))];
      const count = h('input', { type: 'number', id: 'count', min: '5', max: '60', value: '20' });
      const lang = h('select', { id: 'wlang' }, h('option', { value: 'all', text: t('review.allLanguages') }), ...langs.map((l) => h('option', { value: l, text: langName(l, ui) })));
      const keyBox = h('input', { type: 'checkbox', id: 'withkey', checked: true });
      const preview = h('div', { class: 'stack' });
      let sheet = null;
      const make = () => {
        const model = PL.buildWorksheet(entries, { limit: Number(count.value) || 20, language: lang.value });
        sheet?.remove();
        sheet = null;
        preview.replaceChildren();
        if (model.items.length === 0) return preview.append(h('p', { role: 'status', text: t('library.noBlanks') }));
        const list = (withAnswers) => h('ol', {}, ...model.items.map((i) => h('li', {}, h('span', { dir: 'auto', text: withAnswers ? i.text.replace(/_+/, i.answer) : i.text }), i.translation ? h('div', { class: 'muted', dir: 'auto', text: i.translation }) : null)));
        sheet = h('section', { class: 'sheet', id: 'sheet' }, h('h2', { text: t('library.sheetTitle') }), list(false),
          keyBox.checked ? h('div', { class: 'answers' }, h('h2', { text: t('library.answerKey') }), list(true)) : null);
        document.body.append(sheet);
        preview.append(h('p', { role: 'status', text: t('library.sheetReady', { n: model.items.length }) }), list(false),
          h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => window.print(), text: t('library.print') })));
      };
      root.append(h('section', { class: 'card stack', 'aria-labelledby': 'ws-h' },
        h('h3', { id: 'ws-h', text: t('library.worksheet') }),
        h('p', { class: 'muted', text: t('library.worksheetHow') }),
        h('div', { class: 'filters' }, h('label', { class: 'field', for: 'wlang' }, t('review.language'), lang), h('label', { class: 'field', for: 'count' }, t('library.count'), count)),
        h('label', { class: 'switch' }, keyBox, h('span', { class: 'track' }), t('library.withKey')),
        h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: make, text: t('library.make') })),
        preview));
      root.append(h('p', { class: 'muted' }, t('library.manage'), ' ', h('a', { href: '../options/options.html#vocabulary', text: t('library.manageLink') })));
      return () => sheet?.remove();
    },
  });
})();
