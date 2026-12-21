"""
Per-tab on/off (0.1.3) — real-browser checks with TWO tabs (Playwright for Python + Chromium).

Opens two MOCK YouTube watch pages in one Chromium context (all youtube.com requests are served locally) and
runs the REAL content-script chain from manifest.json in each, the way tests/e2e/focus_e2e.py does. The
extension plumbing is simulated:
  * chrome.storage.sync is SHARED between the two tabs (localStorage + the `storage` event, so a change made
    in one tab reaches the other like chrome.storage.onChanged does) — this is what made the old switch global;
  * the service worker's per-tab store is a few lines of shim (tests/export-service-worker.test.js runs the
    real worker); the popup is simulated by sending the content script the message the popup sends.

It checks the reported problem: pausing PolyLingo in the second tab must not pause it in the first, the state
must survive a reload of that tab, and the shared "enable" default (Settings) must still reach every tab.

Run:   pip install playwright && playwright install chromium
       python3 tests/e2e/tab_scope_e2e.py [--root DIR]
"""
import argparse, json, sys
from pathlib import Path
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright

ARGS = argparse.ArgumentParser()
ARGS.add_argument('--root', help='folder to test (default: this repository; dist/chrome tests the minified package)')
ARGS = ARGS.parse_args()

SRC = str(Path(ARGS.root).resolve()) if ARGS.root else str(Path(__file__).resolve().parents[2])
VIDEO_ID = 'dQw4w9WgXcQ'
SETTINGS = 'polylingo.settings'
CHAIN = json.load(open(SRC + '/manifest.json', encoding='utf-8'))['content_scripts'][1]['js']

SHIM = """
(() => {
  const clone = (v) => JSON.parse(JSON.stringify(v));
  const bus = [];
  const emit = (changes, area) => { if (Object.keys(changes).length) for (const l of [...bus]) l(changes, area); };
  const memory = (name) => { const data = {};
    return { data,
      async get(keys) { if (keys == null) return clone(data); const out = {}; for (const k of (Array.isArray(keys) ? keys : [keys])) if (k in data) out[k] = clone(data[k]); return out; },
      async set(items) { const changes = {}; for (const [k, v] of Object.entries(items)) { changes[k] = { oldValue: data[k], newValue: clone(v) }; data[k] = changes[k].newValue; } emit(changes, name); },
      async remove(keys) { const changes = {}; for (const k of (Array.isArray(keys) ? keys : [keys])) if (k in data) { changes[k] = { oldValue: data[k] }; delete data[k]; } emit(changes, name); } }; };
  // chrome.storage.sync: one copy for every tab of the browser
  const read = () => JSON.parse(localStorage.getItem('pl-sync') || '{}');
  const sync = {
    async get(keys) { const data = read(); if (keys == null) return data; const out = {}; for (const k of (Array.isArray(keys) ? keys : [keys])) if (k in data) out[k] = data[k]; return out; },
    async set(items) { const data = read(); const changes = {}; for (const [k, v] of Object.entries(items)) { changes[k] = { oldValue: data[k], newValue: clone(v) }; data[k] = changes[k].newValue; } localStorage.setItem('pl-sync', JSON.stringify(data)); emit(changes, 'sync'); },
    async remove() {},
  };
  window.addEventListener('storage', (e) => {
    if (e.key !== 'pl-sync') return;
    const before = JSON.parse(e.oldValue || '{}'), after = JSON.parse(e.newValue || '{}'), changes = {};
    for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) changes[k] = { oldValue: before[k], newValue: after[k] };
    emit(changes, 'sync');
  });
  // the service worker's per-tab store (the real worker is tested in tests/export-service-worker.test.js)
  const slot = () => 'pl-worker-tab-' + window.__TAB_ID;   // read late: the page's own init script may run after this one
  const worker = (message) => {
    if (message && message.type === 'polylingo/tab-get') { const v = JSON.parse(localStorage.getItem(slot()) || 'null'); return { ok: true, enabled: typeof v === 'boolean' ? v : null }; }
    if (message && message.type === 'polylingo/tab-set') { if (message.enabled === null) localStorage.removeItem(slot()); else localStorage.setItem(slot(), JSON.stringify(message.enabled)); return { ok: true }; }
    return undefined;
  };
  const listeners = [];
  const chrome = { storage: { local: memory('local'), sync, session: memory('session'),
      onChanged: { addListener: (fn) => bus.push(fn), removeListener: (fn) => bus.splice(bus.indexOf(fn), 1) } },
    runtime: { id: 'test-extension', getURL: (p) => 'chrome-extension://test-extension/' + p, lastError: undefined,
      sendMessage: (m, cb) => { const r = worker(m); if (cb) Promise.resolve().then(() => cb(r)); },
      onMessage: { addListener: (fn) => listeners.push(fn), removeListener: (fn) => listeners.splice(listeners.indexOf(fn), 1) } },
    permissions: { async contains() { return false; }, async request() { return false; }, async remove() { return true; } },
    tabs: { create: async () => {} } };
  Object.defineProperty(window, 'chrome', { value: chrome, configurable: true });
  window.__listeners = listeners;
  window.__toMain = [];
  document.addEventListener('polylingo:to-main', (e) => window.__toMain.push(JSON.parse(e.detail)));
  window.speechSynthesis && (window.speechSynthesis.cancel = () => {});
})();
"""

