"""
Focus reading without full screen — real-browser checks (Playwright for Python + Chromium).

Opens a MOCK YouTube watch page in Chromium (all youtube.com requests are served locally, nothing leaves the
machine) and runs the REAL content-script chain from manifest.json in it, with a small in-memory `chrome`
(storage, runtime) in place of the extension APIs. Newer Chromium builds no longer load unpacked extensions
from the command line, and layout, the Fullscreen API and key handling are what this test is about, so the
page itself is real; only the extension plumbing is simulated (the same way tests/content-boot.test.js boots
the chain in jsdom). It checks that Focus reading
  * starts inside the player as it is (no full screen is requested),
  * lays the video out in the right-hand region above the dock, and follows resizes of the player,
  * still works when the page goes full screen (dock button) and keeps working after leaving it,
  * is left with Escape only when it is safe to (not while typing, not in full screen).

Run:   pip install playwright && playwright install chromium
       python3 tests/e2e/focus_e2e.py [--out DIR]

Only the test differs from the shipped files: `attachShadow` is wrapped so shadow roots are `open`, which lets
Playwright reach the controls. The focus code itself is untouched.
"""
import argparse, json, sys, tempfile
from pathlib import Path
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright

ARGS = argparse.ArgumentParser()
ARGS.add_argument('--out', help='folder for screenshots')
ARGS.add_argument('--root', help='folder to test (default: this repository; dist/chrome tests the minified package)')
ARGS = ARGS.parse_args()

SRC = str(Path(ARGS.root).resolve()) if ARGS.root else str(Path(__file__).resolve().parents[2])
WORK = tempfile.mkdtemp(prefix='polylingo-focus-e2e-')
OUT = ARGS.out or (WORK + '/out')
Path(OUT).mkdir(parents=True, exist_ok=True)
VIDEO_ID = 'dQw4w9WgXcQ'
TITLE = 'Deutsch lernen A2: Im Café - YouTube'

CHAIN = [f for f in json.load(open(SRC + '/manifest.json', encoding='utf-8'))['content_scripts'][1]['js']]

SHIM = """
(() => {
  const bus = [];
  const area = (name) => { const data = {};
    const read = (keys) => { if (keys == null) return { ...data }; const out = {}; for (const k of (Array.isArray(keys) ? keys : [keys])) if (k in data) out[k] = data[k]; return out; };
    return { data,
      async get(keys) { return JSON.parse(JSON.stringify(read(keys))); },
      async set(items) { const changes = {}; for (const [k, v] of Object.entries(items)) { changes[k] = { oldValue: data[k], newValue: JSON.parse(JSON.stringify(v)) }; data[k] = changes[k].newValue; } for (const l of bus) l(changes, name); },
      async remove(keys) { const changes = {}; for (const k of (Array.isArray(keys) ? keys : [keys])) if (k in data) { changes[k] = { oldValue: data[k] }; delete data[k]; } for (const l of bus) l(changes, name); } }; };
  const listeners = [];
  const chrome = { storage: { local: area('local'), sync: area('sync'), session: area('session'),
      onChanged: { addListener: (fn) => bus.push(fn), removeListener: (fn) => bus.splice(bus.indexOf(fn), 1) } },
    runtime: { id: 'test-extension', getURL: (p) => 'chrome-extension://test-extension/' + p, lastError: undefined,
      sendMessage: (_m, cb) => cb && cb(undefined), onMessage: { addListener: (fn) => listeners.push(fn), removeListener() {} } },
    permissions: { async contains() { return false; }, async request() { return false; }, async remove() { return true; } },
    tabs: { create: async () => {} } };
  Object.defineProperty(window, 'chrome', { value: chrome, configurable: true });
  window.__chrome = chrome;
  window.__toMain = [];
  document.addEventListener('polylingo:to-main', (e) => window.__toMain.push(JSON.parse(e.detail)));
  const attach = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (init) { return attach.call(this, { ...init, mode: 'open' }); };
  window.speechSynthesis && (window.speechSynthesis.cancel = () => {});
})();
"""

def ev(start, dur, text):
    return {'tStartMs': int(start * 1000), 'dDurationMs': int(dur * 1000), 'segs': [{'utf8': text}]}

