#!/usr/bin/env node
/**
 * PolyLingo build — produces the store packages from the files in this repository.
 *
 *   node scripts/build.mjs [--out dist] [--no-zip]
 *
 * The repository root is itself a loadable (unpacked) Chrome extension for development. This script
 * makes the release packages:
 *   dist/chrome    minified, the 25 content scripts joined into one file (one read and one parse per page)
 *   dist/firefox   the same, with a Firefox manifest (event-page background, gecko settings)
 *   dist/polylingo-<version>-chrome.zip / -firefox.zip   reproducible archives (fixed timestamps)
 *
 * Nothing is fetched at build time and nothing from node_modules is shipped.
 */
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GECKO_ID = 'polylingo@polylingo.local';
// 140 / 142: first desktop / Android releases that know `data_collection_permissions` (AMO asks for it).
const FIREFOX_MIN = '140.0';
const FIREFOX_ANDROID_MIN = '142.0';

/** Files and folders that make up the extension. Everything else in the repository is development only. */
export const SHIP = [
  'manifest.json', 'service-worker.js', 'main-world.js', 'content.js', 'icons', 'assets', 'popup', 'options', 'export',
  'features', 'pages', 'hub', 'onboarding', 'player', 'fonts',
];
const BUNDLE = 'content.bundle.js';

/** @param {any} manifest the source manifest  @param {'chrome'|'firefox'} target */
export function transformManifest(manifest, target) {
  const out = structuredClone(manifest);
  const main = out.content_scripts.find((c) => c.js.includes('content.js'));
  if (!main) throw new Error('manifest: content script chain not found');
  main.js = [BUNDLE];
  if (target === 'firefox') {
    delete out.minimum_chrome_version;
    const worker = out.background.service_worker;
    out.background = { scripts: ['features/scene-timeline.js', 'features/export-style.js', 'features/export-doc.js', 'features/lookup-service.js', 'features/stats.js', 'features/srs.js', 'features/vocab-tools.js', 'features/review-reminder.js', worker] };
    // Firefox does not accept `alarms` as an optional permission (and asks nothing for it): it becomes a plain one.
    out.optional_permissions = (out.optional_permissions ?? []).filter((p) => p !== 'alarms');
    out.permissions = [...(out.permissions ?? []), 'alarms'];
    out.browser_specific_settings = {
      gecko: { id: GECKO_ID, strict_min_version: FIREFOX_MIN, data_collection_permissions: { required: ['none'] } },
      gecko_android: { strict_min_version: FIREFOX_ANDROID_MIN },
    };
  }
  return out;
}

/** The service worker pulls its helpers in with importScripts; a Firefox event page lists them in the manifest instead. */
export function transformWorker(source, target) {
  if (target !== 'firefox') return source;
  const next = source.replace(/^importScripts\([^)]*\);\s*$/m, '// importScripts is not available in Firefox event pages: the manifest lists these scripts.');
  if (next === source) throw new Error('service-worker.js: importScripts line not found');
  return next;
}

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}

export async function build({ out = path.join(ROOT, 'dist'), zip = true } = {}) {
  const esbuild = require('esbuild');
  const minify = async (code, file) => (await esbuild.transform(code, { minify: true, charset: 'utf8', legalComments: 'none', target: 'chrome117', sourcefile: file })).code;
  const source = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
  const chain = source.content_scripts.find((c) => c.js.includes('content.js')).js;
  const results = [];
  fs.rmSync(out, { recursive: true, force: true });

  /** @type {('chrome'|'firefox')[]} */
  const targets = ['chrome', 'firefox'];
  for (const target of targets) {
    const dir = path.join(out, target);
    for (const entry of SHIP) {
      const from = path.join(ROOT, entry);
      if (!fs.existsSync(from)) throw new Error(`missing: ${entry}`);
      for (const file of fs.statSync(from).isDirectory() ? walk(from) : [from]) {
        const rel = path.relative(ROOT, file);
        const to = path.join(dir, rel);
        fs.mkdirSync(path.dirname(to), { recursive: true });
        // Files from the Vite build under assets/ are already minified; hand-written scripts are minified here.
        const handWritten = rel.endsWith('.js') && !rel.startsWith('assets') && rel !== 'manifest.json';
        if (rel === 'service-worker.js') fs.writeFileSync(to, await minify(transformWorker(fs.readFileSync(file, 'utf8'), target), rel));
        else if (handWritten) fs.writeFileSync(to, await minify(fs.readFileSync(file, 'utf8'), rel));
        else fs.copyFileSync(file, to);
      }
    }
    // One file for the whole content-script chain, in manifest order.
    const parts = [];
    for (const file of chain) parts.push(await minify(fs.readFileSync(path.join(ROOT, file), 'utf8'), file));
    fs.writeFileSync(path.join(dir, BUNDLE), `${parts.join(';\n')}\n`);
    // content.js and the content-only features are inside the bundle; the page scripts still need the features on their own.
    fs.rmSync(path.join(dir, 'content.js'));
    fs.writeFileSync(path.join(dir, 'manifest.json'), `${JSON.stringify(transformManifest(source, target), null, 2)}\n`);
    results.push({ target, dir });
  }

  const summary = [];
  for (const { target, dir } of results) {
    const files = walk(dir);
    const bytes = files.reduce((s, f) => s + fs.statSync(f).size, 0);
    let zipPath = null;
    if (zip) {
      const { zipSync } = require('fflate');
      const entries = {};
      for (const file of files.sort()) entries[path.relative(dir, file).split(path.sep).join('/')] = [fs.readFileSync(file), { mtime: new Date(Date.UTC(2026, 0, 1)), level: 9 }];
      zipPath = path.join(out, `polylingo-${source.version}-${target}.zip`);
      fs.writeFileSync(zipPath, zipSync(entries));
    }
    summary.push({ target, files: files.length, bytes, bundle: fs.statSync(path.join(dir, BUNDLE)).size, zip: zipPath });
  }
  return summary;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const outIndex = args.indexOf('--out');
  const summary = await build({ out: outIndex >= 0 ? path.resolve(args[outIndex + 1]) : undefined, zip: !args.includes('--no-zip') });
  for (const s of summary) {
    console.log(`${s.target}: ${s.files} files, ${(s.bytes / 1024).toFixed(0)} KB, content bundle ${(s.bundle / 1024).toFixed(1)} KB${s.zip ? `, ${path.basename(s.zip)}` : ''}`);
  }
}
