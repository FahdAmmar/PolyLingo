/**
 * Scene media — PolyLingo 0.4
 *
 * A picture and a sound clip of the scene a word or sentence was saved from, kept next to the saved item and used for
 * Anki cards (`buildAnkiPackage`). Optional (hub → Settings → "Save a picture and sound with new items"), off by default.
 *
 * Storage: `polylingo.media.<item id>` = `{image, audio, t}`, both as data URLs (that is what the extension storage
 * can hold). The key prefix differs from the saved items' (`polylingo.vocab.`), so pages that list the vocabulary never
 * read the media. Media are NOT part of the backup file (size); deleting an item deletes its media.
 *
 * The file is untrusted when it is read back: `sanitizeMedia` accepts only a JPEG picture and an audio clip of a known
 * type, in base64, within a size limit. `buildAnkiPackage` is pure: it returns file names and bytes and `createZip`
 * (zip-writer.js) turns them into one download.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.PolyLingoFeatures = Object.assign(root.PolyLingoFeatures || {}, api);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MEDIA_PREFIX = 'polylingo.media.';
  const MAX_IMAGE_CHARS = 150_000;
  const MAX_AUDIO_CHARS = 280_000;
  const IMAGE = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/;
  const AUDIO = /^data:audio\/(webm|ogg|mp4)(?:;codecs=[A-Za-z0-9.,=-]+)?;base64,[A-Za-z0-9+/]+={0,2}$/;
  const EXTENSION = { webm: 'webm', ogg: 'ogg', mp4: 'm4a' };

  /** @param {unknown} raw @returns {{image:string, audio:string}|null} null when there is nothing usable */
  function sanitizeMedia(raw) {
    const r = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? /** @type {any} */ (raw) : {};
    const image = typeof r.image === 'string' && r.image.length <= MAX_IMAGE_CHARS && IMAGE.test(r.image) ? r.image : '';
    const audio = typeof r.audio === 'string' && r.audio.length <= MAX_AUDIO_CHARS && AUDIO.test(r.audio) ? r.audio : '';
    return image === '' && audio === '' ? null : { image, audio };
  }

  /** @param {string} url @returns {{mime:string, bytes:Uint8Array}} */
  function decodeDataUrl(url) {
    const comma = url.indexOf(',');
    const mime = url.slice(5, url.indexOf(';'));
    const binary = atob(url.slice(comma + 1));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return { mime, bytes };
  }

  /** FNV-1a, 32 bits: a short ASCII stem for file names (Anki media names must be unique and safe). */
  function stem(id) {
    let h = 0x811c9dc5;
    for (let i = 0; i < id.length; i++) {
      h ^= id.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return `polylingo-${h.toString(16).padStart(8, '0')}`;
  }

  /**
   * Everything an Anki import needs: the note files and the media, as {name, bytes}. Names are ASCII.
   * @param {{toAnkiTsv:Function}} lib vocab-tools
   * @param {{entries:any[], media:Record<string, unknown>, deck?:string}} input `media` maps an item id to what the storage holds
   */
  function buildAnkiPackage(lib, { entries, media, deck }) {
    /** @type {Record<string, {image:string, audio:string}>} */
    const names = {};
    const files = [];
    const used = new Set();
    for (const entry of entries) {
      const clean = sanitizeMedia(media[entry.id]);
      if (!clean) continue;
      const base = stem(entry.id);
      const own = { image: '', audio: '' };
      if (clean.image) {
        own.image = `${base}.jpg`;
        files.push({ name: `media/${own.image}`, data: decodeDataUrl(clean.image).bytes });
      }
      if (clean.audio) {
        const { mime, bytes } = decodeDataUrl(clean.audio);
        own.audio = `${base}.${EXTENSION[mime.split('/')[1]] ?? 'webm'}`;
        files.push({ name: `media/${own.audio}`, data: bytes });
      }
      if (used.has(base)) continue; // two ids with the same short hash: the second keeps text only
      used.add(base);
      names[entry.id] = own;
    }
    const encode = (text) => new TextEncoder().encode(text);
    const basic = lib.toAnkiTsv(entries, 'basic', { deck, media: names });
    const cloze = lib.toAnkiTsv(entries, 'cloze', { deck, media: names });
    const out = [{ name: 'README.txt', data: encode(README) }];
    out.push({ name: 'basic.txt', data: encode(basic.text) });
    if (cloze.count > 0) out.push({ name: 'cloze.txt', data: encode(cloze.text) });
    out.push(...files);
    return { files: out, notes: basic.count, withMedia: Object.keys(names).length, mediaFiles: files.length };
  }

  const README = `PolyLingo: Anki cards with pictures and sounds
==============================================

1. Copy every file from the "media" folder into Anki's media folder, "collection.media":
   Windows: %APPDATA%\\Anki2\\<your profile>\\collection.media
   Mac:     ~/Library/Application Support/Anki2/<your profile>/collection.media
   Linux:   ~/.local/share/Anki2/<your profile>/collection.media
   (In Anki, Tools > Check Media shows that folder.)
2. In Anki: File > Import, and choose basic.txt (and cloze.txt if it is there).
   The picture and the sound are on the back of each card.

بطاقات Anki مع صور وأصوات من PolyLingo
========================================

1. انسخ كل الملفات الموجودة في مجلد "media" إلى مجلد وسائط Anki واسمه "collection.media"
   (من Anki: الأدوات > فحص الوسائط يوضح مكانه).
2. في Anki: ملف > استيراد، ثم اختر basic.txt (وcloze.txt إن وُجد).
   الصورة والصوت على ظهر كل بطاقة.
`;

  return { MEDIA_PREFIX, sanitizeMedia, decodeDataUrl, buildAnkiPackage, mediaStem: stem };
});