CAPTIONS = {
    'de': [ev(0.5, 2.5, 'Guten Tag, was möchten Sie?'), ev(3.2, 2.3, 'Ich hätte gern einen Kaffee, bitte.'),
           ev(5.8, 2.2, 'Gern. Möchten Sie noch ein Wasser?'), ev(8.5, 2.5, 'Ja, bitte.')],
    'ar': [ev(0.5, 2.5, 'يوم سعيد، ماذا ترغب؟'), ev(3.2, 2.3, 'أرغب في تناول القهوة، من فضلك.'),
           ev(5.8, 2.2, 'بكل سرور. هل ترغب في كوب آخر من الماء؟'), ev(8.5, 2.5, 'نعم، من فضلك.')],
    'en': [ev(0.5, 2.5, 'Good day, what would you like?')],
}

MOCK_HTML = """<!doctype html><html lang="en"><head><meta charset="utf-8"><title>%(title)s</title>
<style>html,body{margin:0;background:#0f0f0f;color:#eee;font-family:sans-serif}
#movie_player{position:relative;width:960px;height:540px;margin:24px auto;background:linear-gradient(135deg,#1b2a41,#0b1320)}
#movie_player video{width:100%%;height:100%%;display:block}
#below{height:1500px}</style></head>
<body><div id="movie_player" class="html5-video-player" tabindex="0"><video class="html5-main-video"></video></div><div id="below"></div>
<script>
const track=(code,name)=>({languageCode:code,kind:'standard',name:{simpleText:name},isTranslatable:true,
  baseUrl:'https://www.youtube.com/api/timedtext?v=%(vid)s&lang='+code});
const p=document.getElementById('movie_player');
p.getPlayerResponse=()=>({videoDetails:{videoId:'%(vid)s'},captions:{playerCaptionsTracklistRenderer:{
  captionTracks:[track('de','German'),track('ar','Arabic'),track('en','English')],
  translationLanguages:[{languageCode:'de'},{languageCode:'ar'},{languageCode:'en'}]}}});
</script></body></html>""" % {'title': TITLE, 'vid': VIDEO_ID}

def handle(route, request):
    url = urlparse(request.url)
    if url.path == '/watch':
        route.fulfill(status=200, content_type='text/html; charset=utf-8', body=MOCK_HTML)
    elif url.path == '/api/timedtext':
        query = parse_qs(url.query)
        lang = query.get('tlang', query.get('lang', ['de']))[0]   # a translated track is asked for with &tlang=
        route.fulfill(status=200, content_type='application/json', body=json.dumps({'events': CAPTIONS.get(lang, [])}))
    else:
        route.fulfill(status=204, body='')

RESULTS = []
def check(name, ok, detail=''):
    RESULTS.append((name, bool(ok), detail))
    print(('PASS ' if ok else 'FAIL ') + name + (f'   [{detail}]' if detail and not ok else ''))

def box(page, selector):
    return page.evaluate("""(sel) => { const host = document.getElementById('polylingo-host');
      const e = document.querySelector(sel) || (host && host.shadowRoot && host.shadowRoot.querySelector(sel)); if (!e) return null;
      const r = e.getBoundingClientRect(); return {l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height}; }""", selector)

def is_focus(page):
    return page.evaluate("document.getElementById('movie_player').hasAttribute('data-polylingo-focus')")

def fullscreen_element(page):
    return page.evaluate("document.fullscreenElement ? document.fullscreenElement.id || document.fullscreenElement.tagName : null")

def wait_focus(page, on=True, timeout=5000):
    page.wait_for_function(f"document.getElementById('movie_player').hasAttribute('data-polylingo-focus') === {str(on).lower()}", timeout=timeout)

def settle(page, ms=250):
    page.wait_for_timeout(ms)

def video_inside_region(page, tolerance=6):
    """The video sits in the right-hand region of the player and above the dock."""
    player, video, dock = box(page, '#movie_player'), box(page, '#movie_player video'), box(page, '.dk')
    if not (player and video and dock):
        return False, f'missing {player} {video} {dock}'
    inside = (video['l'] >= player['l'] + player['w'] * 0.25 - tolerance and video['r'] <= player['r'] + tolerance
              and video['t'] >= player['t'] - tolerance and video['b'] <= dock['t'] + tolerance and video['w'] > 100 and video['h'] > 50)
    return inside, f'player={player} video={video} dock={dock}'

def send(page, message):
    page.evaluate("(m) => document.dispatchEvent(new CustomEvent('polylingo:from-main', { detail: JSON.stringify(m) }))", message)

