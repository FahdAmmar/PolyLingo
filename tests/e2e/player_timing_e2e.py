"""
Local player timing — real-browser measurement (Playwright for Python + Chromium + ffmpeg).

Plays a generated 16 s video in the local player (player/player.html) with two SRT files whose cues start at
known, deliberately irregular times, and records at what video time each subtitle line actually appears on
screen. The latency is `video time when the line was drawn − the start time written in the SRT file`.

  python3 tests/e2e/player_timing_e2e.py                      # this repository
  python3 tests/e2e/player_timing_e2e.py --root /path/0.1.1   # any other copy, e.g. the previous release

The extension pages are served from a fake origin straight from the folder, with an in-memory `chrome`
(storage, runtime) in place of the extension APIs — the page code itself is the real file.
Requires: ffmpeg (libvpx) to make the test video. Exit code 1 when a line is late by more than the limit.
"""
import argparse, json, statistics, subprocess, sys, tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

ARGS = argparse.ArgumentParser()
ARGS.add_argument('--root', default=str(Path(__file__).resolve().parents[2]))
ARGS.add_argument('--plain-separators', action='store_true', help='use ordinary empty separator lines (isolates the display latency from the reader fix)')
ARGS.add_argument('--limit-ms', type=float, default=90.0, help='largest acceptable latency (about two frames at 25 fps)')
ARGS = ARGS.parse_args()
ROOT = Path(ARGS.root).resolve()
if (ROOT / 'polylingo' / 'manifest.json').exists():
    ROOT = ROOT / 'polylingo'
WORK = Path(tempfile.mkdtemp(prefix='polylingo-timing-'))

STARTS = [1.130, 3.370, 5.610, 7.850, 10.090, 12.330]   # irregular on purpose: timeupdate phase differs per cue
LENGTH = 1.6

def srt_time(t):
    ms = round(t * 1000)
    return f'{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}'

def write_srt(path, prefix, whitespace_separator=False):
    sep = '\r\n \r\n' if whitespace_separator else '\r\n\r\n'
    body = sep.join(f'{i + 1}\r\n{srt_time(s)} --> {srt_time(s + LENGTH)}\r\n{prefix} {i + 1}' for i, s in enumerate(STARTS))
    path.write_text(body + '\r\n', encoding='utf-8')

video = WORK / 'timing.webm'
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=320x180:rate=25', '-t', '16', '-c:v', 'libvpx', '-b:v', '300k', '-an', str(video)], check=True)
write_srt(WORK / 'a.srt', 'Satz', whitespace_separator=not ARGS.plain_separators)   # blank-looking separators, as many Windows tools write them
write_srt(WORK / 'b.srt', 'جملة')

SHIM = """
(() => {
  const bus = [];
  const area = (name) => { const data = {};
    const read = (keys) => { if (keys == null) return { ...data }; const out = {}; for (const k of (Array.isArray(keys) ? keys : [keys])) if (k in data) out[k] = data[k]; return out; };
    return { data,
      async get(keys) { return JSON.parse(JSON.stringify(read(keys))); },
      async set(items) { const changes = {}; for (const [k, v] of Object.entries(items)) { changes[k] = { oldValue: data[k], newValue: JSON.parse(JSON.stringify(v)) }; data[k] = changes[k].newValue; } for (const l of bus) l(changes, name); },
      async remove(keys) { const changes = {}; for (const k of (Array.isArray(keys) ? keys : [keys])) if (k in data) { changes[k] = { oldValue: data[k] }; delete data[k]; } for (const l of bus) l(changes, name); } }; };
  Object.defineProperty(window, 'chrome', { configurable: true, value: {
    storage: { local: area('local'), sync: area('sync'), session: area('session'),
      onChanged: { addListener: (fn) => bus.push(fn), removeListener: (fn) => bus.splice(bus.indexOf(fn), 1) } },
    runtime: { id: 'test-extension', getURL: (p) => 'https://ext.test/' + p, lastError: undefined, sendMessage: (_m, cb) => cb && cb(undefined), onMessage: { addListener() {}, removeListener() {} } },
    permissions: { async contains() { return false; }, async request() { return false; }, async remove() { return true; } },
    tabs: { create: async () => {} } } });
})();
"""

MIME = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.json': 'application/json'}

def serve(route, request):
    rel = request.url.split('ext.test/', 1)[1].split('?')[0].split('#')[0]
    file = ROOT / rel
    if file.is_file():
        route.fulfill(status=200, content_type=MIME.get(file.suffix, 'application/octet-stream'), body=file.read_bytes())
    else:
        route.fulfill(status=404, body='')

PROBE = """
(starts) => {
  window.__seen = [];
  const video = document.querySelector('video');
  const lines = document.querySelectorAll('.lines .line');
  const record = () => {
    const first = lines[0];
    if (!first || first.hidden) return;
    window.__seen.push({ text: first.textContent, at: video.currentTime });
  };
  for (const line of lines) new MutationObserver(record).observe(line, { attributes: true, childList: true, characterData: true, subtree: true });
}
"""

errors = []
with sync_playwright() as p:
    browser = p.chromium.launch(headless=False, args=['--headless=new', '--no-sandbox', '--autoplay-policy=no-user-gesture-required'])
    ctx = browser.new_context(viewport={'width': 1280, 'height': 800})
    ctx.add_init_script(SHIM)
    ctx.route('https://ext.test/**', serve)
    page = ctx.new_page()
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto('https://ext.test/player/player.html')
    page.wait_for_selector('#video')
    page.set_input_files('#video', str(video))
    page.set_input_files('#subA', str(WORK / 'a.srt'))
    page.set_input_files('#subB', str(WORK / 'b.srt'))
    page.locator('.setup .row button').click()
    page.wait_for_selector('.stage video')
    page.evaluate(PROBE, STARTS)
    page.evaluate("() => { const v = document.querySelector('video'); v.muted = true; return v.play(); }")
    page.wait_for_function("document.querySelector('video').currentTime > 14.2", timeout=40000)
    seen = page.evaluate('window.__seen')
    count = page.evaluate("document.querySelectorAll('.list .scene').length")
    ctx.close(); browser.close()

print(f'root: {ROOT}')
print(f'scenes in the transcript list: {count} (the SRT has {len(STARTS)} cues, separated by {"empty" if ARGS.plain_separators else "whitespace-only"} lines)')
latencies = []
for i, start in enumerate(STARTS):
    hits = [s for s in seen if s['text'] == f'Satz {i + 1}']
    if not hits:
        print(f'  cue {i + 1}: start {start:.3f}s  NEVER SHOWN')
        continue
    latency = (hits[0]['at'] - start) * 1000
    latencies.append(latency)
    print(f'  cue {i + 1}: start {start:.3f}s  drawn at video time {hits[0]["at"]:.3f}s  latency {latency:6.1f} ms')
ok = len(latencies) == len(STARTS) and count == len(STARTS) and max(latencies) <= ARGS.limit_ms and min(latencies) >= -20
if latencies:
    print(f'latency: mean {statistics.mean(latencies):.1f} ms, max {max(latencies):.1f} ms (limit {ARGS.limit_ms:.0f} ms)')
print('RESULT:', 'PASS' if ok and not errors else 'FAIL', errors[:2] if errors else '')
sys.exit(0 if ok and not errors else 1)
