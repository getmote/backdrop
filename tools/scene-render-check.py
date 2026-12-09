"""Scene rendering check: every scene checkSvg accepts makes no request and runs no script in Chromium.

    python tools/scene-render-check.py                 all modes, every scene in tools/scene-corpus.mjs
    python tools/scene-render-check.py --only house/   scenes whose name holds the text
    python tools/scene-render-check.py --require-browser   exit 1 (not 0) when Playwright or Chromium is missing

Needs Node 22.18 or later and Python Playwright with Chromium (pip install playwright, then
python -m playwright install chromium). Without them it prints why and exits 0, so CI can run it where a browser
may be missing; pass --require-browser where it must run.

The corpus (tools/scene-corpus.mjs) is the Backdrops plugin's baked scenes, the template's scene and generated
variants that use every element checkSvg allows, all accepted by checkSvg, plus controls checkSvg refuses. Each
scene is opened three ways, from a fake origin (http://scene.test) served by request interception, where any
request other than the document itself is recorded and aborted, so nothing leaves the machine:

  img       as <img src="blob:..."> on an HTML page with no script, as the site and the gallery draw scenes
  document  as an SVG document navigated to directly (image/svg+xml), so the XML parser builds it and scripts
            in it would run
  parse     through Chromium's own XML parser (DOMParser, image/svg+xml): no parsererror; and through its HTML
            parser (text/html, as if inlined in a page): the same elements, attributes and style text, all SVG

Script detection does not rely on the scene: the DevTools protocol reports every script compiled in the page's
main world (Debugger.scriptParsed), and the harness runs its own code only in an isolated world, so a main-world
script can only come from the scene. A script control also sets data-ran on the root, checked afterwards. The
controls (a <script>, an onload, an onbegin, a remote image, @import, a remote fill, a remote <use>) must be
caught in document mode, which shows the detectors work; in img mode they must stay inert.
"""

import argparse
import json
import os
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ORIGIN = 'http://scene.test'
HOST = f'{ORIGIN}/host.html'
HOST_HTML = b'<!doctype html><html><head><meta charset="utf-8"><title>host</title></head><body></body></html>'

IMG_JS = """(async (svg) => {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  const img = document.createElement('img');
  document.body.replaceChildren(img);
  const how = await new Promise((done) => { img.onload = () => done('load'); img.onerror = () => done('error'); img.src = url; });
  const out = { how, url, width: img.naturalWidth, height: img.naturalHeight };
  return out;
})"""

DOC_JS = """(() => {
  const root = document.documentElement;
  return {
    ns: root && root.namespaceURI, name: root && root.localName, svg: root instanceof SVGSVGElement,
    ran: !!root && root.hasAttribute('data-ran'), parsererror: document.getElementsByTagName('parsererror').length,
  };
})()"""

PARSE_JS = """((svg) => {
  const SVG = 'http://www.w3.org/2000/svg';
  const describe = (els) => els.map((e) => ({
    el: (e.namespaceURI === SVG ? '' : `${e.namespaceURI} `) + e.localName,
    attrs: [...e.attributes].map((a) => `${a.namespaceURI ? `${a.namespaceURI}|` : ''}${a.localName.toLowerCase()}=${a.value}`).sort().join(' '),
    style: e.localName === 'style' ? e.textContent : undefined,
  }));
  const xml = new DOMParser().parseFromString(svg, 'image/svg+xml');
  const html = new DOMParser().parseFromString(svg, 'text/html');
  const x = describe([...xml.querySelectorAll('*')]);
  const h = describe([...html.body.querySelectorAll('*')]);
  let first = -1;
  for (let i = 0; i < Math.max(x.length, h.length); i++) {
    if (JSON.stringify(x[i]) !== JSON.stringify(h[i])) { first = i; break; }
  }
  return {
    parsererror: xml.getElementsByTagName('parsererror').length,
    root: xml.documentElement.namespaceURI === SVG && xml.documentElement.localName === 'svg',
    xml: x.length, html: h.length, notSvg: x.filter((e) => e.el.includes(' ')).length + h.filter((e) => e.el.includes(' ')).length,
    headOutsideBody: html.head.children.length,
    first, x: first < 0 ? null : x[first], h: first < 0 ? null : h[first],
  };
})"""


