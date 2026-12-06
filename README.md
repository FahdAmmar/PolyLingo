<p align="center">
  <img src="icons/icon128.png" alt="PolyLingo logo" width="96" height="96">
</p>

<h1 align="center">PolyLingo</h1>

<p align="center">
  <strong>Learn languages with dual subtitles on YouTube.</strong><br>
  Private, account-free, and built for real practice.
</p>

## Technologies Used

![Chrome](https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4?logo=googlechrome&logoColor=white)
![Edge](https://img.shields.io/badge/Edge-supported-0078D7?logo=microsoftedge&logoColor=white)
![Firefox](https://img.shields.io/badge/Firefox-140%2B-FF7139?logo=firefoxbrowser&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-ES2022-F7DF1E?logo=javascript&logoColor=black)
![Preact](https://img.shields.io/badge/Preact-UI-673AB8?logo=preact&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?logo=nodedotjs&logoColor=white)
![esbuild](https://img.shields.io/badge/esbuild-bundler-FFCF00?logo=esbuild&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-checkJs-3178C6?logo=typescript&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-E2E-2EAD33?logo=playwright&logoColor=white)

[![Version](https://img.shields.io/badge/version-0.1.1-blue)](CHANGELOG.md)
[![Privacy](https://img.shields.io/badge/privacy-no%20tracking-2dd4bf)](#privacy)

## Screenshots

> Screenshots show the real extension running in Chromium on a mock YouTube page used for testing.

| Dual-subtitle export panel | Popup — turn a language on/off |
| --- | --- |
| ![Export panel in English](docs/images/export-panel-en.png) | ![Popup language toggle](docs/images/popup-language-toggle.png) |
| **Settings — languages** | **Export layout — original, then translation** |
| ![Language switches in settings](docs/images/settings-language-switches.png) | ![Sequential export layout](docs/images/export-layout-sequential.png) |
| **Exported study sheet** | **Focused reading mode** |
| ![Exported study sheet in dark mode](docs/images/export-doc-dark.png) | ![Focused reading mode](docs/images/range-loop-focus.png) |

## About the Project

**PolyLingo** is a browser extension that shows **two subtitle lines at once** on YouTube: the language you are learning and a language you already understand. Instead of pausing to look words up, you learn from real videos with context right in front of you.

It reads the subtitle tracks YouTube already provides — manual or auto-generated — so no text is sent to third-party translation services. There is no account, no tracking, and everything you save stays in your browser.

### What you can do

- 🎬 **Dual subtitles** — two independently styleable lines with drag-and-drop positioning and keyboard shortcuts.
- 🔁 **Scene tools** — navigate scenes, replay them, and loop any A–B range.
- 🔤 **Smart word card** — click a word for pronunciation, on-device translation, and optional Wiktionary definitions.
- 🧠 **Spaced-repetition review** — practice saved words with recall and dictation modes.
- 📤 **Study exports** — Anki, CSV, printable worksheets, HTML/PDF study sheets, and SRT subtitle files.
- 📊 **Local progress** — watch time, saved items, replays, reviews, and your day streak.
- 📺 **Local video player** — use the same learning tools with your own SRT/VTT files.
- 🔒 **Privacy-first** — no account, no tracking, and no data sent without your explicit action.

<a id="privacy"></a>

> **Privacy note:** The extension requests only `storage` and `unlimitedStorage`. The optional Wiktionary dictionary is off by default and asks for permission only when you enable it.

## How to Use

### 1. Install the extension

To run PolyLingo from source, load it as an unpacked extension.

**Chrome / Edge**

1. Download or clone this repository.
2. Open `chrome://extensions` (or `edge://extensions`) and enable **Developer mode**.
3. Click **Load unpacked** and select the project folder.

**Firefox 140+**

1. Run `npm install` and then `npm run build`.
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on** and select `dist/firefox/manifest.json`.

### 2. Open a YouTube video

Go to any YouTube video with captions or subtitles. Two subtitle lines appear above the player: your target language and the language you understand.

### 3. Choose your languages

Click the PolyLingo icon in the toolbar and select the primary (target) and secondary (native) language. Use the eye buttons to hide one language — at least one always stays visible.

### 4. Learn while you watch

- Click any word in the subtitles to open the **smart word card** and save it with its context.
- Open the **PolyLingo menu** in the player bar for scenes, range loop, export, and shortcuts.
- Use the **focused reading panel** for the full transcript with search.

### 5. Review and export

Open the popup and click **Practice & review** to:

- Review saved words with spaced repetition (recall and dictation).
- Track your local progress.
- Export to Anki, CSV, a printable worksheet, HTML/PDF, or SRT.

### Optional: local video player

Open **Practice & review → Local video player** to watch a local video with SRT/VTT subtitle files and use the same learning tools offline.

<details>
<summary><strong>Build from source</strong></summary>

Requirements: Node.js 20+ and a Chromium browser (Chrome 117+) or Firefox 140+.

```bash
npm install        # install development tools
npm test           # run the test suite
npm run typecheck  # type-check the newer modules
npm run build      # build dist/chrome, dist/firefox, and ZIP files
npm run check      # tests, type-check, dist checks, and extension lint
```

</details>

---

**Documentation:** [Changelog](CHANGELOG.md) · [Feature notes](docs/0.1-features.md) · [Export guide](docs/export.md) · [Language visibility](docs/language-visibility.md) · [Player menu](docs/player-menu.md) · [Range loop](docs/range-loop.md)
