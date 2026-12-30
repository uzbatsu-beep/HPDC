"""GA-01..08. Run with Playwright and a browser. Only pinned GitHub files are fetched."""
import argparse
import base64
import hashlib
import json
import subprocess
import tempfile
import time
import traceback
from pathlib import Path
from urllib.parse import quote
from urllib.request import urlopen

from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
BOOKS = json.loads((HERE / "books.json").read_text())
SCREEN = (HERE / "screen.js").read_text()
FIGURES = (HERE / "figures.js").read_text()
WIDTHS = (320, 360, 390, 680, 681, 720, 768, 1440)
FONTS = {
    "Inter": ("inter/Inter[opsz,wght].ttf", "047c92f6e2212473dc436020afed689527076d44"),
    "JetBrains Mono": ("jetbrainsmono/JetBrainsMono[wght].ttf", "aa310be8b717fe3774f9444dd89d5f4101cc6d10"),
    "Russo One": ("russoone/RussoOne-Regular.ttf", "ba837270804167268bcd395a8a063ac26a77b72c"),
}


def fetch(path, blob):
    for attempt in range(3):
        try:
            with urlopen("https://raw.githubusercontent.com/" + quote(path), timeout=25) as response:
                data = response.read()
            break
        except OSError:
            if attempt == 2:
                raise
            time.sleep(2)
    actual = hashlib.sha1(f"blob {len(data)}\0".encode() + data).hexdigest()
    if actual != blob:
        raise ValueError(f"Unexpected Git blob for {path}: {actual}")
    return data


def fonts():
    prefix = "google/fonts/d50d12f162efc7bde4ce60f64b03949c56c9f317/ofl/"
    return {name: base64.b64encode(fetch(prefix + path, oid)).decode()
            for name, (path, oid) in FONTS.items()}


def settle(page):
    page.evaluate("""async () => {
        await document.fonts.ready;
        for (let i = 0; i < 4; i++) await new Promise(done => requestAnimationFrame(done));
    }""")


def late_fonts(page, sources):
    # The file has already rendered offline. Exercise reflow with real Cyrillic typefaces.
    page.evaluate("""async fonts => {
        await Promise.all(Object.entries(fonts).map(async ([family, data]) => {
            const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
            const weight = family === 'Russo One' ? '400' : '100 800';
            const face = await new FontFace(family, bytes, {weight}).load();
            document.fonts.add(face);
            if (face.status !== 'loaded') throw Error(family);
        }));
        document.body.offsetHeight;
    }""", sources)


def heatcalc(page):
    states = page.evaluate("""() => {
        const q = s => document.querySelector(s);
        const eta = q('#hcE'), row = q('#hcB');
        const grid = q('[data-widget="heatcalc"] .w-outs');
        return ['55','','55'].map(value => {
            eta.value = value;
            eta.dispatchEvent(new Event('input', {bubbles:true}));
            const message = document.getElementById(eta.getAttribute('aria-describedby'));
            const linked = eta.getAttribute('aria-invalid') === 'true' &&
                !!message && row.contains(message) && message.textContent.includes('КПД');
            return {
                heights: [...grid.children].map(c => c.getBoundingClientRect().height),
                values: [...grid.querySelectorAll('.v')].map(el => el.textContent.trim()),
                linked, disabled:q('#hcCopy').disabled,
                above:row.offsetHeight > 0 && row.getBoundingClientRect().bottom <= grid.getBoundingClientRect().top
            };
        });
    }""")
    before, blank, after = states
    assert before == after and not after["linked"] and not after["disabled"], states
    assert blank["linked"] and blank["disabled"] and blank["values"] == ["—"] * 5, states
    assert blank["heights"] == before["heights"] and min(blank["heights"]) > 0, states
    assert all(s["above"] for s in states) and "162,0" in after["values"][2], states


def controls(page):
    tabs = page.locator("#partTabs button")
    tabs.first.focus()
    for key, i in [("ArrowDown", 2), ("ArrowUp", 0), ("ArrowLeft", 3), ("Home", 0),
                   ("End", 3), ("ArrowRight", 0), ("ArrowRight", 1)]:
        page.keyboard.press(key)
        assert tabs.nth(i).evaluate("b => b === document.activeElement"), key
    page.keyboard.press("Enter")
    assert tabs.nth(1).get_attribute("aria-current") == "page"
    toc = page.locator("#tocBtn")
    for action in ("Escape", "toggle", "backdrop", "link"):
        toc.press("Space")
        assert toc.get_attribute("aria-expanded") == "true"
        page.wait_for_function("document.querySelector('#sidebar').contains(document.activeElement)")
        if action == "Escape":
            page.keyboard.press("Escape")
        elif action == "toggle":
            toc.click()
        elif action == "backdrop":
            page.locator("#scrim").click(position={"x": 340, "y": 300})
        else:
            link = page.locator('#sideNav a[data-go*="|m"]').first
            href = link.get_attribute("href")
            link.click()
            assert page.url.endswith(href)
        assert toc.get_attribute("aria-expanded") == "false" and toc.evaluate("b => b === document.activeElement")
        assert page.locator("#sidebar").evaluate("el => el.hasAttribute('inert')")
    for i in (3, 2, 1, 0):
        tabs.nth(i).tap()
        assert tabs.nth(i).get_attribute("aria-current") == "page", i


