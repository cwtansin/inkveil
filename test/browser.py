"""Chromium smoke and interaction checks. Run from the repository root."""

import os
from pathlib import Path
import re
import subprocess
import time
from urllib.error import URLError
from urllib.request import urlopen

from playwright.sync_api import sync_playwright, expect

out = Path(os.environ.get("INKVEIL_QA_DIR", "/tmp/inkveil-browser-qa"))
out.mkdir(parents=True, exist_ok=True)
app = subprocess.Popen(
    ["node", "src/node.mjs", "--host", "127.0.0.1", "--port", "3097"],
    env={**os.environ, "WORKER_ENABLED": "0", "DATABASE_PATH": ":memory:", "DEMO_DATA": "1"},
    stdout=subprocess.PIPE,
    stderr=subprocess.STDOUT,
)
base = "http://127.0.0.1:3097"
try:
    for attempt in range(70):
        try:
            with urlopen(base + "/healthz", timeout=1) as response:
                assert response.status == 200
                break
        except (URLError, TimeoutError):
            if attempt == 69:
                raise
            time.sleep(0.15)

    with sync_playwright() as p:
        chromium = p.chromium.launch(executable_path=os.environ.get("CHROMIUM_BINARY"), headless=True)
        errors, http_errors = [], []
        reader_path = "/novel/the-jade-sovereign/chapter/1"
        for width, height in [(1440, 1000), (1100, 900), (768, 980), (390, 844), (320, 750)]:
            context = chromium.new_context(viewport={"width": width, "height": height}, reduced_motion="reduce")
            page = context.new_page()
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
            page.on("response", lambda response: http_errors.append((response.status, response.url)) if response.status >= 400 else None)
            page.goto(base, wait_until="networkidle")
            expect(page.get_by_role("heading", name="A home for your next story.")).to_be_visible()
            expect(page.get_by_role("heading", name="The Jade Sovereign")).to_be_visible()
            expect(page.get_by_role("heading", name="Reading room")).to_be_visible()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), ("home overflow", width)
            assert page.locator(".book-art img").first.evaluate("el => el.complete && el.naturalWidth > 0")
            if width in (1440, 390):
                page.screenshot(path=out / f"home-{width}.png", full_page=True)
            if width <= 620:
                page.get_by_role("button", name="Open navigation").click()
            page.get_by_role("navigation", name="Library", exact=True).get_by_role("link", name="Discover").click()
            expect(page.get_by_role("heading", name="Discover novels")).to_be_visible()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), ("discover overflow", width)
            page.goto(base + reader_path, wait_until="networkidle")
            expect(page.get_by_role("heading", name="The Mountain Remembers")).to_be_visible()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), ("reader overflow", width)
            if width in (1440, 390):
                page.screenshot(path=out / f"reader-{width}.png", full_page=True)
            if width == 390:
                page.get_by_role("button", name="Reading appearance").click()
                page.get_by_label("Theme").select_option("sepia")
                page.get_by_role("button", name="Done").click()
                expect(page.locator("[data-reader]")).to_have_attribute("data-theme", "sepia")
                page.get_by_role("button", name="Bookmark chapter").click()
                expect(page.get_by_role("button", name="Bookmark chapter")).to_have_attribute("aria-pressed", "true")
                page.get_by_role("button", name="Select chapter").click()
                page.get_by_role("dialog").get_by_role("searchbox").fill("Gate Beneath")
                expect(page.get_by_role("dialog").get_by_role("link", name=re.compile("A Gate Beneath"))).to_be_visible()
                page.keyboard.press("Escape")
                page.evaluate("window.scrollTo(0, 420)")
                page.wait_for_function("() => JSON.parse(localStorage.getItem('inkveil.progress'))['demo-jade-1'].position > 0")
                page.reload(wait_until="networkidle")
                expect(page.locator("[data-reader]")).to_have_attribute("data-theme", "sepia")
                page.wait_for_function("() => scrollY > 200")
                page.goto(base + "/bookmarks")
                expect(page.get_by_role("link", name=re.compile("The Jade Sovereign"))).to_be_visible()
            if width == 1440:
                page.keyboard.press("ArrowRight")
                expect(page.get_by_role("heading", name="A Gate Beneath the Rain")).to_be_visible()
                page.goto(base)
                page.keyboard.press("/")
                page.locator("[data-search]").fill("clockmaker")
                expect(page.get_by_role("link", name=re.compile("The Clockmaker’s Heir.*Rowan Pike"))).to_be_visible()
                page.get_by_role("link", name=re.compile("The Clockmaker’s Heir.*Rowan Pike")).click()
                page.get_by_role("button", name="Add to library").click()
                expect(page.get_by_role("button", name="In library")).to_have_attribute("aria-pressed", "true")
                page.get_by_role("button", name="Favourite").click()
                page.goto(base + "/library?list=Favourites")
                expect(page.get_by_role("link", name="The Clockmaker’s Heir").first).to_be_visible()
            context.close()
        assert not errors, errors
        assert not http_errors, http_errors
        chromium.close()
    print("Chromium passed five widths and catalogue, chapter, preference, bookmark and progress interactions.")
finally:
    app.terminate()
    try:
        app.communicate(timeout=10)
    except subprocess.TimeoutExpired:
        app.kill()
        app.communicate()