def boot(page):
    """Open the mock page, run the real chain, and hand the content script the two caption tracks."""
    page.goto(f'https://www.youtube.com/watch?v={VIDEO_ID}')
    page.evaluate("""async () => { await chrome.storage.sync.set({ 'polylingo.settings': { version: 1, primaryLanguage: 'de', secondaryLanguage: 'ar', uiLanguage: 'ar' } }); }""")
    for f in CHAIN:
        page.add_script_tag(content=open(SRC + '/' + f, encoding='utf-8').read() + f'\n//# sourceURL={f}')
    page.wait_for_function("window.__toMain.some((m) => m.type === 'request-tracklist')", timeout=10000)
    url = lambda lang, extra='': f'https://www.youtube.com/api/timedtext?v={VIDEO_ID}&lang={lang}{extra}'
    body = lambda lang: json.dumps({'events': CAPTIONS[lang]})
    send(page, {'type': 'tracklist', 'data': {'videoId': VIDEO_ID, 'tracks': [{'languageCode': 'de', 'kind': 'manual', 'name': 'German', 'baseUrl': url('de'), 'isTranslatable': True}], 'translationLanguages': ['ar']}})
    send(page, {'type': 'capture', 'data': {'videoId': VIDEO_ID, 'lang': 'de', 'tlang': None, 'kind': 'manual', 'url': url('de'), 'body': body('de')}})
    send(page, {'type': 'capture', 'data': {'videoId': VIDEO_ID, 'lang': 'de', 'tlang': 'ar', 'kind': 'manual', 'url': url('de', '&tlang=ar'), 'body': body('ar')}})
    page.wait_for_function("document.getElementById('polylingo-host') !== null", timeout=10000)
    page.wait_for_timeout(600)