def verify(browser, name, html, spec, sources, theme):
    context = browser.new_context(offline=True, reduced_motion="reduce", color_scheme=theme, has_touch=True)
    page = context.new_page()
    page.set_default_timeout(7000)
    errors, issues, ratios, sizes, ids = [], [], [], [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    panels = checked = 0
    pdf_pages = []

    def screen(width, stage):
        settle(page)
        result = page.evaluate(SCREEN, dict(part=part, module=module, theme=theme, width=width))
        if result["bad"]:
            issues.append((part, width, stage, result["bad"]))
        if result["contrast"]:
            ratios.append(result["contrast"])

    try:
        for part, module in enumerate(spec["modules"], 1):
            for width in WIDTHS:
                # Start a fresh document even for a repeat of the same fragment.
                page.goto("about:blank")
                page.set_viewport_size({"width": width, "height": 800 if width < 680 else 1024})
                page.goto(f"{html.as_uri()}#p{part}-{module}", wait_until="load")
                page.locator(f"#main #{module} h2").wait_for(state="attached")
                screen(width, "offline")
                checked += 1
                if name == "Melting" and part == 1:
                    heatcalc(page)
                if width == 320:
                    page.evaluate("document.documentElement.style.fontSize = '20px'")
                    screen(width, "125%")
                    result = page.evaluate(FIGURES)
                    ids.extend(result["ids"])
                    panels += result["panels"]
                    if result["minimum"]:
                        sizes.append(result["minimum"])
                    if result["bad"]:
                        issues.append((part, "illustrations", result["bad"]))
                if width == 360:
                    for w, h in [(800, 360), (360, 800)]:
                        page.set_viewport_size({"width": w, "height": h})
                        screen(w, "rotate")
                    late_fonts(page, sources)
                    screen(360, "fonts")
                if width == 1440:
                    page.evaluate("window.dispatchEvent(new Event('beforeprint'))")
                    page.emulate_media(media="print")
                    assert not page.locator("header").is_visible()
                    animated = page.evaluate("""() => [...document.querySelectorAll('#main .dcard, #main .gterm, #main .rv')]
                        .filter(el => getComputedStyle(el).animationName !== 'none' ||
                            getComputedStyle(el).opacity !== '1').length""")
                    if animated:
                        issues.append((part, "hidden or animated in print", animated))
                    missing = page.evaluate("""() => [...document.querySelectorAll('#main .iFrame')]
                        .filter(f => {
                            const paired = f.matches('.iCut.has-print');
                            const caption = f.querySelector(paired ? '.iPrintCaption' : '.figcap');
                            const title = f.querySelector(paired ? '.iPrintTitle' : '.iBar strong');
                            return !f.offsetHeight || !title?.getClientRects().length ||
                                !caption?.offsetHeight || !caption.textContent.trim() ||
                                ![...f.querySelectorAll('svg.ill')].some(svg => svg.getBoundingClientRect().height);
                        }).map(f => f.dataset.ill)""")
                    if missing:
                        issues.append((part, "print", missing))
                    if browser.browser_type.name == "chromium" and theme == "dark":
                        pdf = page.pdf(format="A4", print_background=True)
                        raw = subprocess.run(["pdftotext", "-layout", "-", "-"], input=pdf,
                                             stdout=subprocess.PIPE, check=True).stdout
                        pages = raw.decode().removesuffix("\f").split("\f")
                        pdf_pages.append(len(pages))
                        for i, text in enumerate(pages, 1):
                            if not text.strip():
                                issues.append((part, "blank PDF page", i))
                    page.emulate_media(media="screen")
                    page.evaluate("window.dispatchEvent(new Event('afterprint'))")
                    assert not page.locator("#main .iPrint svg, #main .has-print").count()
        page.set_viewport_size({"width": 360, "height": 800})
        print("GA", name, theme, "direct", checked, "figures", len(ids), "data", panels,
              "PDF", pdf_pages, "min px", min(sizes), "min contrast", min(ratios), "issues", len(issues), issues[:8], flush=True)
        if browser.browser_type.name == "chromium" and theme == "dark":
            assert len(pdf_pages) == 4
        controls(page)
        assert len(set(ids)) == len(ids) == spec["figures"] and panels == spec["data"], (ids, panels)
        assert checked == 32 and not issues and not errors, (issues[:8], errors[:5])
    finally:
        context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("engine", choices=("chromium", "firefox"))
    parser.add_argument("--book", choices=BOOKS)
    args = parser.parse_args()
    if not __debug__:
        raise RuntimeError("Assertions required")
    sources = fonts()
    failures = []
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        browser = getattr(pw, args.engine).launch()
        print(args.engine, browser.version, flush=True)
        for name, spec in BOOKS.items():
            if args.book and args.book != name:
                continue
            html = Path(tmp) / spec["path"]
            html.write_bytes(fetch(f"uzbatsu-beep/{name}/{spec['commit']}/{spec['path']}", spec["blob"]))
            for theme in ("dark", "light"):
                try:
                    verify(browser, name, html, spec, sources, theme)
                except Exception:
                    traceback.print_exc()
                    failures.append((name, theme))
        browser.close()
    if failures:
        raise SystemExit(f"GA failures: {failures}")
    print("PASS", args.engine)


if __name__ == "__main__":
    main()
