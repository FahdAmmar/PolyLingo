/** Review tab: spaced-repetition sessions in two modes — recall (fill the blank) and dictation. */
(function () {
  'use strict';
  const { h, isRtl, langName, langSelect } = PLPage;
  const PL = PolyLingoFeatures;
  const GRADE_KEYS = { 1: 'again', 2: 'hard', 3: 'good', 4: 'easy' };

  const dirOf = (code) => (code && isRtl(code) ? 'rtl' : 'ltr');
  const videoUrl = (entry) => `https://www.youtube.com/watch?v=${entry.videoId}&t=${Math.max(0, Math.floor(entry.time) - 1)}s`;
  const dictationText = (entry) => (entry.kind === 'sentence' ? entry.text : entry.sentence);

  /** Clip of the original sentence: start at the saved time, stop after a length estimated from the words. */
  function clipUrl(entry, text) {
    const start = Math.max(0, Math.floor(entry.time) - 1);
    const words = text.split(/\s+/).filter(Boolean).length;
    const end = start + Math.min(20, Math.max(5, Math.ceil(words * 0.5 + 3)));
    return `https://www.youtube-nocookie.com/embed/${entry.videoId}?start=${start}&end=${end}&autoplay=1&rel=0&playsinline=1`;
  }

  HubTabs.register({
    id: 'review',
    async render(root, ctx) {
      const { t, ui } = ctx;
      const state = { entries: [], srs: null, prefs: null, stop: null };

      async function load() {
        const all = await PL.readStored(chrome.storage.local, { prefixes: [PL.VOCAB_PREFIX], exact: [PL.SRS_KEY, HubTabs.PREFS_KEY] });
        state.entries = PL.readVocab(all);
        state.srs = PL.sanitizeSrsData(all[PL.SRS_KEY]);
        state.prefs = HubTabs.sanitizePrefs(all[HubTabs.PREFS_KEY]);
      }

      // Dictation trains listening, recall trains the word: each has its own schedule for the same item.
      const pool = () => (state.prefs.mode === 'dictation'
        ? state.entries.filter((e) => dictationText(e) !== '').map((e) => ({ ...e, id: `${e.id}#dictation` }))
        : state.entries);
      const queueNow = () => PL.buildQueue(pool(), state.srs, Date.now(), {
        newLimit: state.prefs.newLimit, kind: state.prefs.kind, language: state.prefs.language, today: PL.dayKey(Date.now()),
      });

      // ---- home ----------------------------------------------------------
      function home() {
        state.stop?.();
        state.stop = null;
        root.replaceChildren();
        root.append(h('h2', { text: t('review.title') }), h('p', { class: 'lead', text: t('review.lead') }));
        if (state.entries.length === 0) {
          root.append(h('div', { class: 'card empty' },
            h('h3', { text: t('review.emptyTitle') }),
            h('p', { class: 'muted', text: t('review.emptyBody') }),
            h('a', { class: 'btn', href: 'https://www.youtube.com/', target: '_blank', rel: 'noopener', text: t('review.openYoutube') })));
          return;
        }
        const queue = queueNow();
        const dueCount = queue.filter((q) => q.kind !== 'new').length;
        const newCount = queue.filter((q) => q.kind === 'new').length;
        const languages = [...new Set(state.entries.map((e) => PL.baseLanguage(e.language)))];
        const save = async (patch) => { state.prefs = await HubTabs.savePrefs(patch); home(); };

        root.append(h('div', { class: 'metrics' },
          h('div', { class: 'card metric' }, h('b', { text: dueCount }), h('span', { text: t('review.due') })),
          h('div', { class: 'card metric' }, h('b', { text: newCount }), h('span', { text: t('review.new') })),
          h('div', { class: 'card metric' }, h('b', { text: state.entries.length }), h('span', { text: t('review.saved') }))));

        const modes = h('div', { class: 'segmented', role: 'group', 'aria-label': t('review.mode') },
          ...['recall', 'dictation'].map((m) => h('button', { type: 'button', 'aria-pressed': String(state.prefs.mode === m), onclick: () => save({ mode: m }), text: t(`review.mode.${m}`) })));
        const kind = h('select', { id: 'kind', onchange: (e) => save({ kind: e.currentTarget.value }) },
          ...['all', 'word', 'sentence'].map((k) => h('option', { value: k, text: t(`review.kind.${k}`) })));
        kind.value = state.prefs.kind;
        const lang = h('select', { id: 'lang', onchange: (e) => save({ language: e.currentTarget.value }) },
          h('option', { value: 'all', text: t('review.allLanguages') }),
          ...languages.map((l) => h('option', { value: l, text: langName(l, ui) })));
        lang.value = languages.includes(state.prefs.language) ? state.prefs.language : 'all';

        root.append(h('div', { class: 'card stack' },
          h('div', { class: 'row' }, h('span', { class: 'muted', text: t('review.mode') }), modes),
          h('p', { class: 'muted', text: t(`review.mode.${state.prefs.mode}.hint`) }),
          h('div', { class: 'filters' },
            h('label', { class: 'field', for: 'kind' }, t('review.kind'), kind),
            h('label', { class: 'field', for: 'lang' }, t('review.language'), lang)),
          queue.length > 0
            ? h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => session(), text: t('review.start') }))
            : h('p', { role: 'status', text: state.prefs.mode === 'dictation' && pool().length === 0 ? t('review.noSentences') : t('review.allDone') })));
      }

      // ---- session -------------------------------------------------------
      function session() {
        const done = { count: 0, accuracy: [] };
        const total = queueNow().length;
        const controller = new AbortController();
        state.stop = () => controller.abort();

        const next = () => {
          const queue = queueNow();
          if (queue.length === 0) return summary(done);
          card(queue[0], queue.length);
        };

        function card(item, left) {
          const entry = item.card;
          const dictation = state.prefs.mode === 'dictation';
          const text = dictationText(entry);
          let revealed = false;
          let suggested = null;
          let result = null;
          let gradesShown = false;
          let primaryAction = null;
          const cardCtl = new AbortController();
          controller.signal.addEventListener('abort', () => cardCtl.abort(), { once: true });
          const stage = h('div', { class: 'card study' });
          const front = h('div', { class: 'stack' });
          const back = h('div', { class: 'stack' });
          const grades = h('div', { class: 'grades', role: 'group', 'aria-label': t('review.howWell') });
          root.replaceChildren(
            h('div', { class: 'study-top' }, h('span', { text: t('review.left', { n: left }) }), h('button', { class: 'btn ghost small', type: 'button', onclick: () => { void finish(); }, text: t('review.end') })),
            h('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': total, 'aria-valuenow': Math.min(total, done.count) }, h('i', { style: `width:${total === 0 ? 0 : Math.min(100, (done.count / total) * 100)}%` })),
            stage);
          const finish = async () => { controller.abort(); home(); };

          const typingNow = (e) => e.target instanceof HTMLElement && (e.target.isContentEditable || (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && !e.target.readOnly));
          document.addEventListener('keydown', (e) => {
            if (e.altKey || e.metaKey) return;
            if (gradesShown) {
              if (GRADE_KEYS[e.key] && !typingNow(e) && !e.ctrlKey) { e.preventDefault(); void grade(GRADE_KEYS[e.key]); }
            } else if (dictation ? e.ctrlKey && e.key === 'Enter' : !typingNow(e) && (e.key === ' ' || e.key === 'Enter')) {
              e.preventDefault();
              primaryAction?.();
            }
          }, { signal: cardCtl.signal });

          const speak = (value, language) => {
            const ok = PL.speakText({ text: value, language, synth: globalThis.speechSynthesis, Utterance: globalThis.SpeechSynthesisUtterance, rate: ctx.extras.get().speakRate }).ok;
            if (!ok) ctx.toast(t('review.noVoice'));
          };
          const speakButton = (value, language, label) => h('button', { class: 'btn ghost small', type: 'button', onclick: () => speak(value, language), text: label });

          const grade = async (g) => {
            cardCtl.abort();
            state.srs = PL.applyGrade(state.srs, entry.id, g, Date.now(), PL.dayKey(Date.now()), { retention: state.prefs.retention });
            done.count += 1;
            if (result) done.accuracy.push(result.accuracy);
            await Promise.all([PL.saveSrs(chrome.storage.local, state.srs), ctx.writer.add(dictation ? 'dictations' : 'reviews')]);
            next();
          };

          const showGrades = () => {
            gradesShown = true;
            const preview = PL.previewIntervals(item.state, Date.now(), { retention: state.prefs.retention });
            grades.replaceChildren(...PL.SRS_GRADES.map((g, i) => h('button', {
              type: 'button', dataset: { g }, ...(suggested === g ? { 'data-suggested': '' } : {}), onclick: () => { void grade(g); },
            }, h('span', { text: `${i + 1} · ${t(`grade.${g}`)}` }), h('small', { text: PL.formatInterval(preview[g], ui) }))));
            stage.append(grades);
          };

          if (!dictation) {
            // ---- recall ----
            const blank = entry.kind === 'word' && entry.sentence ? PL.makeBlank(entry.sentence, entry.text, entry.language) : null;
            if (entry.kind === 'word') {
              front.append(h('p', { class: 'q-label', text: blank ? t('review.fillBlank') : t('review.recallMeaning') }),
                h('p', { class: 'q-text', dir: dirOf(entry.language), text: blank ? blank.text : entry.text }));
              if (blank && entry.translation) front.append(h('p', { class: 'q-hint', dir: dirOf(entry.translationLanguage), text: entry.translation }));
            } else {
              front.append(h('p', { class: 'q-label', text: entry.translation ? t('review.translateBack') : t('review.recallSentence') }),
                h('p', { class: entry.translation ? 'q-hint q-text' : 'q-text', dir: dirOf(entry.translation ? entry.translationLanguage : entry.language), text: entry.translation || entry.text }));
            }
            const answer = h('div', { class: 'answer' });
            if (entry.kind === 'word') {
              answer.append(h('p', { class: 'word', dir: dirOf(entry.language), text: entry.text }));
              if (entry.sentence) {
                const at = PL.locateWord(entry.sentence, entry.text, entry.language);
                answer.append(h('p', { dir: dirOf(entry.language) }, at ? [entry.sentence.slice(0, at.start), h('mark', { text: entry.sentence.slice(at.start, at.end) }), entry.sentence.slice(at.end)] : entry.sentence));
              }
              if (entry.translation) answer.append(h('p', { class: 'q-hint', dir: dirOf(entry.translationLanguage), text: entry.translation }));
            } else {
              answer.append(h('p', { class: 'q-text', dir: dirOf(entry.language), text: entry.text }));
            }
            if (entry.note) answer.append(h('p', { class: 'note', text: entry.note }));
            answer.append(h('div', { class: 'row' },
              speakButton(entry.kind === 'word' ? entry.text : entry.text, entry.language, t('review.pronounce')),
              entry.videoId ? h('a', { class: 'btn ghost small', href: videoUrl(entry), target: '_blank', rel: 'noopener', text: t('review.openVideo') }) : null));
            back.append(answer);
            const reveal = h('button', { class: 'btn', type: 'button', text: t('review.show'), onclick: () => {
              if (revealed) return;
              revealed = true;
              reveal.remove();
              stage.append(back);
              showGrades();
            } });
            stage.append(front, reveal);
            primaryAction = () => reveal.click();
            queueMicrotask(() => reveal.focus());
            return;
          }

          // ---- dictation ----
          const area = h('textarea', { id: 'typed', dir: dirOf(entry.language), lang: entry.language, spellcheck: 'false', autocomplete: 'off', 'aria-label': t('dictation.type') });
          const clip = h('div', {});
          const check = h('button', { class: 'btn', type: 'button', text: t('dictation.check'), onclick: () => {
            if (result) return;
            result = PL.scoreDictation(text, area.value);
            suggested = PL.suggestDictationGrade(result);
            area.readOnly = true;
            check.remove();
            const mark = { ok: '✓', accent: '≈', near: '≈', wrong: '✗', miss: '+', extra: '−' };
            const tokens = result.ops.map((op) => h('span', { class: 'tok', dataset: { s: op.status }, dir: dirOf(entry.language), title: t(`dictation.s.${op.status}`) },
              h('span', { class: 'sr-only', text: t(`dictation.s.${op.status}`) + ': ' }),
              op.status === 'ok' ? `${mark.ok} ${op.expected}`
                : op.status === 'miss' ? h('ins', { text: `${mark.miss} ${op.expected}` })
                  : op.status === 'extra' ? h('del', { text: `${mark.extra} ${op.typed}` })
                    : [h('del', { text: op.typed }), ' ', h('ins', { text: `${mark[op.status]} ${op.expected}` })]));
            back.append(
              h('p', { role: 'status', class: 'q-hint', text: t('dictation.accuracy', { n: Math.round(result.accuracy * 100) }) }),
              h('div', { class: 'diff' }, tokens),
              h('div', { class: 'legend' }, ...['ok', 'accent', 'near', 'wrong', 'miss', 'extra'].map((s) => h('span', { text: `${mark[s]} ${t(`dictation.s.${s}`)}` }))),
              h('div', { class: 'answer' }, h('p', { class: 'q-label', text: t('dictation.original') }), h('p', { class: 'q-text', dir: dirOf(entry.language), text })),
              entry.translation ? h('p', { class: 'q-hint', dir: dirOf(entry.translationLanguage), text: entry.translation }) : null);
            stage.append(back);
            showGrades();
          } });
          const play = () => {
            clip.replaceChildren(
              h('iframe', { class: 'clip', src: clipUrl(entry, text), title: t('dictation.clipTitle'), allow: 'autoplay; encrypted-media', referrerpolicy: 'strict-origin-when-cross-origin' }),
              h('p', { class: 'muted' }, t('dictation.clipHint'), ' ', h('a', { href: videoUrl(entry), target: '_blank', rel: 'noopener', text: t('review.openVideo') })));
          };
          front.append(
            h('p', { class: 'q-label', text: t('dictation.prompt') }),
            h('div', { class: 'row' },
              h('button', { class: 'btn', type: 'button', text: t('dictation.listen'), onclick: () => speak(text, entry.language) }),
              entry.videoId ? h('button', { class: 'btn ghost', type: 'button', text: t('dictation.playClip'), onclick: play }) : null),
            clip, area);
          stage.append(front, check);
          primaryAction = () => check.click();
          queueMicrotask(() => area.focus());
        }

        function summary(stats) {
          state.stop?.();
          state.stop = null;
          const avg = stats.accuracy.length ? Math.round((stats.accuracy.reduce((a, b) => a + b, 0) / stats.accuracy.length) * 100) : null;
          root.replaceChildren(h('div', { class: 'card empty' },
            h('h2', { text: t('review.finished') }),
            h('p', { class: 'q-hint', text: t('review.finishedBody', { n: stats.count }) }),
            avg === null ? null : h('p', { text: t('dictation.average', { n: avg }) }),
            h('button', { class: 'btn', type: 'button', onclick: async () => { await load(); home(); }, text: t('review.back') })));
        }

        next();
      }

      await load();
      home();
      return () => state.stop?.();
    },
  });
})();
