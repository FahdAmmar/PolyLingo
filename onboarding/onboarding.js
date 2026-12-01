/** First-run welcome: pick the language pair, find the player button, learn the shortcuts. */
(async function () {
  'use strict';
  const { h, langSelect, langName } = PLPage;
  const ctx = await PLPage.init();
  const { t, ui } = ctx;
  const app = document.getElementById('app');
  const KEY = PLPage.SETTINGS_KEY;
  const SAMPLE = { en: 'Good morning!', de: 'Guten Morgen!', ar: 'صباح الخير!', fr: 'Bonjour !', es: '¡Buenos días!', it: 'Buongiorno!', pt: 'Bom dia!', tr: 'Günaydın!', ru: 'Доброе утро!', nl: 'Goedemorgen!', pl: 'Dzień dobry!', sv: 'God morgon!' };
  const sample = (code) => SAMPLE[PLPage.baseLang(code)] ?? langName(code, ui);
  const codes = { previous: 'KeyA', next: 'KeyD', replay: 'KeyS', loop: 'KeyR', ...(ctx.settings?.learning?.shortcutCodes ?? {}) };
  const keyLabel = (code) => String(code).replace(/^Key|^Digit/, '');
  const pair = { primary: ctx.settings?.primaryLanguage ?? 'en', secondary: ctx.settings?.secondaryLanguage ?? 'de' };
  let step = 0;

  async function savePair() {
    const raw = (await chrome.storage.sync.get(KEY))[KEY];
    const base = typeof raw === 'object' && raw !== null ? raw : { version: 1 };
    await chrome.storage.sync.set({ [KEY]: { ...base, primaryLanguage: pair.primary, secondaryLanguage: pair.secondary } });
  }

  function view() {
    const dots = h('div', { class: 'dots', role: 'img', 'aria-label': t('welcome.stepOf', { n: step + 1, total: 3 }) }, ...[0, 1, 2].map((i) => h('i', i === step ? { 'data-on': '' } : {})));
    let body;
    if (step === 0) {
      const demo = h('div', { class: 'demo', 'aria-hidden': 'true' });
      const paint = () => demo.replaceChildren(h('span', { dir: 'auto', text: sample(pair.primary) }), h('span', { class: 'l2', dir: 'auto', text: sample(pair.secondary) }));
      const a = langSelect(pair.primary, ui, { id: 'a', onChange: (v) => { pair.primary = v; paint(); } });
      const b = langSelect(pair.secondary, ui, { id: 'b', onChange: (v) => { pair.secondary = v; paint(); } });
      paint();
      body = h('section', { class: 'step' },
        h('h2', { text: t('welcome.pairTitle') }), h('p', { class: 'muted', text: t('welcome.pairLead') }),
        h('div', { class: 'langs' }, h('label', { class: 'field', for: 'a' }, t('welcome.first'), a),
          h('button', { class: 'swap', type: 'button', 'aria-label': t('welcome.swap'), text: '⇄', onclick: () => { [pair.primary, pair.secondary] = [pair.secondary, pair.primary]; a.value = pair.primary; b.value = pair.secondary; paint(); } }),
          h('label', { class: 'field', for: 'b' }, t('welcome.second'), b)),
        demo, h('p', { class: 'muted', text: t('welcome.pairNote') }));
    } else if (step === 1) {
      body = h('section', { class: 'step' },
        h('h2', { text: t('welcome.buttonTitle') }), h('p', { class: 'muted', text: t('welcome.buttonLead') }),
        h('div', { class: 'pbar', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('b', { text: 'PL' }), h('i')),
        h('ul', {}, h('li', { text: t('welcome.buttonA') }), h('li', { text: t('welcome.buttonB') }), h('li', { text: t('welcome.buttonC') })));
    } else {
      const key = (code, label) => h('div', {}, h('kbd', { text: keyLabel(code) }), h('span', { text: label }));
      body = h('section', { class: 'step' },
        h('h2', { text: t('welcome.keysTitle') }), h('p', { class: 'muted', text: t('welcome.keysLead') }),
        h('div', { class: 'keys' }, key(codes.previous, t('welcome.kPrev')), key(codes.next, t('welcome.kNext')), key(codes.replay, t('welcome.kReplay')), key(codes.loop, t('welcome.kLoop'))),
        h('ul', {}, h('li', { text: t('welcome.tipWord') }), h('li', { text: t('welcome.tipFocus') }), h('li', { text: t('welcome.tipPin') })),
        h('div', { class: 'row' },
          h('a', { class: 'btn', href: 'https://www.youtube.com/', target: '_blank', rel: 'noopener', text: t('review.openYoutube') }),
          h('a', { class: 'btn ghost', href: '../hub/hub.html', text: t('welcome.openPractice') })));
    }
    app.replaceChildren(
      h('div', { class: 'brand' }, h('h1', { text: 'PolyLingo' }), dots),
      body,
      h('div', { class: 'nav' },
        step > 0 ? h('button', { class: 'btn ghost', type: 'button', text: t('welcome.back'), onclick: () => { step -= 1; view(); } }) : h('span'),
        step < 2 ? h('button', { class: 'btn', type: 'button', text: t('welcome.next'), onclick: async () => { if (step === 0) await savePair(); step += 1; view(); } })
          : h('button', { class: 'btn ghost', type: 'button', text: t('welcome.finish'), onclick: () => window.close() })));
    app.querySelector('h2')?.setAttribute('tabindex', '-1');
    app.querySelector('h2')?.focus({ preventScroll: true });
  }
  view();
})();
