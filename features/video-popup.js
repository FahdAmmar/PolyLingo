/**
 * Video popup — the YouTube video with both subtitle lines in an always-on-top window
 * (Document Picture-in-Picture, Chrome / Edge 116+). The page's own <video> element is moved into the popup and
 * moved back when it closes, so playback, quality and position are untouched. Subtitle text is untrusted:
 * only `textContent` is used.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PolyLingoFeatures = Object.assign(root.PolyLingoFeatures || {}, api);
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const TEXT = {
    en: { open: 'Popup video with subtitles', waiting: 'No subtitles loaded yet', unsupported: 'This browser cannot open a video popup with subtitles (Chrome or Edge is needed).', failed: 'The popup could not be opened.', first: 'Original', second: 'Translation' },
    ar: { open: 'فيديو منبثق مع الترجمة', waiting: 'لم تُحمَّل الترجمة بعد', unsupported: 'هذا المتصفح لا يدعم النافذة المنبثقة مع الترجمة (يلزم Chrome أو Edge).', failed: 'تعذّر فتح النافذة المنبثقة.', first: 'الأصل', second: 'الترجمة' },
  };
  const popupText = (language) => TEXT[language === 'ar' ? 'ar' : 'en'];

  const CSS = `
html,body{margin:0;height:100%;background:#000;color:#fff;font:16px/1.45 "Segoe UI",Tahoma,sans-serif}
body{display:flex;flex-direction:column;overflow:hidden}
video{position:static!important;flex:1;min-height:0;width:100%!important;height:auto!important;transform:none!important;object-fit:contain}
.subs{padding:.5rem .75rem;text-align:center;background:#0b0f19;min-height:4.5em;max-height:45%;overflow:auto}
.subs p{margin:.15rem 0;font-size:clamp(.95rem,4vw,1.6rem)}
.s{color:#5eead4}.note{color:#94a3b8}
.bar{display:flex;justify-content:center;gap:.5rem;padding:0 0 .4rem;background:#0b0f19}
button{font:inherit;font-size:.8rem;color:#fff;background:#1e293b;border:1px solid #475569;border-radius:999px;padding:.15rem .8rem;cursor:pointer}
button[aria-pressed="false"]{opacity:.5;text-decoration:line-through}
button:focus-visible{outline:2px solid #5eead4}`;

  /** The scene on screen at `time`, or null between lines. Scenes are sorted and disjoint. */
  function sceneAt(scenes, time) {
    let low = 0;
    let high = scenes.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (scenes[mid].endTime > time) high = mid;
      else low = mid + 1;
    }
    const scene = scenes[low];
    return scene && scene.startTime <= time ? scene : null;
  }

  /**
   * @param {{window:any, getVideo:()=>HTMLVideoElement|null, getScenes:()=>any[],
   *          getLanguage:()=>string, notify:(message:string)=>void}} options
   */
  function createVideoPopup(options) {
    let popup = null;
    let opening = false;
    let cleanup = null;
    let refresh = () => {};

    async function open() {
      if (popup) return popup.close();
      const host = options.window;
      const messages = popupText(options.getLanguage());
      const video = options.getVideo();
      if (!host.documentPictureInPicture) return options.notify(messages.unsupported);
      if (!video || opening) return;
      opening = true;
      try {
        // Needs the click's user activation: nothing may be awaited before this call.
        popup = await host.documentPictureInPicture.requestWindow({ width: 640, height: 480 });
        mount(popup, video, messages);
      } catch (error) {
        console.warn('[PolyLingo] video popup', error);
        close();
        options.notify(messages.failed);
      } finally {
        opening = false;
      }
    }

    function mount(win, video, messages) {
      const doc = win.document;
      const node = (tag, className) => Object.assign(doc.createElement(tag), { className: className ?? '' });
      const style = node('style');
      style.textContent = CSS;
      doc.head.append(style);
      doc.title = 'PolyLingo';

      const subs = node('div', 'subs');
      const lines = [node('p', 'p'), node('p', 's')];
      for (const line of lines) line.dir = 'auto';
      const note = node('p', 'note');
      subs.append(...lines, note);
      const shown = [true, true];
      const bar = node('div', 'bar');
      bar.dir = options.getLanguage() === 'ar' ? 'rtl' : 'ltr';
      [messages.first, messages.second].forEach((label, index) => {
        const button = node('button');
        button.type = 'button';
        button.textContent = label;
        button.setAttribute('aria-pressed', 'true');
        button.addEventListener('click', () => {
          shown[index] = !shown[index];
          button.setAttribute('aria-pressed', String(shown[index]));
          refresh();
        });
        bar.append(button);
      });

      refresh = () => {
        const scenes = options.getScenes();
        const scene = sceneAt(scenes, video.currentTime);
        const texts = [scene?.primary?.text ?? '', (scene?.secondary ?? []).map((cue) => cue.text).join(' ')];
        lines.forEach((line, index) => {
          const text = shown[index] ? texts[index] : '';
          if (line.textContent !== text) line.textContent = text;
          line.hidden = !text;
        });
        note.textContent = scenes.length ? '' : messages.waiting;
      };

      const placeholder = video.ownerDocument.createComment('polylingo-popup');
      const home = video.parentNode;
      const hadControls = video.controls;
      video.before(placeholder);
      const events = ['timeupdate', 'seeked', 'loadeddata'];
      cleanup = () => {
        for (const event of events) video.removeEventListener(event, refresh);
        video.controls = hadControls;
        if (placeholder.isConnected) placeholder.replaceWith(video);
        else home?.append(video);
        // YouTube sizes its video from script: ask it to measure again.
        options.window.dispatchEvent(new options.window.Event('resize'));
      };
      win.addEventListener('pagehide', release, { once: true });
      video.controls = true;
      doc.body.append(video, subs, bar);
      for (const event of events) video.addEventListener(event, refresh);
      refresh();
    }

    function release() {
      cleanup?.();
      cleanup = null;
      popup = null;
      refresh = () => {};
    }

    function close() {
      const win = popup;
      release();
      win?.close();
    }

    return { toggle: open, close, refresh: () => refresh() };
  }

  return { createVideoPopup, popupText, popupSceneAt: sceneAt };
});