def corpus():
    r = subprocess.run(['node', str(ROOT / 'tools' / 'scene-corpus.mjs')], cwd=ROOT, capture_output=True, encoding='utf-8')
    if r.returncode != 0:
        sys.exit(f'tools/scene-corpus.mjs failed:\n{r.stderr}')
    return json.loads(r.stdout)


class Page:
    """A page with request recording, interception from the served map, and main-world script detection."""

    def __init__(self, context, served):
        self.page = context.new_page()
        self.requests = []
        self.events = []
        self.page.on('request', lambda r: self.requests.append(r.url))
        self.page.on('console', lambda m: self.events.append(f'console.{m.type}: {m.text}'))
        self.page.on('pageerror', lambda e: self.events.append(f'pageerror: {e}'))
        self.page.on('dialog', lambda d: (self.events.append(f'dialog: {d.message}'), d.dismiss()))
        self.page.goto(HOST, wait_until='load')
        # Enabled after the first navigation, so the session lives in the renderer that every later scene.test
        # page uses.
        self.cdp = context.new_cdp_session(self.page)
        self.scripts = []
        self.cdp.on('Debugger.scriptParsed', lambda e: self.scripts.append(e))
        self.cdp.send('Debugger.enable')
        self.served = served

    def main_world_scripts(self):
        return [s for s in self.scripts if (s.get('executionContextAuxData') or {}).get('isDefault')]

    def reset(self):
        self.requests.clear()
        self.events.clear()
        self.scripts.clear()

    def isolated(self, expression):
        """Runs harness code in an isolated world: it shares the DOM, not the main world's scripts."""
        frame = self.cdp.send('Page.getFrameTree')['frameTree']['frame']['id']
        ctx = self.cdp.send('Page.createIsolatedWorld', {'frameId': frame, 'worldName': 'scene-check'})['executionContextId']
        r = self.cdp.send('Runtime.evaluate', {'expression': expression, 'contextId': ctx, 'returnByValue': True, 'awaitPromise': True})
        if 'exceptionDetails' in r:
            raise RuntimeError(r['exceptionDetails'].get('exception', {}).get('description') or r['exceptionDetails'].get('text'))
        return r['result'].get('value')


def check_document(pg, i, scene, settle):
    url = f'{ORIGIN}/doc/{i}.svg'
    pg.served[url] = (scene['svg'].encode('utf-8'), 'image/svg+xml; charset=utf-8')
    pg.reset()
    pg.page.goto(url, wait_until='load')
    pg.page.wait_for_timeout(settle)
    scripts = pg.main_world_scripts()  # read before the harness runs anything
    if scripts and os.environ.get('SCENE_CHECK_DEBUG'):  # prints what ran
        for s in scripts:
            src = pg.cdp.send('Debugger.getScriptSource', {'scriptId': s['scriptId']}).get('scriptSource', '')
            print('DEBUG', {k: s.get(k) for k in ('url', 'executionContextId', 'executionContextAuxData', 'length', 'embedderName')}, repr(src[:300]))
    info = pg.isolated(DOC_JS)
    others = [u for u in pg.requests if u != url]
    self_requests = pg.requests.count(url) - 1
    return {
        'scripts': len(scripts) + (1 if info['ran'] else 0), 'requests': others, 'self': self_requests,
        'events': list(pg.events), 'rendered': info['svg'] and not info['parsererror'], 'info': info,
    }


