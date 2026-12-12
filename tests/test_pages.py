"""Every page of the site opens in a real browser without an error, on a laptop's screen and a phone's: the
film runs, every chart draws, nothing scrolls sideways.

    pip install pytest playwright && python -m playwright install chromium
    python -m pytest tests/test_pages.py
"""

import functools
import http.server
import socketserver
import threading
from pathlib import Path

import pytest

sync_api = pytest.importorskip("playwright.sync_api")

ROOT = Path(__file__).resolve().parent.parent
SIZES = [(1440, 900), (390, 844)]
# what each page must show once scrolled through: how many charts, and anything else it depends on
PAGES = {
    "project.html": {"charts": 5, "ready": ".movie.is-ready"},
    "portfolio.html": {"charts": 18, "ready": None},
    "DevolutionDashboard.html": {"charts": 6, "ready": None},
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


# CC1 embeds the course's own charts from GitHub, so GitHub stays reachable
ALLOWED = ("https://raw.githubusercontent.com/", "https://github.com/")


def offline(page, site):
    """Every request to another site (a world map on a CDN, the World Bank's live API) is blocked, apart from
    GitHub: the checks test this site, and a slow or failing outside service must never turn them red."""
    page.route("**/*", lambda route: route.continue_()
               if route.request.url.startswith((site,) + ALLOWED) else route.abort())


@pytest.mark.parametrize("size", SIZES, ids=["laptop", "phone"])
@pytest.mark.parametrize("name", list(PAGES))
def test_page_opens_cleanly(site, browser, name, size):
    width, height = size
    context = browser.new_context(viewport={"width": width, "height": height}, is_mobile=width < 600, has_touch=width < 600)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda message: errors.append(message.text)
            if message.type == "error" and not offline_noise(message.text) else None)
    page.on("requestfailed", lambda request: errors.append("failed: " + request.url)
            if request.url.startswith(site) else None)
    offline(page, site)
    page.goto(site + name, wait_until="networkidle")
    # scroll through, as a reader would, so every lazily drawn chart is drawn; the page grows as charts draw, so
    # keep going until the bottom stops moving
    y = 0
    while y < page.evaluate("document.documentElement.scrollHeight"):
        page.evaluate(f"window.scrollTo(0, {y})")
        page.wait_for_timeout(80)
        y += height
    page.wait_for_timeout(2500)
    expect = PAGES[name]
    assert errors == [], errors
    assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), "the page scrolls sideways"
    drawn = page.evaluate("document.querySelectorAll('.vega-embed').length")
    assert drawn >= expect["charts"], f"{drawn} of {expect['charts']} charts drawn"
    if expect["ready"]:
        assert page.evaluate(f"!!document.querySelector('{expect['ready']}')"), f"{expect['ready']} never appeared"
    context.close()


def test_project_prints_its_film_figures(site, browser):
    """Printing (or saving as PDF) puts still frames of figures 1 to 3, and the two streets, into the page."""
    page = browser.new_page(viewport={"width": 1280, "height": 900})
    offline(page, site)
    page.goto(site + "project.html", wait_until="networkidle")
    page.wait_for_selector(".movie.is-ready")
    page.evaluate("window.dispatchEvent(new Event('beforeprint'))")
    assert page.evaluate("document.querySelectorAll('.print-frame').length") == 5
    assert page.evaluate("document.querySelector('#figure-1 .print-frame').src.startsWith('data:image/')")
    page.evaluate("window.dispatchEvent(new Event('afterprint'))")
    assert page.evaluate("document.querySelectorAll('.print-frame').length") == 0
    page.close()
