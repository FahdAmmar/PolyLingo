# Changelog

Dates are the build dates. Feature tags such as “PolyLingo 0.6” inside the code comments are the milestone in which a feature first appeared; the version below is the one that ships.

## Unreleased

- Export layout "By topic": each topic (YouTube chapter, else split by pauses and sentences) in full, then its translation.
- Video popup with both subtitle lines (Document Picture-in-Picture, Chrome / Edge).

## Unreleased

### Added
- **Export text style**: font, size and colour for each language in HTML and PDF exports, with a live preview under Settings → Export. Included fonts are embedded in the HTML file. `features/export-style.js`, `features/export-style-panel.js`.

## [0.5.0] — 2026-12-23

### Added
- **First-language theme**: eight colours (popup and options → Appearance). The colour of the first subtitle line becomes the accent of the popup, settings, review pages, local player and on-video interface. `features/look.js`.
- **Five theme styles**: classic, tinted, pure black, soft rounded, sharp flat.
- **Seven bundled fonts** (OFL): Cairo, Tajawal, Noto Naskh, Lexend, Nunito, Atkinson, Merriweather; for each subtitle language and for the interface. `fonts/`.
- **Press and hold to copy**: release after about half a second for the word, keep holding about a second for the sentence. `features/hold-copy.js`.

### Notes
- The toolbar icon keeps its original colours.
- Not verified as an installed extension on real YouTube or in Firefox.

## [0.4.0] — 2026-12-21

### Added
- **Earlier examples of a word** (word card → *Examples*). Up to four sentences where the word appeared before, with a link that opens that video at that second: from the sentences of the items you saved (kept for good) and from the subtitles cached for the last videos you watched (at most 8 videos, 30 days). The word is matched as a word, not as part of a longer one; the line on screen is skipped; different videos come first. `features/word-examples.js`.
- **Review reminder** (hub → Settings → *Reminder*, off by default). A badge with the number of cards due on the toolbar icon, and one notification a day after the hour you choose, if at least the number of cards you choose are due. It asks the browser for two *optional* permissions, `alarms` and `notifications`, only when you turn it on, and gives them back when you turn it off. One alarm an hour; no listener on `storage.onChanged`. A click on the notification opens the review page. `features/review-reminder.js`, `service-worker.js`.
- **Anki cards with the picture and the sound of the scene** (hub → Settings → *Save a picture and sound with new items*, off by default; hub → Library → *Anki with pictures and sounds*). With the setting on, saving a word or sentence also saves a JPEG of the frame and a short clip of the scene's sound (the scene is played once and recorded, then playback is put back). The Library builds a ZIP: `basic.txt`, `cloze.txt` when there are cloze notes, a `media` folder and a README with the import steps; the picture and the sound are on the back of the card. Pictures and sounds live under `polylingo.media.<id>`, are not part of the backup file, are removed with their item, and can all be deleted from Settings. `features/scene-media.js`, `features/scene-capture.js`, `features/zip-writer.js`.

### Changed
- `toAnkiTsv` accepts `media` (file names per item) for the back of the card.
- The fake `chrome` of the page tests gained `alarms`, `action`, `notifications` and `i18n`; the worker test harness gained `runtime.onStartup`.

### Notes
- **Not verified in a real browser.** The picture and sound capture needs a real video, `captureStream` and `MediaRecorder`; it is tested with fakes only (`tests/scene-capture.test.js`, `tests/content-boot.test.js`). Protected videos may give a blank picture or no sound; the item is saved either way. Anki plays WebM/Opus on desktop; check it on your phone.
- Media are stored as base64 data URLs, about 100 KB per item. The Library button counts the media of saved items from the key names only.
- **Firefox:** `web-ext lint` showed that Firefox does not accept `alarms` as an optional permission, so the Firefox build lists it as a plain one (it asks nothing for it) and only `notifications` stays optional; the settings page requests only what the manifest lists as optional. The worker's helper scripts are in its single `importScripts` call, because the Firefox build turns that one call into the manifest's script list. Both are checked by `tests/package-integrity.test.js`. Firefox itself was not run here.
- The cached subtitles hold at most 8 videos, so examples from the cache are recent ones; examples from saved items go back as far as you have saved.

## [0.3.0] — 2026-12-20