def ev(start, dur, text):
    return {'tStartMs': int(start * 1000), 'dDurationMs': int(dur * 1000), 'segs': [{'utf8': text}]}

CAPTIONS = {
    'de': [ev(0.5, 2.5, 'Guten Tag, was möchten Sie?'), ev(3.2, 2.3, 'Ich hätte gern einen Kaffee, bitte.')],
    'ar': [ev(0.5, 2.5, 'يوم سعيد، ماذا ترغب؟'), ev(3.2, 2.3, 'أرغب في تناول القهوة، من فضلك.')],
}

MOCK_HTML = """<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Deutsch lernen - YouTube</title>
<style>html,body{margin:0;background:#0f0f0f}#movie_player{position:relative;width:960px;height:540px;margin:24px auto}
#movie_player video{width:100%%;height:100%%;display:block}</style></head>
<body><div id="movie_player" class="html5-video-player" tabindex="0"><video class="html5-main-video"></video></div>
<script>
const track=(code,name)=>({languageCode:code,kind:'standard',name:{simpleText:name},isTranslatable:true,baseUrl:'https://www.youtube.com/api/timedtext?v=%(vid)s&lang='+code});
document.getElementById('movie_player').getPlayerResponse=()=>({videoDetails:{videoId:'%(vid)s'},captions:{playerCaptionsTracklistRenderer:{
  captionTracks:[track('de','German'),track('ar','Arabic')],translationLanguages:[{languageCode:'de'},{languageCode:'ar'}]}}});
</script></body></html>""" % {'vid': VIDEO_ID}

def handle(route, request):
    url = urlparse(request.url)
    if url.path == '/watch':
        route.fulfill(status=200, content_type='text/html; charset=utf-8', body=MOCK_HTML)
    elif url.path == '/api/timedtext':
        query = parse_qs(url.query)
        lang = query.get('tlang', query.get('lang', ['de']))[0]
        route.fulfill(status=200, content_type='application/json', body=json.dumps({'events': CAPTIONS.get(lang, [])}))
    else:
        route.fulfill(status=204, body='')

RESULTS = []
def check(name, ok, detail=''):
    RESULTS.append((name, bool(ok), detail))
    print(('PASS ' if ok else 'FAIL ') + name + (f'   [{detail}]' if detail and not ok else ''))

def send(page, message):
    page.evaluate("(m) => document.dispatchEvent(new CustomEvent('polylingo:from-main', { detail: JSON.stringify(m) }))", message)

