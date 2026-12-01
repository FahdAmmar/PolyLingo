/** Hub shell: builds the tab list, routes on the URL hash, hands each tab a context. */
(async function () {
  'use strict';
  const { h } = PLPage;
  const PL = PolyLingoFeatures;
  const ctx = await PLPage.init();
  const { t } = ctx;
  ctx.writer = new PL.StatsWriter({ storage: chrome.storage.local });
  ctx.extras = PL.createExtrasStore({ storage: chrome.storage.local, onChanged: chrome.storage.onChanged });
  await ctx.extras.init();

  const nav = document.getElementById('tabs');
  const panel = document.getElementById('panel');
  let cleanup = null;
  let token = 0;

  async function show(id) {
    const tab = HubTabs.tabs.find((x) => x.id === id) ?? HubTabs.tabs[0];
    const mine = ++token;
    cleanup?.();
    cleanup = null;
    for (const button of nav.querySelectorAll('button[role=tab]')) {
      button.setAttribute('aria-selected', String(button.dataset.id === tab.id));
      button.tabIndex = button.dataset.id === tab.id ? 0 : -1;
    }
    panel.replaceChildren();
    panel.setAttribute('aria-labelledby', `tab-${tab.id}`);
    try {
      const result = await tab.render(panel, ctx);
      if (mine === token) cleanup = typeof result === 'function' ? result : null;
      else if (typeof result === 'function') result();
    } catch (error) {
      console.error('[PolyLingo] hub tab failed', error);
      if (mine === token) panel.replaceChildren(h('p', { class: 'card', role: 'alert', text: t('hub.error') }));
    }
  }

  for (const tab of HubTabs.tabs) {
    nav.append(h('button', {
      id: `tab-${tab.id}`, role: 'tab', type: 'button', dataset: { id: tab.id }, 'aria-selected': 'false', 'aria-controls': 'panel',
      onclick: () => { location.hash = tab.id; }, text: t(`tab.${tab.id}`),
    }));
  }
  nav.append(h('a', { class: 'btn ghost small', href: '../player/player.html', style: 'margin-top:10px;text-align:center;display:grid;align-items:center', text: t('tab.player') }));
  nav.addEventListener('keydown', (e) => {
    const buttons = [...nav.querySelectorAll('button[role=tab]')];
    const at = buttons.indexOf(document.activeElement);
    const step = { ArrowDown: 1, ArrowRight: ui() === 'rtl' ? -1 : 1, ArrowUp: -1, ArrowLeft: ui() === 'rtl' ? 1 : -1 }[e.key];
    if (at < 0 || (!step && e.key !== 'Home' && e.key !== 'End')) return;
    e.preventDefault();
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : (at + step + buttons.length) % buttons.length;
    buttons[next].focus();
    location.hash = buttons[next].dataset.id;
  });
  function ui() { return document.documentElement.dir; }
  const route = () => show(location.hash.slice(1));
  addEventListener('hashchange', route);
  route();
})();
