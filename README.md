<div align="center">

# 🌐 PolyLingo

**Dual subtitles for learning languages on YouTube — private, no account.**

![Version](https://img.shields.io/badge/version-0.5.0-2dd4bf?style=flat-square)
![Manifest V3](https://img.shields.io/badge/Manifest-V3-4285F4?style=flat-square&logo=googlechrome&logoColor=white)
![No account](https://img.shields.io/badge/account-not%20needed-success?style=flat-square)
![No tracking](https://img.shields.io/badge/tracking-none-success?style=flat-square)

[Arabic version](README.ar.md) · [Changelog](CHANGELOG.md) · [More docs](docs/)

</div>

---

## 🛠 Technologies Used

| | |
|---|---|
| **Browsers** | ![Chrome](https://img.shields.io/badge/Chrome-117+-4285F4?style=flat-square&logo=googlechrome&logoColor=white) ![Edge](https://img.shields.io/badge/Edge-Chromium-0078D7?style=flat-square&logo=microsoftedge&logoColor=white) ![Firefox](https://img.shields.io/badge/Firefox-140+-FF7139?style=flat-square&logo=firefoxbrowser&logoColor=white) |
| **Language** | ![JavaScript](https://img.shields.io/badge/JavaScript-ES2022-F7DF1E?style=flat-square&logo=javascript&logoColor=black) ![TypeScript](https://img.shields.io/badge/TypeScript-type%20checking-3178C6?style=flat-square&logo=typescript&logoColor=white) |
| **Interface** | ![Preact](https://img.shields.io/badge/Preact-popup%20%26%20settings-673AB8?style=flat-square&logo=preact&logoColor=white) ![Vite](https://img.shields.io/badge/Vite-UI%20build-646CFF?style=flat-square&logo=vite&logoColor=white) ![HTML5](https://img.shields.io/badge/HTML5-E34F26?style=flat-square&logo=html5&logoColor=white) ![CSS3](https://img.shields.io/badge/CSS3-1572B6?style=flat-square&logo=css3&logoColor=white) |
| **Build & tests** | ![Node.js](https://img.shields.io/badge/Node.js-20+-339933?style=flat-square&logo=nodedotjs&logoColor=white) ![esbuild](https://img.shields.io/badge/esbuild-release%20build-FFCF00?style=flat-square&logo=esbuild&logoColor=black) ![web-ext](https://img.shields.io/badge/web--ext-lint-FF7139?style=flat-square&logo=firefoxbrowser&logoColor=white) ![Playwright](https://img.shields.io/badge/Playwright-browser%20checks-2EAD33?style=flat-square&logo=playwright&logoColor=white) |

---

## 📸 Screenshots

<p align="center">
  <img src="docs/images/youtube-dual-subtitles.jpg" width="760" alt="Two subtitle lines over a YouTube video: the German original in white and the Arabic translation in green">
  <br><em>Two subtitle lines over the video: the language you learn, and your own language below it.</em>
</p>

<p align="center">
  <img src="docs/images/youtube-focus-reading.jpg" width="760" alt="Focus reading: the full transcript on the left, the video and playback controls on the right">
  <br><em>Focus reading: the whole transcript next to the video. The current sentence is highlighted.</em>
</p>

| Pick your two languages | Export the subtitles |
|:---:|:---:|
| <img src="docs/images/popup-language-toggle.png" width="260" alt="The PolyLingo popup with primary and secondary language menus"> | <img src="docs/images/export-panel-en.png" width="360" alt="The export panel with HTML, PDF and SRT buttons"> |

<p align="center">
  <img src="docs/images/export-text-style.png" width="760" alt="The Export settings: four layouts, a live preview, and font, size and colour controls for each language">
  <br><em>Settings → Export: choose the layout, then the font, size and colour of each language, with a live preview. The screenshot predates the fifth layout, <b>By topic</b>.</em>
</p>

> The first two screenshots were taken on real YouTube. The export panel was taken in Chromium with a test page standing in for YouTube, and the export settings with stand-in extension APIs.

---

## 📖 About the Project

**PolyLingo** is a browser extension that shows **two subtitle lines at once** on YouTube: the language you are learning, and your own language right below it.

Learning from videos is great, but it is hard to keep up: you see only one language, a sentence disappears before you understand it, and the new words you meet are easy to forget. PolyLingo helps with that:

- 🗣️ **Dual subtitles** over the video, each line with its own style, and you can drag them where you like.
- 📖 **Focus reading** shows the full transcript next to the video, with search. It works in the normal player and in full screen.
- 🔁 **Sentence by sentence**: go to the previous or next sentence, repeat the current one, or loop a part of the video.
- 🔎 **Click any word** to hear it, see its meaning, and save the word or the whole sentence.
- 🧠 **Practice & review**: saved words come back at the right time (spaced repetition) as fill-in-the-blank or dictation exercises. Export them to Anki or CSV.
- 📤 **Export** the subtitles as HTML, PDF, or SRT. HTML and PDF offer five layouts, including **By topic**, and each language can have its own font, size and colour.
- 🪟 **Popup video** (Chrome and Edge): the video and both subtitle lines in a small window that stays on top.
- 🎯 **FSRS review scheduling** with a target recall you choose, and a **known-words** view: new words underlined in the subtitles, words you know left plain.
- 📚 **Examples** of a word from your saved items and recent videos, with a link to the second.
- ⏰ **Review reminder** (optional): the number of due cards on the toolbar icon and one notification a day.
- 🎴 **Anki cards with the picture and sound of the scene** (optional), as a ZIP with a README.
- 🔎 **Word preview**: before you watch, see how many words are new and save the most frequent ones.
- 💾 **Backup & restore**: keep your words, review schedule and progress in one file and bring them back after a reinstall.
- 🎞️ **Local video player**: use your own video with your own `.srt` or `.vtt` subtitle files.

**Your privacy comes first.** There is no account and no tracking. The subtitles come from YouTube's own caption tracks (uploaded or auto-translated by YouTube), so your texts are not sent to any other service. Your words and progress stay in your browser. The only permissions are `storage` and `unlimitedStorage`; the optional Wiktionary dictionary asks for one extra permission only if you turn it on.

---

## 🗂️ Export layouts

Choose one in **Settings → Export**. Layouts apply to HTML and PDF with both languages.

| Layout | What you get |
|---|---|
| **Stacked** (default) | Each line with its translation right below |
| **Sequential** | The whole original, then the whole translation |
| **Columns** | The two languages side by side |
| **Practice** | The translation stays hidden until you reveal it |
| **By topic** | Each topic in full in the original language, then its translation |

**By topic** uses the video’s chapters when YouTube lists them. Otherwise a new topic starts after a gap of 10 seconds or more between line starts, at the first sentence end after a minute, or after 150 seconds.

## 🪟 Popup video with subtitles

Open the **PolyLingo** menu in the player bar and choose **Popup video with subtitles**.

- The window stays on top of other windows and has the video’s own playback controls.
- **Original** and **Translation** show or hide each line.
- Closing the window puts the video back in the page.
- It needs Document Picture-in-Picture (Chrome or Edge). Firefox does not support it.
- While the video is in the popup, PolyLingo shortcuts on the page do not control it.
- Not yet tried on real YouTube.

## 🎨 Export text style

Open **Settings → Export**. Below the layout cards, each of the two languages has its own controls and a live preview.

| Setting | Choices |
|---|---|
| **Font** | Original design · included with PolyLingo: Cairo, Tajawal, Noto Naskh, Lexend, Nunito, Atkinson, Merriweather · from the reader’s device: system sans-serif, Georgia, Times New Roman, Arial, Tahoma |
| **Size** | 12–32 px |
| **Colour** | Original, seven ready colours, or any custom colour |

- It applies to **HTML** and **PDF**. **SRT** files stay plain.
- Arabic letters are available in Cairo, Tajawal and Noto Naskh among the included fonts. The page warns you when a font has no letters for a language.
- The exported file has a dark and a light theme (paper uses the light one). A colour that would be hard to read on a theme is shaded, keeping its hue. Use **Dark screen / Light and paper** to preview both.
- Included fonts are saved inside the HTML file, so it looks the same on any computer. This makes the file larger (about 350 KB with two fonts).
- **Restore original style** resets one language. These choices are stored separately: **Reset all settings** and backup files do not include them.

---

## 🚀 How to Use

### 1. Install

PolyLingo is not in the browser stores yet, so you load it from the project folder.

**Chrome or Edge**

1. Download this project and unzip it.
2. Open `chrome://extensions` (in Edge: `edge://extensions`).
3. Turn on **Developer mode**.
4. Click **Load unpacked** and choose the folder that contains `manifest.json`.
5. Pin the PolyLingo icon to the toolbar.

**Firefox 140 or newer** (the Firefox build has not been tested in a real Firefox yet)

1. In the project folder run `npm install`, then `npm run build`.
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on** and choose `dist/firefox/manifest.json`.

### 2. Choose your languages

1. Open a YouTube video that has captions (uploaded or auto-generated).
2. Click the PolyLingo icon.
3. Set **Primary** to the language you are learning and **Secondary** to your own language. The arrow button swaps them, and the eye button hides one of them.
4. The two subtitle lines appear over the video. If they do not, click **Retry subtitles** in the popup.

### 3. Learn

| I want to… | Do this |
|---|---|
| Look up or save a word | Click the word in the subtitles, then use the buttons on the card |
| Move between sentences | Press `A` (previous), `S` (repeat), or `D` (next) |
| Read the full transcript | Press `Ctrl+Shift+F` (or `Alt+Shift+F`), or open the **PolyLingo** button in the player bar and choose **Focus reading**. Leave with `Esc` or the ✕ button. The dock has a full-screen button |
| Repeat a part of the video | PolyLingo menu in the player bar → **Repeat a range** |
| Download the subtitles | PolyLingo menu → **Export subtitles** → **Download HTML**, **Save as PDF**, or **Download SRT** |
| Export topic by topic | Settings → **Export** → **By topic**, then download HTML or save as PDF |
| Watch in a popup with subtitles | PolyLingo menu → **Popup video with subtitles** |
| Change the font, size or colour of an export | Settings → **Export** → *Text style for each language* |
| Practice saved words | PolyLingo icon → **Practice & review** |
| Earlier examples of a word | Click a word → **Examples** |
| Remind me to review | Settings → **Reminder** |
| Anki cards with pictures and sounds | Settings → *Save a picture and sound…*, then **Library** → *Anki with pictures and sounds* |
| See which words are new before watching | Player menu → **Preview** |
| Mark words I know | Click a word → **I know this word** · Settings → *Mark words by what I know* |
| Back up or restore my data | **Practice & review** → **Backup** |
| Use your own video | **Practice & review** → **Local video player**, then pick a video and one or two subtitle files |
| Change a shortcut | PolyLingo menu in the player bar → **Shortcuts** |

<details>
<summary><b>For developers</b></summary>

```bash
npm install          # development tools only; nothing from node_modules is shipped
npm test             # unit and page tests
npm run typecheck    # type checks for the modules written in checked JavaScript
npm run build        # creates dist/chrome, dist/firefox and the two ZIP packages
npm run check        # tests, type check, build verification and Firefox lint
```

The popup and settings interface in `assets/` is prebuilt, and its source is not in this folder. The export style panel is mounted by one line in `assets/options-*.js` (`mountExportStyle`): add the same line to the interface source before rebuilding it. The **By topic** layout was also added directly to `assets/options-*.js` and `assets/ui-*.js`, so add it to that source too. The content bundle is currently about 306,400 bytes, **over** its 300,000 byte test limit (`tests/package-integrity.test.js`).

More details: [CHANGELOG.md](CHANGELOG.md) · [Focus reading and exact timing](docs/focus-and-timing.md) · [Export](docs/export.md) · [Player menu](docs/player-menu.md) · [Per-tab on/off](docs/tab-scope.md)

</details>

---

## 🔮 Possible future additions

- More interface languages (Arabic and English today).

<div align="center">

License: `UNLICENSED` (see `package.json`) · Subtitle text belongs to the video's owner.

</div>
