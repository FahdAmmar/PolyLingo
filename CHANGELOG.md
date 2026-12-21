# Changelog

Dates are the build dates. Feature tags such as “PolyLingo 0.6” inside the code comments are the milestone in which a feature first appeared; the version below is the one that ships.

## [0.1.3] — 2026-12-09

### Fixed
- **The toolbar switch no longer turns PolyLingo off in every tab.** The switch wrote `enabled` into the shared settings (`chrome.storage.sync`) and every open YouTube tab listens to that key, so pausing the extension for one video paused it in all tabs. The switch now belongs to the tab it was opened on: it pauses or resumes PolyLingo in that tab only and writes nothing to the shared settings. Details: [docs/tab-scope.md](docs/tab-scope.md).

### Changed
- **Popup.** The first card reads "Active in this tab" / "Paused in this tab" with "Other tabs are not affected." underneath. On a page without PolyLingo (any non-YouTube tab) and while the tab is still answering, the switch is disabled and says so instead of showing a state it cannot change. The shared `Switch` component gains an optional `disabled` property.
- **Settings → "Enable dual subtitles"** is now the default for every tab. The hint says so. Changing it applies to all tabs at once and clears the per-tab choices.
- The per-tab choice survives a reload and YouTube's in-page navigation, and is forgotten when the tab is closed or the browser restarts (`chrome.storage.session`, written by the service worker under the tab's id; no new permission).

### Added
- `features/tab-state.js` (checked by `tsc`, listed in the manifest before `boot-extras.js`): the rules (`resolveTabEnabled`, `nextTabOverride`, `reconcileTabOverride`, `applyTabOverride`) and the content script's small client for the worker. Two worker messages, `polylingo/tab-get` and `polylingo/tab-set`, with the same sender check as the export preview; one popup-to-tab message, `polylingo/set-tab-enabled`.
- Tests: `tests/tab-state.test.js` (12) and 8 service-worker tests in `tests/export-service-worker.test.js`, which also fix the number of message listeners at three.
- Real-Chromium checks (same mock-page approach as 0.1.2, no extension loaded): `tests/e2e/tab_scope_e2e.py` runs the real content scripts in two tabs that share one `chrome.storage.sync` (22 checks: the reported case, a language change in another tab, reload, turning back on, the shared default, bad input) and `tests/e2e/popup_tab_e2e.py` runs the shipped popup (16 checks, English and Arabic). Run against a copy in which the switch writes the shared setting again, the first one fails where the bug used to show.

### Notes
- `content.js`, `service-worker.js`, the popup and the shared UI bundle are still patched in place (see 0.1.1 notes). In `content.js`, `settings` is now what the tab runs with and `globalSettings` is the shared copy; only `globalSettings` mirrors storage, and nothing derived from `settings` is ever written back.
- The language choices, their on/off eyes and the appearance are still shared by all tabs, as before; only the on/off switch became per-tab.
- A tab that was never reached by the new content script (opened before the update, not reloaded) shows "Not available in this tab" until it is reloaded.

## [0.1.2] — 2026-12-06

### Fixed
- **Subtitles in the local player now appear at the time written in the SRT file.** The player followed the video's `timeupdate` event, which fires only about four times a second, so a line could show up to 250 ms late (measured in real Chromium on a generated video: mean 161 ms, worst 251 ms). The new `features/video-clock.js` reports the time of every presented frame (`requestVideoFrameCallback`, with an animation-frame fallback) and does nothing while the video is paused. Measured the same way after the change, over several runs: mean 32–42 ms, worst 60–77 ms — one to two frames at 25 fps, about what a browser can show. Details: [docs/focus-and-timing.md](docs/focus-and-timing.md).
- **An SRT/VTT file could lose cues.** The reader split cues at empty lines only, so a separator line holding a space or tab (common in files saved on Windows), or no separator at all, glued the next cue into the previous one's text and every later cue was lost or shifted. The reader is now line based: a cue ends at a blank line (spaces count as blank), at the next timing line, or at the end of the file; the number just before a timing line is the cue's index, not text; WebVTT `NOTE`/`STYLE`/`REGION` blocks that contain an arrow are skipped. Reproduced on 0.1.1 with a six-cue file: none of the cues was shown.
- **Times are exact decimals.** They are computed from integer milliseconds with one division, so `00:04:16,500` is exactly `256.5`. A cue's start is never changed by the reader; an end changes only when the file's own end is missing, not after the start, or overlaps the next cue (the scene timeline needs cues that do not overlap).

### Changed
- **Focus reading no longer forces full screen.** It starts inside the player as it is (normal page, theatre mode or full screen) and follows every size change. Before, every start asked the browser for full screen and leaving full screen ended the mode.
- The dock gains a **full-screen button** (last in the tools row; it shows whether the page is in full screen). Entering or leaving full screen, by the button, by YouTube's own `f`, or with Esc, never ends Focus reading.
- **Escape leaves Focus reading** when the page is not in full screen (in full screen the browser owns Escape). It does nothing while typing in the dock's search box, while a word card is open, or while the dock's settings popover is open; those close first.
- When Focus reading starts and the player is partly scrolled out of view, the player is brought back into view (the dock sits on its bottom edge).

### Added
- Tests: 20 more (`tests/srt-timing-exact.test.js`: the reader, the video clock with a fake video, and export → import round trips to the millisecond; four boot tests for Focus reading without full screen in `tests/content-boot.test.js`).
- Real-browser checks that run in Chromium without loading the extension (the real scripts are run on a mock page with an in-memory `chrome`, because recent Chromium builds no longer load unpacked extensions from the command line): `tests/e2e/focus_e2e.py` (23 checks) and `tests/e2e/player_timing_e2e.py` (display latency of the local player; `--root` compares any copy, e.g. the previous release).

### Notes
- `content.js` and the other built files are still patched in place (see 0.1.1 notes); the 0.1.2 edits there are the focus toggle, the Escape handler and the dock wiring.
- Not changed, and worth knowing: the YouTube export writes the first language's cue times for each scene in "both languages" mode, with the translation under it; the translation's own start and end are not written. A file whose own times are shifted against the video (made for another cut) still needs a manual offset, which the local player does not have yet.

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
