"""
Toolbar popup, per-tab switch (0.1.3) — real-browser checks (Playwright for Python + Chromium).

Serves the extension's own popup page (popup/popup.html with the shipped bundles and stylesheets) from a local
origin and gives it a small in-memory `chrome`: shared settings in chrome.storage.sync, and chrome.tabs whose
active tab answers like the content script does (polylingo/get-status, polylingo/set-tab-enabled). It checks that
the main switch
  * shows and changes THIS tab's state only, and never writes the shared `enabled`,
  * is disabled (with an explanation) on a page without the content script, and while the state is loading,
  * reads correctly in English and in Arabic (right-to-left).

Run:   pip install playwright && playwright install chromium
       python3 tests/e2e/popup_tab_e2e.py [--root DIR] [--out DIR]
"""
import argparse, json, mimetypes, sys, tempfile
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

ARGS = argparse.ArgumentParser()
ARGS.add_argument('--root'); ARGS.add_argument('--out')
ARGS = ARGS.parse_args()
SRC = Path(ARGS.root).resolve() if ARGS.root else Path(__file__).resolve().parents[2]
OUT = Path(ARGS.out) if ARGS.out else Path(tempfile.mkdtemp(prefix='polylingo-popup-e2e-'))
OUT.mkdir(parents=True, exist_ok=True)

SHIM = """
(() => {
  const clone = (v) => JSON.parse(JSON.stringify(v));
  const area = (init) => { const data = init; return { data,
    async get(keys) { if (keys == null) return clone(data); const out = {}; for (const k of (Array.isArray(keys) ? keys : [keys])) if (k in data) out[k] = clone(data[k]); return out; },
    async set(items) { for (const [k, v] of Object.entries(items)) data[k] = clone(v); },
    async remove() {} }; };
  const settings = { version: 1, enabled: true, primaryLanguage: 'de', secondaryLanguage: 'ar', uiLanguage: window.name === 'ar' ? 'ar' : 'en' };
  window.__sync = area({ 'polylingo.settings': settings });
  window.__sent = [];
  window.__mode = 'youtube';          // 'youtube' | 'other' (no content script) | 'none' (no active tab)
  window.__tabEnabled = true;
  window.__delay = 0;
  const status = () => ({ onWatchPage: true, videoId: 'dQw4w9WgXcQ', enabled: window.__tabEnabled,
    primary: { state: window.__tabEnabled ? 'ready' : 'idle', language: 'de' }, secondary: { state: window.__tabEnabled ? 'ready' : 'idle', language: 'ar' }, hasPlayerAuth: true });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  window.chrome = {
    storage: { sync: window.__sync, local: area({}), session: area({}), onChanged: { addListener() {}, removeListener() {} } },
    runtime: { id: 'test-extension', getURL: (p) => 'https://ext.test/' + p },
    permissions: { async contains() { return false; } },
    tabs: {
      query: async () => (window.__mode === 'none' ? [] : [{ id: 5 }]),
      sendMessage: async (id, m) => {
        if (window.__mode !== 'youtube') throw new Error('Could not establish connection. Receiving end does not exist.');
        window.__sent.push(m);
        if (m.type === 'polylingo/get-status') { if (window.__delay) await wait(window.__delay); return status(); }
        if (m.type === 'polylingo/set-tab-enabled') { window.__tabEnabled = m.enabled; return { ok: true, enabled: m.enabled }; }
        return { ok: true };
      },
      create: async () => {},
    },
  };
})();
"""

def serve(route, request):
    path = urlparse(request.url).path.lstrip('/')
    f = SRC / path
    if not path or not f.is_file() or SRC not in f.resolve().parents:
        route.fulfill(status=404, body='')
        return
    route.fulfill(status=200, content_type=mimetypes.guess_type(str(f))[0] or 'application/octet-stream', body=f.read_bytes())

RESULTS = []
def check(name, ok, detail=''):
    RESULTS.append((name, bool(ok), detail))
    print(('PASS ' if ok else 'FAIL ') + name + (f'   [{detail}]' if detail and not ok else ''))

SW = '[data-testid="tab-switch"]'
def open_popup(ctx, lang='en', mode='youtube', tab_enabled=True, delay=0):
    page = ctx.new_page()
    page.set_viewport_size({'width': 400, 'height': 600})
    page.add_init_script(f"window.name = '{lang}'")
    page.add_init_script(SHIM)
    page.add_init_script(f"window.__mode = '{mode}'; window.__tabEnabled = {str(tab_enabled).lower()}; window.__delay = {delay};")
    page.on('pageerror', lambda e: ERRORS.append(str(e)))
    page.goto('https://ext.test/popup/popup.html')
    page.wait_for_selector(SW)
    return page