def check_img(pg, scene, settle):
    pg.reset()
    out = pg.isolated(f'{IMG_JS}({json.dumps(scene["svg"])})')
    pg.page.wait_for_timeout(settle)
    scripts = pg.main_world_scripts()
    others = [u for u in pg.requests if not u.startswith('blob:')]
    return {'scripts': len(scripts), 'requests': others, 'self': 0, 'events': list(pg.events), 'rendered': out['how'] == 'load' and out['width'] > 0, 'info': out}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--only', default='')
    ap.add_argument('--settle', type=int, default=250, help='ms to wait after load, for SMIL and CSS to start')
    ap.add_argument('--require-browser', action='store_true')
    args = ap.parse_args()
    missing = 1 if args.require_browser else 0

    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        print('scene-render-check: skipped, Python Playwright is not installed')
        return missing

    data = corpus()
    scenes = [s for s in data['scenes'] if args.only in s['name']]
    controls = data['controls']
    failures = []
    timings = {}
    started = time.perf_counter()

    with sync_playwright() as p:
        try:
            browser = p.chromium.launch()
        except Exception as e:  # no browser downloaded
            print(f'scene-render-check: skipped, Chromium did not start ({str(e).splitlines()[0]})')
            return missing
        version = browser.version
        try:
            # No service_workers='block': Playwright does that with a main-world init script, which the script detector
            # would see. A scene cannot register one anyway (it runs no script), and every request but the document is
            # aborted.
            context = browser.new_context()
            context.set_default_timeout(15_000)  # a stuck page fails the run instead of stalling CI
            served = {HOST: (HOST_HTML, 'text/html; charset=utf-8')}

            def route(r):
                hit = served.get(r.request.url.split('#')[0])
                if hit:
                    r.fulfill(status=200, body=hit[0], headers={'content-type': hit[1], 'cache-control': 'no-store'})
                else:
                    r.abort()

            context.route('**/*', route)
            doc = Page(context, served)
            img = Page(context, served)
            parse = Page(context, served)

            # The detectors first: each control must be caught when opened as a document.
            t = time.perf_counter()
            for i, c in enumerate(controls):
                r = check_document(doc, f'control-{i}', c, args.settle)
                caught = r['scripts'] > 0 if c['expect'] == 'script' else bool(r['requests'])
                if not caught:
                    failures.append(f'document {c["name"]}: the harness did not catch it ({r})')
                ri = check_img(img, c, args.settle)
                if ri['scripts'] or ri['requests'] or ri['self']:
                    failures.append(f'img {c["name"]}: an image ran a script or made a request ({ri})')
            timings['controls'] = time.perf_counter() - t

            self_refs = {}
            for mode in ('img', 'document', 'parse'):
                t = time.perf_counter()
                for i, s in enumerate(scenes):
                    name = f'{mode} {s["name"]}'
                    try:
                        if mode == 'parse':
                            r = parse.isolated(f'{PARSE_JS}({json.dumps(s["svg"])})')
                            if r['parsererror'] or not r['root']:
                                failures.append(f'{name}: Chromium\'s XML parser does not read it as one <svg> ({r})')
                            if r['first'] >= 0 or r['notSvg'] or r['headOutsideBody']:
                                failures.append(f'{name}: the XML and HTML parsers read it differently ({r})')
                            continue
                        r = check_img(img, s, args.settle) if mode == 'img' else check_document(doc, i, s, args.settle)
                    except Exception as e:
                        failures.append(f'{name}: {e}')
                        continue
                    if r['scripts']:
                        failures.append(f'{name}: ran {r["scripts"]} script(s)')
                    if r['requests']:
                        failures.append(f'{name}: made requests {r["requests"]}')
                    if r['events']:
                        failures.append(f'{name}: console, dialog or error {r["events"]}')
                    if not r['rendered']:
                        failures.append(f'{name}: did not render ({r["info"]})')
                    if r['self']:
                        self_refs[name] = r['self']
                timings[mode] = time.perf_counter() - t

            # The detectors again at the end: nothing went stale on the way.
            for i, c in enumerate(controls):
                r = check_document(doc, f'control-end-{i}', c, args.settle)
                if not (r['scripts'] > 0 if c['expect'] == 'script' else bool(r['requests'])):
                    failures.append(f'document {c["name"]} (again at the end): not caught')
        finally:
            browser.close()

    total = time.perf_counter() - started
    print(f'scene-render-check: {len(scenes)} scenes x 3 modes, {len(controls)} controls, Chromium {version}')
    print('  ' + ', '.join(f'{k} {v:.1f}s' for k, v in timings.items()) + f'; total {total:.1f}s')
    for name, n in self_refs.items():
        print(f'  note: {name} requested its own document again {n} time(s) (url(#id) or href="#id" resolved against it)')
    for f in failures:
        print(f'  FAIL {f}')
    print('scene-render-check: ' + ('ok' if not failures else f'{len(failures)} failure(s)'))
    return 1 if failures else 0


if __name__ == '__main__':
    sys.exit(main())
