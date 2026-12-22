"""HPDC P1 regression: python tests/p1_browser.py [HTML path].
Requires Python Playwright and Chromium. Set CHROMIUM_PATH for a system browser.
Uses isolated offline browser profiles; the manual's ordinary file:// entry.
"""
import os
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

html = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "HPDC.html"
failures = []

with sync_playwright() as pw:
    args = {"headless": True, "args": ["--no-sandbox", "--disable-dev-shm-usage"]}
    if os.environ.get("CHROMIUM_PATH"):
        args["executable_path"] = os.environ["CHROMIUM_PATH"]
    browser = pw.chromium.launch(**args)
    print("Chromium", browser.version)

    def open_route(page, route, selector):
        page.goto(html.resolve().as_uri() + "#" + route, wait_until="domcontentloaded", timeout=90000)
        page.locator(selector).wait_for(state="attached")

    def check(name, test, width=1280, light=False):
        ctx = browser.new_context(viewport={"width": width, "height": 900}, offline=True, reduced_motion="reduce")
        page = ctx.new_page()
        page.set_default_timeout(30000)
        try:
            test(page, light)
            print("PASS", name, width, "light" if light else "dark")
        except Exception as exc:
            failures.append(name)
            print("FAIL", name, type(exc).__name__, exc)
        finally:
            ctx.close()

    def checklist(page, light):
        open_route(page, "p4-m25", "#ckReset")
        if page.evaluate("document.body.classList.contains('light')") != light:
            page.locator("#themeBtn").click()
        page.locator("#ckReset").click()
        page.locator("#ckReset").focus()
        for n in range(12):
            page.keyboard.press("Tab")
            assert page.evaluate("document.activeElement.dataset.ck") == f"ck{n}", f"Tab missed ck{n}"
            assert page.evaluate("getComputedStyle(document.activeElement.nextElementSibling).outlineStyle") == "solid"
            page.keyboard.press("Space")
            assert page.locator("#ckCnt").inner_text() == f"Выполнено {n+1} из 12"
        page.keyboard.press("Space")
        assert page.locator("#ckCnt").inner_text() == "Выполнено 11 из 12"

    def rpt_invalid(page, _):
        open_route(page, "p1-m4", "#rA")
        page.locator("#rA").fill("2.60")
        page.locator("#rV").fill("2.59")
        assert page.locator("#rDI").inner_text().startswith("0,4")
        page.locator("#rV").fill("2.70")
        assert page.locator("#rDI").inner_text().startswith("—")
        assert "ρв должна быть ≤ ρа" in page.locator("#rB").inner_text()
        page.locator("#rV").fill("2.60")
        assert page.locator("#rDI").inner_text().startswith("0,0")

    def rpt_clear(page, _):
        open_route(page, "p1-m4", "#rV")
        page.locator("#rA").fill("2.60")
        page.locator("#rV").fill("2.59")
        assert page.locator("#rD").inner_text().startswith("0,01")
        page.locator("#rV").fill("")
        assert page.locator("#rDI").inner_text().startswith("—")
        assert page.locator("#rD").inner_text().startswith("—")
        assert page.locator("#rB").inner_text() == "—"
        page.locator("#rV").fill("2.60")
        assert page.locator("#rD").inner_text().startswith("0,00")

    def chamber_clear(page, _):
        open_route(page, "p1-m6", "#cV")
        page.locator("#cV").fill("750")
        assert page.locator("#cK").inner_text().startswith("49,7")
        assert "ядро" in page.locator("#cB").inner_text()
        page.locator("#cV").fill("")
        for selector in ["#cVk", "#cK", "#cVkr", "#cB"]:
            assert page.locator(selector).inner_text().startswith("—")
        assert page.locator("#cFill").evaluate("e=>e.style.width") == "0%"
        page.locator("#cV").fill("1000")
        assert page.locator("#cK").inner_text().startswith("66,3")

    def summary(page, _):
        open_route(page, "p1-m5", "#dM")
        page.locator("#dM").fill("1.8")
        assert page.locator("#dV").inner_text().startswith("750")
        open_route(page, "p1-m6", "#cV")
        page.locator("#cV").fill("1000")
        local = page.locator("#cK").inner_text().replace(" ", "")
        local_speed = page.locator("#cVkr").inner_text().replace(" ", "")
        open_route(page, "p2-m16", "#agRefresh")
        page.locator("#agRefresh").click()
        txt = page.locator("#agText").inner_text()
        assert "Объём дозы Vм: 750 см³" in txt
        assert "ЗаполнениекамерыKз:" + local in txt.replace(" ", ""), txt
        assert "Критическаяскорость1-йфазыvкр:" + local_speed in txt.replace(" ", ""), txt
        open_route(page, "p1-m6", "#cV")
        page.locator("#cV").fill("")
        open_route(page, "p2-m16", "#agRefresh")
        page.locator("#agRefresh").click()
        assert "Заполнение камеры Kз: не рассчитано" in page.locator("#agText").inner_text()
        open_route(page, "p1-m6", "#cV")
        page.locator("#cTake").click()
        assert page.locator("#cV").input_value() == "750"
        open_route(page, "p2-m16", "#agRefresh")
        page.locator("#agRefresh").click()
        assert "Заполнение камеры Kз: 49,7 %" in page.locator("#agText").inner_text()

    for light in [False, True]:
        for width in [360, 1280]:
            check("M25 keyboard + focus", checklist, width, light)
    check("M4 invalid DI", rpt_invalid)
    check("M4B clear difference", rpt_clear)
    check("M6 clear state", chamber_clear)
    check("M16 current chamber volume", summary)
    browser.close()

if failures:
    print("FAILURES:", failures)
    sys.exit(1)
print("8/8 PASS")