### Added
- **FSRS scheduling** replaces the simplified SM-2 of 0.1. Each card now has a memory (`stability` in days, `difficulty` 1 to 10) and the interval comes from the *target recall* (90 % by default; 80, 85, 90 or 95 % in hub → Settings → Review). The 21 default weights and the formulas are those of the open-spaced-repetition reference; `tests/srs.test.js` compares the results with values produced by ts-fsrs 5.4.2 (a grid of 225 review states in three retentions, the first answer on a new card, and four complete paths through learning, review, a lapse and relearning). Cards saved by 0.1 carry on without starting over: on their next review the interval becomes the stability and the ease factor maps to a difficulty. Details: [docs/0.3-learning.md](docs/0.3-learning.md).
- **Known words** (hub → Settings → *Mark words by what I know*, off by default). In the subtitles, new words get a dotted underline and words on the review list a tint; words with a mature card (21+ days) or marked by hand stay plain. The word card has a new button, **I know this word**. The marks follow changes at once, in the subtitles and in Focus reading, and the manual marks are part of the backup. `features/known-words.js`.
- **Word preview** (player menu → *Preview*): how many of the words in the video are new to you, a bar of known / on your list / new, and the most frequent new words, each with **+** (save with its sentence and translation) and **✓** (I know it), and **Save all**. The list is analysed again after every action. `features/video-preview.js` (pure) and `features/preview-control.js` (menu section).

### Changed
- The review screen and the grade buttons pass the target recall to the scheduler; the preferences gain `retention`.
- `README`, `docs/backup.md` and the backup file now include the manual known-word marks.

### Notes
- The learning steps (1 and 10 minutes, 10 minutes after a lapse) are unchanged. Deliberate differences from the reference scheduler: *Hard* repeats the step instead of averaging two steps, and an interval never passes one year.
- A word counts as *new* when it is not saved and not marked, which is not the same as *unknown*; the preview says so, and leaves out words shorter than 4 letters in scripts with spaces, so the list is not filled with articles.
- The tests that start the content scripts in jsdom now cover the marks, the card button, the Focus panel and the preview; the popup-direction test waits for the effect that sets it (it failed once under load).

## [0.2.0] — 2026-12-19

### Added
- **Backup & restore** (hub → *Backup*). One JSON file holds the saved words and sentences, the review schedule, the progress days and the language pair of each channel; settings and layout can be added on request. Restoring never deletes: missing items are added, the more recent review wins, the larger progress count wins, a word that is already saved is kept as it is. Settings are replaced only when the learner ticks the box. Details: [docs/backup.md](docs/backup.md).
- `features/backup.js` (checked by `tsc`): `createBackup(lib)` with `snapshot`, `build`, `parse`, `plan`. No DOM and no storage access; every part of a file goes through the sanitizer the extension uses when it reads its own storage, so a damaged or edited file cannot put an invalid value into storage.
- `readStored(area, {prefixes, exact})` in `features/vocab-tools.js`.
- Tests: `tests/backup.test.js` (9) and one hub page test that saves a file and restores it into an empty profile. The fake `chrome` of the page tests gained `storage.getKeys` and `runtime.getManifest`.

### Changed
- **Review, Progress and Library no longer read the whole of `storage.local`.** They asked for everything, which included the subtitle cache (up to 3 MB). They now read only the saved words, the schedule and the hub preferences, through `storage.getKeys` (Chrome 130+); browsers without it fall back to the full read as before.
- The hub has a sixth tab. The tab test and the message dictionaries (English and Arabic) were extended.
- The comment in `track-cache.js` no longer claims a 10 MB quota: the manifest asks for `unlimitedStorage`, and the 3 MB budget is a deliberate choice.

### Notes
- **Lazy loading of the content scripts was measured and not done.** A cold compile of the 245 KB bundle takes about 7 ms in V8 (Node, median of 30 runs), and the overlay (shadow DOM, panel, dock, menu) is only built on a watch page with the extension enabled. Loading code on demand would need `web_accessible_resources` for `youtube.com` (a page script could then detect the extension) or a new `scripting` permission, and the package test fixes the permissions at two. The saving does not justify either.
- `content.js` and the popup/settings bundles still have no sources in this repository (see 0.1.1 notes). New code goes into readable, tested modules under `features/` and `hub/`.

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
