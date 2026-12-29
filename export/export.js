/**
 * PDF preview page — PolyLingo 0.8
 *
 * Reads the export document that the service worker parked in session storage, renders it with the
 * same renderer as the HTML download, and opens the print dialog so the viewer can pick "Save as PDF".
 * The browser's own print engine does the PDF: it shapes Arabic and handles right-to-left text.
 *
 * The rendered HTML is parsed with DOMParser and moved into this page node by node: parsing never
 * runs scripts, the document has none, and this page's CSP forbids inline ones anyway.
 */
(function () {
  'use strict';

  const PL = globalThis.PolyLingoFeatures;
  const KEY_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const STORAGE_PREFIX = 'polylingo.export.';

  const MESSAGES = {
    en: {
      print: 'Print / Save as PDF',
      hint: 'In the print dialog, choose “Save as PDF” as the destination.',
      expired: 'This preview has expired. Go back to the YouTube tab and export again.',
      broken: 'The export document could not be read. Export again from the YouTube tab.',
    },
    ar: {
      print: 'طباعة / حفظ كـ PDF',
      hint: 'في نافذة الطباعة اختر «حفظ كـ PDF» كوجهة.',
      expired: 'انتهت صلاحية هذه المعاينة. ارجع إلى تبويب يوتيوب وصدّر مرة أخرى.',
      broken: 'تعذّرت قراءة مستند التصدير. صدّر مرة أخرى من تبويب يوتيوب.',
    },
  };

  const byId = (id) => document.getElementById(id);

  function showNotice(language, key) {
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
    const notice = byId('notice');
    notice.textContent = MESSAGES[language][key];
    notice.hidden = false;
  }

  async function takeDocument() {
    const key = location.hash.slice(1);
    if (!KEY_PATTERN.test(key)) return null;
    const storageKey = STORAGE_PREFIX + key;
    const record = (await chrome.storage.session.get(storageKey))[storageKey];
    // One-shot: the transcript does not stay in storage once this page has it.
    await chrome.storage.session.remove(storageKey);
    return PL.sanitizeExportDoc(record?.doc);
  }

  function render(doc) {
    const language = doc.uiLanguage;
    const parsed = new DOMParser().parseFromString(PL.renderExportHtml(doc), 'text/html');
    document.documentElement.lang = parsed.documentElement.lang;
    document.documentElement.dir = parsed.documentElement.dir;
    document.title = parsed.title;
    const style = document.createElement('style');
    style.textContent = parsed.querySelector('style')?.textContent ?? '';
    document.head.append(style);
    byId('host').replaceChildren(...Array.from(parsed.body.childNodes, (node) => document.importNode(node, true)));

    const messages = MESSAGES[language];
    byId('bar-text').textContent = messages.hint;
    const button = byId('print');
    button.textContent = messages.print;
    button.addEventListener('click', () => window.print());
    byId('bar').hidden = false;
  }

  /** Bundled fonts come from fonts.css on this page; ask for them up front so the printout uses them. */
  async function loadChosenFonts(doc) {
    const sample = doc.rows.slice(0, 50).map((row) => row.primary + row.secondary).join('');
    const loads = PL.exportStyleFontIds(doc.style, doc.mode).map((id) => document.fonts.load(`1em ${PL.exportFontFamily(id)}`, sample));
    // A font that fails to load must not block printing: the fallback font is used.
    (await Promise.allSettled(loads))
      .filter((result) => result.status === 'rejected')
      .forEach((result) => console.warn('[PolyLingo] font did not load', result.reason));
  }

  async function main() {
    const fallback = navigator.language.toLowerCase().startsWith('ar') ? 'ar' : 'en';
    let doc;
    try {
      doc = await takeDocument();
    } catch {
      showNotice(fallback, 'broken');
      return;
    }
    if (!doc) {
      showNotice(fallback, 'expired');
      return;
    }
    render(doc);
    await loadChosenFonts(doc);
    // Let layout and fonts settle, then open the print dialog once. The button prints again.
    await document.fonts.ready;
    requestAnimationFrame(() => setTimeout(() => window.print(), 150));
  }

  void main();
})();
