# Changelog

Dates are the build dates. Feature tags such as “PolyLingo 0.6” inside the code comments are the milestone in which a feature first appeared; the version below is the one that ships.

## [0.1.1] — 2026-12-03

### Added
- **Turn either language on or off.** An eye button on each language in the popup, and two switches in Settings → Languages, let you watch with a single language. At least one language always stays on (the last one is locked); both languages are still loaded, so the reading panel, scene navigation and exports keep working. Swapping the languages takes the on/off state along with the language. Details: [docs/language-visibility.md](docs/language-visibility.md).
- **Export layouts** (Settings → new “Export” section). The layout applies to HTML and PDF when both languages are exported: *stacked pairs* (the existing design, still the default), *original, then translation* (the whole first language, then the whole translation, with matching line numbers), *two columns*, and *self-test* (translation blurred until revealed, writing lines when printed). A one-language export is always one column. Details: [docs/export.md](docs/export.md).
- **Subtitle file (SRT) download.** The export panel gains a *Download SRT* button next to *Download HTML* and *Save as PDF*, on a full-width row of its own under them. The timestamps option applies to HTML and PDF only, and a note under the buttons says so. It follows the same language choice: both languages in one file (one cue per scene, the first language on the top line and its translation below) or either language alone (the track's own cues with their end times and line breaks). Timing offsets are applied; the file is UTF-8 with a BOM and CRLF line ends. No new permission: the download starts from the YouTube page, as the HTML one does. Details: [docs/export.md](docs/export.md).
- The export panel scrolls itself into view when it opens, so the language choice and every download button are in reach in a small player.
- 33 tests (281 in total): settings sanitising, the popup and settings pages bundled and run in jsdom, real `content.js` boot tests (including a click-through export that reads the downloaded HTML), and per-layout renderer tests.
- 37 more tests for the SRT download (318 in total): the builder, the export panel in jsdom, and click-throughs of the real `content.js` that read the downloaded bytes; plus 16 checks in `tests/e2e/export_e2e.py` (57 in total, run in real Chromium on a mock YouTube page).

### Changed
- New module `features/export-srt.js` (checked by `tsc`), listed in the manifest after `export-doc.js`. `EXPORT_FORMATS` gains `srt`, and `export-doc.js` also exports `isLanguageCode` and `isVideoId`. The content bundle grows by about 4 KB (247,064 → 251,179 bytes); nothing runs until the button is pressed.
- Settings gain two backward-compatible fields, `visibility` and `exportLayout`. Settings saved by 0.1.0 load unchanged (both languages on, original layout).
- The export document gains an optional `layout` field; documents without it render exactly as before.

### Notes
- The popup, settings page and `content.js` are still built files without sources in this repository, so these changes were made in place (same as 0.1.0). If the original Preact/Vite sources exist elsewhere, port the changes there: `assets/popup-*.js`, `assets/options-*.js`, `assets/ui-*.js` (defaults, sanitizer, dictionaries), the three stylesheets, and `content.js` (`visibility`, `exportLayout`, `show()`, `syncView()`).

## [0.1.0] — 2026-11-30

### Added
- **Practice & review** page (toolbar popup → “Practice & review”): spaced-repetition review of saved words and sentences, in two modes — recall (fill the blank) and dictation (listen, type, word-by-word feedback).
- **Smart word card**: Pronounce (browser voices), Define (on-device translation when installed; optional Wiktionary definitions, off by default and gated by an optional permission).
- **Anki and worksheet export**: Basic and Cloze import files, CSV, printable fill-in-the-blank worksheet with an answer key.
- **Local progress**: minutes watched, words/sentences saved, scene replays, reviews, day streak. Stored only on this device.
- **Language pair per channel**: the pair used on a channel is remembered and restored.
- **Auto-caption grouping**: YouTube’s auto-generated caption fragments are grouped into sentence-sized scenes (setting, on by default). The popup marks auto-generated tracks with an “auto” badge.
- **Subtitle looks**: high contrast, large text and easy-to-read presets.
- **Local video player**: watch a local video with two SRT/VTT files and the same learning tools.
- **Welcome page** on first install.
- **Firefox build** (Firefox 140+), reproducible Chrome and Firefox packages, one-file content bundle.
- Tests: 250+ (unit, jsdom page tests, real `content.js` boot tests, package integrity).

### Changed
- Version numbering is unified: manifest, package.json and this file.
- Permissions: added `unlimitedStorage` (large vocabularies) and the optional host permission `https://*.wiktionary.org/*`. Nothing is requested at install time beyond `storage`/`unlimitedStorage`.
- The service worker has a second message listener (dictionary) next to the export one; both check that the sender is this extension’s content script on youtube.com.
- The page script reports the channel id together with the track list.

### Notes
- Hand-written modules added in this version are checked with `tsc --checkJs`; the pre-existing JavaScript is unchanged in style.
- The original TypeScript sources of `content.js`, the popup and the options page were not part of the 0.0.4 archive. They remain as built files and are patched in place (see README → Known limitations).

## [0.0.4]
Baseline archive that this work started from.
