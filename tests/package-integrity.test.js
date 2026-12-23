'use strict';
// The repository, the manifest and the release packages agree with each other.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { unzipSync } = require('fflate');

const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const manifest = JSON.parse(read('manifest.json'));
const pkg = JSON.parse(read('package.json'));

const manifestFiles = () => [
  manifest.background.service_worker, manifest.action.default_popup, manifest.options_ui.page,
  ...Object.values(manifest.icons), ...Object.values(manifest.action.default_icon),
  ...manifest.content_scripts.flatMap((c) => c.js),
];

test('every file the manifest names exists', () => {
  for (const file of manifestFiles()) assert.ok(fs.existsSync(path.join(root, file)), file);
});

test('every extension page references only files that exist', () => {
  for (const page of ['hub/hub.html', 'onboarding/onboarding.html', 'player/player.html', 'popup/popup.html', 'options/options.html', 'export/export.html']) {
    const html = read(page);
    for (const m of html.matchAll(/(?:src|href)="([^"#?]+)"/g)) {
      if (/^(https?:|chrome-extension:|data:)/.test(m[1])) continue;
      assert.ok(fs.existsSync(path.join(root, path.dirname(page), m[1])), `${page} → ${m[1]}`);
    }
  }
});

test('the hub, local player and welcome pages ship no inline scripts (the extension CSP forbids them)', () => {
  for (const page of ['hub/hub.html', 'onboarding/onboarding.html', 'player/player.html']) {
    assert.doesNotMatch(read(page), /<script(?![^>]*\bsrc=)[^>]*>/i, page);
    assert.doesNotMatch(read(page), /\son[a-z]+\s*=/i, `${page}: inline event handler`);
  }
  assert.equal(manifest.content_security_policy.extension_pages, "script-src 'self'; object-src 'self'");
});

test('permissions stay minimal: storage + unlimitedStorage, the reminder\'s two optional permissions, one optional host permission, no host permissions', () => {
  assert.deepEqual(manifest.permissions.sort(), ['storage', 'unlimitedStorage']);
  assert.deepEqual(manifest.optional_host_permissions, ['https://*.wiktionary.org/*']);
  assert.deepEqual(manifest.optional_permissions, ['alarms', 'notifications'], 'the reminder: asked for only when it is turned on');
  assert.equal(manifest.host_permissions, undefined);
  for (const c of manifest.content_scripts) assert.deepEqual(c.matches, ['https://www.youtube.com/*']);
});

test('the manifest description fits the store limit (132 characters)', () => {
  assert.ok(manifest.description.length <= 132, `${manifest.description.length} characters`);
  assert.ok(manifest.name.length <= 75);
});

test('the version is the same in the manifest, package.json and the changelog', () => {
  assert.equal(manifest.version, pkg.version);
  assert.match(read('CHANGELOG.md'), new RegExp(`^## \\[?${pkg.version.replace(/\./g, '\\.')}\\]?`, 'm'));
});

test('no hand-written script uses eval, remote code or a hard-coded secret', () => {
  const files = ['content.js', 'main-world.js', 'service-worker.js', ...fs.readdirSync(path.join(root, 'features')).map((f) => `features/${f}`),
    ...['hub', 'player', 'onboarding', 'pages'].flatMap((d) => fs.readdirSync(path.join(root, d)).filter((f) => f.endsWith('.js')).map((f) => `${d}/${f}`))];
  for (const f of files) {
    const code = read(f);
    assert.doesNotMatch(code, /\beval\s*\(|new Function\s*\(/, f);
    assert.doesNotMatch(code, /<script[^>]+src=["']https?:/i, f);
    assert.doesNotMatch(code, /(api[_-]?key|secret|token)\s*[:=]\s*["'][A-Za-z0-9_\-]{16,}["']/i, f);
  }
  assert.ok(!fs.existsSync(path.join(root, '.env')), 'no .env file in the repository');
});

test('the build produces working Chrome and Firefox packages', async () => {
  const { build, transformManifest, transformWorker } = await import('../scripts/build.mjs');
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'polylingo-build-'));
  const summary = await build({ out });
  assert.deepEqual(summary.map((s) => s.target), ['chrome', 'firefox']);
  for (const s of summary) assert.ok(s.bundle < 300_000, `${s.target} content bundle is ${s.bundle} bytes`);

  const chrome = JSON.parse(fs.readFileSync(path.join(out, 'chrome', 'manifest.json'), 'utf8'));
  assert.deepEqual(chrome.content_scripts[1].js, ['content.bundle.js']);
  assert.equal(chrome.background.service_worker, 'service-worker.js');
  for (const target of ['chrome', 'firefox']) {
    const m = JSON.parse(fs.readFileSync(path.join(out, target, 'manifest.json'), 'utf8'));
    for (const file of [...m.content_scripts.flatMap((c) => c.js), ...(m.background.scripts ?? [m.background.service_worker]), m.action.default_popup, m.options_ui.page]) {
      assert.ok(fs.existsSync(path.join(out, target, file)), `${target}: ${file}`);
    }
    for (const page of ['hub/hub.html', 'player/player.html', 'onboarding/onboarding.html']) assert.ok(fs.existsSync(path.join(out, target, page)));
    assert.ok(!fs.existsSync(path.join(out, target, 'tests')) && !fs.existsSync(path.join(out, target, 'node_modules')) && !fs.existsSync(path.join(out, target, 'package.json')));
  }

  const firefox = JSON.parse(fs.readFileSync(path.join(out, 'firefox', 'manifest.json'), 'utf8'));
  assert.equal(firefox.background.service_worker, undefined);
  assert.deepEqual(firefox.background.scripts.slice(-1), ['service-worker.js']);
  assert.equal(firefox.minimum_chrome_version, undefined);
  assert.deepEqual(firefox.optional_permissions, ['notifications'], 'Firefox rejects alarms as an optional permission');
  assert.deepEqual(firefox.permissions.sort(), ['alarms', 'storage', 'unlimitedStorage']);
  assert.deepEqual(chrome.permissions.sort(), ['storage', 'unlimitedStorage']);
  assert.equal(firefox.browser_specific_settings.gecko.strict_min_version, '140.0');
  assert.deepEqual(firefox.browser_specific_settings.gecko.data_collection_permissions, { required: ['none'] });
  assert.doesNotMatch(fs.readFileSync(path.join(out, 'firefox', 'service-worker.js'), 'utf8'), /importScripts\(/, 'importScripts does not exist in a Firefox event page');
  assert.match(fs.readFileSync(path.join(out, 'chrome', 'service-worker.js'), 'utf8'), /importScripts\(/);

  // reproducible, readable archives
  for (const target of ['chrome', 'firefox']) {
    const bytes = fs.readFileSync(path.join(out, `polylingo-${pkg.version}-${target}.zip`));
    const files = unzipSync(new Uint8Array(bytes));
    assert.ok(files['manifest.json'] && files['content.bundle.js'] && files['hub/hub.html']);
    assert.ok(!Object.keys(files).some((f) => /^(tests|docs|scripts|node_modules|\.git)\//.test(f) || /(^|\/)\.env/.test(f)), `${target}: nothing from development leaks into the package`);
  }
  const again = fs.mkdtempSync(path.join(os.tmpdir(), 'polylingo-build-'));
  await build({ out: again });
  assert.deepEqual(fs.readFileSync(path.join(out, `polylingo-${pkg.version}-chrome.zip`)), fs.readFileSync(path.join(again, `polylingo-${pkg.version}-chrome.zip`)), 'the build is reproducible');

  // pure helpers
  assert.throws(() => transformWorker('no import line here', 'firefox'), /importScripts/);
  assert.equal(transformWorker('x', 'chrome'), 'x');
  assert.equal(transformManifest(manifest, 'chrome').content_scripts[0].js[0], 'main-world.js', 'the MAIN-world script is untouched');
  fs.rmSync(out, { recursive: true, force: true });
  fs.rmSync(again, { recursive: true, force: true });
});