def title(page): return page.locator('.active-card strong').inner_text()
def hint(page): return page.locator('.active-card p').inner_text()
def checked(page): return page.locator(SW).get_attribute('aria-checked')
def disabled(page): return page.locator(SW).get_attribute('aria-disabled') == 'true' and page.locator(SW).is_disabled()
def settled(page, text):
    page.wait_for_function("(t) => document.querySelector('.active-card strong').textContent === t", arg=text, timeout=4000)

ERRORS = []
with sync_playwright() as p:
    browser = p.chromium.launch(headless=False, args=['--headless=new', '--no-sandbox'])
    ctx = browser.new_context(viewport={'width': 400, 'height': 600}, device_scale_factor=2)
    ctx.route('https://ext.test/**', serve)

    # ---- a YouTube tab where PolyLingo is on
    pg = open_popup(ctx)
    settled(pg, 'Active in this tab')
    check('on: the switch is on and enabled', checked(pg) == 'true' and not disabled(pg))
    check('on: the card says this tab, and that other tabs are not affected', title(pg) == 'Active in this tab' and hint(pg) == 'Other tabs are not affected.', f'{title(pg)} / {hint(pg)}')
    pg.screenshot(path=str(OUT / 'popup-en-on.png'))

    # ---- turning it off changes this tab only
    pg.locator(SW).click()
    settled(pg, 'Paused in this tab')
    sent = pg.evaluate('window.__sent.filter((m) => m.type === "polylingo/set-tab-enabled")')
    check('off: the popup sent the tab one set-tab-enabled(false)', sent == [{'type': 'polylingo/set-tab-enabled', 'enabled': False}], str(sent))
    check('off: the switch shows off', checked(pg) == 'false')
    check('off: the shared `enabled` was NOT written', pg.evaluate("window.__sync.data['polylingo.settings'].enabled") is True)
    pg.screenshot(path=str(OUT / 'popup-en-paused.png'))
    pg.locator(SW).click()
    settled(pg, 'Active in this tab')
    check('on again: asked for true, shared setting untouched', pg.evaluate('window.__sent.filter((m) => m.type === "polylingo/set-tab-enabled").length') == 2 and pg.evaluate("window.__sync.data['polylingo.settings'].enabled") is True)

    # ---- a tab where it is already paused
    pg2 = open_popup(ctx, tab_enabled=False)
    settled(pg2, 'Paused in this tab')
    check('paused tab: opens as paused, switch off', checked(pg2) == 'false' and not disabled(pg2))

    # ---- a page without the content script
    pg3 = open_popup(ctx, mode='other')
    settled(pg3, 'Not available in this tab')
    check('other page: the switch is disabled and says why', disabled(pg3) and hint(pg3) == 'Open a YouTube tab to turn PolyLingo on or off there.', f'{title(pg3)} / {hint(pg3)}')
    pg3.locator(SW).click(force=True)
    pg3.wait_for_timeout(200)
    check('other page: the switch is neutral (off), and clicking it does nothing', pg3.evaluate("window.__sync.data['polylingo.settings'].enabled") is True and checked(pg3) == 'false')
    pg3.screenshot(path=str(OUT / 'popup-en-other-page.png'))
    pg4 = open_popup(ctx, mode='none')
    settled(pg4, 'Not available in this tab')
    check('no active tab: same, no error', disabled(pg4))

    # ---- while the state is loading
    pg5 = open_popup(ctx, delay=600)
    check('loading: the switch is disabled until the tab answers', title(pg5) == 'Loading…' and disabled(pg5), title(pg5))
    settled(pg5, 'Active in this tab')
    check('loading: …then it is enabled', not disabled(pg5))

    # ---- Arabic, right-to-left
    ar = open_popup(ctx, lang='ar')
    settled(ar, 'مفعّلة في هذا التبويب')
    check('ar: title and hint are Arabic, the page is right-to-left', hint(ar) == 'لا يتأثر بقية التبويبات.' and ar.evaluate('document.documentElement.dir') == 'rtl', hint(ar))
    ar.screenshot(path=str(OUT / 'popup-ar-on.png'))
    ar.locator(SW).click()
    settled(ar, 'متوقفة في هذا التبويب')
    check('ar: paused text', checked(ar) == 'false')
    ar.screenshot(path=str(OUT / 'popup-ar-paused.png'))
    arn = open_popup(ctx, lang='ar', mode='other')
    settled(arn, 'غير متاحة في هذا التبويب')
    check('ar: other page text', disabled(arn))

    check('no page errors', not ERRORS, str(ERRORS[:3]))
    ctx.close(); browser.close()

failed = [r for r in RESULTS if not r[1]]
print(f'\n{len(RESULTS) - len(failed)}/{len(RESULTS)} checks passed. Screenshots: {OUT}')
sys.exit(1 if failed else 0)
