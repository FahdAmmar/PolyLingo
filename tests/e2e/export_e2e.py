"""
Export feature — real-browser checks (Playwright for Python + Chromium).

Loads this extension into Chromium, opens a MOCK YouTube watch page (all youtube.com requests are
served locally, nothing leaves the machine), then exercises the export panel, the HTML download, the
PDF preview and a real print-to-PDF through the DevTools protocol.

Run:   pip install playwright && playwright install chromium     (poppler-utils provides pdftotext/pdffonts/pdftoppm)
       python3 tests/e2e/export_e2e.py [--out DIR]

Screenshots and the generated PDFs are written to DIR (default: a temporary folder, printed at the end).
Only the test copy of the extension differs from the shipped files: its shadow root is switched from
`closed` to `open` so Playwright can reach the toolbar. The export code itself is untouched.
"""
import argparse, base64, json, re, shutil, subprocess, sys, tempfile
from pathlib import Path
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright

ARGS = argparse.ArgumentParser()
ARGS.add_argument('--out', help='folder for screenshots and PDFs')
ARGS = ARGS.parse_args()

SRC = str(Path(__file__).resolve().parents[2])
WORK = tempfile.mkdtemp(prefix='polylingo-e2e-')
EXT = WORK + '/ext'
OUT = ARGS.out or (WORK + '/out')
Path(OUT).mkdir(parents=True, exist_ok=True)

VIDEO_ID = 'dQw4w9WgXcQ'
TITLE = 'Deutsch lernen: Im Café bestellen - YouTube'

def prepare_extension():
    shutil.rmtree(EXT, ignore_errors=True)
    shutil.copytree(SRC, EXT, ignore=shutil.ignore_patterns('tests', 'docs'))
    path = EXT + '/content.js'
    text = open(path, encoding='utf-8').read()
    assert text.count('mode: `closed`') == 1
    open(path, 'w', encoding='utf-8').write(text.replace('mode: `closed`', 'mode: `open`'))

def ev(start, dur, text):
    return {'tStartMs': int(start * 1000), 'dDurationMs': int(dur * 1000), 'segs': [{'utf8': text}]}

CAPTIONS = {
    'en': [
        ev(0.5, 2.5, 'Good morning! What would you like to order?'),
        ev(3.2, 2.3, "I'd like a coffee, please."),
        ev(5.8, 2.2, 'Anything to eat? We have <b>fresh</b> cake & cookies.'),
        ev(8.5, 2.5, 'Yes, a piece of apple cake.'),
        ev(11.5, 2.0, "That's 6 euros 50."),
    ],
    'de': [
        ev(0.6, 2.4, 'Guten Morgen! Was möchten Sie bestellen?'),
        ev(3.3, 2.1, 'Ich hätte gern einen Kaffee, bitte.'),
        ev(5.9, 2.2, 'Etwas zu essen? Wir haben frischen Kuchen & Kekse.'),
        ev(8.6, 2.3, 'Ja, ein Stück Apfelkuchen.'),
        ev(11.6, 1.8, 'Das macht 6,50 Euro.'),
        ev(15.0, 2.0, 'Vielen Dank, auf Wiedersehen!'),
    ],
    'ar': [
        ev(0.6, 2.4, 'صباح الخير! ماذا تريد أن تطلب؟'),
        ev(3.3, 2.1, 'أريد قهوة من فضلك.'),
        ev(5.9, 2.2, 'هل تريد شيئاً لتأكله؟ لدينا كعك طازج وبسكويت.'),
        ev(8.6, 2.3, 'نعم، قطعة من كعكة التفاح.'),
        ev(11.6, 1.8, 'الحساب ستة يورو ونصف.'),
        ev(15.0, 2.0, 'شكراً جزيلاً، إلى اللقاء!'),
    ],
}

