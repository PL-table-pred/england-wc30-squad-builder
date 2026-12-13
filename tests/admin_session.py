"""Run against the local test build configured with https://test.invalid."""
from pathlib import Path
import shutil
from playwright.sync_api import sync_playwright


def exercise(browser, blocked):
    page = browser.new_page()
    page.set_default_timeout(7000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    if blocked:
        page.add_init_script("""
          Object.defineProperty(window, 'sessionStorage', {
            get() { throw new DOMException('Storage denied', 'SecurityError') }
          })
        """)

    def respond(route):
        if route.request.url.endswith('/check_admin_secret'):
            route.fulfill(json=True)
        else:
            route.fulfill(json={"disabled_player_ids": []})

    page.route("https://test.invalid/**", respond)
    page.goto("http://localhost:5194/?admin=1")
    page.locator("#builder").wait_for()
    unlock = page.get_by_role("button", name="Unlock admin")
    page.get_by_label("Admin secret", exact=True).fill("test-only")
    unlock.click()
    logout = page.get_by_role("button", name="Log out")
    logout.wait_for()
    if not blocked:
        page.goto("http://localhost:5194/admin/reference")
        logout.wait_for()
    logout.click()
    unlock.wait_for()
    assert not logout.is_visible()
    if not blocked:
        assert page.evaluate("Object.keys(sessionStorage).every(k => !k.startsWith('england-wc30-admin-'))")
    page.reload()
    unlock.wait_for()
    assert not errors, errors
    page.close()


with sync_playwright() as pw:
    path = None if Path(pw.chromium.executable_path).exists() else shutil.which("chromium")
    browser = pw.chromium.launch(executable_path=path)
    for blocked in (False, True):
        exercise(browser, blocked)
        print("Admin logout passed with session storage", "blocked" if blocked else "available")
    browser.close()