def feed_tracks(page):
    """What the YouTube page script reports: the track list and the two caption bodies."""
    url = lambda lang, extra='': f'https://www.youtube.com/api/timedtext?v={VIDEO_ID}&lang={lang}{extra}'
    body = lambda lang: json.dumps({'events': CAPTIONS[lang]})
    send(page, {'type': 'tracklist', 'data': {'videoId': VIDEO_ID, 'tracks': [{'languageCode': 'de', 'kind': 'manual', 'name': 'German', 'baseUrl': url('de'), 'isTranslatable': True}], 'translationLanguages': ['ar']}})
    send(page, {'type': 'capture', 'data': {'videoId': VIDEO_ID, 'lang': 'de', 'tlang': None, 'kind': 'manual', 'url': url('de'), 'body': body('de')}})
    send(page, {'type': 'capture', 'data': {'videoId': VIDEO_ID, 'lang': 'de', 'tlang': 'ar', 'kind': 'manual', 'url': url('de', '&tlang=ar'), 'body': body('ar')}})

def open_tab(ctx, tab_id, errors):
    page = ctx.new_page()
    page.add_init_script(f'window.__TAB_ID = {tab_id};')
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
    return page

def load(page):
    """Open (or reload) the watch page and run the real chain. Returns once the content script is up."""
    page.goto(f'https://www.youtube.com/watch?v={VIDEO_ID}')
    for f in CHAIN:
        page.add_script_tag(content=open(SRC + '/' + f, encoding='utf-8').read() + f'\n//# sourceURL={f}')
    page.wait_for_function("window.__toMain.some((m) => m.type === 'request-tracklist')", timeout=10000)
    feed_tracks(page)
    page.wait_for_timeout(700)

def shows_subtitles(page):
    return page.evaluate("document.getElementById('polylingo-host') !== null")

def wait_shows(page, on, timeout=5000):
    try:
        page.wait_for_function(f"(document.getElementById('polylingo-host') !== null) === {str(on).lower()}", timeout=timeout)
        return True
    except Exception:
        return False

def popup(page, message):
    """What the toolbar popup does: send the tab's content script a runtime message and read the answer."""
    return page.evaluate("""(m) => new Promise((resolve) => {
        const sender = { id: 'test-extension' };
        let answered = false;
        for (const l of window.__listeners) l(m, sender, (r) => { answered = true; resolve(r); });
        setTimeout(() => { if (!answered) resolve(null); }, 800); })""", message)

def status(page):
    return popup(page, {'type': 'polylingo/get-status'})

def shared(page):
    return page.evaluate("JSON.parse(localStorage.getItem('pl-sync') || '{}')['polylingo.settings']")

def worker_slot(page, tab_id):
    return page.evaluate("(id) => JSON.parse(localStorage.getItem('pl-worker-tab-' + id) || 'null')", tab_id)

def set_shared(page, **patch):
    page.evaluate("async (p) => { const cur = (await chrome.storage.sync.get('polylingo.settings'))['polylingo.settings']; await chrome.storage.sync.set({ 'polylingo.settings': { ...cur, ...p } }); }", patch)

