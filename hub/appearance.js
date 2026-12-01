/** Appearance tab: one-click subtitle looks (contrast, size, readability) with a live preview. */
(function () {
  'use strict';
  const { h } = PLPage;
  const PL = PolyLingoFeatures;
  const SETTINGS_KEY = PLPage.SETTINGS_KEY;

  const rgba = (hex, a) => {
    const full = hex.length === 4 ? `#${[...hex.slice(1)].map((c) => c + c).join('')}` : hex;
    const n = parseInt(full.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  };

  HubTabs.register({
    id: 'appearance',
    async render(root, ctx) {
      const { t, toast } = ctx;
      root.append(h('h2', { text: t('appearance.title') }), h('p', { class: 'lead', text: t('appearance.lead') }));
      const grid = h('div', { class: 'presets' });
      const base = PL.DISPLAY_PRESETS.default;

      const line = (style, text) => {
        const s = { ...style };
        return h('span', {
          dir: 'auto', text,
          style: [
            `font-family:${s.fontFamily}`, `font-size:${Math.round(s.fontSize * 0.62)}px`, `font-weight:${s.fontWeight}`, `color:${s.textColor}`,
            `background:${rgba(s.backgroundColor, s.backgroundOpacity)}`, `line-height:${s.lineHeight}`, `letter-spacing:${s.letterSpacing * 0.6}px`,
            s.outlineWidth > 0 ? `-webkit-text-stroke:${s.outlineWidth * 0.5}px ${s.outlineColor};paint-order:stroke fill` : '',
          ].filter(Boolean).join(';'),
        });
      };

      for (const id of PL.DISPLAY_PRESET_IDS) {
        const primary = { ...base.primary, ...PL.DISPLAY_PRESETS[id].primary };
        const secondary = { ...base.secondary, ...PL.DISPLAY_PRESETS[id].secondary };
        const ratio = Math.min(ratioOf(primary), ratioOf(secondary));
        grid.append(h('article', { class: 'card stack', 'aria-labelledby': `p-${id}` },
          h('h3', { id: `p-${id}`, text: t(`preset.${id}`) }),
          h('p', { class: 'muted', text: t(`preset.${id}.hint`) }),
          h('div', { class: 'preview', 'aria-hidden': 'true' }, line(primary, t('appearance.sample1')), line(secondary, t('appearance.sample2'))),
          h('p', { class: 'chip', text: t('appearance.contrast', { n: ratio.toFixed(1), level: ratio >= 7 ? 'AAA' : ratio >= 4.5 ? 'AA' : '—' }) }),
          h('button', { class: 'btn', type: 'button', onclick: async () => {
            const raw = (await chrome.storage.sync.get(SETTINGS_KEY))[SETTINGS_KEY];
            if (typeof raw !== 'object' || raw === null) return toast(t('appearance.noSettings'));
            await chrome.storage.sync.set({ [SETTINGS_KEY]: PL.applyDisplayPreset(raw, id) });
            toast(t('appearance.applied', { name: t(`preset.${id}`) }));
          }, text: t('appearance.apply') })));
      }
      function ratioOf(style) {
        return PL.contrastRatio(style.textColor, style.backgroundColor);
      }
      root.append(grid, h('p', { class: 'muted' }, t('appearance.more'), ' ', h('a', { href: '../options/options.html#appearance', text: t('appearance.moreLink') })));
    },
  });
})();
