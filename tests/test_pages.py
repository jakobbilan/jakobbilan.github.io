"""Every page of the site opens in a real browser without an error, on a laptop's screen and a phone's: every
chart draws and nothing scrolls sideways.

    pip install pytest playwright && python -m playwright install chromium
    python -m pytest tests/test_pages.py
"""

import functools
import http.server
import mimetypes
import os
import socketserver
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

import pytest

sync_api = pytest.importorskip("playwright.sync_api")

ROOT = Path(__file__).resolve().parent.parent
SIZES = [(1440, 900), (390, 844)]
# what each page must show once scrolled through: how many charts, and anything else it depends on
PAGES = {
    "project.html": {"charts": 8, "ready": None},
    "portfolio.html": {"charts": 18, "ready": None},
    "DevolutionDashboard.html": {"charts": 6, "ready": None},
    "broadest-shoulders.html": {"charts": 0, "ready": "html.is-ready"},
}


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


@pytest.fixture(scope="module")
def site():
    handler = functools.partial(Quiet, directory=str(ROOT))
    server = socketserver.ThreadingTCPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    yield f"http://127.0.0.1:{server.server_address[1]}/"
    server.shutdown()


@pytest.fixture(scope="module")
def browser():
    with sync_api.sync_playwright() as p:
        chromium = p.chromium.launch()
        yield chromium
        chromium.close()


def offline_noise(text):
    """A resource the page fetches from another site, which the tests block so they never depend on it."""
    return any(code in text for code in ("ERR_NAME_NOT_RESOLVED", "ERR_INTERNET_DISCONNECTED", "ERR_FAILED"))


# Files the pages load from GitHub: CC1 embeds the course's own charts, CC2, CC7 and the dashboard load data
GITHUB = "https://raw.githubusercontent.com/"
OWN = GITHUB + "jakobbilan/jakobbilan.github.io/main/"
_files = {}


def github_file(url):
    """A file a page loads from GitHub. This repository's own come straight from the checkout under test; any other
    is downloaded once per run, with the workflow's token where there is one. The browser never asks GitHub
    itself: runners share their addresses, and GitHub turns away a page's many anonymous requests there as 'too
    many requests', which failed every run of this check until December 2026."""
    url = url.split("#")[0].split("?")[0]
    if url.startswith(OWN):
        path = (ROOT / url[len(OWN):]).resolve()
        return path.read_bytes() if path.is_file() and ROOT in path.parents else None
    if url not in _files:
        _files[url] = download(url)
    return _files[url]


def download(url):
    token = os.environ.get("GITHUB_TOKEN")
    for attempt in range(4):
        headers = {"User-Agent": "jakobbilan-site-check"}
        if token and attempt < 2:
            headers["Authorization"] = f"Bearer {token}"
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=30) as response:
                return response.read()
        except (urllib.error.URLError, OSError):
            time.sleep(2 ** attempt)
    return None


def offline(context, site):
    """Every request to another site (a world map on a CDN, the World Bank's live API) is blocked, and files on
    GitHub are answered from the checkout or a single download: the checks test this site, and a slow or failing
    outside service must never turn them red. The rule is set on the browser context, before any page opens, so
    no request slips past it."""
    def answer(route):
        url = route.request.url
        if url.startswith(site):
            route.continue_()
            return
        body = github_file(url) if url.startswith(GITHUB) else None
        if body is None:
            route.abort()
            return
        kind = mimetypes.guess_type(url.split("?")[0])[0] or "text/plain"
        route.fulfill(status=200, body=body, headers={"Content-Type": kind, "Access-Control-Allow-Origin": "*"})
    context.route("**/*", answer)


@pytest.mark.parametrize("size", SIZES, ids=["laptop", "phone"])
@pytest.mark.parametrize("name", list(PAGES))
def test_page_opens_cleanly(site, browser, name, size):
    width, height = size
    context = browser.new_context(viewport={"width": width, "height": height}, is_mobile=width < 600, has_touch=width < 600)
    context.set_default_timeout(30000)
    offline(context, site)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda message: errors.append(message.text)
            if message.type == "error" and not offline_noise(message.text) else None)
    page.on("requestfailed", lambda request: errors.append("failed: " + request.url)
            if request.url.startswith(site) else None)
    page.goto(site + name, wait_until="networkidle")
    # scroll through, as a reader would, so every lazily drawn chart is drawn; the page grows as charts draw, so
    # keep going until the bottom stops moving
    y = 0
    while y < page.evaluate("document.documentElement.scrollHeight"):
        page.evaluate(f"window.scrollTo(0, {y})")
        page.wait_for_timeout(80)
        y += height
    # wait for the charts rather than a fixed time, so a slow runner can't fail the check; then a moment more, so
    # an error from the last chart drawn is caught
    expect = PAGES[name]
    try:
        page.wait_for_function("n => document.querySelectorAll('.vega-embed').length >= n",
                               arg=expect["charts"], timeout=20000)
        if expect["ready"]:
            page.wait_for_selector(expect["ready"], state="attached", timeout=20000)
    except sync_api.TimeoutError:
        pass  # the checks below say what is missing
    page.wait_for_timeout(1500)
    assert errors == [], errors
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), "the page scrolls sideways"
    drawn = page.evaluate("document.querySelectorAll('.vega-embed').length")
    assert drawn >= expect["charts"], f"{drawn} of {expect['charts']} charts drawn"
    if expect["ready"]:
        assert page.evaluate(f"!!document.querySelector('{expect['ready']}')"), f"{expect['ready']} never appeared"
    context.close()
