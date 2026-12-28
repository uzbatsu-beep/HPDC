"""HPDC P1 regression: python tests/p1_browser.py [HTML path].
Requires Python Playwright and Chromium. Set CHROMIUM_PATH for a system browser.
Uses isolated offline browser profiles; the manual's ordinary file:// entry.
"""
import os
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright
from navigation import check_navigation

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

    def process_steps(page, light):
        # Идём по настоящим кнопкам урока с системным уменьшением движения.
        errors = []
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        open_route(page, "p1-m7", ".iProcess[data-fig='8']")
        shot = page.locator(".iProcess[data-fig='8']")
        if page.evaluate("document.body.classList.contains('light')") != light:
            page.locator("#themeBtn").click()
        shot.locator('[data-event="2"]').press("Enter")
        assert shot.locator("[data-switch]").count() == 1
        assert shot.locator(".iMetrics b").all_text_contents() == ["500", "150", "0,3", "4"]
        shot.locator('[data-scene="forward"]').press("Space")
        assert shot.get_attribute("data-index") == "3"
        assert shot.locator("[data-switch]").count() == 0
        shot.locator('[data-scene="back"]').click()
        assert shot.get_attribute("data-index") == "2"
        shot.locator('[data-scale="1"]').click()
        assert shot.locator(".iView").evaluate("v=>v.scrollWidth>v.clientWidth")
        shot.locator('[data-scale="0"]').click()
        assert shot.locator(".iView").evaluate("v=>v.scrollWidth<=v.clientWidth+1")
        # Два модуля одной части. При переходе между ними курсор общий.
        page.locator("[data-part-btn='2']").press("Enter")
        early = page.locator(".iProcess[data-fig='11']")
        pin = page.locator(".iProcess[data-fig='19']")
        wet = page.locator(".iProcess[data-fig='17']")
        early.locator('[data-event="2"]').click()
        assert pin.locator('[data-gate="open"]').count() == 2
        early.locator('[data-scene="forward"]').click()
        assert pin.locator('[data-gate="closed"]').count() == 2
        start = float(pin.locator("[data-pin]").get_attribute("y"))
        pin.locator('[data-event="4"]').click()
        assert float(pin.locator("[data-pin]").get_attribute("y")) < start
        assert early.locator(".iMetrics b").all_text_contents() == ["200", "80", "48", "Закрыт"]
        wet.locator('[data-event="2"]').click()
        assert wet.locator("[data-vapour]").count() == 1
        assert early.get_attribute("data-index") == "4"
        wet.locator('[data-scene="restart"]').click()
        assert wet.locator("[data-vapour]").count() == 0
        early.locator('[data-scene="play"]').click()
        assert early.locator('[data-scene="play"]').inner_text().strip() == "Пауза"
        page.evaluate("window.dispatchEvent(new Event('beforeprint'))")
        assert page.locator(".iProcess.has-print .iPrint table").count() == 3
        page.evaluate("window.dispatchEvent(new Event('afterprint'))")
        assert page.locator(".iProcess.has-print").count() == 0
        assert early.locator('[data-scene="play"]').inner_text().strip() == "Пуск"
        assert page.locator(".iProcess .iView").evaluate_all(
            "views=>views.every(v=>v.scrollWidth<=v.clientWidth+1)")
        page.locator("[data-part-btn='1']").press("Enter")
        shot.wait_for(state="attached")
        assert shot.get_attribute("data-index") == "2"
        assert not errors, errors

    check("ILL-05.1 narrow", process_steps, 320, False)
    check("ILL-05.1 wide", process_steps, 1280, True)


    def operating_point(page, light):
        errors = []
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        open_route(page, "p2-m11", "#qChart")
        if page.evaluate("document.body.classList.contains('light')") != light:
            page.locator("#themeBtn").click()
        fig = page.locator('[data-ill="HP13"]')
        marker = fig.locator("[data-point=pq]")
        assert page.locator("[data-widget=pq2]").count() == 1
        assert fig.locator(".iNumbers b").all_text_contents() == ["20,104", "404,16", "75,01"]
        start = marker.get_attribute("cx")
        fig.locator("#qV").fill("250")
        assert marker.get_attribute("cx") == start
        assert "одном расходе" in fig.locator(".iSummary").inner_text()
        fig.locator("#qV").fill("50")
        assert fig.locator("[data-band]").count() == 0
        fig.locator("[data-option=time]").press("Space")
        assert fig.locator('[data-band="time"]').count() == 1
        fig.locator("#qV").fill("")
        assert marker.count() == 0 and fig.locator("#qV").get_attribute("aria-invalid") == "true"
        assert fig.locator("#qQ").inner_text() == "—"
        assert "Скорость vг и время tзап (P–Q²): не рассчитано" in page.locator("#agText").inner_text()
        page.evaluate("window.dispatchEvent(new Event('beforeprint'))")
        assert fig.locator(".iPrint svg").count() == 0
        page.evaluate("window.dispatchEvent(new Event('afterprint'))")
        reset = fig.locator("[data-restore]")
        reset.press("Enter")
        assert reset.evaluate("b=>b===document.activeElement")
        assert fig.locator("#qV").input_value() == "650"
        assert marker.get_attribute("cx") == start
        fig.locator("[data-link=qG]").press("ArrowRight")
        assert fig.locator("#qG").input_value() == "510" and marker.get_attribute("cx") != start
        fig.locator("#qNominal").check()
        page.evaluate("window.dispatchEvent(new Event('beforeprint'))")
        assert fig.locator(".iPrint table").count() == 1
        assert fig.locator("[id]").evaluate_all("els=>new Set(els.map(e=>e.id)).size===els.length")
        page.evaluate("window.dispatchEvent(new Event('afterprint'))")
        assert fig.locator(".iView").evaluate("v=>v.scrollWidth<=v.clientWidth+1")
        page.locator("#agSample").press("Enter")
        assert fig.locator("#qV").input_value() == "750" and fig.locator("#qG").input_value() == "470"
        assert not errors, errors

    check("ILL-05.3 HP13 narrow", operating_point, 320, False)
    check("ILL-05.3 HP13 wide", operating_point, 1440, True)


    for light in [False, True]:
        for width in [360, 1280]:
            check("M25 keyboard + focus", checklist, width, light)
    check("M4 invalid DI", rpt_invalid)
    check("M4B clear difference", rpt_clear)
    check("M6 clear state", chamber_clear)
    check("M16 current chamber volume", summary)

    def sections(page, light):
        errors = []
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        open_route(page, "p1-m1", '[data-ill="HP02"]')
        if page.evaluate("document.body.classList.contains('light')") != light:
            page.locator("#themeBtn").click()
        for part, codes in [(1, ["HP02"]), (2, ["HP12", "HP16", "HP18"]), (4, ["HP34", "HP35", "HP36"])]:
            if part != 1:
                page.locator(f'[data-part-btn="{part}"]').press("Enter")
            for code in codes:
                fig = page.locator(f'#main [data-ill="{code}"]')
                buttons = fig.locator("[data-cut]")
                assert buttons.count() >= 2
                for index in range(buttons.count()):
                    button = buttons.nth(index)
                    button.press("Enter")
                    assert button.evaluate("b=>b===document.activeElement && b.getAttribute('aria-pressed')==='true'")
                    assert fig.locator(".iSummary strong").inner_text() == button.inner_text()
                    assert fig.locator(".iView").evaluate("v=>v.scrollWidth<=v.clientWidth+1")
                page.evaluate("window.dispatchEvent(new Event('beforeprint'))")
                assert fig.locator(".iPrint .iPair").count() == buttons.count()
                page.evaluate("window.dispatchEvent(new Event('afterprint'))")
                assert fig.locator(".iPrint svg").count() == 0
        page.locator('[data-part-btn="1"]').press("Enter")
        assert page.locator('#main [data-ill="HP02"] [data-cut="1"]').get_attribute("aria-pressed") == "true"
        assert not errors, errors

    check("ILL-06 keyboard, sections, print", sections, 320, False)
    check("ILL-06 keyboard, sections, print", sections, 1440, True)



    def graphs(page, light):
        errors = []
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        open_route(page, "p1-m1", '[data-ill="HP01"]')
        if page.evaluate("document.body.classList.contains('light')") != light:
            page.locator("#themeBtn").click()
        for part, codes in [(1, ['HP01', 'HP04', 'HP09']), (2, ['HP10', 'HP14']), (3, ['HP24', 'HP25']), (4, ['HP27', 'HP30', 'HP32'])]:
            if part != 1:
                page.locator(f'[data-part-btn="{part}"]').press("Enter")
            for code in codes:
                fig = page.locator(f'#main [data-ill="{code}"]')
                buttons = fig.locator("[data-cut]")
                assert fig.locator(".iArt svg").count() >= 2
                for index in range(buttons.count()):
                    button = buttons.nth(index)
                    button.press("Enter")
                    assert button.evaluate("b=>b===document.activeElement && b.getAttribute('aria-pressed')==='true'")
                    assert fig.locator(".iSummary strong").inner_text() == button.inner_text()
                    assert fig.locator(".iView").evaluate("v=>v.scrollWidth<=v.clientWidth+1")
                page.evaluate("window.dispatchEvent(new Event('beforeprint'))")
                assert fig.locator(".iPrint .iPair").count() == max(1, buttons.count())
                page.evaluate("window.dispatchEvent(new Event('afterprint'))")
                assert fig.locator(".iPrint svg").count() == 0
        page.locator('[data-part-btn="1"]').press("Enter")
        assert page.locator('#main [data-ill="HP01"] [data-cut]:last-child').get_attribute("aria-pressed") == "true"
        assert not errors, errors

    check("ILL-07 keyboard, graphs, print", graphs, 320, False)
    check("ILL-07 keyboard, graphs, print", graphs, 1440, True)



    def examples(page, light):
        errors = []
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        open_route(page, "p1-m2", '[data-ill="HP03"]')
        if page.evaluate("document.body.classList.contains('light')") != light:
            page.locator("#themeBtn").click()
        for part, codes in [(1, ['HP03', 'HP05', 'HP06']), (2, ['HP20', 'HP21']), (3, ['HP22', 'HP23']), (4, ['HP26', 'HP28', 'HP29', 'HP31', 'HP33'])]:
            if part != 1:
                page.locator(f'[data-part-btn="{part}"]').press("Enter")
            for code in codes:
                fig = page.locator(f'#main [data-ill="{code}"]')
                buttons = fig.locator("[data-cut]")
                assert fig.locator(".iArt svg").count() >= 2
                for index in range(buttons.count()):
                    button = buttons.nth(index)
                    button.press("Enter")
                    assert button.evaluate("b=>b===document.activeElement && b.getAttribute('aria-pressed')==='true'")
                    assert fig.locator(".iSummary strong").inner_text() == button.inner_text()
                    assert fig.locator(".iView").evaluate("v=>v.scrollWidth<=v.clientWidth+1")
                page.evaluate("window.dispatchEvent(new Event('beforeprint'))")
                assert fig.locator(".iPrint .iPair").count() == max(1, buttons.count())
                page.evaluate("window.dispatchEvent(new Event('afterprint'))")
                assert fig.locator(".iPrint svg").count() == 0
        page.locator('[data-part-btn="1"]').press("Enter")
        assert page.locator('#main [data-ill="HP03"] [data-cut]:last-child').get_attribute("aria-pressed") == "true"
        assert not errors, errors

    check("ILL-08 keyboard, examples, print", examples, 320, False)
    check("ILL-08 keyboard, examples, print", examples, 1440, True)


    def illustrations(page, light):
        errors = []
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        open_route(page, "p1", '[data-ill="HP01"]')
        source = Path(__file__).with_name("illustrations.mjs").read_text(encoding="utf-8")
        function = source.replace("export default ", "", 1).strip()
        assert page.evaluate("() => (" + function + ")(document)") == 36
        assert not errors, errors

    check("ILL-09 all modules, links, widgets and print", illustrations)
    check("GA-01/02/08 responsive navigation", lambda page, _: check_navigation(page, html))
    browser.close()

if failures:
    print("FAILURES:", failures)
    sys.exit(1)
print("All browser checks passed")
