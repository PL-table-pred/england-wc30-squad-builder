"""Run with Python Playwright and Chromium/WebKit against npm run preview -- --port 5187."""
from pathlib import Path
import shutil
import struct
from playwright.sync_api import sync_playwright


def exercise(browser, width):
    page = browser.new_page(viewport={"width": width, "height": 844},
                            is_mobile=True, has_touch=True, device_scale_factor=2)
    page.set_default_timeout(10000)
    errors = []
    scripts = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("request", lambda r: scripts.append(r.url) if r.resource_type == "script" else None)
    page.goto("http://localhost:5187/")
    page.locator('#builder').wait_for()
    assert page.get_by_text('C', exact=True).count() == 0, 'Empty slots must not show captain badges'
    button = lambda name: page.get_by_role("button", name=name, exact=True)
    state = lambda: page.evaluate("JSON.parse(localStorage.getItem('england-wc30-squad'))")
    pitch = page.locator('#builder div[role=button]').filter(has_text='GK').first
    dialog = page.get_by_role("dialog")
    pitch.focus()
    pitch.press("Enter")
    dialog.wait_for()
    page.wait_for_function("document.activeElement.type === 'search'")
    page.keyboard.press("Escape")
    dialog.wait_for(state="hidden")
    page.wait_for_function("el => el === document.activeElement", arg=pitch.element_handle())
    pitch.evaluate("el => el.scrollIntoView({block:'center',behavior:'instant'})")
    pitch.tap()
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
    if browser.browser_type.name == "chromium":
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
        page.get_by_text("Release to bench", exact=True).wait_for()
        session.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        session.detach()
    else:
        # WebKit has no CDP touch injection. Check the equivalent tap action.
        pitch.tap()
        button("Move to bench").tap()
        dialog.wait_for(state="hidden")
    page.wait_for_function("JSON.parse(localStorage.getItem('england-wc30-squad')).startingXI.gk === null")
    assert not dialog.is_visible() and len(state()["selectedIds"]) == 2
    page.evaluate("""() => {
      window.undoEvents = [];
      for (const kind of ['pointerdown', 'pointerup', 'click']) {
        document.addEventListener(kind, event => window.undoEvents.push({kind,
          target: event.target.closest('button')?.textContent?.trim(), x:event.clientX, y:event.clientY}), {once:true});
      }
    }""")
    button("Undo").evaluate("el=>el.scrollIntoView({block:'center',behavior:'instant'})")
    page.wait_for_timeout(800)
    button("Undo").tap()
    try:
        page.wait_for_function("JSON.parse(localStorage.getItem('england-wc30-squad'))?.startingXI.gk === 'gk-pickford'")
    except Exception:
        print("Undo failure:", {"width": width, "state": state(), "events": page.evaluate("window.undoEvents"),
                                "button": button("Undo").bounding_box(), "scroll": page.evaluate("window.scrollY")})
        raise
    # A generated compatibility click must not apply a second history action.
    assert len(state()["selectedIds"]) == 2
    button("Redo").tap()
    page.wait_for_function("JSON.parse(localStorage.getItem('england-wc30-squad'))?.startingXI.gk === null")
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
    # Promote an existing custom substitute without adding a duplicate.
    button("Squad").tap()
    button("Add to bench").tap()
    dialog.get_by_role("button", name="GK", exact=True).tap()
    dialog.get_by_text("Custom player", exact=True).tap()
    dialog.get_by_placeholder("e.g. Jude Bellingham").fill("Alex Example")
    button("Add custom player").tap()
    dialog.wait_for(state="hidden")
    page.wait_for_function("JSON.parse(localStorage.getItem('england-wc30-squad')).selectedIds.length === 3")
    custom_id = state()["selectedIds"][-1]
    assert custom_id.startswith("custom:")
    button("Pitch").tap()
    pitch.tap()
    dialog.get_by_placeholder("Search by name", exact=False).fill("Alex Example")
    dialog.get_by_text("Alex Example", exact=True).tap()
    dialog.wait_for(state="hidden")
    page.wait_for_function("JSON.parse(localStorage.getItem('england-wc30-squad')).startingXI.gk?.startsWith('custom:')")
    assert state()["startingXI"]["gk"] == custom_id and len(state()["selectedIds"]) == 3
    assert not errors, errors
    print(width, "passed, PNG", struct.unpack(">II", data[16:24]), len(data))
    page.close()


def recovery_and_motion(browser):
    page = browser.new_page(reduced_motion="reduce")
    page.set_default_timeout(10000)
    page.add_init_script("""
      window.scrollModes = []
      const scroll = Element.prototype.scrollIntoView
      Element.prototype.scrollIntoView = function (options) {
        if (this.id === 'builder') scrollModes.push(options?.behavior)
        return scroll.call(this, options)
      }
      window.originalDraft = JSON.stringify({
        selectedIds: ['gk-pickford', 'missing', 'gk-pickford'], formation: '4-3-3',
        startingXI: {gk: 'gk-pickford'}, captainId: 'missing'
      })
      localStorage.setItem('england-wc30-squad', originalDraft)
    """)
    page.goto("http://localhost:5187/#builder")
    page.get_by_text("We repaired your saved squad.", exact=False).wait_for()
    assert page.evaluate("localStorage.getItem('england-wc30-squad') === originalDraft")
    page.wait_for_function("scrollModes.includes('instant')")
    page.get_by_role("button", name="Build your squad", exact=True).first.click()
    assert page.evaluate("scrollModes.length >= 2 && scrollModes.every(m => m === 'instant')")
    page.get_by_role("button", name="GK, Jordan Pickford", exact=True).first.click()
    page.get_by_role("button", name="Move to bench").click()
    page.wait_for_function("localStorage.getItem('england-wc30-squad') !== originalDraft")
    saved = page.evaluate("JSON.parse(localStorage.getItem('england-wc30-squad'))")
    assert saved["selectedIds"] == ["gk-pickford"] and saved["captainId"] is None
    page.close()
    print("Draft recovery and reduced motion passed")


with sync_playwright() as pw:
    for engine in (pw.chromium, pw.webkit):
        path = None
        if engine == pw.chromium and not Path(engine.executable_path).exists():
            path = shutil.which("chromium")
        browser = engine.launch(executable_path=path)
        print(engine.name)
        recovery_and_motion(browser)
        for width in (390, 320):
            exercise(browser, width)
        browser.close()