MOCK_HTML = """<!doctype html><html lang="en"><head><meta charset="utf-8"><title>%(title)s</title>
<style>html,body{margin:0;background:#0f0f0f;color:#eee;font-family:sans-serif}
#movie_player{position:relative;width:960px;height:540px;margin:24px auto;background:linear-gradient(135deg,#1b2a41,#0b1320)}
#movie_player video{width:100%%;height:100%%;display:block}</style></head>
<body><div id="movie_player" class="html5-video-player" tabindex="0"><video class="html5-main-video"></video></div>
<script>
const track=(code,name)=>({languageCode:code,kind:'standard',name:{simpleText:name},isTranslatable:true,
  baseUrl:'https://www.youtube.com/api/timedtext?v=%(vid)s&lang='+code});
const p=document.getElementById('movie_player');
p.getPlayerResponse=()=>({videoDetails:{videoId:'%(vid)s'},captions:{playerCaptionsTracklistRenderer:{
  captionTracks:[track('en','English'),track('de','German'),track('ar','Arabic')],
  translationLanguages:[{languageCode:'en'},{languageCode:'de'},{languageCode:'ar'}]}}});
window.__keys=[]; p.addEventListener('keydown',e=>window.__keys.push(e.key));
</script></body></html>""" % {'title': TITLE, 'vid': VIDEO_ID}

def handle(route, request):
    url = urlparse(request.url)
    if url.path == '/watch':
        route.fulfill(status=200, content_type='text/html; charset=utf-8', body=MOCK_HTML)
    elif url.path == '/api/timedtext':
        lang = parse_qs(url.query).get('lang', ['en'])[0]
        route.fulfill(status=200, content_type='application/json', body=json.dumps({'events': CAPTIONS.get(lang, [])}))
    else:
        route.fulfill(status=204, body='')

def launch(p, profile):
    shutil.rmtree(profile, ignore_errors=True)
    context = p.chromium.launch_persistent_context(
        profile, headless=False, accept_downloads=True, viewport={'width': 1280, 'height': 900},
        args=['--headless=new', f'--disable-extensions-except={EXT}', f'--load-extension={EXT}', '--no-sandbox'])
    # print() would block on a dialog in a headless run: count calls instead (the real PDF is made via CDP).
    context.add_init_script('window.print = () => { window.__printCalls = (window.__printCalls || 0) + 1; }')
    context.route('https://www.youtube.com/**', handle)
    return context

def service_worker(context):
    return context.service_workers[0] if context.service_workers else context.wait_for_event('serviceworker', timeout=15000)

def set_settings(sw, **patch):
    sw.evaluate("""async (patch) => {
      const key = 'polylingo.settings';
      const current = (await chrome.storage.sync.get(key))[key];
      await chrome.storage.sync.set({ [key]: { ...current, ...patch } });
    }""", patch)

def print_pdf(context, page, path):
    cdp = context.new_cdp_session(page)
    result = cdp.send('Page.printToPDF', {'printBackground': True, 'preferCSSPageSize': True})
    open(path, 'wb').write(base64.b64decode(result['data']))

RESULTS = []
def check(name, ok, detail=''):
    RESULTS.append((name, bool(ok), detail))
    print(('PASS ' if ok else 'FAIL ') + name + (f'   [{detail}]' if detail and not ok else ''))


def open_menu(page):
    """0.9: the export panel lives in the PolyLingo menu (player-bar button, or the fallback button)."""
    page.hover('#movie_player')
    if not page.locator('.pm').is_visible():
        page.locator('[data-pl="menu-toggle"]').first.click()
    page.wait_for_selector('.pm:not([hidden])')

def wait_ready(page):
    page.goto(f'https://www.youtube.com/watch?v={VIDEO_ID}')
    page.hover('#movie_player')
    page.wait_for_selector('[data-pl="menu-toggle"]', timeout=20000)
    open_menu(page)
    page.wait_for_selector('.ex-btn:not([disabled])', timeout=20000)

def open_panel(page):
    open_menu(page)
    if not page.locator('.ex-pop').is_visible():
        page.locator('.ex-btn').click()
    page.wait_for_selector('.ex-pop:not([hidden])')

def download(page, action, path):
    with page.expect_download() as info:
        page.locator(f'button[data-action={action}]').click()
    dl = info.value
    dl.save_as(path)
    return dl.suggested_filename, open(path, encoding='utf-8').read()

def download_srt(page, path):
    """The SRT button: returns the suggested name, the raw bytes and the lines (BOM removed, CRLF split)."""
    with page.expect_download() as info:
        page.locator('button[data-action=srt]').click()
    dl = info.value
    dl.save_as(path)
    raw = open(path, 'rb').read()
    return dl.suggested_filename, raw, raw.decode('utf-8-sig').split('\r\n')

def pick(page, mode):
    page.locator(f'.ex-opt input[value={mode}]').check()

