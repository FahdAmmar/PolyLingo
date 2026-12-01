# 🌍 PolyLingo

**Learn languages while you watch YouTube — with dual subtitles, word cards, and smart review.**

<div align="center">

[![Manifest V3](https://img.shields.io/badge/Manifest-V3-4285F4?style=for-the-badge&logo=googlechrome&logoColor=white)](https://developer.chrome.com/docs/extensions/develop/migrate)
[![Chrome](https://img.shields.io/badge/Chrome-117%2B-4285F4?style=for-the-badge&logo=googlechrome&logoColor=white)](https://www.google.com/chrome/)
[![Edge](https://img.shields.io/badge/Edge-supported-0078D7?style=for-the-badge&logo=microsoftedge&logoColor=white)](https://www.microsoft.com/edge)
[![Firefox](https://img.shields.io/badge/Firefox-140%2B-FF7139?style=for-the-badge&logo=firefoxbrowser&logoColor=white)](https://www.mozilla.org/firefox/)
[![Privacy First](https://img.shields.io/badge/Privacy-no%20account%20%C2%B7%20no%20tracking-2ea44f?style=for-the-badge&logo=shield&logoColor=white)](#-privacy)

[![JavaScript](https://img.shields.io/badge/JavaScript-ES2022-F7DF1E?style=flat-square&logo=javascript&logoColor=black)](https://developer.mozilla.org/docs/Web/JavaScript)
[![Preact](https://img.shields.io/badge/Preact-UI-673AB8?style=flat-square&logo=preact&logoColor=white)](https://preactjs.com/)
[![TypeScript](https://img.shields.io/badge/TypeScript-checkJs-3178C6?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?style=flat-square&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![esbuild](https://img.shields.io/badge/esbuild-build-FFCF00?style=flat-square&logo=esbuild&logoColor=black)](https://esbuild.github.io/)

</div>

---

## 📸 Screenshots

> Captured in a real Chromium with a mock `chrome` object and sample data — not on live YouTube.

| Popup — toggle either language | Settings — Languages | Settings — Export layouts |
|:---:|:---:|:---:|
| ![Popup language toggle](docs/images/popup-language-toggle.png) | ![Language switches](docs/images/settings-language-switches.png) | ![Export layout settings](docs/images/settings-export-layout.png) |

**Export layouts** — render a subtitle document however you like:

| Stacked pairs (default) | Original, then translation |
|:---:|:---:|
| ![Stacked layout](docs/images/export-layout-stacked.png) | ![Sequential layout](docs/images/export-layout-sequential.png) |

| **Two columns** | **Self-test** |
|:---:|:---:|
| ![Columns layout](docs/images/export-layout-columns.png) | ![Practice layout](docs/images/export-layout-practice.png) |

**More previews:**

| Range loop / focus reading | Export document |
|:---:|:---:|
| ![Range loop](docs/images/range-loop-focus.png) | ![Export document](docs/images/export-doc-light.png) |

---

## 💡 About the Project

**PolyLingo** is a browser extension that turns YouTube into a language-learning tool.

It shows **two subtitle lines at once** — the language you're learning on top, and the language you already understand below. You can pause, replay scenes, save words with their original context, and review them later with spaced repetition.

Everything runs **locally on your device**:

- 🚫 No account, no tracking, no uploads.
- 🔒 Only `storage` permissions (plus one **optional** Wiktionary permission, off by default).
- 🌐 Subtitles come straight from YouTube's own caption tracks — no third-party translation service.

The goal is simple: **make everyday videos a comfortable place to learn**, without distracting you from what you're watching.

---

## 🚀 How to Use

### 1. Install the Extension

**Chrome / Edge (Developer Mode)**

1. Download or clone this repository.
2. Open `chrome://extensions` (or `edge://extensions`).
3. Turn on **Developer mode**.
4. Click **Load unpacked** and select this project folder.
5. Pin **PolyLingo** to your toolbar.

**Firefox (Temporary Load)**

1. Open `about:debugging` → **This Firefox**.
2. Click **Load Temporary Add-on**.
3. Select `manifest.json` from this project folder.

### 2. Open a YouTube Video

1. Go to any video **that has subtitles or auto-generated captions**.
2. PolyLingo adds two subtitle lines directly over the player.
3. Open the extension popup to choose your **two languages**.

### 3. Learn While You Watch

| Action | How |
| --- | --- |
| 🎬 **Navigate scenes** | Use the on-player controls or hotkeys (`Alt+Shift+A` / `D`) |
| 🔁 **Repeat a scene** | `Alt+Shift+S`, or drag an **A–B loop** range |
| 📖 **Focus reading** | `Alt+Shift+F` to open the full transcript with search |
| 💾 **Save a word** | Click any word in the subtitles to open its **word card** |
| 🔎 **Look up a word** | Use the word card's Pronounce / Define buttons |
| 🃏 **Review later** | Popup → **Practice & review** (recall & dictation) |
| 📤 **Export** | Export to **Anki**, CSV, printable worksheet, HTML or PDF |
| 📊 **Track progress** | See minutes watched, saved words, replays and your streak |

---

## 🔐 Privacy

- **No account. No analytics. No tracking.**
- All progress, saved words, and review data stay in your browser (`chrome.storage.local`).
- The only network request possible is to **wiktionary.org**, and **only** if you explicitly enable the dictionary (it sends just the searched word, with no cookies).
- No `.env` files, no secrets, no API keys.

---

<div align="center">

Made for learners who'd rather watch than study. 🎧

</div>
