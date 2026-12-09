/**
 * Local player — watch any video file with two subtitle files (SRT / VTT), with the same learning
 * tools as on YouTube: scene navigation, repeat, loop, click-a-word, saved words shared with the
 * rest of PolyLingo. Files never leave the computer: the video plays from a local object URL and
 * the subtitle files are parsed in this page.
 */
(async function () {
  'use strict';
  const { h, langSelect, langName, isRtl } = PLPage;
  const PL = PolyLingoFeatures;
  const ctx = await PLPage.init();
  const { t, ui, toast } = ctx;
  const extras = PL.createExtrasStore({ storage: chrome.storage.local, onChanged: chrome.storage.onChanged });
  await extras.init();

  document.getElementById('back').textContent = t('player.back');
  document.getElementById('title').textContent = t('player.title');
  const app = document.getElementById('app');
  const settings = ctx.settings ?? {};
  const codes = { previous: 'KeyA', next: 'KeyD', replay: 'KeyS', loop: 'KeyR', ...(settings.learning?.shortcutCodes ?? {}) };
  const LANG_A = settings.primaryLanguage ?? 'en';
  const LANG_B = settings.secondaryLanguage ?? 'de';

  const lineStyle = (s, fallback) => {
    const v = { ...fallback, ...(s ?? {}) };
    const hex = (c) => (/^#[0-9a-fA-F]{6}$/.test(c) ? c : '#000000');
    const n = parseInt(hex(v.backgroundColor).slice(1), 16);
    return `font-size:${Math.min(40, Math.max(14, Number(v.fontSize) || 22))}px;font-weight:${Number(v.fontWeight) || 500};color:${/^#[0-9a-fA-F]{3,6}$/.test(v.textColor) ? v.textColor : '#fff'};background:rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.min(1, Math.max(0, Number(v.backgroundOpacity) || 0.65))})`;
  };

  // ---------------------------------------------------------------- setup
  function setup(message) {
    const file = (id, accept) => h('input', { type: 'file', id, accept, class: 'file' });
    const video = file('video', 'video/*,audio/*');
    const subA = file('subA', '.srt,.vtt,.txt');
    const subB = file('subB', '.srt,.vtt,.txt');
    const langA = langSelect(LANG_A, ui, { id: 'langA' });
    const langB = langSelect(LANG_B, ui, { id: 'langB' });
    const enc = () => h('select', { 'aria-label': t('player.encoding') },
      ...[['auto', t('player.encAuto')], ['utf-8', 'UTF-8'], ['windows-1256', 'Windows-1256 (Arabic)'], ['windows-1252', 'Windows-1252 (Western)'], ['iso-8859-9', 'ISO-8859-9 (Turkish)'], ['windows-1251', 'Windows-1251 (Cyrillic)']].map(([v, l]) => h('option', { value: v, text: l })));
    const encA = enc();
    const encB = enc();
    const error = h('p', { class: 'card err', role: 'alert', hidden: !message, text: message ?? '' });
    const go = h('button', { class: 'btn', type: 'button', text: t('player.start'), onclick: async () => {
      error.hidden = true;
      try {
        if (!video.files[0] || !subA.files[0]) throw new Error(t('player.needFiles'));
        const read = async (input, enc) => {
          const f = input.files[0];
          if (!f) return [];
          if (f.size > 8_000_000) throw new Error(t('player.tooBig', { name: f.name }));
          return PL.parseSubtitles(PL.decodeSubtitleBytes(await f.arrayBuffer(), enc.value)).cues;
        };
        const [a, b] = [await read(subA, encA), await read(subB, encB)];
        play({ file: video.files[0], a, b, langA: langA.value, langB: langB.value, nameKey: `${video.files[0].name}` });
      } catch (e) {
        error.textContent = e instanceof Error ? e.message : String(e);
        error.hidden = false;
      }
    } });
    app.replaceChildren(h('div', { class: 'setup' },
      h('h2', { text: t('player.setupTitle') }), h('p', { class: 'lead muted', text: t('player.setupLead') }),
      h('div', { class: 'card stack' }, h('label', { class: 'field', for: 'video' }, t('player.video'), video)),
      h('div', { class: 'card stack' }, h('h3', { text: t('player.first') }),
        h('div', { class: 'grid' }, h('label', { class: 'field', for: 'subA' }, t('player.subFile'), subA), h('label', { class: 'field', for: 'langA' }, t('review.language'), langA), encA)),
      h('div', { class: 'card stack' }, h('h3', { text: t('player.second') }),
        h('div', { class: 'grid' }, h('label', { class: 'field', for: 'subB' }, t('player.subFile'), subB), h('label', { class: 'field', for: 'langB' }, t('review.language'), langB), encB)),
      error, h('div', { class: 'row' }, go), h('p', { class: 'muted', text: t('player.privacy') })));
  }

  // ---------------------------------------------------------------- player
  function play({ file, a, b, langA, langB, nameKey }) {
    const timeline = PL.buildTimeline({ primary: a, secondary: b });
    if (timeline.size === 0) return setup(t('player.empty'));
    const url = URL.createObjectURL(file);
    addEventListener('pagehide', () => URL.revokeObjectURL(url), { once: true });
    const video = h('video', { src: url, controls: true, playsinline: true, 'aria-label': file.name });
    const l1 = h('div', { class: 'line', style: lineStyle(settings.primary, { fontSize: 22, fontWeight: 600, textColor: '#ffffff', backgroundColor: '#000000', backgroundOpacity: 0.65 }), dir: 'auto', lang: langA, hidden: true });
    const l2 = h('div', { class: 'line', style: lineStyle(settings.secondary, { fontSize: 20, fontWeight: 500, textColor: '#55d6be', backgroundColor: '#000000', backgroundOpacity: 0.65 }), dir: 'auto', lang: langB, hidden: true });
    const card = h('div', { class: 'wordcard card', hidden: true, role: 'dialog', 'aria-label': t('player.card') });
    let index = -1;
    let looping = false;
    let autoPause = false;
    let view = 'both';
    let raf = 0;
    let search = '';

    // ---- clickable words ----
    const segmenters = new Map();
    const words = (text, lang) => {
      let seg = segmenters.get(lang);
      if (!seg) { try { seg = new Intl.Segmenter(lang, { granularity: 'word' }); } catch { seg = new Intl.Segmenter(undefined, { granularity: 'word' }); } segmenters.set(lang, seg); }
      return [...seg.segment(text)].map((s) => ({ text: s.segment, word: s.isWordLike === true && /\p{L}/u.test(s.segment) }));
    };
    const fill = (node, text, lang, scene, line) => {
      node.replaceChildren(...words(text, lang).map((p) => (p.word
        ? h('span', { class: 'w', role: 'button', tabindex: '0', text: p.text, onclick: () => openCard(p.text, lang, scene, line), onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openCard(p.text, lang, scene, line); } } })
        : p.text)));
    };

    const show = (i) => {
      index = i;
      const scene = timeline.cueAtIndex(i);
      const first = scene?.primary?.text ?? '';
      const second = scene ? scene.secondary.map((c) => c.text).join(' ') : '';
      l1.hidden = first === '' || view === 'secondary';
      l2.hidden = second === '' || view === 'primary';
      if (scene) { fill(l1, first, langA, scene, 1); fill(l2, second, langB, scene, 2); }
      for (const el of list.children) el.removeAttribute('aria-current');
      const current = list.children[i];
      if (current) { current.setAttribute('aria-current', 'true'); current.scrollIntoView?.({ block: 'nearest' }); }
    };
    // [0.1.2] The scene follows the time of the frame on screen (see features/video-clock.js), so a line
    // appears and disappears at the exact time written in the SRT file, not up to 250 ms later like `timeupdate`.
    const sync = (time = video.currentTime) => {
      const i = timeline.indexAt(time);
      if (i !== index) show(i);
    };
    const seekScene = (i, playAfter) => {
      const scene = timeline.cueAtIndex(Math.min(timeline.size - 1, Math.max(0, i)));
      if (!scene) return;
      video.currentTime = scene.startTime + PL.SEEK_EPSILON;
      if (playAfter) video.play().catch(() => {});
      sync();
    };
    const currentIndex = () => (index >= 0 ? index : Math.max(0, timeline.lastStartedIndex(video.currentTime)));
    const tick = () => {
      raf = 0;
      const scene = timeline.cueAtIndex(index);
      if (scene && !video.paused && video.currentTime >= scene.endTime - 0.06) {
        if (looping) video.currentTime = scene.startTime + PL.SEEK_EPSILON;
        else if (autoPause) { video.pause(); video.currentTime = Math.max(scene.startTime, scene.endTime - 0.06); }
      }
      if ((looping || autoPause) && !video.paused) raf = requestAnimationFrame(tick);
    };
    const schedule = () => { if (!raf && (looping || autoPause) && !video.paused) raf = requestAnimationFrame(tick); };
    const clock = PL.createVideoClock(video, sync);
    clock.start();
    video.addEventListener('play', schedule);

    // ---- word card ----
    const savedKey = (entry) => `${PL.VOCAB_PREFIX}${entry.id}`;
    async function openCard(word, lang, scene, line) {
      video.pause();
      const sentence = line === 1 ? scene.primary?.text ?? '' : scene.secondary.map((c) => c.text).join(' ');
      const otherLang = line === 1 ? langB : langA;
      const translation = line === 1 ? scene.secondary.map((c) => c.text).join(' ') : scene.primary?.text ?? '';
      const mk = (kind) => PL.makeVocabEntry({ kind, text: kind === 'word' ? word : sentence, language: lang, sentence, translation, translationLanguage: translation ? otherLang : '', videoId: '', time: scene.startTime }, Date.now());
      const wordEntry = mk('word');
      const sentEntry = mk('sentence');
      const def = h('div', { class: 'def', 'aria-live': 'polite' });
      const msg = h('p', { class: 'muted', role: 'status' });
      const toggleSave = (entry, button, on, off) => async () => {
        if (!entry) return;
        const key = savedKey(entry);
        const has = (await chrome.storage.local.get(key))[key] !== undefined;
        if (has) await chrome.storage.local.remove(key); else await chrome.storage.local.set({ [key]: entry });
        button.textContent = has ? on : off;
        button.setAttribute('aria-pressed', String(!has));
      };
      const isSaved = async (entry) => entry ? (await chrome.storage.local.get(savedKey(entry)))[savedKey(entry)] !== undefined : false;
      const saveWord = h('button', { class: 'btn small', type: 'button', 'aria-pressed': 'false', text: t('card.saveWord') });
      const saveSent = h('button', { class: 'btn ghost small', type: 'button', 'aria-pressed': 'false', text: t('card.saveSentence') });
      saveWord.addEventListener('click', toggleSave(wordEntry, saveWord, t('card.saveWord'), t('card.saved')));
      saveSent.addEventListener('click', toggleSave(sentEntry, saveSent, t('card.saveSentence'), t('card.sentenceSaved')));
      isSaved(wordEntry).then((s) => { if (s) { saveWord.textContent = t('card.saved'); saveWord.setAttribute('aria-pressed', 'true'); } });
      isSaved(sentEntry).then((s) => { if (s) { saveSent.textContent = t('card.sentenceSaved'); saveSent.setAttribute('aria-pressed', 'true'); } });
      const speak = () => { if (!PL.speakText({ text: word, language: lang, synth: speechSynthesis, Utterance: SpeechSynthesisUtterance, rate: extras.get().speakRate }).ok) msg.textContent = t('review.noVoice'); };
      const define = async () => {
        msg.textContent = t('card.looking');
        const onDevice = PL.translateOnDevice({ text: word, from: lang, to: otherLang, api: globalThis.Translator });
        let granted = false;
        try { granted = extras.get().dictionary && await chrome.permissions.contains({ origins: [PL.WIKTIONARY_ORIGIN] }); } catch { granted = false; }
        const online = granted ? await PL.createDefiner({ fetch: (...a) => fetch(...a), hasPermission: async () => true })({ word, language: lang, definitionLanguage: extras.get().definitionLang }) : { ok: false, reason: 'permission' };
        const local = await onDevice;
        const lines = [...(local.ok ? [{ pos: t('card.translation'), text: local.text }] : []), ...(online.ok ? online.items : [])];
        def.replaceChildren(...lines.map((l) => h('p', { dir: 'auto' }, l.pos ? h('span', { class: 'chip', text: l.pos }) : null, ' ', l.text)));
        msg.textContent = lines.length ? '' : online.reason === 'permission' ? t('card.needDictionary') : online.reason === 'network' ? t('card.offline') : t('card.noDefinition');
      };
      card.replaceChildren(
        h('div', { class: 'row' }, h('p', { class: 'word', dir: isRtl(lang) ? 'rtl' : 'ltr', text: word }), h('button', { class: 'btn ghost small', type: 'button', text: '×', 'aria-label': t('card.close'), onclick: () => { card.hidden = true; } })),
        h('p', { class: 'muted', dir: 'auto', text: sentence }),
        translation ? h('p', { dir: 'auto', text: translation }) : null, def,
        h('div', { class: 'row' }, saveWord, saveSent, h('button', { class: 'btn ghost small', type: 'button', text: t('card.speak'), onclick: speak }), h('button', { class: 'btn ghost small', type: 'button', text: t('card.define'), onclick: () => { void define(); } })), msg);
      card.hidden = false;
      card.querySelector('button')?.focus();
    }

    // ---- transcript list ----
    const list = h('div', { class: 'list' });
    const fmt = (s) => { const m = Math.floor(s / 60); return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`; };
    timeline.scenes.forEach((scene, i) => {
      list.append(h('button', { class: 'scene', type: 'button', dataset: { fold: PL.foldLoose(PL.foldCase(`${scene.text} ${scene.secondary.map((c) => c.text).join(' ')}`)) }, onclick: () => seekScene(i, true) },
        h('time', { text: fmt(scene.startTime) }), h('span', { dir: 'auto', text: scene.text }), scene.secondary.length ? h('span', { class: 't2', dir: 'auto', text: scene.secondary.map((c) => c.text).join(' ') }) : null));
    });
    const find = h('input', { type: 'search', placeholder: t('player.search'), 'aria-label': t('player.search'), oninput: (e) => {
      search = PL.foldLoose(PL.foldCase(e.currentTarget.value)).trim();
      for (const el of list.children) el.hidden = search !== '' && !el.dataset.fold.includes(search);
    } });

    // ---- toolbar ----
    const button = (label, fn, extra) => h('button', { class: 'btn ghost small', type: 'button', text: label, onclick: fn, ...(extra ?? {}) });
    const loopBtn = button(t('player.loop'), () => { looping = !looping; loopBtn.setAttribute('aria-pressed', String(looping)); toast(looping ? t('player.loopOn') : t('player.loopOff')); schedule(); }, { 'aria-pressed': 'false' });
    const pauseBox = h('input', { type: 'checkbox', onchange: (e) => { autoPause = e.currentTarget.checked; schedule(); } });
    const rate = h('select', { 'aria-label': t('player.speed'), onchange: (e) => { video.playbackRate = Number(e.currentTarget.value); } }, ...[0.5, 0.75, 0.9, 1, 1.25, 1.5].map((r) => h('option', { value: r, text: `${r}×` })));
    rate.value = '1';
    const views = h('select', { 'aria-label': t('player.show'), onchange: (e) => { view = e.currentTarget.value; show(index); } },
      ...['both', 'primary', 'secondary'].map((v) => h('option', { value: v, text: t(`player.view.${v}`) })));
    const tools = h('div', { class: 'tools' },
      button(t('player.prev'), () => seekScene(currentIndex() - (video.currentTime - (timeline.cueAtIndex(currentIndex())?.startTime ?? 0) > 1.5 ? 0 : 1), true)),
      button(t('player.repeat'), () => seekScene(currentIndex(), true)), button(t('player.next'), () => seekScene(currentIndex() + 1, true)), loopBtn,
      h('label', {}, pauseBox, t('player.autoPause')), rate, views,
      button(t('player.changeFiles'), () => { video.pause(); clock.stop(); setup(); }));

    document.addEventListener('keydown', (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey || (e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName))) return;
      const act = { [codes.previous]: () => seekScene(currentIndex() - 1, true), [codes.next]: () => seekScene(currentIndex() + 1, true), [codes.replay]: () => seekScene(currentIndex(), true), [codes.loop]: () => loopBtn.click() }[e.code];
      if (act) { e.preventDefault(); act(); }
    });

    app.replaceChildren(h('div', { class: 'stage' },
      h('div', {}, h('div', { class: 'screen' }, video, h('div', { class: 'lines' }, l1, l2)), tools, card),
      h('aside', { class: 'side' }, find, list)));
    show(-1);
    document.title = `PolyLingo — ${nameKey}`;
  }

  setup();
})();
