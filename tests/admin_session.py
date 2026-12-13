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
            route.fulfill(json={"disabled_player_ids": [], "submissions_locked": False,
                                "blog_enabled": True, "stats_page_enabled": True,
                                "youth_u21_enabled": True, "youth_u18_enabled": True})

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


def settings_checks(browser):
    page = browser.new_page()
    page.set_default_timeout(7000)
    settings = {"disabled_player_ids": [], "submissions_locked": False,
                "blog_enabled": False, "stats_page_enabled": False,
                "youth_u21_enabled": True, "youth_u18_enabled": True}
    unexpected = []
    failed = False

    def respond(route):
        endpoint = route.request.url.split("/")[-1]
        if endpoint == "get_contest_settings":
            if failed:
                route.fulfill(status=400, json={"message": "offline"})
            else:
                route.fulfill(json=settings)
        elif endpoint == "check_admin_secret":
            route.fulfill(json=True)
        elif endpoint == "set_contest_settings":
            settings["submissions_locked"] = route.request.post_data_json["p_submissions_locked"]
            route.fulfill(json=settings)
        else:
            unexpected.append(endpoint)
            route.fulfill(json=[])

    page.route("https://test.invalid/**", respond)
    for path in ["/blog", "/blog/post", "/stats"]:
        page.goto("http://localhost:5194" + path)
        page.get_by_text("unavailable" if path == "/stats" else "not available").wait_for()
        assert not unexpected, unexpected

    page.goto("http://localhost:5194/admin/settings")
    page.get_by_label("Admin secret", exact=True).fill("test-only")
    page.get_by_role("button", name="Unlock admin").click()
    page.get_by_role("button", name="Lock submissions").click()
    page.get_by_text("Submissions are now locked.").wait_for()
    page.get_by_role("link", name="Squad builder", exact=True).click()
    page.get_by_role("button", name="Submissions closed").wait_for()
    failed = True
    page.evaluate("window.dispatchEvent(new Event('focus'))")
    paused = page.get_by_role("button", name="Posting unavailable")
    paused.wait_for()
    assert paused.is_disabled()
    assert not page.get_by_role("link", name="Most picked").count()
    failed = False
    page.get_by_role("button", name="Retry", exact=True).click()
    page.get_by_role("button", name="Submissions closed").wait_for()
    page.close()
    print("Disabled pages, lock propagation and settings retry passed")


with sync_playwright() as pw:
    path = None if Path(pw.chromium.executable_path).exists() else shutil.which("chromium")
    browser = pw.chromium.launch(executable_path=path)
    for blocked in (False, True):
        exercise(browser, blocked)
        print("Admin logout passed with session storage", "blocked" if blocked else "available")
    settings_checks(browser)
    browser.close()
