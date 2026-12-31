"""Exercise the archive and saved hints in a real browser."""

from datetime import datetime, timezone
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import os
import re

from playwright.sync_api import expect, sync_playwright


SITE = Path(__file__).resolve().parents[1] / "site"
TODAY = datetime(2026, 11, 29, 12, tzinfo=timezone.utc)


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


def check_desktop(browser, origin):
    page = browser.new_page()
    page.context.grant_permissions(["clipboard-read", "clipboard-write"], origin=origin)
    page.clock.set_fixed_time(TODAY)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(origin)
    page.locator("#hint").click()
    page.locator("#daily").click()
    expect(page.locator("#board .hinted")).to_have_count(1)
    page.reload()
    expect(page.locator("#board .hinted")).to_have_count(1)
    hint = page.get_by_role("button", name=re.compile(r", suggested move$"))
    expect(page.locator("#board .hinted").and_(hint)).to_have_count(1)
    page.locator("#hint").click()
    solution = page.evaluate("""
        async () => {
          const { createPuzzle, winningRoutes } = await import("./engine.mjs");
          return winningRoutes(createPuzzle("daily:2026-11-29"))[0];
        }
    """)
    for index in solution[1:]:
        page.locator("#board button").nth(index).click()
    expect(hint).to_have_count(0)
    page.locator("#share").click()
    expect(page.locator("#status")).to_contain_text("Result copied")
    assert page.evaluate("navigator.clipboard.readText()").splitlines()[1].endswith(" · 1 hint")

    page.locator("#archive-open").click()
    expect(page.get_by_role("dialog", name="Daily puzzle archive")).to_be_visible()
    expect(page.locator("#archive-list li")).to_have_count(7)
    expect(page.locator("#archive-list li").first).to_contain_text("Solved")
    page.locator("#archive-list button").nth(1).click()
    expect(page.locator("#archive")).to_be_hidden()
    expect(page.locator("#challenge")).to_contain_text("Archive puzzle")
    expect(page.locator("#board")).to_be_focused()
    assert page.url.endswith("?date=2026-11-28")
    page.locator("#copy-link").click()
    expect(page.locator("#status")).to_contain_text("Puzzle link copied")
    assert page.evaluate("navigator.clipboard.readText()").endswith("?date=2026-11-28")

    page.locator("#archive-open").click()
    expect(page.locator("#archive-list button").nth(1)).to_have_attribute("aria-current", "date")
    page.locator("#archive-date").fill("2025-12-31")
    page.locator("#archive-jump button").click()
    assert page.url.endswith("?date=2025-12-31")
    assert not errors, errors
    page.close()


def check_mobile(browser, origin):
    page = browser.new_page(viewport={"width": 360, "height": 780}, is_mobile=True, has_touch=True)
    page.goto(origin)
    page.locator("#archive-open").click()
    expect(page.locator("#archive-list li")).to_have_count(7)
    assert page.evaluate("document.documentElement.scrollWidth === innerWidth")
    page.locator("#archive-date").press("Escape")
    expect(page.locator("#archive-open")).to_be_focused()
    page.close()


def main():
    handler = partial(QuietHandler, directory=SITE)
    with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
        thread = Thread(target=server.serve_forever)
        thread.start()
        origin = f"http://localhost:{server.server_port}/"
        try:
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch(channel=os.environ.get("RATIONAL_ROUTE_BROWSER"))
                check_desktop(browser, origin)
                check_mobile(browser, origin)
                browser.close()
        finally:
            server.shutdown()
            thread.join()


if __name__ == "__main__":
    main()
