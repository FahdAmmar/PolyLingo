"""
PolyLingo 0.1 pages — real-browser smoke test (Playwright for Python + Chromium).

Loads the BUILT Chrome package into Chromium and opens the extension's own pages (no YouTube needed):
welcome, practice & review (hub), local player. Seeds saved words through the service worker, runs a
recall review and a dictation, and fails on any console error or uncaught exception.

Run:   npm run build
       pip install playwright && playwright install chromium
       python3 tests/e2e/pages_e2e.py [--ext dist/chrome] [--out DIR]

STATUS: written together with 0.1.0 but NOT executed in the environment that produced it (no browser
was available there). The jsdom suites (tests/pages.ui.test.js, tests/content-boot.test.js) cover the
same flows; run this once on a real machine before publishing.
"""
import argparse, json, tempfile, time
from pathlib import Path
from playwright.sync_api import sync_playwright

ARGS = argparse.ArgumentParser()
ARGS.add_argument('--ext', default=str(Path(__file__).resolve().parents[2] / 'dist' / 'chrome'))
ARGS.add_argument('--out', default=tempfile.mkdtemp(prefix='polylingo-pages-'))
ARGS = ARGS.parse_args()
Path(ARGS.out).mkdir(parents=True, exist_ok=True)

WORD = {'kind': 'word', 'text': 'Kaffee', 'language': 'de', 'sentence': 'Ich hätte gern einen Kaffee, bitte.',
        'translation': "I'd like a coffee, please.", 'translationLanguage': 'en', 'note': '', 'videoId': 'dQw4w9WgXcQ',
        'time': 12.4, 'createdAt': int(time.time() * 1000) - 86_400_000}
SENTENCE = {**WORD, 'kind': 'sentence', 'text': 'Das macht sechs Euro.', 'sentence': '', 'translation': "That's six euros.", 'time': 30}

problems = []

def watch(page):
    page.on('console', lambda m: problems.append(f'console.{m.type}: {m.text}') if m.type == 'error' else None)
    page.on('pageerror', lambda e: problems.append(f'pageerror: {e}'))

with sync_playwright() as p:
    profile = tempfile.mkdtemp(prefix='polylingo-profile-')
    ctx = p.chromium.launch_persistent_context(
        profile, headless=False, viewport={'width': 1280, 'height': 900},
        args=['--headless=new', f'--disable-extensions-except={ARGS.ext}', f'--load-extension={ARGS.ext}', '--no-sandbox'])
    sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event('serviceworker', timeout=15000)
    ext_id = sw.url.split('/')[2]
    base = f'chrome-extension://{ext_id}'
    sw.evaluate("""([a, b]) => chrome.storage.local.set({
        'polylingo.vocab.w:de:kaffee': a, 'polylingo.vocab.s:de:dQw4w9WgXcQ:30000': b })""", [WORD, SENTENCE])

    # first install opens the welcome page on its own
    welcome = next((pg for pg in ctx.pages if 'onboarding/onboarding.html' in pg.url), None)
    assert welcome, 'the welcome page opens on first install'
    watch(welcome)
    welcome.get_by_role('button', name='Next').click()
    welcome.get_by_role('button', name='Next').click()
    assert welcome.locator('kbd').count() == 4
    welcome.screenshot(path=f'{ARGS.out}/welcome.png')

    hub = ctx.new_page(); watch(hub)
    hub.goto(f'{base}/hub/hub.html')
    hub.get_by_role('button', name='Start').click()
    assert 'einen' in hub.locator('.q-text').inner_text() and '_' in hub.locator('.q-text').inner_text()
    hub.get_by_role('button', name='Show answer').click()
    hub.keyboard.press('3')
    hub.screenshot(path=f'{ARGS.out}/review.png')
    for tab in ['progress', 'library', 'appearance', 'settings']:
        hub.goto(f'{base}/hub/hub.html#{tab}')
        hub.wait_for_selector(f'#tab-{tab}[aria-selected="true"]')
        hub.screenshot(path=f'{ARGS.out}/{tab}.png')

    player = ctx.new_page(); watch(player)
    player.goto(f'{base}/player/player.html')
    assert player.locator('#video').count() == 1
    player.screenshot(path=f'{ARGS.out}/player-setup.png')
    ctx.close()

print(json.dumps({'problems': problems, 'screenshots': ARGS.out}, indent=2))
raise SystemExit(1 if problems else 0)
