/**
 * Preview control — PolyLingo 0.3
 *
 * The "Preview words" section of the player menu:
 *   [Preview words]
 *   134 words, 62 different. New to you: 41 different (38 % of the words you will hear)
 *   [known ▮▮▮▮ | on your list ▮▮ | new ▮▮▮▮▮]
 *   kaffee ×6  [+] [✓]      each word can be saved to the review list or marked as known
 *   [Save all 15]
 *
 * This module only draws and collects clicks. The numbers come from the controller (content.js) through
 * `onAction`, which uses video-preview.js. After every save or "I know it" the list is analysed again, so the
 * words that were handled leave it and the next most frequent ones take their place.
 *
 * Built with DOM APIs only (no innerHTML): YouTube enforces Trusted Types, and every word comes from subtitles,
 * which are untrusted text.
 */
(function (root, factory) {
  const api = factory(typeof require === 'function' && typeof module === 'object' ? require : null);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.PolyLingoFeatures = Object.assign(root.PolyLingoFeatures || {}, api);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (nodeRequire) {
  'use strict';

  const features = nodeRequire ? nodeRequire('./range-loop-controls.js') : globalThis.PolyLingoFeatures;
  const { createNode, stopKeys } = features;

  const MESSAGES = {
    en: {
      title: 'Preview words',
      run: 'Preview words',
      busy: 'Looking at the subtitles…',
      hint: 'Which words in this video are new to you, before you watch.',
      summary: '{tokens} words, {unique} different. New to you: {fresh} different ({pct}% of the words you will hear).',
      bar: 'Known {known}%, on your list {learning}%, new {fresh}%',
      known: 'Known', learning: 'On your list', fresh: 'New',
      list: 'Most frequent new words',
      count: 'Appears {n} times',
      save: 'Save to review list', mark: 'I know this word',
      saveAll: 'Save all {n}',
      saved: 'Saved {n} words to your review list.',
      marked: 'Marked as known.',
      none: 'No new words to suggest.',
      foot: 'New means not saved and not marked as known yet. Short words are left out. Mark the words you know to make this more accurate.',
      reason: {
        notReady: 'The subtitles are not loaded yet.',
        empty: 'There are no words to look at.',
        full: 'Storage is full. Export or delete saved items in Settings.',
        failed: 'Something went wrong. Try again.',
        unavailable: 'This is not available right now.',
      },
    },
    ar: {
      title: 'معاينة الكلمات',
      run: 'معاينة الكلمات',
      busy: 'جارٍ فحص الترجمة…',
      hint: 'ما الكلمات الجديدة عليك في هذا الفيديو، قبل أن تشاهده.',
      summary: '{tokens} كلمة، منها {unique} مختلفة. الجديد عليك: {fresh} كلمة مختلفة ({pct}% مما ستسمعه).',
      bar: 'معروفة {known}%، في قائمتك {learning}%، جديدة {fresh}%',
      known: 'معروفة', learning: 'في قائمتك', fresh: 'جديدة',
      list: 'أكثر الكلمات الجديدة تكرارًا',
      count: 'تتكرر {n} مرات',
      save: 'أضف إلى قائمة المراجعة', mark: 'أعرف هذه الكلمة',
      saveAll: 'حفظ الكل ({n})',
      saved: 'حُفظت {n} كلمة في قائمة المراجعة.',
      marked: 'وُسمت الكلمة «معروفة».',
      none: 'لا كلمات جديدة لاقتراحها.',
      foot: 'الجديدة تعني أنك لم تحفظها ولم تضع عليها «أعرفها» بعد. الكلمات القصيرة مستبعدة. ضع علامة على كلماتك المعروفة لتصير النتيجة أدق.',
      reason: {
        notReady: 'الترجمة لم تُحمَّل بعد.',
        empty: 'لا توجد كلمات للفحص.',
        full: 'التخزين ممتلئ. صدّر العناصر المحفوظة أو احذفها من الإعدادات.',
        failed: 'حدث خطأ. حاول مرة أخرى.',
        unavailable: 'غير متاح الآن.',
      },
    },
  };
  const fill = (text, values) => text.replace(/\{(\w+)\}/g, (_, key) => String(values[key] ?? ''));

  const CSS = `
.pv { display: grid; gap: .4rem; }
.pv-run { width: 100%; min-height: 34px; padding: 0 .8rem; cursor: pointer; text-align: start; color: #fff; border-radius: .6rem; border: 1px solid rgba(255,255,255,.22); background: rgba(255,255,255,.06); font: 600 13px system-ui, "Segoe UI", Tahoma, sans-serif; }
.pv-run:hover:not(:disabled) { background: rgb(var(--pl-rgb,45 212 191) / .22); border-color: rgb(var(--pl-rgb,45 212 191) / .6); }
.pv-run:disabled, .pv-all:disabled, .pv-item button:disabled { opacity: .5; cursor: default; }
.pv-hint, .pv-foot, .pv-status, .pv-sum, .pv-sub { margin: 0; font: 400 12px/1.5 system-ui, "Segoe UI", Tahoma, sans-serif; color: #c6ccdb; }
.pv-sum { color: #fff; font-weight: 600; }
.pv-foot { font-size: 11px; color: #9aa3b8; }
.pv-status[data-error] { color: #fca5a5; }
.pv-bar { display: flex; height: 8px; border-radius: 99px; overflow: hidden; background: rgba(255,255,255,.12); }
.pv-bar > span { display: block; height: 100%; }
.pv-bar .k { background: #94a3b8; } .pv-bar .l { background: #f59e0b; } .pv-bar .n { background: var(--pl-accent,#2dd4bf); }
.pv-legend { display: flex; flex-wrap: wrap; gap: .2rem .8rem; margin: 0; padding: 0; list-style: none; font: 400 11px system-ui, "Segoe UI", Tahoma, sans-serif; color: #c6ccdb; }
.pv-legend i { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-inline-end: .3rem; }
.pv-list { display: grid; gap: .2rem; margin: 0; padding: 0; list-style: none; }
.pv-item { display: flex; align-items: center; gap: .4rem; min-height: 30px; padding: 0 .3rem 0 .5rem; border-radius: .5rem; background: rgba(255,255,255,.05); }
.pv-w { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 600 13px system-ui, "Segoe UI", Tahoma, sans-serif; color: #fff; }
.pv-n { flex: none; font: 400 11px system-ui, sans-serif; color: #9aa3b8; }
.pv-item button { flex: none; width: 26px; height: 26px; padding: 0; cursor: pointer; color: #fff; border-radius: .4rem; border: 1px solid rgba(255,255,255,.2); background: rgba(255,255,255,.06); font: 700 14px/1 system-ui, sans-serif; }
.pv-item button:hover:not(:disabled) { background: rgb(var(--pl-rgb,45 212 191) / .22); border-color: rgb(var(--pl-rgb,45 212 191) / .6); }
.pv-all { min-height: 32px; padding: 0 .8rem; cursor: pointer; color: var(--pl-ink,#04211c); border-radius: .6rem; border: 1px solid var(--pl-accent,#2dd4bf); background: var(--pl-accent,#2dd4bf); font: 700 13px system-ui, "Segoe UI", Tahoma, sans-serif; }
.pv-all:hover:not(:disabled) { background: var(--pl-soft,#5eead4); border-color: var(--pl-soft,#5eead4); }
@media (prefers-reduced-motion: no-preference) { .pv-bar > span { transition: width 200ms ease-out; } }
`;

  /**
   * @param {Document} doc
   * @param {{onAction:(request:{type:'analyze'|'save'|'known'|'save-all', id?:string})=>Promise<{ok:boolean, reason?:string, result?:any, saved?:number, status?:string}>}} options
   */
  function createPreviewControl(doc, options) {
    const element = createNode(doc, 'div', 'pv');
    element.setAttribute('role', 'group');
    stopKeys(element);

    const run = createNode(doc, 'button', 'pv-run');
    run.type = 'button';
    run.dataset.action = 'analyze';
    const hint = createNode(doc, 'p', 'pv-hint');
    const status = createNode(doc, 'p', 'pv-status');
    status.setAttribute('role', 'status');

    const result = createNode(doc, 'div', 'pv pv-result');
    result.hidden = true;
    const summary = createNode(doc, 'p', 'pv-sum');
    const bar = createNode(doc, 'div', 'pv-bar');
    bar.setAttribute('role', 'img');
    const segments = { known: createNode(doc, 'span', 'k'), learning: createNode(doc, 'span', 'l'), fresh: createNode(doc, 'span', 'n') };
    bar.append(segments.known, segments.learning, segments.fresh);
    const legend = createNode(doc, 'ul', 'pv-legend');
    const legendItems = {};
    for (const [key, colour] of [['known', '#94a3b8'], ['learning', '#f59e0b'], ['fresh', 'var(--pl-accent,#2dd4bf)']]) {
      const item = createNode(doc, 'li');
      const dot = createNode(doc, 'i');
      dot.style.background = colour;
      const label = createNode(doc, 'span');
      item.append(dot, label);
      legend.append(item);
      legendItems[key] = label;
    }
    const listTitle = createNode(doc, 'p', 'pv-sub');
    const list = createNode(doc, 'ul', 'pv-list');
    const saveAll = createNode(doc, 'button', 'pv-all');
    saveAll.type = 'button';
    saveAll.dataset.action = 'save-all';
    const foot = createNode(doc, 'p', 'pv-foot');
    result.append(summary, bar, legend, listTitle, list, saveAll, foot);
    element.append(run, hint, status, result);

    let language = 'en';
    let ready = false;
    let key = '';
    let busy = false;
    /** @type {any} */ let data = null;

    const t = () => MESSAGES[language] ?? MESSAGES.en;
    const percent = (share) => Math.round(share * 100);

    function say(text, isError = false) {
      status.textContent = text;
      status.toggleAttribute('data-error', isError);
    }
    const reasonText = (reason) => t().reason[reason] ?? t().reason.failed;

    function setBusy(on) {
      busy = on;
      run.disabled = on || !ready;
      saveAll.disabled = on;
      for (const button of list.querySelectorAll('button')) button.disabled = on;
    }

    function renderText() {
      const m = t();
      element.dir = language === 'ar' ? 'rtl' : 'ltr';
      run.textContent = m.run;
      run.title = m.title;
      hint.textContent = m.hint;
      foot.textContent = m.foot;
      listTitle.textContent = m.list;
      legendItems.known.textContent = m.known;
      legendItems.learning.textContent = m.learning;
      legendItems.fresh.textContent = m.fresh;
      if (data) renderResult();
    }

    function renderResult() {
      const m = t();
      const d = data;
      result.hidden = false;
      summary.textContent = fill(m.summary, { tokens: d.tokens, unique: d.unique, fresh: d.uniqueBy.new, pct: percent(d.share.new) });
      const widths = { known: percent(d.share.known), learning: percent(d.share.learning), fresh: percent(d.share.new) };
      for (const name of Object.keys(segments)) segments[name].style.width = `${widths[name]}%`;
      bar.setAttribute('aria-label', fill(m.bar, widths));
      bar.title = bar.getAttribute('aria-label') ?? '';
      list.replaceChildren();
      for (const word of d.words) {
        const item = createNode(doc, 'li', 'pv-item');
        const text = createNode(doc, 'span', 'pv-w');
        text.dir = 'auto';
        text.textContent = word.text;
        text.title = word.sentence;
        const count = createNode(doc, 'span', 'pv-n');
        count.textContent = `×${word.count}`;
        count.title = fill(m.count, { n: word.count });
        const save = createNode(doc, 'button');
        save.type = 'button';
        save.textContent = '+';
        save.title = m.save;
        save.setAttribute('aria-label', `${m.save}: ${word.text}`);
        save.dataset.action = 'save';
        save.dataset.id = word.id;
        const known = createNode(doc, 'button');
        known.type = 'button';
        known.textContent = '✓';
        known.title = m.mark;
        known.setAttribute('aria-label', `${m.mark}: ${word.text}`);
        known.dataset.action = 'known';
        known.dataset.id = word.id;
        known.hidden = d.canMark === false;
        item.append(text, count, save, known);
        list.append(item);
      }
      listTitle.hidden = d.words.length === 0;
      saveAll.hidden = d.words.length === 0;
      saveAll.textContent = fill(m.saveAll, { n: d.words.length });
      if (d.words.length === 0) say(m.none);
    }

    async function analyze({ quiet = false } = {}) {
      if (!quiet) say(t().busy);
      setBusy(true);
      try {
        const response = await options.onAction({ type: 'analyze' });
        if (response?.ok && response.result) {
          data = response.result;
          if (!quiet) say('');
          renderResult();
        } else {
          say(reasonText(response?.reason), true);
        }
      } catch (error) {
        console.error('[PolyLingo] preview failed', error);
        say(t().reason.failed, true);
      } finally {
        setBusy(false);
      }
    }

    element.addEventListener('click', async (event) => {
      const button = event.target?.closest?.('button[data-action]') ?? null;
      if (!button || busy) return;
      const action = button.dataset.action;
      if (action === 'analyze') return analyze();
      setBusy(true);
      try {
        const response = await options.onAction({ type: action, id: button.dataset.id });
        if (!response?.ok) return say(reasonText(response?.reason), true);
        say(action === 'save-all' ? fill(t().saved, { n: response.saved ?? 0 }) : action === 'known' ? t().marked : '');
      } catch (error) {
        console.error('[PolyLingo] preview action failed', error);
        return say(t().reason.failed, true);
      } finally {
        setBusy(false);
      }
      const message = status.textContent;
      await analyze({ quiet: true });
      if (message) say(message);
    });

    renderText();
    return {
      element,
      /** @param {'en'|'ar'} lang @param {{ready:boolean, key?:string}} info `key` changes with the video, which clears the result */
      update(lang, info) {
        language = lang === 'ar' ? 'ar' : 'en';
        ready = Boolean(info?.ready);
        const next = typeof info?.key === 'string' ? info.key : '';
        if (next !== key) {
          key = next;
          data = null;
          result.hidden = true;
          say('');
        }
        run.disabled = busy || !ready;
        renderText();
      },
      isTyping: () => false,
      destroy() {
        element.remove();
      },
    };
  }

  return { PREVIEW_CSS: CSS, createPreviewControl };
});