errors = []
with sync_playwright() as p:
    browser = p.chromium.launch(headless=False, args=['--headless=new', '--no-sandbox'])
    ctx = browser.new_context(viewport={'width': 1280, 'height': 900})
    ctx.add_init_script(SHIM)
    ctx.route('https://www.youtube.com/**', handle)
    page = ctx.new_page()
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
    boot(page)
    settle(page, 400)

    # ---------------------------------------------------------------- S1: starts in the normal page
    page.locator('#movie_player').click(position={'x': 10, 'y': 10})
    page.keyboard.press('Control+Shift+F')
    wait_focus(page, True)
    settle(page)
    check('S1 Focus reading starts with Ctrl+Shift+F', is_focus(page))
    panel_text = page.evaluate("(document.getElementById('polylingo-host').shadowRoot.querySelector('.rp-list, .rp, [class*=rp]') || {}).textContent || ''")
    check('S1 the panel holds both languages (German and Arabic)', 'Guten Tag, was möchten Sie?' in panel_text and 'يوم سعيد، ماذا ترغب؟' in panel_text, panel_text[:160])
    check('S1 it did NOT request full screen', fullscreen_element(page) is None, str(fullscreen_element(page)))
    ok, detail = video_inside_region(page)
    check('S1 the video sits in the right-hand region above the dock (player 960x540)', ok, detail)
    player, dock = box(page, '#movie_player'), box(page, '.dk')
    check('S1 the dock is fully inside the player', dock and player and dock['l'] >= player['l'] - 1 and dock['r'] <= player['r'] + 1 and dock['b'] <= player['b'] + 1 and dock['h'] > 80, f'{player} {dock}')
    fs_button = page.locator('.dk-tool[data-tool=fullscreen]')
    check('S1 the dock has a full-screen button, not pressed', fs_button.count() == 1 and fs_button.get_attribute('aria-pressed') == 'false')
    check('S1 its label is Arabic (UI language)', fs_button.get_attribute('title') == 'ملء الشاشة', str(fs_button.get_attribute('title')))
    page.screenshot(path=OUT + '/focus-in-page.png')

    # ---------------------------------------------------------------- S2: the player is resized (theatre mode and back)
    page.evaluate("const p = document.getElementById('movie_player'); p.style.width = '1200px'; p.style.height = '675px'")
    settle(page, 500)
    ok, detail = video_inside_region(page)
    check('S2 wider player (1200x675): the layout follows', ok, detail)
    big = box(page, '#movie_player video')
    page.evaluate("const p = document.getElementById('movie_player'); p.style.width = '720px'; p.style.height = '405px'")
    settle(page, 500)
    ok, detail = video_inside_region(page)
    small = box(page, '#movie_player video')
    check('S2 small player (720x405): the layout follows and the video shrinks', ok and small['w'] < big['w'], detail)
    page.evaluate("const p = document.getElementById('movie_player'); p.style.width = '960px'; p.style.height = '540px'")
    settle(page, 400)

    # ---------------------------------------------------------------- S3: full screen from the dock, and back
    before = box(page, '#movie_player video')
    fs_button.click()
    try:
        page.wait_for_function("document.fullscreenElement !== null", timeout=4000)
        entered = True
    except Exception:
        entered = False
    settle(page, 600)
    check('S3 the dock button enters full screen', entered and is_focus(page), str(fullscreen_element(page)))
    if entered:
        check('S3 the button is now pressed and says "exit"', fs_button.get_attribute('aria-pressed') == 'true' and fs_button.get_attribute('title') == 'الخروج من ملء الشاشة', str(fs_button.get_attribute('title')))
        ok, detail = video_inside_region(page)
        full = box(page, '#movie_player video')
        check('S3 in full screen the layout is refitted and the video is larger', ok and full['w'] > before['w'], detail)
        page.screenshot(path=OUT + '/focus-fullscreen.png')
        page.evaluate('document.exitFullscreen()')
        page.wait_for_function('document.fullscreenElement === null', timeout=4000)
        settle(page, 600)
        check('S3 leaving full screen does NOT end Focus reading', is_focus(page))
        ok, detail = video_inside_region(page)
        check('S3 …and the layout is back in the player', ok, detail)
        check('S3 …and the button is released', fs_button.get_attribute('aria-pressed') == 'false')

    # ---------------------------------------------------------------- S4: Escape
    page.locator('.dk-input').focus()
    page.keyboard.press('Escape')
    settle(page, 200)
    check('S4 Escape while typing in the search box does not end Focus reading', is_focus(page))
    # The shipped shadow root is closed, so a real Escape typed in the search box reaches the page as an event
    # from the host element; the focus code must still see that the dock is being typed in.
    page.evaluate("document.getElementById('polylingo-host').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true }))")
    settle(page, 200)
    check('S4 …also when the event comes from the (closed) shadow host', is_focus(page))
    page.evaluate("document.activeElement && document.activeElement.blur && document.activeElement.blur()")
    page.locator('#movie_player').click(position={'x': 10, 'y': 10})
    page.keyboard.press('Escape')
    wait_focus(page, False)
    check('S4 Escape in the normal page ends Focus reading', not is_focus(page))
    check('S4 …without leaving anything behind on the player', page.evaluate("""(() => { const p = document.getElementById('movie_player');
        return !p.style.getPropertyValue('--pl-split') && !p.style.getPropertyValue('--pl-vk'); })()"""))

    # ---------------------------------------------------------------- S5: toggling twice, and the settings popover
    page.keyboard.press('Control+Shift+F'); wait_focus(page, True); settle(page)
    page.locator('.dk-tool[data-tool=settings]').click()
    settle(page, 200)
    page.keyboard.press('Escape')
    settle(page, 200)
    check('S5 Escape closes the dock popover first and keeps Focus reading', is_focus(page) and not page.evaluate("!!document.querySelector('.dk-pop[data-open]')"))
    page.keyboard.press('Control+Shift+F'); wait_focus(page, False)
    check('S5 Ctrl+Shift+F toggles it off again', not is_focus(page))

    # ---------------------------------------------------------------- S6: scrolled player is brought into view
    page.keyboard.press('Control+Shift+F'); wait_focus(page, False if False else True)
    page.keyboard.press('Control+Shift+F'); wait_focus(page, False)
    page.evaluate('window.scrollTo(0, 400)')
    settle(page, 200)
    page.keyboard.press('Control+Shift+F'); wait_focus(page, True); settle(page, 400)
    player = box(page, '#movie_player')
    check('S6 a player scrolled partly out of view is brought back into view', player['t'] >= -1 and player['b'] <= 900 + 1, str(player))
    page.keyboard.press('Control+Shift+F'); wait_focus(page, False)

    real_errors = [e for e in errors if 'favicon' not in e and 'net::ERR' not in e]
    check('no console errors or page errors', not real_errors, str(real_errors[:3]))
    ctx.close()
    browser.close()

failed = [r for r in RESULTS if not r[1]]
print(f'\n{len(RESULTS) - len(failed)}/{len(RESULTS)} checks passed. Screenshots: {OUT}')
sys.exit(1 if failed else 0)