prepare_extension()
errors = []
with sync_playwright() as p:
    ctx = launch(p, WORK + '/profile')
    sw = service_worker(ctx)
    page = ctx.new_page()
    page.on('console', lambda m: errors.append(m.text) if m.type == 'error' else None)
    page.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))

    # ------------------------------------------------------------ S1: English UI, en + de
    wait_ready(page)
    open_panel(page)
    labels = page.locator('.ex-opt span').all_inner_texts()
    check('S1 panel labels (en)', labels == ['Both languages', 'English only', 'German only', 'Include timestamps'], str(labels))
    check('S1 default selection is both, timestamps on',
          page.locator('.ex-opt input[value=both]').is_checked() and page.locator('.ex-opt input[type=checkbox]').is_checked())
    check('S1 aria: toggle is a popup button, expanded', page.locator('.ex-btn').get_attribute('aria-expanded') == 'true')
    check('S1 the SRT button sits in the same row of actions as HTML and PDF',
          page.locator('.ex-actions').count() == 1
          and page.locator('.ex-actions button').all_inner_texts() == ['Download HTML', 'Save as PDF', 'Download SRT'])
    html_box, pdf_box, srt_box = [page.locator(f'.ex-actions button[data-action={a}]').bounding_box() for a in ('html', 'pdf', 'srt')]
    check('S1 HTML and PDF share a row; SRT has a full-width row of its own right under them',
          abs(html_box['y'] - pdf_box['y']) < 2 and srt_box['y'] > html_box['y'] + html_box['height'] - 2
          and abs(srt_box['width'] - (pdf_box['x'] + pdf_box['width'] - html_box['x'])) < 4, f'{html_box} {pdf_box} {srt_box}')
    srt_box, menu_box = page.locator('button[data-action=srt]').bounding_box(), page.locator('.pm').bounding_box()
    check('S1 opening the panel scrolls it into view: the SRT button is inside the menu without scrolling by hand',
          srt_box['y'] >= menu_box['y'] and srt_box['y'] + srt_box['height'] <= menu_box['y'] + menu_box['height'], f'{srt_box} {menu_box}')
    page.screenshot(path=OUT + '/panel-en.png', clip={'x': 640, 'y': 20, 'width': 480, 'height': 600})

    # keyboard isolation: arrows inside the panel must not reach the player's own key handler
    page.evaluate('window.__keys = []')
    page.locator('.ex-opt input[value=both]').focus()
    page.keyboard.press('ArrowDown'); page.keyboard.press('ArrowDown'); page.keyboard.press('ArrowUp')
    check('S1 keys typed in the panel do not leak to the player', page.evaluate('window.__keys') == [], str(page.evaluate('window.__keys')))
    pick(page, 'both')

    # Escape closes and returns focus to the button
    page.keyboard.press('Escape')
    check('S1 Escape closes the panel', not page.locator('.ex-pop').is_visible())
    open_panel(page)
    # click outside closes
    page.mouse.click(40, 700)
    check('S1 clicking outside closes the panel', not page.locator('.ex-pop').is_visible())
    open_panel(page)

    # --- HTML, both languages
    name, html = download(page, 'html', OUT + '/both.html')
    check('S1 file name (both)', name == 'Deutsch lernen Im Café bestellen - en-de.html', name)
    check('S1 six rows (5 scenes + a German-only line)', html.count('<li class="line" data-flow=') == 6, str(html.count('<li class="line" data-flow=')))
    check('S1 title cleaned', '<h1>Deutsch lernen: Im Café bestellen</h1>' in html)
    check('S1 both languages present', 'Guten Morgen! Was möchten Sie bestellen?' in html and 'Good morning! What would you like to order?' in html)
    check('S1 markup in subtitles is escaped', '&lt;b&gt;fresh&lt;/b&gt; cake &amp; cookies' in html and '<b>fresh' not in html)
    check('S1 German-only line kept as a solo row, with no placeholder for the missing English line', 'Vielen Dank, auf Wiedersehen!' in html and 'data-flow="solo"' in html and 'class="c c1 empty"' not in html)
    check('S1 timestamp links to the moment', f'watch?v={VIDEO_ID}&amp;t=15s' in html)
    check('S1 panel closes after a successful export', not page.locator('.ex-pop').is_visible())
    page.wait_for_selector('.toast[data-show]', state='attached', timeout=2000)
    check('S1 toast confirms the download', 'saved as HTML' in page.locator('.toast').inner_text())

    # --- single languages + no timestamps
    open_panel(page); pick(page, 'primary')
    name, html = download(page, 'html', OUT + '/primary.html')
    check('S1 primary only: english only', name.endswith('- en.html') and 'Good morning' in html and 'Guten Morgen' not in html and 'colhead' not in html, name)
    open_panel(page); pick(page, 'secondary')
    name, html = download(page, 'html', OUT + '/secondary.html')
    check('S1 secondary only: german only, 6 lines', name.endswith('- de.html') and 'Guten Morgen' in html and 'Good morning' not in html and html.count('<li class="line" data-flow=') == 6, name)
    open_panel(page); pick(page, 'both'); page.locator('.ex-opt input[type=checkbox]').uncheck()
    name, html = download(page, 'html', OUT + '/notimes.html')
    check('S1 timestamps off: no time cells', 'class="t"' not in html and 'data-times="off"' in html)
    # the choice is remembered while the video page lives
    open_panel(page)
    check('S1 timestamp choice is kept in the session', not page.locator('.ex-opt input[type=checkbox]').is_checked())
    page.locator('.ex-opt input[type=checkbox]').check(); page.keyboard.press('Escape')

    # --- SRT: one file with both languages, or either language alone. Timestamps are switched OFF for the
    #     first download: they belong to the study sheet, and the cue times must be there regardless.
    open_panel(page); pick(page, 'both'); page.locator('.ex-opt input[type=checkbox]').uncheck()
    name, raw, srt = download_srt(page, OUT + '/both.srt')
    check('S1 srt file name (both)', name == 'Deutsch lernen Im Café bestellen - en-de.srt', name)
    check('S1 srt is UTF-8 with a BOM and CRLF line ends only', raw[:3] == b'\xef\xbb\xbf' and raw.count(b'\n') == raw.count(b'\r\n'))
    check('S1 srt first cue: first language on top, translation below, real start and end (timestamps option off)',
          srt[:5] == ['1', '00:00:00,500 --> 00:00:03,000', 'Good morning! What would you like to order?', 'Guten Morgen! Was möchten Sie bestellen?', ''], str(srt[:5]))
    check('S1 srt: six cues, and the German-only line is a cue of its own', sum('-->' in l for l in srt) == 6
          and srt[-4:] == ['6', '00:00:15,000 --> 00:00:17,000', 'Vielen Dank, auf Wiedersehen!', ''], str(srt[-4:]))
    check('S1 srt keeps the subtitle text as received (no escaping, no extra lines)',
          'Anything to eat? We have <b>fresh</b> cake & cookies.' in srt and 'Etwas zu essen? Wir haben frischen Kuchen & Kekse.' in srt)
    check('S1 srt panel closes and the toast confirms', not page.locator('.ex-pop').is_visible() and 'saved as SRT' in page.locator('.toast').inner_text())
    open_panel(page); pick(page, 'primary')
    name, raw, srt = download_srt(page, OUT + '/primary.srt')
    text = '\n'.join(srt)
    check('S1 srt first language only: english cues with their own times', name.endswith('- en.srt') and 'Good morning' in text and 'Guten' not in text and text.count('-->') == 5, name)
    open_panel(page); pick(page, 'secondary')
    name, raw, srt = download_srt(page, OUT + '/secondary.srt')
    text = '\n'.join(srt)
    check('S1 srt second language only: german cues, six of them', name.endswith('- de.srt') and 'Guten Morgen' in text and 'Good morning' not in text and text.count('-->') == 6, name)
    open_panel(page); pick(page, 'both'); page.locator('.ex-opt input[type=checkbox]').check(); page.keyboard.press('Escape')

    # --- the saved document in a plain browser tab (no extension): layout, themes, mobile, print
    doc = ctx.new_page()
    doc.goto('file://' + OUT + '/both.html')
    c1 = doc.locator('.line').first.locator('.c1').bounding_box(); c2 = doc.locator('.line').first.locator('.c2').bounding_box()
    check('S1 doc: original first, translation stacked below it and indented (en + de share the left side)',
          c2['y'] > c1['y'] + c1['height'] - 2 and c2['x'] > c1['x'] and c2['x'] < c1['x'] + 40, f'{c1} {c2}')
    bg_dark = doc.evaluate('getComputedStyle(document.body).backgroundColor')
    doc.screenshot(path=OUT + '/doc-dark.png', full_page=True)
    doc.locator('label.pl-theme').click()
    bg_light = doc.evaluate('getComputedStyle(document.body).backgroundColor')
    check('S1 doc: CSS-only theme switch works', bg_dark != bg_light and bg_dark == 'rgb(14, 19, 32)', f'{bg_dark} -> {bg_light}')
    doc.screenshot(path=OUT + '/doc-light.png', full_page=True)
    doc.locator('label.pl-theme').click()
    doc.set_viewport_size({'width': 390, 'height': 800})
    m1 = doc.locator('.line').first.locator('.c1').bounding_box(); m2 = doc.locator('.line').first.locator('.c2').bounding_box()
    check('S1 doc: stacks on a phone', m2['y'] > m1['y'] + m1['height'] - 2 and doc.evaluate('document.documentElement.scrollWidth <= innerWidth'), f'{m1} {m2}')
    doc.screenshot(path=OUT + '/doc-mobile.png', full_page=True)
    doc.set_viewport_size({'width': 1280, 'height': 900})
    print_pdf(ctx, doc, OUT + '/both-from-file.pdf')
    txt = subprocess.run(['pdftotext', '-layout', OUT + '/both-from-file.pdf', '-'], capture_output=True, text=True).stdout
    check('S1 print: text present, theme switch hidden, light', 'Guten Morgen' in txt and 'Light' not in txt and 'Dark' not in txt)
    subprocess.run(['pdftoppm', '-r', '70', '-png', '-f', '1', '-l', '1', OUT + '/both-from-file.pdf', OUT + '/pdf-en'])
    doc.close()

    # --- focus reading opens from the menu; the menu itself steps aside while it is on
    open_menu(page)
    page.locator('.pm-focus').click()
    page.wait_for_timeout(400)
    check('S1 focus reading: opened from the menu, menu closed and hidden', page.locator('.pm').is_hidden())
    page.screenshot(path=OUT + '/focus.png')
    page.keyboard.press('Escape')

    # ------------------------------------------------------------ S2: Arabic UI, de + ar, PDF flow
    set_settings(sw, primaryLanguage='de', secondaryLanguage='ar', uiLanguage='ar')
    wait_ready(page); page.reload(); wait_ready(page)
    open_panel(page)
    labels = page.locator('.ex-opt span').all_inner_texts()
    check('S2 panel labels (ar)', labels == ['اللغتان معاً', 'الألمانية فقط', 'العربية فقط', 'إضافة الأوقات'], str(labels))
    check('S2 panel is right-to-left', page.locator('.ex-body').get_attribute('dir') == 'rtl')
    check('S2 the SRT button in Arabic, next to HTML and PDF',
          page.locator('.ex-actions button').all_inner_texts() == ['تنزيل HTML', 'حفظ كـ PDF', 'تنزيل SRT'])
    page.screenshot(path=OUT + '/panel-ar.png', clip={'x': 640, 'y': 20, 'width': 480, 'height': 600})
    name, raw, srt = download_srt(page, OUT + '/de-ar.srt')
    check('S2 srt file name (german + arabic)', name == 'Deutsch lernen Im Café bestellen - de-ar.srt', name)
    check('S2 srt: German on top, Arabic below, Arabic intact',
          srt[:5] == ['1', '00:00:00,600 --> 00:00:03,000', 'Guten Morgen! Was möchten Sie bestellen?', 'صباح الخير! ماذا تريد أن تطلب؟', ''], str(srt[:5]))
    check('S2 srt toast in Arabic', 'تم حفظ الترجمة بصيغة SRT' in page.locator('.toast').inner_text())
    open_panel(page)

    with ctx.expect_page() as new_page:
        page.locator('button[data-action=pdf]').click()
    preview = new_page.value
    preview.wait_for_selector('.sheet', timeout=10000)
    check('S2 preview opens as an extension page', preview.url.startswith('chrome-extension://') and '/export/export.html#' in preview.url, preview.url)
    check('S2 preview renders the document (6 rows, Arabic RTL cells)',
          preview.locator('.line').count() == 6 and preview.locator('.c2[dir=rtl]').count() == 6)
    check('S2 preview bar has Arabic text and button', 'حفظ كـ PDF' in preview.locator('#bar').inner_text())
    row = preview.locator('.line').first
    pair, g, a = row.locator('.pair').bounding_box(), row.locator('.c1').bounding_box(), row.locator('.c2').bounding_box()
    check('S2 mirror layout: German line on the left edge, Arabic line on the right edge, Arabic below German',
          abs(g['x'] - pair['x']) < 2 and abs((a['x'] + a['width']) - (pair['x'] + pair['width'])) < 2 and a['y'] > g['y'] + g['height'] - 2
          and row.get_attribute('data-flow') == 'mirror', f'{pair} {g} {a}')
    for _ in range(50):
        if (preview.evaluate('window.__printCalls') or 0) >= 1: break
        preview.wait_for_timeout(100)
    check('S2 print dialog requested exactly once', preview.evaluate('window.__printCalls') == 1, str(preview.evaluate('window.__printCalls')))
    preview.locator('#print').click()
    check('S2 the bar button prints again', preview.evaluate('window.__printCalls') == 2)
    left = sw.evaluate("async () => Object.keys(await chrome.storage.session.get(null)).filter(k => k.startsWith('polylingo.export.'))")
    check('S2 the transcript is removed from storage once read', left == [], str(left))
    check('S2 toast in Arabic on the video tab', 'فُتحت معاينة PDF' in page.locator('.toast').inner_text())
    preview.screenshot(path=OUT + '/preview-ar.png', full_page=False)
    print_pdf(ctx, preview, OUT + '/arabic.pdf')
    info = subprocess.run(['pdffonts', OUT + '/arabic.pdf'], capture_output=True, text=True).stdout
    txt = subprocess.run(['pdftotext', '-layout', OUT + '/arabic.pdf', '-'], capture_output=True, text=True).stdout
    check('S2 PDF contains the German and Arabic text', all(x in txt for x in ['Guten Morgen', 'ماذا تريد أن تطلب', 'الحساب ستة يورو', 'إلى اللقاء']), txt[:300])
    check('S2 PDF excludes the preview bar and the theme switch', 'طباعة / حفظ' not in txt and 'تبديل' not in txt)
    check('S2 PDF embeds fonts (shaping done by the browser)', 'yes' in info, info)
    subprocess.run(['pdftoppm', '-r', '80', '-png', '-f', '1', '-l', '1', OUT + '/arabic.pdf', OUT + '/pdf-ar'])
    pages = txt.count('\f')
    print('Arabic PDF pages:', pages)

    # one-shot: reloading the preview must not resurrect the transcript
    preview.reload(); preview.wait_for_selector('#notice:not([hidden])', timeout=5000)
    check('S2 reloaded preview says it expired (Arabic or English)', preview.locator('.line').count() == 0 and preview.locator('#notice').inner_text() != '')
    preview.close()

    # ------------------------------------------------------------ S3: only one language available
    set_settings(sw, primaryLanguage='en', secondaryLanguage='en', uiLanguage='en')
    wait_ready(page); page.reload(); wait_ready(page)
    open_panel(page)
    states = page.evaluate("""() => [...document.querySelectorAll('#movie_player *')].map(e => e.shadowRoot).filter(Boolean)[0]
        .querySelectorAll('.ex-opt input[type=radio]').length ? [...[...document.querySelectorAll('#movie_player *')].map(e => e.shadowRoot).filter(Boolean)[0].querySelectorAll('.ex-opt input[type=radio]')].map(i => [i.value, i.disabled, i.checked]) : []""")
    check('S3 same language twice: only the first language is offered', states == [['both', True, False], ['primary', False, True], ['secondary', True, False]], str(states))
    name, html = download(page, 'html', OUT + '/single.html')
    check('S3 export still works for the available language', html.count('<li class="line" data-flow=') == 5 and name.endswith('- en.html'), name)
    open_panel(page)
    name, raw, srt = download_srt(page, OUT + '/single.srt')
    check('S3 srt works for the one available language', name.endswith('- en.srt') and sum('-->' in l for l in srt) == 5, name)

    ctx.close()

check('no console or page errors in the whole run', errors == [], str(errors[:3]))
print('files written to', OUT)
failed = [r for r in RESULTS if not r[1]]
print(f'\n{len(RESULTS) - len(failed)}/{len(RESULTS)} checks passed')
sys.exit(1 if failed else 0)