errors = []
with sync_playwright() as p:
    browser = p.chromium.launch(headless=False, args=['--headless=new', '--no-sandbox'])
    ctx = browser.new_context(viewport={'width': 1280, 'height': 900})
    ctx.add_init_script(SHIM)
    ctx.route('https://www.youtube.com/**', handle)
    a = open_tab(ctx, 1, errors)
    b = open_tab(ctx, 2, errors)

    a.goto(f'https://www.youtube.com/watch?v={VIDEO_ID}')
    a.evaluate("localStorage.clear()")
    a.evaluate("async () => { await chrome.storage.sync.set({ 'polylingo.settings': { version: 1, enabled: true, primaryLanguage: 'de', secondaryLanguage: 'ar', uiLanguage: 'en' } }); }")
    load(a)
    load(b)

    # -------------------------------------------------------------- S1: the starting point
    check('harness: the two tabs have different ids', a.evaluate('window.__TAB_ID') == 1 and b.evaluate('window.__TAB_ID') == 2)
    check('S1 both tabs show the subtitles (shared default: on)', wait_shows(a, True) and wait_shows(b, True))
    check('S1 each tab reports "on" to the popup', status(a)['enabled'] is True and status(b)['enabled'] is True)

    # -------------------------------------------------------------- S2: the reported problem
    reply = popup(b, {'type': 'polylingo/set-tab-enabled', 'enabled': False})
    check('S2 the popup\'s message is accepted by the content script', reply and reply.get('ok') is True and reply.get('enabled') is False, str(reply))
    check('S2 tab 2: the subtitles are gone', wait_shows(b, False))
    check('S2 tab 1: the subtitles are still there', shows_subtitles(a) and status(a)['enabled'] is True)
    check('S2 the shared setting still says "on" (nothing was written to chrome.storage.sync)', shared(a)['enabled'] is True and shared(b)['enabled'] is True, str(shared(a)))
    check('S2 only tab 2 has an override stored; tab 1 has none', worker_slot(a, 2) is False and worker_slot(a, 1) is None)
    check('S2 the popup would show "off" for tab 2 and "on" for tab 1', status(b)['enabled'] is False and status(a)['enabled'] is True)

    # -------------------------------------------------------------- S3: changes elsewhere do not wake tab 2
    set_shared(a, secondaryLanguage='en')
    b.wait_for_timeout(500)
    check('S3 a language change made in tab 1 does not switch tab 2 back on', not shows_subtitles(b) and status(b)['enabled'] is False)
    check('S3 …and tab 2 keeps its override', worker_slot(a, 2) is False)
    set_shared(a, secondaryLanguage='ar')

    # -------------------------------------------------------------- S4: reload
    load(b)
    b.wait_for_timeout(400)
    check('S4 after reloading tab 2 it is still off', not shows_subtitles(b) and status(b)['enabled'] is False)
    check('S4 tab 1 is still on', shows_subtitles(a))

    # -------------------------------------------------------------- S5: back on in tab 2
    reply = popup(b, {'type': 'polylingo/set-tab-enabled', 'enabled': True})
    check('S5 turning tab 2 on again is accepted', reply and reply.get('enabled') is True, str(reply))
    if not wait_shows(b, True, 2500):
        feed_tracks(b)   # a real page would answer the content script's request for the track list
    check('S5 tab 2 shows the subtitles again', wait_shows(b, True))
    check('S5 asking for the default state leaves no override behind', worker_slot(a, 2) is None, str(worker_slot(a, 2)))

    # -------------------------------------------------------------- S6: the shared default is still for everyone
    reply = popup(b, {'type': 'polylingo/set-tab-enabled', 'enabled': False})
    wait_shows(b, False)
    set_shared(a, enabled=False)
    check('S6 turning the shared default off (Settings) turns tab 1 off', wait_shows(a, False))
    check('S6 …and clears tab 2\'s override: it is off because of the default, not the override', worker_slot(a, 2) is None and status(b)['enabled'] is False, str(worker_slot(a, 2)))
    popup(b, {'type': 'polylingo/set-tab-enabled', 'enabled': True})
    if not wait_shows(b, True, 2500):
        feed_tracks(b)
    check('S6 with the default off, one tab can still be turned on by itself', wait_shows(b, True) and not shows_subtitles(a) and worker_slot(a, 2) is True)
    set_shared(a, enabled=True)
    check('S6 turning the default on again brings tab 1 back and clears tab 2\'s override', wait_shows(a, True) and worker_slot(a, 2) is None and shows_subtitles(b))

    # -------------------------------------------------------------- S7: bad input
    check('S7 a message with a non-boolean value is ignored', popup(a, {'type': 'polylingo/set-tab-enabled', 'enabled': 'no'}) is None and shows_subtitles(a))

    real_errors = [e for e in errors if 'favicon' not in e and 'net::ERR' not in e]
    check('no console errors or page errors', not real_errors, str(real_errors[:3]))
    ctx.close()
    browser.close()

failed = [r for r in RESULTS if not r[1]]
print(f'\n{len(RESULTS) - len(failed)}/{len(RESULTS)} checks passed.')
sys.exit(1 if failed else 0)
