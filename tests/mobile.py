"""Run with Python Playwright and Chromium against npm run preview -- --port 5187."""
import shutil
import struct
from playwright.sync_api import sync_playwright


def exercise(browser, width):
    page = browser.new_page(viewport={"width": width, "height": 844},
                            is_mobile=True, has_touch=True, device_scale_factor=2)
    page.set_default_timeout(3500)
    errors = []
    scripts = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("request", lambda r: scripts.append(r.url) if r.resource_type == "script" else None)
    page.goto("http://localhost:5187/")
    button = lambda name: page.get_by_role("button", name=name, exact=True)
    state = lambda: page.evaluate("JSON.parse(localStorage.getItem('england-wc30-squad'))")
    pitch = page.locator('#builder div[role=button]').filter(has_text='GK').first
    pitch.tap()
    dialog = page.get_by_role("dialog")
    dialog.get_by_placeholder("Search by name", exact=False).fill("Pickford")
    dialog.get_by_text("Jordan Pickford").first.tap()
    dialog.wait_for(state="hidden")
    page.wait_for_function("JSON.parse(localStorage.getItem('england-wc30-squad'))?.startingXI.gk === 'gk-pickford'")
    button("Squad").tap()
    button("Add to bench").tap()
    dialog.get_by_placeholder("Search by name", exact=False).fill("Ramsdale")
    dialog.get_by_text("Aaron Ramsdale").first.tap()
    dialog.wait_for(state="hidden")
    page.wait_for_function("JSON.parse(localStorage.getItem('england-wc30-squad'))?.startingXI.gk === 'gk-pickford'")
    assert len(state()["selectedIds"]) == 2
    button("Pitch").tap()
    pitch.evaluate("el => el.scrollIntoView({block:'center',behavior:'instant'})")
    bench = page.locator("#builder .border-dashed:visible").get_by_text("Aaron Ramsdale", exact=True).filter(visible=True).first
    def center(el):
        box = el.bounding_box()
        return [box["x"] + box["width"]/2, box["y"] + box["height"]/2]
    start, end = center(pitch), center(bench)
    session = page.context.new_cdp_session(page)
    for i in range(13):
        x, y = [a + (b-a)*i/12 for a, b in zip(start, end)]
        session.send("Input.dispatchTouchEvent", {"type": "touchMove" if i else "touchStart",
                                                "touchPoints": [{"x": x, "y": y}]})
    session.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
    page.wait_for_function("JSON.parse(localStorage.getItem('england-wc30-squad')).startingXI.gk === null")
    assert not dialog.is_visible() and len(state()["selectedIds"]) == 2
    session.detach()
    button("Undo").evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})")
    page.wait_for_timeout(800)
    button("Undo").tap()
    page.wait_for_function("JSON.parse(localStorage.getItem('england-wc30-squad'))?.startingXI.gk === 'gk-pickford'")
    assert not any("Admin" in s for s in scripts)
    before = len(scripts)
    with page.expect_download(timeout=10000) as event:
        button("Download PNG").tap()
    data = event.value.path().read_bytes()
    assert data.startswith(b"\x89PNG\r\n\x1a\n") and len(data) > 10000
    assert len(scripts) > before
    assert page.evaluate("document.documentElement.scrollWidth <= window.screen.width")
    assert not errors, errors
    print(width, "passed, PNG", struct.unpack(">II", data[16:24]), len(data))
    page.close()


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=shutil.which("chromium"))
    for width in (390, 320):
        exercise(browser, width)
    browser.close()
